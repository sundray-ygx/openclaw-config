# cospowers 5 分钟 Quick Start

> 通过一个完整的创新路线示例，5 分钟了解 cospowers 如何工作。

---

## 场景设定

假设你是一个前端开发者，想给团队内部工具加一个"快捷命令面板"功能。

---

## 第 1 步：安装 & 配置

### 安装 cospowers Plugin

在 Claude Code 中安装 cospowers 插件（具体方式取决于你的 Claude Code 部署方式）。

### 首次配置

> **你**：帮我配置 cospowers

**AI**：
> 好的，我来启动 cospowers 配置向导。
>
> 📋 **当前配置状态**
>
> | 配置项 | 状态 | 当前值 |
> |--------|------|--------|
> | 知识库 (Daedalus) | ⚪ 未配置 | — |
> | 知识轮毂 (evo) | ⚪ 未配置 | — |
> | 自定义规范目录 | 🟢 默认 | rules/ |
> | 自定义模板目录 | 🟢 默认 | templates/ |
> | 评估器 | 🟢 默认 | 内置 5 个 |
>
> 你想配置哪个类别？（env / kb / templates / rules / evaluators）

> **你**：暂时用默认配置就好

**AI**：
> 了解，默认配置已经可以正常工作。如果后续需要接入知识库或自定义规范，随时说"配置 cospowers"。

---

## 第 2 步：启动工作流

> **你**：我想给内部工具加一个快捷命令面板，类似 VS Code 的 Ctrl+Shift+P

**AI**：
> 🧠 启动 **brainstorming** 流程...
>
> 收到！让我先了解一下项目情况。
>
> ---
>
> **🔍 项目探索**
>
> 我看到这是一个 React + TypeScript 项目，使用了：
> - 组件库：Ant Design
> - 状态管理：Zustand
> - 已有命令系统：无
>
> ---
>
> **🔥 高压追问时间**
>
> 在开始设计之前，我需要澄清几个问题：
>
> **Q1：触发方式**
> 你说"类似 VS Code"，具体是：
> - (a) 键盘快捷键触发（如 Ctrl+K）？
> - (b) 全局搜索栏的增强版？
> - (c) 右键菜单入口？
>
> **Q2：命令来源**
> 命令面板中的命令从哪来？
> - (a) 硬编码的固定命令列表？
> - (b) 各模块自行注册？
> - (c) 从配置文件加载？
>
> **Q3：模糊搜索**
> 需要支持拼音搜索吗？（比如输入 "xj" 匹配 "新建"）

> **你**：Q1 选 a，用 Ctrl+K 触发。Q2 选 b，各模块自行注册。Q3 要拼音搜索。

**AI**：
> 明白了。再追问一个边界场景：
>
> **Q4：当面板打开时**
> - 页面其他内容还能操作吗？（模态 vs 非模态）
> - ESC 关闭后，下次打开是否保留上次的搜索词？

> **你**：模态的，ESC 关闭后清空搜索词。

---

## 第 3 步：方案设计

**AI**：
> 好，需求清晰了。我来做复杂度评估。
>
> ---
>
> **📊 复杂度评估**
>
> | 维度 | 评级 | 说明 |
> |------|------|------|
> | 功能复杂度 | 中 | 命令注册 + 搜索 + UI 交互 |
> | 技术难度 | 低-中 | 拼音搜索有成熟库 |
> | 影响范围 | 小 | 独立功能，不涉及现有模块改造 |
>
> **🚦 路由结果：创新路线（🔵）**
>
> 复杂度中等，无需走完整的增量流程（需求→设计→子系统设计）。
> 我会直接产出简要设计文档，然后进入实施。
>
> ---
>
> **💡 方案提案**
>
> 我推荐 **方案 A**：
>
> | 维度 | 方案 A（推荐） | 方案 B |
> |------|---------------|--------|
> | 架构 | CommandRegistry + CommandPalette 组件 | 基于事件总线的命令系统 |
> | 拼音搜索 | pinyin-pro 库 | 自建 Trie + 拼音映射 |
> | 注册方式 | `useCommand()` Hook | 装饰器 + 上下文 |
> | 开发量 | ~2 天 | ~4 天 |
> | DFX 评分 | 6 维度全达标 | 复杂度高，DFX 无明显优势 |
>
> **方案 A 的核心设计：**
>
> ```
> CommandRegistry（单例）
>   ├── registerCommand(id, {label, shortcut, handler, category})
>   ├── unregisterCommand(id)
>   └── searchCommands(query) → fuzzyMatch + pinyinMatch
>
> CommandPalette（模态组件）
>   ├── Trigger: Ctrl+K（全局监听）
>   ├── SearchBar: 输入 → 实时过滤
>   ├── CommandList: 分类展示匹配结果
>   └── Execute: Enter → handler() → 关闭面板
>
> useCommand() Hook
>   └── useEffect 注册/卸载命令
> ```
>
> 这个设计你满意吗？有想调整的地方吗？

> **你**：可以，开始吧。

---

## 第 4 步：自动生成设计文档

**AI**：
> 好的，我先把设计文档写下来，然后开始做实施计划。
>
> ✍️ 正在写设计文档 → `docs/agent-rules/specs/2026-05-18-command-palette-design.md`
>
> ---
>
> **📋 设计文档自检**
>
> | 检查项 | 结果 |
> |--------|------|
> | 核心组件定义 | ✅ CommandRegistry + CommandPalette + useCommand |
> | 接口设计 | ✅ registerCommand 参数完整 |
> | 异常场景 | ✅ 重复注册/无效快捷键/无匹配结果 |
> | 性能基线 | ✅ 搜索响应 < 50ms, 命令数上限 500 |
>
> 设计文档已保存。现在进入 **writing-plans**。

---

## 第 5 步：实施计划

**AI**：
> 📝 正在编写实施计划...
>
> 先分析现有代码风格：
> - 命名规范：camelCase 函数，PascalCase 组件
> - 测试框架：Vitest + React Testing Library
> - 文件组织：组件就近测试
>
> **📋 实施计划（3 个任务）**
>
> ---
>
> **Task 1：CommandRegistry 核心**（预计 15 分钟）
>
> 文件：
> - 新建：`src/commands/CommandRegistry.ts`
> - 新建：`src/commands/__tests__/CommandRegistry.test.ts`
>
> 步骤：
> 1. TDD RED：写测试 — 注册/注销/搜索/重复注册/拼音搜索
> 2. TDD GREEN：实现 CommandRegistry
> 3. TDD REFACTOR：优化搜索性能
>
> ---
>
> **Task 2：useCommand Hook**（预计 10 分钟）
>
> 文件：
> - 新建：`src/commands/useCommand.ts`
> - 新建：`src/commands/__tests__/useCommand.test.ts`
>
> 步骤：
> 1. TDD RED：写测试 — 注册/卸载/重复渲染
> 2. TDD GREEN：实现 Hook
>
> ---
>
> **Task 3：CommandPalette 组件**（预计 20 分钟）
>
> 文件：
> - 新建：`src/commands/CommandPalette.tsx`
> - 新建：`src/commands/__tests__/CommandPalette.test.tsx`
>
> 步骤：
> 1. TDD RED：写测试 — 打开/关闭/搜索/选择/ESC
> 2. TDD GREEN：实现 UI 组件
> 3. TDD REFACTOR：提取子组件
>
> ---
>
> ⚡ 请选择执行方式：
> - (a) **子Agent 并行执行**（推荐）—— 每个任务独立 Agent，上下文隔离
> - (b) **内联执行** —— 当前会话顺序执行

> **你**：用子Agent 执行

---

## 第 6 步：子Agent 执行

**AI**：
> 🚀 启动子Agent 并行执行模式
>
> ---
>
> **▶ Task 1/3：CommandRegistry 核心**
>
> 📤 派发 implementer 子Agent...
>
> ```
> 🔴 RED — 写测试
>   ✅ test: 注册命令后可通过 ID 查找
>   ✅ test: 搜索支持模糊匹配
>   ✅ test: 搜索支持拼音匹配 "xj" → "新建文件"
>   ✅ test: 重复注册抛出错误
>   ✅ test: 注销后不再可搜索
>
> ▶ 运行测试 → 5 failed (预期中) ✅
>
> 🟢 GREEN — 最小实现
>   ✅ 实现 registerCommand / unregisterCommand / searchCommands
>
> ▶ 运行测试 → 5 passed ✅
>
> 🔄 REFACTOR — 搜索性能优化
>   ✅ 添加搜索缓存
>
> ▶ 运行测试 → 5 passed ✅
> ```
>
> 📋 规格合规检查 → PASS ✅
> 📋 代码质量评审 → PASS ✅
> 📋 编码规范检查 → PASS ✅
>
> ---
>
> **▶ Task 2/3：useCommand Hook**
>
> 📤 派发 implementer 子Agent...
>
> ```
> 🔴 RED — 写测试
>   ✅ test: 注册命令到 Registry
>   ✅ test: 组件卸载时自动注销
>   ✅ test: 重复渲染不重复注册
>
> ▶ 运行测试 → 3 failed (预期中) ✅
>
> 🟢 GREEN — 实现 Hook
>
> ▶ 运行测试 → 3 passed ✅
> ```
>
> 📋 规格合规检查 → PASS ✅
> 📋 代码质量评审 → PASS ✅
>
> ---
>
> **▶ Task 3/3：CommandPalette 组件**
>
> 📤 派发 implementer 子Agent...
>
> ```
> 🔴 RED — 写测试
>   ✅ test: Ctrl+K 打开面板
>   ✅ test: ESC 关闭面板
>   ✅ test: 搜索实时过滤
>   ✅ test: Enter 执行选中命令
>   ✅ test: 无匹配结果时展示空状态
>
> ▶ 运行测试 → 5 failed (预期中) ✅
>
> 🟢 GREEN — 实现组件
>
> ▶ 运行测试 → 5 passed ✅
>
> 🔄 REFACTOR — 提取 SearchBar 子组件
>
> ▶ 运行测试 → 5 passed ✅
> ```
>
> 📋 规格合规检查 → PASS ✅
> 📋 代码质量评审 → PASS ✅
>
> ---
>
> ✅ **全部任务完成**
>
> 🏁 派发最终 code-reviewer（全量 diff） → PASS ✅
>
> 🧪 运行完整测试套件 → **18 tests passed** ✅

---

## 第 7 步：提交

**AI**：
> 所有任务完成，测试全部通过。现在进行标准化提交。
>
> 📝 **Commit Message 预览：**
>
> ```
> [AI-COMMIT]
> feat: 新增快捷命令面板功能 (Ctrl+K)
>
> ## 问题描述
> 内部工具缺少快捷命令入口，操作效率低
>
> ## 改动思路
> 新增 CommandRegistry + CommandPalette + useCommand Hook，
> 支持各模块自行注册命令，拼音模糊搜索
>
> ## 影响分析
> 纯新增功能，不影响现有模块
>
> ## 测试内容
> 18 个测试全部通过（注册/搜索/拼音/组件交互）
>
> [知识合规]
> 涉及 0 篇规范文档（纯前端新增功能）
>
> ## 文件清单
> + src/commands/CommandRegistry.ts
> + src/commands/CommandPalette.tsx
> + src/commands/useCommand.ts
> + src/commands/__tests__/CommandRegistry.test.ts
> + src/commands/__tests__/CommandPalette.test.tsx
> + src/commands/__tests__/useCommand.test.ts
>
> [TYPE] feat
> [TIME-STATS] T_TASK_START=2026-05-18T14:30:00
>               T_EXEC_START=2026-05-18T14:31:00
>               T_FIRST_COMPLETE=2026-05-18T14:42:00
> ```
>
> 是否推送到远程？当前分支：`feature/command-palette`

> **你**：推送，并创建 MR

**AI**：
> ✅ 已推送到 origin/feature/command-palette
> ✅ MR 已创建：`https://gitlab.example.com/project/-/merge_requests/123`
>
> ---
>
> 🎉 **工作流完成！** 从想法到可合并的代码，全程由 cospowers 引导。

---

## 回顾：AI 主动引导了什么？

| AI 主动做的事 | 如果没有 cospowers |
|--------------|-------------------|
| 拆解需求，高压追问 4 个问题 | 你可能直接说"写代码"，AI 就开始写了 |
| 评估复杂度，选择创新路线 | 没有路由，所有任务走同一流程 |
| 产出设计文档并自检 | 没有设计文档，边写边改 |
| 严格 TDD（RED→GREEN→REFACTOR） | AI 可能先写代码后补测试 |
| 独立子Agent 评审代码 | AI 自审自代码 |
| 14 段标准化 commit message | "add command palette" |
| 知识合规检查 | 无 |

**核心理念：AI 不是执行你的指令，而是引导你走完一个经过验证的工程流程。**

---

## 下一步

- 📖 阅读 [06-scenario-playbooks.md](./06-scenario-playbooks.md) 了解更多场景
- 📖 阅读 [04-skill-quickref.md](./04-skill-quickref.md) 查阅所有 Skill
- 📖 阅读 [07-advanced-topics.md](./07-advanced-topics.md) 了解进阶配置
