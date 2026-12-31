# Skill 分类导航索引

Hermes Agent 60+ Skill 的结构化分类索引，遵循 MECE 原则，便于快速查找和调用。

> **创建时间**：2026-07-17  
> **Skill 总数**：61  
> **一级目录**：6 个（与知识库分类逻辑对齐）

---

## 分类总览

| 一级目录 | 图标 | Skill数 | 核心定位 |
|---------|------|---------|---------|
| **work** | 💼 | 8 | 工作业务：OKR、产品、会议、竞争分析 |
| **life** | 🏠 | 4 | 个人生活：财务、健康、账单管理 |
| **tech** | 🔧 | 21 | 技术能力：编码、运维、自动化、游戏 |
| **productivity** | 📈 | 17 | 效率工具：创意、可视化、多媒体、爬虫 |
| **research** | 🔍 | 4 | 研究分析：学术、用户研究、营销、ML |
| **foundation** | 🧰 | 7 | 基础能力：Skill管理、知识管理、集成 |

---

## 一、💼 work（工作业务）

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **战略思维转OKR** | BLM战略规划 → 关键投资点 → 团队OKR 的逻辑桥接 | OKR制定、战略解码、目标对齐 |
| **okr-review-communication** | 撰写OKR述职/复盘沟通材料（面向总经办） | OKR述职、季度复盘、管理层汇报 |
| **prd-writer** | 撰写面向AI产品经理的战略型PRD，强调「为什么」 | PRD撰写、需求文档、产品方案 |
| **product-framework** | AI产品经理的产品框架设计与架构分层能力 | 产品架构、能力地图、分层设计 |
| **product-manager-toolkit** | 产品经理综合工具包：RICE优先级、用户访谈、PRD模板 | 优先级排序、用户研究、产品策略 |
| **meeting-notes** | 整理会议转写内容为结构化Meeting Notes | 会议纪要、访谈整理、录音转写 |
| **office-hours** | YC Office Hours模式：6个强制问题暴露需求真相 | 创意评估、产品验证、头脑风暴 |
| **competitive-analysis** | 深度竞品分析：竞争对手策略拆解、差距发现 | 竞品分析、竞争格局、对标调研 |

---

## 二、🏠 life（个人生活）

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **business-ops-umbrella** | 业务运营：租金账单管理和Teams会议管道 | 收租提醒、缴租提醒、账单报告 |
| **Personal Finance Analysis** | 多维度个人财务分析，生成层级报告和Excel | 财务分析、账单统计、个人理财 |
| **Personal Financial Analysis** | 从Notion提取解析财务数据，生成标准化报告 | 财务数据提取、报表生成 |
| **health-report-analysis** | 体检报告/健康评估结构化解读：风险分层+建议 | 体检解读、健康报告、风险评估 |

---

## 三、🔧 tech（技术能力）

### 3.1 AI 代理与编码

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **hermes-agent** | Hermes Agent配置、扩展、开发贡献 | Hermes配置、升级、插件开发 |
| **autonomous-ai-agents-umbrella** | 自主AI编码代理：Claude Code、OpenCode、Codex | AI写代码、代码审查、重构 |
| **claude-code-execution** | Hermes调度Claude Code执行代码的标准工作流 | Claude Code、代码执行 |
| **kanban-codex-lane** | Hermes Kanban worker调用Codex CLI的独立通道 | Kanban、多代理、并行开发 |
| **kanban** | Hermes Kanban多代理工作流系统：编排分解手册 | 任务分解、多代理协同、看板管理 |
| **github** | 完整GitHub工作流：认证、仓库、Issue、PR、CI/CD | Git操作、PR提交、代码合并 |

### 3.2 软件开发全流程

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **software-development-lifecycle** | 端到端SDLC：计划→探索→执行→TDD→代码审查 | 软件开发、项目交付、全流程 |
| **debugging** | Python/Node.js调试：pdb/debugpy、Chrome DevTools | 调试、Bug定位、问题排查 |
| **simplify-code** | 3代理并行清理最近代码变更 | 代码清理、重构、代码审查 |

### 3.3 运维与基础设施

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **synology-nas** | Synology NAS管理：审计、优化、cron、Docker清理 | NAS运维、系统清理、DSM管理 |
| **reporting-pipeline** | 统一报告管道：日报、周报、月报、飞书通知 | 日报生成、飞书推送、自动化报告 |
| **hermes-release-report** | 获取Hermes发布说明并编译报告 | 版本升级、发布说明 |
| **webhook-subscriptions** | Webhook订阅：事件驱动的Agent运行 | Webhook、事件触发 |
| **native-mcp** | MCP客户端：连接服务器、注册工具（stdio/HTTP） | MCP、工具集成、模型上下文协议 |
| **dev-tools-umbrella** | 开发者工具：Cospowers、Jupyter、Himalaya邮件CLI | 插件开发、Jupyter、邮件处理 |

### 3.4 浏览器与自动化

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **playwright-skill** | 完整浏览器自动化：页面测试、表单填写、截图 | 浏览器自动化、Web测试、爬虫 |
| **computer-use** | 后台驱动桌面：点击、输入、滚动、拖拽，不抢占焦点 | 桌面自动化、UI操作 |
| **browser** | 自然语言CLI浏览器自动化：Browserbase、CAPTCHA、反爬 | 网页浏览、数据提取、反爬 |
| **Authentication Troubleshooting** | 分布式Web服务登录/密码问题分层诊断框架 | 登录问题、认证排查、密码重置 |

### 3.5 游戏服务器

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **minecraft-modpack-server** | 搭建modded Minecraft服务器（CurseForge、Modrinth） | 游戏服务器、Minecraft |
| **pokemon-player** | 无头模拟器+RAM读取玩Pokemon | 游戏自动化、Pokemon |

---

## 四、📈 productivity（效率工具）

### 4.1 文档与办公

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **productivity-umbrella** | 生产力工具套件：OKR复盘、PPT生成、结构化内容 | PPT生成、内容创作、效率工具 |
| **productivity-utilities-umbrella** | 生产力工具：PPT、简历、会议准备、OCR、Notion API | Office自动化、文档处理 |
| **linear** | Linear项目管理：Issue、项目、团队（GraphQL+curl） | 项目管理、Linear |

### 4.2 创意与可视化

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **creative-umbrella** | 创意可视化套件：架构图、Excalidraw、ASCII、设计系统 | 图表绘制、可视化、设计 |
| **creative-generation-umbrella** | 创意生成：Manim动画、p5.js生成艺术、TouchDesigner | 动画、生成艺术、创意编程 |
| **baoyu-article-illustrator** | 文章插图：类型×风格×配色一致性 | 文章配图、插图设计 |
| **baoyu-comic** | 知识漫画：教育、传记、教程 | 漫画、知识可视化 |
| **baoyu-infographic** | 信息图：21布局×21风格 | 信息图、数据可视化 |
| **comfyui** | ComfyUI生成图像/视频/音频：安装、工作流、参数 | AI绘画、图像生成、ComfyUI |
| **pixel-art** | 像素艺术：时代调色板（NES、Game Boy、PICO-8） | 像素画、复古风格 |
| **mind-map-skill** | 从Markdown生成PNG思维导图：自由/中心/水平布局 | 思维导图、脑图 |

### 4.3 文本与多媒体

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **humanizer** | 文本人性化：去除AI痕迹，增加真实语气 | 文案润色、去AI化、Humanize |
| **ideation** | 通过创意约束生成项目想法 | 头脑风暴、创意激发 |
| **media-umbrella** | 媒体内容套件：YouTube字幕、GIF、Spotify、AI音乐 | 多媒体、音频处理、视频内容 |

### 4.4 爬虫与信息获取

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **autocli** | autocli CLI访问55+社交/内容网站：微博、知乎、B站 | 网页抓取、热点获取、社交媒体 |
| **notebooklm** | 从Claude Code直接查询Google NotebookLM笔记本 | NotebookLM、文档问答 |
| **petdex** | 安装和选择Hermes动画petdex吉祥物 | 宠物、个性化、吉祥物 |

---

## 五、🔍 research（研究分析）

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **research-umbrella** | 研究工具套件：网页搜索、学术论文、RSS、商业分析 | 学术搜索、文献综述、行业研究 |
| **user-research** | 设计用户研究调查问卷、访谈脚本、反馈循环 | 用户访谈、问卷设计、用户反馈 |
| **dspy** | DSPy：声明式LM程序、自动优化提示、RAG | 提示优化、RAG、DSPy |
| **marketing-copy** | 撰写和编辑有说服力的营销文案：AIDA、PAS、FAB | 营销文案、广告文案、品牌话术 |

---

## 六、🧰 foundation（基础能力）

| Skill | 中文释义 | 触发场景 |
|-------|---------|---------|
| **skill-creator** | 创建有效Skill的指南：扩展Claude能力的专业知识 | 创建Skill、Skill开发 |
| **find-skills** | 最高优先级技能发现流：用户要求查找/安装技能时触发 | 找技能、安装Skill、技能搜索 |
| **knowledge-management-umbrella** | 知识管理：Obsidian vault操作、LLM wiki知识库构建 | 知识库、Obsidian、知识管理 |
| **data-integration-umbrella** | 数据集成工具：Airtable、地理空间映射、Polymarket、Twitter | 数据集成、API对接 |
| **smart-home-umbrella** | 智能家居&IoT：Philips Hue照明、macOS自动化 | 智能家居、IoT、灯光控制 |
| **yuanbao** | 元宝群：@提及用户、查询信息/成员 | 元宝群、群操作 |

---

## Skill 选择决策树

```
用户提出需求
│
├─ 是工作相关的业务问题？
│  ├─ OKR/战略/目标相关？→ 💼 work → 战略思维转OKR / okr-review-communication
│  ├─ 产品文档/PRD？→ 💼 work → prd-writer / product-framework
│  ├─ 会议纪要/访谈整理？→ 💼 work → meeting-notes
│  ├─ 竞品分析/市场调研？→ 💼 work → competitive-analysis
│  ├─ 新产品创意验证？→ 💼 work → office-hours
│  └─ 产品管理通用？→ 💼 work → product-manager-toolkit
│
├─ 是个人生活相关？
│  ├─ 财务/账单/租金？→ 🏠 life → business-ops-umbrella / Personal Finance Analysis
│  └─ 健康/体检报告？→ 🏠 life → health-report-analysis
│
├─ 需要写代码/技术开发？
│  ├─ 让AI自主写代码？→ 🔧 tech → claude-code-execution / autonomous-ai-agents-umbrella
│  ├─ 多代理并行开发？→ 🔧 tech → kanban / kanban-codex-lane
│  ├─ 完整软件交付流程？→ 🔧 tech → software-development-lifecycle
│  ├─ 代码调试/Bug排查？→ 🔧 tech → debugging
│  ├─ 代码清理/重构？→ 🔧 tech → simplify-code
│  └─ Git/GitHub操作？→ 🔧 tech → github
│
├─ 需要运维/系统操作？
│  ├─ NAS系统管理？→ 🔧 tech → synology-nas
│  ├─ Hermes本身配置？→ 🔧 tech → hermes-agent
│  ├─ 自动化报告/日报？→ 🔧 tech → reporting-pipeline
│  ├─ 工具集成/MCP？→ 🔧 tech → native-mcp / webhook-subscriptions
│  └─ 开发者工具？→ 🔧 tech → dev-tools-umbrella
│
├─ 需要浏览器自动化？
│  ├─ 通用Web测试/截图？→ 🔧 tech → playwright-skill
│  ├─ 桌面UI操作？→ 🔧 tech → computer-use
│  ├─ 反爬/CAPTCHA绕过？→ 🔧 tech → browser
│  └─ 访问主流网站内容？→ 📈 productivity → autocli
│
├─ 需要文档/可视化/创意？
│  ├─ PPT/Office文档？→ 📈 productivity → productivity-umbrella
│  ├─ 思维导图/脑图？→ 📈 productivity → mind-map-skill
│  ├─ 架构图/图表？→ 📈 productivity → creative-umbrella
│  ├─ AI绘画/图像生成？→ 📈 productivity → comfyui
│  ├─ 漫画/信息图？→ 📈 productivity → baoyu-comic / baoyu-infographic
│  ├─ 动画/生成艺术？→ 📈 productivity → creative-generation-umbrella
│  ├─ 文案去AI化？→ 📈 productivity → humanizer
│  └─ 头脑风暴/创意激发？→ 📈 productivity → ideation
│
├─ 需要研究/分析？
│  ├─ 学术搜索/文献综述？→ 🔍 research → research-umbrella
│  ├─ 用户研究/问卷设计？→ 🔍 research → user-research
│  ├─ 营销文案撰写？→ 🔍 research → marketing-copy
│  └─ 提示优化/RAG？→ 🔍 research → dspy
│
└─ 其他基础能力？
   ├─ 找/创建Skill？→ 🧰 foundation → find-skills / skill-creator
   ├─ 知识库管理？→ 🧰 foundation → knowledge-management-umbrella
   ├─ 数据/API集成？→ 🧰 foundation → data-integration-umbrella
   ├─ 智能家居？→ 🧰 foundation → smart-home-umbrella
   └─ 元宝群操作？→ 🧰 foundation → yuanbao
```

---

## 高频Skill速查表

| 场景 | 推荐Skill |
|------|----------|
| 写PRD | prd-writer |
| OKR述职 | okr-review-communication |
| 整理会议纪要 | meeting-notes |
| AI写代码 | claude-code-execution |
| 生成PPT | productivity-umbrella |
| 思维导图 | mind-map-skill |
| 浏览器自动化 | playwright-skill |
| 爬网页内容 | autocli |
| 竞品分析 | competitive-analysis |
| 找技能 | find-skills |

---

## 维护规则

1. **新增Skill**：按决策树归类，更新本文档
2. **Skill废弃**：在本表中标记「已废弃」，不删除历史
3. **每月Review**：检查分类是否合理，是否需要调整
4. **一级目录不新增**：维持6个一级目录，二级目录按需扩展
