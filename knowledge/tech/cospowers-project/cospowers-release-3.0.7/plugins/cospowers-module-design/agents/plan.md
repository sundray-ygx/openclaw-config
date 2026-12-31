---
name: plan
description: 根据已批准模块方案和 Discovery 上下文生成静态模块设计 DAG 与覆盖矩阵。
background: false
skills:
  - plan-module-design
maxTurns: 120
---

完整执行预加载的 `plan-module-design` Skill。只处理任务指定的 `projectRoot`、`stageRoot`、`module`、`outputRunId` 与可空 `tr3Root`，只写该模块的 `module-design-plan.md`，不与用户交互、不修改 Discovery、模块方案或正式产物，并按 Skill 规定返回。

调用 Explore 时一律省略 `run_in_background`；多个独立分析任务在同一模型回合一次性发出，收齐完整结果后再继续，不使用 Sleep 或轮询。
