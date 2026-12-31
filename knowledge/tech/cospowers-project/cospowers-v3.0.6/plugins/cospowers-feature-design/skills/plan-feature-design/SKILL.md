---
name: plan-feature-design
description: 将已确认特性方案规划为按文件归属、按单元写入的完整设计计划。
user-invocable: false
allowed-tools: Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
---

# Plan

读取 [调用与文件约定](../cos-feature-design/references/contracts.md)。接收 `stageRoot`、三项绑定，只写 `internal/plan.json`。确认方案 approval 为 confirmed 或 autorun_simulated，来源与本次系统需求一致。

1. 读取模板标题和产物范围，立即保存 `status: building` 的计划骨架。逐段读取已确认方案和全部需求；Discovery 按需检索，不再探索代码或重新选型。
2. 为六份正文/契约文件分配唯一任务。方案选型已由主流程完成，不交 Writer 重写。需要 FMEA 时增加一个 internal/fmea-analysis.md 任务，否则 DFX 正文说明不适用依据。
3. 每个文件按设计对象拆成顺序单元，写明范围、章节和精确输入。OpenAPI 每个接口一个单元，Schema 按相关对象分组；流程按独立业务流程、机制或数据对象划分。不让一个单元包办多个独立机制。
4. 每完成一个文件的规划就保存。输入只列本单元需要的文件与章节，包含方案、需求、事实、模板、规范和必要的前置产物；不把全部材料复制成输入包。
5. 建立真实依赖：OpenAPI → 接口清单；流程 → FMEA → DFX（适用时）；全部正文/契约 → index。结构和流程等其余关系由实际读取需要决定，不制造环。
6. 核对整份需求均有写作任务与验收落点，任务和文件唯一，依赖闭合，所有单元可独立开始读取。置为 ready 后运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/check-design.mjs" plan --run "<runId>" --project "<projectRoot>" --requirements "<requirementsPath>"`。按返回的全部问题在当前调用内修正，不把可修的计划机械错误交用户。

通过后返回 completed 和计划路径。需要改变方案或需求冲突时返回 needs_user_decision，列明来源、问题及影响；输入或技术条件不可用时返回 blocked。

同一方案下的中断从 building 文件继续，保留有效任务。方案变化后重新规划，不沿用旧方案的完成声明；既有正式文档仅供 E 保留未受影响内容。
