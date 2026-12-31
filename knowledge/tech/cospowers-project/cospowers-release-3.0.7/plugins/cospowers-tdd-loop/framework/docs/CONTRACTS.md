# PEV 框架对外契约(CONTRACTS)= 下游接手 README

> **这份文件是给谁的**:要基于 `framework/` 开发/驱动某个 PEV 阶段(需求、设计、编码、测试…)或把多阶段串成流水的下游开发者。
> **它是什么**:框架与你之间的**稳定契约 + 接手路标**——「哪些必须原样用、哪些你自己写、要改某样东西该翻哪个文件」。这里只钉**不变量**。

本框架交付 `framework/` 单阶段 PEV 运行时,对外暴露**两个稳定接口** + **一层可选跨阶段元编排**。跨阶段编排与各阶段的具体内容由集成方/阶段作者提供,本文件是他们与框架之间的契约。

---

## 0. 先记牢三件事(读全文前的地基)

### 命门(整个框架唯一的核心不变量)
**「过没过、要不要再来一轮」由内核脚本 `pev verdict` 按你声明的 `gate.json` 算出退出码,永不由 AI 自评。** worst case 是「卡住/交人」,**绝不是「带病放行」**。任何证据不可裁 → NO_VERDICT(码 3),绝不默认放行。

### 一道硬闸 + 一圈可选再保险(先分清"必须"和"想要才开")
框架里脚本很多,但**真正不可省的只有一道:`verdict`**。其余都是**默认可关的再保险**——按需开,不开也不破命门。别被脚本数量吓到,先看这张分层:

| 脚本 | 地位 | 不用它会怎样 |
|---|---|---|
| **`verdict`** | **★唯一硬闸,必须** | 没有它=AI 自评过没过=命门破。这是框架存在的理由 |
| `aggregate` | **不是防线,是"加权评分"的配套**(见下) | 门用纯阈值/布尔时它不存在;门用加权 rubric 时它反而**必须**(否则 AI 自己加总分=自评) |
| F1 凭证互锁(`--proof-out`/`mark-complete --proof`) | 可选再保险 | 不传 `--proof-out` 就退回旧行为;防的是「自写的编排器跳过 verdict」,信得过自己的编排就不必开 |
| `check-complete` | 可选自检(结构性,非语义) | 只查产物**齐备/非空/可读/覆盖 key 在不在**,查不了内容对错;单阶段近乎多余,嫌烦就不接 |
| `assert-complete` | 可选(仅跨阶段串流水用) | 单阶段根本不碰 |
| 收敛守卫(`--prev-fragments-dir`) | 可选(opt-in) | 不传就没有 |

> **一句话**:核心抽象是「**一个脚本守一道门(verdict)**」,这是好抽象、且边界干净——**脚本只碰结构化证据(metrics/fragment),绝不碰仓库、绝不做语义判断**;凡需「理解仓库/理解任务」的全是 AI 的活。上面那圈再保险是**加法**,是为「不信任自写编排器」的场景补的,不是每个下游都得伺候。

### 最小接入:一个脚本调用就够
只驱动一个已有阶段、且信得过自己的编排时,骨干就两拍:
```sh
# 1) AI 干活,产出结构化证据片段到 verify/fragments/round-<N>/(N = state.json 的 round)
#    ⚠ 片段必须落在 round-<N>/ 子目录,不是 fragments 根:verdict 只扫 <fragments-dir>/round-<round>/*.json
#    直接铺在 fragments 根 = 内核扫不到 = NO_VERDICT(码 3),不是放行
# 2) 唯一硬闸:脚本判过没过(--fragments-dir 指向父目录,内核自己按 state.round 拼 round-<N>/)
$PEV verdict --gate stages/<stage>/gate.json --fragments-dir verify/fragments --state state.json
#    退出码 0=过 / 1=再修一轮 / 2=交人 / 3=证据坏了别放行
```
就这。凭证互锁、check-complete、跨阶段闸全是**想要才加的行**,不加也能跑。下面各节按「先必须、后可选」展开,可选项都显式标了 **[可选]**。

### 接缝 vs 血肉(决定你能改什么)
| | 是什么 | 你能改吗 |
|---|---|---|
| **接缝**(裁决/收口/信封契约) | `framework/`(`bin/pev` 内核 + 6 份 schema + 本 CONTRACTS) | **一个字都不改**,原样调用 |
| **骨架**(参考实现) | `skills/`:`pev-<stage>/` + 3 份 `{plan,execute,verify}-<stage>/`(SKILL.md + agent-profile.yaml) | 照抄留接缝,可按阶段重写血肉 |
| **血肉**(阶段具体内容) | `stages/`:`gate.json` / 检验器 / `STAGE.md` / 澄清话术 / 模板 | **你从零写**,自由度全在这 |

> 反面教材:别在阶段里重造 `pev_launcher` 那种自裁决脚本。**判决权收敛回内核**,阶段只产结构化证据。

### 插件目录地图(三类,各归其位)
```
plugins/cospowers-<stage>/
├── framework/                    ★接缝(8 文件,一行不改,三插件逐字相同):
│   ├── bin/pev                       内核:唯一裁决/收口/信封来源
│   ├── docs/CONTRACTS.md             本文件
│   └── schemas/                      6 份 JSON schema(形状不改,见 §接口 C):
│       ├── gate.schema.json            阶段门禁声明(五原语闭集)
│       ├── state.schema.json           台账(四态 status + 轮次/重规划计数)
│       ├── task-envelope.schema.json   launch prepare 产、派给 subagent 的输入信封
│       ├── handoff.schema.json         双层产出的摘要层(outputs/coverage)
│       ├── verdict-fragment.schema.json 证据片段(布尔/富评估两形态)
│       └── plan.schema.json            Plan 环节产出的任务清单(松描述:tasks/status,可改)
├── skills/                       骨架 = 入口(照抄,留接缝,血肉行为可按阶段重写):
│   ├── pev-<stage>/SKILL.md          单阶段 P→E→V 8 步驱动,也是用户唯一入口
│   └── {plan,execute,verify}-<stage>/  3 个 agent 的 SKILL.md + agent-profile.yaml
└── stages/                       血肉起手(你从零写):STAGE.md / gate.json / prompts/clarify.md / verifiers/
```
> **半小时读懂路线**:`bin/pev` 的 `cmdVerdict`(裁决核) → `cmdState` 的 `mark-complete`(F1 互锁收口) → `skills/pev-<stage>/SKILL.md` 8 步 → 本文件退出码表。
> 四个 skill 名一律带阶段后缀(`pev-plan`、`plan-plan`…)。Claude Code 的 skill 名是全局的,不带后缀则多个阶段插件装在一起时同名互撞,orchestrator 可能加载到别家那份——而那份的 `${CLAUDE_PLUGIN_ROOT}` 指向别的目录。
> 注:跨阶段线性流水由 master 层的元编排器负责,不在本 framework 交付范围内(单阶段插件独立可跑)。

---

## 平台前提(附录 D)
- **一个 POSIX shell**(`sh` 或 `bash`)在 PATH 上 —— 框架靠它 shell out 调校验器。探不到即 `pev doctor` 硬失败(退出码 10)。
- **一个 `node ≥ 14` 运行时**,**仅用内置模块**(fs/path/crypto/process,零运行时依赖)。
- **可写工作区**(存放 state/handoff/fragments/产物)。

## `pev` 定位约定(重要)
插件运行时 agent 用 Bash 调脚本时 **cwd 不确定、PATH 里也没有 `pev`**。因此**一律经插件根环境变量定位**,不假设 `pev` 在 PATH:

```sh
PEV="node ${CLAUDE_PLUGIN_ROOT}/framework/bin/pev"
$PEV verdict --gate stages/<stage>/gate.json --fragments-dir verify/fragments --state state.json
#  --fragments-dir 指父目录;内核按 state.json 的 round 拼 verify/fragments/round-<round>/ 去扫片段
```

绝不写裸 `pev <sub>`。

### 内核命令全表(用到的原样调,别重写;地位列标了哪些必须、哪些想要才开)
| 命令 | 干什么 | 地位 | 关键 flag(易错) |
|---|---|---|---|
| `verdict` | **★命门裁决**,唯一「过没过」来源 | **必须** | `--state` / `--gate` / `--fragments-dir`;`--proof-out` 产凭证;`--prev-fragments-dir` 开收敛守卫 |
| `state init/arm-round/set-phase/set-status/bump-replan` | 台账读写 | 骨干 | `--path`(**不是** `--state`) |
| `doctor` | 体检 node/shell/可写工作区,探不到硬失败 | 骨干 | —(码 10 = 缺前提) |
| `context write-outputs` | 挂产物路径进总线 | 骨干(交接) | `--handoff` + `--context`(**不是** `--path`) |
| `launch prepare/recover` | 组输入信封 / 断点恢复 | 骨干 | `--stage` / `--phase` / `--inputs` / `--envelope-out` |
| `handoff add-output/add-coverage/add-decision` | 拼 handoff.json | 骨干 | `--handoff` |
| `stage-lint` | 校验阶段血肉齐备 | 骨干(构建期) | `--stage-dir` |
| `aggregate` | 反自评聚合:AI 布尔→脚本算加权 metrics | **[可选]** 仅「加权门」用 | `--spec` / `--judgment` / `--checker` |
| `state mark-complete` | F1 互锁置 completed | **[可选]** 再保险 | `--path`;开 F1 才带 `--proof`+`--gate` |
| `context check-complete` | 交付前自核(产物齐备/非空/可读/覆盖 key 在) | **[可选]** 结构自检 | `--handoff` / `--outputs` / `--inputs` |
| `state assert-complete` | 跨阶段闸:上游真过了没 | **[可选]** 仅跨阶段 | `--path`;completed→0 其余→2 |
| `context check-inputs` | 下游料齐没(跨阶段闸②) | **[可选]** 仅跨阶段 | `--context` / `--stage-inputs` / `--strict` |

> ⚠️ **全场最坑**:`state` 子命令用 `--path` 指台账;`verdict`/`aggregate` 用 `--state` 指同一台账;`context write-outputs` 用 `--handoff`+`--context`。**flag 名不同,写错当场参数解析报错、码 2。**

---

## 接口 A:给 orchestrator 集成方(退出码语义 + 文件 schema)

### 退出码语义(附录 B)
`pev verdict` 是「过没过、要不要再来一轮」的**唯一裁决源**——由脚本按 gate 声明算,不是 AI 自评:

| 码 | 名 | 含义 | orchestrator 动作 |
|----|-----|------|-----|
| 0 | PASS | 本轮所有 gate 规则满足 | 交付,mark-complete(须带凭证,见下) |
| 1 | RETRY | 有规则未满足且 `round < max_rounds` | 回退重跑 execute(带 findings) |
| 2 | EXHAUSTED | 有规则未满足且 `round == max_rounds`;或收敛守卫判非单调回归(stdout `REGRESSED`) | set-status waiting-user,交人 |
| 3 | NO_VERDICT | 无证据 / 缺片段 / 缺 metric / 片段结构畸形 / **gate 结构畸形或顶层键未闭合** / state 缺 round / state 损坏 | 报错,**绝不放行**(命门:无校验≠通过) |

基础设施硬失败 = 码 `10`(doctor 探测失败 / recover 判 technical-failure / mark-complete 凭证校验失败);stage-lint 错误 = 码 `11`。

**命门**:没有校验运行 = NO_VERDICT(码 3),**绝不默认放行**。最坏退化为「卡住」,绝不「带病放行」。

### F1 通过凭证互锁(命门在流程层收口)**[可选再保险 · 脚注级]**
> **要不要开**:防的是「自写的 orchestrator 偷懒/出错/被 prompt 带偏,跳过 verdict 直接交付」。信得过自己的编排链就**不必开**(不传 `--proof-out` 即退回旧行为);跑不可信/多方拼装的编排时才值得开。它**不改变命门**,只是把「必须真的过了 verdict 才能置 completed」从散文纪律升级成脚本强制。
>
> **诚实定位(别把它当头牌)**:它有真牙(伪造不出 `runId|stage|round|gateHash` 的 token),但只守 **verdict↔mark-complete 之间那一小段管子**。紧挨着有个**更大、它一点没堵的洞**:verify agent 完全可以直接往 `fragments/round-N/` 里写一份 `pass=true` 的假片段,verdict 照读照裁 PASS——F1 拦不住这个。所以 F1 是脚注级再保险,不是防线主梁;真正的梁只有 `verdict` 本身。要堵 fragment 伪造那个大洞,靠的是「谁能写 fragments 目录」的编排纪律 + 检验器可信,不在 F1 职责内。

「跑没跑过 verdict、verdict 有没有过」不再靠 orchestrator prose 自觉,而是脚本强制:

1. `pev verdict` 判 PASS 时,若传了 `--proof-out <path>`,原子写一份**通过凭证** `verdict-pass.json`:
   ```json
   {"runId","stage","round","gateHash": sha256(规范化gate), "proof": sha256("runId|stage|round|gateHash")}
   ```
   非 PASS(RETRY/EXHAUSTED/REGRESSED/NO_VERDICT)**不产凭证,且主动删除同路径旧凭证**,防跨轮/换门复用。不传 `--proof-out` 则保持旧行为(不产凭证)。
2. `pev state mark-complete` **必须**带 `--proof <verdict-pass.json>` 与 `--gate <gate.json>`(缺任一 → 码 10)。校验:凭证 `runId/stage/round` 与 state 一致、`gateHash` 与当前 gate 规范化哈希一致、`proof` token 重算比对。任一不符 → 码 10,**拒绝置 completed**。
   - **破坏性契约变更**:旧版 `mark-complete` 无条件成功;现无凭证不推进状态。集成方须在 verdict 后取凭证再 mark-complete。
   - 绑定 `gateHash` 专防「用宽松 gate 拿 PASS 凭证,再换严格 gate mark-complete」。
   - **凭证语义边界(N3,诚实声明)**:proof token = `sha256("runId|stage|round|gateHash")`,**不含证据内容哈希**。故凭证证明的是「**该 run 该轮该门曾判 PASS**」,而非「mark-complete 时刻工作区证据仍是判 PASS 时那一份」。两步之间若有人改了 fragments,凭证察觉不到——这一环仍靠 orchestrator 骨架「verdict 后紧接 mark-complete、其间不重跑」的时序纪律守。绑证据哈希可闭合此缝,但会把「片段不可变」这个重担压给每个集成方,当前刻意不做(留作可选增强)。
   - **威胁模型(诚实声明)**:tamper-**evident**(挡无意绕过 + 留审计痕迹),非 tamper-**proof**。故意用 `sha256` 而非 HMAC —— 框架零依赖 + 无密钥分发,不假装是安全沙箱;能任意写工作区的攻击者仍可伪造。目标是焊死「偷懒/出错/被 prompt 带偏的 orchestrator 跳过 verdict 直接交付」这条路。

### 收敛守卫(C7,opt-in)
`pev verdict` 可选 `--prev-fragments-dir <片段根>`:本轮某 fail 规则在上一轮曾判 ok(修 A 坏 B 的非单调回归)→ 不再 RETRY,直接码 2 + stdout `REGRESSED` 交人。不传则行为不变(不给默认路径加复杂度)。

### 跨阶段接缝闸:`pev state assert-complete`(元编排用)
跨阶段元编排时,「上游阶段真的过了没」不靠读 status 字段眼判:
```sh
$PEV state assert-complete --path <上游 stage-state.json>   # completed→0;其余→2
```
- 返 0 仅当 `status == "completed"`;running/waiting-user/technical-failed → 码 2。
- `completed` **只可能由 F1 互锁的 `mark-complete` 写入**(见上),故这道闸受 F1 保护、不可伪造 → 元编排读它=读一个受保护的裁决,不是 AI 眼判。
- 命门在跨阶段边界的收口:上游没到 completed → 拒绝串下一棒,最坏「停在此处交人」,绝不跨阶段带病放行。

---

## 接口 C:给跨阶段元编排集成方(线性流水)

单阶段 orchestrator「跑完即退出、不跨阶段调度」;把多阶段串成流水由 master 层的**元编排器**(纯 prose 骨架,不进本 framework、不进内核)做。契约:
- **阶段序列** = 集成方写一个 `pipeline.json`(`stages:[{name,dir,artifactRoot,consumes}]` + 共享 `context` 总线路径)。仅线性,不做 DAG/并行。
- **交接 = file-as-bus**:上游 `context write-outputs` 把产物路径登记进共享 `context.json.available`;下游按 `consumes` 的 key 从 `available` 取路径,`launch prepare` 组进 envelope。**只传路径,不传正文**。
- **两道确定性入口闸**(串每个非首阶段前必过,退出码非眼判):
  1. `state assert-complete`(上游 completed→0 / 否则→2)——上游真过了才串。
  2. `context check-inputs --strict`(料齐→0 / 缺→3)——下游要的 key 都在总线里才串。
- **元编排不新增裁决权**:每阶段过没过仍由该阶段自己的 `verdict` 按 `dir/gate.json` 算;元编排只做「串 + 串前验上游 completed、下游有料」。任一闸不过 → 停在该阶段交人,绝不跳过。

### 六份文件 schema(`framework/schemas/`)
下游**只换内容不换形状**:schema 定「长什么样」,你的阶段填「具体是什么」。要加新判据 → 在 `bin/pev` 的 `PRIMITIVES` 注册表加一条(schema 合法集自动派生),**不手改 schema 的 enum**。

| schema | 约束谁 | 谁产 / 谁消费 |
|---|---|---|
| `task-envelope.schema.json` | 派给 subagent 的输入信封 | `launch prepare` 产 → orchestrator 传 subagent |
| `state.schema.json` | 台账(四态 status + 轮次/重规划计数) | `state *` 读写 |
| `handoff.schema.json` | 双层产出的摘要层(`outputs`/`coverage`) | agent 拼 → `write-outputs`/`check-complete` 消费 |
| `verdict-fragment.schema.json` | 证据片段(两形态,见接口 B) | 检验器/aggregate 产 → `verdict` 消费 |
| `gate.schema.json` | 阶段门禁声明(五原语闭集,见接口 B) | 阶段作者写 → 编辑器/人读;裁决实际走内核 `PRIMITIVES` |
| `plan.schema.json` | **Plan 环节产出的任务清单**(松描述,可改) | Plan agent 产 → Execute/Verify 照 `tasks` 对账 |

### 阶段产物结构契约:`plan.schema.json`(读/改 plan 的参照)
Plan 环节产出的任务清单(真实样本 `runs/.../plan/requirements-plan.v1.json`)。跨阶段泛用,非需求专属。**这是一份松描述,给想读/改 plan 的人一个结构参照,不是栅栏** —— 用户/阶段本就可以改 plan。真正判「Plan 过没过」的是**完成状态 / verdict**(`check-complete` 只是可选自检),不是这份 schema。
- **必填只留结构骨架**:顶层 `protocolVersion:"3.0"` / `runId` / `tasks[]`;每个 task 的 `id`/`objective`/`outputs`/`status`(`status ∈ {pending,in_progress,completed,blocked}`)。
- **未列出的字段一律允许**:各阶段可给 plan 或 task 加自己的字段,schema 不拦。
- **要不要冻结/编版本,是各阶段自己的策略,框架不强加**:`immutable`(bool)、`planVersion` 均为**可选**;想给下游一份定稿对账基准就置 `immutable:true`,想原地改就原地改 —— 框架既不强制版本化、也不禁止。
- `requirementsBaselineDigest` **可选**;若锚了上游基线的 `contentDigest`,则须是合法 `sha256:<64hex>`(有就校验格式,没有也行)。这是需求阶段的惯例,不是框架级 plan 的硬要求。

### `max_rounds` 单一来源
轮次上限只在 `gate.json.max_rounds` 声明一处;orchestrator 据它 `state init --max-rounds`,verdict 亦读同一 `gate.json`——台账与门禁不设第二处,杜绝漂移。

---

## 接口 B:给阶段作者(STAGE.md + gate.json + 片段格式)

### STAGE.md 字段
YAML frontmatter 必含:`stage`、`stage_kind`(`interactive`|`autonomous`)、`inputs`(key→desc)、`outputs`(key→desc)。可选 `human_review`(`off`|`on`)。

### gate 声明契约
- gate **独立成 `gate.json`** = `{"required":[checker...], "rules":[rule...]}`。五原语 `rules` 是嵌套对象数组,markdown frontmatter 表达不了;且 verdict 以 `--gate gate.json` **原样消费**,不从 markdown 二次解析。一处声明,verdict 裁决 + stage-lint 自检两处消费,单一事实源。
- `required` **非空**(空 = 无证据即放行,破命门);`stage-lint` 强制校验。
- `rules` 每条从**原语注册表**里选(见下,当前 5 种):
  - `pass_true` —— 片段 `pass` 必须为 true。
  - `metric_max` —— `metrics[M] ≤ value`。
  - `metric_min` —— `metrics[M] ≥ value`。
  - `metric_true` —— `metrics[M]` 为 true。
  - `metric_range` —— `lo ≤ metrics[M] ≤ hi`。
  - `rules` 省略时默认「所有 `required` 片段 `pass_true`」。
- 顶层键闭合于 `{required, rules, max_rounds, human_review}` —— 照旧方案写 `score_min:0.8` 会被 `stage-lint` **报错**而非静默丢弃,杜绝「以为设了质量门实则没有」的 false-green。
- **构建期与运行期同一把尺(单一事实源 `validateGate`)**:gate 的结构校验(顶层键闭合 / `required` 须数组 / `rules` 每条须对象且含注册表要求的必填键)由 `stage-lint`(构建期→码 11)与 `verdict`(运行期→NO_VERDICT 3)**共用同一函数**。故运行期畸形 gate(rule 缺 `checker`/`value`、gate 非对象、`required` 写成对象)绝不裸崩成码 1(=RETRY,会误导编排器烧轮次),也绝不静默放行——一律归一成「证据不可裁」。
- **原语可插件式扩展**:新增一种谓词 = 往 `bin/pev` 的 `PRIMITIVES` 注册表加一条 `{ required: [...键], eval: (frag, rule) => [ok, unruleable] }`。`verdict` 求值、`stage-lint` 必填键校验、合法原语集 **全部从这张注册表派生**,不再三处硬编码。`metric_range` 即以「仅加一个函数、verdict/lint/顶层键零改动」证明此扩展路径(**加法扩展,非破坏契约**)。

### 片段两形态(共用一个 schema)
- **布尔校验器**(编码/规划:compile/tests)出 `{checker, pass, findings}`。
- **富评估器**(需求 evaluator 类)出 `{checker, metrics:{名→扁平标量}, findings}` 且**不写 `pass`**。
- gate 的 `pass_true` 规则配前者,`metric_*`/`metric_range` 规则配后者。
- **运行时结构校验(F2)**:verdict 加载每份片段先过手写 `validateFragment`(零依赖):`checker` 须非空字符串;有 `pass` 须 bool;`metrics` 须对象且值为**扁平标量**(数/bool/str,禁嵌套对象/数组);有 `findings` 须数组。畸形 → NO_VERDICT(3),绝不被 `evalRule` 读成 fail 掩盖(守 fail-closed)。

### 反造假聚合:`pev aggregate`(C5)**[可选 · 不是防线,是"加权评分"的配套]**
> **先分清它是不是你的菜**:aggregate 不该和 verdict/F1 放同一张「防线表」——它是**评估模型二选一**里「加权门」那条路的配套,不是一道独立防线:
> - 门用**纯布尔 / 阈值**(默认,推荐)→ 检验器自己产 metrics,`gate.json` 用 `pass_true`/`metric_*` 直接裁,**aggregate 根本不出场**。
> - 门用**加权 rubric**(把多维打分加权求总分)→ aggregate **反而必须**:总分必须由脚本确定性算,否则「AI 自己加总分」就是自评,正是命门要防的。
> - 更进一步:加权评分本身也可以不要——把「每条布尔 + 关键项全过 + N/M 非关键项过」写成**多条 gate 规则**,一个加权和都不用,aggregate 直接蒸发。
>
> 所以:**默认走阈值门、不碰 aggregate;只有当你确实要加权评分时才用它。** 下面是它的用法。

根治「AI 自评过没过」:**AI 只产逐条布尔判定(纯证据,无分数),脚本确定性聚合成 metrics 片段**,结论再交 verdict。

```sh
$PEV aggregate --spec <rubric.json> --judgment <judgment.json> --checker <name> > round-N/<name>.json
```
- `rubric.json` = `{items:[{id,dimension,severity}], weights:{dim→w}, deductions:{sev→分}, flags:[名]}`。
- `judgment.json` = `{items:{id→bool}, flags:{名→bool}}`(AI 产,**纯布尔,无分数/无 pass**)。
- 输出片段 `{checker, metrics:{weightedScore, <Sev>Count..., <flag>...}, findings}`;每维起始 100,未满足项按 severity 扣分(维度分下限 0),加权求和;flag 直通为同名 metric 布尔值(供 `metric_true` 裁)。
- **fail-closed**:judgment 与 rubric 的 item/flag 集不一致 / 取值非布尔 / severity 无对应扣分 → 码 10 **且不产任何片段** → 上游 verifier 不写片段 → verdict 判 NO_VERDICT。绝不在证据不全时假造分数。
- **可复现**:同输入同输出(纯函数,无时间/随机)。

### finding 级 `severity`
`findings` 每条可带 `severity`(`critical`/`error`/`warning`/`info`)—— **仅人读注记,verdict 不读、不据此放行**。要「不阻断」就别把该 checker 列进 `required`,或用 `rules` 只对关心的 metric 设阈值(守命门:结论靠脚本按声明的 metric 阈值算,不是遍历 findings 数)。

### 交互阶段澄清注入点
`stage_kind: interactive` 的阶段须带 `prompts/clarify.md`(澄清话术模板),orchestrator 载入它做澄清、`stage-lint` 强校验其存在;骨架不硬编码话术,换阶段零改动。

---

## 我要改 X 该看哪(接手路标表)

按你要动的东西对号入座——**改血肉翻阶段目录 / 骨架翻参考实现 / 接缝(内核+schema)原则上不动**:

| 我要改… | 看这里 | 类别 | 边界 |
|---|---|---|---|
| **改 plan 的结构**(加字段/改任务形状) | `schemas/plan.schema.json` + `skills/plan-<stage>/SKILL.md` | 骨架(参照)+ 血肉 | schema 是松描述,允许加字段;plan 可改,闸在「Plan 完成 / verdict」不在结构规矩 |
| **改某阶段「多少分算过」** | `stages/<stage>/gate.json` | 血肉 | 五原语闭集内选;致命项设 `metric_max:0` 硬门;`required` 非空 |
| **改判分公式 / 评分逻辑** | `stages/<stage>/verifiers/*.sh` + 评分器(如 `aireq_score.js`) | 血肉 | 脚本算分,AI 只产布尔;或直接用 `pev aggregate` 免自己写评分器 |
| **加一种全新判据原语**(如 `metric_ratio`) | `bin/pev` 的 `PRIMITIVES` 加一条 | 接缝(加法扩展) | 唯一允许动内核的方式;verdict/lint/合法集自动派生,不手改 schema enum |
| **改一个 agent 怎么干活**(Plan/Execute/Verify 行为) | `skills/<phase>-<stage>/SKILL.md` | 骨架 | 照抄留接缝(裁决/收口调内核);血肉行为随阶段重写 |
| **改澄清话术 / 交互问法** | `stages/<stage>/prompts/clarify.md` | 血肉 | interactive 阶段必有;stage-lint 强校验存在 |
| **改单阶段 P→E→V 怎么串** | `skills/pev-<stage>/SKILL.md` | 骨架 | 8 步骨架;接缝命令原样调,退出码只认 verdict |
| **加/改跨阶段流水**(需求→设计→…) | master 层元编排器 + 你的 `pipeline.json`(**不在本 framework 内**) | 集成方 | 只线性;串前过 assert-complete + check-inputs 两闸;不新增裁决权 |
| **改阶段元信息**(kind/inputs/outputs/human_review) | `stages/<stage>/STAGE.md` | 血肉 | frontmatter 四必填字段;改完跑 `stage-lint` |
| **新做一整道工序**(如「测试设计」阶段) | 抄 `plugins/cospowers-design/stages/`(最简布尔门骨架)起手 | 血肉 | 齐 STAGE.md+gate.json+检验器+(交互)clarify.md;`stage-lint` 验齐备 |
| **改退出码语义 / F1 互锁 / 台账 schema** | `bin/pev` + `schemas/{state,gate,...}` | 接缝 | **原则上不动**;动则全下游破契约,须同步本文件 + 全测试 |

> **双重验收**(改完怎么确认没破):血肉改 → `pev stage-lint --stage-dir stages/<stage>`(码 11=血肉缺失);接缝不变量 → 各阶段插件的 `framework/` 应逐字节相同(`md5sum` 核),内核裁决行为可用一次最小 `verdict` 冒烟复核。

---

## 需求插件迁移指引(证明「一套 framework 服务四阶段」)
- **裁决归位**:同事插件原本让 orchestrator 的 SKILL prose 读 `evaluation.json` 判过没过 → 改为评估器把 7 维加权分/redline 计数写成片段 `metrics`(`weightedScore`/`criticalCount`/…),`gate.json` 用 `metric_min weightedScore 80` + `metric_max criticalCount 0` 声明,**verdict 脚本算裁决,AI 不再自评**。
- **派发归位**:内联 JSON 信封 → 走 `pev prepare` 产出的 task-envelope(`inputs:{key→path}` 只传路径)。同版一致靠不可变版本化产物 + 路径传递保证,**不迁入同事的 `requirementsFingerprint` 指纹字段**——框架不为迁移方便而增设指纹机制(好设计优先于借鉴)。
- **恢复归位**:其「从产物推导进度」哲学由 per-phase 能力分层天然承接 —— 不产 checkpoint 的 phase(如每个 stage 的 Plan),`recover` 自然落到 consume-result / restart-phase,无需 checkpoint 也能恢复。

## 边界(诚实声明)
- gate 命门只保证「裁决由脚本按声明的 rule 算,AI 不能自宣『通过』」;**不**保证证据本身为真。有两个它管不到的洞,靠编排纪律 + 检验器可信度守,不是命门职责:
  - **评估器谎报**:实际 3 个 critical 却报 `criticalCount:0` —— 那是评估器质量 + schema 校验的事。
  - **fragment 伪造**:能写 `fragments/round-N/` 目录的 agent 可以直接塞一份 `pass=true` 的假片段,verdict 照裁 PASS。这个洞比 F1 守的那截管子大得多,F1 也堵不了它;唯一的守法是**约束"谁能往 fragments 目录写"**(检验器产、agent 不碰)。
- `check-complete` 的「无损」是**结构性非语义性**:只核 declared outputs **齐备 / 非空 / 可读(utf-8)/ coverage 的 key 在不在**,核不了内容对错、也核不了 `coveredBy` 是否真覆盖了 input 的语义。**占位符子串扫已删**(曾误伤「正文正当讨论 TODO/占位符」的产物,负价值);现在它不看任何正文内容。单阶段场景近乎多余(漏产物 verdict 反正读不到证据照样 fail),可基本不接,真串跨阶段流水时再保留这个最小版。
- interactive 澄清的 clarify-log 冷重启硬化以 prose 写在 orchestrator 骨架内交付,**不额外提供 CLI 子命令**。
