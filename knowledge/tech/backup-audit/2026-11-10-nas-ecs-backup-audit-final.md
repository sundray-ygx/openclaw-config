# NAS↔ECS 备份体系审计终版报告（2026-11-10）

> 采集方式：NAS 侧本机实测 + ECS 侧经 /volume1/aliyun_backup/nas-recovery/ 协作区任务书回写（nas-audit-ecs-task/result-20261110.md）。
> 本日已执行修复见 §6；**待决策项见 §7**。

## 1. 备份机制全景（两侧合流）

### NAS 侧（Synology，/volume1 43%→42%）

| # | 机制 | 内容 | 去向 | 周期 | 状态 |
|---|---|---|---|---|---|
| N1 | git 链（push-config v4）| /root/.hermes 配置+skills（软链只记指针）| →卷侧 bare 库→GitHub sundray-ygx/hermes-config | 实时+03:00 | ✅ 448ec754 |
| N2 | 阿里云每日镜像 | ECS 每日 tar（41.8M）拉回本地 | ECS→阿里云盘→/volume1/阿里云/OpenClaw备份镜像/ | 每日 03:00 | ✅（11-10 修复 PROPFIND 空转 bug 后首夜）|
| N3 | 每周 WebDAV tar | hermes-data 7 棵树（646M knowledge+629M projects+27M memory+scripts+cron-live+secrets+docker-config-export）| →阿里云盘 hermes-data-weekly/ 留 8 周 | 周日 04:00 | ✅ 首战 565.6M 全绿 |
| N4 | Notion 镜像 | Notion 全库 | 本地 notion-mirror/（3.4G）| 每日 02:30 | ✅ |
| N5 | state.db 快照 | Hermes 会话库（1.1G/份）| 本地 state-db-backups/ 留 24 份 | 每小时 | ✅（11-10 由 48→24 份）|
| N6 | Docker 配置导出 | 9 容器 inspect+ps/volume/network 清单，留 4 份 | 本地 docker-config-export/→随 N3 异地 | 周日 03:45 | ✅ 新上线 |
| N7 | 灾备恢复入口 | nas-restore-hermes.sh 三通道（GitHub→卷侧 bare 库→B 归档 tar）| — | — | ✅（11-10 修正失真路径）|
| N8 | photo→USB 预案 | photo 66G rsync 增量 | USB 外置盘 | 待盘插入 | 🟡 预案就绪未启用；music 按定版不备 |

### ECS 侧（阿里云 47.119.177.194，即 WebDAV 服务宿主）

| # | 机制 | 内容 | 去向 | 周期 | 状态 |
|---|---|---|---|---|---|
| E1 | nas_backup.sh v5.0 | 12 项 tar 41M（sing-box/frp/workspace 全量/hermes config+scheduler profile/new-api DB 一致性快照/nginx conf.d/2 unit/crontab）| →127.0.0.1:5005（frps 隧道）→NAS /volume1/aliyun_backup/ | 每日 02:00 | ✅ 上传/验证/飞书告警链完整；**保留清理有 bug**（§3-R2）|
| E2 | workspace→GitHub | /root/.openclaw/workspace | github sundray-ygx/openclaw-config | 每日 23:30 | 🟡 **新文件盲区 bug**：变更检测只认已跟踪文件，11-07 起连续假绿，5 个新文件未上 GitHub（有每日 tar 兜底非裸奔）|
| E3 | GitHub→ECS 双拉取 | NAS hermes-config 副本 | /opt/backups/hermes-config（03:40 全量 558M）+ /root/hermes-config（05:00 sparse）| 每日 | ✅ A2 链健康，断链告警 ✓ |
| E4 | 手工快照 | hermes-backup-20261022.tar.gz 426M | ECS /root 本地 | 一次性 | 🟡 未入链 |

## 2. 架构要点

- **阿里云盘不是云盘**：47.119.177.194:5005 是 NAS DSM WebDAV 经 frps 隧道的回环映射，`/aliyun_backup` 是 NAS 本地 share。**两侧每日 tar 的最终落点都是 NAS 单地**，全体系真正异地只有 GitHub（纯文本配置类）。
- **frps 是全局单点**：14 条 NAS 对外服务代理（webdav/jellyfin/vaultwarden/console 等）全压在这一个进程（6 月至今稳定）。frps.toml+二进制在 E1 备份内，但 frps.service unit ❌ 未备。
- NAS→GitHub 只覆盖配置类；数据类（knowledge/memory/projects/会话库）异地 = 每周 N3 一份（8 周滚动）。

## 3. 漏洞（核心数据无备份）

| 级 | 项 | 影响 |
|---|---|---|
| 🔴 | **ECS default profile state.db（55M，主力对话库）零备份** | v5.0 只备 scheduler profile；整机丢失=主力会话历史灭失 |
| 🔴 | NAS photo 66G 单卷副本 | USB 预案待盘启用（批复已给）|
| 🔴 | ECS /root/.ssh（GitHub 凭据）❌ | 丢失→A2 链断+恢复需重配 |
| 🟡 | ECS .acme.sh、/etc/cron.d/hermes-config-pull、4 个 systemd unit（frps/bill-import×2/daily-restart）、nginx.conf 主文件、docker daemon.json | 恢复缺口，量小但易漏 |
| 🟡 | ECS docker 镜像无导出（new-api/sing-box，latest 漂移风险）；无 compose/runbook | 整机重建凭记忆 |
| 🟡 | ECS node/hermes 运行时 ~6G 可重装但无 runbook（0.22.4 npm 壳覆盖坑有案底未串联）| 重建耗时+踩坑 |
| 🟢 | /opt/new-api 手工 bak/json、.backup-creds.env（NAS 有份）| 低 |

## 4. 风险（机制失效/不可恢复）

| 级 | 项 | 说明 |
|---|---|---|
| 🔴 | **E1 保留清理假删除**：L402 `grep -oP "(?<=<href>)…"` 匹配不到 DSM 的 `<D:href>` → 列表恒空 → 3 个历史散目录（20260322/20260509/20260512）连续多日「打印已删」实为滞留，**日志假绿**。与 NAS 侧 11-10 修复的 PROPFIND bug 同族（DSM D: 前缀）——**同一类 bug 在两侧各炸了一次**，已是系统性模式 |
| 🔴 | 数据类资产 NAS 单地无异地：E1 每日 tar 只存 NAS；若 NAS 卷毁，DB/会话类仅剩 N3 每周一份（≤8 天窗口）|
| 🟡 | E2 github-sync 新文件盲区：GitHub 副本滞后 3 天+（每日 tar 兜底）|
| 🟡 | ECS 无恢复 runbook：镜像清单/compose 参数/依赖冻结/密钥恢复顺序全缺，整机重建不可演练 |
| 🟢 | N2 每日镜像下载无校验告警（weekly 有；每日链 11-10 修复后待观察）|

## 5. 过度备份/冗余清理

| 项 | 处置 | 状态 |
|---|---|---|
| state-db-backups 48→24 份 | 释放 8.8G | ✅ 已执行 |
| backups/ v0.21 era 三包（620M+198M+123M）| 释放 940M | ✅ 已执行 |
| ECS /root 手工快照 426M（10-22）| 未入链、内容已被 git+每日 tar 覆盖 | ⏳ 待决：可删 |
| B 仓库归档 tar 1.1G（/volume1 根）| 周日新链二次成功后删 | ⏳ 按原计划 |
| ECS 3 个滞留散目录 | O1 修复后次日自动清 | ⏳ 待修 |
| @openclaw workspace（NAS，Gateway 已停用）| 待确认无引用 | ⏳ 待决 |

## 6. 本日已执行修复（NAS 侧，Boss 五项批复）

1. 文档失真修正：README-ecs-hermes-backup.md 指向现役 A 链；nas-restore-hermes.sh 三通道重构
2. state-db 快照 48→24（-8.8G）
3. 旧包清理（-940M）
4. photo→USB 预案脚本就绪（photo-usb-sync.sh，盘插后填 USB_MOUNT 挂 cron）
5. Docker 配置导出上线（周日 03:45→随周备异地上阿里云盘）+ 同步推 GitHub（448ec754）

## 7. 待决策项（ECS 侧修复建议，O1-O4）

| # | 建议 | 内容 | 工作量 |
|---|---|---|---|
| O1 | 修 E1 假删除 | L402 正则改 `(?<=href>)` + DELETE 后校验 HTTP 码；修好后 3 散目录次日自清 | 一行+校验，小 |
| O2 | v5.1 扩备份范围 | **default state.db 用 sqlite3 .backup 一致性快照**（最优先）+.ssh+.acme+4 unit+cron.d 文件+nginx.conf 主文件 | 小 |
| O3 | 补 ECS 恢复 runbook | 镜像清单+容器重建参数+依赖冻结+密钥恢复顺序，落协作区 | 中 |
| O4 | E2 github-sync 修新文件盲区 | 变更检测改 `git status --porcelain` | 一行，小 |
| O5 | （可选）E1 tar 异地化 | 每周一份 ECS tar 推真·异地（如 GitHub Releases/对象存储），消 NAS 单地 | 中 |

另两项小清理待批：ECS /root 426M 手工快照删除；NAS @openclaw workspace 归档评估。

---
*产出：NAS 小群 📨 2026-11-10。证据：NAS 本机实测；ECS 侧 nas-audit-ecs-result-20261110.md（协作区，sha256 8eefa205 任务书对应回写）。*
