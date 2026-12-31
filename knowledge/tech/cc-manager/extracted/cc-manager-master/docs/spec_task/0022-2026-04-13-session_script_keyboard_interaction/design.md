# CC Remote Control 设计文档

## 设计目标

扩展脚本语法，支持键盘组合键，让用户能够通过脚本与终端进行更灵活的交互。

---

## 系统架构

### 现有架构

```
┌─────────────────────────────────────────────────────────────┐
│                        前端 (index.html)                     │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐  │
│  │ 会话创建表单 │  │ 任务步骤编辑 │  │ xterm.js 终端显示   │  │
│  │ initCommands │  │ pre_script  │  │                     │  │
│  │             │  │ post_script │  │                     │  │
│  └─────────────┘  └─────────────┘  └─────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ HTTP/WebSocket
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                     后端 (server.js)                         │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐  │
│  │ Session 类   │  │ API 路由    │  │ 脚本执行逻辑        │  │
│  │ initCommands │  │ /execute-pre│  │ ptyProcess.write()  │  │
│  │ executeInit  │  │ /execute-post│ │                     │  │
│  └─────────────┘  └─────────────┘  └─────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ node-pty
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                     PTY 终端进程                              │
│                   (PowerShell + nmc-shell)                   │
└─────────────────────────────────────────────────────────────┘
```

### 变更点

在脚本执行逻辑层新增**按键解析器**模块：

```
脚本内容 ──▶ parseScriptLine() ──▶ 转义序列 ──▶ ptyProcess.write()
```

---

## 模块设计

### 1. 按键解析器 (KeyParser)

**位置**：`server.js` 顶部，工具函数区域

**职责**：
- 解析 `[KEY:...]` 语法
- 转换为终端转义序列
- 处理无效语法的容错

**接口设计**：

```javascript
/**
 * 解析脚本行，将 [KEY:...] 语法转换为终端转义序列
 * @param {string} line - 脚本行内容
 * @returns {{content: string, hasEnter: boolean}} - 要发送的内容和是否需要追加回车
 */
function parseScriptLine(line) {
    // 实现逻辑
}

/**
 * 获取按键组合对应的终端转义序列
 * @param {string} keyCombo - 按键组合（如 "ctrl+c", "shift+tab"）
 * @returns {string|null} - 转义序列，无效返回 null
 */
function getKeySequence(keyCombo) {
    // 实现逻辑
}
```

**处理逻辑**：

```
输入: "cd project[KEY:enter]echo hello"

处理流程:
1. 检测是否包含 [KEY:...] 语法
2. 若包含，解析并替换为转义序列
3. 判断是否需要追加回车（纯文本行需要，包含 [KEY:enter] 的行不需要）

输出: { content: "cd project\x0decho hello", hasEnter: false }
```

**关键设计决策**：

1. **回车处理策略**：
   - 纯文本行：自动追加 `\r`（保持向后兼容）
   - 包含 `[KEY:enter]` 的行：不追加回车（用户已显式指定）
   - 包含其他 `[KEY:...]` 但无 `[KEY:enter]` 的行：不追加回车（用户可能只想发送按键）

2. **多按键支持**：
   - 一行可以有多个 `[KEY:...]` 语法
   - 按顺序依次替换

3. **混合内容支持**：
   - `[KEY:...]` 可以与普通文本混合
   - 替换时保持原有顺序

---

### 2. 按键映射表

**位置**：`server.js` 顶部，常量定义区域

```javascript
// 按键映射表：按键组合 -> 终端转义序列
const KEY_SEQUENCES = {
    // Ctrl + 字母 (ASCII 0x01 ~ 0x1A)
    // 动态生成，见 getKeySequence()

    // Alt + 字母 (ESC + 字母)
    // 动态生成，见 getKeySequence()

    // 特殊组合键
    'shift+tab': '\x1b[Z',

    // 方向键
    'arrow_up': '\x1b[A',
    'arrow_down': '\x1b[B',
    'arrow_right': '\x1b[C',
    'arrow_left': '\x1b[D',

    // Shift + 方向键
    'shift+arrow_up': '\x1b[1;2A',
    'shift+arrow_down': '\x1b[1;2B',
    'shift+arrow_right': '\x1b[1;2C',
    'shift+arrow_left': '\x1b[1;2D',

    // Ctrl + 方向键
    'ctrl+arrow_up': '\x1b[1;5A',
    'ctrl+arrow_down': '\x1b[1;5B',
    'ctrl+arrow_right': '\x1b[1;5C',
    'ctrl+arrow_left': '\x1b[1;5D',

    // Alt + 方向键
    'alt+arrow_up': '\x1b[1;3A',
    'alt+arrow_down': '\x1b[1;3B',
    'alt+arrow_right': '\x1b[1;3C',
    'alt+arrow_left': '\x1b[1;3D',

    // 功能键
    'enter': '\r',
    'return': '\r',
    'tab': '\t',
    'escape': '\x1b',
    'esc': '\x1b',
    'backspace': '\x08',
    'delete': '\x1b[3~',
    'insert': '\x1b[2~',
    'home': '\x1b[H',
    'end': '\x1b[F',
    'page_up': '\x1b[5~',
    'page_down': '\x1b[6~',
    'space': ' ',

    // F1-F12
    'f1': '\x1bOP',
    'f2': '\x1bOQ',
    'f3': '\x1bOR',
    'f4': '\x1bOS',
    'f5': '\x1b[15~',
    'f6': '\x1b[17~',
    'f7': '\x1b[18~',
    'f8': '\x1b[19~',
    'f9': '\x1b[20~',
    'f10': '\x1b[21~',
    'f11': '\x1b[23~',
    'f12': '\x1b[24~'
};
```

---

### 3. 脚本执行流程改造

#### 3.1 会话初始化命令执行

**文件**：`server.js`
**函数**：`Session.executeInitCommands()`
**位置**：约 1658-1677 行

**改造前**：
```javascript
async executeInitCommands() {
    for (let i = 0; i < this.initCommands.length; i++) {
        const cmd = this.initCommands[i];
        await this.waitForIdle(1500);
        this.ptyProcess.write(cmd + '\r');  // 直接发送文本 + 回车
    }
}
```

**改造后**：
```javascript
async executeInitCommands() {
    for (let i = 0; i < this.initCommands.length; i++) {
        const cmd = this.initCommands[i];
        await this.waitForIdle(1500);
        const { content, hasEnter } = parseScriptLine(cmd);
        this.ptyProcess.write(hasEnter ? content + '\r' : content);
    }
}
```

#### 3.2 前置脚本执行

**文件**：`server.js`
**API**：`POST /api/todo/steps/:id/execute-pre`
**位置**：约 2701-2707 行

**改造前**：
```javascript
const scriptLines = step.pre_script.split('\n').filter(line => line.trim());
for (const line of scriptLines) {
    session.ptyProcess.write(line + '\r');
    await session.waitForIdle(1500);
}
```

**改造后**：
```javascript
const scriptLines = step.pre_script.split('\n').filter(line => line.trim());
for (const line of scriptLines) {
    const { content, hasEnter } = parseScriptLine(line);
    session.ptyProcess.write(hasEnter ? content + '\r' : content);
    await session.waitForIdle(1500);
}
```

#### 3.3 后置脚本执行

**文件**：`server.js`
**API**：`POST /api/todo/steps/:id/execute-post`
**位置**：约 2774-2780 行

**改造方式**：同前置脚本

#### 3.4 会话恢复时关联任务前置脚本执行

**文件**：`server.js`
**函数**：`executeLinkedTasksPreScript()`
**位置**：约 3548-3552 行

**改造方式**：同前置脚本

---

## 数据结构

### 无数据库变更

脚本内容仍以文本形式存储在 SQLite 数据库中，无需修改表结构。

### 解析结果结构

```javascript
{
    content: string,  // 解析后的内容（包含转义序列）
    hasEnter: boolean // 是否需要追加回车
}
```

---

## 错误处理

### 无效按键语法

当遇到无法识别的按键组合时：

1. 记录警告日志：`[ScriptParser] Unknown key: xxx`
2. 忽略该按键语法（替换为空字符串）
3. 继续处理剩余内容

**示例**：
```
输入: "echo hello[KEY:invalid_key]"
输出: { content: "echo hello", hasEnter: true }
日志: [ScriptParser] Unknown key: invalid_key
```

### 空行处理

空行或仅包含空白字符的行将被过滤掉，不发送到终端。

---

## 测试要点

### 单元测试

1. **parseScriptLine() 测试**
   - 纯文本行：`"echo hello"` → `{ content: "echo hello", hasEnter: true }`
   - 包含 enter：`"cd[KEY:enter]"` → `{ content: "cd\r", hasEnter: false }`
   - 多按键：`"[KEY:ctrl+c][KEY:enter]"` → `{ content: "\x03\r", hasEnter: false }`
   - 混合内容：`"echo[KEY:space]hello[KEY:enter]"` → `{ content: "echo hello\r", hasEnter: false }`
   - 无效按键：`"test[KEY:unknown]"` → `{ content: "test", hasEnter: true }`

2. **getKeySequence() 测试**
   - Ctrl 键：`"ctrl+c"` → `"\x03"`
   - Alt 键：`"alt+a"` → `"\x1ba"`
   - 方向键：`"arrow_up"` → `"\x1b[A"`
   - 功能键：`"f1"` → `"\x1bOP"`

### 集成测试

1. **会话初始化测试**
   - 创建会话，initCommands 包含 `[KEY:ctrl+c]`
   - 验证终端收到正确的信号

2. **前置脚本测试**
   - 创建任务步骤，pre_script 包含 `[KEY:shift+tab]`
   - 执行前置脚本，验证终端收到正确的转义序列

3. **后置脚本测试**
   - 创建任务步骤，post_script 包含 `[KEY:ctrl+d]`
   - 执行后置脚本，验证终端收到正确的信号

---

## 实现优先级

| 优先级 | 任务 | 说明 |
|--------|------|------|
| P0 | parseScriptLine() 函数 | 核心解析逻辑 |
| P0 | getKeySequence() 函数 | 按键映射 |
| P0 | KEY_SEQUENCES 映射表 | 按键常量 |
| P1 | executeInitCommands() 改造 | 会话初始化 |
| P1 | execute-pre API 改造 | 前置脚本 |
| P1 | execute-post API 改造 | 后置脚本 |
| P2 | executeLinkedTasksPreScript() 改造 | 会话恢复 |

---

### 4. Ctrl+U 拦截模块

**位置**：`public/index.html`

**职责**：
- 判断当前焦点是否在终端区域或命令行输入框
- 在其他页面区域拦截 Ctrl+U
- 在终端区域和命令行输入框放行 Ctrl+U

**实现方案**：

在 `attachCustomKeyEventHandler` 中添加 Ctrl+U 处理：

```javascript
terminal.attachCustomKeyEventHandler((e) => {
    // ... 现有的 Ctrl+C/V/X 处理 ...

    // [REQ-003] Ctrl+U 处理 - 终端区域内放行
    if (e.ctrlKey && (e.key === 'u' || e.key === 'U')) {
        return true; // 让 Ctrl+U 传递给终端
    }

    return true;
});
```

在全局 `keydown` 监听器中添加 Ctrl+U 拦截：

```javascript
// [REQ-003] 全局 Ctrl+U 拦截 - 非终端/命令行区域阻止浏览器行为
window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && (e.key === 'u' || e.key === 'U')) {
        // 检查终端容器是否包含当前焦点
        const terminalContainer = document.getElementById('terminalContainer');
        const isTerminalFocused = terminalContainer && terminalContainer.contains(document.activeElement);

        // 检查命令行输入框是否聚焦
        const inputField = document.getElementById('inputField');
        const isInputFocused = inputField && document.activeElement === inputField;

        if (!isTerminalFocused && !isInputFocused) {
            // 非终端区域且非命令行输入框，拦截 Ctrl+U
            e.preventDefault();
            console.log('[Keyboard] Ctrl+U intercepted in non-terminal area');
        }
    }
}, true);
```

**关键设计决策**：

1. **焦点判断策略**：
   - 使用 `terminalContainer.contains(document.activeElement)` 判断焦点是否在终端区域
   - 使用 `document.activeElement === inputField` 判断焦点是否在命令行输入框
   - xterm.js 内部有 helper textarea，当终端有焦点时，activeElement 会在终端容器内

2. **事件传播顺序**：
   - 使用捕获阶段（`true`）监听，确保在浏览器默认行为之前处理
   - 终端的 `attachCustomKeyEventHandler` 会先于全局监听器处理

3. **行为区分**：
   - 终端区域：Ctrl+U 正常传递，执行删除到行首
   - 命令行输入框：Ctrl+U 正常传递，执行删除到行首
   - 其他区域：Ctrl+U 被拦截

---

## 风险评估

| 风险 | 影响 | 缓解措施 |
|------|------|---------|
| 终端兼容性问题 | 某些终端可能不支持特定转义序列 | 使用标准 ANSI 转义序列，已在 xterm.js 验证 |
| 语法冲突 | 用户可能已有包含 `[KEY:` 的脚本内容 | 概率极低，且可通过转义解决 |
| 性能影响 | 解析增加 CPU 开销 | 正则表达式简单高效，影响可忽略 |
| Ctrl+R 拦截范围过大 | 用户可能在某些场景下需要浏览器刷新 | 提供刷新按钮或提示用户使用地址栏刷新 |
