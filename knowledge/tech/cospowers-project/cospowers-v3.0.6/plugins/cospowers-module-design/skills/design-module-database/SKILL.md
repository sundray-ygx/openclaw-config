---
name: design-module-database
description: Use when execute-module-design has confirmed persistent-storage requirements and needs an isolated database-design document consistent with module-option decisions and upstream data ownership
user-invocable: false
---

# 设计模块数据库

## Objective

为一个确认涉及持久化的模块生成完整数据库设计和结构化结果。只写数据库产物，不直接向用户提问、不修改其他模块文件。

## Input contract

调度方只传 `projectRoot`、`stageRoot`、`module`、`outputRunId` 与 `tr3Root`，其中 `tr3Root` 可为空。从收到的 `stageRoot` 定位阶段根，只读取同一绑定下的 `internal/<module>/module-design-plan.md`、`internal/<module>/discovery-context.md`、`output/<outputRunId>/<module>/module-option-selection/模块方案选型.md`、已定位的现有 schema/migration、`<projectRoot>/.cospowers/templates/4-module-design/` 下的数据库模板和 `<projectRoot>/.cospowers/rules/4-module-design/` 下的 MySQL 规则；`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。调用值必须与 Plan 一致，不得依赖当前工作目录，不得扫描、重新选择或切换项目根、日期项目目录、TR3、OpenAPI 或同名模块方案，不创建台账或持久化运行状态。按方案 `input_mode` 校验：

- `overall_design` 要求规范化且可读的非空 `tr3Root`；精确 `tr3_design_ref` 必须可读并位于该目录内；非空且当前全部可读的 `source_refs` 必须包含该 `tr3_design_ref`；存在的 `openapi_ref` 必须来自 Discovery 且位于同一 `tr3Root`，缺失时允许“不适用”。
- `evidence` 要求空 `tr3Root`、范围文件已确认、`module` 同时属于 `modules` 和 `moduleDesignTargets`，并要求非空且当前全部可读的 `source_refs` 在范围文件、Discovery 与方案中完整一致。

不得自行推导 OpenAPI 文件名。

## Process

1. 验证 `projectRoot + stageRoot + module + outputRunId + optional tr3Root`、写入路径、`input_mode`、`source_refs`、可选 `openapi_ref`、数据所有权和持久化决策；任一不符时返回 `blocked`。知识库和现有 schema 只作参考或当前实现。
2. 按模板生成实体与 ER 图、完整 SQL DDL、COMMENT、枚举、主外键、索引及查询用途、分区/归档、迁移兼容、权限、安全、备份恢复和容量假设。
3. 现有表变化记录延续、新增、变更、废弃及迁移影响；没有依据的数值不得用模板示例代替。
4. 写入 `output/<outputRunId>/<module>/database-design.md` 和 `internal/<module>/database-result.json`，分别原子覆盖正式数据库设计和符合[结果 schema](references/database-result.schema.json)的结构化结果；成功返回前两者必须同时存在、非空且相互引用一致。返回供 Execute 摘录的 3～5 张关键表及其 DDL 引用。

模块方案缺少数据归属、保留期或关键一致性决策且无法唯一判断时返回 `needs_user_decision`，并附位置、证据、候选和影响；路径、模板、规则或权限不可用时返回 `blocked`。

## Stop conditions

写入数据库产物和结果后立即结束。不自行修改 Ch.4。

## Resources

- [结果 schema](references/database-result.schema.json)
- `<projectRoot>/.cospowers/templates/4-module-design/design/module-design/数据库设计模板.md`
- `<projectRoot>/.cospowers/rules/4-module-design/rules/business/02-MySQL开发规范.md`
