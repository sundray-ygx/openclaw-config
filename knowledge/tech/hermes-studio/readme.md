Hermes Studio 是一个**本地优先的多 Agent 工作台**——它自己不是第 6 个 Agent，而是把 Hermes、Ekko、Claude Code、Codex、Pi 这五个运行时统一接到同一个桌面应用 / Web 控制台 / 移动端 companion 里，让你在一个工作区里聊天、群聊、跑工作流、管文件、挂定时任务。

简单类比：**Hermes Agent 是干活的 AI 员工，Hermes Studio 是给这些员工安排的办公室**——员工还是原来那批，Studio 负责工位、档案、任务分配和工具集成。

## 它到底解决什么问题

如果你同时在用 Claude Code 写代码、用 Codex 改脚本、用 Hermes 做通用任务，传统方式要在多个终端窗口、多个配置文件、多套 Skill/MCP 之间反复切换，配置也不能共享。

Hermes Studio 的思路是：**所有 Agent 共享同一套 Profile、模型、记忆、Skill、插件、MCP、文件系统和工作流**。换 Agent 不用换环境，同一个 Skill 在 Claude Code 和 Codex 之间无缝复用。

## 核心能力一览

🖥️ **多 Agent 运行时**
统一接入 Hermes、Ekko、Claude Code、Codex、Pi，支持流式回复、工具调用轨迹、生成文件预览、持久化会话，以及桌面独立聊天窗口。

💬 **单聊 + 群聊房间**
可以把多个 Agent 拉进同一个群聊房间，通过 @ 指定某个 Agent 发言，Agent 之间也能互相协作、共享工作区文件系统，人类成员通过邀请码加入。想象一下：把一个科研课题拆给"选题规划师 / 文献研究员 / 数据分析师 / 论文撰写者 / 审稿编辑"五个 Agent，它们围着同一个任务接力产出。

🎨 **可视化工作流（DAG）**
用 Vue Flow 画布拖节点，搭"Hermes 查数据 → Claude Code 改代码 → 通知我"这种流水线，支持条件分支、循环、审批门、实时节点状态。

🛠️ **工作台工具集**
- **Web Terminal**：浏览器里直接开终端，node-pty + xterm 内核，手感跟本地终端一致
- **文件浏览器**：本地 / Docker / SSH / Singularity 四种后端都能挂
- **MCP 管理**：图形化配置 MCP Server，给 Agent 接数据库、浏览器等外挂工具
- **语音输入输出、设备发现、学习轨迹图、性能视图**

📊 **自动化与运营**
- **Cron 定时任务**：可视化 Cron 编辑器，给 Agent 挂周期性作业
- **Kanban 看板**：按 Profile 分视图拖卡片排活
- **平台渠道集成**：一个页面配置 Telegram、Discord、Slack、WhatsApp、Matrix、飞书、钉钉、QQBot、WeChat、WeCom 十个平台
- **用量分析**：Token 消耗、预估成本、缓存命中率、30 天趋势、模型分布图表

📱 **三端统一**
桌面端（Windows / macOS / Linux）、移动端 App、Web 控制台，**同一份 Profile、会话、工具、自动化在三者间实时同步**。

## 怎么跑起来

三种分发形态，按场景挑：

```bash
# 方式 A：npm 一键起（最省事）
npm install -g hermes-web-ui
hermes-web-ui start
```

```bash
# 方式 B：Docker（最干净，适合隔离环境 / CI）
WEBUI_IMAGE=ekkoye8888/hermes-web-ui docker compose up -d
```

```text
# 方式 C：桌面端（最像普通软件）
去 GitHub Releases 下载对应平台安装包，双击即用
```

配置和状态存在 `%LOCALAPPDATA%\hermes`（Windows）或 `~/.hermes`（macOS / Linux）。许可证方面，npm 包的 README 标注 MIT，但第三方科普文提到仓库整体为 BSL-1.1，**商业用途建议自己核对 LICENSE 文件**。

## 适合谁装，不适合谁装

✅ **适合**：同时用 2 个以上 AI Agent；想在一个界面看所有任务进度；在意数据本地化、不想把对话历史全交云端；喜欢搭自动化流水线

❌ **不适合**：只用单个 Agent、没有协同需求；不愿意折腾本地配置；团队已经有成熟的 Slack + Zapier 自动化体系且没有迁移动力

> 💡 一个直观的判断标准：**你打开电脑时如果有 3 个以上 Agent 窗口在同时跑，Studio 就是为你做的；如果只有 1 个，先别装**。

## 它在多 Agent 平台里的位置

放到 2026 年的多 Agent 平台版图里看，Hermes Studio 的差异化很清晰：**它是少有的"本地优先 + 开源 + 跨 Agent 家族"的工作台**。

- 和 **Coze / Dify / 扣子** 比：那些是云端 Agent 构建平台，Studio 是本地控制平面
- 和 **CrewAI / LangGraph** 比：那些是开发框架，Studio 是开箱即用的图形化产品
- 和 **Hermes Agent 本体** 比：Hermes Agent 是单 Agent 执行引擎，Studio 是把它和 Claude Code / Codex / Pi / Ekko 编排起来的工作台

GitHub 上当前约 10.6k Stars、1.3k Forks，最近一次 Release 是 v0.7.14，项目处于活跃迭代期。

---

如果你想深入某一块——比如群聊房间的 @ 路由机制、Vue Flow 工作流的节点类型、或者怎么把现有的 Claude Code 项目迁移进 Studio 工作区——告诉我具体方向，可以再展开。
