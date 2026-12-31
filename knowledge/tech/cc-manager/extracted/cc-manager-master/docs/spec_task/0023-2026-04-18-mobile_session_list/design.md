# 移动端会话列表页面 设计文档

**需求复杂度**：简单

## 介绍

本文档描述移动端会话列表页面的技术实现方案，包括新建 `mobile-list.html` 和修改 `mobile.html` 添加返回按钮。

---

## 技术方案

### 整体架构

```
┌─────────────────────────────────────────────────────────────┐
│                      移动端页面架构                           │
├─────────────────────────────────────────────────────────────┤
│  mobile-list.html          mobile.html?sessionId=xxx        │
│  ┌─────────────────────┐   ┌─────────────────────────────┐ │
│  │  Header: 刷新按钮   │   │  Header: 返回按钮 + 会话信息  │ │
│  ├─────────────────────┤   ├─────────────────────────────┤ │
│  │                     │   │                             │ │
│  │   会话卡片列表      │←──│      终端显示区域            │ │
│  │                     │   │                             │ │
│  │   ┌───────────────┐ │   ├─────────────────────────────┤ │
│  │   │ 会话卡片      │ │   │                             │ │
│  │   │ (新完成样式)  │ │   │      快捷键工具栏            │ │
│  │   └───────────────┘ │   │                             │ │
│  │                     │   └─────────────────────────────┘ │
│  └─────────────────────┘                                   │
└─────────────────────────────────────────────────────────────┘
```

---

## 模块设计

### 模块1：mobile-list.html（新建）

**目标**：创建移动端会话列表页面

**页面结构**：

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <title>会话列表 - CC Remote</title>
    <style>
        /* 复用 mobile.html 的 CSS 变量和基础样式 */
        :root {
            --terminal-bg: #000000;
            --terminal-fg: #e2e8f0;
            --header-bg: #1a1a2e;
            --border-color: #2d2d44;
            --status-idle: #4ade80;
            --status-active: #facc15;
        }
        
        /* 页面头部 */
        .page-header { ... }
        
        /* 会话卡片 */
        .session-card { ... }
        
        /* 新完成状态样式 */
        .session-card.newly-completed {
            background: linear-gradient(90deg, rgba(34, 197, 94, 0.2) 0%, transparent 100%);
            animation: newly-completed-pulse 2s ease-in-out infinite;
        }
        
        /* 空状态 */
        .empty-state { ... }
    </style>
</head>
<body>
    <header class="page-header">
        <h1>会话列表</h1>
        <button id="refreshBtn">刷新</button>
    </header>
    <main class="session-list" id="sessionList"></main>
    <script>...</script>
</body>
</html>
```

**数据流程**：

```
页面加载 → GET /api/sessions → 渲染会话列表 → 检查 newlyCompletedSessions → 应用样式
    ↑                                                              ↓
    └──────────────────── 点击刷新按钮 ←───────────────────────────┘
```

**会话卡片结构**：

```html
<div class="session-card ${statusClass} ${isNewlyCompleted ? 'newly-completed' : ''}" 
     data-session-id="${session.id}">
    <div class="card-header">
        <span class="status-dot ${statusClass}"></span>
        <span class="session-name">${session.name}</span>
    </div>
    <div class="card-meta">
        <span class="session-path">${session.projectPath}</span>
        <span class="session-time">${formatTime(session.createdAt)}</span>
    </div>
</div>
```

**状态样式映射**：

| 状态 | CSS 类 | 颜色 | 特殊效果 |
|------|--------|------|----------|
| active | `.active` | 黄色 (#facc15) | 无 |
| idle | `.idle` | 绿色 (#4ade80) | 无 |
| 新完成 | `.newly-completed` | 绿色渐变背景 | 脉冲动画 |

---

### 模块2：mobile.html 修改（添加返回按钮）

**目标**：在会话详情页顶部添加返回按钮

**修改位置**：`.session-header` 区域

**修改前**：

```html
<header class="session-header">
    <div class="session-name" id="sessionName">加载中...</div>
    <div class="session-meta">...</div>
</header>
```

**修改后**：

```html
<header class="session-header">
    <div class="header-top">
        <button class="back-btn" onclick="goBack()">←</button>
        <div class="session-name" id="sessionName">加载中...</div>
    </div>
    <div class="session-meta">...</div>
</header>
```

**新增样式**：

```css
.header-top {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 4px;
}

.back-btn {
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    background: var(--button-bg);
    border: none;
    border-radius: 6px;
    color: var(--terminal-fg);
    font-size: 18px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
}

.session-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
```

**返回逻辑**：

```javascript
function goBack() {
    // 移除该会话的新完成标记
    const newlyCompleted = new Set(JSON.parse(localStorage.getItem('newlyCompletedSessions') || '[]'));
    if (newlyCompleted.has(currentSessionId)) {
        newlyCompleted.delete(currentSessionId);
        localStorage.setItem('newlyCompletedSessions', JSON.stringify([...newlyCompleted]));
    }
    // 跳转到列表页
    window.location.href = '/mobile-list.html';
}
```

---

## 数据同步方案

### 新完成状态同步

**数据存储**：`localStorage.newlyCompletedSessions`

**同步机制**：

```
┌─────────────────────────────────────────────────────────────┐
│                    localStorage 同步                         │
├─────────────────────────────────────────────────────────────┤
│  PC 主界面 (index.html)                                      │
│  ├── 会话 active → idle 时添加 ID                            │
│  └── 点击会话时移除 ID                                        │
│                                                              │
│  移动端列表 (mobile-list.html)                               │
│  ├── 渲染时读取 ID 列表                                       │
│  └── 应用新完成样式                                           │
│                                                              │
│  移动端详情 (mobile.html)                                     │
│  └── 返回时移除 ID                                            │
└─────────────────────────────────────────────────────────────┘
```

---

## API 接口

### GET /api/sessions

**请求**：无参数

**响应**：

```json
{
  "sessions": [
    {
      "id": "abc123...",
      "name": "会话名称",
      "projectPath": "/path/to/project",
      "status": "idle",
      "createdAt": "2026-04-18T10:00:00.000Z",
      "outputLines": 100,
      "snapshotCount": 0
    }
  ]
}
```

---

## 响应式设计

### 断点设置

| 设备 | 宽度范围 | 字体大小 | 卡片间距 |
|------|----------|----------|----------|
| 手机 | 320px - 599px | 14px | 8px |
| 平板 | 600px+ | 15px | 12px |

### 触控优化

- 最小触控区域：44x44px
- 点击反馈：`active` 状态背景变化
- 防止双击缩放
- 防止 pinch 缩放

---

## 文件清单

| 文件 | 操作 | 说明 |
|------|------|------|
| `public/mobile-list.html` | 新建 | 移动端会话列表页面 |
| `public/mobile.html` | 修改 | 添加返回按钮和相关样式 |
