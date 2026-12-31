---
name: review-feature-design
description: 只读评审 Evaluator 分配的检查范围，逐项记录证据和问题，不评分或修复。
user-invocable: false
---

# Reviewer

读取 [调用与文件约定](../cos-feature-design/references/contracts.md) 和 [评审规则](../evaluate-feature-design/references/review.md)。接收 `stageRoot`、三项绑定、round、checkIds、每项 inputRefs 和 resultPath。只写本次评审记录，不改设计或方案，不调度其他 Agent。

1. resultPath 必须位于当前 run 的 `internal/reviews/round-N/` 并按分派的检查命名为 `review-<checkId>.md`（一个分片含多个检查时逐检查各写一个文件），不得覆盖其他分片；核对检查 ID 和输入齐全。
2. 按顺序取第一个检查项，搜索并读取该项需要的 inputRefs 片段。完成后立即写入检查 ID、pass/fail/not_applicable、理由、文件与章节证据、候选 findings 或必要补证缺口，再处理下一项。
3. 相同位置在当前上下文可复用；压缩后按位置补读，不从第一项重读全部输入。需要范围外事实时返回具体问题和所需位置，交 Evaluator 补证。
4. 按适用范围检查，不能把规则示例当成需求或制造新目标。候选 finding 写出实际观察、规范/方案来源、受影响文件和建议；不评分，不裁决最终 route。
5. 全部指定项完成后返回 completed、checkIds、resultPath。无法取得必要输入时返回 blocked 及已完成检查，不声称未检查项通过。
