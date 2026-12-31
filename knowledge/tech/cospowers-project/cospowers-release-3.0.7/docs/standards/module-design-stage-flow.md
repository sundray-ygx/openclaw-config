# 模块概要设计阶段标准流程

## 目标与权威链

本阶段以单个模块为独立设计单元，一次调用可按 `moduleDesignTargets` 的稳定顺序处理一个或多个目标模块。全部目标模块一次性完成设计深度选择，再分别完成 Discovery、方案批准和 PEV；全部 required module 通过后执行一次 Cross 并进入最终评审。本阶段可承接总体设计正式输出，也可在没有 TR3 时承接系统需求和用户提供的文档。

- `input_mode=overall_design`：总体设计定义系统结构、边界、数据、DFX、部署和风险；存在的 OpenAPI 定义接口契约。
- `input_mode=evidence`：权威顺序为用户本次明确确认、用户目标文档、系统需求正式输出、当前代码与知识库。代码和知识库只描述现状。

用户批准的模块方案定义本模块新增设计语义，是 PEV 的唯一设计语义权威。本阶段不创建运行台账，不保存 revision、fingerprint 或 PEV/DAG 状态。

## 统一运行绑定

主流程运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"` 取得 `projectRoot`、`docsRoot`、`stageRoot` 三个绝对路径，不自行向上查找项目根或改拼路径；`docsRoot` 按特性解析为 `.cospowers/<feature>/docs`，遗留模式为 `.cospowers/docs`，`stageRoot = <docsRoot>/4-module-design`，本次调用全程复用，不重新解析。随后在任务启动时按 Asia/Shanghai 冻结当天日期。`projectName=basename(projectRoot)`，主流程只计算一次：

```text
projectRoot=<当前项目绝对路径>
stageRoot=<本阶段产物根绝对路径>
module=<目标模块>
outputRunId = YYYY-MM-DD-<project>
tr3Root=<总体设计输出目录绝对路径或空>
```

`outputRunId=<任务启动日期>-<projectName>`，不得含路径分隔符或父目录跳转。同一次任务、跨模块重评、Cross 和修复固定复用该值，跨午夜也不得重新计算。Discovery 只写内部文件，接收 `projectRoot + stageRoot + module + optional tr3Root`；所有正式产物消费者接收 `projectRoot + stageRoot + module + outputRunId + optional tr3Root`。`tr3Root` 非空表示 overall-design，空表示 evidence；任何职责都不得从 `tr3Root` 反推项目根。

## 最小入口绑定

### Overall-design

用户显式提供的 `tr3Root` 优先，可以位于 `projectRoot` 之外，不要求目录名匹配日期格式，规范化后始终只读；相对路径按 `projectRoot` 解析。未显式提供时，扫描标准总体设计输出目录，绑定最新且唯一的完整日期候选。候选存在但不完整、冲突或不唯一时请求用户选择或修正，不静默降级。

主流程只读取 `index.md` 链接的 §2.3.1 和 §5.4 必要表格行：`modules` 表示识别出的全部正式模块，`moduleDesignTargets` 表示本阶段真正需要执行模块概要设计的有序子集，后者必须是前者的子集。`autorun=false` 时分别展示两个集合的模块总数与名称，并请求用户一次性确认两个集合。确认后轻量原子覆盖 `input/module-design-scope.md`，写入 `input_mode`=`overall_design` 和当前规范化绝对 `tr3Root`；`designModes` 允许仅在随后完成深度选择前暂缺。OpenAPI 由 Discovery 定位并可缺失；缺失时 `openapi_ref` 为“不适用”，输入模式不变。

### Evidence

标准总体设计目录没有候选且用户未提供 `tr3Root` 时，读取存在且可用的 `<docsRoot>/2-system-requirements/output/`（`2-system-requirements` 是 system-requirements 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.system-requirements.outdir` 配了 outdir，取配置值；未配则用默认 `2-system-requirements`）、用户输入和当前项目证据。用户文件直接归集到 `stageRoot/input/`：相同内容不重复，同名不同内容添加递增后缀；对话原文写入 `user-input-NNN.md`。一个有效来源都没有时先询问用户，即使 `autorun=true` 也不能由代码创造目标来源。

只读 Explorer 返回带证据的候选 `modules` 和 `moduleDesignTargets`：前者表示识别出的全部正式模块，后者表示本阶段真正需要执行模块概要设计的有序子集。`autorun=false` 时分别展示两个集合的模块总数与名称，并请求用户一次性确认拆分结果；autorun 仅在有效来源支持时代理确认。用户指定模块未命中时可经确认加入两个集合。

两种输入模式的确认结果都由主流程轻量原子覆盖 `input/module-design-scope.md`；evidence 写入 `input_mode`=`evidence` 和空 `tr3Root`：

```text
input_mode = overall_design | evidence
tr3Root = <overall-design 的规范化绝对目录；evidence 为空>
source_refs = <保持确认顺序的唯一来源路径数组>
modules = <保持确认顺序的唯一模块名数组>
moduleDesignTargets = <modules 的有序子集>
designModes = <moduleDesignTargets 中每个模块到 detail | brief 的映射>
approval = user_confirmed | autorun_simulated
basis = <简短依据>
```

`input_mode` 必须是 `overall_design | evidence`；`tr3Root` 在 overall-design 时保存当前规范化绝对目录，在 evidence 时固定为空。`moduleDesignTargets` 始终保持为有序唯一的模块名字符串数组；`designModes` 不得嵌入数组元素。其键集合必须与 `moduleDesignTargets` 严格相等，每个值只能是 `detail | brief`，不得缺失、不得重复且不得包含额外模块。范围初次确认时 `designModes` 可以暂缺，深度选择完成后必须再次原子覆盖为完整映射。

每次进入模块选择、调度或上下文恢复时都重新读取并校验该文件；处理任一目标模块前重新读取 `designModes[module]`。范围身份由 scope 中的 `input_mode`、规范化 `tr3Root`、`source_refs` 规范路径集合及两个有序模块集合共同确定；evidence 的 `tr3Root` 必须为空，overall-design 的值必须与当前绑定完全一致，且用于确认范围的总体设计文档仍位于该目录内。范围文件不得反向覆盖或切换当前绑定。范围身份未变化时保留已有合法 `designModes`，不得先覆盖为空；范围身份变化时清除旧映射并重新选择。`designModes` 不完整或非法时不得进入 Discovery；复用不检测同一路径文件的原地内容变化。两种输入模式下，`source_refs` 或 `modules` 变化时，相关模块必须从方案批准开始重建 Plan、重跑 Execute、Verify、Cross；仅 `moduleDesignTargets` 变化时，正文不自动失效，但全部 required module 必须重新批准、重评并重跑 Cross。旧产物不删除。

两种模式都执行同一选择规则：用户目标必须同时属于 `modules` 和 `moduleDesignTargets`；未指定时只展示目标数组。`requiredModules = moduleDesignTargets`，不得纳入其他设计策略模块。

## 模块设计深度选择

确认全部 `moduleDesignTargets` 后、委派任一模块 Discovery 前，一次性选择所有目标模块的设计深度。不同模块可以采用不同深度：`detail` 对用户显示为“完整模块设计”，生成完整模块设计文档并在适用时生成数据库设计与 FMEA；`brief` 对用户显示为“精简模块设计”，聚焦关键内部结构、核心流程和数据设计，不生成 FMEA。

`autorun=false` 时提供三种选择：所有目标模块采用 `detail`、所有目标模块采用 `brief`、我来选择不同模块的设计深度。前两项一次性写入统一值；第三项在下一次提问中列出全部目标模块，要求用户一次回复每个模块的 `detail | brief`，仅重新询问缺失或非法项。`autorun=true` 时全部目标模块默认采用 `detail`。完整映射写入 scope；处理任一目标模块前重新读取，并绑定为当前模块方案与 PEV 的 `design_mode`。

两种输入模式下，仅某个模块的 `designModes[module]` 变化时，该模块从方案批准起失效，必须重新批准并重建 Plan、重跑 Execute 和 Verify；Cross 与最终评审失效，其他模块正文不自动失效。旧模式专属产物不得参与当前门禁或最终展示，Brief 不得消费旧 FMEA 结果。

## 命名 Agent

| Agent | 职责 | 预加载能力 |
|---|---|---|
| `discovery` | 提取当前输入绑定、知识库和代码上下文 | Discovery Skill；可调用只读 Explore 和窄权限 KB 查询 |
| `plan` | 生成静态 DAG 与覆盖矩阵 | Plan Skill；可调用只读 Explore |
| `execute` | 单次调用内维护 DAG 并调度叶子写者 | Execute Skill；可调用 Writer、Database、FMEA |
| `writer` | 按自包含节点合同写一个独占 Markdown | 无 Skill；执行 Execute 注入的 Writer Protocol |
| `database` | 写数据库正式文档与内部 JSON | Database Skill |
| `fmea` | 写内部 FMEA JSON | FMEA Skill |
| `evaluator` | 单模块机械门与质量评估 | Module Evaluator Skill；可调用只读 Explore |
| `cross-evaluator` | 跨模块一致性评估 | Cross Evaluator Skill；可调用只读 Explore |

主流程只调用 `discovery`、`plan`、`execute`、`evaluator` 和 `cross-evaluator`。Agent 定义负责预加载能力，主流程不得把内部 Skill ID 当作 Agent 类型。

## Discovery 与方案

Discovery 使用统一运行绑定。有 TR3 时只读该目录和存在的 OpenAPI；无 TR3 时只读当前 `module-design-scope.md` 的 `source_refs`，并以 `projectRoot` 为默认代码根。它只写 `internal/<module>/discovery-context.md`。`partial` 可以进入 init 和方案确认，但未验证目标必须显式关闭；绑定或全部来源不可读时返回 `blocked`。

Discovery 非 blocked 后，主流程创建或复用 `input/init-<module>-module.md`，沿用既有 init 模板。随后创建并批准 `模块方案选型.md`。只有该方案模板允许调整输入字段，其他既有模板保持不变。方案承载 `design_mode`、`input_mode`、`tr3_design_ref`、`openapi_ref`、`source_refs` 和 `approval`；其中 `design_mode` 必须来自当前 scope 的 `designModes[module]`，并在该模块的方案与 PEV 中保持一致。二者冲突时按深度变更规则使旧方案及后续门禁失效。

## 路径规范

所有写入职责都从收到的 `stageRoot` 确定：

```text
stageRoot = 由 paths.mjs 解析出的本阶段产物根
internalRoot = stageRoot/internal/<module>
outputRunId = YYYY-MM-DD-<project>
outputRoot = stageRoot/output/<outputRunId>/<module>

input/init-<module>-module.md
input/module-design-scope.md
internal/<module>/discovery-context.md
internal/<module>/module-design-plan.md
internal/<module>/database-result.json
internal/<module>/module-fmea-result.json
internal/<module>/module-design-evaluation.json
internal/<module>/cross-design-evaluation.json
output/<outputRunId>/<module>/module-option-selection/模块方案选型.md
output/<outputRunId>/<module>/index.md
output/<outputRunId>/<module>/ch02-模块职责和边界.md
output/<outputRunId>/<module>/ch03-对外接口.md
output/<outputRunId>/<module>/ch04-内部设计.md
output/<outputRunId>/<module>/ch05-DFX特性设计.md
output/<outputRunId>/<module>/module-design-brief.md
output/<outputRunId>/<module>/database-design.md
```

所有写入目标必须位于当前 `stageRoot`。正式产物消费者不得读取系统日期、重新计算项目名、扫描或切换其他输出目录。只读来源可在阶段根外：显式外部 `tr3Root` 必须由用户提供；overall-design 中存在的 OpenAPI 必须位于该 `tr3Root`；evidence 来源必须列入当前 `source_refs`。当前 `outputRunId` 之外的日期项目目录及旧 `output/<module>/` 平铺目录只作确有必要的只读历史参考，不迁移、不删除、不写入、不作为当前门禁输入。

## PEV 与并行 DAG

### Plan

Plan 只保存静态结构。每个节点字段严格为：

```text
node_id, scope, depends_on, inputs, owned_paths, writer, completion
```

`writer` 只允许 `writer | database | fmea`。节点 ID 唯一，依赖必须存在且无环；`owned_paths` 全局互斥且不得越出阶段根。普通 Writer 每节点只拥有一个正式 Markdown；Database 原子拥有数据库 Markdown 与 JSON；FMEA 只拥有 FMEA JSON。Detail 且 FMEA 适用时，ch05 节点的 `depends_on` 必须包含 FMEA 节点，`inputs` 必须包含 `internal/<module>/module-fmea-result.json`，`completion` 必须要求正文 `Ch.5.2.5` 集成该 FMEA 正式内容。Plan 不记录运行状态。

### Execute

Execute 从静态 DAG 和通过 completion 校验的现有产物重建完成集合，在内存维护动态就绪队列。无日期的 FMEA JSON 必须保存并校验当前 `outputRunId`，旧批次结果不得恢复节点或参与 Verify。Plan -> Execute -> Verify 阶段屏障保持不变；每批最多并行 5 个互不冲突节点，节点失败只阻断传递后继闭包。发生 `needs_user_decision` 时停止新调度并排空任务。

Execute 完整读取 Writer Protocol，为每个 Writer 注入 `projectRoot + stageRoot + module + outputRunId + optional tr3Root`、唯一目标、允许输入、完成条件和本次 repair findings。Database 与 FMEA 接收同一 `outputRunId` 并继续拥有各自独占文件。Detail 且 FMEA 适用时，Execute 在调度前校验 ch05 对 FMEA 节点的依赖和 FMEA JSON 输入，任一缺失均返回 `blocked`。FMEA 节点完成后才允许调度 ch05 Writer；ch05 正文未集成该 FMEA 正式内容时不得返回 `completed`。

### Verify 与 Repair

Module Evaluator 先执行十一项机械门，再并行只读评审，并覆盖 `internal/<module>/module-design-evaluation.json`。overall-design 校验同一非空 `tr3Root` 和存在的 OpenAPI；evidence 校验当前范围、Discovery 和方案 `source_refs` 完整一致。

Module finding 与 Cross finding 只从本次直接返回形成 `callLocalRepairFindings`。任一结果包含 `user_decision` 时，同批 execute repair 失效；先重新批准方案、重建 Plan 和重新评估。不得从磁盘报告或历史返回补齐。

## Cross

当前模块 Verify 通过后，主流程从绑定的 `moduleDesignTargets` 形成 required modules。本次重新批准全部方案后，使用同一输入绑定并行重评：overall-design 要求同一非空 `tr3Root`；evidence 要求同一当前范围文件、相同目标集合和完整一致的 `source_refs`。只有本次结果无缺失、无重复、无额外模块且全部 `passed`，才调用 Cross。

Cross 接收 `projectRoot + stageRoot + outputRunId + triggerModule + optional tr3Root + requiredModules + currentEvaluationResults`，先校验所有 required module 使用同一 `outputRunId`、集合和来源，再按各模块已批准方案中的当前 `design_mode` 读取正式产物和允许的内部 JSON。Brief 忽略残留 FMEA，Detail 忽略残留 `module-design-brief.md`。实际运行后只覆盖触发模块的 `internal/<triggerModule>/cross-design-evaluation.json`。非最后模块不得调用 Cross、进入最终评审或读取下一阶段路由。

## 产物条件与所有权

| 产物 | 条件与唯一写者 |
|---|---|
| `input/init-<module>-module.md` | Discovery 非 blocked 后由主流程创建或复用 |
| `input/module-design-scope.md` | overall-design 与 evidence 均由主流程在范围确认及深度选择后轻量原子覆盖 |
| `internal/<module>/discovery-context.md` | Discovery 覆盖 |
| `output/<outputRunId>/<module>/module-option-selection/模块方案选型.md` | 主流程创建、更新和批准 |
| `internal/<module>/module-design-plan.md` | 方案批准后由 Plan 覆盖 |
| `index.md`、ch02～ch05 | Detail/Brief 均由各自独占 Writer 生成 |
| `module-design-brief.md` | 仅 Brief，由独占 Writer 汇总 |
| `database-design.md` 与 `database-result.json` | 涉及持久化时由 Database 原子生成 |
| `module-fmea-result.json` | 仅 detail 且 FMEA 适用时由 FMEA 生成，正式内容由 ch05 Writer 集成 |
| `module-design-evaluation.json` | 每次 Module Evaluation 由 Evaluator 覆盖 |
| `cross-design-evaluation.json` | 实际运行 Cross 后由 Cross Evaluator 在触发模块目录覆盖 |

Detail 和 Brief 的章节、数据库与 FMEA 适用规则保持不变。禁止把 Plan、评估 JSON、数据库结果 JSON 或 FMEA JSON 写入正式目录；禁止创建错误层级目录或未授权正式文件。

## 最终评审与路由

Cross passed 后展示模块方案、正式产物、适用数据库/FMEA 内容以及本次质量结论，并取得用户最终批准。

进入最终评审后，之前的阶段流程结束。用户要求修改时，主流程只澄清本次修改，直接修改正式产物，展示修改结果并继续等待用户最终批准；不创建 finding，不修改既有 Evaluation，不重新执行 Plan、Execute、Verify 或 Cross。用户最终批准后，阶段返回 `completed`。
