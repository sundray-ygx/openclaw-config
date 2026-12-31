# Decompose vNext 输出合同

本文件是三个正式产物、draft/output 冻结位、跨文件事实归属和 TDD 消费形状的单一事实源。工作流与目录生命周期由 `workflow-contract.md` 拥有，评分细则不在本文件定义。

## 唯一正式产物

正式 `output/<runId>/` 只允许以下三个文件：

- `output/<runId>/implementation-plan.md`
- `output/<runId>/task-graph.md`
- `output/<runId>/tasks.json`

三个文件共同构成一个冻结计划包，缺一不可。当前 run 的 input context、一份 Execute exploration summary 与 Plan、decisions 和 evaluation 都不是正式 output。

三个正式产物中，面向人阅读的标题和自然语言内容使用中文，包括两个 Markdown 的正文，以及 `tasks.json` 中的 `objective`、`acceptance` 和 `testRequirements`；路径、代码标识符、技术术语、JSON key 和其他协议字面量保留原文。该约定用于生成侧写作，不新增机械语言校验。

## implementation-plan.md

至少包含：标题、runId、输入模式、Design source 与范围；仓库现状与 repository ownership；按 task ID 解释跨任务策略与拆分理由；dependencies 与执行顺序；并行/串行策略和关键路径保护；subagent 分工、上下文边界和建议能力；里程碑、交付物与退出条件；风险、假设、非目标和 TDD 约束；来源覆盖摘要与 Execute handoff 时已知的已接受文档债务。逐任务的九字段精确事实只维护在 `tasks.json`；Markdown 不维护第二份精确任务合同。

上述内容按语义覆盖，不冻结普通正文的 heading 名称或数量。Execute 应把相关内容组织为紧凑、清晰且可独立评审的章节；Evaluator 按语义完整性与跨文件一致性评审，不以标题字面量代替语义判断。

不得包含可直接复制为实现的完整代码片段。文件和符号等实现锚点可以引用。

文件必须包含且只包含一个由 renderer 管理的 Task Facts 区块。Execute/Repair 不得手工写入或同步区块内部；renderer 从 `tasks.json` 生成精确命名为 `## Task Facts` 的固定五列表：

````markdown
<!-- cospowers:task-facts:start -->
## Task Facts

| Task ID | Repository | Objective | Outputs | Direct Dependencies |
|---|---|---|---|---|
| TASK-001 | `.` | 完成一个可独立执行的实现目标 | `src/example.ts`; `tests/example.test.ts` | none |
<!-- cospowers:task-facts:end -->
````

每个 task 恰好一行。`Task ID`、`Repository` 与 `Objective` 必须逐字等于 `tasks.json`，其中 Repository 使用反引号包裹；`Outputs` 把每个 output 路径分别放在反引号中并以分号分隔；`Direct Dependencies` 使用逗号分隔的直接前置 ID，无依赖时固定写小写 `none`。列名、列顺序、区域名和空依赖字面量不得改写或本地化。Task Facts 视图中 `Repository` 与 `Outputs` 路径内的 `;` 由 renderer 编码为 `&#59;`，validator 解析时先还原再与 `tasks.json` 比较；作者不得手工改写该编码。

marker 必须各出现一次、顺序正确且不与其他 managed marker 交叉或嵌套。marker 内字节必须等于 renderer 对当前 `tasks.json.tasks` 顺序的唯一投影；任何手工漂移都产生 `DERIVED_VIEW_CONFLICT`。marker 建立后，renderer 只替换两个 marker 之间的字节，marker 本身和区块外语义正文逐字不变。

## task-graph.md

至少包含与 `implementation-plan.md` 完全相同的受管 Task Facts 五列表、受管 Mermaid DAG、可并行任务组、关键路径判断、dependency 原因与跨任务/模块/仓库交接点，以及里程碑到任务的映射。Mermaid node label 固定投影 task ID、repository 与 objective。普通正文同样不冻结 heading 名称或数量，由 Evaluator 判断这些语义是否完整。

`tasks.json.tasks[].dependencies` 是唯一人工维护的精确依赖事实。除 renderer 管理的 Task Facts 与 Mermaid DAG 外，`task-graph.md` 不得再包含手写 ASCII DAG、逐任务 dependency 值表或其他枚举完整边集的视图。正文可以按 task ID 解释依赖原因、并行约束、关键路径和 handoff，但不得复制 dependency 数组。validator 在 managed region 外发现同时含 Task ID 列与 `dependencies`、`dependsOn` 或 `Direct Dependencies` 精确列的 Markdown 表时返回 `DUPLICATE_DEPENDENCY_VIEW`。

Mermaid 区块固定为：

````markdown
<!-- cospowers:dag:start -->
```mermaid
flowchart TD
  TASK_001["TASK-001 @ .: objective"]
```
<!-- cospowers:dag:end -->
````

依赖边方向固定为 dependency -> task。node 和 edge 保持 `tasks.json.tasks` 及每项 dependencies 的稳定顺序；label 中的特殊字符由 renderer 稳定转义。

`tasks.json.tasks[].dependencies` 是机器依赖事实；Task Facts 与 Mermaid 是 renderer 生成的人读视图，不允许作者维护第二份精确边集。

Mermaid DAG 的 node ID 只允许三种形式：短 ID `TNNN`、canonical ID `TASK-NNN`、Mermaid-safe canonical ID `TASK_NNN`。`TNNN` 必须有 node declaration，且 label 必须以对应的 `TASK-NNN` 投影开头；两种 canonical ID 可直接映射，若提供 label，同样必须以对应 ID 投影开头。repository 或 objective 正文中出现其他 `TASK-NNN` 文本不改变 node 身份。parser 必须先解析 node declaration/label 到 canonical task ID，再比较 canonical edges；无法映射、label 冲突或引用未知 task 的 node 均 fail closed。`GRAPH_CONFLICT` 必须分别列出实际 missing edges、extra edges 和 unknown nodes，不得只给笼统结论。

## tasks.json

draft 完整形状：

```json
{
  "protocolVersion": "3.0",
  "immutable": false,
  "tasks": [
    {
      "id": "TASK-001",
      "repository": ".",
      "objective": "完成一个可独立执行的实现目标",
      "outputs": ["src/example.ts", "tests/example.test.ts"],
      "dependencies": [],
      "acceptance": ["正常、边界和异常行为均有可观察判据"],
      "testRequirements": ["先形成失败测试，再覆盖正常、边界和异常行为"],
      "designRefs": ["<docsRoot>/4-module-design/output/2026-08-18-example/api/design.md#Example Design"],
      "writeScope": ["src/example.ts", "tests/example.test.ts"]
    }
  ]
}
```

published output 完整形状：

```json
{
  "protocolVersion": "3.0",
  "immutable": true,
  "tasks": [
    {
      "id": "TASK-001",
      "repository": ".",
      "objective": "完成一个可独立执行的实现目标",
      "outputs": ["src/example.ts", "tests/example.test.ts"],
      "dependencies": [],
      "acceptance": ["正常、边界和异常行为均有可观察判据"],
      "testRequirements": ["先形成失败测试，再覆盖正常、边界和异常行为"],
      "designRefs": ["<docsRoot>/4-module-design/output/2026-08-18-example/api/design.md#Example Design"],
      "writeScope": ["src/example.ts", "tests/example.test.ts"]
    }
  ]
}
```

以上完整形状以 `module-design` 为例；其他来源只按下方规则替换 `designRefs`。示例中的 `4-module-design` 是 module-design 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.module-design.outdir` 配了 outdir，取配置值；未配则用默认 `4-module-design`。

硬性合同：

- 顶层字段必须且只能为 `protocolVersion`、`immutable`、`tasks`；未知字段一律非法，`protocolVersion` 固定为 `3.0`。
- draft 中 `immutable` 必须为 `false`；正式 output 中 `immutable` 必须为 `true`。
- `tasks` 非空；每个 task 字段必须且只能为 `id`、`repository`、`objective`、`outputs`、`dependencies`、`acceptance`、`testRequirements`、`designRefs`、`writeScope`，九个字段全部必填，未知字段一律非法。
- `id` 按数组顺序连续为 `TASK-001` 到 `TASK-NNN`，不得跳号或重复。
- `repository` 表示当前 task 唯一的修改仓库，必须使用明确且规范的目录路径。`.` 仅表示实际修改仓库就是 `projectRoot`，不得在多仓库工作区中充当覆盖全部仓库的通配符；单仓库场景不因仓库边界增加额外拆分。机械校验只检查路径表达与 repository 归属，不以当前文件系统布局作为路径合法性的前提；实际 repository 边界由 Plan 建立并由 Execute 落实。
- `objective` 必须是非空的单目标陈述；详细行为进入 `acceptance` 和 `testRequirements`。
- `outputs`、`acceptance`、`testRequirements`、`writeScope` 必须是非空字符串数组；`dependencies` 必须是字符串数组且允许为空。
- `outputs` 和 `writeScope` 必须使用与当前 task 的 `repository` 一致的规范路径，不得包含 glob、placeholder 或抽象口号；每项必须等于该 repository 或位于其目录内。一个候选任务的修改路径跨越多个仓库时必须按仓库继续拆成多个 task，不得用扩大 writeScope 或正文说明绕过。
- 每个 output 必须等于某个同一 task 的 `writeScope` 路径，或位于该 scope 目录之下；output 和 writeScope 均不得跨 task 重复归属。确需顺序修改同一路径时必须重构任务边界并确定唯一 owner，不能用 prose 例外放宽合同。
- `designRefs` 随冻结来源变化：`feature-design`、`module-design` 或 `micro-design` 引用当前冻结的 Design root；常规 root 仍可使用 `3-feature-design/output/<featureRunId>/`（index、方案选型、ch02～ch05 与 openapi.yaml）、`4-module-design/output/<designRunId>` 或 `4-micro-design/output/<microRunId>`，但不再强制固定 stage。`3-feature-design` 是 feature-design 阶段的默认产物段，若该阶段在 `stage-config.json` 的 `stages.feature-design.outdir` 配了 outdir，取配置值；`4-module-design` 是 module-design 阶段的默认产物段，若该阶段在 `stage-config.json` 的 `stages.module-design.outdir` 配了 outdir，取配置值；`4-micro-design` 是 micro-design 阶段的默认产物段，若该阶段在 `stage-config.json` 的 `stages.micro-design.outdir` 配了 outdir，取配置值；均未配时用各自默认段。示例中的 `<docsRoot>` 是项目内相对形式的产物根，`docsRoot` 基座默认 `.cospowers`，可配 `paths.docsRoot`，特性模式为 `.cospowers/<feature>/docs`，遗留模式为 `.cospowers/docs`。引用必须命中 root 内真实普通文件和 heading。`request-driven` 固定为 `[]`，不得伪装 Design 来源。
- `dependencies` 只列调度 DAG 的直接前置 task ID，不得重复、引用未知 ID、自依赖、形成环或同时保留可经另一前置到达的传递边。源码 import 关系本身不自动构成调度边。传递依赖 finding 必须同时显示冗余边 `task -> dependency` 和替代可达路径。
- dependency、接口引用、公共 Design 引用或验收说明可以跨仓库；`repository` 只定义当前 task 的修改归属，不限制其读取或依赖关系。
- `acceptance` 必须描述可观察结果，不得只复述 `objective`；`testRequirements` 必须要求先形成失败测试，并按适用性覆盖正常、边界、异常和集成行为。
- `acceptance`、`testRequirements` 中的代码标识符、函数签名、参数顺序、字段集合、数值边界、零值行为、路由/状态码和依赖方向属于任务关键精确合同，必须与 `designRefs` 指向的冻结 Design、仓库锚点或已记录 decisions 相容；不得用概括签名、近义字段或无来源数值替代。其来源映射保存在 exploration summary，不给 task 增加额外字段。
- 直接相关任务必须保持生产者—消费者接口握手一致，包括公开签名与返回结构、调用参数顺序、错误/JSON 字段、边界语义和依赖方向。机械校验不证明这些语义合同正确，Execute 必须在 handoff 前核对；Evaluator 首次建立完整语义基线时对照可信 Plan 全量覆盖，此后只复核 Repair 变更及其直接耦合范围。

## 跨文件事实归属

- 全部九字段逐任务事实：`tasks.json` 是唯一维护面和事实源；两个五列表与 DAG 只是 renderer 对其中五项的派生视图。
- Execute 与 Repair 的写作和机械校验顺序由 workflow contract 唯一规定。本合同只要求 `tasks.json` 是 canonical task 事实源，Repair 也只在其中修改九字段；两个 Markdown 消费 JSON，managed views 由 renderer 生成。
- 执行策略、subagent 分工、里程碑、风险：以 `implementation-plan.md` 为完整说明。
- 图、并行分组、关键路径和交接视图：以 `task-graph.md` 为人读说明，但必须忠实于 `tasks.json`。
- Execute 偏离无歧义 Plan、或新增任务关键精确声明无法取得依据时，必须由 Evaluator 形成 semantic finding 并在正常发布前消除。Plan 基线矛盾、同级或更高权威证据支持 Execute 的 Plan 偏差和内部引用精度问题按 Evaluator 合同记入非阻断 `notes`；低权威仓库现状不能覆盖用户 decisions、用户事项或冻结 Design 目标。第三次 Repair 后仍有 semantic findings 时，是否冻结为保守发布由 workflow contract 唯一决定；保守发布不把未解决 finding 改写成已通过结论。

Mechanical Verify 校验 managed marker 的完整性、派生字节、`tasks.json` canonical facts，以及 managed region 外不存在手写精确 dependency 表。区域缺失、重复、交叉、嵌套、表头或行格式错误、任务缺失/重复/未知、派生内容与 `tasks.json` 冲突，或出现 `DUPLICATE_DEPENDENCY_VIEW` 时均 fail closed。区域以外的逐任务说明、dependency 原因、subagent 表、里程碑、风险及 `TASK-001—004` 等范围表达都不是机械任务事实，不得被解析器据此补齐或推翻派生视图。

新 draft 中 renderer 可在首个 H1 后创建 Task Facts marker，并在唯一 `## Dependency DAG` 下创建 DAG marker；缺少该标题时追加。已有唯一旧 Task Facts 区和唯一 Mermaid block 可一次性迁移。任一 marker 已建立后，缺失、重复、交叉或嵌套都机械失败，不重新猜测位置。renderer 只作用于当前 `internal/<runId>/draft/`，绝不改写冻结 output。

流程完成后向下游报告当前 `<stageRoot>/output/<runId>/tasks.json`；只有 `immutable:true` 的正式文件可被消费，draft 和 internal 不得作为交付输入。`immutable:true` 只表示三件套已由 publisher 机械冻结，不单独证明 Evaluator findings 为空；正常与保守发布的 `accepted-gap:`、以及保守发布的未解决 findings，由主 Agent 按 workflow contract 在最终回复中报告。

`publish-plan.mjs` 是唯一 finalizer：先在当前 run 的 draft 调用 renderer，再运行完整机械校验，之后在 staging 中把 `tasks.json` 的顶层 `immutable:false` 改为 `true`，两个 Markdown 保持渲染后的字节，原子安装到 `output/<runId>/` 并校验发布包。它不读取或修改其他 run，也不创建 archive。
