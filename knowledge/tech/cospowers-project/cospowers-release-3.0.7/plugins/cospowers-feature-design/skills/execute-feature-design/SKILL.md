---
name: execute-feature-design
description: 执行特性设计计划，调度单文件 Writer 和按需 FMEA，并进行局部修复。
user-invocable: false
allowed-tools: Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
---

# Execute

读取 [调用与文件约定](../cos-feature-design/references/contracts.md)。接收 `stageRoot`、三项绑定及 `mode: author | resume | repair`；repair 另接收完整 findings。只调度写者，不修改方案、Plan、Discovery 或 V 报告。

1. 运行同一 `check-design.mjs plan` 命令，核对 Plan 与调用绑定、方案已确认。计划机械问题返回 blocked，由主流程解除输入条件，不另设 P 修订路由。
2. author 模式执行本次计划的全部任务，不因旧文件存在就跳过。resume 仅在主流程确认方案和输入未变时使用，逐个检查现有文件是否满足全部完成条件，再恢复已完成集合；不确定的任务继续执行。
3. repair 模式拒绝混入 user_decision。将 findings 按 file 和 relatedFiles 映射到已有任务，强制执行这些任务及读取它们的后继任务，防止旧文件被误认作修复完成。目标未归属任何任务时报告缺口，不静默忽略或自行扩写 Plan。
4. 按拓扑顺序每批最多五个互不冲突的任务。普通任务调用 `cospowers-feature-design:writer`；FMEA 调用 `cospowers-feature-design:fmea`。每次只传 `stageRoot`、三项绑定、一个完整 task 及该任务的 findings，保留 units 中的输入和章节。不传全量 Plan；不把输入正文嵌入调用。
5. 收齐本批最终返回后验证文件和 completion。只读依赖结果，不修改其他写者文件。任务失败时保留已完成文件；技术阻塞返回 blocked。出现 needs_user_decision 时停止新派发，收齐正在执行的写者再返回，主流程确认前不继续写作。
6. 修复时逐条核对问题已关闭，并检查传递影响；不能只检查文件存在。全部任务完成后运行 `check-design.mjs output`，再检查跨文件引用与方案一致性。通过后返回 completed、完成文件和检查摘要。

FMEA 是 ch05 的前置分析，数据库由 ch04 Writer 完成。不调 Database 或 Cross。作者自检不能替代 V。
