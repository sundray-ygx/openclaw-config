# Verify 协议

候选文件集通过 `check-plan.mjs` 和 `check-tr2.mjs` 后执行本协议。每轮 Review 和 Finalize 期间，Context、`requirementInput`、当前模板和候选保持只读。进入 Repair 后，只有被调度的 Integrator 可以修改候选。修改完成后，使用新轮次重新 Verify。已发布产物的修订不走本协议的修复路径，按入口的「修订已发布产物」处理；用户选择重新评审时才以 `review` 开新轮回到本协议。哈希由检查器计算，不要求调度方、Reviewer 或 Final Evaluator 保存或抄写。

正常链路直接使用 Plan 完成后和候选装配后得到的有效检查结果；恢复运行或对应产物发生变化时，重新运行相应检查器。委派时只传 `projectRoot`、`runId`、`Round`、角色参数和固定输入输出路径。

各 Reviewer 从文件读取其职责范围所需的评审输入。Finalize 只读取下文规定的轻量输入。

## 并行 Reviewer

每轮开始时运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-progress.mjs" <runRoot> review`。工具从本 run 已有目录分配新轮次，创建对应的空目录并返回 `round`、`reviewRoot` 和 `reviewPaths`；首次为第 1 轮。评审使用这些返回值，不自行递增或覆盖已有轮次。

读取 `<projectRoot>/.cospowers/rules/2-system-requirements/review-partitions.json` 后，为下列每个 Reviewer 启动独立的 `cospowers-system-requirements:evaluator` Agent，每次调用显式传 `run_in_background=false`（必填，不得省略）。所有 Agent 在同一轮工具调用中同时发出，全部发出后再等待结果。候选和评审输入保持只读：

1. 一个 `scope=global` Reviewer，写入 `review-global.md`，负责 PRE-01～PRE-11、SEM-01～SEM-04 和 `quality-rules.json` 中的全部红线；
2. `review-partitions.json` 中每个分片按配置顺序对应一个 `scope=partition` Reviewer，负责该分片的全部 `ruleIds`，依次写入 `review-partition-1.md`、`review-partition-2.md` 等文件。

每个 Reviewer 按评审 Skill 规定的评审文件契约写文件：文件开头记录 `Run ID`、`Round`、`Scope`（分片 Reviewer 还有 `Partition ID`），正文只有 `## Checklist`、`## Findings`、`## 技术未知` 三节，表格列名、结论取值和 Finding ID 形式都固定。Global Reviewer 读取完整 Context、`requirementInput`、当前模板、Plan 声明的全部候选文件、机械检查和红线。分片 Reviewer 先读取自己的规则、Plan、`index.md`，再按规则对象读取 Context、`requirementInput`、模板和候选中的必要证据闭包；跨章规则或现有证据不足以得出结论时扩大读取范围。定位结果必须打开原文核实，未读取的内容不能作为通过依据。

每个 failed 项还要写清严重度、文件与位置、证据、建议、受影响文件和建议路由，并记录本任务直接涉及的技术未知。AIN 的 `High` 在 Review 中按 `Error` 处理，`Medium` 和 `Low` 按 `Warning` 处理；其他条目沿用冻结规则的 `Critical | Error | Warning`。Reviewer 只评自己的条目，不计算总分，不修改候选，也不询问用户。本轮全部 Review 合计必须覆盖全部应评条目，且没有重复。

评审文件是并行交接记录，也是 Review Gate 的唯一输入。Reviewer 完成时只回传状态、文件路径、已检查项数和失败项数；工具调用预算用尽、未覆盖全部规则时回传 `incomplete` 与未覆盖的规则 ID。后继动作不由 Reviewer 的完成消息决定，由 `review-gate.mjs` 解析评审文件计算。

下一轮使用新的 `round-<round>`。旧文件自然保留，不清理、不混用。

## Review Gate

等待本轮全部 Reviewer 返回（同一轮工具调用发出，收齐后处理）。任一 Reviewer 返回的不是完成消息（异步启动、后台恢复、压缩摘要、`blocked`）时视为该实例失败，按下文 incomplete 处理，不续跑、不轮询。

收齐后运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/review-gate.mjs" <runRoot> <round>`。它逐份校验评审文件是否符合契约、Checklist 是否恰好覆盖该任务的全部规则、failed 项与 Findings 是否对应、Finding ID 是否跨文件唯一，然后按下面的优先级算出唯一后继动作并写入进度：

- `incomplete`：输出里列出每份不合格文件的原因和 `missingRuleIds`。对每份不合格文件，用 `cospowers-system-requirements:evaluator` 的新实例（`run_in_background=false`）重派**同一分片**，传入同一评审文件路径、`resumeFrom=true` 和 `ruleIds=<missingRuleIds>`，只补缺失的规则并追加到同一文件；收齐后再跑一次 gate。同一分片最多重派两次，仍不合格则返回 `blocked`。不拆分片，不由调度方代写。
- `user_decision`、`repair`、`finalize`：按下列顺序推进。

1. gate 为 `user_decision`：运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-progress.mjs" <runRoot> grill`，只读取对应 Review 中的待决 finding，返回入口的需求对齐步骤；本轮不执行 Finalize。
2. gate 为 `repair`：按 Execute 协议登记修复位置并调用一个新的 Integrator，传入本轮全部 Review 和当前 candidate，由它集中修复明确的阻断项及直接关联位置；本轮暂不执行 Finalize。修复完成且结构检查通过后，开始新轮次完整 Verify；Integrator 返回 `needs_user_decision` 或 `needs_finalize` 时按 Execute 协议处理，后者仍使用本轮 Review。
3. gate 为 `finalize`：必须执行 Finalize。Warning 保留到正式 Evaluation，不得为 Warning 启动修复轮次；此时 `run-progress.mjs <runRoot> repair` 不会进入修复，而是返回 `nextAction=finalize` 并说明原因，调度方按它执行 Finalize；只有正式 Evaluation 绑定后状态为 `failed` 才重新进入修复。用户中途要求"全部修掉"也不改变这一条：先 Finalize、发布，再把剩余 Warning 列给用户。

Review Gate 只使用 `review-gate.mjs` 的输出决定后继动作；问题详情通过 Review 文件交给需求对齐步骤、Integrator 或 Finalize，不复制到调度上下文。

## Final Evaluator

调用命名 Agent `cospowers-system-requirements:evaluator` 的新实例，执行预加载 Skill 的 `mode=finalize`，并等待它完成。传入 `projectRoot`、本轮全部 Review 的绝对路径列表、Context、候选目录和正式报告路径。

Finalize 读取本轮全部 Review、`<projectRoot>/.cospowers/rules/2-system-requirements/` 下的 `quality-rules.json`、`index.md`，以及 Context 中的已确认目标、已关闭决定和技术未知。它通常不读取 `requirementInput` 或其他候选文件；Review 之间存在实质冲突时，只定向读取冲突项引用的输入或候选位置。Finalize 必须：

- 确认全部 Review 的 Run、Round 和全部应评条目覆盖一致；
- 复核跨 Review 的结论、证据、finding 和路由没有实质冲突；
- 合并重复问题，并给出规则 ID、文件、位置、严重度、证据、修复建议、受影响文件和 `repair | user_decision` 路由；
- 统一严重度：AIN 的 `High` 映射为 `Error`，`Medium` 和 `Low` 映射为 `Warning`；其他质量规则沿用已定义的 `Critical | Error | Warning`；PRE/SEM 使用 `Error`，R1～R3 使用 `Critical`；
- 合并 Context 与 Review 中的技术未知；
- 按冻结规则计算五维分数、总分、等级和最终状态；
- 在绝对 `evaluationPath` 的唯一 `## Checklist` 章节中保留本轮全部应评条目。

报告开头记录 `Status:`、`Score:`、`Grade:`、`Run ID:` 和 `Round:`，字段值遵循 Evaluator Skill。`## Open Findings` 使用固定表头 `Finding ID | Rule ID | Severity | Route | Affected Files | Description`。每个 failed ID 恰好对应一条 `ISSUE-NNN`；没有 finding 时写“无”。

Finalize 写完报告后运行：

`node "${CLAUDE_PLUGIN_ROOT}/scripts/check-evaluation.mjs" <evaluationPath> <candidateRoot> --bind`

脚本校验格式和评分，并绑定当前 Context、`requirementInput`、当前模板与候选版本。只有命令返回 `valid` 且 `bound=true`，Finalize 才向调度方返回完成。Checklist、finding 或评分格式错误只修正一次。

## 通过与修复

通过要求如下：全部 PRE、SEM、红线和质量规则都有结论；所有阻塞项通过；总分至少 80，等级为 A 或 B；没有 open Critical、Error 或任何 `user_decision`。

以 `check-evaluation.mjs` 返回的 `reportStatus` 为准：状态为 `passed` 时，`repair` 路由的 Warning 保留在报告中但不触发修复或下一轮 Verify，直接进入发布。只有状态为 `failed` 时才进入下述修复。

Finalize 返回失败结论时，先确认 open findings 字段完整；缺项交给 Final Evaluator 补全。按下文调用对应 Agent 处理，不直接修改候选。

存在 `user_decision` 时，先返回入口的需求对齐步骤。交互模式由 `cospowers-master:grill-with-docs` 关闭决定，autorun 模式按已注入的覆盖规则代理关闭；重新通过可写作检查后，保留旧 run，并用更新后的目标初始化另一个 run。新 Context 可以复用仍有效的目标、Evidence 和已关闭决定，再执行 Plan、Execute 和 Verify。旧 candidate 不再复评或修复。

没有 open `user_decision` 时，按照 Execute 协议调用一个新的 Integrator 实例。Integrator 从同一 Evaluation 读取全部 `repair` finding，一次性修复当前 candidate 和直接关联引用；Writer 不参与修复。随后执行结构检查，并开始下一轮完整 Verify。

下一轮仍按本协议并行执行全部 Reviewer，不维护增量复审依赖和复用来源。Review Gate 与 Evaluation 触发的修复合计最多自动完成两次；进度工具保存次数，修复后候选检查成功时计入，同一次修复的中断接续不重复计数。达到上限时，如果本轮尚未 Finalize，则先生成并校验正式 Evaluation；报告仍未通过时进度置为 `blocked`，保留报告并停止，不发布。`blocked` 后只有用户明确要求再修一轮，调度方才运行 `run-progress.mjs <runRoot> extend --by user`（上限加一并记录授权），再按本节修复；不得手工改写进度文件或绕过检查器。

报告通过但候选之后发生任何修改时，绑定指纹失效，必须重新 Verify。工作文件不需要删除。
