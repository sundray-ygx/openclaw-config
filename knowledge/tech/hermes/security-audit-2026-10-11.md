# 每周安全审计报告 — 2026-10-11

模式：静默巡检（只读），2026-09-15 Boss 定版。

## 检查项与结果

### 1. 关键文件权限 ✅
| 路径 | 实际 | 期望 |
|------|------|------|
| /root/.hermes/config.yaml | 600 | 600 |
| /root/.hermes/SOUL.md | 600 | 600 |
| /root/.hermes/cron/jobs.json | 600 | 600 |
| /root/.hermes | 700 | 700 |

### 2. crontab ✅
`crontab` 命令在 Synology 环境不存在（正常，Synology 使用 synoschedtask 调度器）。无异常条目。

### 3. 磁盘空间 ✅
| 挂载点 | 使用率 |
|--------|--------|
| / | 56%（4.3G/7.9G） |
| /volume1 | 41%（712G/1.8T） |

均低于 85% 阈值。

### 4. 异常进程 ✅
- hermes gateway 运行中：PID 25830 `hermes_cli.main gateway run --replace`（Oct10 启动）
- 长驻 python/sh 进程均为已知：fail2ban-server、bill-to-notion uvicorn(127.0.0.1 本地)、多个 hermes-agent venv 实例、tui_gateway worker、Synology 系统 ash/vmtouch。无可疑路径进程。

### 5. Skills 完整性 ✅
- 顶层条目数：45
- 近 7 天变更：email/research/software-development/web/work/productivity/autonomous-ai-agents 等由 curator 于 10-07~10-10 正常更新，属正常演进，无异常新增。

## 结论
全部正常，无异常项。静默结束，不推送卡片。
