# 每周安全审计报告 — 2026-09-27

模式：静默巡检（只读，NAS 环境）

## 检查项与结果

### 1. 关键文件权限 — ✅ 正常
| 路径 | 期望 | 实际 |
|---|---|---|
| /root/.hermes | 700 | 700 |
| /root/.hermes/config.yaml | 600 | 600 |
| /root/.hermes/SOUL.md | 600 | 600 |
| /root/.hermes/cron/jobs.json | 600 | 600 |

### 2. crontab — ✅ 正常
`crontab` 命令在本机不存在（DSM 使用 synoschedtask 调度器管理定时任务，无用户级 crontab）。等同于无异常用户条目。

### 3. 磁盘空间 — ✅ 正常
| 挂载点 | 使用率 | 阈值 |
|---|---|---|
| / | 58% (4.5G/7.9G) | <85% |
| /volume1 | 40% (708G/1.8T) | <85% |

### 4. 异常进程 — ✅ 正常
- ✅ hermes gateway 在运行：`hermes_cli.main gateway run`（自 09-25）
- 其余长驻进程均属已知：fail2ban-server、tui_gateway、bill-to-notion uvicorn（本机 127.0.0.1:8000）、vmtouch（群晖调度缓存）。无非常见路径可疑进程。

### 5. Hermes skills 完整性 — ✅ 正常
- 顶层条目数：46
- 近 7 天变更：productivity、web、devops、research、selfhosted-media、nas-docker-outbound 及 curator 状态文件 — 均为正常演进/curator 维护产物，无异常新增。

## 异常清单

无。

## 结论
全部检查项通过，静默结束，不推送卡片。
