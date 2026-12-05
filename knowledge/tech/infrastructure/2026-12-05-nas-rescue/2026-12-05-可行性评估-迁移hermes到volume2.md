# 可行性评估：把 NAS hermes 迁到 /volume2 执行数据抢救？

**日期**：2026-12-05 · **模式**：只读评估，未执行任何变更 · **触发**：Boss 设想——把 NAS 上原有的 hermes 软链/拷贝到 /volume2 运行，由它完成抢救，"免去拷贝过程"。

---

## 1. 结论先行

**不建议作为 P0 手段。** 一句话：**hermes 是编排层（大脑），不是数据面工具——它在 NAS 上跑起来，救数据仍然靠 rsync 做完全相同的字节复制，物理拷贝一秒都省不掉。** 它能省的只是"人工上传脚本/回传报告"的几次中转，代价却是在源盘读取窗口最宝贵时，先烧几百 MB I/O 去搬一个依赖链复杂、已知带病的运行时，并引入"agent 启动即写源卷"的红线风险。

**唯一值得顺手核实的红利**：NAS 上旧 gateway 进程（PID 19512，v0.19.0，10-31 灾后起的）可能还活着——若飞书通道仍通，可**零搬迁**直接驱动它干活。待阶段 A 诊断报告回来一并判定。

## 2. 概念澄清：为什么 hermes 省不掉拷贝

| 误解 | 实际 |
|---|---|
| "hermes 在 NAS 本地操作，数据不用搬" | hermes 不做数据搬运原语，它调的还是 rsync/cp。volume1→volume2 的字节复制量 = 数据总量，与谁发起无关 |
| "让 hermes 就地把 volume1 修好" | 那正是红线：Basic 无冗余下任何"修复/fsck"都是无兜底写，零备份时禁止 |
| "省掉拷贝过程" | 能省的只有人中转脚本的往返（每次几分钟），不是数据 I/O |

零备份 + Crashed 场景的黄金原则：**最小化源盘 I/O、最小化变量、确定性脚本优先于 AI 临场决策。**

## 3. 事实依据（只读核实，2026-12-05）

NAS hermes 的物理布局（来自 11-07 诊断案卷、hermes-config 仓快照、gateway.pid）：

- 安装本体三个版本**全在源卷**：`/volume1/hermes-data/hermes-agent-v0.19.0`（生产）、`-v0.22.4`、`-v0.23.0`；rootfs 的 `/usr/local/lib/hermes-agent*` 只是指向它们的软链。
- Python 供体 `/volume1/hermes-data/python-runtime/`、node 运行时 `/volume1/hermes-data/node-runtime/v24.22.2` 也在源卷。
- config/state.db/knowledge/scripts 等均在 `/volume1/hermes-data/`（~/.hermes 为软链体系）。
- gateway 进程快照：`{"pid":19512,"argv":[".../v0.19.0/hermes_cli/main.py","gateway","run"]}`，10-31 恢复后启动至今（NAS 今晨仅 frpc 02:26 重连，系统未重启）。
- v0.23.0 TUI 已知带病：install-stamp `distribution:docker` 触发 pm-runtime 门禁（11-07 案卷），TUI 必炸；v0.19.0 的 venv 曾因 uv Python 缺失需供体移植。

## 4. 三种搬法逐一分析

### 4.1 符号链接到 /volume2 —— 不可行且危险
- 链目标仍在源卷，读取压力、坏道风险一个不少。
- hermes 运行**必然产生写**：state.db（SQLite WAL）、sessions、gateway 日志、cron 状态。HOME 还指 volume1 就是**对源卷写入，直接违反铁律②**。
- 结论：纯负优化。

### 4.2 拷贝整套运行时到 /volume2 —— 技术上可行，但性价比为负
- 要先从坏盘读出：hermes 三版本 + venv + Python 供体（解压后约 100M+）+ node 运行时（约 100M+）+ state.db/config/.env/skills/knowledge，合计数百 MB 至 GB 级——**全部是对救用户数据零贡献的源盘读取**。坏道假设（A）下这是在烧抢救窗口。
- 拼启动依赖不可控：venv 绝对路径软链（pyvenv.cfg home）、node 三软链、stamp 门禁、.env 密钥、state.db schema 32——11-07 案卷证明这套东西在完整卷上都炸了两次，半残卷上排障时间可能以小时计。
- TUI 需要 node+npm+pm-runtime（v0.23 已证实缺）；只能跑 headless gateway/CLI，仍需模型 API 可用。
- 还要改造所有写路径（HOME、state.db、日志）指向 volume2，配置工作量 = 一次小型灾后重建（S2/S4/S8）。
- 结论：做完这一切，得到一个"会调 rsync 的 agent"，而 rsync 脚本已经存在并在执行。

### 4.3 不搬迁，借活的旧 gateway（PID 19512）—— 唯一零成本变体，待验证
- 若该进程仍健康且飞书通道双向正常，Boss 可直接在飞书向 NAS 侧小群下达 rsync 指令：**零新增源盘读、零安装、零写路径改造**。
- 前提待核实：①gateway 进程在不在（诊断报告会有 ps 段）；②飞书没"失智"（注意陷阱#0/#15：11-03 曾发生同 app 多端事件分流，表象是机器人不回复）；③其 LLM 模型链可用。
- Boss 现场已反馈"NAS hermes 已不能使用"——大概率此路不通，但成本为零，值得用诊断报告+一次飞书实测确认，不行就放弃，不纠缠。

## 5. 风险对照

| 维度 | 既定方案（shell 脚本 + Boss 中转） | 搬 hermes 到 volume2 |
|---|---|---|
| 源盘额外读取 | 零（只读用户数据本身） | 数百 MB~GB 运行时 |
| 对源卷写入风险 | 零（脚本静态审计过） | 高（agent 运行时写 state/日志，须全面改路径） |
| 启动确定性 | 不涉及（rsync 为单一原语） | 低（venv/stamp/node/.env 已知连串坑） |
| 故障时可控性 | 高（脚本行为可逐行审计） | 低（AI 临场调命令，紧急窗口不宜） |
| 节省 | —— | 仅几次人工中转，每次数分钟 |
| 数据复制总量 | 相同 | **相同（无任何减少）** |

## 6. 什么条件下重新考虑

- 诊断显示**源盘 SMART 完全干净**（假设 B/C 元数据损坏）→ 源盘读取近乎零成本，搬 hermes 不再有 I/O 顾虑；但"不省拷贝"仍成立，至多作为便利项，优先级仍低于直接 rsync。
- P0 完成、volume2 数据验收后：在 **P2 重建阶段**把 hermes 重建到健康冗余卷——那时从容做，S1-S10 方法论现成（skill: nas-disaster-recovery）。
- 若阶段 C 抢救周期很长（数天）、需要频繁交互式决策：可在 volume2 上从 **ECS 传干净安装包**部署 hermes（不读坏盘），作为监控/编排端——但这是增强项，不是前置条件。

## 7. 建议

1. P0 维持既定 A→B→C→D，等正在跑的诊断报告。
2. 报告回来后顺带判定 4.3（旧 gateway 死活+飞书实测一次），通则白捡一个本地执行器，不通不纠缠。
3. hermes 重建归入 P2，不在抢救窗口内做。
