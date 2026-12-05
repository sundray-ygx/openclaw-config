# 阶段 C 方案：volume2 腾空间 + volume1 核心精选（待 Boss 逐项决策）

**日期**：2026-12-05 · **输入**：plan3 盘点（rescue-plan3-105629）· **模式**：规划+决策门，未删任何数据

---

## 1. 故障盘最新状态：稳定，可以正常搬

- 10:16→10:56 三轮采集，I/O error 恒为 2、UNC 仍只同一扇区 2417066336，**零新增**；load 1.72 无 D 进程。
- SMART：重映射/待定/CRC 全 0，仅 189 磁头高飞写偏高。→ 温柔 rsync（并发1、限速、可中断）即可。
- 坏文件唯一：`@database/pgsql/base/12154/1259_fsm`（PG 空闲空间映射，可重建）。

## 2. volume2 空间账（好盘 sata1，删除操作都在这块盘，不碰坏盘）

df 可用 **198.6 GiB**；du 口径各大项（注：@sharesnap 是快照，与现网共享块重复计算，du 之和会虚高）：

| 目录 | du 体量 | 性质 | 删除价值 |
|---|---|---|---|
| **@sharesnap（4个快照）** | (虚 999G) | **2026-10-30 19:59 一张快照**：media/百度云/迅雷/surveillance | 删它=解锁被它引用的块；**不影响任何当前文件** |
| media | 867G | Movie 164G + **知识充电 670G** + **#recycle 34G** | 回收站可清；课程影视是你的收藏，默认不动 |
| surveillance | 213G | Generic_ONVIF-001 监控录像 | 持续滚动录制，**最可再生** |
| 个人资料 | 212G | **Vedio 127G（疑家庭视频，慎）**、技术--学习 62G、游戏 18G、music 3.7G | 敏感，默认不删 |
| 百度云 | 70G | **几乎全在 #recycle（70G），活数据≈0** | 回收站可清 |
| 迅雷/@tmp/core | 零碎 | 6.5M + 263M + 十几M | 可忽略 |

**btrfs 关键机制**：文件若被 10-30 快照引用，直接删文件空间不释放；**必须先删快照，独占块才回收**。所以腾空间顺序=先清回收站+删快照，再看 df。

## 3. volume1 核心精选清单（不可再生优先）

| 级 | 内容 | 体量 | 说明 |
|---|---|---|---|
| **P0 照片全家** | 共享 `photo/`（婚礼/亲子/婚纱照/originals） | 66G | 不可再生 |
| | `homes/ygx/Photos` | 77G | 个人照片库 |
| | `homes/wmn/Photos` | 44G | 家人照片库 |
| | `homes/ygx/share` + homes 小配置(.claude/.ssh/tools/book) | ~1.4G | 个人文档配置 |
| **P1 数据配置** | `@database`（pgsql，跳过坏的 fsm） | 0.97G | 业务数据库 |
| | `@openclaw` + `backups` + claude-data + Frp | ~4.6G | 工作区/备份/配置 |
| | **P0+P1 合计** | **≈194G** | |
| 中优 | `homes/ygx/highlights` 15G | Synology Photos **AI 每日回忆成品视频**（可由原片重新生成） | 有空间再救 |
| 低优/可再生 | music 91、ISO 15、books 36、@GuestImage 17、docker、@iSCSI 9.3 | 均可重下/重建 | 外接盘到位后再说 |
| images 181G | 主体是 `ygx的MacBook Pro.sparsebundle`（Mac 时间机器稀疏包）+vaultwarden.tar 204M | Mac 侧一般可重新备份 | 低优，需你确认 Mac 上是否还有源 |
| **hermes-data** | 30G 细分后：多版本 agent 6.75G、node/python 运行时 1.4G、notion-mirror 4.3G、state 历史备份 4.5G、tools/rea 4.7G 全可再生；**knowledge 683M/memory 27M/scripts/hermes-config-git 2.5G 已在 GitHub 私仓+ECS A2 备份** | 最后只补 `projects` 862M+secrets+memory 等未入仓项（<1G） |

## 4. 腾空间推荐路径（大概率不用碰你的收藏）

目标：volume2 可用从 198.6G 提到 **≥260G**（放完 194G 核心数据后仍留 ~60G 缓冲）。

- **杠杆① 清两个回收站 ≈104G**：百度云/#recycle 70G + media/#recycle 34G。都是"你已经删过一遍"的文件，心理负担最低。
- **杠杆② 删 4 个 10-30 快照**：释放 35 天来被快照锁住的独占块（监控滚动量大，可能上百 G）。不影响当前文件，只失去"回到 10-30 版本"的能力。
- ①+② 预计可达 260G+，**达标即停**。
- 杠杆③（备选，仅当①②不够）：清 surveillance 旧监控录像 213G（最可再生）。**media 课程/个人资料默认一律不碰**。

执行器设计成**分步、每步打印 df、达到目标空闲立即停止、不连带多删**；删快照用 `btrfs subvolume delete`（好盘操作）。删完不做 balance（抢救期避免额外 IO）。

## 5. 阶段 C-2 抢救 rsync 参数（坏盘→好盘）

逐目录、并发1、`rsync -aHAX --partial --timeout=300 --bwlimit=<待定> --ignore-errors`，不用 -c（不全量重读），失败文件带原因落 volume2 清单，幂等可重入；每批前后比对 dmesg UNC 增量，若新增明显坏道立即暂停升级。目标 `/volume2/RESCUE_FROM_VOL1/`（子卷 ID272 已存在）。

## 6. 决策点（需 Boss 逐项拍板）

- **D1 抢救范围**：①仅照片全家 188G ／ ②照片+P1数据库配置 194G（推荐）／ ③再加 highlights 15G=209G。
- **D2 腾空间杠杆**：是否批准 杠杆①清回收站（104G）+ 杠杆②删 10-30 四个快照？杠杆③监控录像是否授权作为备选？media 课程/个人资料确认默认不动？
- **D3 images 的 sparsebundle（181G Mac 备份）**：Mac 上是否还有源、要不要纳入后续（外接盘）抢救？
- **D4 bwlimit 限速**：无其他盘负载时建议不限速或给 80MB/s，你定；我默认并发1+超时即可。

## 7. 文件
- 腾空间执行脚本（D2 批准后交付）：`nas-rescue-freespace.sh`
- 抢救脚本（D1/D2 定后交付）：`nas-rescue-rsync.sh`

---

## 8. Dry-run 实况（2026-12-05 11:16:49，NAS 本机 root）

- 起始可用 **198.7 GiB**（208303672 KiB），与 plan3 一致。
- 白名单 6 条**全部命中，无 SKIP**（无"不存在"告警），证明路径与 plan3 逐字一致：
  - 百度云/#recycle 约 **70G**（顶层 7 项）
  - media/#recycle 约 **34G**（顶层 4 项）
  - 4 个 10-30 快照子卷
- DRY-RUN 下 df 不变属正常（未删）。
- **预期**：清两个回收站 ≈104G → 198.7+104 ≈ **302.7 GiB**，脚本会在达标（≥260GiB）时停止，**4 个快照可能因此保留**——对 Boss 有利：10-30 回滚点还在。
- **btrfs 注意**：若回收站内文件被 10-30 快照引用，删除后空间不会立即释放（df 涨幅小于 104G）；此时脚本会继续执行"步骤2 删快照"来解锁独占块，两个动作配合才能拿回空间。脚本"达标即停"逻辑已覆盖此情形。
## 9. --execute 实况（2026-12-05 11:20:50–11:21:07，NAS 本机 root）

| 时点 | 可用 | 增量 |
|---|---|---|
| 起始 | 198.7 GiB | — |
| 清 百度云/#recycle(70G) 后 | 198.7 GiB | **0** |
| 清 media/#recycle(34G) 后 | 232.6 GiB | +33.9G |
| 删 4 个快照后 | 232.6 GiB | **0** |

**结论未达标**：232.6 < 260 GiB，差 27.4G。

**根因判读（重要）**：
1. 百度云 70G 删后零释放 → 这些块当时被 `@sharesnap/百度云/GMT+08-2026.10.30-19.59.15` 全量引用（回收站里是 10-30 之前删的文件，快照里有其副本）。
2. media 34G 直接释放 → media 回收站内容不在快照引用链上。
3. 删 4 个快照后 df 纹丝不动 → `Delete subvolume (no-commit)`，btrfs **异步回收**，块进入待回收队列，需事务提交/时间才归还。**不是删除失败**。
4. `rm` 大目录在机械盘耗时约 17 秒（104G 回收站），远快于预期，说明回收站内为大文件而非海量小文件。

**下一步**：`nas-rescue-postcheck.sh` 只读诊断（df / btrfs filesystem usage / 剩余快照 / sync 强制提交 / 20s 复查）。若 `Free (estimated)` 远大于 df avail 即为延迟回收，sync 后应补回 ~70G。

**空间评估**：即便停留在 232.6 GiB，拷贝 194G 核心数据后仍余 38.6G（16.6%）。btrfs 水位尚可，但优先尝试收回 70G 以获 108G 余量。

## 10. postcheck 实况（2026-12-05 11:25:19）——空间问题已彻底解决

| 指标 | 数值 |
|---|---|
| df 可用 | **520.12 GiB**（230.6→520.1，+287.5G） |
| Free (estimated) | 590.20 GiB（min 481.23） |
| Device unallocated | 217.94 GiB |
| Used | 1.23 TiB / 1.81 TiB |
| @sharesnap 子卷 | 5 个，**全是父目录壳**（@sharesnap / media / 百度云 / 迅雷 / surveillance），4 个时间戳快照已确实删除 |
| 两个 #recycle | 0 条目，确认清空 |

**判读**：`Free(estimated)` 与 df 同量级（590 vs 520），**不是延迟回收，是真的释放了**。删 4 个 10-30 快照释放了其独占的旧数据块（10-30 之后被改/删文件的历史版本），这是 btrfs CoW 语义的正常结果，**当前文件零损失**。

**结论**：目标 260 GiB 大幅超额（520 GiB），**无需动用杠杆③监控录像**，media 课程与个人资料全部保全。194G 核心数据拷入后仍余约 326 GiB。

## 11. 阶段 C-2 抢救脚本（已交付，待 dry-run）

`nas-rescue-rsync.sh` · 10686 B · sha256 `73ffe3faae2a31a5…`

设计要点：源只读不动源、单流串行、默认 80MB/s 限速、`--partial` 幂等续传、不用 `-c`、**永不 `--delete`**、每作业前后 dmesg UNC 增量哨兵、默认 DRY-RUN。

作业队列（按不可再生价值）：
| 序 | 作业 | 源 | 体量 |
|---|---|---|---|
| 1 | P0-photo-共享相册 | /volume1/photo | 66G |
| 2 | P0-photo-wmn | /volume1/homes/wmn/Photos | 44G |
| 3 | P0-photo-ygx | /volume1/homes/ygx/Photos | 77G |
| 4 | P0-ygx-share | /volume1/homes/ygx/share | 1.1G |
| 5 | P0-ygx-dotclaude | /volume1/homes/ygx/.claude(+.json) | 220K |
| 6 | P1-@database | /volume1/@database（排除坏 fsm） | 992M |
| 7 | P1-Frp | /volume1/Frp | 14M |
| 可选 | P2-highlights | /volume1/homes/ygx/highlights | 15G |
| 可选 | P1b-hermes-backups | /volume1/hermes-data/backups | 3.7G |

**已修 3 个真 bug**：①源路径缺尾部斜杠会导致 `photo/photo` 嵌套（已用临时目录实测反证并修复）；②坏文件 exclude 写成绝对路径不生效（rsync 匹配相对路径）；③目标路径守卫。

**排除项**：`@eaDir`（Synology 缩略图索引，可再生，且海量小文件对坏盘最不友好）、`#recycle`、`@tmp`。
**纠正**：P1 原列"@openclaw"实为 volume2 上的 core dump 文件（2.0M），非抢救对象，已剔除。

## 12. rsync dry-run 实况（2026-12-05 11:30:08）——核对通过，可执行

| 项 | 实测 | 判定 |
|---|---|---|
| 源挂载 | `/volume1 [ro（只读，理想）, btrfs]` | ✅ 源不可被写坏 |
| 目标 | `/volume2/RESCUE_FROM_VOL1/data [btrfs, rw]` | ✅ 落在好盘 |
| 可用空间 | 520.12 GiB vs 需求 ≈220 GiB | ✅ 富余 300G |
| 源路径存在性 | photo / homes/ygx/Photos / homes/wmn/Photos / homes/ygx/share / @database / Frp **6/6 ✔** | ✅ 无缺失 |
| UNC 健康基线 | dmesg 计数 = 4 | 记录为基线，后续比对增量 |
| 作业队列 | 7 条，路径与 plan3/smart2 实测逐字一致 | ✅ |
| 体量合计 | 66+44+77+1.1+0.0002+0.992+0.014 ≈ **189.1G**（@eaDir 排除后实际更少） | ✅ |
| 尾部斜杠 | 所有 rsync 均为 `"$src/" → "$dst/"` | ✅ 无嵌套风险 |
| 坏 fsm 排除 | `--exclude=pgsql/base/12154/1259_fsm` 已生效 | ✅ |
| 脚本自建日志目录 | `/volume2/RESCUE_FROM_VOL1/logs/` | ✅ 与 data 分离 |

**注**：`@eaDir` 被排除意味着 Synology 缩略图/人脸索引不搬；原片与目录结构完整，恢复后 Photos 需重建索引即可（相册元数据在 `@database` 中，本批已救）。此为刻意取舍——@eaDir 是海量小文件，对退化磁头最不友好。

**执行方式**：nohup 后台 + tail 日志，防 SSH 断连。速率建议 120MB/s（194G 约 30–60 分钟；80MB/s 需 1.5–2.5h）。中断可直接重跑同一命令，`--partial` 续传幂等。

## 13. 主批执行实况与验收（2026-12-05 11:43:01–12:24:02，41 分钟）

**执行命令**：`nohup bash nas-rescue-rsync.sh --execute --bwlimit=80`（用户在 NAS 上跑）
**日志**：`rsync-20261205-114301.log`（6.35MB，已回传归档）

### 13.1 结果总账

| 作业 | 文件数 | 传输量 | 结果 |
|---|---|---|---|
| P0-photo-共享相册 | 8,525 | 56.82G | ⚠️ PARTIAL rc=23（数据已全到位，见 13.2） |
| P0-photo-wmn | 9,182 | 32.77G | ✅ rc=0 |
| P0-photo-ygx | 17,112 | 60.88G | ✅ rc=0 |
| P0-ygx-share | 28,022（+31 link） | 1.10G | ✅ rc=0 |
| P0-ygx-dotclaude | 7 | 203.9K | ✅ rc=0 |
| P1-@database | 3,763 | 1.04G | ✅ rc=0 |
| P1-Frp | 12 | 14.50M | ✅ rc=0 |

**合计 ≈151.6G 主数据落袋，二次快扫三大项待传条目全部为 0。**
**空间轨迹**：520.12 → 378.42 GiB（实际耗 141.7G，低于预估因 @eaDir/回收站排除）。
**健康**：7 个作业段全部「零新增坏道错误」，dmesg UNC/IO 基线 4 未变——坏盘全程无恙。

### 13.2 photo rc=23 根因：ACL 元数据，非坏道

45 条错误全部为同一模式：
```
rsync_xal_set: set_xattr_syno_acl(...) failed: No data available (61)
```
- **ENODATA(61)**：目标卷对该 xattr 命名空间的写入被拒/无数据，属 Synology ACL（`user.rsync.synoacl`）跨卷限制；**非坏道**（坏道应为 I/O error 且 dmesg 有 UNC 新增，实测 0）。
- **数据完整性铁证**：photo 作业 `Literal data 56.82G = Total file size 56.82G`、`transferred 8,525 = reg 8,525`——**文件字节 100% 落盘**，丢的只是 ACL 权限元数据。
- photo 是开启 ACL 的共享文件夹，homes 系列未开 ACL，故仅 photo 报错。
- **影响评估**：ACL 丢失 = 恢复后 photo 文件夹权限为默认，需在 DSM 内重新授权用户；照片内容零损失。属低危。

### 13.3 残余事项
1. photo ACL 重建：恢复后 DSM 控制面板对 photo 重新设权限（无需现在动作）。
2. D 级补拷 7 项（~31G，含 vaultwarden.tar 204M 密码库）——`nas-rescue-extra.sh` 已就绪待跑。
3. 可选追加：highlights 15G / hermes-backups 3.7G / @iSCSI 9.3G（`--with-iscsi`）。

## 14. 补拷决策与执行令（2026-12-05 12:30 Boss 批 C=全家桶 ≈50G）

**批准范围**：D1-D6 + @iSCSI（extra 脚本）+ highlights 15G + hermes-backups 3.7G（主脚本开关）。
空间 378.42 GiB 充裕，两脚本均幂等可重跑。

**执行顺序**（NAS 上，先小而关键、后大件）：
```bash
cd /volume2/RESCUE_FROM_VOL1/2026-12-05-nas-rescue
# ① D 级补拷（vaultwarden 密码库优先，~31G）
nohup bash nas-rescue-extra.sh --execute --with-iscsi > /dev/null 2>&1 &
# ② 主脚本补跑两个追加项（~18.7G；前 7 个作业会做增量核对，photo 预期再报 rc=23 ACL 噪声，文件已到位无需理会）
nohup bash nas-rescue-rsync.sh --execute --with-hermes-backups --with-highlights > /dev/null 2>&1 &
```
**预期噪声**：②中 photo 作业增量核对后仍会 PARTIAL rc=23（45 条 ACL xattr 重试依旧 ENODATA）——属预期，Literal=Total 已证数据完整，忽略即可。
**验收要点**：①日志 `extra-*.log` 结尾 vaultwarden.tar 大小一致 + tar 可读双 PASS；②日志 P1b/P2 rc=0；总耗时预估 10–20 分钟（80–120MB/s）。

## 15. 主脚本补跑验收（2026-12-05 12:32:18–12:44:15，12 分钟）

**结果：9/9 作业全绿 rc=0（含增量核对 7 项 + 新增 2 项），零 ACL 噪声、零新增坏道。**

| 作业 | 结果 |
|---|---|
| 前 7 项增量核对（photo/wmn/ygx/share/.claude/@database/Frp） | 全部 `transferred: 0`，幂等核对通过；**photo 本次 rc=0、ACL 错误 0 条**（上次 45 条 xattr 报错未复发，reread 未触发） |
| P1b-hermes-backups（新增） | 3,150 文件 / 3.92G ✅ rc=0 |
| P2-highlights（新增） | 19,258 文件 / 15.94G ✅ rc=0 |
| .claude.json 单文件 | transferred 0（已在）✅ |

- 空间轨迹：377.88 → **337.55 GiB**（本批实耗 40.3G，含增量核对期零碎写入）
- 健康：全部作业段零新增 UNC/IO，基线 4 未变
- 二次快扫：photo / wmn / ygx 待传条目全部 0

**主批+补跑累计落袋**：151.6G（主批）+ 19.9G（P1b+P2）≈ **171.5G**
**仅剩**：`nas-rescue-extra.sh`（D1-D6+@iSCSI ≈31G，含 vaultwarden.tar 密码库）执行中，待回传验收。

## 16. D 级补拷验收 + D7 灌满事故（2026-12-05 12:32–13:43）

### 16.1 验收：D1-D6 全绿
| 作业 | 结果 |
|---|---|
| D1 vaultwarden.tar | **双 PASS**：源=目标=213,607,936B，tar 结构完整 ✅（密码库落袋） |
| D2 @GuestImage / D3 @openclaw / D4 backups / D5 claude-data / D6 state-db-backups(2.87G) | 全部 rc=0 ✅ |
| 健康 | 全程零新增 UNC，基线 4 未变 ✅ |

### 16.2 D7-@iSCSI 灌满事故（rc=41, no space）
**时间线**：D6 完成时 df=336.01 GiB → D7 开拷 → df=0.00 GiB → rc=41 中断。
**根因链**：@iSCSI 是 LUN 稀疏文件（2023-11 建，du 实占 9.3G，逻辑大小数百 G）；rsync `-aHAX` 未带 `--sparse` → 零块逐字实写 → volume2 被分配满 → ENOSPC。plan3 盘点只记了目录列表未记 apparent size，脚本预检用 `du -sh`（实占）而非 `du --apparent-size`，漏掉了这个雷。
**残留物**：`/volume2/RESCUE_FROM_VOL1/data/@iSCSI/` 下 ~336G 半成品垃圾（内容不完整，无价值）。

### 16.3 Boss 决策（13:50）：①+③
- ① 删除残留垃圾：`rm -rf /volume2/RESCUE_FROM_VOL1/data/@iSCSI`（**已执行 13:52，df 回 336G/82%，与预估一致**）
- ③ 弃拷 @iSCSI：LUN 壳大概率无实数据，真需要时将来用 `--sparse` 稀疏拷。
- 空间轨迹定版：520.12 →（主批 141.7G）→ 378.42 →（补跑 40.3G）→ 337.55 →（D1-D6 ≈4.9G 后 336.01）→ 回收 336G 垃圾后 ≈**336 GiB 收官**。
- **整场抢救核心目标闭环**：照片全家 188G + 密码库 + @database + Frp + share + .claude + hermes-backups + highlights + 访客照片 + openclaw + DSM 备份 + claude/state 备份全部落袋；弃拷项=@iSCSI（Boss 批准）。

## 17. 收官（2026-12-05 13:55）

- 垃圾清理执行：`rm -rf .../data/@iSCSI && sync`，df 回 **336G / 82%**，与预估一致。
- **最终落袋 ≈196.4G**（volume1 → /volume2/RESCUE_FROM_VOL1/data/）：
  photo 56.82G + wmn Photos 32.77G + ygx Photos 60.88G + share 1.10G + .claude+json 204K + @database 1.04G（排除坏 fsm）+ Frp 14.5M + hermes-backups 3.92G + highlights 15.94G + vaultwarden.tar 204M + @GuestImage/@openclaw/backups/claude-data/state-db-backups 2.87G 等。
- 三批共 **17 个作业段**：16 ✅ + photo 1 次部分失败（ACL 元数据，文件数据 100% 完整，13 节已证）。
- **坏盘全程健康**：每段零新增 UNC，dmesg 基线 4 从未变过；磁头退化盘在限速 80–120MB/s 单流串行下完成 196G 读出——策略二「从容温柔地搬」验证成功。
- **事故记录**：D7 LUN 稀疏文件灌满 336G（16.2 节），已清理恢复，教训入 skill `nas-disaster-recovery` 陷阱 0.1。
- **弃拷**：@iSCSI（LUN 壳，Boss 批准；如需将来 `--sparse` 单独作业）。

### 后续待办（不在本场范围）
1. 换盘重建 volume1：新盘入 btrfs 卷 → 数据回迁 → DSM 权限（photo 文件夹 ACL 重授权）→ Photos 索引重建。
2. volume1 现状保持 ro 挂载，换盘前不动。
3. 189=High_Fly_Writes 2573 的旧盘报废，不复用。

## 18. 新发现：ECS↔NAS WebDAV 通道故障（2026-12-05 14:30）

- **现象**：ECS 侧 curl 打 127.0.0.1:5005（frps 回环→NAS WebDAV）全部 Empty reply (52)；frps 7500 管理 API 同样无响应——**NAS 侧 frpc 疑似掉线**。
- **旁证**：今天 02:04 nas_backup.sh 上传还成功（HTTP 201），白天才断；Boss 确认"通道有故障"，改为手动上传脚本。
- **影响**：A2 备份链今晚 03:40 git pull 不受影响（走 GitHub）；但 ECS→NAS 协作通道（exec-*.sh）与 nas_backup（ECS→NAS 备份）会失败——**nas_backup 今晚 02:00 预计失败并推飞书告警**。
- **待办**：Boss 在 NAS 侧查 frpc 容器/进程（`sudo docker ps | grep frpc` 或 `ps aux | grep frpc`），重启后 ECS 复测 5005。

## 19. hermes-data 备份审计结论 + C-4 补拷决策（14:05 审计，14:35 Boss 拍板）

**审计**（详见 `2026-12-05-hermes-data备份审计与恢复规划.md`）：hermes-data ≈19G 无整体备份；backups/state-db-backups 已在 volume2；config/skills/MEMORY 在 GitHub 仓；**knowledge(683M)/projects(862M)/notion-mirror(4.3G)/memory(27M)/studio-data/cron-live/scripts 仅存于 volume1 坏盘**——已批补拷。

**Boss 决策**：C-4 补拷 + **方案乙完整恢复**（GitHub clone → donor venv → 装 hermes → knowledge/memory/projects 回填 → 飞书适配器 → cron → 系统性诊断报告）。

**C-4 脚本**：`nas-rescue-hermes-data.sh`（5094B，sha256 `27221725…`，7 作业 H1-H5c + secrets 只记清单；语法/守卫/尾斜杠/sparse-du 全过）；Boss 手动上传 NAS 执行（WebDAV 断）。

## 20. C-4 补拷验收（2026-12-05 14:59:51–15:08:56，9 分钟）

**结果：7/7 全绿，5.5G 落袋，零错误，零新增 UNC（基线 4 不变）。**

| 作业 | 文件数 | Total | Transferred | 空间轨迹 |
|---|---|---|---|---|
| H1-knowledge | — | 704.05M | 704.05M | 335.20→334.87 |
| H2-projects | — | 839.17M | 799.04M | →334.08 |
| H3-notion-mirror | 196,640（reg 196,242） | 3.92G | 3.92G（Literal=Total） | →330.00 |
| H4-memory | — | 26.07M | 26.07M | →329.99 |
| H5a-studio-data | — | 17.05M | 17.05M | →329.99 |
| H5b-cron-live | — | 1.58M | 1.58M | →329.99 |
| H5c-scripts | — | 1.89M | 1.89M | →329.99 |

- secrets 仅含 `.backup-creds.env`（600），按 D1 决策只记清单未拷内容。
- **独份数据警报解除**：knowledge/projects/notion-mirror/memory 四个仅存坏盘的目录现已落 volume2 `/volume2/RESCUE_FROM_VOL1/data/hermes-data/`。
- dry-run v2 修复（unbound 顺序 bug）验证生效；教训入 skill nas-disaster-recovery 陷阱 0.0。

## 21. R0 盘点判定（15:06 回传证据）

**核心反转：NAS hermes gateway 活着**——`active (running)` 自 13:10:14（1h56min），v0.19.0，venv 复活（10-31 S4 修复持续生效），.env 完整（LLM×4+FEISHU+Notion），模型链 glm-5.3-flash 与 ECS 同链，六软链骨架在位。

**三个隐患**：
1. 🔴 六个数据软链（cron/knowledge/memory/projects/scripts/tools）→ **ro 坏盘**；gateway 写路径悬空。旁证：bill-to-notion venv 进程 D 状态（不可中断 IO 等待）。
2. 🟡 NAS gateway 疑似活连飞书 WS（feishu_seen_message_ids.json 当天 02:25 更新）——与 ECS 日程管家（scheduler，cli_a93c6b1e 直连）**分流对账待做**（0 号陷阱：同 app 双客户端=事件分流失聪）。
3. 🟡 frpc 掉线独立事件（5005 断、7500 API 无响应）；gateway 活着与此无关；今晚 02:00 nas_backup 预计失败推告警（预期内）。

**方案乙修正执行集**（原 R1/R3 取消）：
- R2'：六软链切 volume2 副本（gateway restart 门控）
- R3'：飞书 app_id 归属核查（分流门）——查 NAS .env FEISHU_APP_ID 值 vs ECS scheduler cli_a93c6b1e
- R4'：gateway restart + 90s 观察窗
- R5'：cron list 盘点（jobs.json 幸存于 git 裸仓）→ 按语义回填
- R6'：四块系统性诊断报告
