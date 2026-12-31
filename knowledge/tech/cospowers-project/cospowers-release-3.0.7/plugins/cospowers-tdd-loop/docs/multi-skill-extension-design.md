# extensions 支持同 hook 多 skill（串行·并行同位）方案

- 日期：2026-08-27
- 分支：`fix-tdd-loop`
- 范围：`plugins/cospowers-tdd-loop`（level_manager 状态机 / get_ext_skill / config schema / 驱动 SKILL.md / 测试）
- 状态：**待评审**（未实施）

## 1. 背景与目标

`extensions` 是 `tdd-loop-config.json` 里的 7 键对象（`pre/post/finally` × L1 与 `pre/test/post/finally` × L2），当前每个 hook 只接受**单个 skill 名或 null**。目标：允许一个 hook 配置**多个 skill**，在满足以下约束的前提下落地：

1. **完全向后兼容**：现有 `null | string` 配置、现有 workflow state、现有测试行为逐字节不变。
2. **串行派发**：编排器一次只派发一条 `invoke_extension` action，多 skill 在同一 hook 上**按声明顺序串行**执行，各自独立收口，互不耦合。
3. **并行同位语义**：同一 hook 的每个 skill 拿到**同一份 inputs / sourceIdentityBefore**，各自独立产出；不构成管道（前一个的输出不喂给后一个）。
4. 单 skill 时路径、文件名、actionId、`finalization` 结构与现状完全一致，保证旧 state 的 `resume` 兼容。

## 2. 现状基线（关键代码点）

| 层 | 位置 | 现状 |
|---|---|---|
| 配置模板 | `config/tdd-development.json:7-20` | `finally-Lx` 为单字符串 skill，pre/post 为 null |
| schema | `schemas/tdd-development-config.schema.json:23-32` | `extensions.<hook>` 类型 `["string","null"]` |
| 解析 | `scripts/get_ext_skill.js:19-22` | `getExtension` 只接受单字符串，数组直接 throw；正则 `^[a-z0-9][a-z0-9:-]*$` |
| 校验 | `scripts/level_manager.js:271-272` | `validateConfig` 对每个 hook 调 `getExtension` |
| pre 派发 | `level_manager.js:497-505` | 一个 skill → 发一条 `invoke_extension`；完成后 `phase='execute'` |
| post 派发 | `level_manager.js:520-534` | 一个 skill → 发一条；完成后收口（nextExecute / round++ / phase='pre'） |
| finally 派发 | `level_manager.js:470-479`、`749-764` | 晋级时冻结 `finalization.skill`；`nextAction` 发一条；`recordExtensionResult` 完成后 `phase='complete'` |
| 扩展收口 | `level_manager.js:546-604`（`extensionComplete`）、`606-675`（`recordExtensionResult`） | pre 无条件切 execute；post 无条件收口；finally 完成后直接 complete |
| 路径/actionId | `level_manager.js:162-187`（`expectedActionPaths`）、`420-430`（`issueAction`） | post/finally 固定 `post-result.json`/`finally-result.json` 单文件；actionId 无扩展序号 |
| re-init 保留 | `skills/cos-tdd-init/scripts/init_project.js:226,240` | `extensions` 整体随 `mergeConfig` 保留（object 即保留） |
| 幂等 | `level_manager.js:613-619` | finally 幂等只比对单个 `finalization.result` 的 path+digest |
| resume | `level_manager.js:817-833` | finally 中断只恢复 `status='pending'`，不区分第几个 skill |

## 3. 目标语义（并行同位）

同一 hook（如 `finally-L2`）配置 `["a:b-skill", "c:d-skill"]` 时：

- 状态机**连续派发两条** `invoke_extension` action（同一 hook、不同 `extSeq`/`actionId`/`resultPath`），串行执行。
- 两条 action 的 `inputs` 完全相同（`roundInputs` / `finallyInputs` 同一份），`sourceIdentityBefore` 相同。
- 每条独立完成、独立校验 resultPath、独立收口（`extension-complete` / `extension-record`）。
- **只有最后一条完成后**才推进 phase（pre→execute、post→下一轮、finally→complete）。
- **身份传播**：每个 finally skill 各自产出 `sourceIdentity`，但 `state.sourceIdentity` 只在**最后一条 completed** 后更新为它的产出；`identityTransitions` 仅记录最后一条 completed（它是唯一真正改变 `state.sourceIdentity` 的过渡），中间 skill 的产出只留痕于 `finalization.receipts`。
- **中断语义**：任一 skill 返回 `waiting_user` / `technical_failed`，状态机照常进入对应终态；`resume` 从**中断的那条 skill**（`index` 已持久化）继续，不重跑已完成 skill。

> 注意命名：这里“并行”指“同位（同一输入基线、独立产出）”，**不是真正并发**——受编排器一次一 action 约束，实际执行是串行的。

## 4. 配置格式变更

### 4.1 schema

`schemas/tdd-development-config.schema.json:23-32` 放宽值为 `string | null` 或字符串数组：

```json
"extensions": {
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "pre-L1":   { "$ref": "#/$defs/extensionHooks" },
    "post-L1":  { "$ref": "#/$defs/extensionHooks" },
    "finally-L1": { "$ref": "#/$defs/extensionHooks" }
  }
}
```

新增 `$defs`：

```json
"$defs": {
  "extensionHooks": {
    "oneOf": [
      { "type": ["string", "null"], "pattern": "^[a-z0-9][a-z0-9:-]*$" },
      { "type": "array", "items": { "type": "string", "pattern": "^[a-z0-9][a-z0-9:-]*$" }, "uniqueItems": true, "minItems": 1 }
    ]
  }
}
```

规则：
- `null` / 缺省 / `""` / 空数组 `[]` → 等价“无扩展”。
- 数组元素复用现有 skill-name 正则；**拒绝重复元素**（`uniqueItems`），拒绝非法元素。
- 数组至少 1 项（`minItems`；空数组用 `null` 表达，更清晰）。

### 4.2 示例

```jsonc
"extensions": {
  "pre-L1": null,                       // 无
  "finally-L1": "cospowers-tdd-loop:cos-code-review",            // 单 skill（现状，等价 ["..."]）
  "finally-L2": [                       // 多 skill：串行 cos-code-review → 团队归档
    "cospowers-tdd-loop:cos-code-review",
    "team:archive-evidence"
  ],
  "post-L2": ["team:analyze-a", "team:analyze-b"]
}
```

### 4.3 re-init 兼容

`init_project.js` 无需改：`extensions` 属于 `USER_CONFIG_FIELDS`，`mergeConfig` 在无 `--force` 时整体保留本地对象（含数组值），不覆盖。`defaultExtensions()` 仍产出单 skill 字符串，新增用户不会受影响。

## 5. 运行时设计

### 5.1 get_ext_skill.js：保留 getExtension，新增 getExtensions

`getExtension` **契约不变**（仍返回单字符串或 null，遇到数组仍 throw），保证 `workflow.test.js:211` 与任何外部消费者兼容。

新增：

```js
// 返回有序 skill 数组；无扩展返回 []
function getExtensions(config, hook) {
  if (!HOOKS.has(hook)) throw new Error(`unknown extension hook: ${hook}`);
  // …… 复用 getExtension 的 extensions 对象结构校验（必须为 object、键必须在 HOOKS 内）
  const value = extensions[hook];
  if (value === undefined || value === null || value === '') return [];
  const skills = Array.isArray(value) ? value : [value];
  if (skills.some((skill) => typeof skill !== 'string' || !/^[a-z0-9][a-z0-9:-]*$/.test(skill))) {
    throw new Error(`${hook} must be a skill name, an array of skill names, or null`);
  }
  if (new Set(skills).size !== skills.length) throw new Error(`${hook} must not contain duplicate skills`);
  return skills;
}
```

`module.exports` 增加 `getExtensions`；`HOOKS` 不变。

### 5.2 item 游标（持久化在 state.json）

`level_manager` 是无状态 CLI，每次调用读写 state.json，因此**游标必须落在 item 上**：

- **pre/post**：`item.extQueue`（复用单槽，因为同一 level 内 pre/post 永不重叠）
  ```js
  item.extQueue = { hook: 'pre-L1'|'post-L1', skills: string[], index: number } // index 指向下一待派发
  ```
- **finally**：扩展 `item.finalization`（resume/report 已读它）
  ```js
  item.finalization = {
    status: 'pending'|'completed'|'skipped'|'waiting_user'|'technical_failed',
    skills: string[],          // 新增
    index: number,             // 新增，指向下一待派发
    skill: string,             // 保留 = skills[index]（当前/最后派发者），report 兼容
    sourceIdentityBefore, sourceIdentityCurrent,
    receipts: [],              // 新增：按 actionId 的收条，见 5.4
    result,                    // 保留 = 最新收条，report 兼容
    createdAt, completedAt, checksPassed, interruptedAt
  }
  ```
- `resetLevel`（`level_manager.js:335-351`）补 `item.extQueue = null`；`initState` 的 item 初值补 `extQueue: null`。

### 5.3 pre / post 派发与收口

**`nextAction` pre 分支（现状 `:497-505`）改**：

```js
if (item.phase === 'pre') {
  let queue = item.extQueue;
  if (!queue || queue.hook !== `pre-${level}`) {
    const skills = getExtensions(config, `pre-${level}`);
    queue = skills.length ? { hook: `pre-${level}`, skills, index: 0 } : null;
    item.extQueue = queue;
  }
  if (queue && queue.index < queue.skills.length) {
    return issueAction(statePath, state, {
      action: 'invoke_extension', hook: `pre-${level}`, extSeq: queue.index + 1,
      skill: queue.skills[queue.index], level,
      workflowRunId: state.workflowRunId, runId: item.runId, round: item.round,
      inputs: roundInputs(state, item),
    });
  }
  item.extQueue = null;
  item.phase = 'execute';
  continue;
}
```

**`extensionComplete` pre 分支（现状 `:554-556`）改**：校验 actionId 后，推进游标；**未耗尽则保持 `phase='pre'`**（下次 `next` 继续派发下一条），耗尽才 `phase='execute'` 并清空 `extQueue`。

**post 同理**：`nextAction` post 分支按 `extQueue` 串行派发；`extensionComplete` post 分支在**最后一条**完成后才执行既有收口逻辑（nextExecute 取**最后一条** post-result 的 `nextExecute.taskType`，无则 `retryTaskType`；`previousAnalysis` / `round++` / `phase='pre'`）。中间 post skill 仍需写合规的 `post-result.json`（schema 不变），但其 `nextExecute` 被忽略。

> 单 skill 时 `extQueue` 长度 1：派发一条 → complete 后耗尽即切 phase，与现状完全一致。

### 5.4 finally 派发、收口、幂等、身份

**晋级创建**（`recordResult`，现状 `:749-764`）：

```js
const finallySkills = getExtensions(config, `finally-${result.level}`);
item.phase = finallySkills.length ? 'finally' : 'complete';
item.finalization = finallySkills.length ? {
  status: 'pending', skills: finallySkills, index: 0, skill: finallySkills[0],
  sourceIdentityBefore: result.sourceIdentity, sourceIdentityCurrent: result.sourceIdentity,
  receipts: [], createdAt: new Date().toISOString(),
} : { /* 现状 skipped 分支不变 */ };
```

**`nextAction` finally 分支（现状 `:470-479`）改**：从 `finalization.skills[finalization.index]` 取 skill，`extSeq = index + 1`；派发前把 `finalization.skill` 更新为当前 skill（report 兼容）。`finalization.status === 'pending'` 才允许派发。

**`recordExtensionResult` completed 分支（现状 `:641-659`）改**：

```js
const fz = item.finalization;
const before = fz.sourceIdentityBefore;
fz.receipts.push({ actionId: action.actionId, path: path.resolve(action.resultPath), digest: resultDigest });
fz.result = fz.receipts[fz.receipts.length - 1];          // 最新收条，report 兼容
fz.index += 1;
if (fz.index >= fz.skills.length) {
  fz.status = 'completed'; fz.sourceIdentityAfter = result.sourceIdentity;
  fz.checksPassed = true; fz.completedAt = new Date().toISOString();
  item.phase = 'complete';
  state.sourceIdentity = result.sourceIdentity;           // 仅最后一条生效（并行同位）
  // …… 沿用现状：更新各 passed level 的 acceptedSourceIdentity、push identityTransitions、清 interruption
} else {
  // 还有剩余 skill：保持 phase='finally'、status='pending'，下次 next 派发下一条
}
```

**幂等重放（现状 `:613-619`）改**：把遍历逻辑从“比对单个 `finalization.result`”改为“比对 `finalization.receipts[]` 中任一收条的 path+digest”，且不要求 status 为终态（finally 阶段内 replay 也应是 no-op）。这样重放**任一条**已记录的 finally 收条都安全。

**中断分支（现状 `:660-671`）不变**：任一 skill 非 completed 即置 `waiting_user`/`technical_failed` 终态；`fz.receipts` 已记录该条，`index` 已推进，`resume` 从剩余 skill 继续。

**resume finally 分支（现状 `:817-833`）改**：恢复 `status='pending'`、`sourceIdentityCurrent = sourceIdentity` 之外，**保留 `skills/index`**；对旧 state（只有 `skill`、无 `skills/index`）做归一化：`fz.skills = fz.skills || [fz.skill].filter(Boolean)`、`fz.index = fz.index || 0`、`fz.receipts = fz.receipts || []`。中断在第 k 条即从第 k 条续跑，不重跑已完成项。

### 5.5 action 路径与 actionId 扩展序号

`expectedActionPaths`（`:162-187`）与 `issueAction`（`:420-430`）引入 `extSeq`：

- **seq 不存在或为 1 → 不带后缀**，路径与现状逐字节一致（旧 state 兼容）。
- **seq > 1 → 追加 `-<seq>`**：

| hook | seq=1（现状） | seq=k（k>1） |
|---|---|---|
| pre | `pre-Lx-action.json` | `pre-Lx-action-<k>.json` |
| post | `post-analysis.md` / `post-result.json` / `post-Lx-action.json` | `post-analysis-<k>.md` / `post-result-<k>.json` / `post-Lx-action-<k>.json` |
| finally | `finally-result.json` / `finally-Lx-action.json` | `finally-result-<k>.json` / `finally-Lx-action-<k>.json` |

- `actionId` 追加 `:<seq>`：`...:invoke_extension:<hook>:<k>`。单 skill 不加后缀。
- `issueAction` 的调用方必须把 `extSeq` 放进 action 对象再调用；`validateActiveAction` 用 `action.extSeq` 重算路径并比对，天然一致。

### 5.6 validateConfig 与 schema 双保险

`level_manager.js:272` 的 `for (const hook of HOOKS) getExtension(config, hook)` 改为 `getExtensions(config, hook)`（数组不再 throw）。`:271` 的 unknown-hook 检查保留。schema 在 `doctor`/init 阶段做静态校验，level_manager 运行时校验兜底。

## 6. 驱动与文档更新

### 6.1 `skills/cos-tdd-development/SKILL.md`

**无需结构性改动**（驱动本来就按 action 一条条处理），但需补充两条约定：

1. 同一 hook 可能连续收到多条 `invoke_extension`（同 hook、不同 `extSeq`/`actionId`）。必须**逐条**阻塞等待 → 校验该 action 登记的 `resultPath` 存在且合 schema → 调 `extension-complete`/`extension-record`；**不得**在第一条返回后继续 `next`，也**不得**跨 action 合并结果。
2. finally 幂等已升级为**按 actionId**（`finalization.receipts`）：重放某一条 finally 收条是 no-op。

### 6.2 `docs/tdd-loop-user-manual.html`

更新 `extensions` 行（约 `:1153`）说明：每个 hook 可配置单个 skill 或**多个 skill（数组）**，多个按声明顺序串行执行、共享同一份输入。注意该文件为**混合行尾**，需字节级修改（见既有约定）。

### 6.3 `docs/cos-tdd-development-workflow.md`

该文件已在工作区被删除（git `D`），本方案不重建、不引用。

## 7. 兼容性分析

| 维度 | 结论 |
|---|---|
| 旧配置（`null`/`string`） | ✅ `getExtensions` 归一化为 `[]`/`[s]`，行为不变 |
| `getExtension` 函数契约 | ✅ 保持单字符串返回，`workflow.test.js:211` 等现有断言原样通过 |
| 旧 workflow state（resume） | ✅ seq=1 路径不变；`finalization` 缺 `skills/index` 时归一化回退 `[skill]`/0 |
| 旧 action 路径/actionId | ✅ 无 `extSeq` 时不加后缀，与现状一致 |
| 驱动脚本 | ✅ 无需改逻辑，仅文档补充约定 |
| result schema（post/finally） | ✅ 不变；每条 action 仍写独立合规结果 |
| re-init 保留 | ✅ `mergeConfig` 整体保留 `extensions`，数组值随对象保留 |
| 现有测试 | ✅ `workflow.test.js`、`project_init.test.js` 无需改动即回归 |

## 8. 边界与语义决策

1. **空数组 `[]`** → 等价 `null`（无扩展）。
2. **重复元素** → `validateConfig`/schema 双保险拒绝（`uniqueItems`）。
3. **post 多 skill 的 `nextExecute`** → 仅**最后一条**生效；中间条仍需写合规 `post-result.json`（schema 不变），其 `nextExecute` 被忽略。
4. **finally 多 skill 的最终 source identity** → 取**最后一条 completed** 的产出；中间 skill 的产出只进 `identityTransitions`，不传播。这是“并行同位”模型的固有权衡（顺序相关），写入文档让用户知悉。
5. **finally 中途中断与 resume** → 从 `index` 处续跑，保留已完成的 receipts/identityTransitions。
6. **pre/post 每轮重新读配置** → `readProjectConfig` 有 `configDigest` 冻结校验；`extQueue` 在进入 phase 时从冻结配置快照建立，round 间不会漂移。
7. **数组长度上限** → 不设硬限制；建议 ≤ 5，避免单 hook 串行过长阻塞流程。

## 9. 测试计划

**新增**

- `tests/get_ext_skill.test.js`：`getExtensions` 对 `null`/`''`/`undefined`/单字符串/数组/空数组的归一化；非法元素（`../scan`、数字）throw；重复元素 throw；unknown hook throw。
- `tests/workflow.test.js` 追加：
  1. 多 pre skill：`pre-L2: [a,b]` → 先 a 后 b，全部完成才进 execute（断言两次 invoke_extension 的 extSeq/actionId/skill）。
  2. 多 post skill：RETRY 后串行 a、b，最后一条的 `nextExecute` 决定下一轮 taskType。
  3. 多 finally skill：`finally-L2: [a,b]` → 两条 receipts 按 actionId 落 `finalization.receipts`，全部完成后才 `phase='complete'`、`state.sourceIdentity` 取 b 的产出。
  4. finally 中途 `waiting_user`：第二条中断 → 终态 `waiting_user`；`resume` 后从 b 续跑（断言 b 的 actionId/resultPath 复现）。
  5. finally 收条重放幂等：重复 `extension-record` 同一条 → no-op。
  6. **单 skill 回归**：现有测试全绿即覆盖（不新增重复用例）。
- `tests/project_init.test.js` 追加：re-init（无 `--force`）后 `extensions` 里的数组值原样保留。

**回归**

- `npm test`（`node --test tests/*.test.js`）全绿；重点看 `workflow.test.js` 的 finally/pre/post 既有用例无变化。

## 10. 实施里程碑

| 里程碑 | 内容 | 验收 |
|---|---|---|
| M1 | `get_ext_skill.js` 新增 `getExtensions` + 单测 | 单测绿；`getExtension` 契约不变 |
| M2 | schema `$defs.extensionHooks` + `validateConfig` 改用 `getExtensions` | doctor 校验通过；数组配置不再 throw |
| M3 | level_manager：`extQueue` / `finalization.skills+index+receipts` / 路径与 actionId 扩展序号 / resume 归一化 | 新增测试绿；单 skill 回归绿 |
| M4 | SKILL.md 补充约定 + manual.html 字节级更新 | 文档评审通过 |
| M5 | 全量回归 + 手工跑一条多 finally skill 工作流 | `npm test` 全绿 |

## 11. 不在本方案范围

- 真正并发执行多 skill（编排器一次一 action 模型下不引入并行 agent）。
- 管道语义（前一个 skill 输出喂给下一个）。
- 修改 post/finally result schema 本身。
- 恢复已删除的 `docs/cos-tdd-development-workflow.md`。
