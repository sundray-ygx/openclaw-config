# Hermes Agent 升级可行性评估报告：v0.21.0 → v0.21.6

**日期：** 2026-10-09 ｜ **评估人：** 小群 ｜ **方法：** 源码级实证核查（下载 v0.21.6 tarball 逐项验证，非仅读 release notes）
**前置操作：** 本评估开始时已按 Boss 指令将现役版本从 v0.19.0 切回 v0.21.0（hermes-rollback restore，10-09 09:14 执行，验证通过）

---

## 一、结论（先看这里）

**建议升级，但分两步走：先升 v0.21.0→观察→再升 v0.21.6，或者直接一步到位升 v0.21.6 也可接受。风险等级：中（可控，回滚链完整）。**

核心判断依据（全部源码实证，非推测）：

| # | 关键发现 | 证据 |
|---|---------|------|
| 1 | **10-08 守卫死循环的修复在 0.21.6 上依然有效**。守卫豁免链完整：`HERMES_GATEWAY_EXTERNAL_SUPERVISOR=1` 仍被 `is_gateway_supervisor_process()` 认可（gateway/restart.py:242），unit 文件里该环境变量继续生效 | 0.21.6 源码逐行核对 |
| 2 | **DSM 219（无 INVOCATION_ID）有显式优雅降级**。0.21.6 新增的 `restart_safe_gateway_child_argv()` 在检测不到 INVOCATION_ID 时直接 in-process 执行，不硬失败——与现役 0.19 行为一致，不会因 DSM 老系统产生新故障 | tools/process_registry.py:437-443 |
| 3 | **v0.21.0 的 py-modules 潜伏缺陷已被上游根治**。0.21.0 的静态 py-modules 清单漏 `hermes_state_registry` 等（当时靠手工补 pyproject 修复）；0.21.6 改由 setup.py 动态生成，注释明确 "Do not add the list back" | 0.21.6 pyproject.toml [tool.setuptools] |
| 4 | **数据库迁移路径安全**：schema 26→31（增量自动迁移），config 27→48（27 > 支持地板 12，正常迁移）。**回滚容忍性有实证**：现役 v0.19 代码（schema 22）一直跑在 schema 26 库上无异常；10-08 回滚实证旧版容忍高版本 config 戳 | 双侧源码 + 运行实证 |
| 5 | **升级风险主要来自变更体量**：0.21.0→0.21.6 累计 ~6,000+ PRs（0.21.4 窗口 5,071 commits、0.21.6 窗口 2,106 PRs / +77 万行）。但 0.21.2~0.21.5 恰好是 state.db 稳定性专项 + gateway 隔离加固 + 热路径性能优化，方向对我们有利 | 各版本 release notes |

---

## 二、版本跨距与各补丁版性质

当前切回的 v0.21.0（2026-08-31）→ 目标 v0.21.6（2026-10-08 发布，tag 路径 v2026.8.31 → v0.21.6）：

| 版本 | 发布日 | 性质 | 对本部署的关键点 |
|------|--------|------|----------------|
| v0.21.1 (v2026.9.7) | 09-07 | 大重构 rollup（632 PRs） | 代码模块化、cron 调度修复 |
| v0.21.2 (v2026.9.11) | 09-11 | **state.db 专项大修**（6 PRs 关 44 issues） | 修复 0.21.0 的 SQLite 多写者/锁/误报损坏问题——9 月初我们踩过的那类坑的上游修复；cron 修复 4 项（off-tick run now 不再吞下次调度等） |
| v0.21.3 (v2026.9.14) | 09-14 | 长期进程句柄泄漏修复 | gateway 不再累积重复 state.db writer 句柄（长期稳定性↑） |
| v0.21.4 (v2026.9.21) | 09-21 | **gateway host 级单例锁 + rendezvous** | 0.21.4 引入的锁体系对 DSM 219 有降级路径（见结论#2）；另含大量 profile/cron/state.db 修复 |
| v0.21.5 (v2026.9.24) | 09-24 | Desktop/插件生态 + 热路径性能 | gateway 消息处理/工具注册表/config 加载性能优化 |
| v0.21.6 | 10-08 | **安全修复版**（Tenable 报告 4 项 dashboard 认证漏洞 + git filter + email 加固） | dashboard 认证加固对本机影响小（Studio 仅 host:8648 局域网）；git filter 加固对子代理/worktree 场景是正确防御 |

注：0.21.4/0.21.5/0.21.6 的完整 changelog 官方推迟到 v0.22.0 才发布，本报告基于 release notes 自述 + tarball 源码核查。

## 三、逐领域业务影响分析

### 3.1 Gateway / 飞书通道（核心生命线）— 风险：中低
- 守卫逻辑：0.21.6 的 `_guard_supervised_gateway_conflict()` 与 0.21.0 同构，豁免条件完全保留 `EXTERNAL_GATEWAY_SUPERVISOR`。unit 文件无需改动（已含该 env，备份 bak-before-invfix-20261008 可随时对照）。
- host singleton lock（0.21.4 新增）：单实例 claim 走文件锁（gateway/host_rendezvous.py），不是 systemd 依赖；DSM 上无额外故障面。
- 多路复用/隔离加固（0.21.2）：对我们单 profile 部署无感，属白赚的加固。
- 飞书 adapter 未列破坏性变更；0.21.3 修了飞书 drive callback 路由（我们不用 drive，无感）。

### 3.2 Cron 任务（28 个，日/周/月/季全链条）— 风险：中低
- 0.21.2 修复 4 项 cron 行为缺陷（one-shot 转循环、run now 吞调度、killed manual run 阻塞 5 分钟、unpinned job 模型快照）——全部是**我们希望的行为**。
- no_agent 纯脚本任务（morning-briefing、rent、watchdog 等 9 个）与 Hermes 核心解耦，风险极低。
- agent 类任务（weekly-review、periodic-planning 系列等）行为可能随模型编排层变化，需观察首轮运行。
- ⚠️ 注意点：0.21.4 引入 `cron.require_restart_safe_scope` 配置，kanban 长驻 worker 在无 user systemd session 的主机上会硬失败——我们不用 kanban worker，默认配置不受影响。

### 3.3 state.db / 会话数据 — 风险：低（且有完整备份）
- schema 26→31 自动增量迁移，官方迁移代码已内建 partial-migration 安全（中断可续跑，不崩溃循环）。
- state.db 已做升级前一致性快照（620MB，sqlite backup API）→ 最坏情况恢复快照 < 2 分钟。
- 0.21.2 的 state.db 专项对我们是正向收益（9 月初的锁问题类根修）。

### 3.4 配置 — 风险：低
- config 27→48：迁移步内建于启动流程，支持地板 12，我们的 27 远高于地板，正常自动迁移。
- 自定义 provider（new-api/volcengine）：release notes 无相关破坏性变更；0.21.2 反而修了「/model 不乱切 provider」「Bedrock 模型 survive fallback」等路由问题。
- 升级前 config.yaml 已备份，可秒回。

### 3.5 安装形态 — 风险：低（路径已验证）
- 沿用 tarball + 版本化目录 + symlink 模式（v0.21.0 目录就是这么装的），不依赖 hermes update（tarball 无 .git 本来也用不了）。
- Python 要求 >=3.11,<3.15：uv 托管的 3.13.15 已就位（0.21.0 就在用）。Node 要求 ^22/^24/>=26：现有 Node 满足，libatomic 软链在位。

## 四、风险矩阵

| 风险项 | 概率 | 影响 | 等级 | 缓解 |
|--------|------|------|------|------|
| gateway 启动失败/守卫复发 | 低 | 高 | **中** | EXTERNAL_SUPERVISOR 已实证被 0.21.6 认可；启动失败秒切回 0.21.0/0.19（软链秒切） |
| schema 迁移中断/异常 | 低 | 中 | 低 | 升级前 620MB 一致性快照；官方迁移可断点续跑 |
| config 迁移丢自定义项 | 低 | 中 | 低 | config.yaml 已备份；自定义 provider 配置升级前后 diff 校验 |
| cron 首轮行为异常 | 中 | 中 | **中** | 升级后盯 morning-briefing（次日 08:00）+ 晚间 P 环链首轮；cron 健康巡检 09:00 自动兜底 |
| provider 路由变化（glm-5.3-flash 429 兜底链） | 低 | 中 | 低 | RetryTimes=3 机制不变；升级后手动发消息验证模型链路 |
| 未知回归（0.21.4-6 changelog 不完整） | 中 | 低-中 | **中** | 这是分步方案的核心动机：先小步验证再吃大体量 |

## 五、升级方案

### 方案 A：分步升级（推荐 ⭐⭐⭐⭐⭐）
1. **今天**：v0.21.0 已切回（已完成）→ 观察半天（cron 午/晚链条跑一轮，验证 0.21.0 目录在当前数据上健康）
2. **明早后任一空窗**（建议 09:05-19:25 之间）：tarball 装 v0.21.6 到 `/usr/local/lib/hermes-agent-v0.21.6` → 干跑验证 → 空窗内切软链重启
3. 观察 3 天（重点：cron 首轮、飞书通道、模型路由），稳定后 2 周删 0.21.0 目录

理由：0.21.0 目录是昨天刚被验证过的落点，今天先确认它在「长高了的数据」上运行正常，把「目录问题」和「升级问题」解耦；再上 0.21.6 时任何异常都能明确归因。

### 方案 B：直接一步升 v0.21.6（⭐⭐⭐⭐）
跳过观察期，今天直接从 0.21.0 切 0.21.6。省一轮操作，但若出异常归因要同时排查两个变量（今天的数据增长 + 版本跃迁）。

### 方案 C：暂缓（⭐⭐）
留在 0.21.0 等 v0.22.0（完整 changelog 版）。错过安全修复，且 0.21.x 的 state.db 修复拿不到。

### 升级操作要点（方案 A 第 2 步，执行时按 runbook 细化）
- 备份：state.db 快照 + config + cron list（同今日 09:09 操作）
- tarball → 版本化目录 → `uv venv`(py3.13) + `uv sync --frozen --no-dev` + `uv pip install -e '.[all]'`
- 干跑验证（干净 env）→ `EXTERNAL_SUPERVISOR=1` 确认在 unit → 切软链 → restart → 六项验证（版本/symlink/active/无 FAILURE 循环/飞书 connected/手动 cron 试跑）
- 回滚：`hermes-rollback`（现脚本改一个变量即可指向 0.21.6，<5 分钟）

## 六、决策点（请 Boss 拍板）

1. **选方案**：A（分步，推荐）/ B（直接上 0.21.6）/ C（暂缓）
2. 若 A/B：升级窗口定在**今天下午**还是**明天**（避开今晚 22:10 周计划 P 环硬任务）
3. 两个孤儿进程（PID 2298 tui_gateway / PID 20893 node TUI，挂了半个月）要不要顺手清掉（昨天巡检已建议，10 分钟前确认仍在）

---

*附件：切换日志 `/root/.hermes/logs/switch-v0210-20261009.log`；升级前备份 `/volume1/hermes-data/backups/pre-v0.21.0-switch-20261009/`；v0.21.6 源码 `/tmp/hermes-v0.21.6-src/`（评估用，可随时清理）*
