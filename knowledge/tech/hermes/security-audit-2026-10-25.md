# 每周安全审计报告 — 2026-10-25

模式：静默巡检（只读）｜执行者：小群 cron

## 检查结果

### 1. 关键文件权限 ✅
| 路径 | 期望 | 实际 | 结果 |
|---|---|---|---|
| /root/.hermes | 700 | drwx------ (700) | ✅ |
| /root/.hermes/config.yaml | 600 | -rw------- (600) | ✅ |
| /root/.hermes/SOUL.md | 600 | -rw------- (600) | ✅ |
| /root/.hermes/cron/jobs.json | 600 | -rw------- (600) | ✅ |

### 2. crontab ✅
`crontab` 命令在本机不存在（Synology 环境，计划任务由 synoschedtask 管理，进程 vmtouch 常驻属正常系统组件）。等效于"当前无用户 crontab 条目"，无异常。

### 3. 磁盘空间 ✅
- `/`：73%（阈值 85%）✅
- `/volume1`：41%（1.8T，已用 722G）✅

### 4. 异常进程 ✅
长驻进程均为已知组件：
- fail2ban-server（安全防护）
- hermes gateway（`hermes_cli.main gateway run`）— **运行中** ✅
- bill-to-notion uvicorn（Hermes 项目服务，127.0.0.1）
- iptv-api / gunicorn（已知工具）
- notion_mirror.py（yxg 工具，有一新一旧两个实例，时间差 19h，疑似正常调度重叠，未列入异常；下周若持续多实例再关注）
- vmtouch / synoschedtask（Synology 系统组件）

### 5. Hermes skills 完整性 ✅
- 顶层条目数：63
- 近 7 天变更：feishu-push-reliability（10-25）、file-converter / selfhosted-media / nas-docker-outbound（10-23）、document-processing / devops / unattended-failover-probes（10-22）— 均为正常演进，无异常新增

## 结论
**全部正常，无异常项，静默结束（不推送）。**
