# 阶段 B：诊断定性报告 + 策略决策点

**日期**：2026-12-05 · **输入**：`rescue-diag-20261205-101631.txt`（NAS 本机 root 实采）· **模式**：只读分析，未执行变更

---

## 1. 存储拓扑真相（纠正任务书的"Basic"前提）

机器 DS220+（geminilake，DSM 7.2.2 Update 10），**两块 2TB 希捷 IronWolf ST2000VN004**：

| 盘 | 序列号 | 当前槽位 | 承载 | 状态 |
|---|---|---|---|---|
| /dev/sata1 | Z8LSZ2NJ | slot 0 | md3 → vg2 → **volume2**（btrfs rw） | md3 [U] 正常 |
| /dev/sata2 | **Z8LSZ3LT** | **slot 1** | md2 → dm-crypt(cryptvol_1) → **volume1**（btrfs **ro**） | **md2 成员标 (E) faulty** |

- 系统分区 md0/md1 是双盘 raid1 [UU]，健康。
- 数据分区历史变迁（space_history XML 实证）：2023-11-02 md2 原是双盘 RAID1；2023-11-24 sata1p3 被拆出单建 md3/volume2，此后 **md2 与 md3 各自退化为单盘成员（[1/1]），等于两个 Basic**。任务书"Basic 无冗余"判断成立，但根上是两盘各管一个卷。
- volume1 是 **dm-crypt 加密卷之上的 btrfs**；DSM 今天凌晨已自动把它挂成 **ro（只读）**——物理保证了抢救期间零写入，反而是最安全的状态。

## 2. 故障定性：假设 A（物理坏道），实锤且目前极局部

内核日志（2026-12-05 02:25:24~33，之后 8 小时无新增）：

```
ata2.00 (slot 1): failed command: READ FPDMA QUEUED
ata2.00 (slot 1): error: { UNC }
sd ... [sata2] tag#5 read unc at 2417066336
Sense Key 0x3, ASC=0x11 ASCQ=0x4        ← Unrecovered read error, auto realloc failed
blk_update_request: I/O error, dev sata2, sector 2417066336
md2: [Self Heal] Retry sector [2395822168 ...] ...（md 层连续重试）
BTRFS: read error corrected: ino 723 off 29609984 ...（同一文件约 176KB 区域，btrfs 纠错成功）
```

- ASC=0x11/0x4 = **不可恢复读错误且自动重映射失败**，就是坏扇区；不是单纯元数据损坏（排除纯 B/C），盘仍完全可读可挂载（排除 E）。
- 坏道目前**只集中在一个文件（ino 723）偏移 ~29MB 起的约 176KB**，不是全盘扩散型。
- 诊断时 load 0.40、**无 D 状态进程**、IO wait 极低；47 个顶层条目 du 全部扫出、无一超时 → **盘当前可读性良好**。
- DSM"存储池已损毁"= md2 成员被标 faulty 触发；btrfs 侧仅单文件读错并已纠正。**仍绝对不能点"修复"**：单盘 md 的修复/自愈会对坏盘发起写和大量重读。

## 3. 数据体量与目标卷空间（决定性约束）

| 项 | 量 |
|---|---|
| volume1 btrfs FS used（含快照/DUP元数据） | **1011.81 GiB** |
| volume1 活动文件 du 汇总（47 条目） | **约 570 GiB**（快照 @sharesnap/@S2S 等占差额，普通拷贝无法携带快照） |
| **volume2 可用空间** | **仅 198.6 GiB（已用 89%）** |

**结论：volume2 装不下全量，差约 370 GiB（活动数据口径）；即使只救核心目录（homes 152G + photo 66G = 218G）也已超出。** 按任务书决策树，进入"先解决目标端"分支。USB 段实测**当前无外接硬盘**（仅群晖自带 USB 控制器 + 1 个群晖外设，疑似 UPS/加密狗）。

体量分布（GiB，可据此排优先级）：images 181、homes 152、music 91、photo 66、books 36、@GuestImage 17、@iSCSI 9.3、aliyun_backup 4.4、docker 3.5、backups 2.8、阿里云 2.8、@appstore 2.7、@openclaw 1.7、@database 0.97，其余小。

## 4. SMART 缺口（脚本适配 bug，需补采一轮）

诊断脚本第 6 节空输出：DSM 7 物理盘设备名是 **/dev/sata1、/dev/sata2**，脚本循环的是 /dev/sd?，零命中；smartctl 虽在 PATH 但没喂对设备。
→ 需补采：两盘 SMART 5/197/198/199 原始值 + 错误日志 + `btrfs inspect inode-resolve 723`（定位具体坏文件）。SMART 走设备级命令不读数据区，对坏盘安全。**补采结果决定抢救激进程度（重映射扇区若已上千，策略三；为 0 或个位数，策略二）。**

## 5. 策略选择（对照任务书决策树）

- 不走策略一（全量 rsync）：空间不允许。
- 初步落 **策略二（可读、局部坏道、按优先级挑拣 + 跳过错误）**，但目标端必须先解决。
- 抢救参数预定：并发 1、`rsync -aHAX --partial --timeout=300 --bwlimit`（不 -c）、逐共享文件夹、批次间核对 dmesg 新增 UNC、失败文件带原因落 volume2、幂等可重入；ino 723 单文件大概率失败，记入清单跳过。

## 6. 决策点（待 Boss 拍板）

- **D1 目标端（必选）**：
  - **A（推荐）外接 USB 硬盘**：USB3（5Gbps）口现成；容量 ≥1TB 可装全部活动数据，**2TB 直接连 P1 异地副本一起完成**；盘到后我先给 SMART/挂载只读核实再开拷。
  - **B 仅精选 ~190GB 救入 volume2**：我给按不可替代度排序的清单（homes 精选/照片/文档/数据库导出），放弃 music/images/docker/@iSCSI 等大体量可再生数据。
  - **C 并行**：先把最小最关键的一批救进 volume2（如 homes 中的文档、@database、book、openclaw 配置，合计可压进 190G 内的子集），外接盘到位后再全量——在坏道窗口不确定时，先落袋一部分最稳。
- **D2**：批准 SMART 补采小脚本（100% 只读，3 分钟）随你的下一次 SSH 一起跑？
- **D3（建议确认）**：sata2（SN Z8LSZ3LT）P2 阶段直接退役、不做任何修复尝试；slot1 换全新盘做冗余重建。

## 7. 文件

- SMART 补采脚本：`nas-rescue-smart2.sh`（D2 批准后交付）
- 本报告：`2026-12-05-nas-rescue-stageB-诊断定性.md`
