# CC Session Manager Enhancement 设计文档

## 1. 设计概述

### 1.1 设计目标

基于 requirements.md 中的需求，设计实现方案，确保：
- 目录选择功能简洁易用
- 日志保存功能可靠高效
- 状态可视化直观清晰
- 终端显示充分利用空间

### 1.2 技术选型

| 功能模块 | 技术方案 | 说明 |
|----------|----------|------|
| 目录选择 | 原生 `<input webkitdirectory>` | Web 标准方案，兼容性好 |
| 日志存储 | Node.js fs 模块 | 流式写入，异步非阻塞 |
| 状态动画 | CSS @keyframes | 性能优，实现简单 |
| 终端渲染 | xterm.js + FitAddon | 已集成，调整配置 |

---

## 2. 模块设计

### 2.1 目录选择器设计

#### 2.1.1 UI 设计

```
┌─────────────────────────────────────────────────────────────┐
│  创建会话                                                    │
│  ┌─────────────────────────────────────┐  ┌──────────────┐  │
│  │ D:\projects\myapp                   │  │ 浏览...      │  │
│  └─────────────────────────────────────┘  └──────────────┘  │
│  ┌─────────────────────────────────────┐                   │
│  │           创建会话                   │                   │
│  └─────────────────────────────────────┘                   │
│                                                             │
│  快速选择:  📁 桌面  📁 文档  📁 最近项目                   │
└─────────────────────────────────────────────────────────────┘
```

#### 2.1.2 实现方案

**方案说明**：
由于浏览器安全限制，`<input type="file" webkitdirectory>` 只能选择文件夹中的文件，无法直接获取文件夹路径。采用以下组合方案：

1. **主方案**：提供"快速选择"按钮，展示常用目录（桌面、文档、用户目录）
2. **备选方案**：保留手动输入，但提供路径记忆功能
3. **增强方案**：维护"最近使用"列表，一键选择历史路径

#### 2.1.3 代码实现位置

**前端**：`public/index.html`
- 添加"快速选择"按钮组
- 添加"最近使用"下拉列表
- 路径记忆存储到 localStorage

**后端**：`server.js`
- 新增 API：`GET /api/system/paths` 返回常用路径
- 新增 API：`POST /api/paths/recent` 保存最近使用路径

---

### 2.2 日志保存功能设计

#### 2.2.1 配置面板设计

```
┌─────────────────────────────────────────────────────────────┐
│  ⚙️ 设置                                              [×]   │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  日志保存路径:                                              │
│  ┌─────────────────────────────────────┐  ┌──────────────┐  │
│  │ D:\logs\cc_sessions                 │  │ 选择...      │  │
│  └─────────────────────────────────────┘  └──────────────┘  │
│                                                             │
│  日志格式: ○ 纯文本  ● 带时间戳                             │
│                                                             │
│  ☑ 自动保存会话日志                                         │
│                                                             │
│           ┌──────────────┐  ┌──────────────┐               │
│           │    保存      │  │    取消      │               │
│           └──────────────┘  └──────────────┘               │
└─────────────────────────────────────────────────────────────┘
```

#### 2.2.2 日志文件格式

**文件命名**：`session_{shortId}_{timestamp}.log`
- shortId: 会话ID前8位
- timestamp: `YYYYMMDD_HHmmss` 格式

**日志内容格式**（带时间戳模式）：
```
[2026-03-23 14:30:15] ╭───Claude Code────────────────────────
[2026-03-23 14:30:15] │ Welcome back!
[2026-03-23 14:30:20] ❯ 请帮我实现一个功能
[2026-03-23 14:30:25] ✢ Analyzing...
[2026-03-23 14:30:35] 我来帮你实现这个功能...
```

**动画过滤规则**：
```javascript
// 匹配动画状态的正则
const ANIMATION_PATTERN = /[✢✶✳✴✵✶✷✸✹✺✻✼✽✾✿❀❁❂❃❄❅❆❇❈❉❊❋].*ing…$/;

// 判断是否为动画输出
function isAnimationOutput(content) {
    // 去除 ANSI 转义序列后判断
    const cleanContent = content.replace(/\x1b\[[0-9;]*m/g, '');
    return ANIMATION_PATTERN.test(cleanContent.trim());
}
```

#### 2.2.3 后端日志服务设计

```javascript
// 新增 LogWriter 类
class LogWriter {
    constructor(logDir) {
        this.logDir = logDir;
        this.writers = new Map(); // sessionId -> WriteStream
    }

    // 创建日志文件
    createLog(sessionId, projectPath) {
        const filename = `session_${sessionId.slice(0,8)}_${formatTimestamp()}.log`;
        const filepath = path.join(this.logDir, filename);
        const stream = fs.createWriteStream(filepath, { flags: 'a' });

        // 写入头部信息
        stream.write(`# CC Session Log\n`);
        stream.write(`# Project: ${projectPath}\n`);
        stream.write(`# Started: ${new Date().toISOString()}\n`);
        stream.write(`\n`);

        this.writers.set(sessionId, stream);
        return filepath;
    }

    // 写入输出（过滤动画）
    writeOutput(sessionId, content) {
        const writer = this.writers.get(sessionId);
        if (!writer) return;

        if (!isAnimationOutput(content)) {
            const timestamp = formatTime(new Date());
            writer.write(`[${timestamp}] ${stripAnsi(content)}`);
        }
    }

    // 关闭日志
    closeLog(sessionId) {
        const writer = this.writers.get(sessionId);
        if (writer) {
            writer.end();
            this.writers.delete(sessionId);
        }
    }
}
```

#### 2.2.4 API 设计

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/settings` | 获取当前配置 |
| POST | `/api/settings` | 更新配置 |
| GET | `/api/logs` | 获取日志文件列表 |
| GET | `/api/logs/:filename` | 下载日志文件 |

**配置数据结构**：
```json
{
    "logEnabled": true,
    "logDir": "D:\\logs\\cc_sessions",
    "logFormat": "timestamp",
    "recentPaths": [
        "D:\\projects\\myapp",
        "D:\\projects\\another"
    ]
}
```

---

### 2.3 会话状态可视化设计

#### 2.3.1 状态指示器 CSS

```css
/* 状态圆点基础样式 */
.status-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    display: inline-block;
    margin-right: 8px;
}

/* 运行中 - 闪烁绿色 */
.status-dot.running {
    background: #00ff88;
    animation: pulse-green 1s infinite;
}

@keyframes pulse-green {
    0%, 100% { opacity: 1; box-shadow: 0 0 0 0 rgba(0, 255, 136, 0.7); }
    50% { opacity: 0.6; box-shadow: 0 0 0 6px rgba(0, 255, 136, 0); }
}

/* 等待输入 - 稳定黄色 */
.status-dot.waiting_input {
    background: #ffaa00;
    box-shadow: 0 0 8px rgba(255, 170, 0, 0.5);
}

/* 已完成 - 灰色 */
.status-dot.completed {
    background: #888888;
}

/* 错误 - 红色 */
.status-dot.error {
    background: #ff4444;
}
```

#### 2.3.2 会话列表项 HTML 结构

```html
<li class="session-item" data-session-id="${session.id}">
    <span class="status-dot ${session.status}"></span>
    <div class="session-info">
        <div class="path">${session.projectPath}</div>
        <div class="status">${session.status} | ${session.outputLines} 行</div>
    </div>
</li>
```

---

### 2.4 会话名称功能设计

#### 2.4.1 数据模型变更

**Session 类扩展**：
```javascript
class Session {
  constructor(id, projectPath, name = null) {
    this.id = id;
    this.projectPath = projectPath;
    this.name = name || `会话 ${sessionCounter}`;  // 新增：会话名称
    // ... 其他属性
  }
}
```

**会话计数器**：
```javascript
let sessionCounter = 0;  // 用于生成默认会话名称
```

#### 2.4.2 创建会话模态框设计

```
┌─────────────────────────────────────────────────────────────┐
│  创建新会话                                           [×]   │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  会话名称:                                                  │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ 输入会话名称（可选）                                  │   │
│  └─────────────────────────────────────────────────────┘   │
│  小提示：名称用于在列表中识别会话，留空将使用默认名称       │
│                                                             │
│           ┌──────────────┐  ┌──────────────┐               │
│           │    创建      │  │    取消      │               │
│           └──────────────┘  └──────────────┘               │
└─────────────────────────────────────────────────────────────┘
```

#### 2.4.3 会话列表项设计

**修改前**：
```
┌─────────────────────────────────┐
│ ●  a1b2c3d  idle               │
│   D:\projects\myapp             │
└─────────────────────────────────┘
```

**修改后**：
```
┌─────────────────────────────────┐
│ ●  会话 1                       │
│   idle | D:\projects\myapp      │  ← 悬停显示完整路径
└─────────────────────────────────┘
```

**HTML 结构调整**：
```html
<li class="session-item">
    <span class="status-dot idle"></span>
    <div class="session-info">
        <div class="session-name">会话 1</div>
        <div class="session-meta">idle | D:\projects\myapp</div>
    </div>
</li>
```

#### 2.4.4 API 变更

**创建会话 API**：

```javascript
// POST /api/sessions
// Request Body:
{
  "name": "我的项目开发"  // 可选，留空使用默认名称
}

// Response:
{
  "success": true,
  "session": {
    "id": "a1b2c3d4-...",
    "name": "我的项目开发",
    "projectPath": "D:\\...",
    "status": "idle",
    // ...
  }
}
```

**Session.toJSON() 扩展**：
```javascript
toJSON() {
  return {
    id: this.id,
    name: this.name,           // 新增
    projectPath: this.projectPath,
    status: this.status,
    // ...
  };
}
```

---

### 2.5 终端尺寸优化设计

#### 2.4.1 布局调整

**CSS 修改**：
```css
.main-layout {
    display: grid;
    grid-template-columns: 300px 1fr;
    gap: 20px;
    height: calc(100vh - 120px); /* 占满视口高度 */
}

.terminal-container {
    flex: 1;
    padding: 10px;
    background: #0a0a15;
    min-height: 500px;  /* 增大最小高度 */
}
```

#### 2.4.2 PTY 初始尺寸调整

**server.js 修改**：
```javascript
this.ptyProcess = pty.spawn(claudeCmd, [], {
    name: 'xterm-256color',
    cols: 150,  // 从 120 增加到 150
    rows: 40,   // 从 30 增加到 40
    cwd: this.projectPath,
    env: { ... }
});
```

#### 2.4.3 终端自适应机制

确保 xterm.js 的 FitAddon 在以下时机调用 `fit()`：
- 窗口 resize 事件
- 会话切换时
- 终端初始化后

---

## 3. 文件修改清单

| 文件 | 修改类型 | 修改内容 |
|------|----------|----------|
| `server.js` | 修改 | 添加 LogWriter 类、设置 API、路径 API、会话名称支持 |
| `public/index.html` | 修改 | 添加设置面板、状态指示器、快速选择按钮、会话名称模态框、优化布局 CSS |
| `config.json` | 新增 | 存储应用配置（日志路径、最近使用路径等） |

---

## 4. 实现顺序

```
1. 终端尺寸优化（REQ-004）
   └── 修改 CSS 和 PTY 配置，立即见效

2. 会话状态可视化（REQ-003）
   └── 添加状态圆点和闪烁动画

3. 日志保存功能（REQ-002）
   └── 后端 LogWriter + 设置 API + 前端设置面板

4. 目录选择器（REQ-001）
   └── 快速选择按钮 + 最近使用列表
```

---

## 5. 测试要点

### 5.1 目录选择器测试
- [ ] 快速选择按钮正确跳转到对应目录
- [ ] 最近使用列表正确保存和显示
- [ ] 路径记忆在刷新页面后保持

### 5.2 日志保存测试
- [ ] 日志文件正确创建
- [ ] 动画内容被正确过滤（不写入日志）
- [ ] 日志格式正确（带时间戳）
- [ ] 设置保存后重启服务仍然有效

### 5.3 状态可视化测试
- [ ] 运行中状态显示闪烁绿点
- [ ] 等待输入状态显示稳定黄点
- [ ] 状态切换时颜色正确变化

### 5.4 终端尺寸测试
- [ ] 终端初始尺寸足够大
- [ ] 窗口 resize 时终端自适应
- [ ] 右侧内容完整显示

### 5.5 会话名称测试
- [ ] 创建会话时弹出名称输入模态框
- [ ] 模态框自动聚焦输入框
- [ ] 输入名称后正确保存
- [ ] 留空时使用默认名称（会话 N）
- [ ] 会话列表正确显示会话名称
- [ ] 鼠标悬停显示完整路径提示
- [ ] 名称过长时正确截断显示
