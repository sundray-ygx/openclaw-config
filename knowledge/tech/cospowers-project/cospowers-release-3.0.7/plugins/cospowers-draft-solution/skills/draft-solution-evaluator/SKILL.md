---
name: draft-solution-evaluator
description: Use when one draft-solution.md needs an isolated read-only contract and confirmed-Brief fidelity evaluation
allowed-tools: Read Grep Write
---

# 评估方案初稿

接收 `briefPath`、`draftPath` 和 `evaluationPath`。Brief 与 Draft 只读，只覆盖写入 `evaluationPath`。

逐项检查：

1. Brief 为 `confirmed`，Draft 存在且非空；
2. Draft 包含方案概览、决策总览、核心决策、修改前后流程、关键 DFX、风险与取舍、后置事项；
3. 一句话方案、方案摘要和决策总览能在第一屏说明完整方向；
4. 决策总览覆盖 Brief 的全部方案决定，且只展开 1～2 个真正影响整体方向的核心决策；
5. 每个核心决策含真实候选、六维对比、结论及采纳方案的复用点、新增改动、数据或控制流和关键边界；
6. 候选是真实可权衡的替代，不以明显不满足要求的选项充当挑战者；
7. 修改前后流程是系统内部流程，包含 Mermaid 和明确新增节点；
8. 性能、资源、可靠性和安全均已处置或写明不适用原因，数字具有 Brief 来源；
9. Brief 中每个已确认方案方向、硬约束、DFX 取舍和风险均有准确落点；
10. Draft 没有新增、替换或弱化 Brief 的方案语义；
11. 当前代码或参考实现没有被写成用户目标；
12. Mermaid、编号、术语和跨章节引用一致；
13. 不含模板示例、TODO、TBD、模糊词或未处置的核心方案语义；
14. 后置事项均来自 Brief，并写明后续阶段和原因；
15. 不含跨仓库逐文件清单，不越权展开完整 REQ、OpenAPI、数据库、类、函数或算法设计。

报告包含每项结论及 findings。每条 finding 固定包含 `id`、`location`、`problem`、`briefRefs`、`repairAction`：

- 全部通过：写入 `status: passed` 并返回 `passed`；
- 存在可由 Brief 唯一修复的问题：写入 `status: failed` 并返回完整 findings；
- 输入、路径、权限或工具不可用：返回 `blocked`。

不评分、不修改 Draft、不提出新的方案候选。
