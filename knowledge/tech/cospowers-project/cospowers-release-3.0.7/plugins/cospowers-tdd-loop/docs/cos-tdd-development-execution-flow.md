# cos-tdd-development 详细执行流程分析

> 分析对象：`plugins/cospowers-tdd-loop/skills/cos-tdd-development/SKILL.md` 及其编排的 `scripts/`、`schemas/`、下游 skill 契约。
> 版本基线：protocolVersion `3.0`；本文基于源码现状（level_manager.js 等）撰写，代码为准。
> 结论先行：**cos-tdd-development 不做任何 Level 工作**，它只是一个把“冻结配置 + 冻结任务 → 确定性状态机 → 隔离式子 Agent 分派 → 收口”串起来的纯编排器。

---

## 1. 一句话定位

`cos-tdd-development` 是“完整 TDD 开发阶段”的唯一公共执行入口，扮演**全局 loop owner（编排器）**：

- 输入一份由 `cos-tdd-init` 冻结的配置与任务；
- 借助 `level_manager.js` 这个**确定性状态机**逐级推进 L1（单元 TDD）→ L2（功能测试）;
- 每次只产出下一动作（`run_level` / `invoke_extension`），再用 **隔离式 `general-purpose` 子 Agent** 加载对应 Skill 执行，之后**只信任路径化、JSON、proof 与进程退出码**来收口。

它自身绝不直接编码、构建、部署、测试、修复或宣布 PASS；下游 agent 的自然语言结论不参与任何状态转换。

---

## 2. 角色与所有权边界

| 层 | 角色 | 拥有者 / Skill | 职责 |
|---|---|---|---|
| 编排器 | 全局 loop owner | `cos-tdd-development` | 前置校验、逐动作分派、收口、恢复/终止、最终报告 |
| 状态机 | Level 顺序/attempt/round/identity/晋级 | `scripts/level_manager.js` | `init/next/record/extension-complete/extension-record/resume/abort/report` |
| L1 控制器 | 拥有 L1 task 循环 | `cos-tdd-coding`（L1 controller 模式） | 按冻结 tasks 拓扑 RED→GREEN→REFACTOR、每 task scoped 验证、聚合 gate 收口 |
| L2 轮控制器 | 只拥有当前一个 L2 round | `tdd-loop` | Execute→Evidence→pev verdict，返回本 round 结果 |
| L2 Execute dispatcher | PEV Execute 段 | `execute-tdd-loop` | 校验 execute-context、再 spawn capability agent、派生 execute-brief |
| capability 能力 | coding/testing 执行 | `cos-tdd-coding` / `auto-test(-mcp/-rf/-claw)` 等 | 完成一次修复或一次测试，写小型结果 |
| Evidence/Checker | Verify/取证 | `verify-tdd-loop` | 运行 gate required checker，产证据片段，不改源码（Evidence 模式） |

硬性所有权规则（SKILL 硬约束 1）：

- 只有 `cos-tdd-development` 是全局 loop owner；`cos-tdd-coding` 只拥有 L1 task 循环；`tdd-loop` 只拥有“当前一个 L2 循环”。
- 因此**禁止把 Skill 名称当作 agent 类型**：Skill 名与 agent 名是两个命名空间。子 agent 一律 `Agent(subagent_type="general-purpose")`，在其 prompt 里写死“加载 `skill:cospowers-tdd-loop:<技能名>`”。

---

## 3. 术语与退出码

- **workflowRunId**：一次运行的稳定唯一名称（如 `2026-09-01-quota-calc-02`）；命名 `input/<编码>/` 与 `output/<编码>/` 两目录，一一对应。
- **encoded-workflowRunId**：`encodeURIComponent(workflowRunId)` 后的单目录名（`.`/`..` 特殊防护）。
- **Level**：`L1` / `L2`（仅二者；`LEVELS=['L1','L2']`），按配置 `levels` 数组选取并保持 L1→L2 顺序。
- **attempt**：Level 从 stale/中断恢复重建的次数；**round**：同一 attempt 内功能轮次。
- **L1 task 的 stale 重跑**：manager 判 stale 只看整棵树的 sourceIdentity（不看 writeScope），后一个 task 一改文件，前面 passed 的 task 就进入下一 attempt 重跑。task 通过时 manager 记 `redProof`，重跑的第 1 轮 action 带 `verificationMode: 'revalidation'`（不再要求重新拿 RED，源码不得变）；该轮失败后 round≥2 回到 `development`，此时 baseline 即真实 RED。task 级 proof 的 stage 是 `tdd-L1-task`，聚合级仍是 `tdd-L1`。task 级证据（baseline/green/verify receipt、语义审查、晋级核验）绑定的源码身份只算本 task 的 writeScope / outputs / testScope.testPaths（`source_identity.js` 的 scope 模式），同批并行的兄弟 task 改自己的文件不影响本 task；task-result 报给 manager 的 `sourceIdentity` 仍是整棵树。
- **runId**：`<workflowRunId>:<level>:attempt-<n>`。
- **sourceIdentity**：冻结 Git tree / manifest 摘要；随 PASS/Finally 迁移。
- **digest / identity**：`tasksDigest`、`gateDigest`、`checkerDigest` 三类冻结资产摘要，三者构成 action 的 `identity`，任何漂移都 fail-closed。
- **artifactRoot**：一次 round 的产物根，`<runRoot>/<Lx>/attempt-<n>/round-<n>/`。
- **PEV**：Plan→Execute→Verify，本流程每个 round 的固定节拍。
- **verdict 退出码**（结果文件的 `verdictExitCode`）：

| 码 | 名 | 语义 |
|---|---|---|
| 0 | PASS | 通过，晋级（或收口） |
| 1 | RETRY | 同一 attempt 下一功能轮；达到轮次/停滞上限则中断 |
| 2 | EXHAUSTED | 耗尽/停滞，workflow 置 `waiting_user` |
| 3 | NO_VERDICT | 证据缺失/畸形/identity 不一致，fail-closed 等用户 |
| 10 | TECHNICAL_FAILED | checker/工具/环境故障，停止后续调度 |

---

## 4. 磁盘路径契约

路径全部由 `scripts/tdd_paths.js` 的 `projectLayout(projectRoot, workflowRunId)` 计算；**调用方只传路径，正文不回传、不自拼替代路径**。

```
<projectRoot>/
├─ .cospowers/
│  ├─ tdd-loop-config.json                      # 冻结工作流配置（config；机器字段重生成，用户字段保留）
│  ├─ rules/6-tdd-loop/                          # 规则资产（init 写入；已存在文件默认保留）
│  │  ├─ gates/...  checkers/(verifiers|checklists|rubrics)/...
│  │  └─ auto-test/config.yaml                   # 测试连接输入（receipt 登记；非运行产物）
│
└─ <docsRoot 相对项目根的路径>/6-tdd-loop/        # stageRoot，由 tdd_paths.js 解析
      ├─ input/<enc(workflowRunId)>/             # 运行输入（只读）
      │  └─ tasks.json                           # 冻结任务（上游任务副本；选中 L1 时顶层多一块 init 派生的 testScopes）
      └─ output/<enc(workflowRunId)>/            # = runRoot（init locator + 一切运行与交接产物）
         ├─ init-result.json                     # canonical locator：status/config/tasks/testConfig
         ├─ state.json                           # 唯一 workflow state
         ├─ environment-proof.json               # resume 凭证 {ok:true,digest}
         ├─ final-result.json                    # report 投影（机器结果）
         ├─ final-report.md                      # 人读说明
         └─ <Lx>/attempt-<n>/round-<n>/          # artifactRoot（每 round）
            ├─ run-level-action.json             # run_level envelope
            ├─ level-result.json                 # run_level 结果（schemas/level-result.schema.json）
            ├─ level-state.json                  # pev 台账（tdd-loop 用 level_state.js init 生成）
            ├─ verdict-pass.json                 # PASS proof（PASS 才存在）
            ├─ verify/round-<round>/<checker>.json   # 证据片段
            ├─ execute-brief.json                # L2 testing 轮旁路产物（gate 唯一事实源）
            ├─ execute/                          # Execute dispatcher 内层产物
            └─ (pre|post|finally)-<hook>-action<N>.json 等扩展 envelope
```

**init-result.json（canonical locator）登记**：

- `status=initialized`、`projectRoot`；
- `config` → `<projectRoot>/.cospowers/tdd-loop-config.json`；
- `tasks` → `input/<enc>/tasks.json`；
- `testConfig` 非空时必须等于 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml`；
- `requiresTasks=false`（任务必须由 init 冻结）。

> 插件根只读；locator 缺失时不许用调用方自选路径或插件内模板替代。

### 4.1 配置形状（tdd-development-config.schema.json）

`config` 顶层允许字段：`protocolVersion="3.0"`、`levels`（非空、唯一、∈{L1,L2}）、`maxTotalRounds`、`stagnationLimit`、`checkerRoots`、`extensions`、`levelInputs`、`resourceLimits`。逐字段 fail-closed 校验（未知键即拒绝）。

- `levelInputs.<Lx>.gate` → gate.json；`levelInputs.<Lx>.execute` → `{initialTaskType, retryTaskType, [framework], [testConfig], [noRun]}`。
- `extensions` 钩子全集：`pre-L1|post-L1|finally-L1|pre-L2|test-L2|post-L2|finally-L2`；每个值为 skill 名或 skill 名数组或 `null`（空）。
- **`levels` 含 L2 时 `finally-L1` 必须为空**（代码评审收口到 finally-L2）。
- `framework` ∈ {auto,mcp,rf,claw}；L2 `execute.skills` 由 `test-Lx` 扩展决定，空则回退 `['cospowers-tdd-loop:auto-test']`。

---

## 5. 启动前置（一次性门控）

进入启动前**必须先执行**（顺序即下文，任何一步失败即停、不创建 state）：

1. **检查 canonical init-result**：读 `output/<enc>/init-result.json`。存在且 locator 校验通过 → 不重复 init。
2. **locator 缺失 → 先跑 `cos-tdd-init`**：把 `projectRoot`、调用方**显式** `upstreamTasks`、`workflowRunId` 传入，完整执行 `plan → 一次确认 → apply → 补齐 → doctor`。绝不扫描/猜测任务文件；无显式 tasks 路径时暂停向用户索取。init 未确认、apply 失败或 doctor≠0 → 立即停，不建 state。成功后重读 locator，从第 1 步重验，**不递归重调自身**。
3. **doctor**：每次启动都跑
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/doctor.js --project <项目根> --workflow-run-id <id> --config <init-result.config> --tasks <init-result.tasks>`；非 0 立即停。
4. **冻结任务校验**：`node ${CLAUDE_PLUGIN_ROOT}/scripts/validate_tasks.js <init-result.tasks> <项目根>`。tasks 路径**必须取 init-result 登记的**；第二个参数 `<项目根>` 必须原样传（漏传会跳过 designRefs 文件存在性校验）。只消费退出码：0 通过；2 用法错误；3 合同不合法 → 一律停，绝不建 workflow state。

**重入（re-entry）语义**：若外层在上一轮分派中断后再次调用本入口，重跑 doctor/validate/init 均只读且幂等（`initState` 对在途 `activeAction` 安全）；**不得**因发现 `activeAction` 非空就直接 resume/abort，也不得跳过启动前置。

---

## 6. 启动：level_manager init（冻结快照）

```sh
node ${CLAUDE_PLUGIN_ROOT}/scripts/level_manager.js init \
  --state <runRoot>/state.json \
  --config <init-result.config> \
  --tasks <init-result.tasks> \
  --project-root <项目根> \
  --plugin-root ${CLAUDE_PLUGIN_ROOT} \
  --workflow-run-id <id> \
  --source-identity <sourceIdentity>
```

`init` 行为要点：

- 校验 locator 四项（status/projectRoot/config/tasks/testConfig）、config schema、tasks 合同。
- 对每个选中 Level 做 **snapshot**：解析 gate（`paths.gate`）、冻结 checker manifest（`paths.checkers`）、执行策略（`executePolicy.initialTaskType/retryTaskType`，可带 `noRun/framework/testConfig(+digest)`）、计算 `identity={tasksDigest, gateDigest, checkerDigest}`，`maxRounds=gate.max_rounds`。
- 初始化每个 Level 的 `item`：`status=pending, attempt=1, round=0, phase=idle, currentExecuteTaskType=initialTaskType, promotion=null, finalization=null, extQueue=null`。
- **同一 workflow 重跑 init 幂等**；不同 `workflowRunId`、sourceIdentity 或冻结 tasks 变更 → 拒绝（要求 resume 或新 run）。

**checker manifest 解析**（`checkerManifest`）：对 gate 的 `required` 与 `rules[].checker` 全名，在 `checkerRoots`（默认 `stages`）下按 `verifiers/<name>.sh` → `checklists/<name>.md` → `rubrics/<name>.json` 顺序找第一个存在的资产，绑定 `kind/path/digest`；解析不到任一 required checker → 拒绝启动（fail-closed）。

---

## 7. 调度主循环

编排器加载 `level-manager` 状态契约，重复：

1. **每次进入调度循环必须先跑在途分派守卫**（禁止跳过）；
2. `level_manager.js next` 得到下一动作；
3. 按动作类型分派并**阻塞等待 → 确定性校验 → 收口**；
4. 回到 1。

### 7.1 在途分派守卫（dispatch_guard.js）

```sh
node ${CLAUDE_PLUGIN_ROOT}/scripts/dispatch_guard.js <state.json> --wait-secs 1800
```

只消费 stdout 的 `status`；**只读、不写状态**，所有收口仍走 level_manager：

| status | 含义与处理 |
|---|---|
| `fresh` | 无在途 action，可 `next` 并分派 |
| `in_flight` | `state.activeAction` 非空（典型：编排器被中断后重入，上次 spawn 的 agent 仍在后台）→ **禁止再 `next`、禁止为此 action 再 spawn**。看 `recoverable`：<br>• `recoverable:false`（如 `pre-*`，无 resultPath）→ 不重放，交用户 resume/abort；<br>• `recoverable:true` → 继续同参数等待：`result_ready` → 读 `<resultPath>` 校验 JSON 后 `record`；`timeout` → `write_technical_failed.js` 写 `verdictExitCode=10` 再 `record`，fail-closed |
| `result_ready` | 在途 resultPath 已是合法 JSON，校验后收口 |
| `timeout` | 超时仍无效，按技术失败收口 |

守卫的等待循环会统计 `waitedMs`/`elapsedMs`；`--wait-secs 0` 表示不等待只回报快照。

### 7.2 next 返回的动作（level_manager 内部决策）

`nextAction` 遍历 `selectedLevels`（L1→L2），单轮只推进当前 Level：

- 优先：已 `passed` 且 `phase=finally` 的 Level → 派发 `invoke_extension`（finally）；
- `passed` 但 promotion / 冻结 assets identity 与当前不符 → `resetLevel` 标 `stale` 重跑；`passed` 仅 `acceptedSourceIdentity ≠ state.sourceIdentity` 时，在**无活跃 Level 的收口边界**跑兄弟自己的冻结聚合 gate（`run_sibling_gate.js`，gate-first 仲裁：通过 → 刷 acceptedSource 不重跑；失败/不可运行 → reset stale 重跑）；
- `pending/stale` → 置 `running, round=1, phase=pre`；
- `phase=pre`：逐个派发 `pre-<Lx>` 扩展队列（`invoke_extension`），空队列 → `phase=execute`；
- `phase=execute`：派发 `run_level`。L1 `taskType=coding`（无 plan）；L2 用 `buildRoundExecute` 生成 terminal `testing` 步（`skills`/`framework/testConfig` 来自 `test-Lx` 与 executePolicy），修复轮（`round>1 && retryTaskType===coding`）在 `execute.plan` 前置 `[{type:'coding'}]`（coding+testing 同轮、round 只 +1）；
- `phase=post`：派发 `post-<Lx>` 扩展队列（只做分析、登记 analysisOutputPath），收口后 `currentExecuteTaskType` 置为该级 terminal 类型、`round+1, phase=pre`；不再有 `postTaskType()` 交替收敛；
- 全部 Level 完成 → `state.status=completed`，返回 `complete`。

`next` 的副作用：**先把 action envelope 原子写到当前 round 目录**，然后返回 `envelopePath/artifactRoot/resultPath/pevStatePath/fragmentsPath/verdictProofPath` 等字段；下游必须原样使用。

### 7.3 分派模板（唯一 spawn 方式，禁止变体）

```text
Agent(subagent_type="general-purpose")，绝不用 Skill 名当 subagent_type。
prompt 必须写死：加载 skill cospowers-tdd-loop:<对应 skill>（用 Skill 工具加载并按其内容执行）。
只传 action envelope 路径；只接收结果路径。
加载后禁止查找/引用同名 agent。
```

分派关系一览：

| next 返回 | 分派给（general-purpose + 加载 skill） | 备注 |
|---|---|---|
| `run_level` level=L1 | `cospowers-tdd-loop:cos-tdd-coding` | 走其 L1 controller 模式 |
| `run_level` level=L2 | `cospowers-tdd-loop:tdd-loop` | 由其再独立 spawn dispatcher/capability |
| `invoke_extension` (pre/post/finally-Lx) | `cospowers-tdd-loop:<action.skill>` | action 返回的 canonical Skill |

### 7.4 run_level 收口闭环（每个 round 必须走完）

1. spawn 后**阻塞等待 agent 完全结束**；拿到最终结果前不得 `next`、不得结束回合。若守卫已判 `in_flight` → 不 spawn，走“在途 action 收口”。
2. **只信任 envelope 登记的 `<resultPath>`** 下确定性结果；agent 的自然语言（“已成功/已委托”）一律不构成完成。
3. agent 结束后用工具校验 `<resultPath>` 存在、非空、可 `JSON.parse`；通过才 `level_manager.js record --state <state> --result <resultPath>`。
4. **子 Agent 消失/退化收口**：agent 结束但 resultPath 缺失/空/不可解析 → `write_technical_failed.js <envelopePath>` 原子写 `verdictExitCode=10` 到 resultPath，再照常 `record`，置 Level `technical_failed` 并停止后续调度。绝不跳过校验、绝不把缺失结果当 done、绝不无限重发同一 action。

### 7.5 invoke_extension 处理（逐条、阻塞、校验 schema）

同一钩子可能连续多条（不同 `extSeq/actionId`）。必须**逐条**：阻塞等待 → 校验该 action 登记的 `resultPath` 存在且合 schema → 逐条 `extension-complete` / `extension-record`；不得在中间 action 完成后自行推进 phase。

- **Pre**：成功后 `extension-complete --hook pre-Lx --action-id <id>`；pre 无 resultPath（守卫视作不可恢复）。
- **Post**（仅 RETRY 后派发）：按 `post-result.schema.json` 写 `<resultPath>`；分析写 `analysisOutputPath`。Post **只做分析**，不再输出/生效下一轮 `nextExecute.taskType`（若出现必须等于该级 terminal 类型，L2=testing）；再 `extension-complete --hook post-Lx --result <resultPath>`。
- **Finally**（仅 Level PASS 后派发一次/收条幂等）：清理/检查/修复/复查全部留在 Skill 内；按 `finally-result.schema.json` 写 resultPath；再 `extension-record --result <resultPath>`。自身问题全解决才 `outcome=completed, checksPassed=true`；它产生的新 source identity 由最后一条 receipt 交给下一 Level。**不得把新问题退回 Level LOOP。**

---

## 8. Level 状态机

### 8.1 workflow 状态与 Level 状态

```text
state.status ∈ running | waiting_user | technical_failed | completed | aborted
item.status  ∈ pending | running | passed | stale | skipped | exhausted | waiting_user | technical_failed
item.phase   ∈ idle | pre | execute | post | finally | complete
```

```mermaid
stateDiagram-v2
    [*] --> pending : init
    pending --> running : next(round=1, pre)
    stale --> running : resume / identity drift
    running --> running : pre→execute→(RETRY)→post→pre (round+1)
    running --> passed : verdict=0 + PASS proof
    running --> waiting_user : verdict=2/3, exhausted/stall/no_verdict
    running --> technical_failed : verdict=10
    passed --> finally : 配 finally-Lx (phase=finally)
    passed --> complete : 无 finally 或 finally 收条完成
    complete --> [*] : 全部 Level 完成 → workflow completed
```

### 8.2 每个 Level round 的固定顺序

```text
Pre-Lx → Execute → Evidence → verdict
    │
    ├─ verdict=0  PASS ──► 记 promotion(+proof) ──► 若配 Finally-Lx 先完成之 ──► 下一 Level
    ├─ verdict=1  RETRY ─► 本轮 Post-Lx ──► 下一轮 round+1 (Pre-Lx)
    └─ verdict=2/3/10   按需中断
```

只有 verdict=1 才运行本轮 Post；verdict=0 不运行 Post，只运行一次 Finally；其他退出码不运行 Post/Finally。

### 8.3 L2 的“round=gate 单元”与 brief gate

- L2 默认 `initialTaskType=testing, retryTaskType=coding`（validateConfig 强制 initial=testing，首轮必为纯 testing 首测）；`functional-tests.sh` 默认 **brief 型**：PASS 由 execute dispatcher 派生到 `<artifactRoot>/execute-brief.json` 的 `executionStatus=succeeded` 决定（gate 信任 execute 自报 status+summary，不再独立重跑命令——有意的语义变化，合规重跑场景用 `--checker-command 'L2=<cmd>'` 命令型）。
- **首测红 → RETRY 后，每个轮次都是 coding+testing 修复轮**：`execute.plan` 前置 `{type:'coding'}`，coding 修复与 terminal testing 合在同一 round、round 只 +1。因此 **L2 PASS 只来自“绿的 testing 步”**：修复轮 coding 不 gate、不产 brief；测试仍红 → 严格 RETRY 属期望行为，不当作技术故障上报。
- 默认 `gate.max_rounds=3` ⇒ 首测 + 至多 2 次自动修复；需更多自动修复调大 L2 gate `max_rounds`，或把 retryTaskType 配为 testing 只重测不改码。**兄弟 passed Level 的 source 差异**走 gate-first 惰性仲裁（§7.2、`run_sibling_gate.js`）。

---

## 9. record：verdict 分支（recordResult 确定性推进）

进入 `record` 前，重新校验 tasks/gate/checker identity 与 executePolicy 相对最新冻结快照无漂移；对 0/1/2 还要求 `fragmentsPath` 原样等于 action 路径并对其树做 `evidenceSnapshot`；每轮都更新 `totalRounds`、`stagnantRounds`（`progressDigest` 与上轮相同则 +1，否则清零）。

| verdict | 行为 |
|---|---|
| 0 PASS | `validatePassProof`（见 §11）→ `item.status=passed`；`phase` = 有 finally-<Lx> ? `finally` : `complete`；记 `promotion={…evidence,verdictProof}`；更新 `state.sourceIdentity`；把其它已 passed 但 `acceptedSourceIdentity` 不一致的 Level `resetLevel` 标 stale |
| 1 RETRY | `round>=maxRounds` 或 `totalRounds>=maxTotalRounds` → exhausted 中断；`stagnantRounds>=stagnationLimit` → stalled 中断；否则 `phase=post`（走 Post→下一轮） |
| 2 EXHAUSTED | 中断，`state.status=waiting_user` |
| 3 NO_VERDICT | 中断（等待用户） |
| 10 TECH | 中断，`state.status=technical_failed` |

中断会写 `state.interruption`（含 reason/verdictExitCode/runId/round/phase）并清空 `activeAction`。

---

## 10. L1 内部执行流程（cos-tdd-coding · L1 controller 模式）

`cos-tdd-development` 对 L1 只 spawn 一个 agent（加载 `cos-tdd-coding`）。它先按输入形状判模式：收到 L1 action envelope → **L1 controller 模式**；收到 dispatcher 的 execute-context → **Execute capability 模式**（用于 L2 coding 修复轮），二者禁止混用。

L1 controller 模式要点：

1. **预检**：校验 envelope 与身份；跑 `validate_tasks.js`；从 L1 `gate.json.max_rounds` 取每 task 唯一功能轮上限；写 `resource-limits.json`（默认 `maxParallelTasks=3`）、`checkers-manifest.json`（冻结 outer checker 清单原样落盘，不得改写/重扫）与 `identity.json`（outer envelope 的 `identity` 原样拷贝，禁止重算摘要；供收口 `result --identity` 引用）；初始化 `l1_task_manager.js`（带全 `--gate --workflow-run-id --run-id --round --source-identity` 等参数）。manager init 从冻结 tasks 顶层 `testScopes` 读每个 task 的单测门类型并校验（`checker ∈ gate.required` 且 manifest 有同名 verifier、task id 集合相等、`kind ∈ {scoped, project, none}`、scoped 有非空 `argv`、none 有 `reason`），不满足 → `ContractError('frozen tasks lack a valid testScopes block; rerun cos-tdd-init (plugin >= 3.3.5), then resume or start a new workflowRunId')`；存在态里任一 `state.tasks[id].testScope` 缺失同样报错（旧 state fail-fast）。
2. **调度任务**：按拓扑层执行；同层由 manager 的 `next` 按 `maxParallelTasks` 分批（默认 3，可并行），`kind=project` 的 task **单独成批**（批里已有内容则留到下一批，批为空则只放它；active 多于 1 且含 project 视为状态损坏 → ContractError），批间等待、层间等待依赖全 PASS；结果返回后 controller **串行** `record-task`（禁止并发改同一 state）。
   - 每个 task 的 envelope 带 `testScope`（冻结条目 + `checker` + scoped 时渲染好的展示串 `command`）。executor / verifier 只消费它，不自行推导测试命令。
   - 每个 task 循环：spawn 全新 agent 加载 `agents/l1-task-executor.md`（只传 task envelope）做 RED→GREEN→REFACTOR 并写 RED/GREEN 证据 + changed-files；再 spawn **源码只读** agent 加载 `agents/l1-task-verifier.md` 对 `testScope.checker` 按 `testScope.kind` 取证（`gate.required` 里其它 checker 按各自 kind 照旧，失败 fragment 即失败）；controller 调 `pev verdict`，按退出码 0/1/2/3/10 推进 task 状态。task exhausted → 立即返回 interruption（verdict=2），不启动其它 task/Level。
   - `kind=scoped`：RED/GREEN 与 Verify 都以 `testScope.argv` 逐项 spawn（不经 shell，cwd 为 `inputs.source`，注入 `resourceLimits.go.env`），退出码非 0 为红、0 为绿；RED 的失败必须来自本 task 新写、位于 `testScope.testPaths` 内的测试。
   - `kind=project`：RED/GREEN 与 Verify 都执行 envelope `checkers` 中同名冻结脚本 `sh <entry.path> <inputs.source>`，只以 stdout JSON 的 `pass` 判红绿；executor 把每次运行的 stdout 与日志复制到 `<artifactRoot>/test-runs/<red|green>-<n>.{json,log}`，verifier 归档到 `round-<round>/archive/`，fragment `findings` 追加 `scope=project: whole-project command, serialized by manager, not attributable to a single task`。这是项目级全量命令，manager 已保证独占批。
   - `kind=none`：不跑命令，RED/GREEN 以声明式证据记录并原文引用 `testScope.reason`；Verify 写 `pass:true` 且 `findings` 为 `skipped: no unit-test scope (<reason>)`。
   - `noRun=true` 模式优先于三档：Execute 写代码/测试但不跑任何命令，RED/GREEN 记声明式证据；Verify 不跑命令，写 `pass:true` 声明式 fragment 并注明原因。对 `testScope.checker` 这一个 fragment，声明式 `pass:true` 只允许来自冻结的 `noRun` 或冻结的 `kind=none`。
   - 命令不可运行属技术失败（verdict=10 路径），不是 RED。
3. **L1 收口**：所有 task PASS 后，`l1_task_manager.js result`（`--identity` 取预检落盘的 `<artifactRoot>/identity.json`；`result` 内部以冻结 `state.checkers` 覆写权威 `checkerDigest`，不收口信任自行推导值）先执行一次**冻结 L1 checker 聚合 gate**（unit-tests.sh），把 stdout JSON 原样写为 `<fragmentsPath>/round-<outerRound>/<checker>.json`；再分支：
   - 冻结 checker 全通过 → 合成 L1 级 PASS proof（字段与 `pev verdict` 逐字段一致）、写 `l1-completion.json`、`task-results.json`，并把外层 action 的 `resultPath` 写成 `level-result.schema.json`（verdictExitCode=0）；
   - 任一失败 → 对应 fragment pass=false，verdictExitCode=1，走 Post-L1→下一轮；
   - checker 不可跑/清单缺失/stdout 非 JSON/资产漂移 → `gate-technical-failure.json`，verdictExitCode=10。

   `result` 的摘要按档位计数：`per-task gates: scoped=N project=M none=K; aggregate gate: executed-pass | skipped-noRun`。

L1 单测门的数据流（每个 task 的测试命令由 init 冻结成数据，运行期只消费）：

```text
cos-tdd-init plan/apply
  上游 tasks.json + detectCommands(L1) ──► deriveTestScopes() ──► 冻结副本顶层 testScopes
  planDigest 纳入 digest(testScopes)
l1_task_manager.js init（`--checkers` 自 3.3.5 起必传，其余参数不变）
  从 inputs.tasks 读 document.testScopes 校验 → state.tasks[id].testScope
taskEnvelope() → envelope.testScope
  executor / verifier 按 kind 执行
next() → kind=project 的 task 独占批
```

冻结副本任何合同内容变化 → `validateTasks().digest` 变 → 现有 `tasksDigest` 链（outer initState 存在态、nextAction、recordResult）拒绝。三档判定、runner 支持表、init 报错条件与已知边界见 README「L1 如何消费冻结任务」。

---

## 11. L2 内部执行流程（tdd-loop → execute-tdd-loop → verify-tdd-loop）

### 11.1 tdd-loop（轮控制器）

一次调用只完成 action 指定的一个 L2 round，**不推进全局 round、不调 Pre/Post/Finally**。任一生份/run/round/Level 不一致 → `NO_VERDICT`。流程：

1. **Execute context**：在 `artifactRoot` 写 `identity.json` + `execute-context.json`（绑定 workflowRunId/runId/round/level/sourceIdentity/tasks/source/gate/identity、可选 previousFragments/previousAnalysis）。coding 推导 `capability=cos-tdd-coding`；testing 把 `skills` 写入 context、`capability=skills[0]`、设 `capabilitiesRoot=<artifactRoot>/capabilities/`、可带 `framework`/`inputs.testConfig`。`resultPath=<artifactRoot>/execute-result.json`、`capabilityResultPath=<artifactRoot>/capability-result.json`。
2. **Execute**：在 artifactRoot 内生成只挂 `executeContext` 与 `levelAction` 两个路径的 Execute envelope，spawn 独立 agent 加载 `skill:execute-tdd-loop`，只传路径。dispatcher 再 spawn capability agent；三层之间只回路径化 receipt。返回后校验 execute-result，畸形按 technical failure 收口。
3. **Evidence**：生成独立 Evidence envelope（artifactRoot/resultPath/checkpointPath 限定本 action.artifactRoot），把 execute-result、capabilityResultPath、gate、checkers、source 作为路径上下文，spawn **源码只读** agent 加载 `skill:verify-tdd-loop`。它逐项核对 gate.required 与冻结 checker manifest，禁止重扫/替换 checker；片段严格写 `<action.fragmentsPath>/round-<round>/<checker>.json`。testing 轮把 `<artifactRoot>/execute-brief.json` 作第 4 参传给 checker（brief gate 据此判 PASS）。上一轮 fragments 不能复制为本轮证据。
4. **level-state（pev 台账）**：verdict 前先 `node scripts/level_state.js init <action.envelopePath>`，在 `pevStatePath` 确定性建 `level-state.json`（stage=`tdd-<level>`、runId、round、max_rounds 取 gate.json；幂等）。
5. **verdict**：
   ```sh
   node ${CLAUDE_PLUGIN_ROOT}/framework/bin/pev verdict \
     --gate <gate> --fragments-dir <fragmentsPath> --state <pevStatePath> \
     --proof-out <verdictProofPath> [--prev-fragments-dir <previousFragments>]
   ```
6. **收口**：原子写 `level-result.schema.json` 到 resultPath；`sourceIdentity` 取 execute-result.sourceIdentityAfter；`progressDigest` 取 `node scripts/level_state.js progress <envelopePath>`（对 `<fragmentsPath>/round-<round>/` 的确定性树摘要，无证据时确定性回退）。0/1/2 的 fragmentsPath 必须原样等于 action.fragmentsPath；PASS 的 verdictProofPath 原样等于 action.verdictProofPath。

> 契约提醒：按确定步骤执行，不反向工程 `pev/level_manager/validate_*` 源码；命令失败用 `write_technical_failed.js` 收口或返回。

### 11.2 execute-tdd-loop（Execute dispatcher，两种模式）

- **动态能力模式**（Level round 必须此模式，禁止回退 Plan 模式）：校验 `execute-context.json` 与 `task-envelope.json` 的 runId/round/artifactRoot/level 一致。每轮都以 **terminal testing** 收口；当 action.execute 带 `plan:[{type:'coding'}]`（L2 修复轮）时按 step runner 顺序执行——按 [Execute 技能](../skills/execute-tdd-loop/SKILL.md) 物化 `execute/fix/execute-context.json`并 spawn 全新 agent 加载 `cos-tdd-coding`（结果写 `<artifactRoot>/execute/fix/capability-result.json`，返回修改后 S'），再物化 `execute/testing/execute-context.json`（保留原 round S，testing 使用 S'），对 `context.skills[i]` 逐个 spawn 全新 agent 加载 `skill:<skills[i]>`（结果写 testing step 的 `<capabilitiesRoot>/capability-result-<i+1>.json`），testing 步以实际运行树的真实 identity（S' 或 S）为准。逐个小 JSON 校验（coding 用 `validate_coding_execution_result.js`，testing 用 `validate_test_execution_result.js`；**禁止读报告/日志/fragments 正文**）。testing 任一 skill `technical_failed` → 整体技术失败；测试失败（completed 且 failed>0）不中断其余 skill。汇总写 `capabilityResultPath`（单 skill 复制；多 skill 聚合 manifest），sourceIdentity 用 terminal testing 的真实值。
- **仅从 terminal testing 步派生 `execute-brief.json`**：把已读已校验的每个 **testing 能力结果**交给 `scripts/derive_execute_brief.js derive`，随后立刻 `validate`；derive 只读能力 `status+summary`（计数级）并抄 `artifacts.caseStatus` 路径指针。derive/validate 任一非 0 → 技术失败收口。coding 步结果绝进 brief；无 testing 步不派生 brief（文件保持不存在，gate 严格判失败）。
- 原子写 `execute-result.schema.json` 到 context.resultPath（含 `capabilityResults` 全部路径——单 testing skill 时含 capabilityResultPath，修复轮另含 coding 结果；`sourceIdentityAfter` = terminal testing 真实运行的 identity）。`pev handoff add-output/add-coverage` 登记；`context check-complete` 校验输出存在非空覆盖完整；最后原子写 envelope.resultPath（只含 status/runId/round/attempt/taskType/capability/executeResultPath）。
- **Plan 制品模式**：无 executeContext 但有 `inputs.plan` + `inputs.plan_handoff`（非 Level round）。

### 11.3 verify-tdd-loop（Evidence/Checker）

- Evidence 模式（有 `envelope.inputs.gate`）：源码严格只读，发现问题只写 fragments/findings；修复/升级由 RETRY 后的 Post/下一轮处理（不同于既有 PEV Verify 的就地修复）。
- 对每个 gate.required checker：客观 checker（kind=verifier）执行 `sh <checker.path> <source> <capabilityResultPath> <executeResultPath> <artifactRoot>/execute-brief.json`，stdout 必须是唯一 `{checker,pass,findings}` JSON；checklist 读 Markdown 逐条判；rubric 产纯布尔逐条判定交由 `pev aggregate` 确定性算总分，布尔判定放 `round-<round>/` 之外（不进证据目录）。
- 片段严格写 `$artifactRoot/verify/round-<round>/<checker>.json`（落错轮次 → NO_VERDICT）；自检 `check-complete`；最后写 envelope.resultPath `{status:ok, runId, attempt}`。**绝不宣布“通过”**——过没过永远由 `pev verdict` 退出码裁定。

---

## 12. Pre / Post / Finally 扩展钩子语义

| 钩子 | 触发时机 | 结果/收口 | 特别约定 |
|---|---|---|---|
| `pre-<Lx>` | 每 round 开头（Pre-Lx） | `extension-complete` | 无 resultPath；守卫视不可恢复 |
| `post-<Lx>` | 仅该 round RETRY 后 | `extension-complete` + `post-result.schema.json` | **只做分析**（analysisOutputPath），不再决定下一轮类型；`outcome` ∈ completed/waiting_user/technical_failed；非 completed 立即中断 |
| `test-<Lx>` | execute=testing 时决定 skills | — | 空回退 auto-test；test-L1 隐藏不接受配置 |
| `finally-<Lx>` | Level 已 PASS、晋级之后，进入下一 Level 前 | `extension-record` + `finally-result.schema.json`；收条按 actionId 幂等记 `finalization.receipts` | 只有自身问题全解决才 `completed, checksPassed=true`；其 sourceIdentity 成为下一 Level 的 acceptedSource |

- Finally 完成前阻止下一 Level，但**不撤销**已记录的 promotion。
- 默认 finally 使用公共 `cos-code-review`；`levels` 含 L2 时 finally-L1 为空（评审收口到 finally-L2）。
- `activeAction` 把结果绑定到唯一合法 Level/run/round/actionId；重复读取返回同一 action；崩溃重放靠 actionId 幂等防重复副作用。

---

## 13. PASS proof 校验链

`validatePassProof` 对 PASS 结果的 `verdictProofPath`（固定 `<artifactRoot>/verdict-pass.json`）做：

1. `proof.runId === item.runId`、`proof.round === item.round`；
2. `sha256:<proof.gateHash> === gateDigest`（L1 收口处为十六进制 gateHash）；
3. `proof.stage` 非空；
4. 重算 `sha256(runId|stage|round|gateHash)` 必须等于 `proof.proof`。

L1 收口处合成的 proof 字段与 `pev verdict` 输出逐字段一致，供外层校验与 finally 消费。**任何不匹配 → PASS 不被记录。**

---

## 14. 恢复 / 重入 / 中断 / 终止

### 14.1 重入（harness 再次调用本入口、activeAction 非空）

由 **在途分派守卫** 处理：等待在途结果并收口（见 §7.1）。**不得**调用 `resume/abort`（它们会清空 activeAction，破坏在途分派）。仅当用户**在无在途分派时**明确 resume/abort 才执行下述流程。

### 14.2 用户明确 resume

1. 先重验 source、tasks、gate、gate.required 解析到的 checker 资产与外部环境。
2. 把 `{ "ok": true, "digest": "..." }` 写入 `<runRoot>/environment-proof.json`。
3. ```sh
   node ${CLAUDE_PLUGIN_ROOT}/scripts/level_manager.js resume \
     --state <runRoot>/state.json --source-identity <current> \
     --environment-proof <runRoot>/environment-proof.json
   ```
4. 语义：保持原 `workflowRunId`。Level LOOP 中断 → 从最早 stale Level 建新 attempt，round 从 1 重新开始（该 Level 置 pending，其后置 stale）；**Finally 中断** → 保留 passed/promotion/attempt/round，以相同 actionId 继续 Finally；不得重跑已完成 Level，也不得把 Finally 问题交给下一 Level。

`resume` 还会刷新冻结快照（`refreshSnapshots`），若 gate/checker/tasks identity 或 executePolicy 已变 → 相关 Level 判 changed 进入重建；finally 中断期间 Level identity 变更则拒绝 resume。

### 14.3 用户明确终止

```sh
node ${CLAUDE_PLUGIN_ROOT}/scripts/level_manager.js abort --state <runRoot>/state.json
```

状态只能成为 `aborted`（completed 不可 abort；已 aborted 幂等）。

---

## 15. 最终报告

```sh
node ${CLAUDE_PLUGIN_ROOT}/scripts/level_manager.js report --state <runRoot>/state.json --out <runRoot>/final-result.json
```

- `report` 把 `final-result.json` 投影为机器结果（status/levels/promotion/finalization/identityTransitions/interruption），**不改变裁决**。
- 编排器再把简短人读说明写到且只写到 `<runRoot>/final-report.md`（解释 JSON：选中 Level、各 attempt/round、晋级 proof、Finally receipt/identity transition、最终 source identity、interruption/completion）。
- **不得根据报告文字反向改变状态。**

---

## 16. 关键脚本与命令速查

| 脚本 | 作用 | 关键退出码 |
|---|---|---|
| `scripts/doctor.js` | 依赖/凭据/只读连通性预检；locator 校验 | 非 0 停 |
| `scripts/validate_tasks.js` | 冻结任务合同 + designRefs 文件存在性校验（需 `<projectRoot>` 参数） | 0 通过 / 2 用法 / 3 合同不合法 |
| `scripts/level_manager.js` | 状态机：init/next/record/extension-complete/extension-record/resume/abort/report | 非 0 fail-closed |
| `scripts/dispatch_guard.js` | 在途分派守卫（每次 `next` 前必跑） | stdout `status`：fresh/in_flight/result_ready/timeout |
| `scripts/write_technical_failed.js` | 子 agent 消失/退化 → 原子写 verdictExitCode=10 | 0/2/3 |
| `scripts/level_state.js` | L2 pev 台账 init + progressDigest（确定性树摘要/回退） | 0/2/3 |
| `scripts/derive_execute_brief.js` | testing 轮派生/校验 execute-brief.json | 非 0 技术失败 |
| `scripts/run_sibling_gate.js` | gate-first 兄弟仲裁：跑兄弟冻结聚合 gate 于当前 source | stdout `{ok,pass,reason}`；pass=true 才接受 |
| `scripts/validate_execute_context.js` 等 | execute 上下文/结果校验（capability 层） | 非 0 拒绝 |
| `framework/bin/pev` | `verdict` / `handoff` / `aggregate` / `context check-complete` | 0-3 |

---

## 17. 关键设计点与风险提示

1. **fail-closed 贯穿全局**：locator 缺失/不匹配、identity 漂移、checker 无法解析、结果畸形、agent 消失 → 一律不推进、不宣布成功；可写 `technical_failed`/等用户，但绝不放行。
2. **只信确定性物**：JSON/proof/退出码/树摘要；agent 自然语言不参与状态转换。`progressDigest` 由 `level_state.js` 对证据目录确定性计算，用于停滞检测。
3. **Skill 名与 agent 名隔离**：所有子 agent 都是 `general-purpose` + prompt 加载 Skill，禁止 Skill 当 subagent_type，禁止把扩展正文带回主编排器。
4. **隔离式 handoff**：编排器只传 envelope/result 路径，不传正文；`artifactRoot/resultPath/checkpointPath` 全部限定在 canonical 路径内。
5. **L2 brief gate 信任模型**：gate 信任 execute 阶段派生 brief 自报的 status+summary，不独立重跑本地命令——这是本流程**有意接受**的语义；需要“独立重跑”取证/合规时用命令型 gate。
6. **“绿的 testing 步”才产生 L2 PASS**：L2 round 是 gate 单元——首测纯 testing；RETRY 后每轮为 coding+testing 修复轮（round 只 +1）；coding 修复不 gate、不产 brief，测试仍红则严格 RETRY，属期望行为。**兄弟 passed Level 的 source 差异走 gate-first 惰性仲裁**（收口边界跑兄弟自己的冻结聚合 gate，通过保留、失败 reset），不再凭 acceptedSource 差异盲目 reset。
7. **重入安全**：doctor/validate/init 幂等；非空 `activeAction` 由守卫等待收口，绝不在重入时擅自 resume/abort。
