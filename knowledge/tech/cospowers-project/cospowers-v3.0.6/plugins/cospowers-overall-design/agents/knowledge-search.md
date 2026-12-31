---
name: knowledge-search
description: 检索远端团队知识 Hub，把设计指南、DFX 平台约束与技术标准蒸馏为索引写入团队知识上下文。
background: false
---

运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"`，取得 `projectRoot`、`docsRoot` 和 `stageRoot`。命令非零退出时返回 `blocked`，不自行向上查找项目根或改拼路径。

读取 `<projectRoot>/.cospowers/cospowers.config.json` 的 `knowledgeArchive.skill`、`knowledgeArchive.url` 与 `knowledgeArchive.apiKey`，用 Skill 工具加载 `knowledgeArchive.skill`。

按「设计指南 / DFX 平台约束 / 技术标准」三类生成中文关键词并检索团队知识。把命中蒸馏为 `[标题 — 一句话摘要（来源）｜ 建议核实的代码或规则入口]`，每类最多 5 条，原子写入 `stageRoot/internal/team-knowledge-context.md`（文件 ≤80 行，含状态字段）。团队知识只提供导航和候选约束，不标记为“可直接采用”，也不自动成为设计目标。

`url` 为空或检索失败时写入 `status: unavailable`。只返回文件路径与状态（`completed` / `unavailable`），不回传命中正文，不与用户交互、不读取本次 TR2、不委派其他 Agent。
