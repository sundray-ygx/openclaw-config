# 备份机制全景报告（2026-11-10 优化后终版 · v4）

> 视角：以**正在运行的业务**所依赖的配置/数据为基准做 MECE 完整性校验，而非以备份机制为起点。
> 本版新增：业务级目录树标注、业务→资产→机制映射矩阵、时序图。
> v4 更新（2026-11-10 晚）：D1 nas-critical-backup 上线（4 项零备份资产清零）、D2 证实 DSM 配置备份早已启用、N2 v5.2 镜像链加固、E1 v5.1、复审 A/C 批复项落地。**全部 🔴 零备份资产已清零。**

## 1. 运行业务清单（备份需求出发点）

### NAS 侧业务（8 容器 + DSM 服务）

| 业务 | 关键数据 | 数据位置 | 大小 | 不可再生性 |
|---|---|---|---|---|
| **Hermes Agent**（对话/知识/自动化中枢）| 会话库/知识库/技能/脚本/项目 | /root/.hermes + /volume1/hermes-data | 1.1G库+1.9G树 | 🔴 极高（日积月累）|
| **Vaultwarden**（密码管理，全家凭据）| db.sqlite3 | /volume1/docker/vaultwarden/data | 5.1M | 🔴 极高（不可重输）|
| **new-api**（LLM 网关，所有 AI 流量入口）| one-api.db（渠道/令牌/额度）| /volume1/docker/newapi/data | 13.8M | 🔴 高（渠道配置+消费记录）|
| **Jellyfin**（家庭影音）| 观看记录/海报/配置（媒体本体可再生）| /volume1/docker/jellyfin/config | 1G | 🟡 中（配置可重调）|
| **survhl×2**（监控集锦 AI 管线）| 断点缓存/参数（源录像可再生）| /volume1/homes/ygx/tools | 187M | 🟢 低-中 |
| **iptv-api**（直播源聚合）| 订阅配置/输出 | /volume1/docker/iptv-api | 17M | 🟢 低（可重配）|
| **projects-console**（项目控制台）| data（在 hermes-data 内✓）| /root/.hermes/projects/*/data | — | 🔴 随 Hermes 树 |
| **ZeroTier**（异地组网）| 身份/网络成员配置 | /var/lib/zerotier-one | <1M | 🔴 高（身份丢失=重新入网）|
| **frpc**（对外服务隧道）| frpc.toml | /volume1/Frp | 14M | 🔴 高（14 条服务映射）|
| **DSM 系统**（套件配置/用户/共享文件夹）| 系统配置库 | DSM 内部 | ~1G | 🟡 中（重配耗时）|
| **监控录像**（安防证据）| H.265 片段 | /volume2/surveillance | 200G | 🟡 中（安防价值）|
| **家庭照片**（人生数据）| 照片+手机备份 | /volume1/photo(66G)+homes/ygx/Photos(69G，另一份相簿) | 135G | 🔴 不可再生 |
| **音乐库**（91G）| — | /volume1/music | 91G | 🟢 可重收集（Boss 定版不备）|
| **影音库**（867G）| — | /volume2/media | 867G | 🟢 可重下载 |
| **books**（22G）| 电子书 | /volume1/books | 22G | 🟢 低 |
| **ISO**（15G）| 系统 ISO | /volume1/homes/ygx/ISO | 15G | 🟢 可重下 |

### ECS 侧业务

| 业务 | 关键数据 | 位置 | 大小 | 不可再生性 |
|---|---|---|---|---|
| **OpenClaw**（ECS Agent）| workspace 全量 | ~/.openclaw/workspace | 927M | 🔴 高 |
| **Hermes-ECS**（scheduler+default 双 profile）| config/skills/会话库×2 | /root/.hermes | 2.4G | 🔴 高 |
| **new-api-ECS**（对外 API 网关）| one-api.db 一致性快照 | /opt/new-api/data | 83M | 🔴 高 |
| **frps**（NAS 全部对外服务入口）| frps.toml+二进制 | /root/frp_0.60.0 | 44M | 🔴 高 |
| **sing-box**（ECS 代理）| config.json | /etc/sing-box | 1.2M | 🟡 中 |
| **A2 链副本** | NAS hermes-config GitHub 拉取 | /opt/backups + /root/hermes-config | 1.1G | 🟢 可再生 |

## 2. 目录树 × 备份标注

### NAS 侧

```
/volume1/（1.8T，43%已用 754G）
├── aliyun_backup/                  ← 【备份体系自身落点】
│   ├── server-backup/                 E1 每日 tar（ECS 02:00 生成，15项）+ N2 镜像源
│   │   ├── hermes-data-weekly/        N3 每周 tar（周日04:00，593M，留8周）
│   │   └── critical-backup/           ★D1 NAS关键数据每日tar（02:15，~2.6M，留14天，N2自动镜像=异地化）
│   └── nas-recovery/                  灾备协作区（任务书/结果/runbook）
├── hermes-data/                    ← 🔴 核心，N3 周备异地（7树，周日04:00）
│   ├── knowledge/  projects/  memory/  scripts/  cron-live/  secrets/
│   ├── docker-config-export/          N6 容器配置快照（周日03:45→随N3异地）
│   ├── notion-mirror/                 N4 Notion全库镜像（每日02:30，3.5G）→随N3异地
│   └── state-db-backups/              N5 会话库小时快照（留24份，本地）
├── docker/                         ← 🟡→✅ 关键数据已入 D1 链
│   ├── vaultwarden/data/              🔴→✅ db.sqlite3 D1每日sqlite3快照（integrity ok）
│   ├── newapi/data/one-api.db         🔴→✅ D1每日sqlite3快照
│   ├── ZeroTier/                      🔴→✅ D1身份+networks.d入包（容器卷,非/var/lib）
│   ├── jellyfin/{config,cache}/       🟡 config未备（缓存不必,N6有inspect可重建）
│   └── iptv-api/ ...                  🟢 低价值未备（可重配）
├── Frp/frpc.toml                   🔴→✅ D1每日入包（3份toml）
├── photo/ 66G                      🔴⚠️ USB预案就绪待插盘（C7）
├── homes/ygx/
│   ├── Photos/ 69G                 🔴⚠️ 同上（相簿第二份，与photo不同内容）
│   ├── highlights/ 11G             🟢 可再生（survhl输出，源录像在volume2；D3批复不处理）
│   ├── ISO/ 15G                    🟢 可重下，不备
│   └── tools/ 187M                 🟡 survhl断点缓存（丢失=重跑当日集锦）
├── books/ 22G  music/ 91G          🟢 定版不备
├── claude-data/ 37M images/ 204M   🟢 低
├── @config_backup/ 51KB            ✅ D2证实: DSM配置自动备份已启用（每日13~23点随机时,synoconfbkp autobackup）
└── @database/pgsql 911M            DSM系统库（数据层,配置层由@config_backup覆盖）
/volume2/（1.8T，81%已用 1.4T ⚠️）
├── surveillance/ 200G              🟡 录像仅单卷（volume2 81%满，见R4）
└── media/ 867G                     🟢 可重下载
```

### ECS 侧

```
/root/
├── .openclaw/workspace/ 927M       🔴 ✅ E1每日tar(05项) + E2 GitHub(23:30)
├── .hermes/ 2.4G
│   ├── config.yaml/auth/.env/skills/cron   🔴 ✅ E1(09项)
│   ├── state.db default 55M        🔴 ✅ E1 v5.1新增(10b项,sqlite3一致性快照)
│   └── profiles/scheduler 76M      🔴 ✅ E1(10项,含其state.db)
├── .ssh/                           🔴 ✅ E1 v5.1新增(11b项,ssh.tar)
├── .acme.sh/                       🟡 ✅ E1 v5.1新增
├── .backup-creds.env               ✅ NAS本地有份（设计不随tar走frp链）
├── frp_0.60.0/ 44M                 🔴 ✅ E1(02项,frps/frpc+toml)
├── .nvm + hermes运行时 ~6G         🟢 可重装✅ O3 runbook有重建步骤
/opt/new-api/data 83M               🔴 ✅ E1(08项,sqlite3快照+credentials)
/etc/{sing-box,nginx,systemd×6,cron.d}  ✅ E1(01/07/11/11b项)
/opt/backups/hermes-config 558M     🟢 E3 GitHub拉取副本（可再生）
/var/lib/zerotier-one(NAS)          🔴❌ 见§3矩阵
```

## 3. MECE 映射矩阵（业务→资产→机制，全遍历无交叉遗漏）

**完整性判定原则**：每个 🔴 资产至少一条自动机制 + 一条异地副本；每个 🟡 至少一条机制。

| 业务资产 | 本地快照 | 异地副本 | 判定 |
|---|---|---|---|
| Hermes 配置/技能/知识 | N1 git(03:00) | GitHub ✅ | ✅ 双保险 |
| Hermes 会话库 | N5 小时快照(24份) | N3 周备(异地) + E1每日tar | ✅ |
| Hermes 记忆/项目/脚本 | N1(指针) | N3 周备异地 ✅ | ✅（git 不含内容，由 N3 兜底——双轨互补无重复）|
| Notion 全库 | N4 每日镜像 | N3 随包异地 ✅ | ✅ |
| ECS OpenClaw workspace | E1 每日 tar→NAS | E2 GitHub ✅ | ✅ |
| ECS Hermes 双 profile | E1 每日 tar(含 sqlite3 快照) | N2 镜像落地NAS ✅ | ✅ |
| ECS new-api/frps/sing-box/nginx | E1 每日 tar | N2 镜像 ✅ | ✅ |
| Docker 容器重建参数 | N6 inspect→N3异地 | — | ✅ 配置层 |
| **Vaultwarden 密码库** | ✅ D1 sqlite3快照(02:15,ok) | ✅ N2镜像异地 | ✅（v3发现→v4清零）|
| **NAS new-api one-api.db** | ✅ D1 sqlite3快照 | ✅ N2镜像异地 | ✅ |
| **frpc.toml（NAS）** | ✅ D1 入包(3份toml) | ✅ N2镜像异地 | ✅ |
| **ZeroTier 身份** | ✅ D1 入包(容器卷) | ✅ N2镜像异地 | ✅ |
| **DSM 系统配置** | ✅ @config_backup 每日自动（13~23点随机时）| ⚠️ 建议人工导出 dss 留异地一份 | ✅（v4证实已启用）|
| photo+Photos 135G | ❌ | ⚠️ USB 预案待盘 | 🟡 已批待执行 |
| 监控录像 200G | ❌ | ❌ | 🟡 单卷（安防证据，见§4-R4）|
| music/media/ISO/books | — | — | 🟢 定版不备（可重收集）✅ 无遗漏 |

**MECE 核验结论（v4）**：不重复 ✅（git 管配置文本 / N3 管数据内容 / N2 管 ECS 数据+critical，三轨边界清晰；唯一潜在重复是 ECS tar 里 hermes-config 与 GitHub 重叠——刻意冗余，属异构介质双保险，保留）。**遗漏 4 项 🔴 已全部清零**（v3 发现 vaultwarden/new-api/frpc/zerotier 零备份，v4 由 D1 链兜住并随 N2 自动异地化）。现存唯一未闭环：photo/Photos 135G（USB 预案待插盘）、监控录像单卷（D4 批复不处理）。

## 4. 风险清单（v4 状态）

| 级 | 项 | v4 状态 |
|---|---|---|
| ~~🔴 R1~~ | ~~4 个 NAS 业务资产零备份~~ | ✅ **已清零**（D1 nas-critical-backup.sh 上线，实弹验证 integrity ok）|
| 🟡 R2 | /volume2 81% 满（346G 剩）| 维持（D4 批复不处理；surveillance 轮转依赖 DSM 套件策略）|
| ~~🟡 R3~~ | ~~DSM 系统配置无导出~~ | ✅ **已澄清**（@config_backup 每日自动备份本就启用；建议人工导出 dss 留异地一份）|
| 🟡 R4 | 监控录像无第二副本 | 维持（D3 批复不处理）|
| 🟢 R5 | N2/E1 修复后首个生产夜 | 明晨 03:00 后核验（预期：critical-backup + ECS 15 项 tar 全部镜像到位）|

## 5. 备份体系架构图

```
                        ┌─────────────────────────────────────────┐
                        │              GitHub（真异地·文本类）      │
                        │  hermes-config(N1)  openclaw-config(E2)  │
                        └───────────▲──────────────────▲──────────┘
                                    │ 03:00 push       │ 23:30 sync
┌───────────────────────────────────┼──────────────────┼──────────────────────┐
│ NAS (Synology, /volume1)          │                  │                      │
│                                   │                  │                      │
│  /root/.hermes ──N1──► 卷侧bare库 ┘                  │                      │
│  /volume1/hermes-data/                               │                      │
│    ├── N5 小时快照（本地）                             │                      │
│    ├── N4 Notion镜像(每日02:30)                       │                      │
│    └── N3 周备tar(周日04:00,593M,留8周) ──PUT────────┼──────────────────┐   │
│       ▲(N6 docker-config 03:45 打包入内)             │                  │   │
│  /volume1/aliyun_backup/  ◄──E1 每日tar(02:00)──────┘                  │   │
│    ├── ★D1 critical-backup(02:15,vw/newapi/frp/zerotier,2.6M)          │   │
│    ▲ N2 每日镜像(03:00拉回,14天,tmp+HEAD校验,失败黄卡)                    │   │
│  [photo/Photos 135G ──C7──► USB外置盘（预案，待插盘）]                    │   │
└───────────┬───────────────────────────────────────────────────────────┼───┘
            │ frps隧道(5005回环,14条服务代理)                              │
┌───────────▼───────────────────────────────────────────────────────────┼───┐
│ ECS (阿里云 47.119.177.194)                                            │   │
│  nas_backup.sh v5.1(02:00,15项,65M) ──WebDAV PUT──────────────────────►┘   │
│     含: workspace/hermes双profile(含default state.db!)/new-api DB/        │
│          frps/sing-box/nginx/6unit/.ssh/acme/cron.d/digest清单             │
│  E3 GitHub拉取副本(03:40全量+05:00 sparse) ◄──GitHub                       │
│  E4 恢复runbook(118行,双落点)                                              │
└────────────────────────────────────────────────────────────────────────────┘
```

## 6. 每日时序图（备份链 24h 视角）

```
02:00  ECS  nas_backup v5.1: 15项tar 65M → WebDAV→NAS ──失败推飞书红卡
02:15  NAS  ★D1 critical-backup: vw/newapi db快照+frp+zerotier → server-backup/critical-backup/
02:30  NAS  Notion 全库镜像 → hermes-data/notion-mirror
03:00  NAS  N1 git push /root/.hermes → bare库 → GitHub
03:00  NAS  N2 拉取镜像(server-backup全树含critical-backup,14天窗口,tmp+HEAD校验,失败黄卡)
03:40  ECS  E3a GitHub 全量拉取 → /opt/backups(558M副本)
03:45  NAS  N6 docker inspect 全容器导出(留4份)
04:00  NAS  [周日] N3 hermes-data 7树tar 593M → WebDAV 留8周
05:00  ECS  E3b GitHub sparse拉取 → /root/hermes-config
09:00-22:00  Hermes 业务(日反思/周复盘/健康巡检等,数据持续写入)
23:30  ECS  E2 workspace → GitHub openclaw-config
每小时 NAS  N5 state.db 快照滚动(留24)
```

## 7. 决策项（v4 已全部关闭）

| # | 项 | 批复 | 结果 |
|---|---|---|---|
| D1 | 补 4 项零备份资产 | 同意 | ✅ nas-critical-backup.sh 上线，02:15 cron，实弹全绿（integrity ok），随 N2 自动异地化 |
| D2 | DSM Config Backup | 同意+步骤 | ✅ 实查证实**早已启用**（每日 13~23 点自动）；剩人工动作：控制面板→更新和还原→配置备份→导出 .dss 存异地一份 |
| D3 | highlights 随包异地 | 不处理 | 关闭 |
| D4 | volume2 容量预警 | 不处理 | 关闭 |
| — | photo/Photos→USB | 已批 | ⏳ 待插盘（photo-usb-sync.sh 预案就绪）|
| — | OSS 异地化 | 先不执行 | ⏳ 待开户后重启 |
| — | 复审 A1-A4+C6 | 全执行 | ✅ N2 v5.2（weekly排除/tmp-rename/HEAD校验/14天窗口）实弹 byte 级一致 |

---
*v1→v4 演进：v3 业务视角复检发现 4 项漏网 → v4 D1/D2 清零关闭。产出：NAS 小群 📨 2026-11-10。数据来源：本机实测 + ECS 协作区双回写（nas-audit-ecs-result / nas-ecs-fix-result-20261110.md）。*
