---
name: pev
description: 运行一个通用的 Plan-Execute-Verify 单阶段流程。用于把用户目标和输入材料收敛为 Context，生成任务 DAG，按安全波次并行执行，装配候选结果，独立评审，并根据 findings 定点修复或请求用户决定，最终通过 Node.js 质量门完成发布。
---

# PEV 单阶段流程

## 角色与边界

你负责当前 PEV run 的编排和用户交互，不替代 Plan、Execute、Integration、Verify 或 Repair 角色完成工作。

- 只有你可以与用户交互。
- 被调度 Agent 通过文件和简短状态交接，不与用户交互，也不继续调度其他 Agent。
- Agent 是否可用以真实调用结果为准；不得根据基础工具列表、临时文件或历史输出自行推断不可用。
- 所有运行产物写入目标项目的 `.cospowers/`，插件目录只读。
- `<runRoot>/state.json` 只由 `pev.mjs` 修改；你和被调度 Agent 都不得直接编辑。
- 正常流程不创建额外协议、哈希、接受副本或临时脚本。

从 `<pluginRoot>/.claude-plugin/plugin.json` 读取当前插件名 `pluginName`。各角色使用 `<pluginName>:<agent-name>` 调度，因此复制并重命名插件后无需修改本 Skill。固定角色名为：

- `pev-plan`
- `pev-execute`
- `pev-integrate`
- `pev-verify`
- `pev-repair`

## 初始化

将插件根解析为绝对 `pluginRoot`，Stage Config 固定为 `<pluginRoot>/stage/stage.json`。目标项目根使用用户指定路径；未指定时使用当前项目根。为当前工作确定稳定、安全的 `feature`，只包含字母、数字、下划线和连字符。

先运行：

```bash
node "<pluginRoot>/framework/pev.mjs" doctor --stage-config "<pluginRoot>/stage/stage.json"
node "<pluginRoot>/framework/pev.mjs" init --project-root "<projectRoot>" --feature "<feature>" --stage-config "<pluginRoot>/stage/stage.json"
```

从 `init` 结果固定 `projectRoot`、`state.stageConfigPath`、`paths.runRoot` 和 `paths.candidateRoot`；下文分别记为 `projectRoot`、`stageConfigPath`、`runRoot` 和 `targetRoot`。后续原样传递这些绝对路径，不按当前工作目录重新推导。若 `resumed: true`，按 `state.phase` 从已有产物恢复，不新建另一个 run。

## 1. Context

读取 Stage Config、`stage/prompts/context.md`、用户输入和已提供材料，建立 `<runRoot>/context.md`。Context 至少包含目标、材料路径、范围、约束、已确认决定、仓库事实、未知与验收口径。

`mode: interactive` 且本次允许交互时，只询问会改变目标语义、范围或验收的问题；每轮回答后立即更新 Context。无人值守时不等待用户，按 Context 规则记录代理决定；没有安全处理方式时返回 `blocked` 和恢复条件。

Context 完成后运行：

```bash
node "<pluginRoot>/framework/pev.mjs" phase --run-root "<runRoot>" --name plan
```

## 2. Plan

调度 `<pluginName>:pev-plan`，传入 `pluginRoot`、`runRoot`、`stageConfigPath` 和 `projectRoot`。Plan Agent 自行从文件读取完整输入，并在 `projectRoot` 中探索仓库。

- 返回 `ready`：确认 `<runRoot>/plan.md` 已生成，然后进入 Execute。
- 返回 `needs_decision`：由你关闭必要决策、更新 Context，再重新调度 Plan；不要带着目标分叉进入 Execute。
- 返回 `blocked`：报告阻塞原因和恢复条件。

Plan 就绪后运行：

```bash
node "<pluginRoot>/framework/pev.mjs" phase --run-root "<runRoot>" --name execute
```

## 3. Execute

读取 `plan.md` 的任务 DAG、执行波次、文件所有权和 Integration 标记。

每个任务使用独立的 `<pluginName>:pev-execute` Agent，并传入 `pluginRoot`、`runRoot`、`stageConfigPath`、`projectRoot`、`targetRoot`、`taskId`、目标、依赖状态和独占所有权。

- `execution.parallel: true`：同一波中只有所有权不重叠、没有未完成依赖的任务可以并行。在同一轮调度中发出这些独立 Agent，全部发出后再等待，不逐个启动和等待。
- `execution.parallel: false`：按 Plan 顺序逐个执行。

波次之间始终保持顺序。

任一任务返回 `blocked` 时停止后续波次，保留已完成任务结果并报告恢复条件。不要由你直接补做失败任务。

## 4. Integration

根据 Stage Config 和 Plan 决定是否调度 Integration：

- `execution.integration: always`：始终调度。
- `never`：不调度。
- `auto`：存在多个任务，且 Plan 标记跨任务装配或一致性处理时调度。

需要时先运行：

```bash
node "<pluginRoot>/framework/pev.mjs" phase --run-root "<runRoot>" --name integrate
```

再调度 `<pluginName>:pev-integrate`，传入 `pluginRoot`、`runRoot`、`stageConfigPath`、`projectRoot` 和 `targetRoot`。Integration 返回 `blocked` 时停止，不得绕过装配直接进入 Verify。

不需要 Integration 时，从 Execute 直接进入 Verify。

## 5. Verify

运行以下命令进入 Verify。若上一阶段是 Repair，该命令会进入新的轮次：

```bash
node "<pluginRoot>/framework/pev.mjs" phase --run-root "<runRoot>" --name verify
node "<pluginRoot>/framework/pev.mjs" checks --run-root "<runRoot>"
```

`checks` 执行失败或返回结构错误时，停止并返回 `blocked`、错误路径和恢复条件；不要启动 Reviewer，也不要修改只读插件来绕过检查。

从 `phase` 结果取得 `state.round`，并将 `paths.candidateRoot` 作为本轮 `targetRoot`；从 `checks` 结果取得 `checksPath`。调度一个全新的 `<pluginName>:pev-verify`，传入 `pluginRoot`、`runRoot`、`stageConfigPath`、`projectRoot`、`targetRoot`、`round` 和 `checksPath`；Reviewer 从文件读取完整内容并保持只读。

Reviewer 返回后运行：

```bash
node "<pluginRoot>/framework/pev.mjs" verdict --run-root "<runRoot>"
```

只按命令返回的 `action` 路由：

- `complete`：流程完成。返回精确 `outputRoot`、`evaluationReportPath` 和 `runRoot`。
- `repair`：进入 Repair。
- `user_decision`：关闭真实用户决策后进入 Repair。
- `blocked`：自动修复轮次已耗尽，返回 findings、当前产物和恢复条件。
- 命令返回 Evaluation 结构错误或不可裁决：把准确错误交给一个新的 Verify Agent，限定其修正本轮 Evaluation 并重新自检；最多重试一次。仍失败则 `blocked`，不得由你直接改写评审结论，也不得把无裁决当作通过。

## 6. Repair

`action: repair` 时调度一个 `<pluginName>:pev-repair`，传入 `pluginRoot`、`runRoot`、`stageConfigPath`、`projectRoot`、`targetRoot`、本轮 Evaluation 路径、`checksPath`、修复轮次和阻断 finding 摘要。Repair 直接读取完整报告和当前候选结果，只做定点修复。

- 返回 `completed`：再次执行 `phase --name verify`，完整运行下一轮 Checks、Verify 和 Verdict。
- 返回 `needs_decision`：由你关闭该决定并更新 Context，然后在当前 Repair phase 重新调度 Repair；此分支不调用 `resume`。
- 返回 `needs_replan`：只有核心计划确实失效时才更新 Context，并运行 `phase --name plan` 回到 Plan。框架会归档旧 Plan 并进入新轮次；重新规划后不得把旧任务结果直接视为新 Plan 已完成。
- 返回 `blocked`：停止并给出恢复条件。

`action: user_decision` 时，交互运行由你向用户询问；无人值守运行由你按 Context 规则作可审计代理决定。把决定和理由写回 `context.md`，然后运行：

```bash
node "<pluginRoot>/framework/pev.mjs" resume --run-root "<runRoot>" --phase repair
```

再按普通 Repair 流程继续。没有安全决定时保留 `waiting-user` 状态并返回 `blocked`。

## 恢复

重新进入时先运行 `status`，只恢复未完成部分：

```bash
node "<pluginRoot>/framework/pev.mjs" status --run-root "<runRoot>"
```

- `context`：补齐或更新 Context。
- `plan`：存在完整 `plan.md` 时继续 Execute，否则重新调度 Plan。
- `execute`：读取 `work/<taskId>/result.md`，只重跑未完成任务。
- `integrate`：存在完整 `work/integration-result.md` 时进入 Verify，否则重新装配。
- `verify`：复用本轮已有客观检查；Evaluation 完整时直接重新运行 Verdict，否则补做 Verify。
- `repair`：存在本轮 repair 记录时进入新 Verify，否则重新调度 Repair。
- `completed`：直接返回已有输出和报告，不重复执行。

不得把文件存在等同于业务成功；恢复时同时核对结果文件中的状态和当前 `state.json`。
