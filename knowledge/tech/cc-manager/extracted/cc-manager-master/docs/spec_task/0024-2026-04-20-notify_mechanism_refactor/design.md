# CC Manager 通知机制重构设计文档

## 设计概述

### 目标

重构现有通知机制，从单一通知类型配置改为多渠道联合配置，每个渠道支持独立的地址类型、合并策略、跳转目标配置。

### 设计原则

1. **向后兼容**：保留旧的 `notifyType` 配置格式，自动转换为新格式
2. **渠道独立**：每个通知渠道拥有独立的配置和发送队列
3. **并行发送**：多渠道同时发送，互不阻塞
4. **渐进增强**：前端配置界面采用 Tab 切换形式，提升用户体验

---

## 架构设计

### 配置结构变更

#### 旧配置格式（兼容保留）

```json
{
  "notifyType": "wecom",
  "webhookUrl": "https://qyapi.weixin.qq.com/webhook/xxx",
  "notifyMergeWindow": 30,
  "mappedAddress": "example.com:3344"
}
```

#### 新配置格式

```json
{
  "mappedAddress": "example.com:3344",
  "notifyChannels": [
    {
      "type": "wecom",
      "enabled": true,
      "addressType": "mapped",
      "mergeWindow": 30,
      "urlTarget": "list",
      "webhookUrl": "https://qyapi.weixin.qq.com/webhook/xxx"
    },
    {
      "type": "windows",
      "enabled": true,
      "addressType": "local",
      "mergeWindow": 0,
      "urlTarget": "session",
      "sessionPageType": "pc",
      "windowsNotify": {
        "appID": "CC.RemoteCtrl.Notification",
        "sound": true
      }
    }
  ],
  "defaultNotifyOnComplete": true
}
```

### 配置字段定义

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|------|------|------|--------|------|
| type | string | 是 | - | 渠道类型：wecom/dingtalk/feishu/cc-client/windows |
| enabled | boolean | 是 | false | 是否启用该渠道 |
| addressType | string | 否 | mapped | 地址类型：local / mapped |
| mergeWindow | number | 否 | 0 | 合并时间窗口（秒），0 表示不合并 |
| urlTarget | string | 否 | session | 跳转目标：list / session |
| sessionPageType | string | 否 | pc | 单会话页面类型：pc / mobile |

### 渠道特有字段

| 渠道类型 | 特有字段 |
|---------|---------|
| wecom | webhookUrl |
| dingtalk | dingtalkWebhookUrl, dingtalkSecret |
| feishu | feishuWebhookUrl |
| cc-client | ccClientApiUrl, ccClientToken, ccClientSessionKey |
| windows | windowsNotify: { appID, sound } |

---

## 模块设计

### 1. 配置兼容层

**位置**：`server.js`

**功能**：启动时检测旧配置格式，自动转换为新格式

```javascript
function migrateNotifyConfig() {
    // 如果有 notifyType 但没有 notifyChannels，进行迁移
    if (config.notifyType && !config.notifyChannels) {
        const channelConfig = buildChannelConfigFromLegacy(config);
        config.notifyChannels = [channelConfig];
        delete config.notifyType;
        saveConfig();
    }
}

function buildChannelConfigFromLegacy(config) {
    const type = config.notifyType;
    const channel = {
        type,
        enabled: type !== 'none',
        addressType: 'mapped',
        mergeWindow: config.notifyMergeWindow || 0,
        urlTarget: 'session',
        sessionPageType: 'pc'
    };
    // 复制渠道特有字段
    if (type === 'wecom') channel.webhookUrl = config.webhookUrl;
    if (type === 'dingtalk') {
        channel.dingtalkWebhookUrl = config.dingtalkWebhookUrl;
        channel.dingtalkSecret = config.dingtalkSecret;
    }
    // ... 其他渠道
    return channel;
}
```

### 2. 多渠道发送器

**位置**：`server.js`

**功能**：遍历所有已启用的渠道，并行发送通知

```javascript
async function sendNotifyToAllChannels(session, task) {
    const channels = config.notifyChannels?.filter(c => c.enabled) || [];
    if (channels.length === 0) return;
    
    // 并行发送所有渠道
    const results = await Promise.allSettled(
        channels.map(channel => sendToChannel(channel, session, task))
    );
    
    // 记录失败日志
    results.forEach((result, index) => {
        if (result.status === 'rejected') {
            console.error(`[Notify] Channel ${channels[index].type} failed:`, result.reason);
        }
    });
}
```

### 3. 渠道独立合并队列

**位置**：`server.js`

**功能**：每个渠道拥有独立的合并队列和定时器

```javascript
// 渠道合并队列管理
const channelQueues = new Map(); // type -> { sessions, timer, windowMs }

function getOrCreateQueue(channelType, mergeWindow) {
    if (!channelQueues.has(channelType)) {
        channelQueues.set(channelType, {
            sessions: [],
            timer: null,
            windowMs: mergeWindow * 1000
        });
    }
    return channelQueues.get(channelType);
}

async function enqueueNotify(channel, session, task) {
    const mergeWindow = channel.mergeWindow || 0;
    
    if (mergeWindow <= 0) {
        // 不合并，立即发送
        const notifyData = buildNotifyData(channel, session, task);
        await sendToChannel(channel, notifyData);
        return;
    }
    
    // 加入队列
    const queue = getOrCreateQueue(channel.type, mergeWindow);
    queue.sessions.push({ session, task });
    
    // 重置定时器
    if (queue.timer) clearTimeout(queue.timer);
    queue.timer = setTimeout(() => flushQueue(channel), queue.windowMs);
}

async function flushQueue(channel) {
    const queue = channelQueues.get(channel.type);
    if (!queue || queue.sessions.length === 0) return;
    
    const sessions = [...queue.sessions];
    queue.sessions = [];
    queue.timer = null;
    
    const notifyData = buildMergedNotifyData(channel, sessions);
    await sendToChannel(channel, notifyData);
}
```

### 4. URL 构建器

**位置**：`server.js`

**功能**：根据渠道配置构建通知 URL

```javascript
function buildSessionUrl(channel, sessionId) {
    const address = channel.addressType === 'local' 
        ? `localhost:${PORT}` 
        : (config.mappedAddress || `localhost:${PORT}`);
    const baseUrl = `https://${address}`;
    
    if (channel.urlTarget === 'list') {
        return `${baseUrl}/mobile-list.html`;
    }
    
    // 单会话页面
    if (channel.sessionPageType === 'mobile') {
        return `${baseUrl}/mobile.html?sessionId=${sessionId}`;
    }
    return `${baseUrl}/session.html?id=${sessionId}`;
}

function buildListUrl(channel) {
    const address = channel.addressType === 'local' 
        ? `localhost:${PORT}` 
        : (config.mappedAddress || `localhost:${PORT}`);
    return `https://${address}/mobile-list.html`;
}
```

### 5. 前端配置界面

**位置**：`public/index.html`

**设计原则**：
- 使用 **frontend-design skill** 进行 UI 美化
- Tab 标签页形式，每个渠道一个独立 Tab
- 现代化视觉风格，与现有页面风格一致

**UI 结构**：

```
┌─────────────────────────────────────────────────────┐
│  通知设置                                            │
├─────────────────────────────────────────────────────┤
│  [企业微信] [钉钉] [飞书] [CC Client] [Windows]       │
├─────────────────────────────────────────────────────┤
│  ┌───────────────────────────────────────────────┐  │
│  │  [开关] 启用企业微信通知                        │  │
│  │                                               │  │
│  │  地址类型: ○ 本机地址  ● 映射地址               │  │
│  │                                               │  │
│  │  消息合并: [  30  ] 秒 (0=不合并)              │  │
│  │                                               │  │
│  │  跳转目标: ○ 会话列表  ● 单会话页面             │  │
│  │                                               │  │
│  │  单会话页面: ● PC端  ○ 移动端                   │  │
│  │                                               │  │
│  │  Webhook URL: [                              ] │  │
│  └───────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────┘
```

**UI 美化要点**：
1. **Tab 样式**：圆角胶囊式 Tab，选中态有高亮边框和背景色
2. **开关样式**：现代 Toggle Switch 设计，非传统 checkbox
3. **禁用态**：关闭开关时，配置区域整体置灰 + 透明度降低
4. **图标**：每个渠道 Tab 配合对应图标（企业微信/钉钉/飞书 Logo）
5. **动画**：Tab 切换、开关状态切换有过渡动画
6. **响应式**：移动端适配，Tab 横向滚动

**状态管理**：
- 关闭开关时，整个配置区域置灰（disabled 样式）
- 默认所有渠道关闭
- 每个渠道独立保存配置（即使关闭也保留配置值）

---

## API 变更

### GET /api/settings

**响应新增字段**：

```json
{
  "mappedAddress": "example.com:3344",
  "notifyChannels": [...],
  "defaultNotifyOnComplete": true,
  // 保留旧字段用于兼容
  "notifyType": "wecom",
  "webhookUrl": "...",
  "notifyMergeWindow": 30
}
```

### POST /api/settings

**请求体变更**：

```json
{
  "mappedAddress": "example.com:3344",
  "notifyChannels": [
    { "type": "wecom", "enabled": true, ... },
    { "type": "windows", "enabled": true, ... }
  ],
  "defaultNotifyOnComplete": true
}
```

---

## 数据流

### 通知触发流程

```
Session 完成 (notifyOnComplete=true)
    │
    ▼
triggerCompletionNotify(session)
    │
    ▼
遍历 notifyChannels 中 enabled=true 的渠道
    │
    ├─► 渠道 A (mergeWindow=0)
    │       │
    │       ▼
    │   立即发送通知
    │
    └─► 渠道 B (mergeWindow=30)
            │
            ▼
        加入合并队列
            │
            ▼ (30秒后)
        合并发送通知
```

### 配置保存流程

```
前端保存配置
    │
    ▼
POST /api/settings
    │
    ▼
验证必填字段
    │
    ├─► 企业微信: webhookUrl 必填
    ├─► 钉钉: dingtalkWebhookUrl 必填
    ├─► 飞书: feishuWebhookUrl 必填
    └─► CC Client: ccClientApiUrl, ccClientToken, ccClientSessionKey 必填
    │
    ▼
更新 config 对象
    │
    ▼
saveConfig() 持久化
```

---

## 向后兼容策略

### 配置读取

1. 优先读取 `notifyChannels` 新格式
2. 若 `notifyChannels` 不存在，读取旧格式 `notifyType`
3. 将旧格式转换为新格式使用

### 配置保存

1. 保存时统一使用新格式
2. 保留旧字段（notifyType、webhookUrl 等）以便回退

### 迁移脚本

启动时自动执行：

```javascript
// server.js 启动时
migrateNotifyConfig();
```

---

## 新建会话默认通知

### 实现方案

在 `config.json` 中新增 `defaultNotifyOnComplete` 字段，默认值为 `true`。

```javascript
// 创建会话时
const notifyOnComplete = req.body.notifyOnComplete ?? config.defaultNotifyOnComplete ?? false;

// Session 构造函数
const session = new Session(
    id, 
    projectPath, 
    name, 
    notifyOnComplete,  // 使用默认值或用户指定值
    initCommands
);
```

---

## 文件修改清单

| 文件 | 修改内容 |
|------|----------|
| `config.json` | 新增 notifyChannels、defaultNotifyOnComplete 字段 |
| `server.js` | 重构通知发送逻辑，新增配置迁移、多渠道发送、URL 构建等函数 |
| `public/index.html` | 重构配置界面，改为 Tab 切换形式 |

---

## 风险评估

| 风险 | 影响 | 缓解措施 |
|------|------|----------|
| 配置格式变更导致旧配置失效 | 高 | 实现自动迁移脚本，保留旧字段 |
| 多渠道发送延迟 | 中 | 使用 Promise.allSettled 并行发送 |
| 合并队列内存泄漏 | 低 | 定时器清理机制，服务重启时重置 |

---

## 测试要点

1. **配置迁移测试**：旧配置自动转换为新格式
2. **多渠道发送测试**：同时启用多个渠道，验证都能收到通知
3. **合并逻辑测试**：设置不同合并窗口，验证合并/不合并行为
4. **URL 跳转测试**：验证不同配置下的 URL 正确性
5. **兼容性测试**：旧配置格式仍能正常工作
