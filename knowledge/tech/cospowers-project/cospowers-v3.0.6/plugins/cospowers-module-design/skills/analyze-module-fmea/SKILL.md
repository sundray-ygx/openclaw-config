---
name: analyze-module-fmea
description: Use when execute-module-design needs an isolated standards-based 17-column FMEA for one module whose functions, flows, reliability targets, and failure-handling decisions are already confirmed
user-invocable: false
---

# 分析模块 FMEA

## Objective

根据用户批准的模块方案、已写流程、故障证据和可靠性要求生成经规则自检的 FMEA。只写内部 FMEA 结果，不直接向用户提问、不修改模块正文。

## Input contract

调度方只传 `projectRoot`、`stageRoot`、`module`、`outputRunId` 与 `tr3Root`，其中 `tr3Root` 可为空。从收到的 `stageRoot` 定位阶段根，只读取同一绑定下的 `internal/<module>/module-design-plan.md`、`internal/<module>/discovery-context.md`、`output/<outputRunId>/<module>/module-option-selection/模块方案选型.md`、关键流程、DFX、异常策略和测试锚点；`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。不得依赖当前工作目录，不得读取或创建台账，不得扫描、重新选择或切换项目根、日期项目目录、TR3、OpenAPI 或同名模块方案。按方案 `input_mode` 校验：

- `overall_design` 要求规范化且可读的非空 `tr3Root`；精确 `tr3_design_ref` 必须可读并位于该目录内；非空且当前全部可读的 `source_refs` 必须包含该 `tr3_design_ref`；存在的 `openapi_ref` 必须来自 Discovery 且位于同一 `tr3Root`，缺失时允许“不适用”。
- `evidence` 要求空 `tr3Root`、范围文件已确认、`module` 同时属于 `modules` 和 `moduleDesignTargets`，并要求非空且当前全部可读的 `source_refs` 在范围文件、Discovery 与方案中完整一致。

不得自行推导 OpenAPI 文件名。

## Process

1. 验证 `projectRoot + stageRoot + module + outputRunId + optional tr3Root`、写入路径、`input_mode`、`source_refs` 与可选 `openapi_ref`，并从模块方案读取 `design_mode`。仅 `detail` 且可靠性/FMEA 适用时运行；Brief 被误调度时返回 `blocked` 且不创建 FMEA 文件。再完整读取 `fmea_fields.md`、`s_scoring.md`、`o_scoring.md`、`d_scoring.md`、`ap_priority.md` 和 `review_checklist.md`。
2. 依次识别功能、失效模式/影响/原因、逐原因 S/O/D、AP 和针对原因的改进措施。
3. 每行保存 17 列、评分依据、AP 查表证据和改进后验证方式。禁止 RPN、主观 AP、把失效模式当原因或使用空泛“加强测试”。
4. 高风险项标记管理评审要求。历史频度或检测能力没有证据时，不得编造。
5. 按 [结果 schema](references/fmea-result.schema.json)只写并原子覆盖 `internal/<module>/module-fmea-result.json`，把调用值写入 `outputRunId`，不得沿用旧结果中的值。逐行规则自检、JSON schema 校验、`outputRunId` 与调用及 Plan 绑定一致、目标文件存在性全部通过后才返回 `completed`；正式 FMEA 内容由 Execute 集成到 ch05。

模块方案缺少可靠性目标、失效处置或验收含义且无法唯一判断时返回 `needs_user_decision`，并附位置、证据、候选和影响；路径、规则或输入不可用时返回 `blocked`。

## Stop conditions

写入结果并返回状态后立即结束。不自行把结果集成到 Ch.5。

## Resources

- [结果 schema](references/fmea-result.schema.json)
- `references/fmea_fields.md`
- `references/s_scoring.md`
- `references/o_scoring.md`
- `references/d_scoring.md`
- `references/ap_priority.md`
- `references/review_checklist.md`
