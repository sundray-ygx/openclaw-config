---
name: tdd-loop
description: L2 单个指定 Level 的轮次执行器。按 run_level action 的动态 taskType，通过隔离式 Execute dispatcher 运行一次 coding 或 testing，再执行独立 Checker、PEV verdict 并返回结构化结果；不得跨 Level 调度。
user-invocable: false
---

# tdd-loop

一次调用只完成 action 指定的一个 `L2` round。整个 Level 的循环由 `level-manager` 依次派发 `Pre-Lx → run_level → RETRY 时 Post-Lx → 下一轮`；PASS 后可由顶层派发 Level 级 Finally-Lx。本 Skill 不自行推进全局 round，不调用 Pre/Post/Finally。

## 输入与身份

只读 action envelope，不扫描项目寻找能力：

- 顶层：`workflowRunId`、`runId`、`round`、`level`、`sourceIdentity`。
- `artifactRoot`、`resultPath`、`pevStatePath`、`fragmentsPath`、`verdictProofPath`：由 Level Manager 固定并已位于项目 `<stageRoot>/output/<encoded-workflowRunId>/`；必须原样使用。
- `paths.gate`：本 Level 的 gate。
- `paths.checkers`：init 已解析并绑定摘要的 required checker 绝对路径清单；Evidence 只能使用该清单。
- `identity`：`tasksDigest`、`gateDigest`、`checkerDigest`，必须与 action 原值一致。
- `inputs.tasks`、`inputs.source`：冻结任务与源码根。
- `inputs.previousFragments`、`inputs.previousAnalysis`：仅在上一轮存在时提供，都是确定路径。
- `execute.taskType`：只能是 `coding` 或 `testing`；action 不携带 Skill 名称。testing 时可同时携带冻结的 `skills`（test-Lx 解析出的 skill 数组）与可选的 `framework`、可选的 `testConfig`（供 auto-test 路由；`testConfig` 为 receipt 绑定的 config.yaml 绝对路径）。

任一 identity、run、round、Level 不一致立即返回 `NO_VERDICT`；不得用旧轮证据补当前轮。

## 本轮流程

本 Skill 的 Execute、Evidence 派发均使用 `Agent(subagent_type="general-purpose", run_in_background=false)`；`run_in_background=false` 为必填参数，不得省略。阻塞等待对应子 agent 完成后，才校验其结果并进入下一步。

1. **Execute context**：本 tdd-loop 是原 round context 的唯一生成方；成功生成后仅向下游传路径，不把“生成 context”作为下层角色的待办。只能调用确定性交接生成器，不得手写、补字段或从 action 展开复制 context/envelope：

   ```sh
   node ${CLAUDE_PLUGIN_ROOT}/scripts/prepare_execute_context.js <action.envelopePath>
   ```

   命令按 `schemas/execute-context.schema.json` 构造并执行完整 action/envelope 绑定校验，通过后在 action.artifactRoot 原子写 `identity.json`、`execute-context.json`、`execute-envelope.json`，返回三个路径。workflowRunId/runId/round/level/sourceIdentity 原样绑定；tasks/source/gate/identity 文件路径、可选 previousFragments/previousAnalysis/testConfig 只在 `context.inputs`；framework、skills、capability、capabilitiesRoot 按 testing 协议写入。`action.identity` 对象只写 identity.json；`sourceIdentityBefore` 属于结果协议，不能写入 context。L2 恒以 terminal testing 收口；修复 plan **只保留在原 action.execute.plan**，dispatcher 从原 action 读取，禁止 context.plan。生成器失败按 technical failure 收口，不得手改产物绕过；已有不同交接文件不会被覆盖，应交回 Level Manager 创建新 attempt。context.resultPath/capabilityResultPath 固定为 `<artifactRoot>/execute-result.json` / `<artifactRoot>/capability-result.json`。
2. **Execute**：使用生成器返回的 executeEnvelopePath；其 inputs 只有 executeContext 和 levelAction 两个路径，artifactRoot 保持为 action.artifactRoot，checkpointPath/resultPath 固定在 `<artifactRoot>/execute/`。用 `Agent(subagent_type="general-purpose", run_in_background=false)` spawn 独立 agent 并加载 skill:`execute-tdd-loop`，只传该 Execute envelope 路径。dispatcher 按原 action.execute.plan 执行：修复轮先 spawn `cos-tdd-coding`（改码并返回新 sourceIdentity S'），再对 terminal testing 逐 skills spawn 对应测试能力；纯 testing 轮直接跑测试能力。tdd-loop、dispatcher 和 capability 三层之间只返回路径化小型 receipt。返回后校验 execute-result 及专属结果；畸形结果按 technical failure 收口。
3. **Evidence**：在 action.artifactRoot 内生成独立 Evidence envelope，其 artifactRoot、resultPath 和 checkpointPath 均限定在当前 action.artifactRoot。把 execute-result.json、capabilityResultPath、action.paths.gate、action.paths.checkers 和 inputs.source 作为路径上下文，spawn 独立、源码只读的 agent 并加载 skill:`verify-tdd-loop`，只传该 Evidence envelope 路径。它逐项核对 gate.required 与已冻结 checker manifest；禁止重新扫描插件或项目、替换 checker，富评估仍走既有 rubric/aggregate 规则。testing 多 skill 时 capabilityResultPath 指向聚合 manifest（含全部 capability 结果路径），Evidence 一并消费。execute dispatcher 已派生固定名旁路产物 `<artifactRoot>/execute-brief.json`（仅由本轮的 **terminal testing 结果**派生，计数级判定来源）；Evidence 调用 checker 时按 verify-tdd-loop 契约把该路径作为第 4 参传入，brief 型 functional-tests gate 据此判 PASS。
4. Evidence 必须运行当前 gate 的全部 required checker，把片段严格写到 `<action.fragmentsPath>/round-<round>/`。coding 后由 Checker 实际验证源码；testing 后可读取测试产物，但仍须独立生成 fragment。上一轮 fragments 不能复制为本轮证据。
5. **Level-state（pev 台账）**：运行 pev verdict 前，必须先用

   ```sh
   node ${CLAUDE_PLUGIN_ROOT}/scripts/level_state.js init <action.envelopePath>
   ```

   在 `<action.pevStatePath>` 确定性创建 level-state.json（pev 台账：stage=`tdd-<level>`、runId=action.runId、round=action.round、max_rounds 取 gate.json，幂等）。禁止手写或反推该格式；命令失败按 technical failure 收口或返回。
6. controller 调用：

   ```sh
   node ${CLAUDE_PLUGIN_ROOT}/framework/bin/pev verdict \
    --gate <action.paths.gate> --fragments-dir <action.fragmentsPath> --state <action.pevStatePath> \
     --proof-out <action.verdictProofPath> [--prev-fragments-dir <inputs.previousFragments>]
   ```

7. 原子写 `schemas/level-result.schema.json` 到 action.resultPath：sourceIdentity 取 execute-result.sourceIdentityAfter，原样携带 action identity。`progressDigest` 取 `node ${CLAUDE_PLUGIN_ROOT}/scripts/level_state.js progress <action.envelopePath>` 的输出（对 `<fragmentsPath>/round-<round>/` 的确定性树摘要；无证据时确定性回退）。退出码 0/1/2 的 fragmentsPath 必须原样等于 action.fragmentsPath；PASS 的 verdictProofPath 必须原样等于 action.verdictProofPath。不得另建旁路结果。

> 按上述确定步骤执行，不得反向工程框架源码（pev / level_manager / validate_*）。任一步骤命令失败时，用 `write_technical_failed.js` 收口或返回，不无限调研。

## L2 functional-tests 的 brief gate（默认）

- L2 的 round 是 **gate 单元**：每个 attempt 第一轮恒为纯 testing 首测（execute.plan 为空）；红 → RETRY；之后每个 RETRY 都是**一个 coding+testing 修复轮**（execute.plan=`[{type:'coding'}]`），coding 修复与 terminal testing 合在同一 round、round 只 +1。L2 execute 恒以 terminal `testing` 收口，不再有独立 coding-only round。
- `execute-brief.json` 只由本轮 **terminal testing 步**派生（dispatcher 读能力结果 status+summary 的计数级汇总；读不到就技术失败收口）。修复轮的 coding 步不产 brief、不 gate；gate 只对绿 testing 的 brief 判 PASS。因此 **PASS 只来自绿的 testing 步**；修复轮若 brief 缺/畸形/失败 → 严格 RETRY，属期望行为，不当作技术故障上报。
- 信任模型（本方案有意接受，需向用户显著标注）：gate 不再独立重跑测试命令取证，而是信任 execute 阶段自报的 summary。需要“独立重跑”命令模式时，init 用 `--checker-command 'L2=<cmd>'` 生成命令型 functional-tests.sh。
- Post-L2 只做失败分析（写 analysisOutputPath），不再决定下一轮 Execute 类型；下一轮类型由 executePolicy(initial/retry) 推导（决策④）。
- 兄弟 passed Level 的 source 差异用**gate-first 惰性仲裁**处理：level_manager 在收口边界跑该兄弟自己的冻结聚合 gate（L1→unit-tests.sh）；通过 → 保留 promotion、不重跑；失败/不可运行 → reset stale 重跑（由 level_manager 处理，本 Skill 不处理）。

## 退出码

- `0 PASS`：返回 proof，顶层立即把本 Level 记为 passed；不调用 Post-Lx，可按配置调用一次 Finally-Lx。
- `1 RETRY`：返回当前 fragments；顶层调用本轮 Post-Lx（若配置），再开始下一轮 Pre-Lx。
- `2 EXHAUSTED`：立即返回并进入 `waiting_user`。
- `3 NO_VERDICT`：证据缺失、畸形或 identity 不一致，立即进入 `waiting_user`。
- `10 TECHNICAL_FAILED`：checker、工具或环境基础设施失败，进入 `technical_failed`。

不直接提交、发布、远程部署或生产测试。外部动作必须在调用方已授权范围内执行。
