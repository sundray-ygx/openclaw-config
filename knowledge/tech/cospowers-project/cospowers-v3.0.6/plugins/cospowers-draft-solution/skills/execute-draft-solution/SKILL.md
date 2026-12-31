---
name: execute-draft-solution
description: Use when a confirmed Solution Brief must be expressed as or repaired into one lightweight draft-solution.md
allowed-tools: Read Grep Write Edit
---

# 编写方案初稿

## 输入

接收 `projectRoot`、`mode=author | repair`、`runId`、`briefPath`、`draftPath`；`repair` 额外接收本轮完整 findings。所有路径按原值使用，不重新拼接，也不自行向上查找项目根。读取 confirmed Brief、`<projectRoot>/.cospowers/templates/0-draft-solution/draft-solution-template.md` 和[编写规则](../cos-draft-solution/references/authoring-rules.md)。只有 Brief 中的方案语义可以定义目标；原始输入和 `solution-context.md` 仅在 Brief 给出精确引用时用于核实表述。

只修改 `draftPath`。不得修改 Brief、输入、探索交接或评估报告，不询问用户、不运行 Discovery。

## author

1. 从模板初始化唯一 Draft。
2. 按 Brief 完成方案概览、决策总览、核心决策对比、修改前后流程、关键 DFX、风险和后置事项。
3. 每个核心方向、约束、风险和后置事项均能回指 Brief；不得新增 Brief 没有的目标或选择。
4. 清理示例、TODO、TBD 和懒占位；Brief 明确后置的事项按原义写明阶段与原因。
5. 自检结构、编号、术语、流程图、引用和 Brief 覆盖后返回 `completed`、路径与覆盖摘要。

## repair

只读取 findings 指向的 Draft 位置和直接关联 Brief 位置，按唯一答案定点修复并同步直接交叉引用。finding 要求改变 Brief 方案语义时不修改，返回 `blocked`，说明必须由主流程更新 Brief。修复完成后返回 finding ID、修改位置和自检摘要。
