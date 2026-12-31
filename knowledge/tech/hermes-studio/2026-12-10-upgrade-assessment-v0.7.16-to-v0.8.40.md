# Hermes Studio 升级可行性评估报告
**日期**：2026-12-10 | **评估对象**：hermes-studio 容器 v0.7.16 → v0.8.40 | **结论先行：可行，建议升级，分两步走**

---

## 1. 版本溯源（实证）

| 项 | 结果 |
|---|---|
| 本地镜像 | ekkoye8888/hermes-web-ui（Docker Hub 第三方转推），容器 label revision c0495c6b |
| 上游仓库 | **EKKOLearnAI/ekko-studio**（原名 hermes-web-ui / hermes-studio，sir1st/hermes-desktop 已迁移至此）|
| 本地 v0.7.16 发布日 | 2026-09-02（GitHub releases 实锤对上）|
| 目标 v0.8.40 发布日 | 2026-12-09（昨天刚发，latest tag 同步）|
| 版本跨度 | 0.7.16 → 0.8.40，约 70 个 release / 3 个多月 |
| 镜像体积 | v0.8.40 = 1.55 GB（v0.8.25 起 2.0 GB→1.5x 回落，差异在运行时打包）|
| 内嵌 hermes-agent runtime | 本地 0.22.5；上游最新 runtime 已到 **hermes-1.0.0**（随 Studio 桌面版分发）|

⚠️ 注意：Studio 的 v0.8.x 是**前端/编排层自己的版本线**，与 NousResearch/hermes-agent CLI 的 v0.23.x→v1.0.0 不是同一体系，不要混淆。

## 2. 升级方式与兼容性核查（结合当前部署现状）

当前容器形态（docker inspect 实测）：
- restart=unless-stopped，**host 网络**（PortBindings={}，8648 容器内直听宿主）
- 数据卷：`/root/hermes-studio/studio-data` → `/home/agent/.hermes-web-ui`（Studio 数据）；`/root/.hermes` → `/home/agent/.hermes`；knowledge/projects 挂 `/volume1/hermes-data`；另有 claude-code、claude-prep.sh 挂载
- 外网链路：nginx `/` → 3346（另服务），`/api/`、`/socket.io/` → 8648，hermes.ygxpro.online

兼容性核查结论：
1. **数据目录无迁移风险**：v0.8.37 明确「升级沿用已有 ~/.hermes-web-ui，无需搬迁数据」（新装才用 ~/.ekko-studio）。studio-data 挂载不动即可。
2. **反代兼容**：/api/ + /socket.io/（WebSocket）路由结构未变（ releases 中仅提子路径部署修复，未改路径拓扑）。风险低。
3. **hermes 集成**：Studio 内嵌的 hermes runtime 由镜像自带，不依赖宿主 hermes CLI 版本；升级 Studio 不影响宿主 Hermes Agent 本体（本机 hermes CLI 独立运行，cron/网关链路零影响）。
4. **回滚**：`docker stop` → 换回旧 tag 镜像（ekkoye8888/hermes-web-ui:v0.7.16 仍在 Hub，可 re-pull）→ 起容器。数据目录升级兼容但**回滚无承诺**，故升级前 tar 备份 studio-data 是硬前提。

## 3. 新版本主要特性（0.7.16 → 0.8.40，按价值排序）

### A. 重大新能力
- **个人助理 BOT 体系（v0.8.0 起，跨度最大）**：多个命名 BOT、独立会话、共享账户记忆、角色协作（串/并行+结果交接）、后台任务排队/插队/纠正、任务验收闭环（开发 Bot + 独立验收 Bot）、定时计划唤醒。等于内置了一套轻量多 Agent 协作编排。
- **全局插件体系（v0.8.22+）**：插件中心（安装/升级/回滚/权限）、插件 SDK v1、插件可提供页面/聊天命令/工作流动作/定时任务/Agent 钩子、HTTP 拦截钩子。OMP（含 Skill/MCP 管理）独立成插件。
- **统一模型网关（v0.8.25+）**：单网关转译 Chat Completions / Responses / Anthropic Messages / Gemini，含流式+工具调用+提示缓存修复；Provider 改按账户共享池。
- **Agent 管理器（v0.8.33/39）**：内置编程 Agent（Grok、Claude Code、Cursor 等）登录态、额度、用量、版本锁定/回滚集中管理——对本机已深度使用 Claude Code 的场景直接相关。
- **会话审批体系（v0.8.29/34）**：完全授权 vs 运行前审批按会话切换，右上角集中处理待审批。
- **MCP 管理（v0.8.37/40）**：Studio 直接发现/管理 MCP 工具、看服务状态与工具数、单独重载（需 hermes 0.23.6+ runtime）。

### B. 体验/稳定性修复（对日常使用直接有感）
- 长会话流式稳定性、工具调用续传空 id、上下文压缩重复拼接等一批网关层 bug 修复（0.8.30~0.8.34 密集）
- 中文/特殊字符 Provider 名请求头崩溃修复（0.8.27）
- 移动端（iOS/Android App）持续跟进，语音重复朗读修复
- 定时任务时区/闰日/夏令时正确计算（0.8.28）
- 历史搜索含归档会话、消息/附件渲染修复

### C. 与本机现状的落地映射
| 新能力 | 本机落地场景 |
|---|---|
| 个人助理 BOT + 协作 | 数字中心"对话"板块增强：多 Bot 分域（如"复盘 Bot/调研 Bot"），配合现有 Notion 管线 |
| 统一模型网关 | new-api 网关旁多一个 Studio 内置选项；多 Provider 切换不再逐 Profile 配 |
| Agent 管理器 | Claude Code 三套配置切换（GLM/火山/new-api）可视化看额度、登录态 |
| 审批模式 | 当前 Studio 容器内 CC 全权执行，可用"运行前审批"做敏感操作闸门 |
| 插件体系 | 后续自建插件承接 dashboard 类需求（数字中心 L2）|
| MCP 管理 | 与本机 Notion MCP/Firecrawl MCP 状态可视化 |

## 4. 风险清单

| # | 风险 | 等级 | 缓解 |
|---|---|---|---|
| R1 | studio-data schema 由 0.7.16 直接跳 0.8.40，跨 3 个月 schema 演进 | 中 | 升级前 tar 全量备份 studio-data；首次启动观察日志 |
| R2 | 回滚后旧版读新版数据目录无兼容承诺 | 中 | 备份在手即可回滚到备份点（丢升级后新增数据）|
| R3 | 镜像 1.55GB 拉取耗时（NAS 走代理）| 低 | 预拉镜像后再切换，不停旧容器 |
| R4 | v0.8.40 是昨天刚发的 hot 版本，非 LTS 节奏 | 低 | 可选保守方案：先上 v0.8.37（12-04，已稳定一周+）|
| R5 | 0.8.25 Provider 迁移为一次性动作（同名合并、default 优先保留），现有 Provider 配置若同名不同端点会被合并 | 中 | 升级后逐一核对 Studio 内 Provider 列表；迁移留有备份 |
| R6 | frpc/nginx 反代不动，但若新前端引入新路径需补路由 | 低 | 升级后外网全功能回归测试 |
| R7 | 受信任插件前端改同源（0.8.25），理论权限面变大 | 低 | 本机暂未装第三方插件，暂不受影响 |

## 5. 建议执行方案（待 Boss 批复，A/B 二选一）

**方案 A（推荐）：先保守后跟进**
1. tar 备份 `/root/hermes-studio/studio-data` → /volume2/hermes-data/backup/
2. 预拉 `ekkoye8888/hermes-web-ui:v0.8.37`（稳定一周+，0.8.38~0.40 的增量仅为 UI/账号管理小修）
3. `docker stop hermes-studio && docker rm`（保留卷），用同参数+新镜像起容器
4. 验证：容器 Up → 8648 健康 → 外网 hermes.ygxpro.online 200 → 登录 → 会话历史/Provider/MCP 正常
5. 异常则回滚：stop → 起 v0.7.16 旧镜像（需先拉回）→ 恢复备份目录
6. 跑稳后 1~2 周再跟进 0.8.40

**方案 B：直接 v0.8.40 latest**
同步骤，镜像换 v0.8.40。省一轮切换，代价是吃 hot release 风险（R4）。

**预计停机窗口**：< 5 分钟（容器重启 + 启动迁移）。宿主 Hermes CLI、cron、飞书推送链路完全不受影响。

## 6. 实证来源
- GitHub API：repos/EKKOLearnAI/hermes-web-ui/releases（97 条 release body 全文已存 /tmp/release_bodies.md）
- Docker Hub：ekkoye8888/hermes-web-ui/tags
- 本地：docker inspect、容器内 /opt/hermes（无 .git，构建产物）、label revision c0495c6b
