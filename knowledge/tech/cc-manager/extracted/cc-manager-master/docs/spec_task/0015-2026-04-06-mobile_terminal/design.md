# 移动端终端会话页面 设计文档

## 设计目标

创建一个极简的移动端终端控制页面，复用现有 WebSocket 协议和终端渲染技术，专注于单会话控制场景。

---

## 技术架构

### 整体架构

```
┌─────────────────────────────────────────────────────────┐
│                    mobile.html                          │
├─────────────────────────────────────────────────────────┤
│  ┌─────────────────────────────────────────────────┐   │
│  │              会话介绍栏 (Header)                 │   │
│  │  会话名称 | 项目路径 | 状态                      │   │
│  └─────────────────────────────────────────────────┘   │
│                                                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │                                                 │   │
│  │              xterm.js 终端                      │   │
│  │              (全屏自适应)                       │   │
│  │                                                 │   │
│  └─────────────────────────────────────────────────┘   │
│                                                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │              快捷键工具栏 (Toolbar)              │   │
│  │  [Ctrl+C] [Ctrl+D] [Tab] [↑] [↓] [←] [→] [Esc] │   │
│  └─────────────────────────────────────────────────┘   │
│                                                         │
└─────────────────────────────────────────────────────────┘
                          │
                          │ WebSocket
                          ▼
┌─────────────────────────────────────────────────────────┐
│                   server.js (无修改)                    │
│              复用现有 WebSocket 服务                    │
└─────────────────────────────────────────────────────────┘
```

### 文件清单

| 文件 | 类型 | 说明 |
|------|------|------|
| `public/mobile.html` | 新增 | 移动端终端页面，包含 HTML/CSS/JS |
| `server.js` | 无修改 | 复用现有 WebSocket 服务 |

---

## 详细设计

### 1. 页面布局设计

#### 1.1 HTML 结构

```html
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <title>终端 - CC Remote</title>
    <!-- xterm.js -->
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/xterm@5.3.0/css/xterm.css">
    <script src="https://cdn.jsdelivr.net/npm/xterm@5.3.0/lib/xterm.min.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/xterm-addon-fit@0.8.0/lib/xterm-addon-fit.min.js"></script>
</head>
<body>
    <!-- 会话介绍栏 -->
    <header class="session-header">
        <div class="session-name">会话名称</div>
        <div class="session-meta">
            <span class="session-status">空闲</span>
            <span class="session-path">/path/to/project</span>
        </div>
    </header>
    
    <!-- 终端容器 -->
    <main class="terminal-container" id="terminalContainer"></main>
    
    <!-- 快捷键工具栏 -->
    <footer class="shortcut-toolbar">
        <button data-key="ctrl+c">Ctrl+C</button>
        <button data-key="ctrl+d">Ctrl+D</button>
        <button data-key="tab">Tab</button>
        <button data-key="up">↑</button>
        <button data-key="down">↓</button>
        <button data-key="left">←</button>
        <button data-key="right">→</button>
        <button data-key="escape">Esc</button>
    </footer>
</body>
</html>
```

#### 1.2 CSS 布局

```css
* {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
}

html, body {
    height: 100%;
    overflow: hidden;
    background: #000;
    color: #e2e8f0;
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
}

body {
    display: flex;
    flex-direction: column;
}

/* 会话介绍栏 */
.session-header {
    flex-shrink: 0;
    padding: 8px 12px;
    background: #1a1a2e;
    border-bottom: 1px solid #2d2d44;
}

.session-name {
    font-size: 14px;
    font-weight: 500;
    color: #e2e8f0;
}

.session-meta {
    display: flex;
    gap: 8px;
    font-size: 12px;
    color: #64748b;
    margin-top: 2px;
}

.session-status {
    color: #4ade80;  /* idle: 绿色 */
}

.session-status.active {
    color: #facc15;  /* active: 黄色 */
}

/* 终端容器 */
.terminal-container {
    flex: 1;
    overflow: hidden;
}

/* 快捷键工具栏 */
.shortcut-toolbar {
    flex-shrink: 0;
    display: flex;
    gap: 4px;
    padding: 8px;
    background: #1a1a2e;
    border-top: 1px solid #2d2d44;
    overflow-x: auto;
}

.shortcut-toolbar button {
    min-width: 44px;
    height: 44px;
    background: #2d2d44;
    border: none;
    border-radius: 6px;
    color: #e2e8f0;
    font-size: 12px;
    cursor: pointer;
    touch-action: manipulation;
}

.shortcut-toolbar button:active {
    background: #3d3d54;
}
```

---

### 2. 终端配置设计

复用主页面终端配置，针对移动端优化：

```javascript
const terminal = new Terminal({
    theme: {
        background: '#000000',
        foreground: '#e2e8f0',
        cursor: '#e2e8f0',
        cursorAccent: '#000000',
        selectionBackground: '#1e3a5f',
        // ... 其他颜色与主页面一致
    },
    fontFamily: 'SF Mono, Fira Code, Consolas, monospace',
    fontSize: 14,           // 移动端最小可读字号
    lineHeight: 1.2,
    cursorBlink: true,
    cursorStyle: 'block',
    scrollback: 10000,      // 移动端适当减少缓冲区
    allowProposedApi: true
});
```

---

### 3. WebSocket 通信设计

#### 3.1 连接流程

```
1. 页面加载 → 解析 URL 参数获取 sessionId
2. 建立 WebSocket 连接
3. 发送 subscribe 消息订阅会话
4. 接收 output 消息渲染终端
5. 用户输入 → 发送 input 消息
```

#### 3.2 消息格式（复用现有协议）

**订阅会话**：
```json
{
    "type": "subscribe",
    "sessionId": "xxx-xxx-xxx"
}
```

**发送输入**：
```json
{
    "type": "input",
    "sessionId": "xxx-xxx-xxx",
    "input": "ls -la\n"
}
```

**接收输出**：
```json
{
    "type": "output",
    "sessionId": "xxx-xxx-xxx",
    "data": {
        "content": "total 0\n",
        "timestamp": "2026-04-06T10:00:00.000Z"
    }
}
```

**终端尺寸调整**：
```json
{
    "type": "resize",
    "sessionId": "xxx-xxx-xxx",
    "cols": 80,
    "rows": 24
}
```

---

### 4. 快捷键工具栏设计

#### 4.1 快捷键映射

| 按钮 | 发送字符 | 说明 |
|------|----------|------|
| Ctrl+C | `\x03` | 中断信号 |
| Ctrl+D | `\x04` | EOF 信号 |
| Tab | `\x09` | 自动补全 |
| ↑ | `\x1b[A` | 上箭头 |
| ↓ | `\x1b[B` | 下箭头 |
| ← | `\x1b[D` | 左箭头 |
| → | `\x1b[C` | 右箭头 |
| Esc | `\x1b` | Escape |

#### 4.2 实现代码

```javascript
const KEY_MAP = {
    'ctrl+c': '\x03',
    'ctrl+d': '\x04',
    'tab': '\x09',
    'up': '\x1b[A',
    'down': '\x1b[B',
    'left': '\x1b[D',
    'right': '\x1b[C',
    'escape': '\x1b'
};

document.querySelector('.shortcut-toolbar').addEventListener('click', (e) => {
    if (e.target.tagName === 'BUTTON') {
        const key = e.target.dataset.key;
        const char = KEY_MAP[key];
        if (char && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
                type: 'input',
                sessionId: currentSessionId,
                input: char
            }));
        }
    }
});
```

---

### 5. URL 参数设计

#### 5.1 参数格式

```
/mobile.html?sessionId=xxx-xxx-xxx
```

#### 5.2 参数解析

```javascript
function getSessionIdFromUrl() {
    const params = new URLSearchParams(window.location.search);
    return params.get('sessionId');
}
```

#### 5.3 无参数处理

当 URL 不包含 sessionId 时，显示简单输入框让用户输入：

```html
<div class="session-prompt">
    <input type="text" id="sessionIdInput" placeholder="输入会话 ID">
    <button onclick="connectToSession()">连接</button>
</div>
```

---

### 6. 响应式适配

#### 6.1 尺寸调整策略

```javascript
// 监听 resize 事件
window.addEventListener('resize', () => {
    if (terminal && fitAddon) {
        fitAddon.fit();
        // 通知服务端终端尺寸变化
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
                type: 'resize',
                sessionId: currentSessionId,
                cols: terminal.cols,
                rows: terminal.rows
            }));
        }
    }
});
```

#### 6.2 触摸优化

```javascript
// 防止双击缩放
document.addEventListener('dblclick', (e) => {
    e.preventDefault();
}, { passive: false });

// 防止 pinch 缩放
document.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1) {
        e.preventDefault();
    }
}, { passive: false });
```

---

### 7. 会话状态同步

#### 7.1 状态监听

```javascript
case 'status_change':
    if (data.sessionId === currentSessionId) {
        updateSessionStatus(data.status);
    }
    break;
```

#### 7.2 状态显示

```javascript
function updateSessionStatus(status) {
    const statusEl = document.querySelector('.session-status');
    statusEl.textContent = status === 'active' ? '运行中' : '空闲';
    statusEl.className = 'session-status' + (status === 'active' ? ' active' : '');
}
```

---

### 8. 获取会话信息

由于移动端页面只订阅一个会话，需要从服务端获取会话元信息（名称、路径等）。

#### 8.1 新增消息类型（可选）

可以通过现有 API 获取会话列表：

```javascript
// 方案1：复用现有 /api/sessions 接口
fetch('/api/sessions')
    .then(res => res.json())
    .then(sessions => {
        const session = sessions.find(s => s.id === currentSessionId);
        if (session) {
            updateSessionInfo(session);
        }
    });
```

#### 8.2 从订阅响应获取

服务端在 `subscribed` 消息中返回会话信息：

```json
{
    "type": "subscribed",
    "sessionId": "xxx-xxx-xxx",
    "session": {
        "name": "会话名称",
        "projectPath": "/path/to/project",
        "status": "idle"
    }
}
```

**注意**：此方案需要轻微修改服务端 `subscribed` 消息，但改动极小。

---

## 依赖关系

| 依赖 | 版本 | 用途 |
|------|------|------|
| xterm.js | 5.3.0 | 终端渲染 |
| xterm-addon-fit | 0.8.0 | 终端尺寸自适应 |

---

## 移动端兼容性设计

### 目标设备

| 设备类型 | 浏览器 | 屏幕尺寸 | 特殊考虑 |
|---------|--------|---------|---------|
| iPad (竖屏) | Safari | 768px ~ 1024px | 横竖屏切换、外接键盘 |
| iPad (横屏) | Safari | 1024px ~ 1366px | 大屏适配、分屏模式 |
| Android 手机 | Chrome | 320px ~ 480px | 虚拟键盘、小屏适配 |
| Android 平板 | Chrome | 600px ~ 1024px | 多种分辨率 |

### 问题分析

经过分析，主页面在移动端存在以下问题：

1. **侧边栏无打开方式**：在 768px 以下，侧边栏被隐藏（translateX(-100%)），但没有菜单按钮来打开它
2. **布局依赖桌面端假设**：主页面为多会话管理设计，不适合移动端单会话场景

### 解决方案

移动端页面采用**完全独立设计**，不依赖侧边栏：

| 问题 | 解决方案 |
|------|----------|
| 无侧边栏菜单 | 移动端页面无需侧边栏，通过 URL 参数指定会话 |
| iOS Safari 100vh 问题 | 使用 `position: fixed` + `flex` 布局，避免使用 vh |
| 虚拟键盘遮挡 | 监听 `visualViewport` API 调整布局 |
| 触摸缩放 | 设置 `user-scalable=no` 禁止缩放 |
| 终端高度计算 | 使用 `position: absolute` + 四方向定位 |

### iOS Safari 特殊处理

```css
/* iOS Safari 100vh 问题修复 */
html, body {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
}

/* 使用 flex 布局自动分配高度 */
body {
    display: flex;
    flex-direction: column;
}
```

### Android Chrome 特殊处理

```css
/* Android Chrome 100vh 问题修复 */
@supports (-webkit-appearance: none) and (not (overflow: -webkit-paged-x)) {
    /* 非 Safari 浏览器使用 dvh */
    body {
        height: 100dvh;
    }
}
```

### 虚拟键盘处理（iOS + Android）

```javascript
// 监听虚拟键盘弹出（兼容 iOS 和 Android）
function setupKeyboardHandler() {
    // 方案1：visualViewport API（推荐，iOS Safari 和 Android Chrome 均支持）
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', () => {
            const viewportHeight = window.visualViewport.height;
            document.body.style.height = `${viewportHeight}px`;
            
            // 延迟调整终端尺寸，等待布局稳定
            setTimeout(() => {
                if (terminal && fitAddon) {
                    fitAddon.fit();
                    // 通知服务端终端尺寸变化
                    if (ws && ws.readyState === WebSocket.OPEN) {
                        ws.send(JSON.stringify({
                            type: 'resize',
                            sessionId: currentSessionId,
                            cols: terminal.cols,
                            rows: terminal.rows
                        }));
                    }
                }
            }, 100);
        });
    }
    
    // 方案2：resize 事件兜底
    window.addEventListener('resize', () => {
        setTimeout(() => {
            if (terminal && fitAddon) {
                fitAddon.fit();
            }
        }, 100);
    });
}
```

### 横竖屏切换处理（iPad）

```javascript
// 监听屏幕方向变化
window.addEventListener('orientationchange', () => {
    // 延迟执行，等待浏览器完成旋转
    setTimeout(() => {
        if (terminal && fitAddon) {
            fitAddon.fit();
            if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({
                    type: 'resize',
                    sessionId: currentSessionId,
                    cols: terminal.cols,
                    rows: terminal.rows
                }));
            }
        }
    }, 200);
});
```

### viewport 配置（通用）

```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
```

### 字体大小适配

| 设备 | 基础字号 | 终端字号 |
|------|---------|---------|
| 手机 (< 600px) | 12px | 14px |
| 平板 (600px ~ 1024px) | 14px | 16px |
| 大屏 (> 1024px) | 14px | 16px |

```css
/* 响应式字体 */
:root {
    --font-size-base: 14px;
    --font-size-terminal: 14px;
}

@media (min-width: 600px) {
    :root {
        --font-size-base: 14px;
        --font-size-terminal: 16px;
    }
}

@media (min-width: 1024px) {
    :root {
        --font-size-base: 14px;
        --font-size-terminal: 16px;
    }
}
```

### 快捷键工具栏适配

```css
/* 手机端：小按钮，紧凑排列 */
@media (max-width: 599px) {
    .shortcut-toolbar button {
        min-width: 40px;
        height: 40px;
        font-size: 11px;
    }
}

/* 平板端：大按钮，宽松排列 */
@media (min-width: 600px) {
    .shortcut-toolbar {
        gap: 8px;
        padding: 12px;
    }
    
    .shortcut-toolbar button {
        min-width: 50px;
        height: 44px;
        font-size: 13px;
    }
}
```

---

## 风险评估

| 风险 | 影响 | 缓解措施 |
|------|------|----------|
| 移动端虚拟键盘遮挡终端 | 高 | 使用 visualViewport API 动态调整高度 |
| iOS Safari 100vh 问题 | 高 | 使用 fixed + flex 布局代替 vh |
| 触摸滚动与终端选择冲突 | 低 | xterm.js 已处理，无需额外处理 |
| Android Chrome 兼容性 | 中 | 使用标准 CSS，避免浏览器前缀 |
