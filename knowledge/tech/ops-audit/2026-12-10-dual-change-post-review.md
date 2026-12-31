# 双变更后系统性复盘巡检报告

> 2026-12-10 · 触发：volume1 磁盘故障（12-05）+ Hermes v1.0.0 切换（12-09）双变更后的全面体检
> 性质：只读巡检，无任何变更动作。所有修改项均列决策清单待批复。
> 结论速览：**双变更主体修复已验证生效**；发现 5 项待决策问题（含 1 项潜伏 6 天的网关断供）+ 12 项正常确认 + 7 项观察项。

---

## 一、执行摘要

| 变更 | 修复方案执行验证 | 残留 |
|---|---|---|
| volume1 磁盘故障 | ✅ 抢救迁移 203G 完成；快照白名单制生效（媒体类断供）；RESCUE 409G 已清；volume1 恢复 rw（36%）；6 核心链已迁 /volume2/hermes-data；今晨重启验证通过（uptime 2h54m 计划内） | ❗3 个 node 进程仍跑旧路径（node-runtime 未迁）；30G 旧库待清；退役方案 B1/B2/B3 待批 |
| Hermes v1.0.0 | ✅ 本体 1.7G 已落 volume2；gateway 正常运行；27/30 cron 任务正常；飞书通道昨晚实弹通过（日反思蓝卡） | ❗今晨 3 个 no_agent 任务重启窗口瞬断失败（现已自愈，--dry-run 实弹 rc=0）；GLM 网关渠道断供 ≥6 天；失败告警只投 local 不达飞书 |

**一句话**：两个变更的"主干修复"都站住了，但边缘各有一批牵连项——磁盘侧是"退役前的引用残留"，v1.0.0 侧是"静默失败告警盲区 + GLM 渠道断供"。

---

## 二、系统资源巡检（12-10 10:48 快照）

| 指标 | 读数 | 判读 |
|---|---|---|
| uptime | 2h54m（今晨计划内重启验证） | ✅ |
| CPU load | 2.89 总 / **IO 2.56** / CPU 0.32（2核） | 🟡 IO wait 高：dockerd 写 2.2G + 监控写入（日增~50G）为主，属量级正常；迁卷后复测 |
| 内存 | available 2.1G / 5.6G，swap 369M(zram) | ✅ |
| volume1 | 631G/1.8T（36%），rw 正常 | ✅（故障盘承压中，退役方案推进=解） |
| volume2 | 717G/1.8T（41%），余量 1.1T | ✅ |
| 根分区 | 5.0G/7.9G（65%） | 🟡 观察项 |
| btrfs 错误计数 | 两卷 corruption=0；volume1 read_io_errs=1 | ✅（1 次读错为 12-05 故障期余波，持续监控） |

**盘体健康（关键复核）**：
- volume2 载体 sata1 `Z8LSZ2NJ`：Reallocated/Pending/Uncorrectable 全 0，High_Fly=55，温度 32°C —— **唯一数据根所在盘干净** ✅
- volume1 载体 sata2 `Z8LSZ3LT`：High_Fly_Writes RAW=2573/WORST=1 —— 即 12-05 评估判定故障盘（内核日志 UNC+set faulty 铁证），**未换盘继续服役**。退役方案 vol1→vol2 方向经此复核确认正确。

---

## 三、服务运行层巡检

### 3.1 Docker 容器（18 个）

**在线 10 个（重启后全部自愈拉起）** ✅：
qbittorrent / movieclaw(healthy) / fc-api / calibre-web / new-api / projects-console / projects-console-api / newapi-bridge / vaultwarden(healthy) / sing-box

**Exited 8 个**：
| 容器 | 状态 | 判读 |
|---|---|---|
| survhl | Exited(0) 5天 | ✅ 监控集锦一次性容器正常收尾（对应 cron 23:35 ok） |
| uptime-kuma | Exited(0) 2周 | ❗heartbeat 每分钟空转至今（决策点 4） |
| xiaomusic/siyuan/stirling-pdf/jellyfin/iptv-api | Exited 2-3周 | ✅ 低配优化"用再启"批次，符合预期 |
| hermes-studio | Exited(0) 4周 | 🟡 长期未用，可纳入退役清理决策 |

**docker 磁盘**：Images 23.2G（可回收 7.3G）/ Build Cache 2.7G（全可回收）/ 容器层 1G（97% 可回收）→ **合计约 11G 冗余可回收**。

### 3.2 核心链路
- gateway（v1.0.0，pid 10129）：✅ 运行正常
- WebDAV（5005）：✅ 已恢复（LISTEN + 4 httpd；12-05 故障已修复）
- frpc / sing-box / new-api 容器：✅ 在线
- DSM 计划任务：id=1 DSM自动更新（周一）/ id=2 安全顾问（周三）✅

---

## 四、定时任务巡检（系统层）

### /etc/crontab（15 行）+ /etc/cron.d（6 文件）脚本存在性核对

**100% 存在**（唯一 MISSING 为注释行，无害）。分项：

| 任务 | 状态 | 实弹证据 |
|---|---|---|
| git push（03:00） | ✅ | 今晨成功：291 新增 54 修改 |
| sync-aliyun mirror（03:00） | ✅ | 今晨成功：下载 5 失败 0 |
| nas-critical-backup（02:15） | ✅ 跑通 / ❗双注册 | 今晨 OK 回归 volume1 路径；**crontab+cron.d 同分钟双触发、脚本无 flock、写同一 tar 文件=并发损坏风险** |
| weekly tar→WebDAV（周日04:00） | ❗上周失败 | 12-06 双端点不可达（卷故障余波）；WebDAV 现已恢复，**12-13 待实弹验证** |
| 勒索快照白名单（每6h） | ✅ | 10 共享均在拍（最新今晨 06:00），媒体类断供生效 |
| dockerd-keepalive（每5min） | ✅ | 12-08 修复案落位，日志路径 /volume2/docker/logs（正常静默） |
| recycle_purge / surveillance_rotate（03:40/03:50） | ✅ | 12-07 治理落位 |
| disk_safety_valve / newapi-failover-probe / syslogd_silence_probe / notion_mcp_refresh | ✅ | 各就位 |
| **frpc-kuma-heartbeat（每分钟）** | ❗空转 | kuma 容器停 2 周，心跳推送继续（>/dev/null 吞错）= 方案书决策点 4 |
| **openclaw-tasks（cron.d 3行）** | ❗退役牵连 | 脚本全在 /volume1/@openclaw——**volume1 清空即灭**，迁移/停用需纳入 B 批次 |

---

## 五、Hermes 巡检（v1.0.0）

### 5.1 cron 30 任务全景

**27 正常** ✅（日反思/日安排滚动/周计划/周复盘系列/月度系列/季年待触发/租金双线/健康巡检/监控集锦/state-db 快照/新枝导入/MovieClaw/财务检查/Notion镜像已退役-off）

**异常 3+3**：
| 任务 | 时间 | 错误 | 判读 |
|---|---|---|---|
| 早报 morning-briefing | 今晨 08:00 | venv interpreter missing | ❗→✅ **重启窗口瞬断，--dry-run 实弹已验证自愈**（明早 08:00 复核） |
| GitHub热榜日报 | 今晨 08:00 | 同上 | 同上 |
| AI副业宝典 | 今晨 08:30 | 同上 | 同上 |
| newapi/GLM网关巡检 | 12-09 21:41 | glm-5.3-flash No available channel | ❗**诚实告警，反映真实故障（见 5.2）** |
| 周复盘首发/微信资讯/周报归集 | 12-04 | HTTP 429 5h 限额 | 🟡 历史失败；**明晚（12-11 周五）三任务再触发，若额度紧张可能复现** |

### 5.2 GLM 网关渠道断供（潜伏 ≥6 天，今日巡检首次拉出）

- new-api 渠道 id=1 `GLM-Coding`（glm-5.3-flash 唯一通道，priority 30）：**status=3 AUTO-DISABLED**，abilities enabled=0
- glm-5.3-flash 经网关的成功消费记录**停在 12-04 23:43**，至今 6 天无流量
- `AutomaticEnableChannelEnabled=true` 但自动恢复未成功 → **上游 GLM 通道真实故障**（key/余额/端点待查）
- 影响面：Boss/小群日常会话走 zai 直连**无感**；受影响=依赖 new-api glm 通道的调用方 + GLM 网关巡检 cron 每晚报红
- 另核：今晨 errors.log 10:47 本会话曾走 new-api 503（attempt 2/3 后恢复）

### 5.3 gateway 稳定性

- tui_gateway_crash.log：12-09 多次整点+10分 websocket 1006 断连（均 1 分钟内自动 attach recover）+ 4 次 write EIO（卷 ro 期余波）；**12-10 重启后零新增**。观察一周。
- 飞书通道：昨晚日反思四分区卡推送成功（om_x100b7ea2387...）✅；今晚 22:00 日反思为下一实弹验证点
- 今晨 09:01 一次 feishu_send_card.py 参数用法错（MovieClaw 任务内，任务最终 ok）🟡 观察

### 5.4 告警盲区（新发现）

今晨 3 任务失败**全部只投递 local TUI**，飞书零感知——Boss 无感。根因：no_agent 任务失败走调度器兜底投递（local），不产生飞书卡。恰逢 v1.0.0+迁移窗口，**最需要告警的时刻告警不可达**。

---

## 六、数据存储与备份摸底

### 6.1 存储全景

| 卷 | 占用 | 构成 |
|---|---|---|
| volume1（故障盘） | 631G | @docker 304G + 监控 images 184G(日增50G) + homes 152G + music 91G + photo 66G + books 36G + **hermes-data 旧库 30G** + aliyun_backup ~10G |
| volume2（健康盘） | 717G | hermes 全链 ~4.3G（本体1.7G+tools1.9G+knowledge683M+memory27M+scripts）+ 大媒体类迁入数据 |

### 6.2 冗余清单（候选清理，均待批）

| # | 项 | 体量 | 性质 |
|---|---|---|---|
| R1 | /volume1/hermes-data 旧库 | 30G | 含旧版本×5（v0.19~v0.23，计 6.75G）+ backups + **node-runtime（有 3 个活进程引用，不可直接删）** |
| R2 | docker 可回收层 | ~11G | images 7.3G + build cache 2.7G + 旧容器层 1G |
| R3 | /volume2/rescue-*.txt/log ×6 | <1M | 12-05 取证诊断残留 |
| R4 | volume2/@sharesnap 媒体类空壳 ×4 | 0 | DSM 元数据，无害保留 |
| R5 | hermes-studio 容器+镜像 | ~1G | 停用 4 周 |

### 6.3 备份链终态核验

| 链 | 频率 | 今验 | 终态 |
|---|---|---|---|
| git push（文本配置→GitHub 真异地） | 03:00 日 | ✅ | 健康 |
| daily mirror pull（ECS→NAS） | 03:00 日 | ✅ 下载5失败0 | 健康 |
| critical-backup（容器业务 4 资产） | 02:15 日 | ✅ 12-09/10 OK | 健康（双注册待修） |
| weekly tar→WebDAV | 周日 04:00 | ❗12-06 失败 | WebDAV 服务已恢复，**12-13 复跑=唯一验证点** |
| state-db 快照 | 每小时 | ✅ 11:00 ok | 健康 |
| DSM config backup | 日 | ✅（synoconfbkp） | 健康 |
| photo→USB | — | prepared 未启用 | 待盘（维持） |

### 6.4 v1.0.0/迁移交叉牵连项（本次新发现）

1. **node-runtime 未迁**（/volume1/hermes-data/node-runtime）：3 个活进程依赖——rea mcp（pid 14893）、firecrawl-mcp wrapper（pid 27322）、某 src/index.js（pid 20957，今晨 04:00 曾 SIGBUS coredump 一次）。**volume1 清空 = 三个服务死**。退役 B 批次必须先补迁。
2. **openclaw-tasks cron.d 3 行**脚本在 /volume1/@openclaw：同上牵连。
3. 今晨 04:00 node SIGBUS coredump（/volume1/hermes-data/node-runtime/v24.22.2）——旧卷 IO 余波佐证迁移必要性。
4. 白名单快照落卷跟随共享走（homes/photo 等在 volume1）→ 迁移后自动落 volume2，脚本无需改，**迁移次日需验证快照恢复**。

---

## 七、优化方案分档（待 Boss 批复）

### A 档：低风险小动作（批准后立即执行）

| # | 动作 | 理由 | 回滚 |
|---|---|---|---|
| A1 | 删除 /etc/cron.d/nas-critical-backup 重复行（保留 /etc/crontab 正本） | 消除 02:15 双实例并发写同一 tar 的损坏风险 | 备份后删除，可随时恢复 |
| A2 | 清理 /volume2/rescue-*.txt/log ×6 | 12-05 取证残留，案卷已归档 knowledge | 无（已有结论沉淀） |

### B 档：需方案细化/外部信息（批准方向后执行）

| # | 动作 | 说明 |
|---|---|---|
| B1 | GLM 渠道修复 | 需 Boss 提供上游 key 状态/余额信息，或决策"等待自动恢复+巡检观察" |
| B2 | node-runtime 补迁 volume2 + 3 处引用改路径 | 退役前置必做项（约 30 分钟窗口，服务短暂重启） |
| B3 | 周备 12-13 实弹验证 | 次日核验 WebDAV 远端产物+字节比对；亦可批准提前手动触发一次 |
| B4 | no_agent 失败告警补飞书链路 | 方案：调度层失败钩子统一推红卡（一次改造覆盖全部 no_agent 任务，免逐脚本改） |
| B5 | 退役方案书增补 | 将 node-runtime、openclaw-tasks cron、critical-backup OUT 路径、sync-aliyun 源、快照迁移验证 5 项并入 B1/B2/B3 批次清单 |

### C 档：不动/持续观察

- docker 冗余 ~11G：**建议并入 B3 退役批次一起清**（届时容器全停窗口顺手做，免二次停机）——如 Boss 希望提前回收可移入 A 档
- 4 个低配优化 Exited 容器：用再启原则维持
- kuma heartbeat：维持方案书决策点 4（启容器 or 停心跳行）
- gateway 1006/EIO、429 限额、根分区 65%：观察项，纳入下轮巡检

---

## 八、决策请求

1. **A1+A2 是否批准执行？**（cron.d 重复行删除 + rescue 残留清理）
2. **B1 GLM 渠道**：提供上游信息修复，还是等自动恢复？
3. **B3 周备验证**：等 12-13 自动跑后核验，还是明天提前手动触发一次？
4. **B4 告警链改造**：批准调度层钩子方案？
5. **B5 退役方案书增补 5 项**：批准后我更新方案书 v2 交您再审执行窗口。
