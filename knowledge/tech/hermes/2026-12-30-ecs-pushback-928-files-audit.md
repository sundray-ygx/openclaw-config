# ECS 首轮回灌 928 文件分类审计（c466ab8，2026-12-30）

> 结论先行：**474 个 skill 资产文件全部为已有技能的增强（references/scripts/文档），非全新技能目录；NAS 工作树落地率 100%（缺失=0），零垃圾文件；三个抽查技能 frontmatter 合法，且本会话技能列表已实证加载。可真实应用。**

## 分类汇总

| 分类 | 数量 | 内容 | NAS 可应用性 |
|---|---|---|---|
| `memory/hosts/ecs/` | 454 | ECS 私有记忆镜像（.dreams、session-corpus 等） | 按设计不直接应用——per-host 分区，本机私产，仅作跨机备份 |
| `skills/creative/` | 186 | popular-web-designs(55)/baoyu-infographic(47)/touchdesigner-mcp(23)/manim-video(17)/p5js(17)/ascii-video(10) 等 | ✅ 已生效（本会话技能列表可见） |
| `skills/devops/` | 130 | nas-disaster-recovery(41)/hermes-studio(14)/git-config-backup(8)/security-advisory-triage(8)/nginx-reverse-proxy-ops(6) 等 | ✅ 已生效 |
| `skills/research/` | 64 | research-paper-writing(55，含 LaTeX 模板 .sty/.tex/.bib/.bst)/polymarket/arxiv 等 | ✅ 已生效 |
| `skills/productivity/` | 43 | health-report-analysis/workshop-materials 参考文档等 | ✅ |
| `skills/autonomous-ai-agents/` | 27 | claude-code/agent 系列增强 | ✅ |
| 其余（software-dev/apple/media/email/note-taking/social） | 24 | 零散参考文件 | ✅ |

文件类型：.md 370 / .sh 33 / .py 16 / LaTeX 类 34 / html/js/yml 等 25。
修改类 30 个：ECS 侧对共有技能的 SKILL.md 与 docx/pdf/xlsx 脚本更新（install 时反向下发 NAS live）。

## 性质判断

- **无一个全新技能目录**：474 个文件全部落在 NAS 已有技能目录内，是 ECS 侧更深的使用积累（参考文档、辅助脚本、模板）对 NAS 版本的增强。
- **增强类资产自动生效**：NAS live skills = git 工作树（同一目录），rebase 完成即生效，无需搬运；gateway 已于 12:44 重启，技能按需读取，无需二次重启。
- **memory 454 个文件不跨机应用是正确行为**：hosts 分区所有权威属各机，防止记忆互相污染；跨机只是冷备。

## 遗留观察

- research-paper-writing 带 .pdf×4（LaTeX 产物样例），均在 50M 警告线下
- ECS 修改的 30 个共有技能文件与 NAS 无版本冲突（git 自动合并），说明「同技能双端演进」目前靠运气——长期建议在 owners.txt 给高冲突技能登记主笔端
