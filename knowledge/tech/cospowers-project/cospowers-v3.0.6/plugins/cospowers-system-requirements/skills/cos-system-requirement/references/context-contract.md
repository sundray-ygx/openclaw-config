# 系统需求上下文合同

`internal/<runId>/requirements-context.md` 是本次运行的共同交接文档。目标与证据在同一文件中复用，但必须分节记录：目标决定需求语义，证据只说明事实和依据。每个 run 使用自己的 Context，不覆盖其他 run。

## 必须包含

1. **运行信息：** 以下字段各占一行：

   - `runId:`；
   - `runMode: interactive | autorun`；
   - `requirementInput:`、`templatePath:`、`candidateRoot:`、`outputRoot:`；
   - `frontier: open | none`；
   - `grillResult: asked | user_confirmed | autorun_proxy`；
   - `authorability: passed | needs_exploration | needs_user_decision | blocked`。

   四个路径字段使用初始化时冻结的绝对路径。`templatePath` 指向本 run 唯一采用的系统需求模板；`candidateRoot` 固定为 `<stageRoot>/internal/<runId>/candidate`，`outputRoot` 固定为 `<stageRoot>/output/<runId>`。Context 落盘后，不为适配后续任务或检查器修改这些路径。

   交互模式等待问题回答或需求摘要确认时使用 `grillResult: asked`，完成需求对齐后使用 `grillResult: user_confirmed`。无人值守模式从 Context 初始化开始使用 `grillResult: autorun_proxy`；该值只表示决定方式，处理是否完成由 `frontier` 与 `authorability` 共同判断。

   交互模式的 Context 必须在 `grill-with-docs` 第一批问题输出前落盘，并在每次问题、答案或确认后更新。无人值守模式必须在首次代理决定前落盘，并在每次代理决定后更新。
2. **已确认目标：** 用户、角色、场景、包含与排除范围、业务规则、重要异常、优先级、验收方向和强制 DFX。
   量化 DFX 记录指标、目标值与单位、适用条件和来源。沿用平台基线时记录具体基线及其适用范围，不只写“沿用现有能力”；非量化要求写成可客观验证的约束。不适用时说明业务或系统边界上的理由，输入未提供目标不等于不适用。
3. **需求语义审计：** 记录已检查的语义维度和当前 frontier 的具体问题。零问题时记录目标唯一的依据；代理关闭问题时，关联对应的已关闭决定。问题尚未关闭时使用 `frontier: open` 和 `authorability: needs_user_decision`，全部关闭后使用 `frontier: none`。交互模式还要记录向用户展示的需求摘要和明确确认结论。
4. **已关闭决定：** 每项记录问题、`decisionMode: user | autorun_proxy`、结论、依据、影响和关联 Evidence；模拟决定标记 `[AUTORUN-SIMULATED]`。
5. **Discovery Evidence：** 先记录需求材料的已分析范围、未分析范围、覆盖结论和原因，再记录稳定 `EVD-NNN`、来源类别、事实、引用位置、对本次目标的影响和置信度。材料 Evidence 使用标题、需求 ID、页码或内容范围作为可回查锚点；定向补查还要记录缺口、实际搜索范围和是否得到新证据。
6. **冲突、风险与技术未知：** 已知、未知、当前无法确认的原因、风险、后续核实阶段与方法、失败影响和不能降低的业务目标。
7. **可写作结论：** `passed | needs_exploration | needs_user_decision | blocked`，以及尚未关闭的具体缺口。

目标优先级依次是：当前用户决定、`requirementInput` 中明确表达的目标、用户指定的目标补充材料、上下文中已经确认的归纳。输入没有提到的内容不构成目标结论。代码、历史实现和参考方案只能进入 Evidence，除非被前述目标来源明确采用。

## Evidence 要求

每条 Evidence 只表达一个事实并给出可重新打开的文件、符号、材料章节或稳定知识库引用。需求材料的内容地图覆盖产品目标、范围、场景、规则、状态、权限、异常、约束、适用 DFX 和验收目标，但不复制大段原文。材料与代码冲突时并列记录，不擅自选择目标；低置信度推断必须说明替代解释和风险。

历史需求标记适用范围和本次可能的延续、变更或废弃；当前实现说明已有能力、限制和缺口；补充材料说明它是目标输入还是仅供参考。

## 技术未知

技术未知至少写清：当前已知事实、未知内容、为什么现在无法确认、对需求的风险、后续核实阶段、核实方法或完成条件、核实失败的影响，以及不允许降低的业务目标。它不能代替真实目标选择。

适用的量化 DFX 目标尚未确定时，作为需求待决处理，不能用“无目标值”或“后续确认”作为技术未知关闭。目标已经明确但能否达到尚未验证，可以按技术未知记录。

## 可写作检查

- `passed`：需求材料覆盖结论为 `complete`，可以完整填写 `templatePath` 指向的当前模板，且语义决定树没有未关闭 frontier。Writer 不需要猜测用户、角色、场景、包含与排除范围、业务规则、重要异常、优先级、强制 DFX、验收目标、参考材料采纳边界或模板新增的明确必填项。当前模板或已确认目标要求的量化 DFX 指标已经有目标值或明确的不适用理由；
- `needs_exploration`：目标已明确，但缺少正确写作必需且可从材料、仓库或知识库补齐的事实；
- `needs_user_decision`：合理调查后，影响需求语义的决定仍没有唯一结论，包括尚未列出备选项或存在多个有效目标；
- `blocked`：没有任何可识别的需求目标，或需求输入、模板、项目、路径、权限不可用。

不要因为容量模型、第三方具体版本、最终压测结果或实现复杂度尚未确认而阻塞，只要它们不会改变目标且已按技术未知要求记录。技术未知不能用于关闭尚无唯一目标结论的 frontier。
