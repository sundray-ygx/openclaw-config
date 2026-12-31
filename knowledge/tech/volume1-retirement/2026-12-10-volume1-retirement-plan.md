# volume1 退役迁移方案书（C6）v2

> 2026-12-10 立项 · **v2 增补（2026-12-10 双变更复盘巡检后）· 状态：待 Boss 批复执行窗口**
> 前置事实：12-09 快照清理+RESCUE 清理后，volume1 真身≈630G（36%）；volume2 余量 1.1T（41%）——**容量可行**。
> 盘体复核（12-10 巡检实锤）：volume1 载体 = sata2 `Z8LSZ3LT`（High_Fly 2573/WORST 1，即 12-05 判定故障盘，未换盘）；volume2 载体 = sata1 `Z8LSZ2NJ`（SMART 全干净）——**本方案 vol1→vol2 方向正确，唯一数据根在健康盘**。

## 一、现状盘点（volume1 630G 真身构成）

| 目录 | 体量 | 性质 | 迁移难度 | 备注 |
|---|---|---|---|---|
| @docker | 304G | 容器数据根 | ★★★ | 全容器停机窗口；DSM Docker 根目录迁移=容器全重建 |
| images | 184G | 监控录像（surveillance 日增） | ★ | 纯文件移动；12-10 实测（12-09 为 130G，日增~50G） |
| homes | 152G | 用户目录+共享 | ★★ | 含 FlashFXP 软链入口（/homes/ygx/knowledge）；DSM 共享文件夹搬迁 |
| music | 91G | 媒体库 | ★ | MovieClaw/Jellyfin 索引路径需同步改 |
| photo | 66G | Synology Photos 索引库 | ★★ | Photos 索引绑定共享路径，需停 Photos→迁→重建索引 |
| books | 36G | 电子书库 | ★ | Calibre-Web 书库路径改配置即可 |
| aliyun_backup | ~10G | N2 镜像源共享 | ★★ | 牵动 N2 镜像任务+critical-backup 脚本 OUT 路径 |
| 其余（Frp/Logs/drive 等） | <5G | 配置/日志 | ★ | 顺手迁移 |

## 二、迁移分批方案（B1→B2→B3，每批独立可回滚）

### B1 低风险媒体批（窗口 30 分钟，无停机）
- images / music / books 三目录 rsync -aH 到 /volume2，原名保留
- 逐目录 md5 抽样校验 → 改软链/配置（MovieClaw、Calibre-Web 路径）
- 验证期 3 天，确认无引用残留后删 volume1 源目录（回收 ~311G）

### B2 共享服务批（窗口 1 小时，Photos 停机）
- photo：停 Synology Photos → rsync → 改共享文件夹位置 → 起 Photos → 索引重建（数小时后台）
- homes：DSM 共享文件夹「编辑位置」迁移（原生支持）→ 验证 FlashFXP 软链入口
- aliyun_backup：共享迁移 + N2 镜像任务源路径改指 + nas-critical-backup.sh OUT 变量改 /volume2（W_OK 守卫自动适配）

### B3 @docker 收官批（窗口 2~3 小时，全容器停机）
- 前提：B1/B2 验证完毕、volume2 余量 ≥400G
- 路径：DSM Container Manager「设置→Docker 位置」原生迁移（自动搬 @docker 全部+卷映射），或手动：停全部容器→rsync @docker→改 docker daemon.json data-root→逐容器起→验证→删源
- 容器清单（10+）：qB/MovieClaw/fc-api/calibre-web/new-api/vaultwarden/sing-box/uptime-kuma…
- 迁后验证：全部容器 Up+healthy、frpc 隧道 4 进程、qB 下载任务续传

### 收官动作
- volume1 清空全部数据 → 存储空间1 下线（或转纯 RAID 备援）→ 达成「volume2 唯一数据根」

## 三、风险与红线

| 风险 | 缓解 |
|---|---|
| B3 全容器停机窗口影响外网服务（cc/pdf/note/kuma/sure 反代） | 窗口选凌晨 02:00-05:00；提前推卡告知 |
| Photos 索引重建期间手机备份不可用 | 提前告知 Boss 当日备份会延迟 |
| N2 镜像链在 aliyun_backup 迁移日断一夜 | 迁移日手动跑一次 sync-aliyun 验证 |
| 新增监控录像日增 50G 挤占 volume2 余量 | B1 优先迁 images（最大单项）|

## 四、v2 增补：双变更复盘巡检发现的牵连项（2026-12-10，Boss 已批准并入）

以下 5 项为 2026-12-10 全面巡检发现，各批次的**前置必做**或**同步联动**动作：

| # | 牵连项 | 批次归属 | 动作 |
|---|---|---|---|
| V2-1 | **node-runtime 未迁**（/volume1/hermes-data/node-runtime，约数 GB） | **B1 前置必做** | 3 个活进程依赖：rea mcp、firecrawl-mcp wrapper（gateway 子进程）、独立 node 服务（12-10 凌晨曾 SIGBUS coredump 一次）。迁 /volume2/hermes-data/node-runtime + 改 3 处引用 + 逐个重启验证。**不清此项目就清 volume1 = 三服务直接死** |
| V2-2 | **openclaw-tasks（cron.d 3 行）** | B2 联动 | monitor-suspicious-process（每30min）/ self-integrity-check（6/18点）/ nightly-security-audit（3点）脚本全在 /volume1/@openclaw。处置二选一：a) 脚本迁 /volume2/openclaw-scripts/ 改路径 b) 若确认弃用则删 cron.d 条目（OpenClaw 已归档 2026-05）——**Boss 审 v2 时定** |
| V2-3 | **critical-backup OUT 路径** | B2 联动 | 现输出 /volume1/aliyun_backup/server-backup/critical-backup/（rw 后已回归）；aliyun_backup 共享迁移日须同步改 OUT 变量，迁移当晚手动跑一次验证 |
| V2-4 | **sync-aliyun mirror 源路径** | B2 联动 | 每日 03:00 从 server-backup 拉取，共享迁移日同步改 LOCAL_BASE 并验证次日拉取 |
| V2-5 | **白名单快照迁移验证** | B1/B2 次日必验 | 快照跟随共享落卷（脚本按共享名枚举，无需改）；每批迁移次日核对 /volume2/@sharesnap/<共享>/ 快照恢复（GMT 时间戳为迁移后） |
| V2-6 | **md2html.py 硬编码旧路径** | B2 联动 | scripts/md2html.py 第 11 行 `SCRIPTS=/volume1/hermes-data/scripts`、244 行 base 同旧路径——CSS/JS 资产仍在旧库故当前可用，volume1 清空即崩。迁移日改指 /volume2/hermes-data/scripts（资产文件需确认已随 scripts 链迁移） |

另有冗余清理窗口机会（不新增停机）：**B3 全容器停机窗口顺手执行 docker 冗余清理**（images 7.3G + build cache 2.7G + 旧容器层 1G ≈ 11G）与 **/volume1/hermes-data 旧库 30G 清除**（含旧版本 ×5 共 6.75G；node-runtime 除外，见 V2-1）。

## 五、决策点（请 Boss 批）

1. **执行范围**：B1+B2+B3 全批推进，还是先 B1 试点？
2. **窗口选择**：B3 全容器停机窗口（建议 12-14 周六凌晨）？
3. **volume1 退役终态**：下线存储空间1，还是转 RAID 备援盘？
4. **uptime-kuma**：容器已停两周（Exited 0，11-13 低配优化批次），heartbeat 每分钟空转推送至今——**启容器恢复监控** or **停 heartbeat 行**？
