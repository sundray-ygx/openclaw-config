# CoPowers PEV 框架参考实例

`example-cospowers-pev` 是一套完整的单阶段 PEV 参考实现：

```text
Context → Plan → Execute → Integration → Verify → Repair → Complete
```

它适合需求、设计、规划、文档生成、测试设计和编码等需要“先规划、再执行、最后独立验证”的阶段。框架负责通用编排、状态、并行、评审和恢复；扩展者主要定义本阶段的输入输出、业务提示词、质量清单和少量客观检查。

本框架只负责一个阶段内部的 PEV。多个阶段之间如何选择、排序和启动，由更上层的 Master 或业务入口负责。

> 这个目录位于仓库的 `examples/` 下，仅作为开发参考，不会被当前 marketplace 自动安装或加载，也不会改变任何现有插件流程。

## 如何使用这个实例

建议先运行原始实例的自检，确认本地 Node.js 环境能够执行框架：

```bash
node examples/example-cospowers-pev/framework/pev.mjs doctor \
  --stage-config examples/example-cospowers-pev/stage/stage.json

node --test examples/example-cospowers-pev/tests/pev.test.mjs
```

开发新阶段时，不要直接修改这份参考实例。把整个目录复制到 `plugins/<你的插件名>/`，然后依次完成以下工作：

1. 修改两个 manifest 中的插件名称和说明。
2. 修改 `stage/stage.json`，声明阶段输入、输出和执行策略。
3. 修改 `stage/prompts/`，写清楚本阶段各角色的业务要求。
4. 修改 `stage/checklist.md` 和 `stage/checks/`，建立质量门。
5. 运行 `doctor` 和测试，确认配置、状态流转和修复闭环可执行。
6. 需要正式发布时，再由插件维护者将新插件登记到 marketplace。

`.claude-plugin/` 和 `.codex-plugin/` 被保留，是为了展示同一个 PEV 阶段在两种宿主中的完整插件声明。它们属于实例本身；仅将目录放在 `examples/` 下不会注册插件。

## 1. 设计目标

### 高质量

- Plan 先建立可执行任务 DAG，再进入 Execute。
- 并行任务必须拥有互不重叠的文件边界。
- 多任务结果在需要时由独立 Integration Agent 装配。
- Verify 保持只读，不允许“自己写、自己改、自己判通过”。
- Reviewer 只产规则覆盖和 findings，最终路由由 Node.js Verdict 计算。
- 修复后进入新的完整 Verify 轮次，不复用旧结论。

### 易使用

- 扩展阶段主要修改 `stage/`，无需重写 Orchestrator 和状态机。
- 运行命令围绕唯一的 `runRoot`，不要求 Agent 手工携带大量 hash、contract 或路径字段。
- 核心语义分别由 `context.md`、`plan.md` 和 `evaluation.md` 承载，任务结果与修复记录只服务于执行和恢复。
- `state.json`、`checks.json` 和 `evaluation.json` 只承载机器状态与路由所需的最小信息。

### 可扩展

- 支持制品型阶段和直接修改仓库的工作区型阶段。
- 支持串行执行和基于任务所有权的波次并行。
- Integration 可以始终启用、始终关闭或由 Plan 决定。
- 支持语义质量清单和任意数量的 Node.js 客观检查器。
- 阶段配置允许增加自定义字段，核心只校验通用运行所需字段。

### 可恢复

- 每个 run 有一个稳定的 `state.json`。
- Context、Plan、任务结果、Evaluation 和修复记录自然落盘。
- 重新进入时只恢复未完成阶段，不要求重新执行已经完成的任务。

## 2. 流程架构

```text
用户目标 / 上游材料
          │
          ▼
  Context：目标、范围、决定、材料、验收
          │
          ▼
  Plan Agent：任务 DAG、依赖、所有权、执行波次
          │
          ▼
  Execute Agents
     ├─ Wave 1：无依赖、所有权不重叠，可并行
     └─ Wave 2：等待依赖完成后执行
          │
          ▼
  Integration Agent（按配置和 Plan 决定是否启动）
          │
          ▼
  客观检查器 + 只读 Verify Agent
          │
          ▼
  Node.js Verdict
     ├─ complete：原子发布或完成工作区任务
     ├─ repair：Repair Agent 定点修复，再完整复验
     ├─ user_decision：关闭真实决策后修复并复验
     └─ blocked：修复次数耗尽或无法安全继续
```

默认只启动一个 Verify Agent，不额外增加 Final Evaluator。复杂阶段可以在阶段提示词中扩展评审范围，但建议先验证单 Reviewer 无法满足质量要求，再引入多 Reviewer 和汇总层。

## 3. 目录结构

```text
example-cospowers-pev/
├── .claude-plugin/plugin.json    # Claude 插件元数据
├── .codex-plugin/plugin.json     # Codex 插件元数据
├── skills/
│   └── pev/SKILL.md              # 面向调用方的完整 Orchestrator
├── agents/
│   ├── plan.md                   # 生成任务 DAG
│   ├── execute.md                # 执行一个任务
│   ├── integrate.md              # 跨任务装配
│   ├── verify.md                 # 只读质量评审
│   └── repair.md                 # 定点修复
├── framework/
│   └── pev.mjs                   # 状态、结构检查、Verdict 和发布
├── stage/                        # 阶段开发者的主要修改区
│   ├── stage.json
│   ├── checklist.md
│   ├── prompts/
│   │   ├── context.md
│   │   ├── plan.md
│   │   ├── execute.md
│   │   ├── integrate.md
│   │   ├── verify.md
│   │   └── repair.md
│   └── checks/
│       └── output-readable.mjs
└── tests/
    └── pev.test.mjs
```

通常只需要修改 `stage/` 和两个 manifest 中的插件信息。`skills/`、`agents/` 和 `framework/` 是可以直接复用的默认实现；只有通用编排机制本身不满足需求时，才修改这些目录。

## 4. 十分钟创建一个新阶段

以下示例创建 `cospowers-api-design`。

### 第一步：复制并重命名

```bash
cp -R examples/example-cospowers-pev plugins/cospowers-api-design
```

修改：

- `.claude-plugin/plugin.json` 的 `name`、`description` 和版本。
- `.codex-plugin/plugin.json` 的 `name`、显示名称和描述。
- 准备正式发布时，再配置仓库 marketplace 中的插件名称和 source 路径。

入口 Skill 会在运行时读取 `.claude-plugin/plugin.json` 的插件名，并据此调度当前插件的 `pev-plan`、`pev-execute` 等 Agent；复制后不需要在 Orchestrator 中逐处替换命名空间。

### 第二步：定义阶段

编辑 `stage/stage.json`：

```json
{
  "protocolVersion": "1.0",
  "id": "api-design",
  "name": "API 设计阶段",
  "mode": "interactive",
  "delivery": "artifact",
  "maxRepairRounds": 2,
  "inputs": {
    "requirements": "上游需求文档"
  },
  "outputs": {
    "api_spec": "api-spec.md",
    "error_model": "error-model.md"
  },
  "execution": {
    "parallel": true,
    "integration": "auto"
  },
  "quality": {
    "checklist": "checklist.md",
    "blockingSeverities": ["critical", "error"],
    "checks": ["checks/output-readable.mjs"]
  }
}
```

### 第三步：填写阶段提示词

按业务需要修改：

- `prompts/context.md`：进入 Plan 前必须确认哪些输入和决策。
- `prompts/plan.md`：如何探索仓库、如何拆任务、任务应拥有哪些文件。
- `prompts/execute.md`：制品写作或代码实现要求。
- `prompts/integrate.md`：跨任务装配和一致性要求。
- `prompts/verify.md`：评审方法、证据和 finding 口径。
- `prompts/repair.md`：允许修什么、不能如何绕过问题。

这些文件描述阶段业务规则；不要在其中重写状态流转、轮次和 Verdict 逻辑。

### 第四步：填写质量清单

编辑 `stage/checklist.md`：

```markdown
- [API-Q-001] 所有公开接口均可追溯到明确需求或业务场景。
- [API-Q-002] 请求、响应和错误模型完整且无相互矛盾。
- [API-Q-003] 兼容性、幂等性、鉴权和限流约束有明确结论。
```

每条规则必须拥有唯一、稳定的 ID，格式为：

```markdown
- [规则ID] 规则正文
```

Verify Agent 必须把所有规则 ID 写入 `evaluation.json.checkedRuleIds`。Verdict 会拒绝缺项评审，因此“没有检查”不会被当作“没有问题”。

### 第五步：增加客观检查

客观检查器必须是 `.mjs`，由框架使用当前 Node.js 运行，不依赖 Bash、Python 或额外 npm 包。

调用参数固定为：

```text
node <checker.mjs> <targetRoot> <runRoot> <stageConfigPath>
```

stdout 必须只输出一份 JSON：

```json
{
  "id": "api-schema-valid",
  "passed": false,
  "findings": [
    {
      "id": "API-SCHEMA-001",
      "severity": "error",
      "route": "repair",
      "message": "OpenAPI schema 无法解析",
      "location": "openapi.yaml"
    }
  ]
}
```

`passed` 只是检查器的摘要，框架始终处理其 findings；`passed: false` 且没有 finding 时，框架会生成一个阻断 finding。检查器不负责最终裁决。检查失败时输出真实 findings；检查器自身无法运行时以非零码退出，不要伪造通过结果。

### 第六步：验证阶段

```bash
node plugins/cospowers-api-design/framework/pev.mjs doctor \
  --stage-config plugins/cospowers-api-design/stage/stage.json

node --test plugins/cospowers-api-design/tests/pev.test.mjs
```

`doctor` 检查配置、路径、清单规则和检查器是否可用。测试会跑通框架的失败路由、修复轮次、复验、发布和恢复闭环；真实 Agent 调度仍需在目标宿主中执行端到端验证。

## 5. Stage Config 字段

| 字段 | 含义 |
| --- | --- |
| `protocolVersion` | 当前固定为 `1.0`。 |
| `id` | 阶段稳定 ID，也是 `.cospowers/<feature>/<id>/` 的目录名。 |
| `name` | 人类可读阶段名称。 |
| `mode` | `interactive` 允许入口关闭真实用户决策；`autonomous` 不等待用户。 |
| `delivery` | `artifact` 在 candidate 中生成制品并由 Verdict 发布；`workspace` 直接修改目标仓库。 |
| `maxRepairRounds` | 自动定点修复上限；建议 1～2。 |
| `inputs` | 输入键和描述，Context 应记录实际路径或原始内容。 |
| `outputs` | 输出键和相对路径，必须位于 candidate 或目标工作区内；各路径不得重复或相互包含。 |
| `execution.parallel` | 是否允许 Plan 产生并行波次；并不强制所有任务并行。 |
| `execution.integration` | `always`、`never` 或 `auto`。 |
| `quality.checklist` | 相对 `stage/` 的语义质量清单。 |
| `quality.blockingSeverities` | 哪些严重度会阻断发布。 |
| `quality.checks` | 相对 `stage/` 的 Node.js 客观检查器数组。 |

配置允许添加阶段专属字段。核心不会因为出现自定义字段而拒绝运行，但阶段 Agent 是否使用这些字段，需要在对应 prompt 中明确。

## 6. 两种交付模式

### `artifact`

适合需求文档、设计文档、测试方案、报告、配置包等文件制品。

- Execute 把各任务产物写入 `<runRoot>/candidate/`；需要全局装配时，Integration 在此基础上生成或完善声明的输出。
- Verify 读取 candidate。
- Verdict 通过后只复制 `stage.json.outputs` 声明的文件到 `<runRoot>/output/`。
- 发布目录使用临时目录装配后一次 rename，避免半套输出。

### `workspace`

适合编码、重构、测试修复等直接修改目标仓库的阶段。

- Execute 按 Plan 的所有权修改目标仓库。
- `outputs` 建议登记变更清单、测试报告或其他可核验文件，不要把整个仓库根声明为输出。
- Verdict 通过后将项目根作为最终输出位置，不再复制代码。
- 并行任务必须拥有互不重叠的文件；无法保证时设置 `execution.parallel: false`。

进入 Integration 前允许 candidate 尚未齐备，因为装配本身可能负责生成最终文件；进入 Verify 前，`outputs` 声明的全部交付物必须已经存在且非空。

## 7. Plan 与并行执行

Plan 使用 Markdown，默认任务表为：

```markdown
| 任务 ID | 目标 | 依赖 | 独占所有权 | 验收方式 |
| --- | --- | --- | --- | --- |
| TASK-01 | 编写接口规范 | - | api-spec.md | schema 检查通过 |
| TASK-02 | 编写错误模型 | - | error-model.md | 错误码无重复 |
| TASK-03 | 补充交叉引用 | TASK-01,TASK-02 | index.md | 链接检查通过 |
```

对应波次：

```text
Wave 1: TASK-01 + TASK-02   并行
Wave 2: TASK-03             等待 Wave 1
```

框架不使用脚本强行解析任意 Markdown DAG。Plan Agent 负责给出清晰任务表和波次，Orchestrator 按表调度；脚本只检查 `plan.md` 是否存在，而不会因为标题或列名的轻微变化阻塞业务流程。

并行的必要条件：

1. 没有未完成依赖。
2. 文件和目录所有权不重叠。
3. 任务不依赖另一个任务尚未发布的内存状态。
4. 同一波的 Agent 先全部发出，再统一等待。

不满足任一条件时串行执行。并行是优化，不是质量目标。

## 8. Verify、Verdict 与 Repair

Verify 产出两份文件：

- `evaluation.md`：给人阅读的完整报告。
- `evaluation.json`：给 Verdict 路由的最小机器摘要。

`evaluation.json` 示例：

```json
{
  "round": 1,
  "checkedRuleIds": ["API-Q-001", "API-Q-002", "API-Q-003"],
  "findings": [
    {
      "id": "FINDING-001",
      "severity": "error",
      "route": "repair",
      "message": "错误模型缺少鉴权失败场景",
      "location": "error-model.md:42",
      "ownerTask": "TASK-02",
      "affectedFiles": ["error-model.md"]
    }
  ]
}
```

Finding 路由：

| route | 何时使用 | 后续动作 |
| --- | --- | --- |
| `repair` | 目标明确，候选结果存在质量问题 | Repair Agent 定点修改后完整复验 |
| `user_decision` | 存在多个有效目标选择，会改变语义或验收 | 入口关闭决策后 Repair |
| `none` | 不阻断的建议和信息 | 保留在报告中，不触发修复 |

严重度属于 `quality.blockingSeverities` 的 finding 不得使用 `route: none`，否则 Evaluation 或客观检查结果不可裁决。

Reviewer 不写 `passed`。Verdict 合并语义 findings 和客观检查结果后计算动作：

- 没有阻断 finding：完成并发布。
- 存在 `user_decision`：进入 `waiting-user`。
- 存在可修复阻断项且预算未耗尽：进入 Repair。
- 修复预算耗尽：`blocked`。

Verdict 在同一个命令中完成裁决、发布和状态收口，因此不需要额外的通过凭证或 Agent 手工传递哈希。

## 9. 运行产物

```text
<项目根>/.cospowers/<feature>/<stage-id>/
├── state.json
├── context.md
├── plan.md
├── work/
│   ├── TASK-01/result.md
│   ├── TASK-02/result.md
│   ├── integration-result.md
│   └── repair-1.md
├── candidate/                    # artifact 模式
├── verify/
│   ├── round-1/
│   │   ├── checks.json
│   │   ├── evaluation.json
│   │   └── evaluation.md
│   └── round-2/
└── output/                       # 通过后生成
```

- `context.md`：目标语义和输入事实的唯一交接。
- `plan.md`：任务 DAG 和验收约定。
- `work/`：任务、装配和修复记录，用于恢复。
- `candidate/`：评审前候选制品，不是正式输出。
- `evaluation.md`：每轮完整评审报告。
- `state.json`：唯一机器状态，由 `pev.mjs` 写入，Agent 不直接编辑。

框架不会为了减少文件而在成功后额外删除这些记录，也不会生成 accepted 副本、hash 清单和重复 handoff。

## 10. CLI 参考

所有命令均使用 Node.js 18 及以上，不依赖 npm install。

```bash
PEV="node <pluginRoot>/framework/pev.mjs"
```

| 命令 | 作用 |
| --- | --- |
| `doctor --stage-config <path>` | 验证运行环境、Stage Config、清单和检查器。 |
| `init --project-root <path> --feature <id> --stage-config <path>` | 创建或恢复 run，返回全部绝对路径。 |
| `status --run-root <path>` | 读取当前状态和本轮路径。 |
| `check --run-root <path> --artifact <context\|plan\|candidate\|evaluation>` | 轻量检查关键产物。 |
| `phase --run-root <path> --name <plan\|execute\|integrate\|verify>` | 执行合法状态迁移；Repair 后进入 Verify 会自动增加轮次。 |
| `checks --run-root <path>` | 运行 Stage Config 声明的全部客观检查。 |
| `verdict --run-root <path>` | 合并证据，计算 complete/repair/user_decision/blocked，并在通过时发布。 |
| `resume --run-root <path> --phase <plan\|repair>` | 用户决策关闭后恢复运行。 |

退出码：

| 码 | 含义 |
| --- | --- |
| `0` | 命令成功；Verdict 的业务动作由返回 JSON 中的 `action` 表示。 |
| `2` | CLI 参数或请求的操作非法。 |
| `3` | 产物不完整、Evaluation 不可裁决或证据缺失。 |
| `10` | 运行环境、文件或状态错误。 |
| `11` | Stage Config、清单或检查器声明错误。 |

`repair`、`user_decision` 和 `blocked` 都是成功计算出的业务路由，不会伪装成命令执行失败。调用方应读取 `action`，不要根据退出码猜测下一步。

## 11. 常见扩展方式

### 增加输出文件

在 `stage.json.outputs` 增加键和相对路径，再在 Plan 中给它分配唯一 Owner。不要在脚本里硬编码固定章节数量或文件名。

### 增加客观质量门

新增 `.mjs` 检查器并加入 `quality.checks`。检查器只产证据，Verdict 统一处理路由。

### 关闭并行

设置：

```json
"execution": { "parallel": false, "integration": "auto" }
```

Plan 仍然描述依赖和所有权，但 Orchestrator 按顺序启动 Execute Agent。

### 强制全局装配

设置 `execution.integration: "always"`。适合多章节文档、接口集合或需要统一索引的制品。

### 不允许自动修复

设置 `maxRepairRounds: 0`。首轮存在阻断 finding 时直接进入 `blocked`。

### 调整阻断严重度

修改 `quality.blockingSeverities`。通常保持 `critical` 和 `error`；warning 是否阻断应由阶段质量策略决定，不建议在 Reviewer 提示词中临时改变。

## 12. 常见问题

### Plan 有文件但无法继续

确认 Plan Agent 返回的是 `status: ready`。`needs_decision` 不是可执行计划，必须先更新 Context 并重新规划。

### 并行任务互相覆盖

Plan 的所有权划分不合格。立即停止当前波次，修正任务边界；不要让 Integration 猜测哪一份覆盖结果正确。

### Evaluation 被判不可裁决

根据错误检查：

- `round` 是否等于当前 state round。
- `checkedRuleIds` 是否覆盖 checklist 全集。
- `findings` 是否为数组。
- severity 和 route 是否使用支持的值。
- `evaluation.md` 是否存在且非空。

Verify Agent 在返回前会运行 `check --artifact evaluation`，通常可在热上下文内直接修正一次。

### 客观检查器失败但没有 finding

检查器进程异常应返回非零码；业务检查不通过应返回 `passed: false` 和 findings。框架始终处理检查器返回的 findings，不会因为错误的 `passed: true` 而忽略已报告问题，也不会把脚本异常当作普通质量问题继续消耗修复轮次。

### 修复后为什么还要完整 Verify

定点修改可能影响引用、接口或其他质量规则。新一轮 Verify 会重新执行客观检查和完整 checklist，避免旧结论覆盖新候选结果。

### 是否需要哈希

默认不需要。Agent 只按固定 runRoot 读写，Verify 只读，Verdict 紧接评审执行并原子收口。若某个阶段确实允许外部并发修改候选结果，可以在该阶段增加快照检查器，而不是让所有扩展者承担全局哈希协议。

## 13. 框架开发验证

修改 `framework/`、入口 Skill 或 Agent 通用协议后运行：

```bash
node --check examples/example-cospowers-pev/framework/pev.mjs
node --check examples/example-cospowers-pev/stage/checks/output-readable.mjs
node --test examples/example-cospowers-pev/tests/pev.test.mjs
```

测试覆盖：

- Stage Config、输出路径冲突和路径安全。
- Context、Plan 和 candidate 的状态门。
- 客观检查器执行及 findings 路由。
- Integration 装配完成后才检查正式输出是否齐备。
- 首轮失败和定点修复路由。
- 新轮次完整复验。
- 用户决定暂停与恢复。
- checklist 全集覆盖。
- artifact 原子发布和 run 恢复。

修改某个具体阶段的 `stage/` 时，至少运行 `doctor` 和该阶段的冒烟闭环。框架测试通过只证明通用机制可运行，最终交付质量仍取决于阶段 Context、Plan 规则、执行提示词和质量清单的质量。
