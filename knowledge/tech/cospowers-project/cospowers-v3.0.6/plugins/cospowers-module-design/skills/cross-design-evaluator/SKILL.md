---
name: cross-design-evaluator
description: Use when cos-module-design has current module designs and must independently check their bound overall-design or evidence sources and every required module as one system
user-invocable: false
---

# 评估跨模块设计一致性

## Objective

独立、只读检查同一次总体设计或 evidence 范围绑定和全部所需模块设计。Cross 是最终全局质量门，不修改模块方案、正式产物或任何账本。

## Input contract

不得自行扫描、重新选择或切换项目根、TR3、OpenAPI、evidence 范围或输出路径。

调度方传入 `projectRoot`、`stageRoot`、`outputRunId`、`triggerModule`、可空 `tr3Root`、`requiredModules` 和本次内存中的 `currentEvaluationResults`。`requiredModules` 是保持确认顺序的唯一模块名数组：overall-design 由同一 TR3 的 §5.4/§2.3 确定，evidence 由当前 `module-design-scope.md` 的 `moduleDesignTargets` 确定。`currentEvaluationResults` 必须是以模块名为键的结果集合，键集合与 `requiredModules` 严格相等，无缺失、无重复、无额外模块；每个结果必须符合 [Module Evaluation schema](../module-design-evaluator/references/evaluation.schema.json)，结果中的模块身份 `module` 必须与键一致，且全部为本次 `passed`，不能用磁盘报告补齐。

Cross 从收到的 `stageRoot` 定位阶段根，并按 `internal/<module>/` 与 `output/<outputRunId>/<module>/` 定位全部 required module 的范围文件、方案、正文和当前模式允许的内部 JSON；`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。不得依赖当前工作目录，按以下两阶段门禁读取：

1. **第一阶段（读取绑定前）**：读取任一文件之前，先验证绝对 `projectRoot` 与 `stageRoot`、`outputRunId`、`triggerModule` 和每个 required module 名称不含路径分隔符、当前范围文件（如适用）及模块方案、Plan 与 Discovery 的固定路径没有越出 `stageRoot`、目标数组有序唯一、结果集合严格一一对应且全部为本次 `passed`；从可空 `tr3Root` 推导预期 `input_mode`。
2. 第一阶段通过后，只读取当前范围文件、模块方案和 Discovery 的绑定字段以及 Plan 的 `outputRunId` 绑定。此时不得读取正式正文或历史报告。范围文件的 `input_mode` 和规范化 `tr3Root` 必须与调用绑定一致，`requiredModules` 必须与 `moduleDesignTargets` 完整一致；从每个已批准模块方案读取当前 `design_mode`，其值必须与范围文件的 `designModes[module]` 一致。所有 required module 使用同一 `outputRunId`，每份 Plan 保存的值必须等于调用值；所有模块的 `input_mode` 必须等于预期模式，再执行来源门禁：
   - `input_mode=overall_design`：要求规范化且可读的同一非空 `tr3Root`；范围文件保存的值必须与其完全一致；所有精确 `tr3_design_ref` 必须可读并位于该目录内；非空且当前全部可读的 `source_refs` 必须包含对应 `tr3_design_ref`；存在的 `openapi_ref` 必须来自对应 Discovery 且位于同一 `tr3Root`，缺失时允许“不适用”。
   - `input_mode=evidence`：要求调用和范围文件中的 `tr3Root` 都为空、当前范围文件已确认、每个模块同时属于 `modules` 和 `moduleDesignTargets`，并且非空且当前全部可读的 `source_refs` 在所有模块方案、Discovery 与当前范围中完整一致。
3. **第二阶段（读取正文前）**：只有所有绑定字段和来源门禁通过后，才按每个模块的当前 `design_mode` 建立读取白名单并读取正式正文和本次直接返回结果。历史报告仍不得作为当前门禁输入。

任一不符、写入路径越出阶段根或输入模式混用时返回 `blocked`。不得自行推导 OpenAPI 文件名，也不得换用其他输入绑定。

单模块在该模块本次 Evaluator `passed` 后运行 Cross。多模块只有全部 required module 的本次 Evaluator 都 `passed` 后运行一次，由使集合完成的最后模块触发；非最后模块只保留本次模块结果并停止，不得委派 Cross、不得进入用户最终评审、不得读取 `workflow.driveMode` 或下一阶段。所需模块在 Cross 前必须全部重新批准并并行重评；历史 approval、历史报告和磁盘残留状态只作候选参考，不得作为当前门禁依据。

## Decision boundary

可以将互不重叠的跨模块检查范围一次性并发委派 2～5 个只读评审分片；分片只返回检查 ID、证据、候选 finding 和未验证项。Cross 是唯一写者和最终裁决者，不调度其他类型 Agent。

## Process

1. 按 `input_mode` 建立覆盖 REQ 或已确认用户目标、总体设计、存在的 OpenAPI operation/schema、模块责任、跨模块调用和适用规则的清单。
2. 完成第一阶段路径与集合门禁，只读取当前范围文件、方案和 Discovery 绑定字段及 Plan 的 `outputRunId` 并完成来源与设计深度校验；第二阶段再按各模块当前模式的白名单读取正式产物、允许的内部 JSON 和 `currentEvaluationResults`。
3. 收齐分片后再次校验模块来源和本次结果仍未漂移；漂移返回 `blocked`，不写 `passed` 或 `failed`。
4. 检查责任守恒、接口/数据契约、错误传播、超时重试、幂等、一致性、DFX、部署、风险、历史变更和术语；finding 必须列出所有位置、责任模块、上游引用与 `execute_repair | user_decision` route。
5. 若 finding 需要修复，主流程按 route 对受影响模块重跑完整 PEV，再只对这些受影响模块重新批准并重评；其余模块沿用上一次 `passed` 结论并仍计入 `currentEvaluationResults`，最后重跑 Cross。

## Output contract

Cross 一旦被实际调度，就由唯一写者按 [结果 schema](references/cross-evaluation.schema.json) 将本次 `passed`、`failed` 或 `blocked` 结构化结果原子覆盖到 `internal/<triggerModule>/cross-design-evaluation.json`。不得创建 `internal/<module>/evaluation/` 子目录，不得把报告写到正式输出目录。写入失败时返回 `blocked`，并直接向调度方返回本次结构化结果和固定报告路径；磁盘文件只作最近一次审计副本，不得替代本次直接返回值。未满足 Cross 调度门禁而根本未委派 Cross 时，不伪造该文件。

## Stop conditions

写入报告并返回状态、finding 摘要和路径后立即结束。不修复、不询问用户、不建议路由。

## Resources

- [结果 schema](references/cross-evaluation.schema.json)
- [Module Evaluation schema](../module-design-evaluator/references/evaluation.schema.json)
