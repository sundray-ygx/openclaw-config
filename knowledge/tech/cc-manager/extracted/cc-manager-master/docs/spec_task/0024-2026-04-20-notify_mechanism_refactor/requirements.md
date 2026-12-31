# CC Manager 通知机制重构需求文档

## 需求复杂度评估

**等级**：中等

**判断依据**：
- 涉及配置结构重构（从单一通知类型变为多通知渠道联合配置）
- 需要修改前端配置界面和后端配置处理逻辑
- 需要调整通知发送流程以支持多渠道并行发送
- 功能点相对独立，不影响现有核心业务逻辑

## 项目背景

当前 CC Manager 支持多种通知渠道（企业微信、钉钉、飞书、CC Client、Windows 原生通知），但存在以下限制：
1. **单渠道限制**：`notifyType` 只能选择一种通知类型，无法同时启用多个渠道
2. **地址配置全局化**：`mappedAddress` 为全局配置，所有通知渠道共用
3. **合并配置全局化**：`notifyMergeWindow` 为全局配置，无法针对不同渠道个性化设置
4. **URL 跳转不够灵活**：无法区分合并消息和单条消息的跳转目标，也无法选择 PC 端或移动端页面

## 需求概述

重构通知机制，实现通知渠道的联合配置，支持每个渠道独立配置地址类型、合并策略、跳转目标等参数。

---

## REQ-001 通知渠道联合配置

### 用户故事

作为 CC Manager 用户，我想要同时启用多个通知渠道（如企业微信 + Windows 通知），以便在不同场景下都能及时收到任务完成通知。

### 验收标准

- **AC-001.1**：当用户配置多个通知渠道时，系统应同时向所有已启用的渠道发送通知
- **AC-001.2**：只要渠道配置了且处于启用状态，系统必须向该渠道发送通知，不因其他渠道失败而跳过
- **AC-001.3**：当某个渠道发送失败时，系统应记录错误日志，但继续发送其他已启用渠道的通知
- **AC-001.4**：当用户未配置任何通知渠道时，系统应跳过通知发送流程

### 技术约束

- 保持向后兼容：若 `notifyType` 有值且 `notifyChannels` 未配置，则使用原有单渠道逻辑
- 新配置格式采用数组结构，每个元素代表一个通知渠道配置

---

## REQ-002 渠道独立地址配置

### 用户故事

作为 CC Manager 用户，我想要为每个通知渠道独立配置使用本机地址还是映射地址，以便根据不同使用场景提供正确的访问链接。

### 验收标准

- **AC-002.1**：当用户选择"本机地址"时，系统应使用 `localhost:port` 或服务器实际 IP 地址
- **AC-002.2**：当用户选择"映射地址"时，系统应使用配置的 `mappedAddress`
- **AC-002.3**：当用户未指定地址类型时，系统应默认使用映射地址（若已配置）或本机地址

### 配置示例

```json
{
  "notifyChannels": [
    {
      "type": "wecom",
      "enabled": true,
      "addressType": "mapped",
      "webhookUrl": "https://qyapi.weixin.qq.com/webhook/xxx"
    },
    {
      "type": "windows",
      "enabled": true,
      "addressType": "local"
    }
  ]
}
```

---

## REQ-003 渠道独立合并配置

### 用户故事

作为 CC Manager 用户，我想要为每个通知渠道独立配置消息合并策略，以便满足不同渠道的消息展示需求（如企业微信适合合并，Windows 通知适合单条）。

### 验收标准

- **AC-003.1**：当用户启用消息合并并设置合并时间窗口时，系统应在指定时间窗口内收集完成通知，合并为一条消息发送
- **AC-003.2**：当用户禁用消息合并（合并时间窗口为 0）时，系统应立即发送单条通知
- **AC-003.3**：当未设置合并时间窗口时，系统应默认不合并（立即发送）

### 配置示例

```json
{
  "notifyChannels": [
    {
      "type": "wecom",
      "enabled": true,
      "mergeWindow": 30
    },
    {
      "type": "windows",
      "enabled": true,
      "mergeWindow": 0
    }
  ]
}
```

---

## REQ-004 合并消息 URL 跳转规则

### 用户故事

作为 CC Manager 用户，我想要合并消息点击后跳转到会话列表页面，以便查看所有已完成的会话状态。

### 验收标准

- **AC-004.1**：当发送合并通知时，系统应将 URL 设置为会话列表页面（`/index.html` 或 `/mobile-list.html`）
- **AC-004.2**：当用户配置地址类型为本机地址时，合并消息 URL 应使用本机地址
- **AC-004.3**：当用户配置地址类型为映射地址时，合并消息 URL 应使用映射地址

---

## REQ-005 非合并消息 URL 跳转选择

### 用户故事

作为 CC Manager 用户，我想要为非合并消息配置跳转目标（会话列表页面或单会话页面），以便根据使用习惯快速定位到合适的页面。

### 验收标准

- **AC-005.1**：当用户选择"会话列表页面"时，系统应将 URL 设置为 `/index.html`（PC 端）或 `/mobile-list.html`（移动端）
- **AC-005.2**：当用户选择"单会话页面"时，系统应将 URL 设置为包含会话 ID 的详情页面
- **AC-005.3**：当用户未选择跳转目标时，系统应默认跳转到单会话页面（保持现有行为）

---

## REQ-006 单会话页面类型选择

### 用户故事

作为 CC Manager 用户，我想要选择单会话页面的类型（PC 端或移动端），以便在不同设备上获得最佳浏览体验。

### 验收标准

- **AC-006.1**：当用户选择"PC 会话页面"时，系统应将 URL 设置为 `/session.html?id=xxx`（PC 单会话页面）
- **AC-006.2**：当用户选择"移动端会话页面"时，系统应将 URL 设置为 `/mobile.html?sessionId=xxx`
- **AC-006.3**：当用户未选择页面类型时，系统应默认使用 PC 会话页面

### 配置示例

```json
{
  "notifyChannels": [
    {
      "type": "windows",
      "enabled": true,
      "urlTarget": "session",
      "sessionPageType": "mobile"
    }
  ]
}
```

---

## REQ-007 配置界面重构

### 用户故事

作为 CC Manager 用户，我想要在配置页面直观地管理多个通知渠道及其独立配置，以便快速调整各渠道参数。

### 验收标准

- **AC-007.1**：当用户访问配置页面时，系统应以 Tab 标签页形式展示各通知渠道，每个渠道一个独立 Tab
- **AC-007.2**：每个渠道 Tab 应包含独立的"启用/关闭"开关按钮，点击关闭时整个渠道配置区域置灰
- **AC-007.3**：默认所有渠道均为关闭状态，用户需手动开启需要的渠道
- **AC-007.4**：当用户保存配置时，系统应验证必填项（如企业微信的 webhookUrl）
- **AC-007.5**：当用户配置新格式时，系统应保留对旧配置格式的兼容支持

---

## REQ-008 新建会话默认开启通知

### 用户故事

作为 CC Manager 用户，我想要新建会话时默认开启完成通知，以便减少手动操作，提升易用性。

### 验收标准

- **AC-008.1**：当用户新建会话时，系统应默认将 `notifyOnComplete` 设置为 `true`
- **AC-008.2**：当用户不希望收到通知时，可在创建会话时或会话详情中手动关闭
- **AC-008.3**：默认开启通知的行为应仅在有已配置的通知渠道时生效

---

## 非功能性需求

### 兼容性

- **NFR-001**：系统应向后兼容旧的 `notifyType` 配置格式，自动转换为新的渠道配置
- **NFR-002**：系统应保留现有的全局 `mappedAddress` 配置，作为各渠道地址的默认值

### 可维护性

- **NFR-003**：新增通知渠道类型时，应只需修改配置结构和发送函数，无需修改核心流程

### 性能

- **NFR-004**：多渠道并行发送通知时，单个渠道的延迟不应影响其他渠道的发送速度

---

## 配置结构设计（草案）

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
      "type": "dingtalk",
      "enabled": false,
      "addressType": "local",
      "mergeWindow": 0,
      "urlTarget": "session",
      "sessionPageType": "mobile",
      "dingtalkWebhookUrl": "https://oapi.dingtalk.com/robot/send?access_token=xxx"
    },
    {
      "type": "feishu",
      "enabled": false,
      "addressType": "mapped",
      "mergeWindow": 60,
      "urlTarget": "list",
      "feishuWebhookUrl": "https://open.feishu.cn/open-apis/bot/v2/hook/xxx"
    },
    {
      "type": "cc-client",
      "enabled": false,
      "addressType": "local",
      "mergeWindow": 0,
      "urlTarget": "session",
      "sessionPageType": "pc",
      "ccClientApiUrl": "http://localhost:8080/api",
      "ccClientToken": "xxx",
      "ccClientSessionKey": "xxx"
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
  ]
}
```

### 配置字段说明

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| type | string | 是 | 渠道类型：wecom/dingtalk/feishu/cc-client/windows |
| enabled | boolean | 是 | 是否启用该渠道 |
| addressType | string | 否 | 地址类型：local（本机地址）/ mapped（映射地址），默认 mapped |
| mergeWindow | number | 否 | 合并时间窗口（秒），0 表示不合并，默认 0 |
| urlTarget | string | 否 | 跳转目标：list（会话列表）/ session（单会话），默认 session |
| sessionPageType | string | 否 | 单会话页面类型：pc / mobile，仅 urlTarget=session 时有效，默认 pc |
