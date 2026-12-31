---
name: execute-tdd-loop
description:  PEV Execute 段执行器。用于 plan 制品模式，或在 Level round 中校验路径化 execute-context、spawn 独立 coding/testing capability subagent，并以 checkpoint、coverage、check-complete 和小型 receipt 完成隔离式 handoff。
user-invocable: false
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# execute-tdd-loop

需要核对初始化凭据时，以 context 的 `inputs.source`、`workflowRunId` 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/tdd_paths.js" --project-root "<inputs.source>" --workflow-run-id "<workflowRunId>"`，使用返回的 `stageRoot` 和 `initReceiptPath`。命令失败时停止，不猜测路径。

只从 task-envelope 读取路径，不接收上游正文。约定 `PEV="node ${CLAUDE_PLUGIN_ROOT}/framework/bin/pev"`；cwd 和 PATH 不确定，脚本一律经插件根定位。

## 两种模式

1. 动态能力模式：`envelope.inputs.executeContext` 指向 `schemas/execute-context.schema.json`。
2. Plan 制品模式：没有 executeContext，但存在 `inputs.plan` 和 `inputs.plan_handoff`。

Level round 不得缺少 executeContext，也不得回退到 Plan 模式。

## 公共保障

- 原样使用 envelope 的 artifactRoot、runId、round、attempt、checkpointPath 和 resultPath。
- 开始、子能力返回和交付前都原子更新 checkpoint；恢复时先核对 runId/round/attempt。
- previous fragments/analysis 只作为输入路径，不得复制为本轮证据。
- 不把源码、日志、fragment 或 analysis 正文放进 agent 返回值。

## 动态能力模式

原 round 的 execute-context/envelope 已由上层 tdd-loop 生成。本 dispatcher 只消费 `envelope.inputs.executeContext` 并执行下述绑定校验，不查找或再次运行 `prepare_execute_context.js`；缺失、错配或校验失败时按技术失败返回上游，不在下层补生成。修复轮的 coding/testing 派生 context 仍按步骤 3 生成。

1. 运行：

   ```sh
   node ${CLAUDE_PLUGIN_ROOT}/scripts/validate_execute_context.js <execute-context.json> <task-envelope.json>
   ```

2. 校验 context 与 envelope 的 runId/round/artifactRoot 一致，且 context.level 必须与 `inputs.levelAction` 的 level 一致；envelope 的 checkpointPath/resultPath 位于 artifactRoot 内；`inputs.levelAction` 必须指向同一 artifactRoot 的 `run-level-action.json`，context 的 run、source、tasks 均必须与该 action 一致。context 的 resultPath 和 capabilityResultPath 必须分别是 `<artifactRoot>/execute-result.json` 与 `<artifactRoot>/capability-result.json`。testing 必须让 tasks 与 `<stageRoot>/output/<context.workflowRunId 经 percent-encoding 的目录>/init-result.json` 完全一致，并校验 action.execute.skills 与 context.skills 一致；framework/testConfig 仅在存在时与 action 一致。拒绝未知 taskType、错配 capability、任意 Skill 名称和正文注入。L2 每轮都以 terminal `testing` 收口；仅当原始 `run-level-action.json` 的 `action.execute.plan` 为 `[{type:'coding'}]`（修复轮）时，先执行 coding 步、再执行 terminal testing 步，二者同属本轮（round 不额外 +1，coding 步不 gate）。
3. **step runner（顺序执行 plan）**：把本轮按顺序展开为能力步；L2 round1 / 纯重测轮 = 仅 terminal testing 步；L2 修复轮 = `[coding, testing]`。
   - **coding 步**（仅 Level action 前置 plan 存在时）：原 round context/action 始终保留 S，不添加 schema 未定义的 plan 字段。在 `<context.artifactRoot>/execute/fix/execute-context.json` 物化派生 coding context：artifactRoot 指向该 fix 目录，resultPath/capabilityResultPath 分别为其中的 `execute-result.json` / `capability-result.json`，taskType=coding、capability=`cos-tdd-coding`、sourceIdentity=S；inputs 复制原 context，删除 testConfig，gate 取 action.paths.gate，identity 指向原 round 的 identity.json（原样保存 action.identity，与交接生成器的路径一致）；不带 skills/framework/capabilitiesRoot。可直接调用 `scripts/validate_execute_result.js` 导出的 `repairContexts(context, action, S)` 获取规范派生结构。运行 `validate_execute_context.js <coding step 上下文>` 通过后，用 `Agent(subagent_type="general-purpose", run_in_background=false)` spawn 全新独立 agent 并加载 skill:`cos-tdd-coding`，只传派生 context 路径。先校验 coding result，再使用公共 `skills/cos-code-review/scripts/source_identity.js <inputs.source>` 对实际工作树重算 S'，必须与 coding 的 sourceIdentityAfter 一致。
   - **terminal testing 步**：纯 testing 轮原样使用原 context；修复轮调用 `repairContexts(context, action, S')`，把返回的 testing context 写入 `<原 context.artifactRoot>/execute/testing/execute-context.json`。其 artifactRoot 指向 testing 目录，sourceIdentity=S'，resultPath/capabilityResultPath/capabilitiesRoot 均位于该目录，inputs/skills/framework 保持原值。运行 `validate_execute_context.js <testing step 上下文>` 通过后再启动测试。**给测试能力及测试结果 validator 传这个派生 testing context**，不得把原 S context 改写或交给 S' 测试。对每个 testingContext.skills[i] 用 `Agent(subagent_type="general-purpose", run_in_background=false)` spawn 全新独立 agent 加载 `skill:<testingContext.skills[i]>`，只传该 context 路径与能力序号，结果写 `<testingContext.capabilitiesRoot>/capability-result-<i+1>.json`；单 skill 也可直接写 testingContext.capabilityResultPath。
4. 等待每个 capability subagent 写专属结果。逐个只读取该小型 JSON 并校验：
   - coding 运行 `validate_coding_execution_result.js <execute/fix/capability-result.json> <coding step 上下文>`；
   - testing 对每个结果运行 `validate_test_execution_result.js <testing 能力结果路径> <terminal testing execute-context.json>`。
   禁止读取结果引用的报告、日志或 fragments 正文。testing 任一 skill 返回 `technical_failed` 即整体 technical_failed；测试失败（completed 且 failed>0）不中断，继续其余 skill。coding `technical_failed` 即整体 technical_failed。
   汇总写 `context.capabilityResultPath`：testing 结果单 skill 直接复制该结果、多 skill 写聚合 manifest `{ protocolVersion, runId, round, taskType, status, sourceIdentity, skills, results:[各路径], summary }`（status 取全部 completed 才为 completed）；`sourceIdentity` 用 terminal testing 的真实 `S_test`。
5. **仅从 terminal testing 步派生 `execute-brief.json`**（L2 gate 的唯一事实源；旁路固定名产物，不扩任何 schema，也不要求任何 skill 配合）。把上一步已读、已校验的**每个 testing 能力结果文件**（单 skill 传那 1 个；多 skill 传聚合 manifest `results[]` 里的全部路径）交给：

   ```sh
   node ${CLAUDE_PLUGIN_ROOT}/scripts/derive_execute_brief.js derive \
     <artifactRoot>/execute-brief.json <testing-capability-result-1> [<testing-capability-result-2> …]
   ```

   写完后立即跑 `node ${CLAUDE_PLUGIN_ROOT}/scripts/derive_execute_brief.js validate <artifactRoot>/execute-brief.json`。derive 只读能力的 `status + summary`（计数级）并抄 `artifacts.caseStatus` 的路径指针，绝不读 case_status/报告/日志正文，因此不违反本步“只读小 JSON”守则。`derive` 或 `validate` 任一退出码非 0，与畸形能力结果同处理：立即按技术失败收口，绝不把畸形 brief 交给 gate。**coding 步结果绝不进 brief**（它只作审计）；没有 testing 步就不会派生 brief（文件保持不存在，由 gate 严格判失败）。
6. 根据专属结果原子写 `schemas/execute-result.schema.json` 到 context.resultPath：`capabilityResults` 含全部 capability 结果路径（含每个 terminal testing 结果的真实路径，单 skill 可为 testing step 的 capabilityResultPath；修复轮另含 execute/fix/capability-result.json；不能仅登记原 round 聚合文件）；`sourceIdentityBefore=S`（round 初值）、`sourceIdentityAfter=S_test`（terminal testing 真实运行的 identity；修复轮 = coding 后 S'）。运行 `validate_execute_result.js <context.resultPath> <原 round execute-context.json>`。validator 重新核验原 action 的 plan、规范派生 contexts、coding 完成证据、每个 terminal testing 结果及当前工作树摘要；普通 testing 身份漂移仍拒绝。
7. 用 handoff 组装器登记 execute_result 和 execute_context coverage：

   ```sh
   node ${CLAUDE_PLUGIN_ROOT}/framework/bin/pev handoff add-output execute_result <context.resultPath> \
     --handoff <artifactRoot>/execute/handoff.json --phase execute --run-id <runId>
   node ${CLAUDE_PLUGIN_ROOT}/framework/bin/pev handoff add-coverage execute_context <execute-context.json> \
     --handoff <artifactRoot>/execute/handoff.json
   ```

8. 运行 `$PEV context check-complete --handoff ... --outputs '{"execute_result":1}' --inputs '{"execute_context":1}'`；失败时在当前 agent 内补齐登记后重试，不能绕过。
9. 原子写 envelope.resultPath，只包含 `status`、原 runId/round/attempt、taskType、capability、executeResultPath；executeResultPath 必须原样等于 context.resultPath，handoff 与 receipt 路径都必须留在 artifactRoot。子能力返回后不可再调用另一能力；`status=ok` 不表示 Checker 或 Level PASS。

## Plan 制品模式

1. 完整读取 plan 与 plan_handoff，先对齐任务、仓库落点和现有约定；能从仓库消歧的自行消歧，否则采用影响最小、可逆的明确假设并写入结果。
2. 按 `${CLAUDE_PLUGIN_ROOT}/stages/STAGE.md` 的 outputs 生成制品；源码原位修改，artifactRoot 只保存报告、handoff 和 checkpoint。
3. 用 PEV handoff 命令登记全部 outputs 和 plan task coverage；周期性原子更新 checkpoint。
4. 运行 `context check-complete` 校验输出存在、非空且覆盖完整；失败时就地补齐并重跑。
5. 原子写 envelope.resultPath，至少包含 `status=ok` 和原 runId/round/attempt。保留既有 recover/consume-result 兼容。

## 边界

- 不直接运行 Checker 或 verdict。
- 不在 testing 任务中修代码、分析根因或重试测试。
- 不在 coding 任务中调用 auto-test 替代独立 Checker，也不在 testing 任务中调用编码能力。
- 不把 previous fragments 当成本轮证据。
