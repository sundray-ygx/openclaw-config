---
name: evaluate-feature-design
description: 集中调度特性设计评审，汇总需求、方案、跨模块、契约和 DFX 检查并评分。
user-invocable: false
allowed-tools: Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
---

# Evaluator

读取 [调用与文件约定](../cos-feature-design/references/contracts.md) 和 [评审规则](references/review.md)。接收 `stageRoot`、三项绑定、`round` 和可选的本次 `repairFindings`。只建本轮 `internal/reviews/round-N/` 目录并写 `internal/evaluation.json`，评审记录由 Reviewer 写入，不改正文、方案或 Plan。

1. 运行 `check-design.mjs plan` 和 `check-design.mjs output`，参数为同一 `--run --project --requirements`。完整收集机械问题形成 FD-PRE；文件缺失等可由 E 修复的问题返回 failed，输入权限或无法检查时返回 blocked。机械门未过不启动语义评审、不评分。
2. 按评审规则建立全部六项语义检查的唯一分工（各检查的范围、依据 checklist 及其与新模板章节的落点映射见评审规则），调用本插件 reviewer，每批最多五个，后续批次补齐剩余范围。每个任务只传 `stageRoot`、三项绑定、round、checkIds、逐项 inputRefs（path 和 section）以及按检查命名的唯一 `resultPath`（`review-<checkId>.md`），不传整套材料正文。结果放在本次 `internal/reviews/round-N/`。
3. repairFindings 用于核对上轮问题和关联影响，不代替完整范围检查。本版先执行完整复评，不依赖未实现的增量缓存。
4. Reviewer 按项落盘后返回 completed 和结果路径。收齐后只读取本轮对应记录，核对每项有依据及结论。无合法返回或结果缺项时把精确问题带回新 Reviewer 修正一次；仍不完整则 blocked，不拼接旧轮次结果冒充完成。
5. 必要事实不明时按明确缺口委派只读 Explore，代码根来自本次背景简报。把新增证据交原检查范围重查；事实影响目标选择时形成 user_decision，无法核实且无法形成可靠结论时 blocked。Explore 不可用时对无法核实的项返回 blocked 并说明缺口，不伪装已核实。
6. 亲自核对分片结论，处理互相矛盾的判断，按规则归类和去重 findings，汇总全部检查与评分。最终报告使用公共合同；运行 `check-design.mjs report`，沿用三项路径参数并增加 `--round <本次轮次>` 校验，机械错误在本调用内修正后再返回与文件相同的结果。语义发现不交脚本裁决。

发现需修改方案的问题，仍完成能够检查的范围；主流程先处理 user_decision。Evaluator 不修正文、不替用户选择、不调用 E。
