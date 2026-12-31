# Execute 调度与恢复协议

## 正常执行

1. 正常链路直接采用 Plan 完成后 `check-plan.mjs` 返回的 Task、Owner 和波次；恢复运行或 Plan 发生变化时重新检查。没有真实先后输入关系的 Writer 应处于同一首波。Plan 元信息、任务表、文件所有权或 DAG 错误只允许 Plan Agent 修正一次；Context 或需求对齐状态错误返回对应步骤，路径错误直接返回 `blocked`，不迁移运行文件。
2. 按检查器返回的 Task 清单，为未完成任务准备目录 `<writersRoot>/<TaskID>/`；恢复时保留已有草稿，并跳过进度工具确认完成的任务。为每个待执行 Writer 启动一个新的 `cospowers-system-requirements:writer` Agent。只传绝对 `projectRoot`、`stageRoot`、`runId`、`templatePath`、`planPath`、`contextPath`、对应的 `TaskID` 和独占目录，不在调用提示中复制 Plan 任务行、Context、需求正文或规则。Writer 从文件读取自己的任务行和精确输入范围。
3. 调度后继波次时，使用检查器返回的 `dependencies`，并传入这些已完成任务的只读草稿路径和摘要。首次写作不接收 candidate 写权限，也不能修改依赖草稿。
4. 等待 Writer 返回，不以反复读取目录代替任务完成状态。对已返回 `completed` 的任务运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-progress.mjs" <runRoot> writers <TaskID...>`，可一次登记多个。脚本核对文件清单和非空状态后记录完成；检查不合格时只允许该 Writer 修正一次。入口保留紧凑跨章摘要，完整正文由 Integrator 读取；已登记完成的依赖解锁后继波次。
5. 全部 Writer 完成后，调用命名 Agent `cospowers-system-requirements:integrator` 的新实例。传入绝对 `projectRoot`、`stageRoot`、`runId`、`requirementInput`、`templatePath`、`contextPath`、`planPath`、`writersRoot`、`candidateRoot` 和 Writer 的紧凑跨章摘要。
6. Integrator 按其 Skill 调用装配脚本原样复制草稿，再检查全文并定点处理跨章一致性；接续装配时保留已有 candidate，只补缺失文件。脚本成功不代表整合完成，等待 Integrator 返回 `completed` 后运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/check-tr2.mjs" <candidateRoot>`。

## 状态处理

- `completed`：任务声明的文件已完成；
- `needs_exploration`：只补充任务列出的必需事实，并把缺口、实际搜索范围和结果写回 Context。同一缺口在同一 run 中最多定向补查一次。有新证据时恢复受影响任务；没有新证据且不改变目标时转为技术未知；缺口仍会迫使 Writer 猜目标时返回 `blocked` 和恢复条件；
- `needs_user_decision`：运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-progress.mjs" <runRoot> grill` 保存待决位置，再按运行模式关闭目标选择。Plan 产出前发现时，可在当前 run 恢复。Plan、草稿或 candidate 已经产生后发现时，保留当前 run，并使用关闭决定后的 Context 初始化另一个 run，避免复用语义已经失效的产物；
- `needs_finalize`：仅用于 Review Gate 提前修复。Integrator 保持 candidate 不变，入口运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-progress.mjs" <runRoot> needs_finalize` 后使用同一轮 Review 执行 Finalize；不增加轮次，也不计为一次自动修复；
- `blocked`：报告缺失输入、路径、权限或工具及恢复条件；路径不一致时保留现场并报告实际路径和期望路径，不自行搬迁或重建；
- 候选不合格：把 `check-tr2.mjs` 的错误代码、位置和当前 candidate 交给新的 Integrator 实例，定点修正首次装配结果。该分支不需要 `evaluationPath`，也不另写检查或转换脚本。同一结构错误修正一次后仍未通过，则返回 `blocked` 和具体错误。

Writer 调用因超时、传输错误或异常退出而没有返回有效状态时，先按入口的调度规则确认原任务状态。原任务已结束或停止且仍未完成时，保留其独占目录，用新的 Writer 实例恢复同一 Task 一次。已有完整批次从文件复用，只继续未完成部分；目录为空时从章节骨架和首批内容开始。恢复仍失败则返回 `blocked` 和实际错误，入口不得接管该 Writer 的写作。

只有 Context 目标、文件所有权或任务依赖发生变化时才重新 Plan。单纯补充证据且原分工仍适用时，直接恢复请求补充证据的 Writer 或 Integrator，避免重复规划。

## 中断恢复

工作文件自然保留。对调用方明确提供的 run 执行入口的进度命令，按返回的 `nextAction` 接续原流程：

- `context` / `grill`：读取已有 Context 后继续 Discovery 或需求对齐，复用已落盘 Evidence。`grill` 且已有 Plan 时，关闭决定后按原协议创建新 run。
- `plan`：继续调用 Planner；`execute`：使用返回的任务和波次，只调度未完成 Writer。
- `integrate`：调用 Integrator 接续装配；返回 `structureError` 时按结构修正处理。
- `verify`：开始新的完整评审轮次，不复用未完成的一轮；`repair`：使用返回的 `repairSource` 接续同一次修复。
- `finalize`：修复次数已到上限，仅完成当前轮正式报告；`publish` / `preview`：进入发布与结束步骤，预览保持未发布；`blocked`：报告原因和恢复条件后停止。
- `amending`：已发布产物的修订进行中，返回值里的 `amendment` 是本次要求；按入口的「修订已发布产物」继续改候选或发布，不开新的 Verify 轮次。`completed`：发布已完成，进入入口的收尾确认。

进度只指示接续位置，不替代质量门。工具会复核已登记 Writer 的文件、候选结构和发布前的报告绑定，不把非空草稿自动视为完成。既有检查器在成功后更新相应检查点；反复读取状态不增加修复次数。未完成任务按入口的调度规则接续，复用已落盘内容。

## 修复

修复前确认每个目标 finding 都包含规则 ID、严重度、文件与位置、证据、建议、受影响文件和 `repair | user_decision` 路由。Evaluation finding 缺项时退回 Final Evaluator 补全；Review finding 缺项或路由不明确时，Integrator 不修改 candidate 并返回 `needs_finalize`，入口继续执行本轮 Finalize。

问题来源只使用本轮全部 Review 或绝对 `evaluationPath`，不另建 finding 交接文档；路由由 `review-gate.mjs` 从评审文件计算，调度方不自行解析。

存在 `user_decision` 时，先按运行模式关闭决定并重新通过可写作检查：交互模式加载并完整执行 `cospowers-master:grill-with-docs` 完成需求对齐，autorun 模式按已注入的覆盖规则代理决定。保留旧 run，再用更新后的目标初始化另一个 run。新 Context 可以复用仍有效的目标、Evidence 和已关闭决定，然后重新执行 Plan、Execute 和 Verify。旧 Evaluation 和 candidate 只作为运行记录，不继续修复或发布。

没有 open `user_decision` 时，先运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-progress.mjs" <runRoot> repair` 记录修复位置；返回 `finalize` 表示上限已到或本轮 gate 没有阻断项，不调用 Integrator，按 Verify 协议执行 Finalize；返回 `blocked` 时按 Verify 协议停止。否则调用一个新的 Integrator 实例，传入绝对 `projectRoot`、`stageRoot`、`runId`、`requirementInput`、`templatePath`、`contextPath`、`planPath`、`candidateRoot`，以及一种问题来源：Review Gate 提前修复时传本轮全部 Review；Evaluation 修复传 `evaluationPath`；中断接续时使用工具返回的 `repairSource`。

Integrator 以当前 candidate 为基线。使用 Review 时修复全部阻断性的 `repair` finding；使用 Evaluation 时修复全部 open `repair` finding。两种情况都同步处理术语、编号、计数、链接、DFX 口径和直接关联引用。本次修复不调用 Writer。修复只修改候选目录，不修改 Review、Evaluation 或正式输出。

Integrator 完成后重新执行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/check-tr2.mjs" <candidateRoot>`，再运行下一轮完整 Verify。
