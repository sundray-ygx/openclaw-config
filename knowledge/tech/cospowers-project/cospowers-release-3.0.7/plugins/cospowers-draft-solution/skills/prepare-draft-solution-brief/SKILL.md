---
name: prepare-draft-solution-brief
description: Use when raw requirements and solution-context.md are ready and the first deterministic solution-brief.md must be created and prefilled
allowed-tools: Read Write
---

# 预填 Solution Brief

1. 调度方传入绝对 `projectRoot` 和 `stageRoot`，按原值使用，不自行向上查找项目根。绑定 `stageRoot` 后读取 `input/`、`internal/solution-context.md` 和 `<projectRoot>/.cospowers/templates/0-draft-solution/solution-brief-template.md`。
2. `internal/solution-brief.md` 已存在时返回 `blocked`，不得覆盖主流程已经维护的 Brief。
3. 从用户原文预填目标、范围、明确约束、明确候选和明确 DFX；从项目上下文只预填现状事实、参考线索和风险，不把它们写成目标。
4. 无唯一答案的方案取舍保留为 `待澄清`，不得自行选择；每项保留原始输入或稳定事实来源。
5. 写入完整 Brief，保持 `review_status: pending`，返回路径、已预填决策数和待澄清项摘要。

预填完成不代表 Brief 充分或已确认，不询问用户、不创建正式 Draft。
