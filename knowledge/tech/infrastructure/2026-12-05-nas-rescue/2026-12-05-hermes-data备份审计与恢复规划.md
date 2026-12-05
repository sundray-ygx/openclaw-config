# NAS hermes-data 备份覆盖审计与业务恢复规划（2026-12-05 14:05）

## 1. 审计结论（一句话）

**hermes-data 目录没有整体备份；其中不可再生的核心资产大部分有异地副本，但 knowledge（NAS 版 683M）、projects（862M）、notion-mirror（4.3G）、memory（27M）四个目录只存在于 volume1 本体**——今天抢救没拷它们（主批 7 作业不含 hermes-data，extra 只拷了 backups 和 state-db-backups 两个子目录）。

## 2. 逐目录覆盖账目（volume1/hermes-data ≈19G，plan3 实测）

### ✅ 有异地副本（无需动作）
| 目录 | 体量 | 异地通道 |
|---|---|---|
| backups | 3.7G | ①今天拷 volume2（3.92G 落袋 rc=0）②NAS→GitHub 每日 03:00 push |
| state-db-backups | 2.7G | ①今天拷 volume2（2.87G rc=0） |
| hermes-config-git.git | 2.5G | NAS→GitHub 每日 push（hermes-config 仓本身） |
| skills（现役） | ~1527 文件 | GitHub 仓 skills/ 全量在库，ECS A2 每日 03:00 pull 到 /opt/backups/hermes-config |
| config.yaml / MEMORY.md / USER.md / SOUL.md / AGENTS.md | 小件 | GitHub 仓 config/ + memories/ |
| state.db（现役） | 0（活库在跑） | 受 .gitignore 排除（正确设计，防敏感泄漏），但有 snapshot 系列 |
| runtime/node-runtime/python-runtime/hermes-lsp/hermes-node/tools/rea-tools 等 | ~7G | **可再生**（npm/uv/pip 可重建），无需备份 |
| hermes-agent-v0.19.0~v0.23.0 五版本 | ~6.8G | **可再生**（GitHub release tarball） |
| audio_cache/image_cache/node_modules | ~31M+0 | **可再生** |
| skills-backup-20260910 | 18M | 历史快照，GitHub 现役 skills 已含内容 |

### ❌ 仅存在于 volume1 本体（单点，坏盘上）——本次审计发现的核心风险
| 目录 | 体量 | 性质 | 判断 |
|---|---|---|---|
| **knowledge** | 683M | NAS 侧 Hermes 知识库 | **A2 仓 knowledge/ 目录为空**（git 0 文件）。NAS 的每日 03:00 push 不含它？还是 push 排除？**必须补拷 + 查 push 脚本范围** |
| **projects** | 862M | NAS 会话/项目数据 | 不在任何备份链。**补拷** |
| **notion-mirror** | 4.3G | Notion 本地镜像 | 上游是 Notion 云，理论可再生（重镜像即可），但 4.3G 重镜像要时间，**建议补拷**（磁盘空间够） |
| **memory** | 27M | NAS Hermes 记忆 | GitHub 仓 memories/ 只有 MEMORY.md/USER.md 4 个文件，27M 的 memory 目录（含 sessions 记忆池？）不在链上。**补拷** |
| studio-data | 21M | Studio 工作台数据 | 小件，顺手补 |
| cron-live | 2.9M | 活 cron 定义 | GitHub 仓 cron/ 0 文件——**确认 push 是否含 cron 定义**，顺手补 |
| scripts | 2.4M | NAS 脚本 | GitHub 仓 scripts/ 0 文件（只有 scripts.pre-link-backup）——**确认是否在别处**，顺手补 |
| secrets | 4K | 疑似敏感 | **不拷不传**，先看内容再定（若是密钥文件，走 Bitwarden 不走 git） |
| rea-src | 130M | REA 工具源 | 第三方工具，可再生，低优先 |
| state.db.snapshot-2026-11-07 | 1.1G | 历史快照 | 有 state-db-backups 2.7G 落袋，历史快照低优先 |
| state.db.stale-*.snapshot | 750M | 陈旧快照 | 低优先 |

## 3. 补拷方案（阶段 C-4，只增不删，幂等）

新增脚本 `nas-rescue-hermes-data.sh`，6 个作业 ≈5.9G（15 分钟内完事）：

| # | 源 | 去处 | 体量 |
|---|---|---|---|
| H1 | /volume1/hermes-data/knowledge | $DST/hermes-data/knowledge | 683M |
| H2 | /volume1/hermes-data/projects | $DST/hermes-data/projects | 862M |
| H3 | /volume1/hermes-data/notion-mirror | $DST/hermes-data/notion-mirror | 4.3G |
| H4 | /volume1/hermes-data/memory | $DST/hermes-data/memory | 27M |
| H5 | /volume1/hermes-data/studio-data + cron-live + scripts | 同名子目录 | ~26M |
| H6 | /volume1/hermes-data/secrets | **不拷**；只 ls -la 记录文件名清单进日志（脱敏），内容留 volume1（ro 且要换盘前不动） | 4K |

排除：@eaDir/#recycle/@tmp；沿用主批全部守卫（主机/root/btrfs/ro 检查/健康哨兵/dry-run 默认）。
**风险低**：全是读 volume1 + 写 volume2，不碰现有 196G 成果（新子目录，无重叠）。

## 4. NAS Hermes 业务恢复规划（待 Boss 定 scope）

背景：NAS 侧 hermes 自 10-31 DSM 灾后至今未恢复运行；当时 S1-S9 已重建 rootfs 级基础（python3.11 donor、软链、venv 框架）。

### 方案甲：最小恢复（推荐先做）
只恢复「能跑起来做诊断」的最小集，在 ECS 远程驱动：
1. NAS 侧从 GitHub clone hermes-config 仓 → ~/.hermes（config/skills/memories 全回来）
2. 用常驻的 python-runtime-donor.tar.gz 建 venv
3. pip install hermes-agent（0.19.0 或 0.23.0 评估版）
4. 起进程做 `hermes doctor` + 只读体检（不接飞书 WS，避免分流事故复发——教训 0 号陷阱）
5. 产出系统性诊断报告：进程/模型链/cron/网关四块健康度

**预计 30-60 分钟**，不依赖 volume1（全走 GitHub+donor）。

### 方案乙：完整恢复
甲 + hermes-data 补拷件回填（knowledge/memory/projects 挂回）+ 飞书适配器配置（凭据齐后）+ cron 恢复。依赖阶段 C-4 补拷完成。

### 方案丙：不在 NAS 恢复
NAS 只当数据仓库，hermes 业务留在 ECS。诊断改为「对 ECS 实例做全面体检」。

## 5. 决策点（请 Boss 拍板）

- **D1**：阶段 C-4 补拷 6 项 ≈5.9G？(强烈建议：knowledge/memory 是唯一副本警报)
- **D2**：恢复方案选 甲/乙/丙？
- **D3**：若甲：hermes 版本用 0.19.0（现役稳定）还是 0.23.0（11-07 评估过的新版）？
- **D4**：secrets 4K 目录——只记录文件名清单？还是连内容一起拷到 volume2（不进 git）？
