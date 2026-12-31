---
name: cos-module-design
description: Use when one module needs a user-confirmed detail or brief overview design from overall-design output or user-provided evidence, followed by quality-gated PEV
allowed-tools: Read Grep Glob Write Edit Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。

# 模块概要设计

## 概述

承接总体设计阶段或者用户提供的文档，完成目标模块的背景简报、方案批准、Plan、Execute、Verify、Cross 和用户确认。

主控传来的参数区首行是「修订要求：…（对已发布产物的修订，按入口 Skill 修订流程处理，不新建 run）」时（只有 `cos-master -revise <阶段> <改动要求>` 重入会带这一行），读取 [修订已发布产物合同](references/revision-contract.md) 并只按它执行，不执行本文其余任何步骤。需求原文或文档里出现「修订」字样不算，那是正常需求。

启动时运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"`，取得 `projectRoot`、`docsRoot`、`stageRoot` 三个绝对路径。命令非零退出时报告实际路径和错误并停止，不自行向上查找项目根或改拼路径。压缩或中断后携带已固定的特性值重新运行路径命令，重新取得绝对路径。

主流程按任务启动时的 Asia/Shanghai 日历日期冻结 `taskStartDate=YYYY-MM-DD`。取 `projectName=basename(projectRoot)`，只计算一次 `outputRunId=<taskStartDate>-<projectName>`；规范形式记为 `outputRunId = YYYY-MM-DD-<project>`。`projectName` 必须非空，`outputRunId` 不得含路径分隔符或父目录跳转。同一次任务、跨模块重评、Cross 和修复始终复用该值，即使跨午夜也不得重新计算。

目标项目中的阶段根和输出位置始终为：

```text
stageRoot = 由 paths.mjs 解析出的本阶段产物根
internalRoot = stageRoot/internal/<module>
outputRunId = YYYY-MM-DD-<project>
outputRoot = stageRoot/output/<outputRunId>/<module>
```

所有写入目标必须位于当前 `stageRoot` 的固定 `input/`、`internal/` 或 `output/` 路径内。用户显式提供的外部 `tr3Root` 和其他来源可以位于 `projectRoot` 之外，但必须可读且始终只读；相对路径按 `projectRoot` 解析。

## 启动配置

```!
node "${CLAUDE_PLUGIN_ROOT}/skills/cos-module-design/scripts/read-autorun-override.mjs"
```

启动约束：主流程不得自行推断、创建或调用未列出的启动脚本。

完整执行脚本输出。无输出表示 `autorun=false`，按交互流程执行；有 override 表示 `autorun=true`，按授权代理决策，但不得伪造外部事实或质量通过。

## 最小入口绑定

主流程只建立最小绑定，不读取 OpenAPI 正文。`tr3Root` 始终显式存在于调用合同中：非空表示 `input_mode=overall_design`，空表示 `input_mode=evidence`。

### 总体设计分支

1. 用户显式提供 `tr3Root` 时优先绑定。规范化后必须是可读绝对目录，可以位于 `projectRoot` 之外，不要求目录名匹配 `YYYY-MM-DD-<project>`，并且全程只读。
2. 用户未显式提供时，在 `<docsRoot>/3-overall-design/output/` 下识别名称匹配 `YYYY-MM-DD-<project>` 的目录，按日期降序绑定最新且唯一的完整目录（`3-overall-design` 是 overall-design 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.overall-design.outdir` 配了 outdir，取配置值；未配则用默认 `3-overall-design`）。
3. 完整目录必须能由 `index.md` 的章节链接唯一定位总体设计模块清单与模块设计要求。候选存在但内容残缺、冲突或最新候选不唯一时，咨询用户选择或修正，不得自行选择，也不得静默切换到 evidence。
4. 只读取 `§2.3 模块划分` 和 `§5. 模块设计说明` 的必要表格行，从 §2.3 生成识别出的全部正式模块 `modules`，从 §5 生成本阶段真正需要执行模块概要设计的子集 `moduleDesignTargets`。两个集合都是保持原顺序的唯一模块名数组，`moduleDesignTargets` 必须是 `modules` 的子集；缺失、重复或孤立模块时咨询用户提供输入。`autorun=false` 时展示`modules` 与 `moduleDesignTargets` 的模块总数与名称，并请求用户一次性确认这两个集合。
5. 范围确认后由主流程轻量原子覆盖 `stageRoot/input/module-design-scope.md`，保存 `input_mode`=`overall_design`、当前规范化绝对 `tr3Root`、该目录内已确认总体设计文档的 `source_refs`、`modules`、`moduleDesignTargets`、确认方式和简短依据；`designModes` 只允许在随后完成模块设计深度选择前暂缺。复用时这些来源必须仍属于当前绑定的 `tr3Root`，范围文件不得反向覆盖或切换当前绑定的 `tr3Root`。
6. OpenAPI 的实际路径、解析和完整性校验由 Discovery 负责。OpenAPI 可以缺失；缺失不改变 `input_mode=overall_design`，后续将 `openapi_ref` 记为“不适用”。

### 无总体设计分支

标准目录完全没有候选且用户没有显式 `tr3Root` 时，进入 `input_mode=evidence`，并固定 `tr3Root` 为空。单份总体设计文档、摘录或附件不构成 TR3 输出目录，按用户输入处理。

1. 收集 `<docsRoot>/2-system-requirements/output/` 中存在且可读的系统需求正式输出、用户输入以及当前项目证据（`2-system-requirements` 是 system-requirements 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.system-requirements.outdir` 配了 outdir，取配置值；未配则用默认 `2-system-requirements`）。系统需求保持原位只读；不可用时记录原因，只要仍有其他有效来源就继续。
2. 用户提供的文件或附件直接归集到 `stageRoot/input/`，保留文件名；内容完全相同的不重复，同名但内容不同的文件添加递增后缀，不覆盖已有输入。对话中的一句话也是有效来源，按原文写入下一个未占用的 `input/user-input-NNN.md`。
3. 一个有效来源都没有时先询问用户提供至少一句目标描述，不直接返回 `blocked`。即使 `autorun=true` 也必须询问用户，不能把代码现状自行升级为目标来源。
4. 委派只读 Explorer，依据 [模块拆分协议](references\evidence-module-decomposition-protocol.md) 、有效来源和当前项目文件返回带稳定证据、未确定项和搜索范围的候选 `modules` 与 `moduleDesignTargets`。Explorer 只发现并推荐，不独自决定正式范围。
5. `autorun=false` 必须展示模块拆分结果，包括 `modules` 与 `moduleDesignTargets` 的模块总数与名称，并请求用户一次性确认拆分结果；`autorun=true` 可在有效来源明确支持时代理确认并记录依据。用户指定模块未命中时，展示搜索范围与影响；用户可确认把它加入两个集合，autorun 不得在缺少来源证据时扩张范围。
6. 范围确认后由主流程轻量原子覆盖 `stageRoot/input/module-design-scope.md`，保存 `input_mode`=`evidence`、空 `tr3Root`、`source_refs`、`modules`、`moduleDesignTargets`、确认方式和简短依据；`designModes` 只允许在随后完成模块设计深度选择前暂缺。

无 TR3 时的权威顺序为：用户本次明确确认 > 用户提供的目标文档 > 系统需求正式输出 > 当前代码与知识库。代码和知识库只描述现状，不能自动成为设计目标；冲突或目标无法唯一决定时请求用户确认。

`module-design-scope.md` 在两种输入模式下使用同一轻量合同：`input_mode` 必须是 `overall_design | evidence`；`tr3Root` 在 overall-design 时保存当前规范化绝对目录，在 evidence 时固定为空。`source_refs`、`modules` 和 `moduleDesignTargets` 都是保持确认顺序的字符串数组；模块名必须非空、唯一且不含路径分隔符，`moduleDesignTargets` 必须是 `modules` 的子集。`moduleDesignTargets` 始终保持为有序唯一的模块名字符串数组，不得把设计深度写入数组元素。`designModes` 是模块名到设计深度的映射，键集合必须与 `moduleDesignTargets` 严格相等，每个值只能是 `detail | brief`，不得缺失、不得重复且不得包含额外模块。该文件不保存 PEV、DAG 或已设计状态。

每次进入模块选择、模块调度或上下文恢复时，主流程都必须重新读取并校验 `module-design-scope.md`。范围身份由 scope 中的 `input_mode`、规范化 `tr3Root`、`source_refs` 规范路径集合以及有序的 `modules`、`moduleDesignTargets` 共同确定。范围身份未变化时保留已有合法 `designModes`，不得先覆盖为空；范围身份变化时清除旧映射并重新选择。`designModes` 不完整或非法时必须重新完成深度选择，不得进入 Discovery。两种输入模式下，`source_refs` 或 `modules` 变化时所有相关模块从方案批准起失效，必须重新批准、重建 Plan、重跑 Execute、Verify 和 Cross；仅 `moduleDesignTargets` 变化时，已有正文不自动失效，但全部 required module 必须重新批准、重评并重跑 Cross。两种范围变化都使最终评审失效，且不删除旧产物。

用户已指定模块时，校验其同时存在于 `modules` 且属于 `moduleDesignTargets`；未指定时只展示 `moduleDesignTargets` 供选择。本阶段按 `moduleDesignTargets` 稳定顺序调度目标模块，单次调用可处理一个或多个目标模块，设计完成的模块按稳定顺序标记为已设计。Cross 的集合固定为 `requiredModules = moduleDesignTargets`，不得把其他设计策略模块加入本阶段门禁。

## 模块设计深度选择

- `detail` 对用户显示为“完整模块设计”：生成完整的模块设计文档，覆盖模块职责、接口交互、内部结构、数据设计和 DFX；适用时生成数据库设计与 FMEA。
- `brief` 对用户显示为“精简模块设计”：只完成关键的模块内部结构、核心流程和数据设计；其他章节仅保留必要说明，不生成 FMEA。

`autorun=false` 时确认全部 `moduleDesignTargets` 后、委派任一模块 Discovery 前，一次展示以下三种选择：

> 1. 所有目标模块采用完整模块设计（`detail`）：生成完整的模块设计文档，覆盖模块职责、接口交互、内部结构、数据设计和 DFX；适用时生成数据库设计与 FMEA
> 2. 所有目标模块采用精简模块设计（`brief`）：只完成关键的模块内部结构、核心流程和数据设计；其他章节仅保留必要说明，不生成 FMEA
> 3. 为不同目标模块分别绑定不同的设计深度

用户选择 1 或 2 时，一次性为全部目标模块写入相同值。选择 3 时，在下一次提问中列出全部 `moduleDesignTargets`，要求用户一次回复每个模块的 `detail | brief`；只接受精确模块名，仅重新询问缺失或非法的模块，不得为其静默设置默认值。模块说明可以附带数据库与 FMEA 的已知适用性，但不能代替设计深度。

`autorun=true` 时默认所有模块采用完整模块设计（`detail`），一次性绑定全部目标模块且不再询问用户。

全部深度合法后，主流程再次原子覆盖 `module-design-scope.md`，写入完整 `designModes` 及原有范围确认信息。处理任一目标模块前重新读取该映射，将 `designModes[module]` 绑定为当前模块的 `design_mode`；后续该模块的模块方案和 PEV 均使用该值。

## 模块调度

- `autorun=true`：一次性循环处理全部 `moduleDesignTargets`，全部模块 Verify 通过后执行一次 Cross 门禁。
- `autorun=false`：用户已指定模块时使用经校验的单个目标模块 `module` ，未指定模块时，列出 `moduleDesignTargets` 并请求用户选择本轮需要设计的单个目标模块 `module` 。按照重新读取的 `designModes[module]` 完整执行该模块的设计流程，不再逐模块询问深度。完成一个模块的完整设计后，若仍有未设计模块，展示 `moduleDesignTargets` 全表，用“已设计”或“未设计”标记当前状态，询问用户选择下一个未设计目标模块，或选择“完成，退出”。继续时重新读取该模块深度并循环执行完整设计流程；选择“完成，退出”或全部已设计时，进入收尾，展示当前状态。非最后模块不得委派 Cross、不得进入用户最终评审、不得读取 `workflow.driveMode`；最后一个待设计模块 Verify 通过后触发一次 Cross 门禁。

## Discovery 与背景情况简报

请求用户确定本轮要设计的单个目标模块 `module` 后，委派 Discovery 给 `cospowers-module-design:discovery`，只传 `projectRoot=<当前项目绝对路径>`、`stageRoot=<本阶段产物根绝对路径>`、`module=<目标模块>` 与 `tr3Root=<总体设计输出目录绝对路径或空>`。预加载逻辑由命名 Agent 定义完成，主流程不得把内部能力标识当作 Agent 类型。主流程读取其唯一交接 `internal/<module>/discovery-context.md`：`sufficient` 继续，`partial` 只使用有稳定来源的证据并保留未验证项，`blocked` 时不创建 init。

### 预填并完善背景情况简报

进入背景情况简报澄清前检查 `<docsRoot>/0-draft-solution/`（`0-draft-solution` 是 draft-solution 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.draft-solution.outdir` 配了 outdir，取配置值；未配则用默认 `0-draft-solution`）。目录不存在时直接跳过；目录存在时读取 `draft-solution-ref.json` 指向的方案初稿，文件可读则作为本次澄清的可选参考，否则同样跳过。跳过不阻塞、不改变原流程、不新增门禁；Discovery 不读取方案初稿。

Discovery 非 blocked 后，创建或复用 `input/init-<module>-module.md`，严格沿用 `<projectRoot>/.cospowers/templates/4-module-design/init-module-design-template.md` 的 §0～§8。只用最小入口绑定、Discovery 交接、用户补充和可读方案初稿中与当前模块直接相关的方案方向预填；方案初稿只作参考，不能覆盖当前 TR3、任务书或用户确认来源。保留已有用户内容，冲突先登记，未验证项不得写成事实。

`autorun=false` 加载并完整执行 `cospowers-master:grill-with-docs`，围绕 Init §0～§8 中会影响模块职责、边界、关键约束、DFX或方案判断的未关闭内容进行澄清。按依赖分轮，相互独立的当前 frontier 问题每批展示 3～5 个，不足 3 个时全部展示；依赖尚未关闭的问题留到后续轮次。每个问题提供推荐答案、证据和影响，收到本批回答后一次性写回 init；普通空白可写“未知”“未发现”或“不适用”。frontier 清空后请求用户明确批准 init。`autorun=true` 可用稳定证据自动补全并记录代理批准依据，不得覆盖用户内容。

当前模块的 `designModes[module]` 尚未合法绑定，或输入绑定、目标模块、Discovery 非 blocked、init 批准任一条件未满足时，不得进入模块方案。

## 模块方案确认

在 `outputRoot/module-option-selection/模块方案选型.md` 创建或更新方案，使用 `<projectRoot>/.cospowers/templates/4-module-design/design/module-design/模块方案选型.md`。方案必须写明目标与排除项、硬约束、候选与统一准则、选择依据、风险、DFX 取舍及接口、数据、部署、测试影响。存在可读方案初稿时只在本节澄清和选型中按需参考；实际采纳内容写入模块方案，进入 PEV 后 Plan、Execute、Verify 和 Cross 不再读取方案初稿。

方案固定承载：

| 字段 | 取值 |
|---|---|
| `design_mode` | `detail` 或 `brief` |
| `input_mode` | `overall_design` 或 `evidence` |
| `tr3_design_ref` | 总体设计精确路径，或“不适用” |
| `openapi_ref` | Discovery 确认的 OpenAPI 精确路径，或“不适用” |
| `source_refs` | 至少一个稳定来源路径 |
| `approval` | `user_confirmed` 或 `autorun_simulated` |

`input_mode=overall_design` 时，`source_refs` 至少包含总体设计文档，并按实际情况加入同一 `tr3Root` 内的 OpenAPI 和用户明确补充的输入。`input_mode=evidence` 时，方案的 `source_refs` 必须与当前 `module-design-scope.md` 完整一致。OpenAPI 为“不适用”时不执行路径或同根校验，但接口目标必须有已批准来源或明确“不涉及”结论。

`approval` 写入前不得存在 `[待确认]`。`autorun=false` 仅在用户明确批准后写 `user_confirmed`；`autorun=true` 写 `autorun_simulated` 并记录依据。批准方案是 PEV 的唯一设计语义权威。

创建、复用或重新批准方案前，`designModes[module]` 必须与当前模块方案的 `design_mode` 一致。映射变化或二者冲突时，重新批准该模块方案并重跑该模块 PEV；Cross 与最终评审失效。

## PEV

当前模块始终使用同一 `projectRoot + stageRoot + module + outputRunId + optional tr3Root`。Discovery 不读取正式产物，也不接收 `outputRunId`；Plan、Execute、Writer、Database、FMEA、Module Evaluator 和 Cross 显式接收主流程冻结的 `outputRunId`。它们从收到的 `stageRoot` 定位阶段根，再从 `outputRunId` 定位本次正式目录；不得读取系统日期、重新计算项目名、扫描或切换其他输出目录。主流程不传路径清单，也不保留台账、正文版本或 DAG 运行状态。每个模块的产物输出到对应模块的 `internalRoot`、`outputRoot` 目录下，不同模块不得混用。

1. **Plan**：委派 Plan 给 `cospowers-module-design:plan`，只传 `projectRoot`、`stageRoot`、`module`、`outputRunId` 与可空 `tr3Root`。它作为唯一写者原子覆盖 `internal/<module>/module-design-plan.md`，输出静态 DAG、覆盖矩阵、输入和文件所有权。
2. **Execute**：委派 Execute 给 `cospowers-module-design:execute`，只传 `projectRoot`、`stageRoot`、`module`、`outputRunId` 与可空 `tr3Root`。它在本次调用内维护动态就绪队列，按静态 DAG 最多并行 5 个互不冲突节点；失败只阻断传递后继闭包，独立节点继续。
3. **Verify**：委派 Module Evaluator 给 `cospowers-module-design:evaluator`，只传 `projectRoot`、`stageRoot`、`module`、`outputRunId`、可空 `tr3Root` 与 `mode=full | scoped-rereview`。它先执行机械门，再并行只读评审，原子覆盖 `internal/<module>/module-design-evaluation.json`，主流程只消费本次直接返回值。

主流程在本次任务内为每个模块维护单调累计的 `moduleVerifyRound`：每增加一次有效评估递增一次，不因开始新的 Verify 修复链或 Cross 前的 required module 重评而重置，仍不落盘。Module Evaluator 本次 `failed` 时先检查 findings 和当前轮次。若任一 Module 结果含 `user_decision`，该结果中的全部 execute_repair 立即停止并失效，必须先修改方案、重新批准、重建 Plan 并重新评估。Module Evaluator 最多执行三轮有效评估，首次评估计第一轮；第三轮仍 `failed` 时停止自动修复，展示剩余 findings、证据和影响，不声称当前模块 Verify 通过。未达到上限且结果不含 `user_decision` 时，才把 Module Evaluator 本次直接返回且 `route=execute_repair` 的 finding 组成 `callLocalRepairFindings`，按 Owner 启动新的 Execute；不得从磁盘报告或历史返回值补齐。

仅当所有 `execute_repair` 对应的新 Execute 均返回 `completed` 时，才递增 `moduleVerifyRound` 并重新委派 Module Evaluator。`blocked` 不消耗轮次，主流程展示阻塞原因和解除条件并停止自动循环，条件解除后以同一轮次恢复。

## Cross 门禁

当前模块 Verify 通过后，按最小入口绑定一次性推导 required module 集合，即 `requiredModules = moduleDesignTargets`。随后按稳定顺序定位这些模块的方案并在本次调用重新批准；历史 approval 只帮助定位候选，不能满足本次门禁。

每个模块只有在当前 `outputRunId` 下的方案被本次用户批准或 autorun 代理批准后，才能使用同一输入绑定重评。所有 required module 使用同一 `outputRunId`；`input_mode=overall_design` 时所有模块绑定同一非空 `tr3Root`；`input_mode=evidence` 时所有模块绑定当前同一 `module-design-scope.md`，方案 `source_refs` 与其完整一致。全部 required module 本次批准完成后，一次性并行委派各模块 Evaluator，并只收集本次直接返回结果。只有全部本次返回值均为 `passed`，才委派 Cross 给 `cospowers-module-design:cross-evaluator`，传 `projectRoot`、`stageRoot`、`outputRunId`、`triggerModule`、可空 `tr3Root`、`requiredModules` 与 `currentEvaluationResults`。

主流程在本次任务内为当前 `requiredModules` 集合维护单调累计的 `crossVerifyRound`：每增加一次有效评估递增一次，不因开始新的 Cross 修复链而重置，仍不落盘。非最后模块不得委派 Cross、不得进入用户最终评审、不得读取 `workflow.driveMode`。Cross 本次 `failed` 时先检查 findings 和当前轮次。任一 Cross 结果含 `user_decision` 时，该结果中的所有 execute repair 都停止并作废；先完成受影响方案修改、重新批准、重建 Plan 和重新评估。Cross Evaluator 最多执行三轮有效评估，首次评估计第一轮；第三轮仍 `failed` 时停止自动修复，展示剩余 findings、证据和影响，不声称 Cross 通过。未达到上限且结果不含 `user_decision` 时，才对每个 `repairOwners` 中的 Owner，把同一个 `route=execute_repair` finding 原样不变放入各自 `source=cross` 的 `callLocalRepairFindings`；不得改写为单模块 finding。不得用磁盘 Cross 报告或历史返回值补齐当前修复与门禁。

修复完成后，只重新批准并重评本次 finding 实际影响的模块，不重评本次未被任何 finding 触及的模块。其余模块直接沿用其上一次 `passed` 结论并同样计入本次 `currentEvaluationResults`，使键集合仍与 `requiredModules` 严格相等。只有 `requiredModules` 全部本次结论均为 `passed`，才递增 `crossVerifyRound` 并重跑 Cross。`blocked` 不消耗轮次，主流程展示阻塞原因和解除条件并停止自动循环，条件解除后以同一轮次恢复。Cross 的审计副本固定为触发模块的 `internal/<module>/cross-design-evaluation.json`。

## 评审与收尾

Cross `passed` 后，展示模块方案、Detail 或 Brief 正式产物、适用数据库设计与 FMEA 集成内容，以及本次 Module/Cross 结论和路径。`autorun=false` 时明确请求用户最终批准；init 或方案批准不得替代最终评审。

进入最终评审后，之前的阶段流程结束。用户要求修改时，主流程只澄清本次修改，直接修改正式产物，展示修改结果并继续等待用户最终批准；不创建 finding，不修改既有 Evaluation，不重新执行 Plan、Execute、Verify 或 Cross。用户最终批准后，阶段返回 `completed`。

`autorun=true` 可代理最终评审并记录依据，但不能模拟质量通过。
