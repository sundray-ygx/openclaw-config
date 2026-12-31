---
name: execute-module-design
description: Use when a valid module-design Plan must be executed or repaired through an in-memory DAG scheduler with exclusive file ownership
user-invocable: false
---

# 执行模块概要设计

## Objective

在一次调用内校验并执行静态 DAG，按文件所有权调度 Writer、Database 和 FMEA，生成 Detail 或 Brief 正式产物。Execute 维护动态就绪队列，不修改模块方案、Discovery、Plan 或评估报告。

所有正文遵循，且 Execute 必须把这两条原则原样传给实际编写正文的 Writer：

- Remove all mannered prose.
- When a literal phrase is available, use it.

## Input contract

首次调用只传 `projectRoot`、`stageRoot`、`module`、`outputRunId` 与 `tr3Root`，其中 `tr3Root` 可为空，业务身份为 `projectRoot + stageRoot + module + outputRunId + optional tr3Root`。修复调用在相同绑定上增加 `callLocalRepairFindings`：

```text
source = module | cross
module = <本次修复 Owner>
sourceStatus = failed
findings = <本次评估直接返回且分配给该 Owner 的完整 finding 对象>
```

从收到的 `stageRoot` 定位阶段根，只定位 `internal/<module>/module-design-plan.md`、Discovery、`output/<outputRunId>/<module>/` 下的已批准模块方案与正式输出、DAG 明示输入和专项 JSON；`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。Plan 保存的 `outputRunId` 必须与调用值一致。不得依赖当前工作目录，不得扫描、重新选择或切换项目根、日期项目目录、TR3、OpenAPI 或同名方案。按 `input_mode` 校验：

- `overall_design` 要求规范化且可读的非空 `tr3Root`；精确 `tr3_design_ref` 必须可读并位于该目录内；非空且当前全部可读的 `source_refs` 必须包含该 `tr3_design_ref`；存在的 `openapi_ref` 必须来自 Discovery 且位于同一 `tr3Root`，缺失时允许“不适用”。
- `evidence` 要求空 `tr3Root`、范围文件已确认、`module` 同时属于 `modules` 和 `moduleDesignTargets`，并要求非空且当前全部可读的 `source_refs` 在范围文件、Discovery 与方案中完整一致。

不得自行推导 OpenAPI 文件名。

每次调度 Writer 前必须完整读取 [Writer Protocol](references/writer-protocol.md)，并按协议把节点合同展开成自包含任务；不得只给 Writer 一个 Plan 路径或让它自行推断节点。

## Plan validation

Plan 节点只能包含 `node_id, scope, depends_on, inputs, owned_paths, writer, completion`。调用任何写者前校验字段集合、节点唯一、依赖存在、无环、拓扑闭合、输入绑定、completion 可验证以及 `owned_paths` 全局互斥且不越出阶段根。Detail 且 FMEA 适用时，若 ch05(DFX) 节点的 depends_on 未包含 FMEA 节点，或其 inputs 未含 internal/<module>/module-fmea-result.json，判定 Plan 结构不完整并返回 blocked，不调度任何写者。

`writer` 只允许 `writer | database | fmea`。普通 Writer 只拥有一个正式 Markdown；Database 原子拥有数据库正式文档与内部 JSON；FMEA 只拥有内部 FMEA JSON。每个最终文件始终只有一个单一写者；跨文件协作由依赖关系表达，任何 Agent 都不得并发追加或修改其他节点的文件。

## Procedure

1. 校验 `projectRoot + stageRoot + module + outputRunId + optional tr3Root`、方案批准、`input_mode`、`source_refs`、可选 `openapi_ref`、静态 DAG 和输出所有权。失败返回 `blocked`，不调度写者。
2. 新的 Execute 调用读取同一静态 Plan，并用通过完成条件校验的现有产物重建 succeeded 集合；FMEA 节点还要求 FMEA JSON 的 `outputRunId` 等于当前调用值和 Plan 绑定，旧批次结果不得恢复为 succeeded；其余节点进入动态就绪队列。不得从 Plan、评估 JSON 或其他文件恢复持久化运行状态。
3. 在内存维护 ready/running/succeeded/failed/blocked。只有直接依赖已完成、输入齐全且所有权互斥的节点才进入 ready；按稳定拓扑序单批最多 5 个节点并行，整批返回后再推进下一批，不使用 Sleep 或轮询。
4. 按 `writer` 调用命名 Agent：普通文档交给 `cospowers-module-design:writer`，数据库交给 `cospowers-module-design:database`，FMEA 交给 `cospowers-module-design:fmea`。所有叶子任务必须包含同一 `projectRoot`、`stageRoot`、`module`、`outputRunId` 与可空 `tr3Root`。Writer 任务还必须包含 `node_id`、`scope`、唯一 `owned_paths`、`inputs`、已验证依赖路径及其完成证据、`completion`、禁止事项和返回合同；修复时只附属于该节点的 `repair_findings`。FMEA 适用且同一 Plan 含 ch05(DFX) 与 FMEA 节点时，FMEA 节点必须先于 ch05 完成，并要求 ch05 正文集成该 FMEA 正式内容，未集成不得返回 `completed` 。
5. 一个节点失败只阻断其传递后继闭包，独立节点继续。任一节点返回 `needs_user_decision` 时停止新调度，取消可安全取消的任务并排空其余任务；全部写者静止后返回证据、候选和影响。
6. 维持 Plan -> Execute -> Verify 阶段屏障。全部适用节点的 `owned_paths` 存在、非空、归属正确且满足 completion 后，Execute 才能返回 `completed`。
7. Detail 在 `output/<outputRunId>/<module>/` 生成 `index.md` 与 `ch02-模块职责和边界.md`、`ch03-对外接口.md`、`ch04-内部设计.md`、`ch05-DFX特性设计.md` 章节文件，单个章节独占一个文件；涉及持久化数据库时生成 `output/<outputRunId>/<module>/database-design.md` 和 `internal/<module>/database-result.json` 两项结果，仅 detail 且 FMEA 适用时生成 `internal/<module>/module-fmea-result.json`，由唯一 ch05 Writer 在依赖完成后把正式 FMEA 内容写入 ch05。Brief 同样生成 index 与 ch02～ch05，完整编写 ch04，其余章节写“不涉及及原因”，再由独占 `module-design-brief.md` 的 Writer 汇总为一个文件；可按需生成数据库结果，但不生成独立 FMEA。
8. 完成后检查覆盖矩阵、跨文件引用和目录白名单，并拒绝正式输出目录中的 `ch06*`、`ch07*`、`plan.md`、`evaluation-report.md`、`fmea.md` 等未授权文件。

## Repair contract

- `source=module`：只接受 Module Evaluator 本次直接返回中 `route=execute_repair && status=open` 的完整 finding。
- `source=cross`：只接受 Cross 本次直接返回中 `route=execute_repair` 且 `repairOwners` 包含当前 `module` 的完整 finding；同一 finding 可原样交给每个 Owner，不得改写为 Module finding。
- 任一同批结果含 `user_decision` 时，该结果中的全部 execute repair 都停止并失效；先修改方案、重新批准、重建 Plan 并重新评估，之后只能使用新评估的直接返回值。
- 不得用磁盘中的 `module-design-evaluation.json`、`cross-design-evaluation.json` 补齐 `callLocalRepairFindings`，不得用历史返回值补齐。Owner 不匹配、来源状态不是 failed、finding 为空或混入 `user_decision` 时返回 `blocked`。

## Output contract

- `completed`：所有适用节点及其 completion 均验证通过；
- `needs_user_decision`：返回冲突、证据、候选、影响以及已静止任务；
- `blocked`：返回绑定、来源、Plan、路径、权限或修复合同问题；
- `failed`：返回失败节点、未执行的传递后继闭包和已成功独立节点。

## Stop conditions

写入并验证本次产物后立即返回紧凑状态。后续修复启动新的 Execute 调用；作者自检不能替代 Verify。
