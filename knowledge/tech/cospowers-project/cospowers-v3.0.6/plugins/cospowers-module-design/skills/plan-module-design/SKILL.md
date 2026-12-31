---
name: plan-module-design
description: Use when an approved module option and its discovery handoff need a static, ownership-safe DAG for detail or brief module-design authoring
user-invocable: false
---

# 规划模块概要设计

## Objective

把已批准模块方案转换为覆盖完整、可并行执行且文件所有权互斥的静态 DAG。Plan 只定义结构，不保存运行状态，不编写正式产物。

## Input contract

调度方只传 `projectRoot`、`stageRoot`、`module`、`outputRunId` 与 `tr3Root`，其中 `tr3Root` 可为空。`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。读取任何输入前，校验 `outputRunId` 是非空单级目录名，不得包含路径分隔符、`.`、`..` 或父目录跳转；解析后的 `output/<outputRunId>/<module>/` 必须仍位于 `stageRoot/output/`
  内。Plan 原样保存该值，不自行生成或替换。只读取：

- `internal/<module>/discovery-context.md`；
- `output/<outputRunId>/<module>/module-option-selection/模块方案选型.md`；
- `<projectRoot>/.cospowers/rules/4-module-design/authoring-rules.md`
- 同一绑定下的模板、规则和确有必要的历史同名模块正式产物。

只写并原子覆盖 `internal/<module>/module-design-plan.md`。不得依赖当前工作目录，不得扫描、重新选择或切换项目根、TR3、OpenAPI 或同名方案。`projectRoot` 或 `stageRoot` 不是绝对目录、`module` 含路径分隔符、写入路径越出 `stageRoot`、方案未批准或来源不属于传入绑定时返回 `blocked`。按方案 `input_mode` 校验：

- `overall_design` 要求规范化且可读的非空 `tr3Root`；精确 `tr3_design_ref` 必须可读并位于该目录内；非空且当前全部可读的 `source_refs` 必须包含该 `tr3_design_ref`；存在的 `openapi_ref` 必须来自 Discovery 且位于同一 `tr3Root`，缺失时允许“不适用”。
- `evidence` 要求空 `tr3Root`、范围文件已确认、`module` 同时属于 `modules` 和 `moduleDesignTargets`，并要求非空且当前全部可读的 `source_refs` 在范围文件、Discovery 与方案中完整一致。

不得自行推导 OpenAPI 文件名。

## Decision boundary

可把互不依赖的覆盖分析、风险分析和落点分析一次性并发委派给 2～5 个只读 Explore。Plan 是唯一写者，负责收敛结果、消解重复并写入静态 DAG；不得修改 Discovery、模块方案、init 或正式产物，不得向用户提问。

## Procedure

1. 校验 `projectRoot + stageRoot + module + outputRunId + optional tr3Root`、Discovery、方案批准、`input_mode`、`source_refs` 与可选 `openapi_ref`；失败时不启动规划分片。
2. 建立上游条目、方案决策、正式产物、专项结果与适用规则的覆盖矩阵。Detail 规划 `index.md` 和 `ch02-模块职责和边界.md`、`ch03-对外接口.md`、`ch04-内部设计.md`、`ch05-DFX特性设计.md` 文件；Brief 同样规划这些章节，完整编写 ch04，但其余章节写“不涉及及原因”，并合并为 `module-design-brief.md`。持久化适用时规划数据库 Markdown 与 JSON；仅 detail 且 FMEA 适用时规划 FMEA 节点，并使 ch05 节点显式依赖该 FMEA 节点，即 ch05 的 depends_on 必须包含 FMEA 节点，inputs 必须包含 `internal/<module>/module-fmea-result.json`，completion 必须要求正文 Ch.5.2.5 集成该 FMEA 正式内容。
3. 需要历史时，只把 `stageRoot/output/` 下不同于当前 `outputRunId` 的 `YYYY-MM-DD-*` 日期项目目录，以及旧 `output/<module>/` 平铺目录作为只读历史参考。历史只用于兼容识别和避免静默删除；不得迁移、删除、写入、满足本次门禁或改变当前绑定。
4. 生成静态 DAG。每个节点字段和顺序必须严格为：

   ```text
   node_id, scope, depends_on, inputs, owned_paths, writer, completion
   ```

5. `writer` 只允许 `writer | database | fmea`。普通 `writer` 节点的 `owned_paths` 只能包含一个正式 Markdown；`database` 节点原子拥有 `output/<outputRunId>/<module>/database-design.md` 与 `internal/<module>/database-result.json`；`fmea` 节点只拥有 `internal/<module>/module-fmea-result.json`，FMEA 节点的 `completion` 必须校验 JSON `outputRunId` 等于当前绑定。
6. 强制以下不变量：`node_id` 在本 Plan 内唯一；`depends_on` 只能引用已声明节点；DAG 依赖存在且无环；每个最终输出只能有一个 Owner；所有 `owned_paths` 全局互斥且位于本次阶段根；汇聚节点输入齐全。Detail 规划含 FMEA 节点时，DFX(ch05) 节点必须依赖该 FMEA 节点且其 inputs 含该 FMEA JSON 路径。多方信息通过 `depends_on` 顺序交给最终文件的单一写者，不得并发追加同一文件。
7. 校验输出所有权无重复、包含、目录反序或越界冲突，覆盖矩阵无遗漏，所有 completion 都能由文件内容确定性验证。任一问题返回 `blocked` 或 `needs_user_decision`，不得写不完整 Plan。
8. 原子覆盖 `internal/<module>/module-design-plan.md`，其中只保存含 `outputRunId` 的输入绑定、覆盖矩阵、静态 DAG、文件所有权和完成条件，不写 ready/running/succeeded/failed、重试次数或正文版本，拒绝规划 `ch06*`、`ch07*` 等未授权章节文件。

## Output contract

- `completed`：Plan 已写入，静态 DAG、覆盖矩阵、依赖和所有权全部有效；
- `needs_user_decision`：返回冲突位置、证据、候选与影响；
- `blocked`：返回输入、路径、来源、权限或结构门禁问题。

## Stop conditions

写入 Plan 并返回紧凑状态后立即结束。不编写正文，不建议阶段路由。
