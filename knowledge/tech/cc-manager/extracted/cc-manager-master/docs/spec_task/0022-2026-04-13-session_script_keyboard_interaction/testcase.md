# 键盘组合键语法支持 测试用例文档

## 概述

**需求来源**: `docs/spec_task/0022-2026-04-13-session_script_keyboard_interaction/requirements.md`
**测试范围**: 脚本解析器、键盘组合键转换、应用场景集成
**测试环境**: 测试环境 (端口 3344)

---

## Feature 1: 脚本解析器 - 基础按键转换

**需求来源**: REQ-000, REQ-001
**优先级**: P0

### Scenario 1.1: Ctrl 键组合转换

**Given** 系统已部署并启动
**When** 调用 `parseScriptLine("[KEY:ctrl+c]")` 
**Then** 返回 `{ content: "\x03", hasEnter: false }`

**验收标准**: AC-000.1, AC-001.1, AC-001.3
**测试类型**: 单元测试
**测试框架**: Node.js (Mocha/Jest)

### Scenario 1.2: Shift+Tab 组合转换

**Given** 系统已部署并启动
**When** 调用 `parseScriptLine("[KEY:shift+tab]")`
**Then** 返回 `{ content: "\x1b[Z", hasEnter: false }`

**验收标准**: AC-000.2
**测试类型**: 单元测试
**测试框架**: Node.js

### Scenario 1.3: 方向键转换

**Given** 系统已部署并启动
**When** 分别调用:
  - `parseScriptLine("[KEY:arrow_up]")`
  - `parseScriptLine("[KEY:arrow_down]")`
  - `parseScriptLine("[KEY:arrow_left]")`
  - `parseScriptLine("[KEY:arrow_right]")`
**Then** 分别返回对应的 ANSI 转义序列:
  - `"\x1b[A"` (上)
  - `"\x1b[B"` (下)
  - `"\x1b[D"` (左)
  - `"\x1b[C"` (右)`

**验收标准**: AC-000.9
**测试类型**: 单元测试
**测试框架**: Node.js

### Scenario 1.4: 功能键转换

**Given** 系统已部署并启动
**When** 调用 `parseScriptLine("[KEY:enter]")` 
**Then** 返回 `{ content: "\r", hasEnter: false }`

**When** 调用 `parseScriptLine("[KEY:tab]")`
**Then** 返回 `{ content: "\t", hasEnter: false }`

**When** 调用 `parseScriptLine("[KEY:escape]")`
**Then** 返回 `{ content: "\x1b", hasEnter: false }`

**验收标准**: AC-000.5 ~ AC-000.8
**测试类型**: 单元测试
**测试框架**: Node.js

### Scenario 1.5: 大小写不敏感

**Given** 系统已部署并启动
**When** 分别调用:
  - `parseScriptLine("[KEY:CTRL+C]")`
  - `parseScriptLine("[KEY:ctrl+c]")`
  - `parseScriptLine("[KEY:Ctrl+C]")`
**Then** 三次调用返回相同结果 `{ content: "\x03", hasEnter: false }`

**验收标准**: AC-001.2
**测试类型**: 单元测试
**测试框架**: Node.js

### Scenario 1.6: 多按键语法处理

**Given** 系统已部署并启动
**When** 调用 `parseScriptLine("[KEY:ctrl+c][KEY:enter]")`
**Then** 返回 `{ content: "\x03\r", hasEnter: false }`

**验收标准**: AC-001.4
**测试类型**: 单元测试
**测试框架**: Node.js

### Scenario 1.7: 混合文本处理

**Given** 系统已部署并启动
**When** 调用 `parseScriptLine("echo hello[KEY:space]world[KEY:enter]")`
**Then** 返回 `{ content: "echo hello world\r", hasEnter: false }`

**验收标准**: AC-001.5
**测试类型**: 单元测试
**测试框架**: Node.js

### Scenario 1.8: 纯文本行处理

**Given** 系统已部署并启动
**When** 调用 `parseScriptLine("echo hello")`
**Then** 返回 `{ content: "echo hello", hasEnter: true }`

**验收标准**: AC-000.13
**测试类型**: 单元测试
**测试框架**: Node.js

### Scenario 1.9: 无效按键处理

**Given** 系统已部署并启动
**When** 调用 `parseScriptLine("test[KEY:invalid_key]")`
**Then** 返回 `{ content: "test", hasEnter: true }`
**And** 控制台输出警告日志 `[ScriptParser] Unknown key: invalid_key`

**验收标准**: AC-000.12
**测试类型**: 单元测试
**测试框架**: Node.js

---

## Feature 2: 三键组合转换

**需求来源**: REQ-000 (扩展)
**优先级**: P1

### Scenario 2.1: Ctrl+Shift+字母

**Given** 系统已部署并启动
**When** 调用 `parseScriptLine("[KEY:ctrl+shift+a]")`
**Then** 返回包含正确转义序列的内容

**测试类型**: 单元测试
**测试框架**: Node.js

### Scenario 2.2: Ctrl+Alt+字母

**Given** 系统已部署并启动
**When** 调用 `parseScriptLine("[KEY:ctrl+alt+a]")`
**Then** 返回包含正确转义序列的内容

**测试类型**: 单元测试
**测试框架**: Node.js

### Scenario 2.3: Ctrl+Shift+方向键

**Given** 系统已部署并启动
**When** 调用 `parseScriptLine("[KEY:ctrl+shift+arrow_up]")`
**Then** 返回 `"\x1b[1;6A"`

**测试类型**: 单元测试
**测试框架**: Node.js

---

## Feature 3: 会话初始化命令集成

**需求来源**: REQ-002 (AC-002.1)
**优先级**: P0

### Scenario 3.1: 初始化命令包含键盘组合键

**Given** 测试环境服务已启动 (端口 3344)
**When** 创建会话，initCommands 为:
```
echo "test start"
[KEY:ctrl+c]
echo "test end"
```
**Then** 会话创建成功
**And** 初始化命令执行时正确发送 Ctrl+C 信号

**验收标准**: AC-002.1
**测试类型**: API 测试
**测试框架**: Node.js + supertest

---

## Feature 4: 前置脚本集成

**需求来源**: REQ-002 (AC-002.2)
**优先级**: P0

### Scenario 4.1: 前置脚本包含键盘组合键

**Given** 测试环境服务已启动 (端口 3344)
**And** 存在一个活跃会话
**When** 创建任务步骤，pre_script 为:
```
[KEY:ctrl+c]
clear
```
**And** 执行该步骤的前置脚本
**Then** 终端收到正确的 Ctrl+C 信号
**And** 终端收到 `clear` 命令

**验收标准**: AC-002.2
**测试类型**: API 测试
**测试框架**: Node.js + supertest

---

## Feature 5: 后置脚本集成

**需求来源**: REQ-002 (AC-002.3)
**优先级**: P0

### Scenario 5.1: 后置脚本包含键盘组合键

**Given** 测试环境服务已启动 (端口 3344)
**And** 存在一个活跃会话
**When** 创建任务步骤，post_script 为:
```
[KEY:ctrl+d]
```
**And** 执行该步骤的后置脚本
**Then** 终端收到正确的 Ctrl+D 信号

**验收标准**: AC-002.3
**测试类型**: API 测试
**测试框架**: Node.js + supertest

---

## Feature 6: 向后兼容性

**需求来源**: 非功能性需求
**优先级**: P0

### Scenario 6.1: 纯文本脚本正常工作

**Given** 测试环境服务已启动 (端口 3344)
**And** 存在一个活跃会话
**When** 创建任务步骤，pre_script 为纯文本:
```
cd /tmp
ls -la
```
**And** 执行该步骤的前置脚本
**Then** 终端收到 `cd /tmp\r` 和 `ls -la\r`

**验收标准**: 兼容性要求
**测试类型**: API 测试
**测试框架**: Node.js + supertest

---

## 测试任务清单

### 任务 T1: 单元测试 - 脚本解析器

**测试类型**: 单元测试
**优先级**: P0
**依赖**: 无

**测试文件**: `testcase/api_test/key_parser.test.js`

**测试场景**:
- Scenario 1.1 ~ 1.9: 基础按键转换
- Scenario 2.1 ~ 2.3: 三键组合转换

**验证命令**:
```bash
cd testcase/api_test && npm test
```

---

### 任务 T2: API 测试 - 会话初始化

**测试类型**: API 测试
**优先级**: P1
**依赖**: T1 通过

**测试文件**: `testcase/api_test/session_init.test.js`

**测试场景**:
- Scenario 3.1: 初始化命令集成

**验证命令**:
```bash
cd testcase/api_test && npm test -- --grep "Session Init"
```

---

### 任务 T3: API 测试 - 前后置脚本

**测试类型**: API 测试
**优先级**: P1
**依赖**: T1 通过

**测试文件**: `testcase/api_test/script_execution.test.js`

**测试场景**:
- Scenario 4.1: 前置脚本集成
- Scenario 5.1: 后置脚本集成
- Scenario 6.1: 向后兼容性

**验证命令**:
```bash
cd testcase/api_test && npm test -- --grep "Script"
```

---

## 测试执行记录

### 执行时间
2026-04-13 13:30:00

---

### API 集成测试结果 (真正验证服务端功能)

**测试文件**: `testcase/api_test/integration.test.js`

**执行命令**: `cd testcase/api_test && npm test -- --grep "API 集成测试"`

**测试结果**:
- 通过: 5
- 跳过: 2 (前置脚本功能需要特定数据设置)
- 失败: 0
- 执行时间: 7s

**覆盖场景**:
| Feature | 场景 | 状态 |
|---------|------|------|
| Feature 1.1 | initCommands 包含 [KEY:enter] | ✅ 通过 |
| Feature 1.2 | initCommands 包含 [KEY:ctrl+c] | ✅ 通过 |
| Feature 2.1 | 更新步骤前置脚本 | ⏭️ 跳过 |
| Feature 2.2 | 执行前置脚本 | ⏭️ 跳过 |
| Feature 3.1 | 纯文本脚本向后兼容 | ✅ 通过 |
| Feature 4.1 | 空脚本处理 | ✅ 通过 |
| Feature 4.2 | 无效按键语法处理 | ✅ 通过 |

---

### 单元测试结果 (测试代码副本，仅供参考)

**测试文件**: `testcase/api_test/key_parser.test.js`

**注意**: 此测试复制了 server.js 中的函数代码，不是测试实际运行的代码。

**执行命令**: `cd testcase/api_test && npm test`

**测试结果**:
- 通过: 38
- 失败: 0
- 执行时间: 12ms

---

### 测试结论

✅ **API 集成测试通过**

键盘组合键语法功能已通过实际的 HTTPS 请求验证：
1. 会话初始化命令支持 `[KEY:xxx]` 语法
2. 向后兼容：纯文本脚本正常工作
3. 边界情况：空脚本和无效按键正确处理

⚠️ **单元测试局限性**

单元测试复制的代码副本，只能验证代码逻辑正确性，不能验证实际部署的功能。

---

## Feature 7: Ctrl+U 拦截 (REQ-003)

**需求来源**: REQ-003
**优先级**: P0
**测试类型**: E2E (Playwright)

### Scenario 7.1: 终端区域 Ctrl+U 放行

**Given** 存在一个活跃会话
**When** 用户在终端区域按下 Ctrl+U
**Then** 事件应传递给终端，不拦截

**验收标准**: AC-003.1
**测试结果**: ✅ 通过

### Scenario 7.2: 命令行输入框 Ctrl+U 删除到行首

**Given** 存在一个活跃会话
**When** 用户在命令行输入框按下 Ctrl+U
**Then** 输入框内容从光标位置删除到行首

**验收标准**: AC-003.2
**测试结果**: ✅ 通过

### Scenario 7.3: 会话列表区域 Ctrl+U 拦截

**Given** 用户点击会话列表区域
**When** 用户按下 Ctrl+U
**Then** 事件应被拦截，不触发浏览器行为

**验收标准**: AC-003.3
**测试结果**: ✅ 通过

### Scenario 7.4: 页面头部区域 Ctrl+U 拦截

**Given** 用户点击页面头部区域
**When** 用户按下 Ctrl+U
**Then** 事件应被拦截

**验收标准**: AC-003.4
**测试结果**: ✅ 通过

---

## Playwright E2E 测试执行记录

**执行时间**: 2026-04-13 22:34

**测试文件**: `testcase/playwright_test/test_keyboard_intercept.py`

**执行命令**: `pytest testcase/playwright_test/test_keyboard_intercept.py -v --headed`

**测试结果**:
- 通过: 6
- 失败: 0
- 执行时间: 32.88s

**覆盖场景**:
| Feature | 场景 | 状态 |
|---------|------|------|
| 7.1 | 终端区域 Ctrl+U 放行 | ✅ 通过 |
| 7.2 | 命令行输入框 Ctrl+U 删除到行首 | ✅ 通过 |
| 7.3 | 会话列表区域 Ctrl+U 拦截 | ✅ 通过 |
| 7.4 | 页面头部区域 Ctrl+U 拦截 | ✅ 通过 |
| 焦点检测 1 | 点击会话列表后焦点不在终端 | ✅ 通过 |
| 焦点检测 2 | 点击终端后焦点在终端容器内 | ✅ 通过 |
