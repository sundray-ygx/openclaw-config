# Hermes Skills 技能清单与深度报告

> 生成时间: 2026-06-09 | 路径: `/root/.hermes/skills/` | 共 106 个 skill (99 active + 7 archived)

---

## Part 1: Skills 总览表

### 分类统计

| 分类 | 数量 | 说明 |
|------|------|------|
| openclaw-imports | 17 (10 active + 7 archived) | 从 OpenClaw 迁移的工作流 skill |
| creative | 20 | 创意内容生成（图片/视频/设计） |
| software-development | 13 | 软件开发方法论与调试 |
| productivity | 14 | 生产力工具（Notion/OKR/邮件等） |
| github | 6 | GitHub 工作流 |
| autonomous-ai-agents | 6 | AI 编码代理调度 |
| devops | 6 | 运维与定时任务 |
| research | 6 | 学术研究与信息检索 |
| media | 5 | 媒体处理（YouTube/Spotify等） |
| y | 3 | y 系工具（浏览器/社交/NotebookLM） |
| 其他 | 10 | email/gaming/smart-home/mcp等 |

### 全量列表

#### 🖥️ autonomous-ai-agents（AI 代理调度）

| Skill | 描述 | 来源 |
|-------|------|------|
| claude-code | 委托 Claude Code CLI 执行编码任务（功能/PR） | Hub |
| claude-code-execution | **[自进化]** Hermes 调度 Claude Code 执行代码的标准工作流 | 自建 |
| codex | 委托 OpenAI Codex CLI 执行编码任务 | Hub |
| hermes-agent | **[自进化]** 配置/扩展/贡献 Hermes Agent 自身 | Hub+迭代 |
| kanban-codex-lane | Kanban worker 运行 Codex CLI 作为独立实现通道 | Hub |
| opencode | 委托 OpenCode CLI 执行编码任务 | Hub |

#### 🎨 creative（创意内容生成）

| Skill | 描述 | 来源 |
|-------|------|------|
| architecture-diagram | 深色主题 SVG 架构图（HTML） | Hub |
| ascii-art | ASCII 艺术（pyfiglet/cowsay/图片转ASCII） | Hub |
| ascii-video | 视频/音频转彩色 ASCII MP4/GIF | Hub |
| baoyu-article-illustrator | 文章插图：类型×风格×调色板一致性 | Hub |
| baoyu-comic | 知识漫画（教育/传记/教程） | Hub |
| baoyu-infographic | 信息图：21布局×21风格 | Hub |
| claude-design | 设计一次性 HTML 作品（落地页/原型） | Hub |
| comfyui | ComfyUI 图片/视频/音频生成 | Hub |
| creative-ideation | 通过创意约束生成项目创意 | Hub |
| design-md | Google DESIGN.md token 规范文件 | Hub |
| excalidraw | 手绘风格 Excalidraw 图表 | Hub |
| humanizer | 去除 AI 痕迹，增加真实语感 | Hub |
| manim-video | Manim CE 数学/算法动画视频 | Hub |
| p5js | p5.js 草图（生成艺术/着色器/交互） | Hub |
| pixel-art | 像素艺术（NES/Game Boy/PICO-8 调色板） | Hub |
| popular-web-designs | 54 个真实设计系统（Stripe/Linear/Vercel） | Hub |
| pretext | @chenglou/pretext DOM-free 文本布局 | Hub |
| sketch | 一次性 HTML 模型（2-3设计变体对比） | Hub |
| songwriting-and-ai-music | 词曲创作与 Suno AI 音乐提示 | Hub |
| touchdesigner-mcp | 通过 MCP 控制 TouchDesigner 实例 | Hub |

#### 🔧 devops（运维）

| Skill | 描述 | 来源 |
|-------|------|------|
| cospowers | **[自进化]** cospowers 插件深度解剖与 Hermes 适配 | 自建 |
| daily-reporting-pipeline | **[自进化]** 晨报/日报/反思定时任务链路 | 自建 |
| kanban-orchestrator | Kanban 编排器分解手册 | Hub |
| kanban-worker | Kanban worker 执行手册 | Hub |
| synology-nas | **[自进化]** Synology NAS 全方位管理 | 自建 |
| webhook-subscriptions | Webhook 事件驱动的 agent 运行 | Hub |

#### 📧 email

| Skill | 描述 | 来源 |
|-------|------|------|
| himalaya | Himalaya CLI：终端 IMAP/SMTP 收发邮件 | Hub |

#### 🎮 gaming

| Skill | 描述 | 来源 |
|-------|------|------|
| minecraft-modpack-server | 搭建 Minecraft 模组服务器 | Hub |
| pokemon-player | 通过模拟器+RAM读取玩 Pokemon | Hub |

#### 🐙 github

| Skill | 描述 | 来源 |
|-------|------|------|
| codebase-inspection | 代码库检视（LOC/语言/比例） | Hub |
| github-auth | GitHub 认证配置 | Hub |
| github-code-review | PR 代码审查 | Hub |
| github-issues | GitHub Issues 管理 | Hub |
| github-pr-workflow | GitHub PR 全生命周期 | Hub |
| github-repo-management | 仓库克隆/创建/分支管理 | Hub |

#### 🔌 mcp

| Skill | 描述 | 来源 |
|-------|------|------|
| native-mcp | MCP 客户端：连接服务器/注册工具 | Hub |

#### 🎵 media

| Skill | 描述 | 来源 |
|-------|------|------|
| gif-search | Tenor GIF 搜索/下载 | Hub |
| heartmula | HeartMuLa 歌曲生成（歌词+标签） | Hub |
| songsee | 音频频谱分析（mel/chroma/MFCC） | Hub |
| spotify | Spotify 播放/搜索/播放列表管理 | Hub |
| youtube-content | YouTube 字幕转摘要/博客 | Hub |

#### 🧪 mlops

| Skill | 描述 | 来源 |
|-------|------|------|
| dspy | DSPy 声明式 LM 程序/自动优化提示/RAG | Hub |

#### 📝 note-taking

| Skill | 描述 | 来源 |
|-------|------|------|
| obsidian | Obsidian 笔记读写搜索 | Hub |

#### 📦 openclaw-imports（OpenClaw 迁移）

| Skill | 描述 | 状态 |
|-------|------|------|
| brainstorming | 创意工作前的头脑风暴（强制触发） | Active |
| content-strategy | 个人品牌内容营销策略 | Active |
| executing-plans | 按实施计划执行（带审查检查点） | Active |
| okr-review-restructuring | **[自进化]** OKR 复盘与重构方法论（杨三角/RPP） | Active |
| reflection | 自我审查：减少修订轮次 | Active |
| rpp-ppt-workflow | **[自进化]** RPP+PPT 战略到执行方法论 | Active |
| security-audit | 安全审计工作流 | Active |
| superpowers | Spec-first/TDD/subagent 驱动开发 | Active |
| weekly-review | **[自进化]** Notion 日复盘→AI 周复盘→飞书推送 | Active |
| writing-plans | 需求→实施计划编写 | Active |
| .archived-copy-editing | 营销文案编辑 | Archived |
| .archived-copywriting | 营销文案撰写 | Archived |
| .archived-frontend-design-pro | 前端设计质量提升 | Archived |
| .archived-github | GitHub CLI 交互 | Archived |
| .archived-nano-banana-pro | Gemini 图片生成/编辑 | Archived |
| .archived-openspec | Spec 驱动开发 | Archived |
| .archived-ui-ux-pro-max | UI/UX 设计指导 | Archived |

#### 📋 productivity（生产力工具）

| Skill | 描述 | 来源 |
|-------|------|------|
| airtable | Airtable REST API CRUD | Hub |
| google-workspace | Gmail/Calendar/Drive/Docs/Sheets | Hub |
| knowledge-base-management | **[自进化]** 个人知识库 MECE 管理 | 自建+迭代 |
| linear | Linear 项目管理（GraphQL+curl） | Hub |
| maps | 地理编码/POI/路线/时区 | Hub |
| nano-pdf | PDF 文本编辑（自然语言提示） | Hub |
| notion | **[自进化]** Notion API 完整操作 | Hub+迭代 |
| ocr-and-documents | **[自进化]** PDF/扫描件文字提取 | Hub+适配NAS |
| okr-review | **[自进化]** OKR 周期复盘与刷新 | 自建 |
| powerpoint | PPT 创建/读取/编辑 | Hub |
| rent-bill-management | **[自进化]** 两套房租金账单管理 | 自建 |
| resume-writing | 简历更新/创建 | Hub |
| structured-content-generation | 大型结构化文档生成 | Hub |
| teams-meeting-pipeline | Teams 会议摘要管线 | Hub |

#### 🔍 research（研究）

| Skill | 描述 | 来源 |
|-------|------|------|
| arxiv | arXiv 论文搜索 | Hub |
| blogwatcher | 博客/RSS 监控 | Hub |
| business-opportunity-analysis | **[自进化]** 商业机会评估 | Hub+迭代 |
| llm-wiki | Karpathy LLM Wiki 查询 | Hub |
| polymarket | Polymarket 预测市场查询 | Hub |
| research-paper-writing | ML 论文写作（NeurIPS/ICML/ICLR） | Hub |

#### 💡 smart-home

| Skill | 描述 | 来源 |
|-------|------|------|
| openhue | Philips Hue 灯光控制 | Hub |

#### 📱 social-media

| Skill | 描述 | 来源 |
|-------|------|------|
| xurl | X/Twitter 发帖/搜索/DM | Hub |

#### 💻 software-development（软件开发）

| Skill | 描述 | 来源 |
|-------|------|------|
| console-module-dev | **[自进化]** Console 个人数字中心模块开发 | 自建 |
| debugging-hermes-tui-commands | Hermes TUI 斜杠命令调试 | Hub |
| hermes-agent-skill-authoring | Hermes SKILL.md 编写规范 | Hub |
| hermes-s6-container-supervision | Hermes Docker s6-overlay 监管树 | Hub |
| node-inspect-debugger | Node.js 远程调试 | Hub |
| plan | 计划模式：写可执行计划但不执行 | Hub |
| python-debugpy | Python pdb+debugpy 远程调试 | Hub |
| requesting-code-review | 提交前代码审查 | Hub |
| spike | 抛弃式实验验证想法 | Hub |
| subagent-driven-development | 通过子代理执行计划（2阶段审查） | Hub |
| systematic-debugging | 4阶段根因调试 | Hub |
| test-driven-development | TDD 红-绿-重构 | Hub |
| writing-plans | 实施计划编写 | Hub |

#### 🔗 y 系列

| Skill | 描述 | 来源 |
|-------|------|------|
| autocli | 55+ 社交/内容网站 CLI 交互 | Hub |
| browser | 自然语言浏览器自动化 | Hub |
| notebooklm | Google NotebookLM 查询 | Hub |

---

## Part 2: 自进化 Skills 深度报告

以下 13 个 skill 是我们在 NAS 环境中实际开发或深度迭代过的，拥有丰富的 references 文件和实战经验。

---

### 1. synology-nas 🔧 运维核心

**分类:** devops | **文件:** 1013 行 / 100KB | **references:** 37 个

**解决的问题:** Synology DS220+ (DSM 7) 的全方位运维管理——系统审计、性能优化、定时任务、Docker 清理、Hermes 集成。

**设计思路:** 以 SKILL.md 为中心知识库，每次运维操作产生的经验教训都沉淀为 references 文件，形成渐进式知识积累。

**references 清单:**
| 文件 | 用途 |
|------|------|
| ali-backup-sync.md | 阿里云备份同步配置 |
| audit-commands.md | 系统审计命令集 |
| console-deployment.md | Console 项目 NAS 侧部署 |
| daily-cron-architecture.md | 定时任务架构设计 |
| docker-cleanup.md | Docker 清理流程 |
| hermes-gateway-ops.md | Hermes Gateway 运维 |
| hermes-tui-build-blockers.md | TUI 构建问题记录 |
| hermes-upgrade-assessments.md | 升级评估记录 |
| knowledge-base-management.md | 知识库管理规范 |
| known-issues-patterns.md | 已知问题模式库 |
| mcp-cleanup-procedure.md | MCP 清理流程 |
| model-proxy-architecture.md | 模型代理架构 |
| openclaw-*-fusion-*.md | OpenClaw 融合设计/迁移/完成 |
| openclaw-primary-fusion-plan.md | OC 为主融合方案（待决策） |
| performance-optimization-2026-06-07.md | 性能优化记录 |
| system-disk-audit-2026-06-08.md | 系统盘审计 |
| system-disk-cleanup.md | 系统盘清理 |
| vaultwarden-https-deployment.md | Vaultwarden HTTPS 部署 |
| volcengine-coding-plan-lite-models.md | 火山引擎精简模型方案 |

**当前状态:** 🟢 活跃维护 | 最近更新: 2026-06-08（v0.16.0 升级）

---

### 2. hermes-agent 🤖 Agent 自身管理

**分类:** autonomous-ai-agents | **文件:** 1281 行 / 59KB | **references:** 7 个

**解决的问题:** 配置、升级、扩展 Hermes Agent 自身——包括模型切换、Provider 配置、Dashboard 安全、升级流程。

**设计思路:** 将 Hermes 的复杂配置操作沉淀为可复用的 references，特别是 NAS 环境下的 tarball 升级流程。

**references 清单:**
| 文件 | 用途 |
|------|------|
| dashboard-security-architecture.md | Dashboard 安全架构 |
| model-discovery-pipeline.md | 模型发现管线 |
| model-evaluation.md | 模型评估 |
| model-switch-and-providers.md | 模型切换与 Provider 配置 |
| tarball-upgrade-nas.md | NAS tarball 升级流程 |
| volcengine-setup.md | 火山引擎 Provider 配置 |
| zai-vision-setup.md | ZAI Vision 配置 |

**当前状态:** 🟢 活跃维护 | 最近更新: 2026-06-08（v0.16.0 全链路升级）

---

### 3. daily-reporting-pipeline 📊 每日报告链路

**分类:** devops | **文件:** 224 行 / 13KB | **references:** 3 个 | **cron jobs:** 3 个

**解决的问题:** 整合 Notion PDCA 数据、Hermes 会话历史、系统状态，生成晨报/日报/反思，通过飞书推送。

**架构:**
```
Notion API → notion_daily_fetch.py → JSON ─┐
                                             ├──→ Cron Agent (LLM) → Feishu
System commands ─────────────────────────┘
session_search ──────────────────────────────┘
```

**3 个 Cron Jobs:**
| Job | Schedule | 用途 |
|-----|----------|------|
| morning-briefing | 08:00 | 今日启动清单：日计划+待办+关注 |
| daily-report | 22:00 | 全天复盘 |
| daily-reflection | 22:30 | 深度反思 |

**当前状态:** 🟢 活跃运行

---

### 4. rent-bill-management 💰 租金账单

**分类:** productivity | **文件:** 165 行 / 7KB | **references:** 3 个 | **cron jobs:** 4 个

**解决的问题:** 管理两套房（13B402 收租 + 16A503 缴租）的完整账单生命周期——阶梯计价、定时提醒、报告生成。

**数据模型:**
| 房 | 角色 | 月租 | 物业费 | 水电气 |
|----|------|------|--------|--------|
| 13B402 | 房东 | ¥4,300 | ¥159.99 | 代收代缴 |
| 16A503 | 租户 | ¥5,700 | ¥288.33 | 自承担 |

**Cron Jobs:** 收租提醒(25日) / 缴租提醒(27日) / 季度报告 / 年度报告

**当前状态:** 🟢 活跃运行

---

### 5. cospowers 🔍 插件解剖

**分类:** devops | **文件:** 143 行 / 6.5KB | **references:** 5 个

**解决的问题:** 深度解剖 cospowers 插件的 31 个 Skill 设计思想、技术原理、质量门控体系，产出完整文档。

**references:**
- initial-analysis.md — 初始分析
- project-plan.md — 解剖计划
- output-inventory.md — 产出清单
- html-integration-plan.md — HTML 集成方案
- project-setup-checklist.md — 项目配置清单

**当前状态:** ✅ 已完成（一次性项目）

---

### 6. okr-review 📋 OKR 复盘

**分类:** productivity | **文件:** 252 行 / 13KB | **references:** 3 个

**解决的问题:** OKR 周期复盘与刷新——多源输入聚合→框架映射→6维度复盘→OKR v.next 草案。

**references:**
- ai-native-framework.md — AI Native 框架
- ai-native-tracking-board.md — AI Native 追踪看板
- h1-2026-okr-v6-mapping.md — 2026 H1 OKR v6 映射

**当前状态:** 🟡 按需使用 | 下次触发: Q3/H2 复盘

---

### 7. claude-code-execution ⚡ CC 调度

**分类:** autonomous-ai-agents | **文件:** 324 行 / 17KB | **references:** 3 个

**解决的问题:** Hermes 调度 Claude Code CLI 执行代码实现任务的标准工作流，支持 Print 模式直调和 tmux 交互模式。

**references:**
- cc-switch-and-multi-model-management.md — CC 多模型切换管理
- model-proxy-architecture.md — 模型代理架构
- session-internals-and-debugging.md — 会话内部机制与调试

**当前状态:** 🟢 活跃使用

---

### 8. console-module-dev 🖥️ Console 开发

**分类:** software-development | **文件:** 274 行 / 16KB | **references:** 4 个

**解决的问题:** Console 个人数字中心（Vue 3 SPA + Fastify API）的模块开发规范，覆盖项目结构、设计模式、测试方案。

**references:**
- course-system-session.md — 课程系统会话记录
- e2e-without-browser.md — 无浏览器 E2E 测试方案
- learnview-component-pattern.md — LearnView 组件模式
- llm-batch-generation.md — LLM 批量生成

**当前状态:** 🟡 部署阶段暂停 | 文档完整

---

### 9. ocr-and-documents 📄 文档提取

**分类:** productivity | **文件:** 283 行 / 10KB | **references:** 4 个

**解决的问题:** 在 NAS（Python 3.8、无 unzip）环境下从 PDF/扫描件/Office 文档提取文字。

**关键适配:** NAS 环境限制多——用 adm-zip 解析 Office XML、pymupdf 处理 PDF、自定义方案绕过系统限制。

**当前状态:** 🟢 按需使用

---

### 10. knowledge-base-management 📚 知识库管理

**分类:** productivity | **文件:** 384 行 / 19KB | **references:** 9 个

**解决的问题:** 个人知识库的 MECE 结构管理——审计、去重、归档、Notion 迁移、同步规范。

**references 覆盖:**
- MECE 审计示例与执行手册
- 大规模去重手册
- 自动归档脚本
- Notion 策展代码模式
- 同步与重组方案

**当前状态:** 🟢 持续维护 | 知识库 11 个一级目录已定型

---

### 11. weekly-review 📅 周复盘

**分类:** openclaw-imports | **文件:** 385 行 / 24KB | **references:** 9 个

**解决的问题:** 从 Notion 日复盘数据库生成 AI 驱动的周复盘，更新 Notion 并推送飞书。

**迭代历史:** references 记录了从 W11 到 W23 的多次生成/修复会话，包括格式修正、批量补生成、月度复盘。

**当前状态:** 🟢 活跃运行（每周一自动触发）

---

### 12. okr-review-restructuring 🔄 OKR 重构

**分类:** openclaw-imports | **文件:** 168 行 / 7KB | **references:** 1 个

**解决的问题:** 基于杨三角/RPP 框架对现有 OKR 做结构化审视，结合实际数据验证执行情况，刷新目标体系。

**关键教训:** yang-triangle-application.md 记录了 2026-06 月因错误应用杨三角（当作分类标签而非三层透视）被纠正的经历。

**当前状态:** 🟡 按需使用

---

### 13. rpp-ppt-workflow 🎯 战略执行方法论

**分类:** openclaw-imports | **文件:** 316 行 / 9.8KB | **references:** 4 个

**解决的问题:** 基于RPP框架（组织能力三层透视）和PPT框架（执行落地三支柱）的战略到执行工作方法论。

**应用场景:** 制定工作计划、诊断执行瓶颈、系统化推进任务落地。

**当前状态:** 🟡 按需使用 | Boss 核心方法论之一

---

## 附录: Skill 来源分类

| 来源 | 数量 | 说明 |
|------|------|------|
| Hub 预装 | ~75 | Hermes Hub 安装的通用 skill，未修改 |
| OpenClaw 导入 | 17 | 从 OpenClaw 迁移，含 7 个已归档 |
| 自建/深度迭代 | 13 | 上述深度报告中的自进化 skills |

---

> 维护说明: 报告基于 2026-06-09 skills 目录快照生成。新增/删除 skill 后需更新本文件。
