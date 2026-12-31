# CC Remote Control 需求文档

## 需求复杂度

**等级：简单**

**判断依据**：
- 功能边界清晰：扩展现有脚本语法，增加键盘组合键支持
- 技术成熟：终端转义序列是标准技术，node-pty 已支持
- 影响范围小：仅涉及脚本解析和发送逻辑，不涉及架构变更
- 无外部依赖：无需引入新库

---

## 介绍

### 项目背景

CC Remote Control 是一个 Claude Code 会话管理工具，通过 PTY（伪终端）管理多个 Claude Code 会话。系统支持：

1. **会话管理**：创建、恢复、终止会话
2. **初始化命令**：会话启动时自动执行的命令序列
3. **任务步骤脚本**：前后置脚本（pre_script / post_script）

### 当前问题

现有脚本功能只支持**文本命令**，无法发送键盘组合键。例如：

- 用户想在初始化时按 `Shift+Tab` 切换到上一个选项
- 用户想在前置脚本中发送 `Ctrl+C` 中断当前操作
- 用户想发送 `Ctrl+D` 退出某个交互模式

**当前实现**：
```javascript
// server.js:2701-2707
const scriptLines = step.pre_script.split('\n').filter(line => line.trim());
for (const line of scriptLines) {
    session.ptyProcess.write(line + '\r');  // 只能发送文本 + 回车
    await session.waitForIdle(1500);
}
```

### 目标

扩展脚本语法，支持键盘组合键，让用户能够通过脚本与终端进行更灵活的交互。

---

## 全局约束

### 部署约束
- 测试环境端口：3344
- 正式环境端口：3355
- 部署脚本：`./deploy.sh`

### 数据约束
- 脚本内容存储在 SQLite 数据库中
- 脚本语法需要向后兼容（纯文本命令仍正常工作）

### 视觉风格
- 无前端 UI 变更需求

---

## 需求列表

### REQ-000：键盘组合键语法支持

**用户故事**：
作为 CC Remote Control 用户，我想要在脚本中使用键盘组合键语法，以便能够与终端进行更灵活的交互（如切换选项、中断操作、退出模式等）。

**验收标准**：

- **AC-000.1**：当脚本中包含 `[KEY:ctrl+c]` 时，系统应发送 Ctrl+C 信号（ASCII 0x03）到终端
- **AC-000.2**：当脚本中包含 `[KEY:shift+tab]` 时，系统应发送 Shift+Tab 转义序列到终端
- **AC-000.3**：当脚本中包含 `[KEY:ctrl+d]` 时，系统应发送 Ctrl+D 信号（ASCII 0x04）到终端
- **AC-000.4**：当脚本中包含 `[KEY:ctrl+z]` 时，系统应发送 Ctrl+Z 信号（ASCII 0x1A）到终端
- **AC-000.5**：当脚本中包含 `[KEY:enter]` 或 `[KEY:return]` 时，系统应发送回车符（ASCII 0x0D）
- **AC-000.6**：当脚本中包含 `[KEY:escape]` 或 `[KEY:esc]` 时，系统应发送 ESC 键（ASCII 0x1B）
- **AC-000.7**：当脚本中包含 `[KEY:tab]` 时，系统应发送 Tab 键（ASCII 0x09）
- **AC-000.8**：当脚本中包含 `[KEY:backspace]` 时，系统应发送退格键（ASCII 0x08）
- **AC-000.9**：当脚本中包含 `[KEY:arrow_up]`、`[KEY:arrow_down]`、`[KEY:arrow_left]`、`[KEY:arrow_right]` 时，系统应发送对应的方向键转义序列
- **AC-000.10**：当脚本中包含 `[KEY:home]`、`[KEY:end]`、`[KEY:page_up]`、`[KEY:page_down]` 时，系统应发送对应的功能键转义序列
- **AC-000.11**：当脚本中包含 `[KEY:f1]` 到 `[KEY:f12]` 时，系统应发送对应的功能键转义序列
- **AC-000.12**：当脚本中包含无效的按键语法时，系统应忽略该行并记录警告日志
- **AC-000.13**：当脚本行是纯文本（不包含 `[KEY:...]` 语法）时，系统应按原有逻辑发送文本 + 回车

**支持的按键组合**：

| 语法 | 说明 | 发送内容 |
|------|------|---------|
| `[KEY:ctrl+a]` ~ `[KEY:ctrl+z]` | Ctrl + 字母 | ASCII 0x01 ~ 0x1A |
| `[KEY:alt+a]` ~ `[KEY:alt+z]` | Alt + 字母 | ESC + 字母 (0x1B + 字母) |
| `[KEY:shift+tab]` | Shift + Tab | ESC `[Z` |
| `[KEY:shift+arrow_up]` 等 | Shift + 方向键 | ESC `[1;2A` 等 |
| `[KEY:ctrl+arrow_up]` 等 | Ctrl + 方向键 | ESC `[1;5A` 等 |
| `[KEY:alt+arrow_up]` 等 | Alt + 方向键 | ESC `[1;3A` 等 |
| `[KEY:tab]` | Tab 键 | ASCII 0x09 |
| `[KEY:enter]` / `[KEY:return]` | 回车键 | ASCII 0x0D |
| `[KEY:escape]` / `[KEY:esc]` | ESC 键 | ASCII 0x1B |
| `[KEY:backspace]` | 退格键 | ASCII 0x08 |
| `[KEY:delete]` | 删除键 | ESC `[3~` |
| `[KEY:insert]` | 插入键 | ESC `[2~` |
| `[KEY:home]` | Home 键 | ESC `[H` 或 ESC `[1~` |
| `[KEY:end]` | End 键 | ESC `[F` 或 ESC `[4~` |
| `[KEY:page_up]` | Page Up 键 | ESC `[5~` |
| `[KEY:page_down]` | Page Down 键 | ESC `[6~` |
| `[KEY:arrow_up]` | 上箭头 | ESC `[A` |
| `[KEY:arrow_down]` | 下箭头 | ESC `[B` |
| `[KEY:arrow_left]` | 左箭头 | ESC `[D` |
| `[KEY:arrow_right]` | 右箭头 | ESC `[C` |
| `[KEY:f1]` ~ `[KEY:f12]` | 功能键 F1-F12 | ESC `OP` ~ ESC `[24~` |
| `[KEY:space]` | 空格键 | ASCII 0x20 |

---

### REQ-001：脚本解析器实现

**用户故事**：
作为系统开发者，我需要一个脚本解析器来识别和转换键盘组合键语法，以便正确发送到终端。

**验收标准**：

- **AC-001.1**：解析器应能识别脚本行中的 `[KEY:...]` 语法
- **AC-001.2**：解析器应支持按键语法的大小写不敏感（`[KEY:CTRL+C]` 和 `[KEY:ctrl+c]` 等效）
- **AC-001.3**：解析器应返回转换后的字符串，供 `ptyProcess.write()` 发送
- **AC-001.4**：解析器应处理一行中多个按键语法的情况（如 `[KEY:ctrl+c][KEY:enter]`）
- **AC-001.5**：解析器应支持按键语法与普通文本混合（如 `echo hello[KEY:enter]`）

---

### REQ-002：应用场景集成

**用户故事**：
作为用户，我希望在所有脚本执行场景中都能使用键盘组合键语法，包括会话初始化、前置脚本、后置脚本。

**验收标准**：

- **AC-002.1**：当执行会话初始化命令（initCommands）时，系统应支持键盘组合键语法
- **AC-002.2**：当执行任务步骤前置脚本（pre_script）时，系统应支持键盘组合键语法
- **AC-002.3**：当执行任务步骤后置脚本（post_script）时，系统应支持键盘组合键语法
- **AC-002.4**：当执行任务模板步骤命令（pre_command / post_command）时，系统应支持键盘组合键语法

---

### REQ-003：非终端/命令行区域 Ctrl+U 拦截

**用户故事**：
作为 CC Remote Control 用户，我想要在非终端区域和非命令行输入框按下 Ctrl+U 时不会触发浏览器行为，以便避免意外操作导致当前工作状态丢失。

**验收标准**：

- **AC-003.1**：当用户在终端区域按下 Ctrl+U 时，系统应将 Ctrl+U 信号发送到终端（删除到行首）
- **AC-003.2**：当用户在命令行输入框按下 Ctrl+U 时，系统应让输入框正常处理（删除到行首）
- **AC-003.3**：当用户在其他页面区域（会话列表、任务列表、导航栏等）按下 Ctrl+U 时，系统应拦截该快捷键
- **AC-003.4**：当没有活跃会话时，在非终端/命令行区域按下 Ctrl+U 应被拦截

**应用场景**：
1. 用户在会话列表中导航时，误按 Ctrl+U 不会触发浏览器行为
2. 用户在任务编辑弹窗中工作时，Ctrl+U 不会打断工作
3. 用户在终端中工作时，Ctrl+U 正常执行删除到行首
4. 用户在命令行输入框中工作时，Ctrl+U 正常删除到行首

---

## 非功能性需求

### 性能
- 按键解析应在毫秒级完成，不影响脚本执行效率

### 安全性
- 无特殊安全要求，脚本内容由用户自己编写

### 可用性
- 语法简单直观，用户无需查阅文档即可理解
- 错误语法有日志提示，便于调试

### 兼容性
- 向后兼容：纯文本脚本继续正常工作
- 跨终端兼容：使用标准 ANSI 转义序列，兼容大多数终端

---

## 技术要点

### 终端转义序列参考

**Ctrl 键组合**：
- Ctrl+A ~ Ctrl+Z 对应 ASCII 0x01 ~ 0x1A
- Ctrl+[ 对应 ESC (0x1B)
- Ctrl+\ 对应 0x1C
- Ctrl+] 对应 0x1D
- Ctrl+^ 对应 0x1E
- Ctrl+_ 对应 0x1F

**Alt 键组合**：
- Alt+X 发送 ESC (0x1B) 后跟字符 X

**方向键和功能键**：
- 使用 ANSI 转义序列，格式为 `ESC [ code`
- 修饰键通过修改 code 实现（如 Shift=2, Ctrl=5, Alt=3）

### 实现位置

1. **server.js**：
   - 新增 `parseScriptLine(line)` 函数，解析脚本行并返回要发送的内容
   - 修改 `executeInitCommands()` 使用新的解析器
   - 修改 `/api/todo/steps/:id/execute-pre` 和 `/api/todo/steps/:id/execute-post` 使用新的解析器
   - 修改 `executeLinkedTasksPreScript()` 使用新的解析器

### 代码示例

```javascript
// 解析脚本行，返回要发送到终端的内容
function parseScriptLine(line) {
    // 匹配 [KEY:...] 语法
    const keyPattern = /\[KEY:([a-zA-Z0-9_+]+)\]/g;

    return line.replace(keyPattern, (match, keyCombo) => {
        const sequence = getKeySequence(keyCombo.toLowerCase());
        if (sequence === null) {
            console.warn(`[ScriptParser] Unknown key: ${keyCombo}`);
            return ''; // 忽略无效按键
        }
        return sequence;
    });
}

// 获取按键对应的转义序列
function getKeySequence(keyCombo) {
    // Ctrl + 字母
    const ctrlMatch = keyCombo.match(/^ctrl\+([a-z])$/);
    if (ctrlMatch) {
        const char = ctrlMatch[1];
        return String.fromCharCode(char.charCodeAt(0) - 'a'.charCodeAt(0) + 1);
    }

    // Alt + 字母
    const altMatch = keyCombo.match(/^alt\+([a-z])$/);
    if (altMatch) {
        return '\x1b' + altMatch[1];
    }

    // Shift + Tab
    if (keyCombo === 'shift+tab') {
        return '\x1b[Z';
    }

    // 方向键
    const arrowMap = {
        'arrow_up': '\x1b[A',
        'arrow_down': '\x1b[B',
        'arrow_right': '\x1b[C',
        'arrow_left': '\x1b[D'
    };
    if (arrowMap[keyCombo]) {
        return arrowMap[keyCombo];
    }

    // ... 其他按键映射

    return null; // 未知按键
}
```

---

## 附录

### 使用示例

**示例 1：会话初始化时切换选项**
```
cd project
[KEY:shift+tab]
npm install
```

**示例 2：前置脚本中断当前操作**
```
[KEY:ctrl+c]
clear
```

**示例 3：导航菜单选择**
```
[KEY:arrow_down]
[KEY:arrow_down]
[KEY:enter]
```

**示例 4：混合使用**
```
echo "Starting..."
[KEY:enter]
sleep 5
[KEY:ctrl+c]
```
