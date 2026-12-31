# 每周安全审计报告 — 2026-09-20

执行模式：静默巡检（只读，无任何修改/删除操作）

## 检查项与结果

### 1. 关键文件权限
| 路径 | 期望 | 实际 | 结果 |
|------|------|------|------|
| /root/.hermes | 700 | 700 | ✅ |
| /root/.hermes/SOUL.md | 600 | 600 | ✅ |
| /root/.hermes/cron/jobs.json | 600 | 600 | ✅ |
| /root/.hermes/config.yaml | 600 | **644** | ❌ 过宽（组/其他可读） |

### 2. crontab 异常条目
⚠️ 环境中无 `crontab` 命令（Synology NAS，任务由 synoschedtask / Hermes cronjob 管理），无法用 `crontab -l` 检查。替代确认：/etc/cron.d 下仅系统任务（synosched.spacereclaim），无用户级异常 crontab。**视为无法直接检查，非异常。**

### 3. 磁盘空间
| 挂载点 | 使用率 | 阈值 | 结果 |
|--------|--------|------|------|
| / | 53% | 85% | ✅ |
| /volume1 | 40% | 85% | ✅ |

### 4. 异常进程
- ✅ Hermes gateway 在运行：`/usr/local/lib/hermes-agent/venv/bin/python -m hermes_cli.main gateway run`（已运行 4 天+）
- 长驻进程均为 NAS 系统服务（synonode、fail2ban、Synology Photos/ApplicationService、vmtouch）或已知业务进程（bill-to-notion uvicorn 127.0.0.1:8000、hermes_bridge、proxy.mjs/server.mjs）。
- ⚠️ 观察：存在 5 个 `[python3] <defunct>` 僵尸进程（父进程为 node dist/server/index.js，已运行 10 天）。非安全风险，属进程回收问题，建议后续重启该 node 服务回收。

### 5. Hermes skills 完整性
- 顶层条目：43 个（42 目录 + SKILLS_INDEX.md），数量稳定
- 近 7 天变更：productivity（09-15）、creative（09-16）、devops（09-17）、credential-token-discovery（09-16）、.curator_backups（09-16 快照）
- 判定：均为日常 skill 演进与 curator 备份，无异常新增。

## 异常清单
| # | 异常 | 严重度 | 处置建议 |
|---|------|--------|----------|
| 1 | /root/.hermes/config.yaml 权限 644（期望 600），配置文件组/其他用户可读，可能泄露 API Key 等敏感配置 | 🔴 中高 | 执行 `chmod 600 /root/.hermes/config.yaml`（需 Boss 确认后人工执行，本审计只读不改动） |
| 2 | 5 个僵尸 python3 进程（父进程 node dist/server/index.js） | 🟡 低 | 择机重启对应 node 服务以回收 |

报告路径：/root/.hermes/knowledge/tech/hermes/security-audit-2026-09-20.md

---

## 修复记录（2026-09-20 上午，Boss 授权后执行）

### 异常① config.yaml 644 → ✅ 已修复
- **根因**：2026-09-17~18 new-api 直连切换时，`scripts/gateway-switch.sh` 用 `sed -i` 原地改写 config.yaml。`sed -i` 通过「写临时文件+重命名落盘」重建文件，新文件权限按 umask 默认生成（644），丢失原 600。mtime 09-18 11:40 与切换收尾时间吻合。权限退化时间窗：08-30（600）~ 09-07 补跑审计（已 644）。
- **为何拖了两周**：09-13 审计已报过但只建议未执行；09-18 文件又被切换脚本改写一次，权限未恢复。
- **修复**：`chmod 600 /root/.hermes/config.yaml`，复核 600 ✅
- **防复发**：`gateway-switch.sh` 已补丁——sed 改写后显式 `chmod 600` 主文件+备份文件，`bash -n` 语法验证通过，`status` 命令正常。
- **风险校准**：/root 与 /root/.hermes 均为 700，644 的实际暴露面有限（其他用户无法进入父目录），纵深防御层面仍应保持 600。已确认 settings.json / .env / jobs.json 均为 600 无同类问题。

### 异常② 5 个僵尸 python3 进程 → ✅ 已修复（2026-09-20 上午 Boss 授权）
- **根因**：父进程为 hermes-studio 容器内 node 服务（PID 20245，已运行 10.6 天），未回收子进程退出状态。僵尸不占资源、非安全风险，属进程回收缺陷。
- **修复**：Boss 授权后 `docker restart hermes-studio`（kill -15 优雅停，restart_policy=unless-stopped 自动拉起）。
- **验证**：僵尸进程 5 → 0 ✅；容器 Up、restart 策略生效 ✅；Studio WebUI :8648 HTTP 200 ✅。
- **备注**：此前误判僵尸父进程为「node dist/server/index.js 独立进程」，实际全部挂在 hermes-studio 容器进程树内。
