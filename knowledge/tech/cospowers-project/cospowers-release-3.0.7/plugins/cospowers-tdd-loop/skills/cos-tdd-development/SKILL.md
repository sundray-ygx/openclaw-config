---
name: cos-tdd-development
description: 完整 TDD 开发阶段的唯一公共执行入口。先检查项目是否已有 cos-tdd-init 的 canonical init-result；缺失时先按两阶段确认流程执行 cos-tdd-init，再读取冻结配置与 tasks，运行 L1 单测 TDD 和单层 L2 PEV 循环，并处理恢复、中断、失效与最终报告。
allowed-tools: Bash(node *)
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# cos-tdd-development

只做全局编排；不得直接编码、构建、部署、测试、修复或宣布 PASS。下游自然语言结论不参与状态转换。

```!
node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs"
```

## 运行模式与授权边界

运行模式结果由上方注入块在 Skill 加载时产生。上方已有 `<RUN_MODE>` 与 `<RUN_MODE_ROOT>` 时直接采用，不再查找、不再重跑该脚本。只有上方仍是原始 `!` 代码块、没有任何输出或含未展开的 `${...}` 时才算缺失，此时唯一的补救是执行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs" <绝对项目根>`（脚本与 `level_manager.js` 等同在插件根 `scripts/` 下，不得猜测其它路径）；文件不存在或执行失败即 `run-mode-unavailable`。输出 `autorun 配置阻塞`、执行失败或 `<RUN_MODE_ROOT>` 与项目根不一致时，返回 `blocked` 与恢复条件；不得默认按 interactive 执行。

`interactive` 执行下文各步的 interactive 分支。`autorun` 执行 autorun 分支。所有"请用户填写""用户显式指定""用户确认后"的要求只约束 interactive 分支；autorun 下由本 Skill 指定的脚本输出和 `planDigest` 完成相应选择与确认，这是协议规定的数据解析，不是自行猜测。

autorun 不替代宿主权限，不允许伪造 tasks、测试结果、凭据或 PASS，不改变 doctor、validate_tasks 和 level_manager 的质量门。它不授权 `--force`，不授权自动 resume/abort，不允许绕过 `waiting_user`、`technical_failed`、`stop`。遇到这些状态保留现场、返回状态与恢复条件，不循环请求用户、不自行推进；只有收到用户明确恢复指令才按原恢复合同执行。

注入命令不得含 `${CLAUDE_PLUGIN_ROOT}` 以外的 `${}` 展开（宿主会拒绝），项目根由脚本从 `CLAUDE_PROJECT_DIR` 或 cwd 取得，因此必须核对 `<RUN_MODE_ROOT>`：比对对象是 `resolve_workflow_run.js` 输出的 `projectRoot`（任何 intent、忽略退出码，它恒为 realpath），不一致时 `blocked` 的 code 为 `run-mode-root-mismatch`；拿不到合法运行模式输出时 code 为 `run-mode-unavailable`。运行模式结果只取得一次，并原样告知本轮加载的 `cos-tdd-init`（它自己也会校验）。

`<OVERRIDE>` 规则 3 的模拟决定与规则 6 的替代路径不适用于 `workflowRunId`、`upstreamTasks`、Level、技能名、framework、凭据：这些只能来自 resolver 输出、调用方显式输入或协议缺省；resolver 输出的 `recovery` 是给用户看的恢复条件，不是本 Skill 可执行的替代路径。

## 输入与根目录

要求调用方提供：

- 项目根和稳定的 `workflowRunId`（autorun 下缺失时按下文「输入与启动前置补充」由 resolver 解析，解析后固定）。
- 当前 source identity，例如冻结 Git tree/manifest 的摘要（缺失时用 `node ${CLAUDE_PLUGIN_ROOT}/skills/cos-code-review/scripts/source_identity.js <项目根>` 的 stdout；算法确定，跨会话对同一工作树得到同一值）。
- 当项目尚未初始化时：interactive 由调用方显式提供 `upstreamTasks`（`tasks.json`）路径，不得让入口扫描或猜测任务文件；autorun 由 `resolve_workflow_run.js --intent resume-or-new` 解析出固定的 `upstreamTasks`，这是协议规定的受控读取，解析后不得再改选。

只读取 `<stageRoot>/output/<encoded-workflowRunId>/init-result.json` 登记的 `config`、`tasks` 和 `testConfig`。`config` 必须指向 `<项目根>/.cospowers/tdd-loop-config.json`，`tasks` 必须指向同一运行目录（`input/<encoded-workflowRunId>/tasks.json`）；testConfig 非空时必须等于 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml`。locator 缺失时按“启动前置”执行 `cos-tdd-init`；locator 存在但路径不匹配或文件不可用时停止并要求重新初始化，不得接受调用方自选路径或插件内模板。autorun 不覆盖本条。

Manager 将 `workflowRunId` 百分号编码为单个目录名。一切运行和交接产物写入 `<stageRoot>/output/<encoded-workflowRunId>/`。插件根只读。仅把 Manager 持久化的 canonical envelope 或结果文件路径交给下游，不传正文，也不自行拼接替代路径。

### 输入与启动前置补充

autorun 下调用方未给 `workflowRunId` 时，运行 `resolve_workflow_run.js --project <root> --intent resume-or-new`：`reason=bound-inflight` 表示恢复已绑定运行，用其 runId 进入「启动」；`upstream-latest*` 表示新建，把固定的 (projectRoot, runId, upstreamTasks) 一并传入 `cos-tdd-init`，init 不重新选择；`blocked` 原样返回。`sourceIdentity` 缺失时用 `skills/cos-code-review/scripts/source_identity.js <root>` 的输出。interactive 需要人工确认；autorun 接受 init 的合法代理确认。两种模式都要求 apply 成功且 doctor 为 0，之后重新读取同一 canonical locator。不得因无人值守而放宽 sourceIdentity、validate_tasks 或在途 action 守卫；不得为绕过旧 state 开新 run。

命令固定为 `node ${CLAUDE_PLUGIN_ROOT}/scripts/resolve_workflow_run.js --project <项目根> --intent resume-or-new`，只读；只消费其 stdout JSON：退出码非 0 或 `blocked` 非空时原样返回 `blocked.code` 与 `recovery`；`reason=bound-inflight-no-upstream` 与 `bound-inflight` 同样处理（恢复已绑定运行，`warnings` 写入交付语）；`config.valid === false` 时返回 `blocked`（`config-corrupt`；文件不存在时 `valid` 为 `null`，不阻塞）。解析出的 (projectRoot, runId, upstreamTasks, sourceIdentity) 在本轮只解析一次、固定传递，不在 init 与 dev 两处各解析一次。

## 硬约束

1. `cos-tdd-development` 是全局 loop owner；`cos-tdd-coding` 只拥有 L1 task 循环；`tdd-loop` 只拥有当前一个 L2 循环。
2. 仅消费 JSON、proof 和确定性进程退出码。agent 声称成功不构成 PASS。
3. init 时 required checker 无法从项目配置的 checkerRoots 解析即拒绝启动；checker 超时、工具不可用、畸形结果、identity 不一致均 fail-closed。
4. 当前 Level 未晋级，或其 Finally 尚未完成，不得启动后续 Level。
5. `waiting_user` 后只接受用户明确的 resume 或 abort。autorun 不覆盖本条。
6. Execute 能力由冻结配置决定：coding=`cos-tdd-coding`，testing 由 `extensions.test-Lx` 配置的 skills 决定（未配置回退 `auto-test`）。动态上下文只能注入路径，不能注入 Skill 名称。

## 启动前置

取得项目根和固定的 `workflowRunId` 后，先运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/tdd_paths.js" --project-root "<项目根>" --workflow-run-id "<workflowRunId>"`。退出码非零时报告返回的错误并停止。绑定 JSON 中的 `projectRoot`、`docsRoot`、`stageRoot`、`initReceiptPath`、`tasksPath`、`statePath`；后文 locator 使用 `initReceiptPath`，冻结任务使用 `tasksPath`，Manager 使用 `statePath`，不自行拼目录或编码 runId。解析器按当前特性或遗留模式返回固定目录。

1. 先检查 `<stageRoot>/output/<encoded-workflowRunId>/init-result.json` 是否存在且可读；这一步必须发生在读取配置、任务或创建 workflow state 之前。存在且通过后续 locator 校验时不要重复执行 init。
2. locator 不存在时，立即加载并执行 `skill:cos-tdd-init`：把当前项目根、本轮固定的 `workflowRunId` 与 `upstreamTasks` 传入，完整执行 `plan -> 确认 -> apply -> 缺失参数补齐 -> doctor`（确认在 interactive 为用户明确确认，在 autorun 为 init 的代理确认）。不得复用 `<stageRoot>/input/<encoded-workflowRunId>/tasks.json` 当作上游输入。interactive 下没有显式 tasks 路径时暂停并向用户索取；autorun 下不索取，resolver 未给出 tasks 即按其 `blocked` 返回。
3. interactive 下 `cos-tdd-init` 未得到用户明确确认、或任一模式下 `apply` 失败、`doctor` 退出码非 0 时，立即停止 `cos-tdd-development`，不得创建 state 或继续调度。初始化成功后重新读取同一 locator，并从第 1 步重新校验；不得递归重新调用 `cos-tdd-development`。
4. 初始化交付语必须写明本次是「新 apply（confirmation.by=autorun）」还是「autorun 复用既有 receipt，未产生新的 apply 确认」；interactive 同样写明是新 apply（confirmation.by=user）还是复用。locator 已存在（第 1 步通过）时即为复用，不产生新的 apply 确认。

## 启动

1. 读取 canonical `init-result.json`，先校验 `status=initialized`、`projectRoot` 与当前项目根一致、`config` 指向项目 `.cospowers/tdd-loop-config.json`、`tasks` 指向 `<stageRoot>/input/<encoded-workflowRunId>/tasks.json`，以及 `testConfig`（如有）等于 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml`。然后每次都运行 `node ${CLAUDE_PLUGIN_ROOT}/scripts/doctor.js --project <项目根> --workflow-run-id <workflowRunId> --config <init-result.config> --tasks <init-result.tasks>`；doctor 非 0 立即停止，绝不创建 workflow state。通过后运行冻结任务校验，命令固定为 `node ${CLAUDE_PLUGIN_ROOT}/scripts/validate_tasks.js <init-result.tasks> <项目根>`：`<init-result.tasks>` 必须取 init-result 登记的 `tasks` 路径，不得用调用方传入的 `upstreamTasks` 或自猜路径；第二个参数 `<项目根>` 必须原样传入，漏传会跳过 designRefs 文件存在性校验导致校验残缺。只消费退出码，0 才通过；2 表示用法错误（可用 `--help` 查看用法）、3 表示合同不合法，一律立即停止，绝不创建 workflow state。
2. 选择 Level 只读取 `init-result.config` 指向配置的 `levels` 数组。不得扫描仓库推断或扩展 Level。
3. 运行：

   ```sh
   node ${CLAUDE_PLUGIN_ROOT}/scripts/level_manager.js init \
     --state "<statePath>" \
     --config <init-result.config> \
     --tasks <init-result.tasks> \
     --project-root <项目根> \
     --plugin-root ${CLAUDE_PLUGIN_ROOT} \
     --workflow-run-id <workflowRunId> \
     --source-identity <sourceIdentity>
   ```

   已存在的同一 workflow 初始化幂等；不同 `workflowRunId` 拒绝覆盖。

   重入（外层在上一轮分派中断后再次调用本入口）时，重跑 doctor/validate/init 均为只读且幂等（`initState` 对在途 `activeAction` 安全）；不得在重入时跳过启动前置，也不得因发现 `activeAction` 非空而直接 resume/abort。autorun 不覆盖本条：sourceIdentity 与 state 不一致时由 `initState` 拒绝（fail-closed），不得为此开新 run 或 resume。

## 调度循环

加载内部 `cospowers-tdd-loop:level-manager` 的状态契约；重复调用 `level_manager.js next --state <canonical-state.json>`，严格按 `action` 分派。`next` 会先把 action envelope 写到当前 `<run-root>/<Lx>/attempt-<n>/round-<n>/`，下游必须原样使用返回的 `envelopePath`、`artifactRoot`、`resultPath` 及其他路径字段：

- **在途分派守卫（每次进入调度循环必须先执行，禁止跳过）**：在任何 `next` 调用之前，先运行
  `node ${CLAUDE_PLUGIN_ROOT}/scripts/dispatch_guard.js <canonical-state.json> --wait-secs 1800`
  只消费其 stdout 的 `status` 字段，按分支处理：
  - `fresh`：state 无在途 action，可照常调用 `next` 并按返回分派。
  - `in_flight`：state.activeAction 已有在途分派（典型为：本编排器被中断后由外层重入，上次 spawn 的子 Agent 仍在后台执行）。
    **禁止再次调用 `next`、禁止为该在途 action spawn 任何新 agent**，按下方「在途 action 收口」处理：
    1. 若 `recoverable:false`（如 `pre-*` 扩展，无 resultPath）：不得重放该 action，按「恢复或终止」交用户显式 resume 或 abort，不得自行推进。
    2. 若 `recoverable:true`：继续用同一 `dispatch_guard --wait-secs 1800` 等待，直到：
       - `result_ready`：读取 `<resultPath>`，校验存在、非空、可 `JSON.parse`；通过才运行
         `node ${CLAUDE_PLUGIN_ROOT}/scripts/level_manager.js record --state <state> --result <resultPath>`。
         之后重新进入调度循环（record 已清空 activeAction）。
       - `timeout`：在 `--wait-secs` 内 resultPath 始终缺失/不可解析，运行
         `node ${CLAUDE_PLUGIN_ROOT}/scripts/write_technical_failed.js <envelopePath>` 把 `verdictExitCode=10`
         原子写到该 action 的 `resultPath`，再照常 `record`，fail-closed 停止后续调度。
  - 守卫只读、不写状态；所有收口/晋级仍只通过 `level_manager.js` 完成。autorun 不覆盖本条。

- 子 agent spawn 模板（本节所有 spawn 一律照此执行，禁止任何变体）：
  - 只允许用 `Agent(subagent_type="general-purpose", run_in_background=false)` 创建子 agent；`run_in_background=false` 是必填参数，缺失即视为违反本模板（csc 对未显式声明前台的同步子 agent 会在 1800 秒后自动转后台并从原始 prompt 重跑，且重跑后的 agent 没有 `Agent` 工具）；禁止把任何 Skill 名称（含 `cos-tdd-coding`、`tdd-loop`、`<action.skill>`）当作 `subagent_type`。Skill 名称和 agent 名称始终是不同的命名空间。
  - prompt 必须写死「加载 skill `cospowers-tdd-loop:<对应skill>`（完整插件前缀），用 Skill 工具加载并按其内容执行」；只传 action envelope 路径，只接收结果路径。加载后禁止查找或引用同名 agent。
- `invoke_extension`：按上方模板 spawn `general-purpose`，加载 skill:`<action.skill>`（即 action 返回的 canonical Skill），只传 action envelope 路径并只接收结果路径；不得把 `action.skill` 当作 agent 名称，不得把扩展正文带回主编排器。
  - 同一 hook 可能连续收到多条 `invoke_extension`（同一 `pre-Lx`/`post-Lx`/`finally-Lx`，不同 `extSeq`/`actionId`）。必须逐条处理：逐条阻塞等待 → 逐条校验该 action 登记的 `resultPath` 存在且合 schema → 逐条调 `extension-complete`/`extension-record`。不得在中间 action 完成后自行推进 phase 或结束回合；状态机只在最后一条收口后推进。
  - 必须按 action 返回的 Skill 标识加载，禁止查找同名 agent。
  - Pre 成功后调用 `extension-complete --state ... --hook pre-Lx --action-id <action.actionId>`。
  - Post 只会在 RETRY 后派发。按 `schemas/post-result.schema.json` 写 action.resultPath；可把分析写到 analysisOutputPath，并必须显式给出下一轮 `nextExecute.taskType`。调用 `extension-complete --state ... --hook post-Lx --action-id ... --result <resultPath>`。
  - Finally 只会在 Level 已 PASS 后派发。把清理、检查、修复和复查全部留在该 Skill 内；不得把新问题退回 Level LOOP。按 `schemas/finally-result.schema.json` 写 action 的 `resultPath`，再调用 `extension-record --state ... --result <resultPath>`。
  - Finally 必须按 actionId 幂等（收条按 actionId 记入 `finalization.receipts`，重放为 no-op）。只有自身问题全部解决才返回 `outcome=completed, checksPassed=true`；它产生的新 source identity 由最后一条 receipt 交给下一 Level。
  - 不得搜索其他 Skill。
  - 任何 `invoke_extension` 分派都必须阻塞等待该 agent 完全结束，并在调用 extension-complete / extension-record 之前校验 action 登记的 `resultPath` 已存在且符合对应 schema；缺失或不可用不得按成功完成。
- `run_level` 且 `level=L1`：要求配置给出的 taskType 为 coding，按上方模板 spawn `general-purpose`，prompt 写死加载 skill `cospowers-tdd-loop:cos-tdd-coding`，只传 action envelope 路径。
- `run_level` 且 `level=L2`：按上方模板 spawn `general-purpose`，prompt 写死加载 skill `cospowers-tdd-loop:tdd-loop`，只传 action envelope 路径。`tdd-loop` 接受 coding/testing，随后由独立 dispatcher agent 再 spawn 独立 agent 并加载对应 capability Skill（coding=cos-tdd-coding；testing 按 action.execute.skills 逐个 spawn）。
- 任何 `run_level` 分派都必须完成「阻塞等待 → 确定性校验 → 收口」闭环，禁止在子 Agent 返回前继续 `next` 或结束当前回合：
  1. spawn 后阻塞等待该 agent 完全结束，未拿到其最终结果前不得调用 `next`、不得结束回合。进入本闭环时若已按上方守卫判定 `in_flight`，不得 spawn，改走守卫的「在途 action 收口」。
  1b. 若 `Agent` 返回的是 `status=async_launched`（异步句柄而非子 Agent 结论），视为环境异常：**禁止用 `TaskOutput` 轮询该 agent、禁止读取其 output 文件**，立即结束当前回合；重入时由「在途分派守卫」按 `in_flight` 收口。
  2. 只信任 action envelope 登记的 `<action.resultPath>` 下的确定性结果文件；agent 的自然语言结论（含"已成功""已委托"）一律不构成完成。
  3. agent 结束后先用工具校验 `<action.resultPath>` 存在、非空且可被 `JSON.parse` 解析；通过才运行 `level_manager.js record --state <state> --result <action.resultPath>`。
  4. 子 Agent 消失/退化收口：若 agent 结束但 `<action.resultPath>` 缺失、为空或不可解析，运行 `node ${CLAUDE_PLUGIN_ROOT}/scripts/write_technical_failed.js <action.envelopePath>` 把 `verdictExitCode=10` 的结果原子写到 `<action.resultPath>`，再照常运行 `level_manager.js record --state <state> --result <action.resultPath>`，把该 Level 置为 `technical_failed` 并停止后续调度。绝不跳过校验、绝不把缺失结果当作 done、也绝不无限重发同一 action。守卫 `timeout` 判定与此处结果缺失同此处理。
- `stop`：输出机器可读 interruption 和人读摘要，然后结束当前会话；不得继续循环。autorun 不覆盖本条。
- `complete`：进入最终报告。

每个 Level round 的固定顺序是 `Pre-Lx → Execute → Evidence → verdict`。只有 verdict=1 才运行本轮 `Post-Lx`。verdict=0 立即记录 promotion 和 passed；若配置 Finally-Lx，完成它后才进入下一 Level。其他退出码不运行 Post 或 Finally。

L2 的 round 是 **gate 单元**，`functional-tests.sh` 默认是 brief 型：PASS 由 execute dispatcher 派生到 `<artifactRoot>/execute-brief.json` 的 `executionStatus=succeeded` 决定（gate 信任 execute 自报的 status+summary，不再独立重跑命令取证——这是本流程有意接受的语义变化，需要独立重跑的合规场景用 `--checker-command 'L2=<cmd>'` 命令型）。每个 attempt 第一轮恒为纯 testing 首测（L2 `initialTaskType=testing` 由校验强制）；**首测红 → RETRY 后，每个轮次都是 coding+testing 修复轮**（`execute.plan` 前置 `{type:'coding'}`，coding 修复与 terminal testing 合在同一 round、round 只 +1）。因此 **L2 的 PASS 只来自“绿的 testing 步”**：修复轮 coding 不 gate、不产 brief；测试仍红 → 严格 RETRY 属期望行为，不当作技术故障上报。默认 `gate.max_rounds=3` ⇒ 首测 + 至多 2 次自动修复；需更多自动修复调大 L2 gate `max_rounds`，或把 L2 retryTaskType 配为 testing 只重测不改码。auto-test 的 completed 仅表示测试执行完成，不修改代码、不重试、不宣布 PASS；brief 只做计数级统计，定位失败根因仍读 `execute-brief.json.caseStatusPath` 指向的 case_status.json。

兄弟 passed Level 的 source 差异：`record` 与 finally 不再凭 acceptedSource 差异盲目 reset；`next` 在无活跃 Level 的收口边界跑兄弟自己的冻结聚合 gate（`run_sibling_gate.js`，L1→冻结清单里的 verifier，默认 `unit-tests.sh`）做 gate-first 惰性仲裁——通过则刷 acceptedSource、保留其 promotion 不重跑；失败 / 无可运行 gate / 技术失败则 reset stale 重跑（fail-closed）。

workflow state 创建后，禁止向用户索取框架、测试参数、TP Token、RF/MCP 确认或执行器安装许可。下游必须使用 init 冻结并由 doctor 验证过的配置；缺失或失效一律写 `technical_failed`。只有 `waiting_user` 的终态才可以请求明确的 resume 或 abort。autorun 不覆盖本条：`waiting_user`、`technical_failed`、`stop` 下保留现场、返回状态与恢复条件，不自行 resume/abort。

`auto-test` 的 completed 仅表示测试执行完成。它不得修改代码、重试、生成 Dashboard 或宣布 PASS；Checker 读取测试产物独立生成 fragment。

下游必须把结果写成 `schemas/level-result.schema.json` 的形状，原样携带 action 的 tasks/gate/checker identity。用 `level_manager.js record --state ... --result <result.json>` 消费。它只按 `verdictExitCode` 分支：

- `0`：验证 PEV PASS proof、run/round、source、tasks/gate/checker identity 后立即记录晋级；不运行 Post，按配置运行一次 Finally。
- `1`：同一 attempt 的下一功能轮；达到 Level/总轮次或停滞上限则中断。
- `2`：当前作用域 `exhausted`，workflow 置 `waiting_user`。
- `3`：`no_verdict`，fail-closed 并等待用户。
- `10`：`technical_failed`，停止后续调度。

## L1 完成条件

仅当 `cos-tdd-coding` 返回的聚合结果证明：所有冻结 task 均各自 scoped 验证 PASS 且有有效 PASS proof（无全量回归节点），才提交 L1 结果给 level-manager。任何 task exhausted 时立即返回退出码 2，不再启动其他 task 或 Level。

## 恢复或终止

harness 重入（本编排器被中断后由外层再次调用、`activeAction` 仍非空）由「在途分派守卫」处理：等待在途结果并收口，**不得**调用 `resume`/`abort`（它们会清空 `activeAction`，破坏在途分派）。仅当用户在无在途分派时明确 resume/abort，才执行以下流程。autorun 不覆盖本条：无人值守不构成用户的 resume/abort 指令。

用户明确 resume 后，先重验 source、tasks、gate、gate.required 解析到的 checker 资产和外部环境。把 `{ "ok": true, "digest": "..." }` 写入 `<run-root>/environment-proof.json`，再运行：

```sh
node ${CLAUDE_PLUGIN_ROOT}/scripts/level_manager.js resume \
  --state <run-root>/state.json --source-identity <current> \
  --environment-proof <run-root>/environment-proof.json
```

保持原 `workflowRunId`。Level LOOP 中断时从最早 stale Level 建新 attempt，round 从 1 重新开始。Finally 中断时保留 passed、promotion、attempt 和 round，以相同 actionId 继续 Finally；不得重跑已完成 Level，也不得把 Finally 问题交给下一 Level。

用户明确终止时运行 `level_manager.js abort --state <run-root>/state.json`；状态只能成为 `aborted`，不能成为 `completed`。

## 最终报告

运行 `level_manager.js report --state <run-root>/state.json --out <run-root>/final-result.json`。再把简短说明写到且只写到 `<run-root>/final-report.md`，解释该 JSON：选择的 Level、各 attempt/round、晋级 proof、Finally receipt/identity transition、最终 source identity、interruption 或 completion。不得根据报告文字反向改变状态。
