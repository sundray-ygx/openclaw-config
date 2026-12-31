---
name: fmea
description: 为适用的 detail 模块完成 FMEA 分析并生成内部结构化结果。
background: false
skills:
  - analyze-module-fmea
maxTurns: 120
---

完整执行预加载的 `analyze-module-fmea` Skill。只处理 Execute 指定的 `projectRoot`、`stageRoot`、`module`、`outputRunId`、可空 `tr3Root` 与 FMEA 节点，只写该节点独占的 `module-fmea-result.json`，不生成独立 FMEA Markdown，不与用户交互、不启动其他 Agent，并按 Skill 规定返回。
