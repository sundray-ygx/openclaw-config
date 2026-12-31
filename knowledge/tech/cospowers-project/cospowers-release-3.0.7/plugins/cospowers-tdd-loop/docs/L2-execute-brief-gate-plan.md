# L2 execute-brief → functional-tests gate 直读改造方案（评审稿 v2）

> 适用范围：`cospowers-tdd-loop` 插件（本仓库 `plugins/cospowers-tdd-loop/`）。
> 版本/分支上下文：`fix-tdd-loop`。
> 状态：已评审。评审后按序实施（见 §9 实施顺序）。
> v2 变更：brief 改由 **execute agent（execute-tdd-loop dispatcher）聚合派生**，auto-test 与自定义 test-L2 skill 均**无需为 brief 改动**；原因取**计数级**（不读 case_status）。

---

## 1. 需求与目标

需求原文（整理）：

1. L2 的 execute 阶段执行完成后，生成该 round 的**简要 JSON 记录**：包含 execute **成功/失败状态**，并提供**分析原因**。
2. 把 L2 的 gate 校验脚本 `functional-tests.sh` 调整为**默认直接读取该 JSON 状态**：JSON 状态为执行成功 → gate 门禁通过；否则失败。

一句话目标：**L2 的"过没过"改由 execute 阶段产出的测试结果 brief 驱动，而非由 gate 脚本另跑一条本地命令决定。**

---

## 2. 现状（改前事实）

- 每轮 L2 固定顺序 `Pre-L2 → Execute → Evidence(verify) → verdict`（`skills/cos-tdd-development/SKILL.md:100`）。
- L2 gate 固定为 `functional-tests.sh`，verify 以 `sh <checker.path> <source> <capabilityResultPath> <executeResultPath>` 调用它（`skills/verify-tdd-loop/SKILL.md:33`）。
- 目前 init 生成的 `functional-tests.sh`（`checkerScript`，`skills/cos-tdd-init/scripts/init_project.js:544-565`）是**重跑本地冻结命令**型：忽略 `$2/$3`，在项目根跑 `command`（由探测或 `--checker-command` 决定），把退出码转成 `{checker,pass,findings}`。
- L2 默认 execute：`initialTaskType=testing`、`retryTaskType=coding`（`init_project.js:267-279`）。因此 L2 有"测试轮"与"失败后 coding 修复轮"，**coding 修复轮没有新的测试执行产物**。
- 每个 L2 测试能力（auto-test 或自定义）都必须产出统一的 `test-execution-result`：`status(completed/technical_failed)` + `summary{total,passed,failed,skipped}` + `artifacts.caseStatus`（dispatcher 对每个能力结果跑 `validate_test_execution_result.js` 强制，`skills/execute-tdd-loop/SKILL.md:37`）。**此契约已对所有测试 skill 通用，是 brief 可统一派生的基础。**
- dispatcher 守则：合法读取"能力结果小 JSON"，**禁止读取结果引用的报告/日志/正文**（`execute-tdd-loop/SKILL.md:38`）。本方案只读 summary，**不触碰该守则**。
- execute 产物路径约束：`capabilityResultPath = <artifactRoot>/capability-result.json`、`resultPath = <artifactRoot>/execute-result.json`（`scripts/validate_execute_context.js:87-88`）。

---

## 3. 语义决策（已确认）

| 项 | 决策 |
|---|---|
| brief 载体 | **新建独立 brief 文件**：每轮 `<artifactRoot>/execute-brief.json`（固定名，不扩任何 schema） |
| brief 产出点 | **execute agent（execute-tdd-loop dispatcher）聚合派生**；skill 零改动、无 per-skill brief |
| "execute 成功"定义 | `status=completed && summary.failed===0 && summary.passed>=1`；0 passed（全 skipped / total=0）判失败 |
| 判定/原因来源 | **仅用能力自报的 `status + summary`**（计数级），附 `caseStatusPath` 指针；**不读 case_status 正文** |
| gate 读不到 brief | **严格 fail-closed**：判失败 |
| L2 失败收敛 | **交替收敛**：coding 修复轮之后强制回到 testing 轮 |
| brief 路径传递 | 固定文件名 `<artifactRoot>/execute-brief.json`；verify 按约定拼接传给 checker（不扩 schema、不加指针字段） |

---

## 4. 新增产物契约：execute-brief.json

### 4.1 位置与 schema

- 新增 `plugins/cospowers-tdd-loop/schemas/execute-brief.schema.json`
- 新增 `plugins/cospowers-tdd-loop/scripts/derive_execute_brief.js`：单脚本、双子命令 `derive|validate`（仿 `scripts/level_state.js init|progress` 模式）

内容形状（`additionalProperties:false`）：

```json
{
  "protocolVersion": "3.0",
  "level": "L2",
  "runId": "<workflowRunId>:L2:attempt-<n>",
  "round": 2,
  "taskType": "testing",
  "capability": "cospowers-tdd-loop:auto-test",   // 多 skill: "aggregate"
  "sourceIdentity": "<sha256:…>",
  "framework": "mcp",                               // 单 skill 原样；多 skill 可省略
  "executionStatus": "succeeded",                   // succeeded | failed | technical_failed
  "summary": { "total": 10, "passed": 7, "failed": 3, "skipped": 0 },
  "analysis": ["3/10 用例失败 (passed=7)"],
  "caseStatusPath": "<abs path 或 null>",           // 抄自能力结果 artifacts.caseStatus，不读内容
  "generatedAt": "2026-09-04T00:00:00.000Z"
}
```

### 4.2 derive 判定逻辑（唯一事实源，含成功语义）

`derive_execute_brief.js derive <briefOut> <capability-result...>`（单 skill 传 1 个、多 skill 传全部，dispatcher 已读并校验过这些结果）。对每个结果：

1. `status=technical_failed` → `executionStatus=technical_failed`；analysis 记"测试执行未完成（工具/连接/配置/环境），见其 artifacts/rawReport 引用"。
2. `completed` 且 `failed>0` → `failed`；analysis：`N/M 用例失败 (passed=P)`。
3. `completed` 且 `failed===0` 且 `passed>=1` → `succeeded`；analysis：`所有用例通过 (passed=N)`。
4. `completed` 且 `failed===0` 且 `passed===0`（total=0 或全 skipped）→ `failed`；analysis：`无通过用例(passed=0)，视为未执行成功`。

多 skill 聚合：`executionStatus = 全 succeeded ? succeeded : (含 technical_failed 且无 failed ? technical_failed : failed)`；`summary` 求和；analysis 按 skill 拼接；`capability="aggregate"`。
`caseStatusPath`：单 skill 抄该结果的 `artifacts.caseStatus`；多 skill 抄首个 failed/含 caseStatus 的结果。

### 4.3 validate 职责（与 functional-tests.sh 不重复）

`derive_execute_brief.js validate <brief>`：**合同校验（produce 端，fail-fast）**，只答"结构是否合法"，不判成败、不读证据、不产片段：

- required 字段、类型、runId/round/level/taskType 一致性
- `executionStatus ∈ {succeeded, failed, technical_failed}`
- `summary.total === passed + failed + skipped`、非负整数
- `analysis` 数组；`caseStatusPath`（如有）绝对且位于 artifactRoot 内
- 输出 `{ok, errors}` + 退出码（0/2/3，仿 `validate_test_execution_result.js`）

**与 functional-tests.sh 的本质差异**：

| 维度 | `validate` | `functional-tests.sh`(brief 模式 gate) |
|---|---|---|
| 生命周期 | execute 产方写完立即跑 | verify 阶段 Evidence 取证 |
| 输入信任 | 刚生成、需 fail-fast | 既成事实，读了即裁决 |
| 畸形处理 | `technical_failed`（合同违约，停机） | `pass=false`（当作本轮未通过 → RETRY） |
| 输出 | `{ok, errors}`，非片段 | verdict fragment + checker 日志 |
| 语义责任 | 不判成败 | 仅把 `executionStatus` 映射为 pass |

关键：**同一份"brief 解析失败"，validate 当 technical failure（宁可停机），gate 当一次失败证据（RETRY）**。validate 兜住产方，保证畸形 brief 到不了 gate。

---

## 5. Execute 侧：dispatcher 聚合派生 brief

### 5.1 数据流

```
capability agent(s): auto-test / 自定义 test-L2 skill
   └ 各自写 <capabilitiesRoot>/capability-result-<i>.json   (test-execution-result, 现状不变)
execute-tdd-loop(dispatcher):
   1. 逐能力读小 JSON 并跑 validate_test_execution_result.js   (现状不变)
   2. 汇总写 capabilityResultPath（单 skill 复制 / 多 skill 聚合 manifest）   (现状不变)
   3. ★新增: 把已读、已校验的每个能力结果交给
        node ${CLAUDE_PLUGIN_ROOT}/scripts/derive_execute_brief.js derive \
          <artifactRoot>/execute-brief.json <capability-result-1> [<capability-result-2> …]
      成功后跑 derive_execute_brief.js validate <artifactRoot>/execute-brief.json
      （只读 summary，不读 case_status / 日志正文，不违反现有守则）
   4. 写 execute-result.json                        (现状不变，brief 不进 schema，只作旁路固定名产物)
```

### 5.2 落点与身份

- 每轮固定一个文件 `<artifactRoot>/execute-brief.json`；不存在 per-skill brief。
- runId/round/sourceIdentity 取自能力结果/execute-context；`sourceIdentity` 与 execute 一致（testing 不改源码）。
- 不扩 `test-execution-result` / `execute-result` / `execute-context` 任何 schema；brief 是旁路固定名产物。

### 5.3 skill 影响

- **auto-test：零改动**（不新增"分析"，不产 brief；现状"不做分类/根因分析"守则不变——dispatcher 只做计数级统计）。
- **自定义 test-L2 skill：零改动**（本就必须符合 test-execution-result 契约，brief 由 dispatcher 统一派生）。

---

## 6. Gate 侧：functional-tests.sh 默认直读 brief

### 6.1 生成器改动（`checkerScript`，init_project.js）

按 checker 分两种生成：

- **L1 `unit-tests.sh`**：保持命令型，**零改动**。
- **L2 `functional-tests.sh`**：默认 **brief 型**；仅当用户显式传 `--checker-command 'L2=<cmd>'` 时生成命令型（opt-in 兼容旧行为）。

brief 型脚本仍是 heredoc-node、仍写 checker 日志，逻辑为：

```
verify 调用:  sh functional-tests.sh <source> <capabilityResultPath> <executeResultPath> <executeBriefPath>
# node argv 映射: $1→argv[2]=source, $2→argv[3], $3→argv[4], $4→argv[5]=briefPath
briefPath = process.argv[5]
若 briefPath 缺失 / 文件不存在 / JSON 非法 / 缺 executionStatus:
    pass=false
    findings=["严格门禁: 本轮无 execute brief(<path>)；仅 L2 testing 轮可产生",
              "请确认本轮 execute 为 testing 且已生成 <artifactRoot>/execute-brief.json"]
否则:
    pass = (brief.executionStatus === "succeeded")
    findings = pass ? [] : (brief.analysis ?? ["execute 未通过: " + brief.executionStatus])
日志写 <stageRoot>/output/checker-logs/functional-tests.log
stdout 唯一 JSON: {checker, pass, findings, briefPath, logPath}
```

多出的 `briefPath/logPath` 键被 `pev validateFragment` 容忍（`framework/bin/pev:387-406`），fragment 仍合法。

### 6.2 生成配套（init_project.js buildPlan/apply）

- `checkerCommands` / `detectCommands`：**L2 brief 模式不再需要探测命令**；放开"无命令即报错"（当前 `init_project.js:424`）。
- 确认摘要：L2 的 `checker-reminder/preserve-Lx` 文案改为"functional-tests.sh 默认读 execute brief；如需命令模式用 `--checker-command 'L2=<cmd>'`"。
- 保留"已存在脚本不覆盖"（非 `--force`），迁移见 §10。

### 6.3 verify 传入 brief 路径（固定名，不扩 schema）

`verify-tdd-loop/SKILL.md:33` verifier 调用追加第 4 参：

```
sh <checker.path> <envelope.inputs.source> <capabilityResultPath> <executeResultPath> \
   <path.join(envelope.artifactRoot, 'execute-brief.json')>
```

coding/testing 都传；coding 轮文件不存在 → checker 严格判失败 = 期望行为。

---

## 7. L2 状态机：交替收敛（coding 后强制回 testing）

### 7.1 矛盾点

L2 `initialTaskType=testing, retryTaskType=coding`。严格无-brief 下 coding 轮永远过不了 functional-tests，若 retry 恒为 coding 会循环到 exhausted。需交替。

### 7.2 level_manager.js 改动（小、集中）

规则：**post 阶段若上一轮刚跑完 retry 型（coding），则下一轮强制回 initial 型（testing）**。

```js
function postTaskType(item, proposed) {
  const { initialTaskType, retryTaskType } = item.executePolicy;
  if (initialTaskType !== retryTaskType && proposed === retryTaskType
      && item.currentExecuteTaskType === retryTaskType) {
    return initialTaskType;
  }
  return proposed;
}
```

套用到**两个**写入 `currentExecuteTaskType` 的位置：
- `nextAction` 的 `phase='post'` 块（`scripts/level_manager.js:572-576`）
- `extensionComplete` 的 post 分支（`level_manager.js:650` 附近），base = post extension 返回的 `nextExecute.taskType`（缺省 retryTaskType）

效果：
- L2 序列 `testing(fail) → coding → testing → …`；gate 只在 testing 轮读 green brief 判 PASS。
- L1（initial=retry=coding）条件不成立，行为不变。
- 无需新增持久 state 字段：post 阶段读 `item.currentExecuteTaskType` 时它仍是"刚完成轮"的类型。

> 预算说明：一次修复循环消耗 2 轮（test fail + coding），默认 gate `max_rounds=3` 只支持约 1 次修复循环后再测绿。文档写明：需多轮自动修复的项目调大 L2 gate `max_rounds`。

---

## 8. 信任模型与边界（重要）

- 本需求**有意把"execute 是否通过"收敛为"gate 是否通过"**，即 gate 不再独立重跑命令取证，而是**信任 execute 阶段自报的 summary**（判定来源选 A，方案 §3）。这与现状"Checker 独立读取测试产物、`failed=0 不得自证 PASS`"的守则冲突，是**接受的语义变化**，必须在 SKILL/文档显著标注。
- dispatcher 只做**计数级统计**（status+summary → executionStatus），仍不做失败分类/根因分析/重试；需要定位根因时，Post-L2 / Checkers / 人工仍读 `caseStatusPath` 指向的 `case_status.json`。
- dispatcher 仍**不读 case_status 等产物正文**，仅抄其路径指针，现有"只读取小 JSON"守则不被破坏。

---

## 9. 文件改动清单

**新增**
- `plugins/cospowers-tdd-loop/schemas/execute-brief.schema.json`
- `plugins/cospowers-tdd-loop/scripts/derive_execute_brief.js`（`derive|validate` 双子命令，导出函数可单测）
- `plugins/cospowers-tdd-loop/tests/derive_execute_brief.test.js`

**改写**
- `skills/cos-tdd-init/scripts/init_project.js`：`checkerScript` 支持 L2 brief 型 + L1 命令型；放宽 L2 无命令；确认文案；apply 透传
- `skills/execute-tdd-loop/SKILL.md`：聚合派生 `<artifactRoot>/execute-brief.json`（新增步骤 3），并注明只读 summary、skill 无需配合
- `skills/verify-tdd-loop/SKILL.md`：verifier 追加第 4 参 brief path
- `skills/tdd-loop/SKILL.md`：契约注记（brief 固定名 / strict / 交替 / 信任模型）
- `skills/level-manager/SKILL.md`、`skills/cos-tdd-development/SKILL.md`：交替规则、"L2 PASS 仅来自绿 testing 轮"
- `skills/cos-tdd-init/SKILL.md`：L2 checker 默认语义、`--checker-command L2=` 命令模式 opt-in、迁移说明

**无需改动**（相对 v1 收敛掉）
- `skills/auto-test/SKILL.md`、`references/execution-contract.md`：零改动（brief 由 dispatcher 派生，不新增分析职责）
- 任何自定义 test-L2 skill：零改动

**测试更新**
- `tests/project_init.test.js`：L2 默认生成 brief 型断言、`--checker-command L2=` 仍命令型、L2 无命令不报错、L1 不受影响
- `tests/workflow.test.js`（或新增）：交替序列 `testing-fail → coding → testing-green=PASS`；coding 后防呆；L1 不受影响
- `tests/derive_execute_brief.test.js`：success/failed/technical/全 skip 或 total=0/多 skill 聚合/畸形；单 skill 与多 skill 两种输入形状

**插件示例（可选）**
- `stages/verifiers/functional-tests-example.sh`：同步示例语义（真实项目流不依赖它）

---

## 10. 实施顺序（每步可独立验证）

1. `execute-brief` schema + `derive_execute_brief.js`(derive|validate，支持单/多结果输入) + 单测。
2. execute-tdd-loop 聚合派生 `<artifactRoot>/execute-brief.json` + SKILL 注记 + 相关测试（skill 零改动）。
3. init_project.js 生成器：L2 brief 型 + L1 命令型保留 + 无命令放宽 + `--checker-command` opt-in；更新 project_init 测试。
4. verify-tdd-loop / tdd-loop SKILL：把 `<artifactRoot>/execute-brief.json` 作第 4 参传给 verifier。
5. level_manager.js 交替规则 + workflow/level-manager 测试与文档。
6. 端到端：项目样例 init → 跑一轮 L2 testing（构造 green/red brief）→ 断言 gate fragment / verdict / 收敛序列。

---

## 11. 迁移与兼容 / 风险

- **存量项目**：已生成的 `functional-tests.sh`（命令型）在非 `--force` re-init 下保留不覆盖。启用新语义需：删除 `.cospowers/rules/6-tdd-loop/checkers/verifiers/functional-tests.sh` 后重跑该 run 的 init apply（gate/config 保留）。
- **信任模型变化（本需求固有）**：gate 不再独立重跑命令，改信 execute 自报 summary；需在 SKILL/文档显著标注，评估是否有合规/审计要求需要保留"独立重跑"的校验分支（此时用 `--checker-command 'L2=<cmd>'` 命令模式）。
- **coding 轮预算**：交替收敛使每次修复吃 2 轮，默认 `max_rounds=3` 仅支持一轮修复；文档说明如何调大；若不想 L2 内自动改码，可将 initial/retry 均配为 `testing`。
- **原因深度**：判定/原因取计数级（方案 A，已确认）。若后续要列失败用例名，再评估把 dispatcher 守则窄化为"允许读 `artifacts.caseStatus`"（方案 B），作为单独增量，不在本版范围。
- **fragment 校验**：gate 产物 JSON 含 `briefPath/logPath` 等额外键，`validateFragment` 容忍，无需改 pev。
