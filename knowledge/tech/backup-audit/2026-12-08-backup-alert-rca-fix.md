# 12-08 备份链告警诊断与修复案卷

**会话**：2026-12-08 08:2x（飞书）　**批复**：Boss「1，全部按建议执行」（08:26）

## 一、告警事实（飞书 Home 实弹读取）

| 时间 | 卡片 | 源脚本 |
|---|---|---|
| 12-08 02:15 | 🔴 NAS关键数据备份失败 | nas-critical-backup.sh（synoschedtask id=2, 周三02:15） |
| 12-08 03:00 | ⚠️ 阿里云备份同步失败 | sync-aliyun-backup.py（同 id=1 链或同构调度） |

同型失败自 12-05 起每日复发（critical log: 12-06/07/08 连续 FAIL；sync log: 12-07/08 连日 Errno 30）。

## 二、根因链（全部实锤）

### 母故障：dockerd 二次死亡
- journal 实锤：`Dec 08 01:10:03 hermes-gateway main process exited, code=killed, status=9/KILL` → holdoff 重启。
- dockerd（孤儿直拉，PPID 挂 gateway 进程树）随树被收割：容器目录 mtime 在 01:10→08:29 之间**零活动**（死亡窗口精确锁定 01:10 前后）。
- 12-07 晚批复的 keepalive **从未挂上 crontab**（批复后执行会话被收割，/etc/crontab 无该行）→ 防线真空，01:10 gateway 重启即复发。12-07 请批未达=已知坑（skill 有记录），本次是第二次复发实锤。

### 🔴 NAS关键数据备份失败（叠加 3 层）
1. OUT 目录在只读 volume1（/volume1/aliyun_backup/...）→ tar "Read-only file system" 连败 3 天；
2. 今晨 cron 环境 `docker: command not found`（cron PATH 无 CM bin；12-07 同刻能跑通系 gateway 兼容层当时提供）→ vaultwarden 容器内 .backup 死路（宿主 sqlite3 兜底救了数据本身）；
3. dockerd 死亡使 docker exec 链路彻底不可用。
（注：vaultwarden/new-api/frpc/zerotier 四项数据本体从未丢失——宿主兜底链都在，败的是「打包落盘」这步。）

### ⚠️ 阿里云备份同步失败
- LOCAL_BASE=/volume1/阿里云/OpenClaw备份镜像 只读 → makedirs 抛 [Errno 30] 连日红卡。
- 旁证修复：WebDAV 5005 本地直连 401=活（12-06 拉起后一直健康）；隧道口 ECS:5005 不通是防火墙策略，端点自动选择（本地优先）绕开，不构成故障。

## 三、修复执行（全部实弹验证）

| 项 | 动作 | 验证证据 |
|---|---|---|
| D1 | keepalive 拉活 dockerd+6容器；挂 /etc/crontab `*/5`（.bak 备份） | 08:29 拉起日志+6容器 Up+:3000 200 (0.06s) |
| A | nas-critical-backup.sh：RO 守卫 OUT 自动切 /volume2/backup/critical-backup + export PATH CM bin | 实弹跑通：OK 3.9M 落 volume2，exit=0 |
| B | sync-aliyun-backup.py：LOCAL_BASE W_OK 守卫降级 /volume2/阿里云 | --max-files 1 实弹：下载 1 文件落 volume2，exit=0；全量同步恢复，镜像完整（35 文件含 critical-backup 与每日 tar） |
| C | 2.4G 存量镜像 cp -a 迁 volume2（MIGRATE_DONE）；keepalive 日志迁出 RESCUE 区 → /volume2/docker/logs/ | du 2.4G；脚本 patch 落位 |
| D | 案卷归档本文件 + memory 更新 | — |

## 四、遗留挂账（勿重复报批）

- **隧道 ECS:5005/22 不通**：是 11-14 定案的防火墙收敛策略（公网 DROP 仅回环/白名单），本地优先端点自动选择已绕开，**非故障不处理**。修复时勿动 frp 防火墙。
- volume1 仍只读（cryptvol_1 ro），A/B 两守卫在卷转 rw 后自动回归原路径。
- 知识库落库挂起：/volume1/homes 软链断了（路径不可达），待 volume1 恢复后补归档 knowledge/tech/backup-audit/。
- dockerd 仍是孤儿直拉模式：NAS 重启后 keepalive cron 自动重拉（防线已闭环），volume3 正式栈是终极解。
- daily_health_check 巡检若仍查「critical-backup 最新产物」需同步认 /volume2/backup 路径（12-08 21:30 巡检观察点）。
