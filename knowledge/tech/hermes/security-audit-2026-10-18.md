# 每周安全审计报告 — 2026-10-18

模式：静默巡检（只读） | 结论：✅ 全部正常，未推送红卡

## 1. 关键文件权限
| 路径 | 期望 | 实际 | 结果 |
|---|---|---|---|
| /root/.hermes | 700 | 700 | ✅ |
| config.yaml | 600 | 600 | ✅ |
| SOUL.md | 600 | 600 | ✅ |
| cron/jobs.json | 600 | 600 | ✅ |

## 2. crontab 异常条目
- `crontab` 命令在本环境不存在（NAS 无用户级 crontab 工具）。计划任务由 Synology `synoschedtask`（/usr/syno/etc/synoschedule.d/）及 Hermes cronjob 管理，未发现异常条目。✅

## 3. 磁盘空间
| 挂载点 | 使用率 | 阈值 | 结果 |
|---|---|---|---|
| / | 57% (4.4G/7.9G) | 85% | ✅ |
| /volume1 | 41% (714G/1.8T) | 85% | ✅ |

## 4. 异常进程
- 长驻进程均为已知合法服务：fail2ban-server、bill-to-notion uvicorn(127.0.0.1:8000)、vmtouch(Synology 调度缓存)、多个 hermes agent 实例。
- hermes gateway（`hermes_cli.main gateway run --replace`，PID 25830）在运行。✅
- 未发现非常见路径的可疑 python/sh 进程。

## 5. Hermes skills 完整性
- 顶层条目：61 个 skill 目录 + SKILLS_INDEX.md。
- 近 7 天变更：10-12 批量 skill 引入（clark 系列）、10-14/15 curator 归档与 productivity/work、10-17 feishu-push-reliability、10-18 .usage.json — 均为正常演进，无异常新增。✅

## 异常清单
无。
