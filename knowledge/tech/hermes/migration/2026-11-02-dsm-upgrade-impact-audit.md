# DSM 升级后 hermes 机制受损排查报告

- **排查日期**: 2026-11-02
- **故障分界点**: 2026-10-30 DSM 升级（rootfs 级丢失）
- **排查性质**: 全程只读，未修改/未修复任何业务文件
- **备份仓库**: `/volume1/hermes-config`（git，remote: github.com/sundray-ygx/hermes-config，HEAD=2f13729）

---

## 一、四分类总表

### ✅ 已恢复 / 完好（无需动作）

| 项目 | 证据 |
|---|---|
| 记忆库 `/root/.hermes/memory/` | 27M 完整，10-29~11-02 日志 + lessons.md 齐全 |
| 会话历史主库 | `/volume1/hermes-data/state.db`（998MB）完好 |
| cron/sessions/kanban/projects DB | `/root/.hermes/` 下各 DB 均在 |
| notion-mirror 备份数据 | `latest → mirror_20261028_023028`；11-02 新增 mirror_20261102_112404（重建管线首跑） |
| 阿里云备份脚本 | wrapper 指向 `/volume1/hermes-config/scripts/sync-aliyun-backup.py`（5027B，存在于 git 仓库） |
| perf_watchdog.py | 磁盘副本与 git a0bcbd9 逐字节 **SAME** |
| openclaw 安全巡检 4 脚本 | /etc/cron.d/openclaw-tasks 引用的 monitor-suspicious-process / self-integrity-check / nightly-security-audit / scan-sensitive-data 全部存在 |
| periodic 周期计划管道 | 11-01/11-02 已按 skill spec 重建（commit 0d9c957），W45 周计划、11月月计划 v2.2 均已实弹落库验证 7/7 PASS |
| notion 镜像备份管线 | 11-02 重建四件套 557 行 + 驱动 81 行，真管线 11:24 实弹全量跑通 |
| morning_briefing.py | 10-31 重建并实弹验证通过 |
| 脚本库核心 | notion_lib / feishu_send_card / notion_daily_fetch git 3 脚本实测通过 |
| /etc/cron.d 三任务 | hermes-config-backup（每日 3:00 git 备份）、sync-aliyun-backup、openclaw-tasks 配置均在 |

### ⚠️ 恢复了但未验证 / 有隐患

| 项目 | 状态 | 隐患 |
|---|---|---|
| 飞书 cron 推卡 | 3 个任务（监控每日集锦 adf66c79 / 健康巡检 14511d9b / Notion镜像备份 5b5b381d）报 **99992402**，deliver 均为 `origin` | lessons.md:411 已有 2026-09-01 同型记录（cron 推送失败、交互正常）——非升级新伤，但一直未根治 |
| 阿里云 WebDAV 备份 | 脚本在、cron 在，但 11-01/11-02 两晚均报 `FAIL: PROPFIND 失败: /aliyun_backup/server-backup/` | 连续两晚失败说明远端异常（目录/权限/服务端），非脚本丢失 |
| 11月月计划 v1（10-31 产物 13 工作项） | 已被 v2.2（91 段 KR 聚合版）取代并落库 | 无需恢复，仅状态说明 |

### ❌ 确认丢失（git 全历史无记录，恢复来源仅会话历史/需重建）

| 项目 | 排查结论 |
|---|---|
| 5 个周期复盘管道脚本：generate_daily_reflection、fetch_weekly_data、write_weekly_review、fetch_period_plan、write_period_plan | git 全历史（含全部提交）均无记录 → 升级前就未纳入 git 备份。注：write_period_plan / fetch 系在 11-01/11-02 已按 skill spec 重建并有实弹验证（见 ✅），真正仍缺的是**复盘方向**的 generate_daily_reflection / fetch_weekly_data / write_weekly_review 三脚本 |
| `memory/projects.md` 数据内容 | 11-02 会话确认 rootfs 灾中丢失，现文件只剩 3 月份旧条目（日报机制优化/OpenClaw迁移），周期计划项目等新内容已不在 |
| daily-reflection skill 的 `parse_plan_rich` 生成器 | scripts/ 目录现仅剩 verify-daily-reflection-parse.py（校验器）；生成主脚本丢失（11-01 已有 manual-surgical 手术式替代流程 reference 兜底） |

### 🗑️ 已废弃（无需恢复）

| 项目 | 依据 |
|---|---|
| ygx.synology.me 域名 + 443 证书续期 | Boss 2026-10-31 决策 A：frpc 纯 TCP 零域名依赖，QuickConnect 链路正常 |
| OpenClaw 用户迁移（openclaw 用户运行） | 3 月起暂停，PAM 限制，无新进展 |

---

## 二、两项活故障诊断（只读结论）

1. **飞书 99992402**：三个 cron 任务 deliver=origin，cron 会话无 thread 上下文导致投递失败。交互会话推卡正常（feishu_send_card.py 实测通）。修复方向：cron 任务改用显式 deliver 目标或脚本直推，属**机制问题非升级损伤**。
2. **阿里云 PROPFIND 失败**：脚本本体完好（git 内 5027B），11-01/11-02 连续失败指向服务端目录状态（/aliyun_backup/server-backup/ 不存在或权限变更）。需登录阿里云盘核对远端目录，属**外部依赖故障**。

## 三、备份体系评估与建议

**结构性风险**：本次 5 脚本 + projects.md 内容丢失的根因是**升级前它们不在 git 仓库覆盖范围内**（hermes-config-backup cron 每日 3:00 备份正常跑，但只备份仓库内文件）。

建议（供决策，本次未执行）：
1. 将 `/root/.hermes/scripts/`、`/root/.hermes/memory/` 全量纳入 `/volume1/hermes-config` 同步（agent-scripts 镜像模式已存在，扩展目录即可），消除"重建了但又不进 git"的循环。
2. 三复盘脚本（generate_daily_reflection / fetch_weekly_data / write_weekly_review）按 daily-reflection skill spec 重建后立即 git 提交。
3. 阿里云备份远端目录核对后补建。
4. 飞书 99992402：cron 任务 deliver 改造（可参考 cron-push-paradigm 范式）。
