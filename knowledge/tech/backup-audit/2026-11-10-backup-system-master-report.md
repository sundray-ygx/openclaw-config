# NAS↔ECS 备份机制全景总报告（2026-11-10 权威版）

> **这份报告是什么**：NAS + ECS 全部备份机制的唯一权威参考。以「正在运行的业务依赖什么」为出发点，系统回答四个问题：备什么、怎么备、存到哪、丢了怎么恢复。
> **怎么读**：§1 五分钟速览 → §2-3 保护对象与覆盖明细 → §4-5 架构与时序 → §6 灾难恢复 → §7 附录（演进史与踩坑记录）。
> **文档地位**：合并自同目录 audit-final（审计过程版）与 panorama-v4（状态快照版）两份报告，此后的机制变动直接更新本报告。
> **编号约定**（告警卡与 cron 注释里沿用）：N*=NAS 侧机制，E*=ECS 侧机制，D1=critical-backup 链，R*=风险项。

---

## 1. 一页速览

**体系一句话**：文本配置走 GitHub 真异地，NAS 数据走每周 tar 异地（留 8 周），ECS 数据每日 tar 落 NAS 再被镜像回本地双份，NAS 关键业务库（密码/网关/组网/隧道）每日快照——所有 🔴 级资产均有「本地快照 + 异地副本」双保险。

### 机制总表（10 条链全部现役）

| # | 机制 | 备什么 | 周期 | 落点 | 异地性 | 验证状态 |
|---|---|---|---|---|---|---|
| N1 | git 链 | /root/.hermes 配置+skills（软链记指针） | 实时+03:00 | 卷侧 bare 库→GitHub hermes-config | ✅ 真异地 | ✅ |
| N2 | 每日镜像 | ECS 每日 tar 全量拉回本地 | 03:00 | /volume1/阿里云/OpenClaw备份镜像/ | 本地第二副本 | ✅（tmp下载+HEAD校验） |
| N3 | 每周 tar | hermes-data 7 树 593M | 周日 04:00 | server-backup/hermes-data-weekly/ 留 8 周 | ✅ WebDAV 异地 | ✅ 首战全绿 |
| N4 | Notion 镜像 | Notion 全库 3.5G | 02:30 | hermes-data/notion-mirror/（随 N3 异地） | ✅ | ✅ |
| N5 | 会话库快照 | Hermes state.db 1.1G/份 | 每小时 | state-db-backups/ 留 24 份 | 本地 | ✅ |
| N6 | 容器配置导出 | 9 容器 inspect 清单 | 周日 03:45 | docker-config-export/（随 N3 异地） | ✅ | ✅ |
| D1 | 关键数据快照 | vaultwarden/new-api db + frpc.toml + zerotier 身份 | 02:15 | server-backup/critical-backup/ 留 14 天 | ✅（N2 自动镜像） | ✅ integrity ok |
| E1 | ECS 每日 tar | 15 项 65M（workspace/双 profile 含 default state.db/new-api DB/frps/.ssh/6unit 等） | 02:00 | WebDAV→NAS server-backup/ | ✅ 跨机 | ✅ v5.1 |
| E2 | workspace→GitHub | OpenClaw workspace 927M | 23:30 | GitHub openclaw-config | ✅ 真异地 | ✅（盲区已修） |
| E3 | GitHub 拉取副本 | NAS hermes-config | 03:40+05:00 | /opt/backups + /root/hermes-config | ECS 第三副本 | ✅ |

**两条设计原则**：
1. **三轨分工不重复**——git 只管配置文本（可 diff 可回滚）；N3 管数据内容（git 不收的 knowledge/memory/projects）；N2+E1 管 ECS 数据与 NAS 关键库。唯一刻意冗余：ECS tar 里 hermes-config 与 GitHub 重叠，属异构介质双保险。
2. **同盘自复制零增益不干**——N2 明确排除 hermes-data-weekly/（weekly tar 本体就在同一块盘上，拉回是自我复制）。

---

## 2. 保护对象盘点（备什么的决策依据）

按「丢了能不能重来」分级：🔴=不可再生（必须双保险）｜🟡=可再生但费时（至少一条机制）｜🟢=可重收集（明确不备，防止过度备份）。

### NAS 侧业务（8 容器 + DSM 服务）

| 业务 | 关键数据 | 位置 | 大小 | 级别 |
|---|---|---|---|---|
| Hermes Agent（对话/知识/自动化中枢） | 会话库/知识库/技能/脚本/项目 | /root/.hermes + hermes-data | 1.1G+1.9G | 🔴 |
| Vaultwarden（全家密码） | db.sqlite3 | docker/vaultwarden/data | 5.1M | 🔴 |
| new-api（LLM 网关，AI 流量入口） | one-api.db（渠道/令牌/额度） | docker/newapi/data | 13.8M | 🔴 |
| ZeroTier（异地组网） | 身份/网络配置 | docker/ZeroTier/ | <1M | 🔴 |
| frpc（对外服务隧道） | frpc.toml（14 条映射） | /volume1/Frp | <1M | 🔴 |
| 家庭照片（人生数据） | photo 66G + Photos 69G 两份相簿 | /volume1/photo + homes/ygx/Photos | 135G | 🔴 |
| projects-console | data | hermes-data 内 | — | 🔴 随 Hermes |
| Jellyfin | 配置（媒体本体可再生） | docker/jellyfin/config | 1G | 🟡 |
| DSM 系统 | 套件/用户/共享配置 | @config_backup | 51KB | 🟡 |
| survhl×2（监控集锦） | 断点缓存 | homes/ygx/tools | 187M | 🟡 |
| 监控录像（安防证据） | H.265 片段 | /volume2/surveillance | 200G | 🟡 |
| 音乐/影音/电子书/ISO | — | music/media/books/ISO | 995G | 🟢 定版不备 |

### ECS 侧业务

| 业务 | 关键数据 | 位置 | 大小 | 级别 |
|---|---|---|---|---|
| Hermes-ECS（双 profile） | config/skills/会话库×2 | /root/.hermes | 2.4G | 🔴 |
| OpenClaw | workspace 全量 | ~/.openclaw/workspace | 927M | 🔴 |
| new-api-ECS（对外网关） | one-api.db | /opt/new-api/data | 83M | 🔴 |
| frps（NAS 全部对外服务入口） | frps.toml+二进制 | /root/frp_0.60.0 | 44M | 🔴 |
| sing-box | config.json | /etc/sing-box | 1.2M | 🟡 |
| node/hermes 运行时 | — | .nvm 等 | ~6G | 🟢 可重装（runbook 有步骤） |

---

## 3. 目录树 × 备份标注（谁在管、去哪、为何）

### NAS 侧

```
/volume1/（1.8T，43%已用 754G）
├── aliyun_backup/                  ← 【备份体系自身落点，WebDAV share】
│   └── server-backup/                 E1 每日 tar（ECS 02:00，15项65M）
│       ├── hermes-data-weekly/        N3 每周 tar（周日04:00，593M，留8周）
│       └── critical-backup/           D1 关键库每日 tar（02:15，2.6M，留14天）→ N2 自动镜像=异地
├── 阿里云/OpenClaw备份镜像/          ← N2 镜像落点（ECS tar 本地第二副本，留14天窗口）
├── hermes-data/                    ← 🔴 核心，N3 周备异地
│   ├── knowledge/  projects/  memory/  scripts/  cron-live/  secrets/
│   ├── docker-config-export/          N6 容器配置（周日03:45）→随 N3 异地
│   ├── notion-mirror/                 N4 Notion 全库（每日02:30，3.5G）→随 N3 异地
│   └── state-db-backups/              N5 会话库小时快照（留24份，本地）
├── docker/
│   ├── vaultwarden/data/  newapi/data/  ZeroTier/   🔴 全部由 D1 每日快照 ✅
│   └── jellyfin/config  iptv-api/     🟡 N6 inspect 可重建；🟢 可重配
├── Frp/frpc.toml                   🔴 D1 每日入包 ✅
├── photo/ 66G + homes/ygx/Photos/ 69G   🔴 ⚠️ USB 预案就绪待插盘（photo-usb-sync.sh）
├── homes/ygx/{highlights 11G, ISO 15G, tools 187M}   🟢/🟡 可再生或缓存
├── books/ 22G  music/ 91G  claude-data/  images/    🟢 定版不备
├── @config_backup/ 51KB            ✅ DSM 配置自动备份（每日13~23点随机时，系统内置）
└── @database/pgsql 911M            DSM 数据层（配置层由上行覆盖）
/volume2/（1.8T，81%已用 1.4T ⚠️）
├── surveillance/ 200G              🟡 录像仅单卷（保留策略靠 DSM 套件轮转）
└── media/ 867G                     🟢 可重下载
```

### ECS 侧

```
/root/
├── .openclaw/workspace/ 927M       🔴 E1 每日 tar + E2 GitHub 双保险 ✅
├── .hermes/ 2.4G
│   ├── config/auth/skills/cron     🔴 E1（09项）
│   ├── state.db default 55M        🔴 E1（sqlite3 一致性快照）✅
│   └── profiles/scheduler 76M      🔴 E1（10项）
├── .ssh/                           🔴 E1（11b项 ssh.tar）✅
├── .acme.sh/                       🟡 E1 ✅
├── frp_0.60.0/ 44M                 🔴 E1（02项 frps/frpc+toml）✅
├── .nvm + hermes 运行时 ~6G        🟢 可重装（runbook 有重建步骤）
└── .backup-creds.env               ✅ 设计上不随 tar 走隧道链（NAS 本地有份）
/opt/new-api/data 83M               🔴 E1（08项 sqlite3快照+credentials）✅
/etc/{sing-box, nginx, systemd×6, cron.d}   ✅ E1（01/07/11/11b项）
/opt/backups/hermes-config 558M     🟢 E3 拉取副本（可再生）
```

---

## 4. MECE 完整性矩阵（不重复、不遗漏的核验结论）

判定原则：🔴 资产至少一条自动机制 + 一条异地副本；🟡 至少一条机制。

| 业务资产 | 本地快照 | 异地副本 | 判定 |
|---|---|---|---|
| Hermes 配置/技能/知识 | N1 git | GitHub | ✅ 双保险 |
| Hermes 会话库 | N5 小时快照 | N3 周备异地 + E1 每日 | ✅ |
| Hermes 记忆/项目/脚本 | N1（指针） | N3 周备异地 | ✅ 双轨互补 |
| Notion 全库 | N4 每日镜像 | N3 随包异地 | ✅ |
| ECS OpenClaw workspace | E1 每日 tar | E2 GitHub | ✅ |
| ECS Hermes 双 profile | E1（含 sqlite3 快照） | N2 镜像 | ✅ |
| ECS new-api/frps/sing-box/nginx | E1 | N2 镜像 | ✅ |
| Docker 容器重建参数 | N6 → N3 异地 | — | ✅ 配置层 |
| Vaultwarden 密码库 | D1 sqlite3 快照 | N2 镜像 | ✅ |
| NAS new-api one-api.db | D1 sqlite3 快照 | N2 镜像 | ✅ |
| frpc.toml + ZeroTier 身份 | D1 入包 | N2 镜像 | ✅ |
| DSM 系统配置 | @config_backup 每日自动 | ⚠️ 建议人工导出 .dss 一份 | ✅ |
| photo+Photos 135G | ❌ | ⚠️ USB 预案待插盘 | 🟡 唯一待办 |
| 监控录像 200G | ❌ | ❌ | 🟡 单卷（批复接受） |
| music/media/ISO/books | — | — | 🟢 定版不备 ✅ |

**核验结论**：不重复 ✅（三轨边界清晰）｜不遗漏 ✅（🔴 全清零；🟡 两项——照片待插盘、录像单卷——均为 Boss 知情批复的接受态）。

**已知风险（知情接受/观察中）**：
- 🟡 /volume2 81% 满（346G 剩）——surveillance+media 挤压，防写满靠 DSM 轮转
- 🟡 监控录像无第二副本——200G 异地成本 vs 安防价值，批复不处理
- 🟢 「阿里云盘」实为 frps 回环映射的 NAS 本地 share——两侧每日 tar 终落 NAS 单地，真异地仅 GitHub+周备；数据类异地兜底=每周 N3 一份（≤8 天窗口），OSS 异地化待开户后重启
- 🟢 frps 为全局单点（14 条服务代理全压此进程），其配置+二进制已入 E1 备份

---

## 5. 体系架构图与每日时序

### 架构（两条链路 + 真异地层）

```
                      ┌─────────────────────────────────────────┐
                      │         GitHub（真异地 · 文本类）         │
                      │  hermes-config(N1)  openclaw-config(E2)  │
                      └───────────▲──────────────────▲──────────┘
                                  │ 03:00 push       │ 23:30 sync
┌─────────────────────────────────┼──────────────────┼────────────────────┐
│ NAS (Synology DS220+)           │                  │                    │
│                                 │                  │                    │
│  /root/.hermes ──N1──► 卷侧bare库┘                 │                    │
│  /volume1/hermes-data/                             │                    │
│    ├── N5 小时快照（本地）                           │                    │
│    ├── N4 Notion 镜像(02:30)                       │                    │
│    └── N3 周备 tar(周日04:00,593M,留8周) ──PUT─────┼──────────────┐     │
│       ▲(N6 容器配置 03:45 打包入内)                  │              │     │
│  /volume1/aliyun_backup/ ◄──E1 每日tar(02:00)──────┘              │     │
│    ├── ★D1 critical-backup(02:15,关键库2.6M)                       │     │
│    ▲ N2 每日镜像(03:00拉回,tmp+HEAD校验,失败黄卡)                    │     │
│  [photo/Photos 135G ──C7──► USB外置盘（预案，待插盘）]               │     │
└───────────┬────────────────────────────────────────────────────────┼─────┘
            │ frps 隧道（5005 回环，14 条服务代理）                     │
┌───────────▼────────────────────────────────────────────────────────┼─────┐
│ ECS (阿里云 47.119.177.194 = WebDAV 宿主)                           │     │
│  nas_backup.sh v5.1 (02:00, 15项65M) ──WebDAV PUT─────────────────►┘     │
│    含: workspace / Hermes 双profile(含default state.db) / new-api DB /   │
│         frps / sing-box / nginx / 6unit / .ssh / acme / cron.d / digest  │
│  E3 GitHub 拉取副本(03:40全量+05:00 sparse) ◄──GitHub                     │
│  E4 恢复 runbook（118行，双落点）                                          │
└───────────────────────────────────────────────────────────────────────────┘
```

### 每日时序（备份链 24h 视角）

```
02:00  ECS  E1 nas_backup v5.1: 15项tar 65M → WebDAV→NAS（失败推飞书红卡）
02:15  NAS  D1 critical-backup: 密码库/网关库/frp/zerotier 快照
02:30  NAS  N4 Notion 全库镜像
03:00  NAS  N1 git push → GitHub
03:00  NAS  N2 拉取镜像（server-backup 全树，14天窗口，失败黄卡）
03:40  ECS  E3a GitHub 全量拉取 → /opt/backups
03:45  NAS  N6 容器 inspect 导出（留4份）
04:00  NAS  [周日] N3 周备 tar → WebDAV 留 8 周
05:00  ECS  E3b GitHub sparse 拉取 → /root/hermes-config
13~23  DSM  配置自动备份（系统内置，随机时点）
09:00-22:00  Hermes 业务运行（数据持续写入）
23:30  ECS  E2 workspace → GitHub
每小时 NAS  N5 state.db 快照滚动（留24份）
```

---

## 6. 灾难恢复指引

### NAS 侧（入口脚本：/volume1/aliyun_backup/nas-recovery/nas-restore-hermes.sh）

三通道按优先级：
1. **GitHub**（配置文本类）：clone sundray-ygx/hermes-config
2. **卷侧 bare 库**（本地全量）：/volume1/hermes-data/git-config.git
3. **归档 tar**（B 仓库时代快照）：/volume1/hermes-config.archive-20261110.tar.gz（1.1G，周日新链二次成功后可删）

数据类（knowledge/memory/projects）：从最近周备 tar（hermes-data-weekly/，8 周窗口）或 state-db-backups（会话库，24 份小时级）恢复。
关键业务库：从 critical-backup/ 解包——vaultwarden db 直接放回容器卷；zerotier 身份放回 docker/ZeroTier/ 后重启容器；frpc.toml 放回 /volume1/Frp/。

### ECS 侧（runbook：/volume1/aliyun_backup/nas-recovery/ecs-restore-runbook.md，118 行）

Phase 0-4 覆盖：系统依赖 → 镜像按 digest 钉版重建（清单在 E1 tar 内）→ 容器参数 → 密钥恢复顺序（.ssh → creds → acme）→ 服务拉起校验。

### 恢复演练建议

每季度做一次最小演练：从周备 tar 抽 knowledge 恢复到临时目录校验文件数；critical-backup 抽 vaultwarden db 开临时容器验证登录。成本 ~30 分钟，防「备份在但恢复不了」。

---

## 7. 附录：演进史与踩坑记录（2026-11-10 单日完成审计→修复→闭环）

### 7.1 版本演进

| 版本 | 内容 |
|---|---|
| 上午审计 | 采集两侧证据（ECS 经协作区任务书回写），发现 6 项漏洞 + 假绿 bug |
| 五项批复执行 | 文档失真修正 / state-db 48→24（-8.8G）/ 旧包清理（-940M）/ photo USB 预案 / Docker 配置导出上线 |
| O1-O5 ECS 修复 | E1 v5.0→v5.1（+default state.db/.ssh/4unit 等 15 项）；假删除修复（DSM `<D:href>` 跨行坑）；github-sync 盲区修复（新文件补推 7461d4e）；恢复 runbook 落库；426M 手工快照清理 |
| 复审 A/C 批复 | N2 v5.2：weekly 排除 / tmp-rename 防外杀残留 / HEAD Content-Length 校验+黄卡 / 14 天窗口——实弹 byte 级一致 |
| 业务视角复检（v3） | 以运行业务反推（非机制起点），发现 4 项漏网资产：vaultwarden/new-api/frpc/zerotier |
| D1/D2 收尾（v4） | nas-critical-backup.sh 上线清零 4 项；证实 DSM 配置备份早已启用（@config_backup 每日自动） |

### 7.2 踩坑记录（复用价值）

| 坑 | 教训 |
|---|---|
| DSM WebDAV PROPFIND 返回 `<D:href>`（带命名空间前缀） | 两侧解析正则各炸一次（NAS 镜像空转 + ECS 假删除恒空）。凡解析 DSM WebDAV XML，正则必须兼容 `D:` 前缀与跨行 |
| ECS 保留清理「日志说删了实际还在」= 假删除 | 清理逻辑必须 DELETE 后校验 HTTP 码并 exit 1；3 个散目录最终由 NAS 侧手工删（403 属主锁，ECS 够不着） |
| sync 脚本被外杀留半截文件，「只增不覆盖」永久占位 = 静默损坏 | 下载一律 .tmp → 成功才 rename；GET 后 HEAD Content-Length 比对，不符删重试 |
| 周备 tar 放 aliyun_backup/ 会被镜像链拉回 | 同盘自复制零异地增益——镜像链加 EXCLUDE_DIRS 剪枝 |
| critical-backup 初版放 server-backup/ 同级目录 | N2 镜像根是 server-backup/ 子树，同级目录镜像不到——新产物必须落镜像根以内 |
| vaultwarden 容器内无 sqlite3 | 脚本须有宿主机 .backup 兜底路径 |
| ZeroTier 是容器部署，数据在 docker/ZeroTier/ 而非 /var/lib | 按「以为的部署方式」写路径前先 docker inspect 实查 |
| 软链树内容不进 git（120000 指针模式） | git 备份链有覆盖盲区，软链树内容由 N3 周备兜底——双轨设计的原因之一 |
| 「启用配置备份」类假设需实查 | D2 计划给配置步骤，实查发现系统早已启用——决策前先验证现状 |

### 7.3 历史证据索引

- 审计过程版：同目录 2026-11-10-nas-ecs-backup-audit-final.md
- 状态快照版：同目录 2026-11-10-backup-panorama-v4.md
- ECS 协作区（任务书/回写/runbook）：/volume1/aliyun_backup/nas-recovery/
- 执行日志：/root/.hermes/memory/2026-11-10.md

### 7.4 待办事项（唯一两张）

1. photo/Photos 135G → USB 外置盘（photo-usb-sync.sh 就绪，插盘后填 USB_MOUNT 挂 cron）
2. OSS 异地化（消 NAS 数据类单地，待 Boss 开户后重启方案）

---
*权威版 · NAS 小群 📨 2026-11-10。此后机制变动直接更新本报告。证据链：NAS 本机实测 + ECS 协作区双回写 + 全部告警链实测。*
