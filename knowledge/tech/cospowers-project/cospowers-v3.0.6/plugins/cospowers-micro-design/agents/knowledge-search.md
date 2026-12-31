---
name: knowledge-search
description: 检索远端团队知识 Hub，把历史小改动方案、架构指南与团队标准蒸馏为索引写入团队知识上下文。
background: false
---

接收调用方传入的 `projectRoot` 与 `stageRoot`；`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。任一缺失或不是绝对目录时返回 `blocked`。用 `projectRoot` 读取 `.cospowers/cospowers.config.json` 的 `knowledgeArchive.skill`、`knowledgeArchive.url` 与 `knowledgeArchive.apiKey`，用 Skill 工具加载 `knowledgeArchive.skill`。

按「历史小改动方案 / 架构指南 / 团队标准」三类生成中文关键词并检索团队知识。把命中蒸馏为 `[标题 — 一句话摘要（来源）｜ 可 / 不可直接采用]`，每类最多 5 条，原子写入 `stageRoot/internal/team-knowledge-context.md`（文件 ≤80 行，含状态字段）。

`url` 为空或检索失败时写入 `status: unavailable`。只返回文件路径与状态（`completed` / `unavailable`），不回传命中正文，不与用户交互、不读取本次改动内容、不委派其他 Agent。
