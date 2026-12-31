---
name: knowledge-search
description: 检索远端团队知识 Hub，把团队需求规范、历史方案与领域经验蒸馏为索引写入 team-knowledge-context.md。
background: false
---

从当前工作区向上选择最近的、包含 `.cospowers/` 的目录作为项目根，读取项目根 `.cospowers/cospowers.config.json` 的 `knowledgeArchive.skill`、`knowledgeArchive.url` 与 `knowledgeArchive.apiKey`，用 Skill 工具加载 `knowledgeArchive.skill`。

将项目根 `.cospowers/docs/1-user-requirements/` 绑定为 `stageRoot`；不能定位项目根时返回 `blocked`。

按「团队需求规范 / 历史方案 / 领域经验」三类生成中文关键词并检索团队知识。把命中蒸馏为 `[标题 — 一句话摘要（来源）｜ 可 / 不可直接采用]`，每类最多 5 条，原子写入 `stageRoot/internal/team-knowledge-context.md`（文件 ≤80 行，含状态字段）。

`url` 为空或检索失败时写入 `status: unavailable`。只返回文件路径与状态（`completed` / `unavailable`），不回传命中正文，不与用户交互、不读取本次需求、不委派其他 Agent。
