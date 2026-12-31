# Decompose 扁平工作流合同

主 Skill 语义编排 Plan → Execute → Verify。Plan 提供可信证据基线，Execute 产生完整 draft，独立上下文中的 Evaluator 验证 Execute 是否落实 Plan 并决定当前 draft 的评审 route；publisher 在评审通过，或三次 Repair 后机械通过但仍有语义 findings 时完成机械冻结发布。

Plan、Execute summary 与正式三件套中，面向人阅读的标题和自然语言正文使用中文；路径、代码标识符、技术术语、表字段和其他协议字面量保留原文。这是生成侧的写作约定，不建立 Evaluator 语言门禁，也不要求 Repair 专门识别或修复语言问题。

## 唯一角色调用合同

本节是 Decompose 角色 invocation contract 的唯一所有者。主 Agent 只能按这里的固定模板调用已注册角色；预加载的角色 Skill 是角色行为、流程、输出协议和 route 的唯一权威。启动 prompt 只携带本次运行参数，不得复述、翻译、补充或改写角色 Skill。

### 主角色固定模板

主角色统一使用下列 prompt 骨架。尖括号项是本合同的替换位，调用时替换为下表绑定值和真实参数行，不得把尖括号或字段说明发给角色。字段必须按表中顺序逐行写为 `<字段名>: <值>`，不得增删。

```text
调用已注册的 <subagent_type>。
预加载的 <roleSkill> 是唯一行为合同。
本消息只提供本次运行参数，不新增或改写职责、流程、输出协议或限制。

<orderedParameters>
```

| 角色 | `subagent_type` | `roleSkill` | 固定中文 `description` | `orderedParameters` |
|---|---|---|---|---|
| Plan | `cospowers-decompose:plan` | `plan-task-decompose` | `执行 Decompose Plan 角色` | `projectRoot` → `stageRoot` → `runId` → `pluginRoot` |
| Execute | `cospowers-decompose:execute` | `execute-task-decompose` | `执行 Decompose Execute 角色` | `projectRoot` → `stageRoot` → `runId` → `pluginRoot` → `mode` |
| Evaluator | `cospowers-decompose:evaluator` | `task-decompose-evaluator` | `执行 Decompose Evaluator 角色` | `projectRoot` → `stageRoot` → `runId` → `pluginRoot` → `round` |
| Repair | `cospowers-decompose:repair` | `repair-task-decompose` | `执行 Decompose Repair 角色` | `projectRoot` → `stageRoot` → `runId` → `pluginRoot` → `round` |

全部主角色显式使用 `run_in_background: false`。Execute 首次调用固定传 `mode: initial`；只有 round 1 Evaluator 首次返回 `mechanical_gate_failed` 时，才允许再调用一次 `mode: mechanical_correction`。Repair 从 `evaluationPath` 读取当前 semantic findings；prompt 不复制 findings 正文。

### 确定性角色启动

Plan、Execute、Evaluator 与 Repair 的预加载 Skill 必须直接使用启动参数计算以下路径，不得通过搜索工作区推断：

```text
workflowContractPath = <pluginRoot>/skills/cos-task-decompose/references/workflow-contract.md
outputContractPath   = <pluginRoot>/skills/cos-task-decompose/references/output-contract.md
runRoot              = <stageRoot>/internal/<runId>
```

Plan 与 Execute initial 固定先精确读取 `workflowContractPath` 与 `outputContractPath`，再按角色 Skill 读取当前 `runRoot`。Execute mechanical correction 只读取两个合同的机械相关小节、已有 summary、draft 和必要的 Plan 小范围。Evaluator 必须先运行 full validator：round 1 机械通过后读取共享合同和完整语义基线；round 2–4 只读取上一轮 evaluation、Repair delta、改动位置和直接耦合 tasks。Repair 从 semantic evaluation 定位修复范围，只补读 workflow 的 Draft 接缝，不完整重读共享合同、Plan 或未修改 draft。

各角色完成其 Skill 规定的精确启动文件前，不得使用 `find`、Glob、递归 `ls`，不得扫描 `stage-config.json`、历史 feature 状态或其他 run 来猜测合同与当前 run 的位置，也不得回退到 `.costrict/runs`、`.cospowers-decompose/runs`、`.cospowers/docs/agent-rules/5-task-decompose` 等旧目录。任一必需精确路径缺失、不可读或不合法时作为操作性失败停止；不得搜索替代路径、重选 run 或降级到历史布局。

该限制只约束角色启动定位。启动校验完成后，角色仍按本合同的 Explore-or-Read 决策，对当前职责所需的 Design 或业务仓库证据执行有界读取、搜索和目录检查。

### Explore 固定模板

动态取证只调用 `cospowers-decompose:explore`，`description` 固定为 `执行 Decompose Explore 取证`，并显式使用 `run_in_background: false`。这三项是 Agent 工具参数，不属于 prompt；prompt 仅含以下四个字段，值由父角色按当前有界证据问题填写，不夹带父角色职责、工作流规则或写入要求。

```text
sourceRoot: <absolute source root>
scope: <bounded problem domain>
questions:
- Q1: <evidence question and exact fields to preserve>
- Q2: <evidence question>
stopCondition: <explicit stop condition>
```

`questions` 中的 `Q1...Qn` 是单次调用内稳定的问题标识；需要逐字保留的标识符、签名、字段、边界值或依赖方向直接写入对应问题，不另传输出格式。主 Agent 和父角色均不得在调用 prompt 中增加任务数量、字数、返回摘要等输出要求，不得传入自行推断的模块清单、代码锚点或技术事实，不得重新解释 Explore-or-Read、ledger、source map、Verify 或发布规则，也不得使用 `MUST` 等措辞另建角色合同或要求角色执行其 Skill 之外的工作。

用户原始事项、输入模式、Design source、可选 Design 绑定和 Plan evidence scope 只保存在当前 run 的 `input-context.md`，不得复制进角色 prompt。

## 集中输入绑定与路径

主 Agent 每次调用都完成新的 Decompose，不扫描或恢复历史 run。输入合法后才创建新 run；`runId` 使用 `YYYY-MM-DD-<project>-NN`，`NN` 是 internal 与 output 中都未占用的最小两位序号。固定路径为：

```text
stageRoot          = paths.mjs 解析出的本阶段产物根
runRoot            = <stageRoot>/internal/<runId>
inputContextPath   = <runRoot>/input-context.md
decisionsPath      = <runRoot>/decisions.md
planPath           = <runRoot>/decompose-plan.md
executeSummaryPath = <runRoot>/execute-exploration-summary.md
draftRoot          = <runRoot>/draft
evaluationPath     = <runRoot>/evaluation.json
outputRoot         = <stageRoot>/output/<runId>
featureDesignBase  = <docsRoot>/3-feature-design/output
moduleDesignBase   = <docsRoot>/4-module-design/output
microDesignBase    = <docsRoot>/4-micro-design/output
```

`3-feature-design` 是 feature-design 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.feature-design.outdir` 配了 outdir，取配置值；未配则用默认 `3-feature-design`。`4-module-design` 是 module-design 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.module-design.outdir` 配了 outdir，取配置值；未配则用默认 `4-module-design`。`4-micro-design` 是 micro-design 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.micro-design.outdir` 配了 outdir，取配置值；未配则用默认 `4-micro-design`。

`docsRoot` 基座默认 `.cospowers`(可配 `paths.docsRoot`)，`stageRoot` 由解析器返回，默认 `<docsRoot基座>/<feature?>/docs/5-task-decompose`。本阶段的 run、internal 和 output 全部从该值推导，主 Agent 与四个主角色都不重新解析，三个机械脚本各自从收到的 `projectRoot` 调用同一模块取该值。

三个上游 base 是跨阶段只读来源，与 `stageRoot` 同源于 `docsRoot`，一律按 `<docsRoot>/<N-阶段>` 写，绑定到同一特性或遗留工作区。`<N-阶段>` 是各上游阶段的默认产物段：若对应阶段在 `stage-config.json` 的 `stages.<stageKey>.outdir` 配了 outdir，取配置值；未配则用默认段（feature-design 默认 `3-feature-design`、module-design 默认 `4-module-design`、micro-design 默认 `4-micro-design`）。

输入默认按 `feature-design > module-design > micro-design > request-driven` 选择：Feature 绑定 `featureDesignBase/<featureRunId>` 的 run 目录，正式文档为其中的 index、方案选型、ch02～ch05 与 openapi.yaml，质量结论为阶段级 `<docsRoot>/3-feature-design/internal/evaluation.json`；仅无 Feature 时，Module 绑定 `moduleDesignBase/<designRunId>` 的全部模块；再无时，Micro 绑定 `microDesignBase/<microRunId>` 的全部微设文件；三类都不存在时才使用用户事项和仓库。用户明确指定的 Design root 可位于工作区中的其他目录，并在 `input-context.md` 冻结后直接使用；显式低优先级输入不能覆盖高优先级 Design。

定位与校验只由主 Agent 在创建 run 前执行。同层显式指定 run 时直接使用，否则选日期最新者，同日优先匹配项目或目标，再按目录名字典序稳定选择。用户明确指定 Design root 时直接使用；自动选择的 root 仍需为绝对、可读的工作区目录。失败时报告输入错误，不创建 run、不重绑或降级。

主 Agent 创建 `runRoot` 后写入：

```text
Run ID: <runId>
Input mode: design-backed | request-driven
Design source: feature-design | module-design | micro-design | none
Design root: <absolute designRoot> | none
```

所有输入模式都在同一文件中追加一个简短的 `## Plan evidence scope` 段，冻结本次 Plan 只需取证的 Design/仓库范围、任务边界问题和停止条件。该段只描述范围根和问题域，不要求枚举完整文件清单；Plan 可在范围内按需多轮 Explore，但不得自行扩大范围。

```text
## Plan evidence scope
Design: <absolute design root> | none
Repository: <absolute project root>
Questions: repository ownership; outputs/writeScope; direct dependencies; necessary producer-consumer boundaries
Stop condition: every candidate boundary has one repository, concrete outputs/writeScope and direct dependencies; no boundary-affecting gap remains
```

正文原样记录用户事项；Design 模式再记录候选和选择理由。`design-backed` 配对 `feature-design | module-design | micro-design` 之一与对应绝对 root，`request-driven` 配对 `none | none`。主 Agent一次写入并冻结，PEV 只读，不得修改、重绑或重选；`input/` 不参与本流程。

主 Agent 同时创建仅含 `# Decisions` 标题的 `decisions.md`；没有 Plan 前权威确认或 repository binding 时保持该初始内容，发生确认时由主 Agent 追加用户选择、来源和影响。各角色因此可在新 run 中直接读取该文件，但不得写入。

### Plan 前权威确认

`request-driven` 把 `input-context.md` 中的用户事项直接视为目标权威，不做仓库冲突预检，不额外确认。`design-backed` 首次启动 Plan 前，主 Agent 最小细读已绑定 Design 的入口、概览和质量结论（Feature 来源的入口为 `<designRoot>/index.md`，质量结论为 `<docsRoot>/3-feature-design/internal/evaluation.json`；`3-feature-design` 是 feature-design 阶段的默认产物段，若该阶段在 `stage-config.json` 的 `stages.feature-design.outdir` 配了 outdir，取配置值；未配则用默认 `3-feature-design`）；不扫描仓库，不预建 inventory。只有入口细读发现可能改变外部行为、数据兼容、安全/合规或跨模块 ownership 的高风险权威冲突信号，或者发现足以影响权威选择、任务边界或任务关键精确合同的未决方案、质量结论缺口时，才按 Explore 固定模板对相应问题域发起同步预检；没有信号时直接启动 Plan。

主 Agent 汇总预检的 Coverage、Evidence、Conflicts 与 Unresolved gaps 后，只对冲突、缺口或关键证据做精确细读。信号未形成实际高风险权威冲突时直接启动 Plan；路径、命名、入口、仓库现状和一般实现细节差异不触发权威确认。存在实际冲突时，主 Agent 在同一次用户交互中合并展示全部冲突 ID、候选结论、各自来源、影响与推荐，并等待用户为每项选定权威结论；不得拆成多轮逐项提问，也不得自行代选。完整回答追加到 `decisions.md` 后才能启动 Plan；确认未完成时停留在 Plan 前，不创建下游阶段产物。预检结果不得进入 Plan prompt。

权威确认是整个 PEV 唯一允许的语义裁决。repository binding 只收集路径事实，不改变目标权威；若启动 Plan 前已经明确需要工作区外仓库但其绝对路径未知，主 Agent 把所有已知缺项与权威冲突合并到同一次用户交互，完整回答追加到 `decisions.md` 后再启动 Plan。除这类路径收集以及下述单次 Plan feedback 外，Plan 启动后主 Agent 和四个主角色均不得再请求用户或阶段间语义裁决。除有界预检外，主 Agent 不读取 Design 正文或项目实现来预建 inventory。

### Repository binding

repository 表示固定按 `projectRoot` 本身 → `.`、`projectRoot` 下仓库 → canonical project-relative path、已知工作区外仓库 → native normalized absolute path 的顺序选择；不得把 `.` 当多仓库通配符，也不得猜测未知外部路径。将多个仓库放在同一工作区仍是默认最佳实践，绝对路径只用于已知的工作区外边界。

若 Plan 返回 `repository_binding_required`，主 Agent 最小复验同一 `decompose-plan.md` 的五个公共 heading，并从 `未解决缺口` 的 `Repository | Evidence | Affected boundaries | Required input` 表收集全部缺失路径；不得启动 Execute。主 Agent 在一次交互中询问所有路径，把回答以 `## Repository binding feedback`、`Repository binding feedback round: 1` 和逐仓绑定追加到 `decisions.md`，然后以相同固定 prompt 和全新上下文重新调用 Plan。重跑后必须返回 `ready_for_execute`；再次返回 `repository_binding_required`、回答不完整或路径仍未知时作为操作性失败直接终止且不发布。Plan 角色不直接询问用户，主 Agent不得自行补全路径。

## 同步、异步与完成判定

主角色调用始终显式请求 `run_in_background: false`。同步返回时，主 Agent 先检查角色 Skill 规定的 route，再按下表做最小产物复验；route 与复验都有效后才能调用下一角色。复验用于确认完成事实，不重新执行角色的语义工作。

| 角色 | 主 Agent 最小复验 |
|---|---|
| Plan | 确认唯一 `decompose-plan.md` 存在且非空并包含 `范围与证据`、`合同台账`、`任务边界`、`执行策略`、`未解决缺口`；`ready_for_execute` 要求 gaps 为 `none`，`repository_binding_required` 要求 gaps 是一次列全缺失路径的四列表 |
| Execute / Repair | 确认 Execute summary 与三件套存在、`tasks.json` 可解析；不全文读取两个 Markdown，机械复验由下一 Evaluator 的入口门负责 |
| Evaluator | `mechanical_gate_failed` 时不解析 evaluation；其他结果解析 `evaluation.json`，检查五个顶层字段、semantic findings、`notes` 与 route 的组合有效 |

宿主若异常返回 `async_launched`，该角色仍视为尚未完成。主 Agent 必须等待宿主自动完成通知，不轮询，不并行执行后续阶段，也不得启动下一阶段 Agent。收到完成通知后再读取角色 route，并执行同一最小产物复验；只有两者都有效时才能继续。角色调用失败、完成通知缺失、route 非法或产物不完整都作为操作性失败终止，不得转换为阶段 route，也不得把“已启动”当成“已完成”。

Plan 前预检和嵌套 Explore 都遵循相同完成边界：调用方必须等待 Explore 完成并取得返回结果后才能确认决策或形成阶段 route。已结束但证据不完整的返回按下文局部补读处理；仍在运行的 Explore 不视为已结束，不得因缺少结果重启同一问题或推进阶段。

流程进度只由角色完成通知、角色必需产物的最小复验结果、当前 route 和 publisher 的实际返回决定。Decompose 不调用 `TaskCreate` 或 `TaskUpdate`，不创建 Plan、Execute、Verify、Publish 宿主任务面板，也不维护第二套阶段状态。

## 产物与所有权

每个角色只收到调用表规定的根参数，并从当前 run 推导固定路径。

| 路径 | 写入 owner | 用途 |
|---|---|---|
| `input-context.md` | 主 Agent | 输入模式、Design source、用户事项、可选 Design 绑定和 Plan evidence scope |
| `decompose-plan.md` | Plan | Plan 的增量证据检查点，以及 Execute 的范围、精确合同、任务边界与执行导航 |
| `execute-exploration-summary.md` | Execute；Repair 定向更新 finding 影响的 source-map 行并追加当前修复增量 | draft 实际消费的 Plan 证据与阶段增量检查点 |
| `draft/` | Execute；Repair 仅修当前 findings | 三件套草稿 |
| `evaluation.json` | Evaluator | 当前轮机械入口通过后的语义评审；mechanical gate 失败时不得写入 |
| `decisions.md` | 主 Agent | Plan 前高风险权威冲突的用户确认与有界 repository binding |
| `output/<runId>/` | publisher | 当前 run 的冻结三件套 |

表中 internal 路径均相对当前 `runRoot`。各 owner 只能写分配给自己的路径；全部项目写入止于当前 run 的 internal 与 output。

## 硬合同与策略默认值

固定参数、写入 owner、产物 schema、阶段 route、机械校验顺序和发布门是硬合同，不得变更。Explore-or-Read、证据分组、摘要组织和写作过程是策略默认值；角色可按项目规模与现有证据调整，只要满足产物合同、停止条件和写入边界。不得把策略默认值执行成无界扫描或重复确认。

## Explore-or-Read 决策

Explore 用来隔离不确定或跨来源的发现过程；Read 用来核实已经精确定位的有界事实。不得按文件数量机械决定，也不得把 Explore 设为读取 Design 的绝对门禁。

| 当前证据状态 | 默认方式 |
|---|---|
| 文件、heading、符号或仓库入口未知 | Explore |
| 任务边界、repository ownership、依赖或验收需要建立跨文件/模块关系 | Explore |
| 预计需要搜索、筛选再读取多个来源 | Explore |
| 已知精确文件及 heading/小范围，只核实一个事实 | Read |
| summary 或 finding 已给出精确位置，只需局部复核 | Read |
| 单个小 Design 文件且目标、范围和问题都明确 | Read |

存在多个独立问题域、需要建立跨文件/模块关系，或预计要搜索、筛选多个来源时，优先按语义问题域委派 Explore；父角色不得用串行广读代替已经识别出的批量探索。每批调用 1–6 个 Explore，互不重叠的问题域在同一 assistant turn 并行发起同步调用；超过六个领域时合并为最多六个边界清晰的分区，不为凑数量重复委派，并行不表示后台运行。

父角色重新获得执行权后，先按问题 ID 汇总 Coverage、Evidence、Conflicts 与 Unresolved gaps，把已返回的有效证据和剩余缺口压缩写入所属角色的现有检查点，再继续取证；不要求宿主逐条交付同轮并行结果，也不等待所有问题闭合才落盘。没有检查点写入权限的角色在当前上下文汇总，不新增文件或改变 owner。Read 仍可用于入口判断、最小分区和局部核实。

追加取证只处理具体未闭合问题，说明缺少的事实影响哪个边界的 repository、outputs/writeScope、直接依赖、跨任务接口或可观察验收。已有来源且没有新冲突的事实直接复用；只有新发现的广域缺口才继续委派，不得对相同 scope 和已闭合问题重复探索。同一问题补证后仍无新增有效证据时，按所属角色的权威链或保守规则收敛，不通过更换关键词、扩大目录或重开整批探索继续调查。不得把“完整理解模块”或“提取全部接口”当作问题。

Explore 已结束但只返回中间状态或部分证据时，保留有效结果，仅对剩余缺口做一轮有界 Read；不使用 SendMessage 续跑，不切换通用 Explore，不重启已完成分区。专用 Explore 不可用时也按同范围局部补读处理；实际调用、读取或写入异常仍作为操作性失败停止。补读后缺少的一般实现细节按所属角色规则记录显式保守假设，无来源的任务关键精确声明不得补造，不能把未完成任务当作成功。

上下文恢复时先读已有检查点，从其中的未闭合问题继续，不重新完整加载合同、输入或 Design 来重建 inventory。局部 Read 只返回“文件未变”且必要正文已不在上下文时，允许一次明确行范围的正文恢复；仍取不到正文则按缺口处理，不反复改变范围、整文件 cat 或搜索目录。各角色只补充自身检查点的组织方式，不重写通用取证规则。

## Plan 交接与 Execute 摘要

`decompose-plan.md` 是 Plan 唯一写入产物，也是探索期间的增量证据检查点和 Execute 的唯一 Plan 交接。成功版本固定包含 `Plan route: ready_for_execute`，以及 `## 范围与证据`、`## 合同台账`、`## 任务边界`、`## 执行策略`、`## 未解决缺口`。缺失外部路径时，同一文件可暂时包含 `Plan route: repository_binding_required` 与四列缺口表；它只用于主 Agent 收集路径，不是 Execute 可消费的成功 Plan。Explore 汇总只把压缩后的覆盖结论、来源、采用依据和保守假设归入这些现有章节；只保留影响任务边界、repository ownership、直接依赖、验收、执行顺序和仓库锚点的范围与来源，不保存 Explore 原始返回、探索策略、完整 inspected-path 清单、批量原文或 Design 复写。fallback 的原因和结论可信度压缩写入 `范围与证据`，不得形成语义暂停 gap。

`合同台账` 固定为 `Contract key | Exact fact | Source | Consumer boundaries / conflict`，标识符、签名、字段、数值和依赖方向逐字保留。每条范围事实和精确合同紧邻其真实来源；同一 contract key 只能保留一个权威事实，来源冲突必须记录采用来源，不能在压缩时发明折中合同。`范围与证据` 记录本次实际涉及修改的仓库及其 `.`、project-relative 或 absolute 路径。`任务边界` 保存每个候选边界的唯一 repository、输出 ownership、直接依赖和验收意图，不预写正式 `TASK-NNN`；候选边界的修改路径跨仓时必须按 repository 继续拆分。只有实际修改仓库就是 `projectRoot` 时才采用 `.`；`projectRoot` 内仓库优先使用 project-relative path，`projectRoot` 外已绑定仓库使用 native normalized absolute path，多仓库场景不得把 `.` 当作覆盖全部仓库的通配符。绝对仓库不可访问时记录 evidence-limited 风险但不阻断成功 Plan。单仓库场景不因仓库约束增加额外拆分。`执行策略` 保存顺序、并行策略、跨仓交接、里程碑、风险和 Verify 重点。成功 Plan 的 `未解决缺口` 固定为 `none`。

Plan 只发布上述成功交接结构，不创建暂停版 Plan 或独立恢复文件；探索中的增量内容保存在同一 Plan 内，不作为阶段交接。输入、读取、写入或调用异常作为操作性失败结束，主 Agent 通过缺失或无效的成功产物识别，不要求 Plan 伪造 route。

`execute-exploration-summary.md` 是 Execute 的持久化证据检查点，固定包含 `## 初始执行增量`，其下记录 `### 探索策略`、`### 已检查路径`、`### 事实与来源`、`### 验收来源映射` 和 `### 未解决缺口`。事实与来源只保存 draft 实际消费的 Plan 合同与 Execute 增量；source map 固定为 `Task field | Contract key | Exact claim | Source / decision`，只记录任务关键精确合同及 repository ownership，可传播 Plan ledger 已保存的原始 Design、仓库或 decision 来源，但不得把 `decompose-plan.md` 本身写成原始来源。没有新增读取或探索时仍保留 Plan 证据映射，并明确写入 `无增量证据。`。Execute 和 Repair 返回成功前必须使 source map 与最终 `tasks.json` 对齐。

Evaluator round N 返回 `execute_repair` 后，主 Agent 以同一 N 调用 Repair；Repair 追加唯一的 `## 第 N 轮修复增量`，然后主 Agent 调用全新独立的 Evaluator round N+1。delta 固定为 `Findings`、`Changed`、`Coupled tasks`、`Evidence added` 四项；`Changed` 使用 `文件:精确位置` 列出全部实际变更，无相应内容写 `none`。Repair 只能修改 findings 指向的位置、必要的 source-map 行和直接耦合范围，不得遗漏实际变更或夹带无关修改。

## Draft 接缝

Execute 和每次 Repair 都严格执行唯一机械接缝：`tasks.json → tasks-only validation → Markdown → render-plan.mjs → full validation → handoff to Evaluator`。所有 validator findings 必须由当前写入角色在本次调用内修完；mechanical-invalid draft 不进入 Evaluator。

三个机械步骤统一使用当前 prompt 的 `projectRoot` 与 `runId`；产物根由脚本自行调用 `paths.mjs` 解析，参数里不出现任何路径拼接：

```sh
node "<pluginRoot>/skills/cos-task-decompose/scripts/validate-plan.mjs" --project-root "<projectRoot>" --run-id "<runId>" --check-tasks-only
node "<pluginRoot>/skills/cos-task-decompose/scripts/render-plan.mjs" --project-root "<projectRoot>" --run-id "<runId>"
node "<pluginRoot>/skills/cos-task-decompose/scripts/validate-plan.mjs" --project-root "<projectRoot>" --run-id "<runId>" --check-only
```

1. 根据 Plan ledger、decisions 与检查点证据写完 `tasks.json` 和 acceptance source map，为每个 task 写入唯一 repository，保证 outputs/writeScope 位于该目录，并保证直接生产者—消费者接口一致；
2. 运行 tasks-only validation；
3. 写完两个解释性 Markdown，作者不手写 managed region；
4. 运行 `render-plan.mjs` 生成 Task Facts 与 DAG；
5. 运行 full validation；
6. 只在 full validation 通过后 handoff to Evaluator；Evaluator 在独立上下文中再次执行机械入口门。

新 draft 在 render 前不运行 full validation。角色直接运行脚本并消费退出结果，不读取 validator、renderer 或 publisher 源码来推断合同。完整校验出现的机械 finding 必须修复并从受影响步骤继续，不能把未渲染时必然出现的 managed-view finding 当作语义问题。

## 阶段 route

- Plan 返回 `ready_for_execute`，或在外部仓库路径未知时返回一次 `repository_binding_required`；后者只回到主 Agent 收集路径，不进入 Execute。
- Execute 和 Repair 只返回 `ready_for_evaluation`。
- Evaluator 的语义 route 只返回 `passed` 或 `execute_repair`；入口机械预检失败时返回操作性结果 `mechanical_gate_failed`，不建立 evaluation route。
- Execute 的 Plan 交接门对两种输入模式都适用；交接缺失、不可读、结构不完整、非 `ready_for_execute` 或 gaps 非 `none` 时属于操作性失败，不视为合法启动。

这四个主角色没有业务失败 route；`repository_binding_required` 是唯一有界输入补全 route。首次启动 prompt 非法、输入或必需产物不可读、写入失败、脚本无法执行、角色异常退出、返回非法 route 或最小产物复验失败，都作为操作性失败直接终止且不发布。正常流程对 Plan 调用一次，仅 repository binding feedback 可用相同参数在全新上下文中额外调用一次；Execute 首次固定使用 `initial`，只允许在 round 1 首次机械入口失败后额外调用一次 `mechanical_correction`。重复调用都不保留 agent ID、不通过消息续接角色。

## Evaluation 路由

`task-decompose-evaluator` Skill 是 `evaluation.json` 字段、finding、notes 和 route 含义的唯一所有者；workflow 不复制其输出协议。

主 Agent 在 Execute 或 Repair 最小复验后直接启动 Evaluator。round 1 首次返回 `mechanical_gate_failed` 时，调用唯一一次 Execute mechanical correction，再重新启动 Evaluator round 1；纠错不占用三次 semantic Repair。round 1 再次机械失败或 round 2–4 机械失败时立即操作性终止。有效语义报告只执行路由：`execute_repair` 进入 Repair；`passed` 仅在 findings 为空时接受并进入正常发布。Evaluator 以 Plan 和其中保存的 Explore 结论为可信基线，只验证 Execute/Repair 是否落实 Plan；仅在 Plan 与 Execute 显式冲突，或 Execute 新增任务关键精确声明却缺少 Plan 依据时例外回源，且回源结论仍服从 Plan 使用的输入模式权威链。

## 轮次与终态

初始 Evaluator 固定为 round 1。Evaluator round N（N=1..3）返回 `execute_repair` 时，以同一 N 调用 Repair，再调用 Evaluator round N+1；因此第三次 Repair 后的最终评审固定为 Evaluator round 4。round 4 仍返回 `execute_repair` 时直接调用 publisher 保守发布；该 evaluation 只会在机械入口通过后生成，publisher 还会执行最终机械校验。除 Plan 的单次 repository binding feedback 外，不再为 Execute、Evaluator、Repair 或新增修复轮次询问用户。

每一轮 Evaluator 都使用全新独立上下文。round 1 在机械通过后全量检查 Plan 到 Execute 的落实关系并 collect-all semantic findings；round 2–4 只读取上一轮 evaluation、四项 Repair delta、改动位置及直接耦合 tasks，不完整重读 Plan、未修改 tasks、未修改 Markdown 或 Design，并继承仍有效的非阻断 notes（绝对 repository 的 `accepted-gap:` note 按当前 `tasks.json` 重算，round 2–4 仅在 `Changed` 涉及 repository、outputs 或 writeScope 时）。当前 Evaluator `passed` 且 findings 为空后 draft 即冻结，主 Agent 立即调用 publisher。

publisher 成功后，主 Agent 必须从最终 `evaluation.json.notes` 提取全部 `accepted-gap:`。正常发布报告评审结果、发布结果、output 路径及 accepted gaps；没有 accepted gap 时不增加空章节。保守发布不改变标准三件套，最新 findings 只保存在当前 `evaluation.json`；最终回复必须标明“保守发布”，逐项精简列出每个未解决 finding 的 ID、位置、影响和建议修复，同时列出 accepted gaps，并给出 evaluation 与 output 路径。`documentation-note:` 只保留在内部报告，不向用户输出。publisher 自身失败仍是操作性失败，不得宣称发布成功。
