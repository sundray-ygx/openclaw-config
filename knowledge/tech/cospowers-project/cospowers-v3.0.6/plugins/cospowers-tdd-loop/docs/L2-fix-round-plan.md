# L2 修复轮(round)语义重构方案：coding+testing 作为一个完整 round 实施稿 v1

> 适用范围：`cospowers-tdd-loop` 插件（本仓库 `plugins/cospowers-tdd-loop/`）。
> 分支上下文：`fix-tdd-loop`。当前分支已落地「brief gate + 交替收敛」；本方案在其上把 L2 fix 循环重构成 **round = gate 单元**。
> 状态：**已评审**。评审确认后按 §9 实施顺序落地。
> 已确认决策（2026-09-05 提问确认）：①每修复轮计 1 round；②保留 retryTaskType=testing 纯重测；③L2 每 attempt 首轮恒纯 testing；④Post-L2 只做分析、不再决定下一轮类型；⑤兄弟 identity 差异**不用 acceptedSource 差异盲目 reset**，改为跑兄弟自己的冻结聚合 gate 仲裁；⑥兄弟 gate 通过即接受（acceptedSource 刷成新 S'）、不重跑；⑦仲裁**惰性**执行——在 nextAction 要推进该 passed 兄弟之前（覆盖 finally 评审改码）。

---

## 1. 需求拆分

需求原文（整理）：当前 L2 修复循环过重——首轮 testing→gate 合理；但 RETRY 后先跑一个独立 coding round（无 gate、无 brief、必 RETRY），再靠交替规则强制回 testing round，导致一次修复吃掉 2 个 round、round 数虚高、流程拉长。期望 **首次循环只 testing→gate；之后每次 RETRY 都是 coding+testing→gate 的一个完整修复 round**。

拆分为可验收需求条目：

| # | 需求 | 验收 |
|---|---|---|
| R1 | L2 每个 attempt 的第 1 轮恒为**纯 testing**（真测一次）→ gate。 | 第 1 轮 run_level 只含 testing 步；绿→PASS；红→RETRY。 |
| R2 | RETRY 后的每个后续 round = **一次完整修复**：先 coding 改码、再 testing 实测、再 gate；**1 个修复 = 1 round**（round 数不再因 coding 单独 +1）。 | 第 2..N 轮 plan=[coding,testing]（当 retryTaskType=coding）；gate 只对当轮 terminal testing 的 brief 裁决。 |
| R3 | coding 步**不 gate、不产 execute-brief**；gate 证据与 brief 只来自该 round 的 terminal testing 步。 | coding-only 中间态在 L2 不再出现；brief 派生与 fragment 内容与当前一致。 |
| R4 | round 预算按 round 计：默认 gate `max_rounds=3` → 首测 + **至多 2 次完整修复**。 | 预算/停滞/耗尽逻辑不变，只是每个 RETRY 消耗 1 轮而非 2 轮。 |
| R5 | config 语义重解释：L2 `initialTaskType` 强制 `testing`；`retryTaskType`=coding ⇒ 修复轮、testing ⇒ 纯重测轮（值不变，语义更清晰）。 | L2-only、L1+L2 两种 `--levels` 均通过 doctor/validateConfig。 |
| R6 | 移除 L2 的**交替收敛**机制（`postTaskType`）及其派生文案/测试。 | 不再有"coding round 后强制回 testing"代码路径与文档。 |
| R7 | 契约支持单 round 顺序执行多 capability 步（含 coding→testing），分步上下文/结果、修改后 sourceIdentity(S')正确贯穿到 terminal testing 与 level-result。 | execute-context schema/validator、dispatcher、tdd-loop 均 plan-aware。 |
| R8 | coding 修复产物纳入审计但不改变 gate。 | execute-result 记录 coding 步结果路径与 S'；functional-tests gate 仍只读 terminal testing brief。 |
| R9 | 文档/SKILL/init 文案/用户手册/README/config 模板同步语义。 | 无残留"一次修复吃 2 轮""coding round RETRY 是期望"等旧表述。 |
| R10 | 回归：L1 不受影响；retryTaskType=testing 纯重测；多 test-L2 skill；finally-L2；resume/identity 传播；E2E。 | §8 测试清单全绿。 |
| R11 | **兄弟 passed Level 不做 acceptedSource 差异的盲目 reset**：source 被接受后若兄弟 acceptedSource≠新 S'，先跑**兄弟自己的冻结聚合 gate**（L1→`unit-tests.sh`）在新源码上仲裁；通过→接受、不重跑；失败→reset stale。 | 仲裁三态（pass/fail/unrunnable）行为符合 §6.1；无"仅因 identity 变即 reset 兄弟"的代码路径。 |

---

## 2. 现状（改前事实，代码为准）

- 每轮 L2 固定 `Pre-L2 → Execute → Evidence(verify) → verdict`（`skills/cos-tdd-development/SKILL.md:100`），tdd-loop 每轮只跑**单一 taskType**（`skills/tdd-loop/SKILL.md:28`）。
- L2 默认 execute：`initialTaskType=testing, retryTaskType=coding`（init 生成 `init_project.js:280`，模板 `config/tdd-development.json:21-24`）。
- `currentExecuteTaskType` 在 init=initial(:429)、post 收口被 `postTaskType` 改写(:587)、resetLevel=initial(:379)。
- 交替收敛：`postTaskType()`（`level_manager.js:349-359`）在"上一轮刚跑完 retry 型"时强制回 initial 型；应用点 = `nextAction` post 块(:587) 与 `extensionComplete` post 分支(:663)。
- 每 RETRY：`recordResult`(:844-851) → 轮次/总轮/停滞上限检查 → `phase=post` → post 收口 `round+=1`(:588/:664) → 下一轮。**coding 独立成轮 ⇒ 每修复吃 2 轮**。
- gate 语义（brief 型）：functional-tests.sh 只读 `<artifactRoot>/execute-brief.json`（`init_project.js:597-628`）；coding round 无 brief ⇒ 严格 fail ⇒ RETRY，属现状"期望行为"。
- execute-brief 只由 **testing 轮**派生：dispatcher 读能力结果 status+summary 计数级汇总（`execute-tdd-loop/SKILL.md:40-47`、`derive_execute_brief.js:52-72`）；能力上下文为**单一 taskType**（`schemas/execute-context.schema.json`、`validate_execute_context.js`）。
- coding 能力：`cos-tdd-coding` Execute capability 模式只读 execute-context + previousFragments/analysis 改码，返回 `sourceIdentityAfter`（`cos-tdd-coding/SKILL.md:11-18`）。
- 跨级 identity 现状有两处触发，均"盲目"：
  - eager：`recordResult`(:815-823) 任一轮结果 sourceIdentity 变化即更新 state 并 reset 其它 passed Level 为 stale（对 RETRY 轮也生效）。
  - lazy：`nextAction`(:518-521) 扫到 passed 兄弟 `acceptedSourceIdentity≠state.sourceIdentity` 即 resetLevel stale。
  - finally 盲刷：`recordExtensionResult` completed(:724-727) 把全部 passed Level 的 `acceptedSourceIdentity` 直接刷成 `result.sourceIdentity`（不经兄弟 gate）。

---

## 3. 语义决策（已确认 + 派生）

| 项 | 决策 |
|---|---|
| 修复轮计数 | **每修复轮 = 1 round**。`max_rounds=3` ⇒ 首测 + ≤2 次完整修复（R4） |
| 首轮 | L2 attempt 第一轮恒 `[testing]`（R1、R3）；validateConfig 强制 L2 `initialTaskType=testing` |
| 修复轮 plan | `round>1 && retryTaskType===coding` ⇒ `[coding, testing]`；`retryTaskType===testing` ⇒ `[testing]`（纯重测） |
| gate 事实源 | 仅 terminal testing 步的 execute-brief（R3）；coding 不产 brief 不 gate |
| Post-L2 | 只写 analysis（`analysisOutputPath`），**不再输出/生效 `nextExecute.taskType`**；下一轮 plan 由 executePolicy 推导（R6 相关） |
| L1 | 不变（cos-tdd-coding controller 自管 task 轮；execute 恒 coding，不引入 plan/gate 语义） |
| 交替机制 | 删除 `postTaskType` 与"上一轮类型"判断；下一轮 taskType 对 L2 恒为 terminal `testing`，是否含 coding 步由 (round, retryTaskType) 在 run_level issue 时决定 |
| identity 传播（gate-first 仲裁） | 不做 acceptedSource 差异的盲目 reset。红轮改码是**临时**的，不改 `state.sourceIdentity`；source 在 PASS/finally 被接受时才写入 `state.sourceIdentity`，但对 passed 兄弟**先跑其自己的冻结聚合 gate**（L1→`unit-tests.sh`）在新源码上仲裁：通过→接受（acceptedSource 刷成新 S'）、不重跑；失败→reset stale 整轮重跑；兄弟 gate 不可独立运行/非 verifier/技术失败→保守 reset（见 §6.1） |

> 决策"identity 传播"（⑤⑥⑦）属本次重构顺带修正：现状两处触发（recordResult :815-823 eager、nextAction :518-521 lazy）都仅凭 acceptedSource 差异就 reset 兄弟，加上 finally 盲刷(:724-727)，会让 L2 一旦改码就把 L1 整轮拉回重跑，流程拉得很长。改为**gate-first 惰性仲裁**：兄弟只在其真要被重新验证时才跑一次自己的冻结聚合 gate，gate 通过即保留 promotion、失败才整轮重跑。实现见 §6 A-4/A-8/A-9 与 §6.1。

---

## 4. 目标 round 模型

### 4.1 状态轨迹（默认 retry=coding）

```text
attempt 内（round = gate 单元，round 数一次修复 +1）：
round 1   Execute=[testing]          → gate(brief) ── 绿 → PASS（无 coding）
                                    └─ 红 → RETRY
round 2   Execute=[coding,testing]   → gate(brief) ── 绿 → PASS
                                    └─ 红 → RETRY
round 3   Execute=[coding,testing]   → gate(brief) ── 绿 → PASS
                                    └─ 红 → round>=max_rounds(3) → EXHAUSTED(2) waiting_user
```

- 每 RETRY 恰耗 1 轮；`recordResult`/停滞/总轮预算逻辑**不改**。
- 首轮红、第 2 轮（修复）绿 = 一次修复共 2 轮（比现状 3 轮少 1 轮）。
- retryTaskType=testing 时 round2+ 的 Execute 均为 `[testing]`（纯重测不改码，同现"禁自动改码"语义）。

### 4.2 round = gate 单元的 Execute 结构

run_level action 新增/明确 execute.plan（有序 capability 步，terminal 步必为 testing）：

```jsonc
// L2 fix round（round>1 且 retryTaskType=coding）
"execute": {
  "taskType": "testing",            // 保持 terminal/gateable 类型（身份、Evidence、back-compat）
  "plan": [
    { "type": "coding" },                                    // cos-tdd-coding，改码，写 S'
    { "type": "testing",
      "skills": ["cospowers-tdd-loop:auto-test"],            // 来自 extensions.test-L2
      "framework": "mcp",
      "testConfig": "<abs .cospowers/rules/6-tdd-loop/auto-test/config.yaml>" }
  ]
}
// round 1 / retry=testing：plan = [{type:'testing', skills…}]（与现状 testing round 等价，不新增旁路产物）
// L1：execute.taskType=coding，无 plan（cos-tdd-coding 不自上而下消费 plan）
```

不变式：
1. L2 任意 round 的 `plan` 末步必为 `testing`（gateable）。
2. coding 步只在 `round>1 && retryTaskType===coding` 出现，且恒为 `plan[0]`。
3. `execute-brief.json`、gate fragment、Evidence 只消费 plan 中 **testing 步**的结果；coding 结果单独入 `execute-result.capabilityResults` 供审计。
4. `execute-result.sourceIdentityAfter` = coding 后 identity S'（testing 不改码）；level-result.sourceIdentity 随之 = S'。

### 4.3 修复轮内的 sourceIdentity(S') 贯穿

1. 该轮初始 sourceIdentity = S（= 上一绿/基线）。
2. coding 步：`cos-tdd-coding` 在真实工作树上改码，结果 `sourceIdentityAfter=S'`（改动后的确定性 tree 摘要）。
3. terminal testing 步实际跑在 S' 上，故 **testing 步上下文与结果的 sourceIdentity 应为 S'**（不得回写 S，否则"自报身份≠实测树"）。
4. `execute-brief`/execute-result/level-result 记 S'；`recordResult` 仅在 **PASS** 时接受 S'（§3 identity 决策）。

---

## 5. 契约改动设计（关键决策：multi-step 如何建模）

### 5.1 分层与兼容优先

保持"每个 run_level / execute-context **单一 typing 校验**"尽量不动，只把**多步顺序执行**做成 dispatcher 内部对"步"的展开：

- **round 级 execute-context 仍为 terminal 类型（testing）**，作用：runId/round/identity/sourceIdentity/gate、Evidence 消费、receipt。testing-only round（round1 与 retry=testing）**路径与现状完全一致，零行为回归**。
- **仅 fix round 需要额外 coding 步**：round plan 有 `plan[0]=coding` 时，dispatcher 把 plan 顺序执行，并为 coding 步 materialize 一个**派生 coding step 上下文/信封**（单一 typing=coding），供 `cos-tdd-coding` 与 `validate_coding_execution_result.js` 消费；coding 返回 S' 后，terminal testing 步的 step 上下文 sourceIdentity 更新为 S'，再走现状 testing 路径（可复用现有多 skill 聚合/派生 brief 逻辑）。
- 因此把"现状 testing 能力运行"抽成 dispatcher 内部函数 `runTestingStep(roundCtx)`；coding 步新增 `runCodingStep(roundCtx)` 返回 `{resultPath, sourceIdentityAfter}`。单步 round = 只调 `runTestingStep`，实现路径最小化。

### 5.2 需要新增的契约面

1. **run_level action.execute.plan**（仅 L2 携带；L1 不加）：有序步数组。`taskType` 保留 = 末步类型。
2. **execute-context（round 级）**：允许可选 `steps`/`fix` 标记（用于 tdd-loop/Evidence 判断"本轮是否 coding 修复轮"），但**不做**每步独立 typing 的顶层表达（避免 validator 从单型变多型）。
3. **fix coding step 的派生上下文**（新增旁路文件，仅 fix round）：
   - `<artifactRoot>/execute/fix/coding-context.json`：由 round context 投影（taskType=coding、capability=cos-tdd-coding、去除 skills/framework/capabilitiesRoot/testConfig、保留 inputs.gate/inputs.identity）。
   - `<artifactRoot>/execute/fix/coding-task.json`：step 信封（引用 coding-context + 同一 run-level-action.json 路径），供 validate_execute_context 绑定校验。
   - `<artifactRoot>/execute/fix/coding-result.json`：coding-execution-result（其 capabilityResultPath）。
4. **execute-result.json**：`capabilityResults` 增补 coding 结果路径；`sourceIdentityAfter=S'`；可加 `steps` 摘要。coding 轮状态不再作为 gate 证据。
5. **terminal testing step 上下文**：sourceIdentity 从 S 更新为 S'（写完 coding 结果后、跑 testing 前）。可写为派生文件或以参数覆盖；实现时以最小侵入为准，详见 §9-3。

### 5.3 校验面改动

- `schemas/execute-context.schema.json`：顶层仍单型；仅在 fix round 需要给 dispatcher 用的 `steps` 描述时补充可选字段并保持向后兼容；coding step 派生上下文另按既有 coding schema 校验（新增一个 `schemas/execute-step-context.schema.json` 或在现有 validator 加 `mode:step` 分支）。
- `validate_execute_context.js`：新增/放宽——当 binding 给出的是 **step 信封**时，允许 step.taskType 与 `action.execute.plan[i].type` 对齐（而不再要求等于 `action.execute.taskType` 全局值）；coding step sourceIdentity 允许等于 action.sourceIdentity 或上一 coding 结果 S'。
- `validate_coding_execution_result.js` / `validate_test_execution_result.js`：不改（各自校验单步上下文+结果）。
- `derive_execute_brief.js`：不改（只喂 terminal testing 步结果）。
- `schemas/execute-result.schema.json` / `validate_execute_result.js`：若现 schema 强制 `capabilityResults` 类型，需允许混入 coding 结果路径；确认后按实际放宽。

---

## 6. level_manager.js 改动清单

| # | 位置 | 改动 |
|---|---|---|
| A-1 | `validateConfig`（约 :273-275） | 新增规则：`level==='L2' ⇒ input.execute.initialTaskType==='testing'`（fail-closed，R5）。 |
| A-2 | `postTaskType`（:349-359）+ 应用点 :587 / :663 | **删除/废弃**。post 收口对 L2 把下一轮 taskType 固定为 terminal `testing`（对 L1 仍 coding）；不再读"上一轮类型"。 |
| A-3 | `nextAction` execute 相（:554-568） | 构建 run_level 时调用新 helper `buildRoundExecute(item)`：L1 返回 `{taskType:'coding'}`（现状不变）；L2 由 `(item.round, executePolicy.retryTaskType)` 推导 `execute.plan`（§4.2 形状），`taskType='testing'` 并带 skills/framework/testConfig。 |
| A-4 | `recordResult`（:806-823） | **删除 eager 兄弟 reset**：该块不再在任一轮（含 PASS）直接 reset 兄弟。仅 verdict=0（PASS）时把 `result.sourceIdentity` 接受进 `state.sourceIdentity`；兄弟是否 stale 改由 nextAction 惰性 gate-first 仲裁（A-9）。红 RETRY 轮即使 S'≠S 也不改 `state.sourceIdentity`。totalRounds/progress/stagnant 记录不变。 |
| A-5 | `resetLevel`（:379）/ `initState`（:429） | L2 的 `currentExecuteTaskType` 恒为 `testing`（terminal），不再有 coding 值；L1 维持 coding。 |
| A-6 | `extensionComplete` post 分支（:620-667） | L2（gateable level）：post-result `completed` 时不再要求 `nextExecute.taskType`；`nextExecute` 若出现即忽略或校验为 terminal testing；必填/可选 analysisOutputPath 逻辑保留。L1 维持旧契约（post 可声明 coding）。 |
| A-7 | `report` / `doctor` / level-state | `currentExecuteTaskType` 语义为 terminal 类型；progressDigest 规则不变（R4/R6）。 |
| A-8 | `recordExtensionResult` completed（:711-735） | **移除对全部 passed 兄弟的 acceptedSource 盲刷**（:724-727）：只更新 `state.sourceIdentity`；兄弟 accepted 交由惰性 gate-first 仲裁（finally 评审把代码从 S' 改成 S'' 时同样触发 A-9）。保留 promotion/identityTransitions 记录。 |
| A-9 | `nextAction` passed 兄弟扫描（:500-521） | 把"`acceptedSourceIdentity ≠ state.sourceIdentity` 即 `resetLevel`"替换为调用 §6.1 仲裁：兄弟 gate 在新源码 `state.sourceIdentity` 上通过 → 刷 `acceptedSourceIdentity=state.sourceIdentity`（保留 passed、continue）；失败 → `resetLevel` stale；兄弟 gate 不可独立运行/非 verifier/技术失败 → 保守 `resetLevel` stale 并记审计。仲裁必须在返回 `complete` 之前对所有 passed 兄弟收敛完毕。 |

> 说明：`item.currentExecuteTaskType` 字段保留但语义收敛为"本 level 的 terminal/gateable 类型"（L2=testing、L1=coding），减小对 state/report/resume/校验的冲击；是否含 coding 步由 `item.round` 与 executePolicy 在 issue 时决定，不落持久化 toggle。

### 6.1 gate-first 兄弟仲裁（新增 helper `scripts/run_sibling_gate.js`）

仲裁发生在 `nextAction` 推进 passed 兄弟之前（A-9，惰性）；入参 `(sourceRoot, siblingLevel)`，从该 Level `item.paths.checkers` 的冻结 manifest 解析 checker。行为三态：

| 判定 | 语义 | 动作 |
|---|---|---|
| 兄弟无独立可运行 gate（无 verifier / 唯一 checker 非 `kind=verifier` / 脚本缺失） | 无命令可代理聚合验收 | **保守 `resetLevel` stale**（保持旧 fail-closed，不因省流程而放大风险） |
| gate 在新源码 `state.sourceIdentity` 上 **通过** | 无回归，兄弟旧验收在新代码下仍成立 | `acceptedSourceIdentity = state.sourceIdentity`；**保留 promotion、不重跑**；写审计 |
| gate **失败** / 运行技术失败 / stdout 非唯一 JSON | 兄弟验收被破坏或无法证明 | **`resetLevel` stale**（走完整 TDD 重跑修复）；失败时写审计 |

执行细节：

- 调用形式：`sh <verifier.path> <sourceRoot>`（与 `l1_task_manager.js` 聚合 gate 同款；`unit-tests.sh` 读 `$2=source` 在项目根跑命令，输出唯一 `{checker,pass,findings}` JSON）。环境/超时/日志沿用冻结 gate 既有约定（可复用 L1 聚合 gate 的超时参数）。
- **gate 通过即接受的语义边界**（决策⑥，需在 SKILL/文档显著标注）：兄弟的 task 级 scoped 验收与 PASS proof 是**旧代码版本**上的；这里用兄弟自己的**冻结聚合 gate** 作为"无回归代理"来证明新代码下仍成立，不再重跑整轮 task 级验收。gate 只证明"不回归"，不重新裁判兄弟当初的 task 需求是否满足——这是本轮有意接受的语义折中。
- 审计产物：每次仲裁写 `<runRoot>/sibling-gates/<level>-attempt-<n>-revalidate.json`，记 `{checker,sourceIdentity,pass,reset:bool,resultPath,at}`，供 report/finally 复查与审计。reset 时附带 reason=`sibling_gate_failed|sibling_gate_unrunnable|sibling_gate_technical`。
- 每个 passed 兄弟在 `nextAction` 一个循环周期内**至多仲裁一次**（幂等：acceptedSource 已等于 state.sourceIdentity 则跳过），避免同源重复跑 gate。

### 6.2 与 finally / resume 的交互

- finally（A-8）只写 `state.sourceIdentity` 不再盲刷兄弟 accepted ⇒ 兄弟差异留到惰性仲裁统一判定；promotion 与 identityTransitions 语义不变。
- resume：`resetLevel` 会重建 attempt（round=1、accepted=null），惰性仲裁天然回退为"新 attempt 整轮重跑"，无需特判。

---

## 7. 下游 Skill/Script 改动清单

| 文件 | 改动 |
|---|---|
| `skills/tdd-loop/SKILL.md` | 读 `action.execute.plan`；写 round execute-context 并在 fix round 时让 dispatcher 展开 coding+testing；Evidence 只喂 terminal testing 的 capabilityResultPath/brief；步 1/2 描述改为 plan-aware；删除/改写 :53-55 "coding round 必 RETRY 是期望行为"段落 → 新的"fix round = coding+testing 一个 round；gate 只吃 terminal testing brief"表述。 |
| `skills/execute-tdd-loop/SKILL.md` | 动态能力模式改为顺序 step runner：`plan[0]=coding` 时先 materialize coding step 上下文+信封并 spawn cos-tdd-coding（写 fix/coding-result、取 S'），再把 terminal testing 步 sourceIdentity=S' 后按现状逐 skills spawn + 校验 + 聚合 + derive/validate brief；execute-result 聚合 coding+testing 结果。step 1 校验 execute-context 时允许 step 信封绑定。 |
| `scripts/validate_execute_context.js` | plan-aware：支持 step 信封绑定（step.taskType ↔ plan[i].type）；coding step 上下文合法；不破坏现有单型校验。 |
| `scripts/run_sibling_gate.js`（新增） | §6.1 gate-first 兄弟仲裁执行器：按兄弟 Level 冻结 manifest 解析 verifier，`sh <verifier> <source>` 跑新源码、解析 `{checker,pass,findings}`，按三态返回并写审计 `sibling-gates/<level>-attempt-<n>-revalidate.json`。 |
| `schemas/execute-context.schema.json` (+可新增 step 派生 schema) | 增加可选字段描述 steps/fix；新增/复用 coding step 派生上下文 schema。 |
| `scripts/level_manager.js` | 见 §6。 |
| `skills/level-manager/SKILL.md`、`skills/cos-tdd-development/SKILL.md`、`skills/cos-tdd-init/SKILL.md`、`config/tdd-development.json`、`README.md` | 同步语义：删除交替收敛/"coding 轮 RETRY"/"一次修复 2 轮"表述；新增 "1 fix = 1 round；round1 纯 testing；retry=coding=修复轮、testing=纯重测"；`--levels L2` 首测语义、max_rounds=3 → 2 次修复的预算说明。 |
| `docs/cos-tdd-development-execution-flow.md`、`docs/tdd-loop-user-manual.html`（统一 CRLF，字节级改） | 同步 §8.3/§11 与用户手册 L2 循环图、预算表。 |
| `skills/cos-tdd-coding/SKILL.md` | 无改动（Execute capability 模式已支持"读 fragments 改码 + 返回 S'"）；仅补一句 fix round 内 coding 步语义与 step 上下文路径。 |

---

## 8. 测试更新

| 测试 | 内容 |
|---|---|
| `tests/workflow.test.js`（或新增 L2 序列用例） | L2-only：round1 testing 红 → RETRY；round2 plan=[coding,testing]；round3 plan=[coding,testing]；round3 仍红 → exhausted(2)。断言每次 run_level action 的 `execute.plan` 正确、round 每次 RETRY 只 +1、无 coding-only 独立轮。 |
| 同上 | 修复后绿：round1 红 → round2 [coding,testing] 绿 → PASS（promotion identity=S'）。 |
| 同上 | retryTaskType=testing：round1 红 → round2 plan=[testing]（纯重测）→ 绿 PASS。 |
| 同上 | L1 回归：L1 execute 无 plan、`taskType=coding`、不受影响；红 RETRY 轮不改 `state.sourceIdentity`、不 reset 兄弟。 |
| `tests/run_sibling_gate.test.js`（新增） | 三态：unit-tests 在新源码 pass → 返回 accept(不 reset)；fail → reset；兄弟无 verifier / 脚本缺 / 技术失败 → 保守 reset。审计文件落盘字段。 |
| `tests/workflow.test.js` | gate-first 仲裁链：L1 先在 S 过；L2 改码后 PASS(S')；断言**先跑 L1 unit-tests gate**——通过 → L1 保留 passed 且 acceptedSource=S'、workflow 直接 complete（**无 L1 重跑**）；构造 unit-tests 在新码失败 → L1 reset stale 且以 attempt+1 重跑。 |
| 同上 | finally 改码场景：L2 finally(cos-code-review) 把 S' 改成 S'' → 不盲刷 L1 accepted，惰性仲裁对 S'' 再 gate-first（pass→accept / fail→reset）。 |
| 同上 | unrunnable 兄弟（如 sibling=仅 brief gate 无命令）→ 保守 reset；仲裁每 passed 兄弟每循环至多一次（幂等）。 |
| 同上 | Post-L2：analysis 写入、不声明 nextExecute 亦通过；声明的 nextExecute 被忽略/拒绝。 |
| `tests/derive_execute_brief.test.js` | 不变（只喂 testing 步）；补：输入只含 testing 结果、不含 coding 结果。 |
| `tests/validate_execute_context` 相关 / 新增 step 校验单测 | fix coding step 派生上下文 + step 信封通过；step.taskType 与 plan 对齐；S' 贯穿校验。 |
| `tests/level_manager`（若有交替收敛用例） | 删除/改写 alternation 用例。 |
| `tests/project_init.test.js` | L2 initialTaskType 强制 testing 文案；config 校验规则。 |
| `tests/brief_gate_e2e.test.js` | fix round 端到端：execute 派生 coding 结果 + testing 结果 + brief(仅 testing)；gate 读 brief；绿→PASS。 |

---

## 9. 实施顺序（每步可独立验证）

1. **契约先行**：run_level action.execute.plan + execute-context(round 级) 描述 + `validate_execute_context.js` plan/step 感知 + schema（含 coding step 派生上下文）。配套单测。
2. **状态机 + 兄弟仲裁**：level_manager A-1..A-9（强制 initial=testing、删除 postTaskType/交替、buildRoundExecute、PASS 才接受 S'、移除 finally 盲刷、nextAction 惰性 gate-first 仲裁）+ 新增 `run_sibling_gate.js`（§6.1）。先 `run_sibling_gate.test.js` 三态，再 workflow 序列断言（含 gate-first 链）。
3. **dispatcher 多步**：execute-tdd-loop step runner（coding step 上下文/信封/S'→testing 步 sourceIdentity）；testing 路径复用现有聚合/derive brief；execute-result 聚合。execute 层单测。
4. **tdd-loop**：按 execute.plan 写 round 上下文并展开 fix；Evidence/brief/gate 只消费 terminal testing。E2E fix round 绿/红断言。
5. **文档/SKILL/init/README/manual/config 模板**同步（§7）。
6. **收尾回归**：全量 `node --test tests/*.test.js`；L2-only 与 L1,L2 样例 init→一轮 testing→构造红/绿→断言 fragment/verdict/收敛序列；finally-L2 与 resume 抽查。

---

## 10. 迁移 / 兼容 / 风险

- **存量项目配置不用改字段**：initial/retry 值不变、语义重解释；但**运行语义改变**（不再有独立 coding round、round 消耗减半）。已在途 workflow 若按旧语义停在 coding round，升级后其 `currentExecuteTaskType=coding` 与"terminal=testing"规则冲突 → 建议：新起 workflowRunId，或在升级后 resume（resume 走 resetLevel 会归一到首轮纯 testing）。评审时确认是否需要在 resume 前加状态迁移/校验。
- **gate-first 仲裁属行为修正（§3 / §6.1，已实现）**：兄弟不再因 acceptedSource 差异被盲目 reset（record/finally 均不再 reset 兄弟，改由 `next` 收口边界 gate-first 惰性仲裁）；finally 不再盲刷兄弟 accepted（只刷本级）。注意：`state.sourceIdentity` 仍每轮跟踪以保 execute-context 与工作树一致（见 §11-2）。若个别场景依赖"改码即推进兄弟 identity"，需回退。
- **gate-first 的仲裁成本与信任边界**：每次仲裁在推进兄弟前跑一次兄弟自己的冻结聚合 gate（L1=完整 `unit-tests.sh`），命令可能较长且带环境/资源依赖 → 需要与 L1 聚合 gate 一致的超时、cwd/env 与日志约定（§6.1）。"gate 通过即接受"意味着**兄弟的 task 级 scoped 验收与 proof 仍是旧代码版本上的**，冻结聚合 gate 只充当"无回归代理"——需文档明示这一审计折中；对合规要求严格的项目，可配置为"通过仅预筛、仍 reset"（决策⑥的非默认变体）。
- **unrunnable 回退**：兄弟 gate 若是 brief 型（无命令，如理论上 L2 作兄弟）→ 无可代理 gate，按 §6.1 保守 reset，避免静默放行。
- **编码能力上下文变薄**（现状残留）：默认无 post-L2，fix coding 步只有 previousFragments（含 count 级 analysis）与真实源码，拿不到具体失败用例名。建议作为**独立后置增强**：把上一 testing 轮 `<artifactRoot>/execute-brief.json`（或其 `caseStatusPath`）以路径形式注入 fix coding step 上下文，供定位。本版不强依赖。
- **停滞检测与 count 级分析交互**：progressDigest = verify/round-<n> 树摘要，brief 分析仅计数。连续两次修复后失败计数不变 ⇒ fragment 内容不变 ⇒ `stagnantRounds` 可能快速触 `stagnationLimit=2` 误判 stalled。缓解：调大 stagnationLimit 或把 coding 结果摘要纳入 progressDigest（后置项）。文档需注明。
- **maxRounds 语义变化**：每修复=1 round，默认 3 ⇒ 首测 + 2 次修复；需在 init 确认文案、README、用户手册写清（要更多自动修复调大 L2 gate `max_rounds`）。
- **execute-result/level-result schema** 若对 `capabilityResults` 有类型约束需放宽（含 coding 路径）；评审时确认，避免漏改。

---

## 11. 实施偏差记录（2026-09-05，代码为准）

已按本方案实施并通过确定性单测（workflow / brief_gate_e2e / run_sibling_gate 等，`node --test tests/*.test.js` 全绿）。以下偏差是对方案文字的收紧/澄清，语义一致：

1. **execute.plan 采用最小形态**：run_level.execute 对 L2 恒为 terminal `testing`，`skills/framework/testConfig` 仍在顶层描述 terminal testing 步（与现状一致，round1/纯重测轮**不带 plan**、零回归）；仅 L2 修复轮追加 `execute.plan=[{type:'coding'}]` 表示"在 testing 前先跑一次 cos-tdd-coding"。语义 = §4.2 的 coding+testing 同轮、gate 只吃 terminal testing brief。L1 execute 不带 plan。
2. **`state.sourceIdentity` 仍在每轮跟踪**（红修复轮改码也更新），以保证下一轮 execute-context 的 source 与真实工作树一致（否则连续修复轮 identity 失配）。**兄弟 passed Level 的失效判定不再在 record/finally 盲目 reset**，改在 `next` 无活跃 Level 的收口边界做 gate-first 惰性仲裁（A-9 + `run_sibling_gate.js`）。对 §3/A-4"红轮不改 state.sourceIdentity" 的表述以此修正。
3. **finally 只刷本级 acceptedSource**（A-8）：completed 收口把本级刷成最终 source，兄弟走 gate-first 仲裁。
4. **Post 只做分析**：post-result 不再要求/作为 `nextExecute.taskType` 决策来源；若出现必须等于该级 terminal 类型（L2=testing），否则拒绝。
5. **agent 面指令已同步**：tdd-loop / execute-tdd-loop / level-manager / cos-tdd-development SKILL 已改写为"round=gate 单元、fix round=coding+testing、gate-first 兄弟仲裁"；execute-context 仍为 round 级单型（terminal testing），fix coding step 派生上下文与 S' 线程按 execute-tdd-loop SKILL step 3-6 执行，**需在含真实测试床/TP 的 E2E 中验证**（本仓确定性套件不覆盖该 agent 流）。
