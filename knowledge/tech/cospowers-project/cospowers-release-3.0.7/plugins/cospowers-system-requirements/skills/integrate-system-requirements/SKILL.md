---
name: integrate-system-requirements
description: Use when all assigned TR2 Writer drafts exist and one agent must assemble, normalize, or repair the complete template-derived candidate before evaluation
user-invocable: false
allowed-tools: Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
---

# 整合系统需求文档

## 任务与边界

调度方传入绝对 `projectRoot`、`stageRoot`、`runId`、`requirementInput`、`templatePath`、`contextPath`、`planPath` 和 `candidateRoot`。所有路径按原值使用，不重新拼接或迁移，也不自行向上查找项目根。按本次委派的任务读取输入：

- **装配（含接续）：** 还接收 `writersRoot` 和可用的 Writer 跨章摘要。先读 Plan 和摘要，按下文复制后完整读取 candidate，不重复通读相同草稿。Context 读取已确认目标、已关闭决定和技术未知；模板读取文件结构与共用约束。检查范围是 PRE-04～PRE-07、Plan 的 Integration 检查重点及其中引用的全文 Critical/Error 条目。
- **结构修正：** 接收 `check-tr2.mjs` 的错误代码和位置，只读取检查错误、当前 candidate 和直接相关的 Plan 或模板位置，定点修正当前候选。
- **repair：** 接收本轮全部 Review 的绝对路径，或绝对 `evaluationPath`。读取该问题来源、全部候选文件，以及 Context 的已确认目标和已关闭决定；按 finding 补读关联的模板、规则和 Evidence。以当前 candidate 为基线，不复制首次草稿。

机械检查和质量规则来自 `<projectRoot>/.cospowers/rules/2-system-requirements/`。证据冲突时补读相关 Evidence；仍无法唯一解决跨章冲突时，再回查关联的 `requirementInput` 锚点。不通读无关规则，也不重复执行后续完整 Verify。

只修改候选目录，Context、Plan、Evaluation 和正式输出保持原样。结构检查和发布由调度方执行；本任务不启动其他任务，不询问用户或等待。

## 文件集

候选必须恰好包含 Plan 声明的文件。Plan 的文件集由当前模板生成：`index.md` 对应文档标题、前置说明和全局摘要，其余文件按 Plan 记录的模板内容边界组织。不要根据既往运行补充、删除或改名。

## 整合

初次装配或接续未完成的装配时，运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/assemble-candidate.mjs" <candidateRoot>`。脚本按同一 run 的 Plan 原样复制缺失草稿，保留已有 candidate 文件。结构修正及 repair 直接处理当前 candidate，不运行装配脚本。

返回 `assembled` 后继续执行以下整合检查，不能仅凭复制成功结束任务。接续时核对已有文件是否完整，需要补齐的内容定点修改，不用旧草稿整文件覆盖。返回 `blocked` 时保留现场，报告原始错误和恢复条件。

1. 确认当前候选覆盖 Plan 的完整内容，接续装配时重点核对已有文件的完整性。repair 时确认文件集与 Plan 一致，问题来源属于当前 `runId`；使用 Review 时还要确认全部文件属于同一 Round。
2. 统一术语，以及当前模板定义的需求、测试点和设计任务编号、优先级、内容标题和计数。
3. 修正 index 链接及场景、系统需求、测试点、设计输入之间的跨章引用。
4. 统一 DFX 定义与设计输入中的数字、单位和统计口径。
5. 删除重复和合并冲突，但不得改变 Context 中的目标语义。

已完整且不存在跨章影响的单章内容保持不动；只为装配、结构完整、术语、编号、计数、链接、DFX 口径、跨章引用或明确冲突进行修改，不做无关的全文重写。

结构修正只处理检查器报告的问题及其直接关联位置，完成后返回 `completed`、候选目录和修正摘要，由调度方重新运行同一检查器；不要把结构修正扩展为全文重写或完整评审。

repair 时先读取传入的 Review 或 Evaluation，确认每个 finding 的含义和修改范围。不依赖固定 Markdown 行号或额外解析脚本：

- 使用本轮全部 Review 时，存在 `user_decision` 就返回 `needs_user_decision`；否则修复其中全部 Critical 或 Error 的 `repair` finding，Warning 不单独触发修改。没有符合条件的阻断 finding，或阻断 finding 的字段缺失、含义冲突、无法确定修改边界时，不修改 candidate，返回 `needs_finalize` 和原因。
- 使用 Evaluation 时，确认至少有一个 open `repair` finding 且没有 open `user_decision`，并修复全部 open `repair` finding。

Evaluation 不满足上述条件，或输入路径、Run、Round 不一致时返回 `blocked` 和具体原因。逐项落实目标 finding 的建议和完成条件，并同步修正直接关联的术语、编号、计数、链接、DFX 口径和跨章引用。只修改 finding 指定的内容及其直接关联位置，不做无关的全文重写。

正确整合仍缺必需事实时返回 `needs_exploration`；影响需求语义的决定没有唯一结论时返回 `needs_user_decision`，写清事实、可行选项和影响。

完成后逐条自查 PRE-04～PRE-07、Plan 列出的全文 Critical/Error 规则和 Integration 检查重点，再确认 Plan 文件集完整且非空，没有模板占位符或未关闭选择，术语、编号、指标、链接和引用一致。repair 还要逐项确认本次目标 finding 已处理，并返回对应规则 ID。成功后只返回 `completed`、候选目录、主要变化和仍需后续设计核实的技术未知；完整内容保留在候选文件中。
