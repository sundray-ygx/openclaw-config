---
name: cos-tdd-coding
description: 隔离式代码编写能力。作为 L1 controller 时按冻结 tasks 拓扑完成 RED→GREEN→REFACTOR、每 task scoped 独立验证和收口；作为 Execute capability agent 被独立 spawn 并加载时，只根据路径化 analysis/fragments 完成一次代码修复并输出小型 coding result，不拥有 Level verdict。
user-invocable: false
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# cos-tdd-coding

输入只能是 L1 action envelope，或 dispatcher 传入且通过 `validate_execute_context.js` 的 coding context 路径。先按输入形状选择一种模式，禁止混用。

## Execute capability 模式

1. 只接收 execute-context.json 路径；要求 taskType=coding、capability=cos-tdd-coding，并校验 runId/round、tasks/source/gate/identity、previousFragments/previousAnalysis 路径。
2. 本 agent 已由 dispatcher 独立 spawn。读取完成本轮修复所需的最小文件，不读取无关测试日志，不把正文返回给 dispatcher。
3. 根据当前 fragments 和 analysis 修改授权范围内源码；不得运行 Checker、PEV verdict、Post/Finally，也不得调用 auto-test。必要的局部自检只用于避免交付明显破损，不构成 PASS。改法按最懒可行解：
   - 改之前 grep 被改函数的所有调用方，在共享代码修一次根因，不在调用方各补 guard。
   - 最短的可用 diff；不加没要求的抽象、配置、包装；仓里已有的 helper、标准库、已装依赖优先，不加新依赖。
   - 搬动或合并的代码保留原有错误处理和校验；信任边界校验、防数据丢失的错误处理、安全检查不能为了过 Checker 砍掉。
   - 有已知局限的捷径加 `shortcut: <局限>，<什么时候该升级>` 注释；变更报告末尾写跳过了什么、有什么风险。
4. 周期性原子更新 `<context.artifactRoot>/checkpoint.json`；把详细变更报告和 changed-files 清单写入 context.artifactRoot，不接受其他 checkpoint 或产物路径。
5. 计算修改后的 source identity，按 `schemas/coding-execution-result.schema.json` 把小型结果原子写到 context.capabilityResultPath。运行 `validate_coding_execution_result.js <context.capabilityResultPath> <execute-context.json>` 后只返回该路径。
6. 结果 `completed` 只表示代码能力完成；由外层独立 Checker 决定是否满足 gate。

## L1 controller 模式

### 预检

1. 读完整 L1 action envelope，校验 workflowRunId、runId、round、绝对 artifactRoot/resultPath、tasks/source 路径、source identity 及 tasks/gate/checker identity。`paths.checkers` 必须包含 gate.required 的已解析绝对路径，禁止自行扫描替换。
2. 运行 `node ${CLAUDE_PLUGIN_ROOT}/scripts/validate_tasks.js <tasks.json> <projectRoot>`：`<tasks.json>` 取 action envelope 中 `inputs.tasks` 的路径，`<projectRoot>` 必须原样传入（漏传会跳过 designRefs 文件存在性校验，导致校验残缺）。只消费退出码：0 表示通过完整冻结合同校验；3 表示合同不合法（输出 `{valid:false, errors:[...]}`）；2 表示用法错误（可用 `--help` 查看用法）。非 0 一律不启动 L1。
3. 从 L1 `gate.json.max_rounds` 读取每个 task 的唯一功能轮次上限，不在其他位置另设上限。
4. 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/tdd_paths.js" --project-root "<action.inputs.source>" --workflow-run-id "<action.workflowRunId>"`，读取返回的 `initReceiptPath` 登记的 `config`；命令失败时停止并报告错误。再读该 config 的 `resourceLimits`（缺失时默认 `{"maxParallelTasks":3}`），把该对象原子写到 `<action.artifactRoot>/resource-limits.json`。
5. 先把外层 `action.paths.checkers`（冻结 checker manifest）原样原子写到 `<action.artifactRoot>/checkers-manifest.json`，不得改写或重扫。再把外层 action envelope 的 `identity` 字段原样原子写到 `<action.artifactRoot>/identity.json`（只做拷贝，禁止重算或改写任何摘要；该文件是 `### L1 收口` 里 `result --identity` 的唯一来源）。初始化 L1 manager 的完整命令（除 `--resource-limits` 缺省时默认 `maxParallelTasks=3` 外，其余参数全部必传；`--checkers` 缺失 manager 会以「manifest is required to resolve testScopes.checker」报错，其它缺失以用法错误退出）：

   ```sh
   node ${CLAUDE_PLUGIN_ROOT}/scripts/l1_task_manager.js init --state <action.pevStatePath> --artifact-root <action.artifactRoot> --result-path <action.resultPath> --fragments-path <action.fragmentsPath> --verdict-proof-path <action.verdictProofPath> --tasks <action.inputs.tasks> --source <action.inputs.source> --gate <action.paths.gate> --workflow-run-id <action.workflowRunId> --run-id <action.runId> --round <action.round> --source-identity <action.sourceIdentity> --resource-limits <action.artifactRoot>/resource-limits.json --checkers <action.artifactRoot>/checkers-manifest.json
   ```

   所有路径与值原样取 outer action，state、task 及 task-results 全部写在该 artifactRoot 内，不再追加一层 `L1/`。当 `action.execute.noRun === true` 时追加 `--no-run true`，把 noRun 写入 manager state 并透传到每个 task envelope。manager 在 init 时从冻结 tasks（`inputs.tasks`）顶层的 `testScopes` 读出每个 task 的单测门类型（`scoped` / `project` / `none`）与命令，写进 state 并透传为每个 task envelope 的 `testScope`；冻结副本缺 `testScopes` 或内容不合法时 init 直接报错（`frozen tasks lack a valid testScopes block`），按报错文案带 `--tasks` 重跑 cos-tdd-init 后 resume 或换新 workflowRunId，controller 不得补造。
6. 使用 L1 manager 初始化、选择可运行 task、记录 verdict 和收口；task 与收口只使用 manager 持久化的 action envelope 及其中 resultPath，不自行拼接或旁路提交结果。

### 调度任务

按校验器输出的拓扑层执行；同一层由 manager 的 `next` 按 `resourceLimits.maxParallelTasks`（默认 3）分批返回，同批可并行、批间必须等待该批全部结果返回，不同层必须等待依赖全部 PASS。`next` 让 `testScope.kind=project` 的 task 单独成批（项目级全量命令不与任何其它 task 同批），controller 只按 `next` 返回的批次 spawn，不自行合并或拆分批次。并行结果返回后由 controller 串行调用 `record-task`，禁止多个进程并发改同一 state。

controller 是**纯编排器，不是实现者**。以下三条是硬约束，违反即契约违规：

1. **禁止在 controller 上下文内编码/编译/调试任何 task**。RED→GREEN→REFACTOR、运行编译或单测、修改 writeScope 内源码与测试，都只能发生在独立 executor agent 上下文。controller 亲自动手会把串行任务拖进自己单调累积的上下文——L1 round-1 正是在 TASK-004 由 controller 亲自串行执行、烧掉 ~178 条转录后于 TASK-005 触顶，属本类事故。
2. **每个 task 都必须 spawn 全新独立 executor，与是否并行无关**。串行尾链（每层仅 1 个 ready task）尤其要 spawn：fresh context 是并行层与串行层共用的同一机制，1-task 层不是"自己做"的理由。
3. **只消费路径 receipt**。executor/verifier 返回的正文、task 定义全文、编译/测试日志一律不读回 controller 推理；除 `record-task` 与 pev verdict 必需的极小 JSON 外不打开大文件。controller 上下文只应承载编排，不承载任何 task 的实现细节。

每个 task 按以下循环：

1. 读取 L1 manager 返回的 task action envelope 路径；从 `inputs.tasks` 读取冻结任务集，只选择 `taskId` 对应任务，并核对 `taskDigest`/`tasksDigest`。源码根只取 `inputs.source`，不得猜 cwd。原样使用其中 artifactRoot、resultPath、pevStatePath、fragmentsPath 与 verdictProofPath。RETRY 后的新 envelope 还会在 `inputs.previousFragments`、`inputs.previousResult` 给出上一轮确定路径，必须传给新的 Execute/Verify，不得回读其他轮目录。
2. 用 `Agent(subagent_type="general-purpose", run_in_background=false)` spawn 全新独立 agent，并加载 prompt 文件：`agents/l1-task-executor.md`，只传当前 task action envelope 路径。executor 按 action 里的 `verificationMode`（manager 决定：冻结声明或 stale 重跑为 `revalidation`，其余 `development`）执行开发 RED→GREEN 或未改源码的本轮复验；所有执行和证据归档使用 `scripts/l1_task_gate.js run`，不手写 checker 结果。
3. executor 返回后运行 `node ${CLAUDE_PLUGIN_ROOT}/scripts/l1_task_gate.js prepare <task.envelopePath>`。只把返回的 verifyEnvelopePath 传给全新 `Agent(subagent_type="general-purpose", run_in_background=false)` 并加载 prompt 文件：`agents/l1-task-verifier.md`。Verify 独立重跑 checker，客观 fragment 不可改写；额外语义审查写 semantic-review.json，真实 L1 缺口仍会阻止晋级，明确 L2 待验项不误伤 L1。
4. verifier 返回后，只调用 `node ${CLAUDE_PLUGIN_ROOT}/scripts/l1_task_gate.js finalize <task.envelopePath>`。入口统一校验 canonical 身份、原始 checker 与 fragment 一致性、语义审查和冻结 RED 适用意图，生成 PEV 台账，使用 Node 正确调用 PEV，并写唯一 task.resultPath。controller 不再手拼 Verify envelope、PEV state、proof 或 task result，也不运行额外不变源码测试。脚本返回 receipt 的 verdictExitCode 为正式 task 结果：0 才可有可消费 proof；语义失败即使客观 PEV PASS 也会合成为 RETRY/EXHAUSTED，不伪写 unit-tests=false。
5. 运行 `l1_task_manager.js record-task --state <L1-state> --result <task.resultPath>`；manager 在晋级前再次机械核验语义与原始客观证据，拒绝缺失/篡改/跨轮证据及旧 proof。0 记录passed；1 由 manager 派新 round；2/3/10 依既有 exhausted/no_verdict/technical_failed 收口。入口命令失败时按现有 recover-task 技术失败收条路径收口，不能手写 PASS，也不能在当前轮覆盖已有执行证据。

外层 `Pre-L1` 每个 L1 round 执行一次；`Post-L1` 只在该 round RETRY 后执行。它们由 `cos-tdd-development`/`level-manager` 调度，不在每个 task 内重复调用。

### L1 收口

所有 task 各自按 `testScope.kind`（scoped / project / none；noRun 下为声明式）的逐 task 验证全部 PASS 后，`l1_task_manager.js` 的 `next` 把 L1 状态持久化为 `completed`；`result` 在合成 proof 前会先执行一次冻结的 L1 checker（`--checkers` 冻结的 verifier 脚本）作为聚合 gate，把其 stdout JSON 原样写为 `<fragmentsPath>/round-<outerRound>/<checker>.json`。`result` 的 `--identity` 取预检已原样落盘的 `<action.artifactRoot>/identity.json`（信封 identity）。`result` 内部会以冻结的 `state.checkers` 覆写权威 `checkerDigest`，不收口信任任何自行推导值。controller 只调用：

```sh
node ${CLAUDE_PLUGIN_ROOT}/scripts/l1_task_manager.js result --state <action.pevStatePath> --identity <action.artifactRoot>/identity.json
```

`result` 按聚合 gate 结果分支：

- **PASS（冻结 checker 全通过）**：退出码 0 路径原子写：
  - 合成 L1 级 PASS proof 到 `action.verdictProofPath`：`runId=levelRunId`、`round=outerRound`、`stage=tdd-L1`、`gateHash=gateDigest`（十六进制）、`proof=sha256(runId|stage|round|gateHash)`（与 `pev verdict` 输出逐字段一致），供外层 `level_manager.validatePassProof` 校验与 finally 消费。
  - `<action.fragmentsPath>/round-<outerRound>/<checker>.json`：冻结 checker 的 stdout（含 command/logPath），作为聚合 gate 证据。
  - `<action.fragmentsPath>/round-<outerRound>/l1-completion.json`：各 task 通过摘要 + `gate` 字段（checker/command/logPath/fragment 路径），作为 L1 收口证据。
  - `task-results.json`：每个 task 的 attempt、round、proof、source identity 和状态。
  - 外层 action 的 `resultPath`：符合 `schemas/level-result.schema.json`，供顶层 controller 消费；不得另写自命名 result 文件。
- **RETRY（任一冻结 checker 判失败）**：写对应 pass=false fragment，`verdictExitCode=1`，不合成 proof；由顶层走 Post-L1 → 下一轮。
- **technical_failed（冻结 checker 不可跑/清单缺失/stdout 非 JSON/资产漂移）**：写 `gate-technical-failure.json`，`verdictExitCode=10`，不合成 proof，fail-closed 停止后续调度。

noRun 模式下不执行冻结 checker，为每个 gate 的 required verifier 写声明式 `pass:true` fragment（注明 noRun），其余不变。

收口只调用 `l1_task_manager.js result`，不要传 `--out`，manager 只写初始化时冻结的外层 action.resultPath。

若任何 task exhausted，写入外层 action.resultPath 的 `verdictExitCode` 必须为 2，包含 interruption 摘要，并立即返回。
