# 安全审计报告 2026-10-04（每周巡检 · 只读）

**模式**：静默巡检（2026-09-15 Boss 定版）｜**结论**：✅ 全部正常，未推送告警

## 检查项结果

### 1. 关键文件权限 ✅
| 路径 | 期望 | 实际 | 结果 |
|---|---|---|---|
| /root/.hermes | 700 | 700 | ✅ |
| /root/.hermes/config.yaml | 600 | 600 | ✅ |
| /root/.hermes/SOUL.md | 600 | 600 | ✅ |
| /root/.hermes/cron/jobs.json | 600 | 600 | ✅ |

### 2. crontab 异常条目 ✅
- `crontab -l`：系统无 crontab 命令（NAS 环境正常，Synology 使用 /etc/cron.d）
- /etc/cron.d 现有条目：hermes-config-backup、openclaw-tasks、sync-aliyun-backup、synosched.spacereclaim.task.task — 均为已知系统/自建任务，无异常

### 3. 磁盘空间 ✅
| 挂载点 | 使用率 | 阈值 | 结果 |
|---|---|---|---|
| / | 47% (3.6G/7.9G) | 85% | ✅ |
| /volume1 | 40% (709G/1.8T) | 85% | ✅ |

### 4. 异常进程 ✅
- fail2ban-server（150 天，系统安全组件）、vmtouch（Synology 系统缓存）、bill-to-notion uvicorn（自建服务，仅监听 127.0.0.1）、hermes tui_gateway、hermes gateway run（8 天）— 均为已知进程
- **hermes gateway 进程运行中** ✅

### 5. Skills 完整性 ✅
- 顶层条目共 45 个
- 最近 7 天变更：productivity/、devops/ 下 OKR 相关与 cron 优化类 skill（.usage.json、.curator_state 等 curator 元数据），均为正常演进/curator 整理，无异常新增

## 异常清单
无。
