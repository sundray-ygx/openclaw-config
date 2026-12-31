# CC Manager 通知机制重构 - 任务列表

## 任务概览

| 阶段 | 任务数 | 状态 |
|------|--------|------|
| 后端配置结构 | 3 | ✅ 已完成 |
| 后端通知发送逻辑 | 4 | ✅ 已完成 |
| 前端配置界面 | 3 | ✅ 已完成 |
| 测试验证 | 2 | ⏳ 待开始 |

---

## 阶段1：后端配置结构 ✅

### Task 1.1：定义新配置结构 ✅

**目标**：在 config.json 中定义 notifyChannels 数组结构

**涉及文件**：
- `config.json`

**验收标准**：
- [x] config.json 包含 notifyChannels 数组
- [x] config.json 包含 defaultNotifyOnComplete 字段

---

### Task 1.2：实现配置迁移函数

**目标**：启动时自动将旧配置格式迁移为新格式

**涉及文件**：
- `server.js`

**实施步骤**：
1. 新增 `migrateNotifyConfig()` 函数
2. 检测 `notifyType` 存在且 `notifyChannels` 不存在时触发迁移
3. 调用 `buildChannelConfigFromLegacy()` 构建渠道配置
4. 迁移后保存配置文件

**代码示例**：

```javascript
function migrateNotifyConfig() {
    if (config.notifyType && !config.notifyChannels) {
        console.log('[Config] Migrating notify config to new format...');
        const channelConfig = buildChannelConfigFromLegacy(config);
        config.notifyChannels = [channelConfig];
        // 不删除旧字段，保持兼容
        saveConfig();
        console.log('[Config] Migration complete');
    }
}

function buildChannelConfigFromLegacy(config) {
    const type = config.notifyType;
    if (type === 'none') {
        return { type: 'wecom', enabled: false, addressType: 'mapped', mergeWindow: 0, urlTarget: 'session' };
    }
    const channel = {
        type,
        enabled: true,
        addressType: 'mapped',
        mergeWindow: config.notifyMergeWindow || 0,
        urlTarget: 'session',
        sessionPageType: 'pc'
    };
    // 复制渠道特有字段
    if (type === 'wecom' && config.webhookUrl) channel.webhookUrl = config.webhookUrl;
    if (type === 'dingtalk') {
        if (config.dingtalkWebhookUrl) channel.dingtalkWebhookUrl = config.dingtalkWebhookUrl;
        if (config.dingtalkSecret) channel.dingtalkSecret = config.dingtalkSecret;
    }
    if (type === 'feishu' && config.feishuWebhookUrl) channel.feishuWebhookUrl = config.feishuWebhookUrl;
    if (type === 'cc-client') {
        if (config.ccClientApiUrl) channel.ccClientApiUrl = config.ccClientApiUrl;
        if (config.ccClientToken) channel.ccClientToken = config.ccClientToken;
        if (config.ccClientSessionKey) channel.ccClientSessionKey = config.ccClientSessionKey;
    }
    if (type === 'windows' && config.windowsNotify) {
        channel.windowsNotify = config.windowsNotify;
    }
    return channel;
}
```

**验收标准**：
- [ ] 旧配置 notifyType=wecom 自动迁移为 notifyChannels 数组
- [ ] 迁移后配置格式正确
- [ ] 日志输出迁移信息

---

### Task 1.3：更新配置 API

**目标**：修改 `/api/settings` 接口支持新配置格式

**涉及文件**：
- `server.js`

**实施步骤**：
1. 修改 `GET /api/settings` 返回 notifyChannels 和 defaultNotifyOnComplete
2. 修改 `POST /api/settings` 接收并保存 notifyChannels 数组
3. 保存时验证必填字段（如 wecom 的 webhookUrl）

**代码示例**：

```javascript
// POST /api/settings
app.post('/api/settings', (req, res) => {
    const { mappedAddress, notifyChannels, defaultNotifyOnComplete } = req.body;
    
    if (mappedAddress !== undefined) config.mappedAddress = mappedAddress;
    
    // 验证并保存 notifyChannels
    if (notifyChannels !== undefined) {
        // 验证必填字段
        for (const channel of notifyChannels) {
            if (channel.enabled) {
                const error = validateChannelConfig(channel);
                if (error) {
                    return res.status(400).json({ error });
                }
            }
        }
        config.notifyChannels = notifyChannels;
    }
    
    if (defaultNotifyOnComplete !== undefined) {
        config.defaultNotifyOnComplete = defaultNotifyOnComplete;
    }
    
    saveConfig();
    res.json({ success: true, config });
});

function validateChannelConfig(channel) {
    if (channel.type === 'wecom' && !channel.webhookUrl) {
        return '企业微信通知需要配置 Webhook URL';
    }
    if (channel.type === 'dingtalk' && !channel.dingtalkWebhookUrl) {
        return '钉钉通知需要配置 Webhook URL';
    }
    if (channel.type === 'feishu' && !channel.feishuWebhookUrl) {
        return '飞书通知需要配置 Webhook URL';
    }
    if (channel.type === 'cc-client') {
        if (!channel.ccClientApiUrl || !channel.ccClientToken || !channel.ccClientSessionKey) {
            return 'CC Client 通知需要配置完整 API 信息';
        }
    }
    return null;
}
```

**验收标准**：
- [ ] GET /api/settings 返回新配置字段
- [ ] POST /api/settings 正确保存 notifyChannels
- [ ] 必填字段验证生效

---

## 阶段2：后端通知发送逻辑

### Task 2.1：实现渠道独立合并队列

**目标**：每个通知渠道拥有独立的合并队列和定时器

**涉及文件**：
- `server.js`

**实施步骤**：
1. 新增 `channelQueues` Map 管理各渠道队列
2. 实现 `getOrCreateQueue()` 函数
3. 实现 `enqueueNotify()` 和 `flushQueue()` 函数
4. 替换原有的全局 `notifyQueue` 对象

**代码示例**：

```javascript
// 渠道合并队列管理
const channelQueues = new Map();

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
    const queue = getOrCreateQueue(channel.type, mergeWindow);
    
    if (mergeWindow <= 0) {
        // 不合并，立即发送
        const notifyData = buildNotifyData(channel, session, task);
        await sendToChannel(channel, notifyData);
        session.notifyOnComplete = false;
        return;
    }
    
    // 加入队列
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
    
    // 重置所有会话的通知标记
    sessions.forEach(item => {
        item.session.notifyOnComplete = false;
    });
    
    const notifyData = buildMergedNotifyData(channel, sessions);
    await sendToChannel(channel, notifyData);
}
```

**验收标准**：
- [ ] 不同渠道的合并队列相互独立
- [ ] 合并窗口到期后正确发送合并通知
- [ ] 会话 notifyOnComplete 状态正确重置

---

### Task 2.2：实现 URL 构建器

**目标**：根据渠道配置构建通知跳转 URL

**涉及文件**：
- `server.js`

**实施步骤**：
1. 实现 `buildSessionUrl()` 函数
2. 实现 `buildListUrl()` 函数
3. 根据地址类型、跳转目标、页面类型生成正确 URL

**代码示例**：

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

**验收标准**：
- [ ] 本机地址生成 localhost:port 格式 URL
- [ ] 映射地址使用 config.mappedAddress
- [ ] PC 单会话页面为 /session.html?id=xxx
- [ ] 移动端单会话页面为 /mobile.html?sessionId=xxx
- [ ] 会话列表页面为 /mobile-list.html

---

### Task 2.3：实现多渠道并行发送

**目标**：遍历所有已启用渠道，并行发送通知

**涉及文件**：
- `server.js`

**实施步骤**：
1. 重构 `triggerCompletionNotify()` 函数
2. 新增 `sendNotifyToAllChannels()` 函数
3. 使用 `Promise.allSettled` 并行发送
4. 每个渠道独立处理合并逻辑

**代码示例**：

```javascript
async function triggerCompletionNotify(session) {
    if (!session.notifyOnComplete) return;
    
    const channels = config.notifyChannels?.filter(c => c.enabled) || [];
    if (channels.length === 0) return;
    
    const task = getSessionTaskInfo(session.id);
    
    // 并行处理所有渠道
    await Promise.allSettled(
        channels.map(channel => enqueueNotify(channel, session, task))
    );
}

async function sendToChannel(channel, notifyData) {
    try {
        switch (channel.type) {
            case 'wecom':
                await sendWecomNotify(channel, notifyData);
                break;
            case 'dingtalk':
                await sendDingtalkNotify(channel, notifyData);
                break;
            case 'feishu':
                await sendFeishuNotify(channel, notifyData);
                break;
            case 'cc-client':
                await sendCcClientNotify(channel, notifyData);
                break;
            case 'windows':
                await sendWindowsNotify(notifyData);
                break;
        }
        console.log(`[Notify] ✅ Sent via ${channel.type}`);
    } catch (error) {
        console.error(`[Notify] ❌ Failed to send via ${channel.type}:`, error.message);
        throw error; // 让 Promise.allSettled 捕获
    }
}
```

**验收标准**：
- [ ] 所有启用渠道都收到通知
- [ ] 单个渠道失败不影响其他渠道
- [ ] 日志记录发送结果

---

### Task 2.4：重构各渠道发送函数

**目标**：将原有 `doSendNotify()` 拆分为各渠道独立函数

**涉及文件**：
- `server.js`

**实施步骤**：
1. 提取 `sendWecomNotify()` 函数
2. 提取 `sendDingtalkNotify()` 函数
3. 提取 `sendFeishuNotify()` 函数
4. 提取 `sendCcClientNotify()` 函数
5. 保留 `sendWindowsNotify()` 函数
6. 删除原有 `doSendNotify()` 函数

**验收标准**：
- [ ] 各渠道发送函数独立且功能正确
- [ ] 原 doSendNotify 调用点已替换

---

## 阶段3：前端配置界面

### Task 3.1：设计 Tab 切换组件

**目标**：使用 frontend-design skill 设计现代化的 Tab 切换 UI

**涉及文件**：
- `public/index.html`

**实施步骤**：
1. 使用 `/frontend-design` skill 生成 UI 设计
2. 创建 5 个渠道 Tab（企业微信、钉钉、飞书、CC Client、Windows）
3. 实现 Tab 切换逻辑
4. 添加渠道图标

**UI 要求**：
- 圆角胶囊式 Tab
- 选中态高亮边框和背景色
- Tab 切换过渡动画
- 移动端横向滚动

**验收标准**：
- [ ] Tab 切换功能正常
- [ ] 样式现代化、美观
- [ ] 移动端适配

---

### Task 3.2：实现渠道配置表单

**目标**：为每个渠道创建独立配置表单

**涉及文件**：
- `public/index.html`

**实施步骤**：
1. 创建渠道配置表单模板
2. 实现 Toggle Switch 开关组件
3. 实现地址类型单选（本机/映射）
4. 实现合并窗口输入框
5. 实现跳转目标选择（会话列表/单会话）
6. 实现单会话页面类型选择（PC/移动端）
7. 实现渠道特有字段输入（webhookUrl 等）

**验收标准**：
- [ ] 所有渠道配置项可正常输入
- [ ] 关闭开关时配置区域置灰
- [ ] 表单验证生效

---

### Task 3.3：实现配置加载与保存

**目标**：前端加载和保存 notifyChannels 配置

**涉及文件**：
- `public/index.html`

**实施步骤**：
1. 修改 `loadSettings()` 函数加载 notifyChannels
2. 遍历 notifyChannels 填充各渠道表单
3. 修改 `saveSettings()` 函数收集表单数据
4. 组装 notifyChannels 数组并发送到后端

**验收标准**：
- [ ] 页面加载时正确显示现有配置
- [ ] 保存配置时正确发送到后端
- [ ] 保存成功后显示提示

---

## 阶段4：测试验证

### Task 4.1：功能测试

**目标**：验证所有需求功能正常工作

**测试用例**：

| 用例 | 操作 | 预期结果 |
|------|------|----------|
| 配置迁移 | 启动服务（旧配置） | 自动迁移为新格式 |
| 多渠道发送 | 启用企业微信+Windows | 两个渠道都收到通知 |
| 合并逻辑 | 设置合并窗口30秒，触发多个会话完成 | 30秒后收到合并通知 |
| URL 本机地址 | 设置地址类型=local | URL 包含 localhost |
| URL 映射地址 | 设置地址类型=mapped | URL 使用 mappedAddress |
| 单会话PC | urlTarget=session, sessionPageType=pc | URL 为 /session.html?id=xxx |
| 单会话移动端 | urlTarget=session, sessionPageType=mobile | URL 为 /mobile.html?sessionId=xxx |
| 会话列表 | urlTarget=list | URL 为 /mobile-list.html |
| 默认通知 | 新建会话 | notifyOnComplete=true |

**验收标准**：
- [ ] 所有测试用例通过

---

### Task 4.2：部署验证

**目标**：部署到测试环境并验证功能

**实施步骤**：
1. 执行 `./deploy.sh` 部署
2. 访问 http://localhost:3344/index.html
3. 配置通知渠道
4. 创建会话并触发完成通知
5. 验证通知发送成功

**验收标准**：
- [ ] 部署成功
- [ ] 配置界面正常显示
- [ ] 通知发送成功

---

## 完成标记

- [ ] 所有任务完成
- [ ] 测试通过
- [ ] 部署验证通过
