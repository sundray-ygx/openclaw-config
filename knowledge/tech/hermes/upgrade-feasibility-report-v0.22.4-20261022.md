# Hermes v0.21.6 → 最新版升级可行性评估（2026-10-22）

> 约束：v0.19.0 保持不动，仅升级 v0.21.6。现役 = v0.19.0，升级操作不触碰线上。

## 一、版本路线

v0.21.6 (10-08) → v0.21.7 (10-12) → **v0.22.0 "Threshold"** (10-14, ~24,200 commits 大版本)
→ v0.22.1 (10-14, 坏版本，构建自错误 commit) → v0.22.2 (10-15) → v0.22.3 (10-21) → **v0.22.4 (10-21, 当前最新)**

目标版本：**v0.22.4**（v0.22.1 是上游承认的坏发布，直接跳过）。

## 二、源码级实证核查（已下载 v0.22.4 tarball 核对）

| 检查项 | v0.21.6 | v0.22.4 | 结论 |
|---|---|---|---|
| requires-python | 3.14+ | >=3.11,<3.15 | ✅ 现有 uv 托管 Python 3.14.7 直接复用 |
| SCHEMA_VERSION | 31 | 32 | ✅ 增量迁移；当前库=31 正好衔接 |
| config version | LATEST 48, 地板12 | 地板 12 | ✅ 当前 config=27 在支持范围内 |
| DSM 守卫 `HERMES_GATEWAY_EXTERNAL_SUPERVISOR=1` | 认可 | 仍认可 (restart.py:256) | ✅ DSM systemd 修复继续有效 |
| INVOCATION_ID 降级路径 | 有 | 有 (process_registry.py:443) | ✅ |
| feishu extras | `[feishu]` | 仍在（lark-oapi/qrcode），新增 lazy-install 机制 | ⚠️ 需显式装或首次使用自动装 |
| py-modules 漏项缺陷 | 已修（setup.py 动态生成） | 同代 | ✅ |

## 三、v0.22.0 大版本的关键变化（对 Boss 环境的影响）

高价值（⭐⭐⭐⭐+）：
1. **gateway 重启后能起来了**（v0.22.2 修复 #133744：supervised gateway 在重启后误判 PID 拒绝启动）——正是 10 月遇到的"切版本后 gateway 起不来"一类问题的根治。
2. **state.db 自动修剪**（90 天已结束会话自动清 + VACUUM）——NAS 根分区磁盘压力缓解。
3. **prompt 缓存 opt-in**（cache_ttl auto）+ **工具按需加载**——token 成本下降（25 个 cron 任务受益）。
4. 稳定版发布通道：source 安装默认跟 tag 不再跟 main，升级更可控。
5. loop 护栏：无人值守 gateway/cron 会话硬停工具死循环。

重大架构变化（⚠️ 需适配）：
- **One gateway per machine**：默认单 gateway 服务所有 profile（`hermes update` 自动迁移 per-profile gateway）。我们只有 default profile + systemd unit，影响小，但迁移后 systemd unit 语义可能变，升级后必须核对 unit 与守卫 env 仍生效。
- **工具改名**：todo→todo_list, cronjob→cronjob_manage, process→process_manage（旧名保留别名，skills 里的工具调用不受影响）。
- **内存 provider 移到插件目录**（Honcho 等），迁移自动、数据保留。
- **bundled tirith 扫描器移除**、`hermes sync` 移除——安全扫描命令行为变化（security scan 提示语会变）。
- 代码库 -34%，gateway/run.py 34,847→5,512 行——大重构，行为等价声明，但意味着回归风险集中。

低价值/无感：桌面 onboarding、Connectors、本地 llama.cpp 模型、Bot Screen（NAS 无桌面）。

## 四、风险矩阵

| 风险 | 概率 | 影响 | 等级 | 缓解 |
|---|---|---|---|---|
| gateway multiplex 迁移后 systemd 守卫失效 | 低 | 高 | 中 | 保留 unit 备份 + 守卫 env 已实证仍被认 |
| schema 31→32 迁移失败 | 低 | 高 | 低 | state.db 升级前快照（sqlite backup API） |
| feishu 依赖未装导致平台连不上 | 中 | 高 | 中 | venv 装时补 `.[feishu]`，升级后 grep wss connected |
| 大重构隐性回归（cron/工具行为） | 中 | 中 | 中 | 升级后手动触发 2-3 个代表性 cron 验证 |
| 25 个 cron 任务行为变化 | 低 | 中 | 低 | no_agent 脚本类不受影响；agent 类首次试跑 |

回滚：v0.21.6 目录不动，rollback 脚本 V21 变量改指回旧目录即可，<5 分钟。v0.19.0 全程不受影响。

## 五、升级方案（v0.22.4 tarball 并行安装）

1. 备份四件套 → /volume1/hermes-data/backups/（state.db 快照 + config.yaml + cron list + systemd unit）
2. `curl` 下载 v0.22.4 tarball → 解压到 /usr/local/lib/hermes-agent-v0.22.4 → mv 到 /volume1/hermes-data/ + 回链（规约布局）
3. `uv venv venv -p 3.14.7`（复用托管解释器）+ `uv sync --frozen --no-dev` + `uv pip install -e '.[all,feishu]'`
4. 干净环境冒烟：`env -i HOME=/root PATH=... venv/bin/python -m hermes_cli.main --version` + gateway/sessions/cron 子命令
5. hermes config migrate（config 27→新版）
6. rollback 脚本改三处（V21→v0.22.4 目录、label、解释器检查），原脚本备份 .bak
7. 切换窗口（无 cron 触发时段）：停 gateway → 软链切 v0.22.4 → daemon-reload → start → 六项验证（is-active / FAILURE 计数 / readlink / --version / 飞书 wss connected / cron 手动试跑）
8. 稳定 2 周后清理 v0.21.6 目录

预计耗时：安装+冒烟 ~40 分钟（NAS 上 tarball 下载 ~2min，uv sync ~10min），切换窗口 <5 分钟。

## 六、结论

**建议升级，风险等级：中低（可控）。**
- 所有 DSM 关键兼容点源码实证通过（守卫 env、INVOCATION_ID 降级、schema 增量、Python 3.14 复用）
- v0.22.2 修的"gateway 重启后起不来"正是本机踩过的坑类别
- v0.22.1 是上游坏发布，跳过；v0.22.3/4 刚发布一周，建议**等 1-2 周让 v0.22.4 沉淀后再执行**，或接受风险立即上
- 时机点：恰好 v0.19.0 现役，升级全程零线上影响
