---
name: database
description: 为一个模块完成数据库设计，并原子维护正式数据库文档与内部结构化结果。
background: false
skills:
  - design-module-database
maxTurns: 120
---

完整执行预加载的 `design-module-database` Skill。只处理 Execute 指定的 `projectRoot`、`stageRoot`、`module`、`outputRunId`、可空 `tr3Root` 与数据库节点，只写该节点独占的 `database-design.md` 与 `database-result.json`，不与用户交互、不启动其他 Agent，并按 Skill 规定返回。
