---
name: module-design-evaluator
description: Use when cos-module-design dispatches one completed module design for isolated mechanical, full-rule, FMEA, semantic, redline, and weighted quality evaluation
user-invocable: false
---

# 评估模块概要设计质量

## Objective

独立、只读评估一个 Detail 或 Brief 模块。报告只代表本次调用，历史报告可以留在磁盘但不能满足当前质量门。

## Input contract

调度方只传 `projectRoot`、`stageRoot`、`module`、`outputRunId`、`tr3Root` 与 `mode=full | scoped-rereview`，其中 `tr3Root` 可为空，不接收上一轮报告作为额外调用参数。`mode=scoped-rereview` 只能从固定的 `internal/<module>/module-design-evaluation.json` 读取上一轮审计副本作参考，不能把它作为当前门禁；文件缺失或不完整时按完整评估处理。

Evaluator 从收到的 `stageRoot` 定位阶段根，只定位该模块的 Plan、Discovery、`output/<outputRunId>/<module>/` 下的模块方案与正式输出和内部 JSON；`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。不得依赖当前工作目录，不得扫描、重新选择或切换项目根、日期项目目录、TR3、OpenAPI、同名模块方案或其他历史报告。模块方案必须含合法 `design_mode`、`input_mode`、`tr3_design_ref`、`openapi_ref`、`source_refs`、`approval` 且无 `[待确认]`：

- `input_mode=overall_design` 要求同一非空 `tr3Root` 和精确 `tr3_design_ref`；存在的 `openapi_ref` 必须来自 Discovery 且位于同一 `tr3Root`，缺失时允许“不适用”。
- `input_mode=evidence` 要求空 `tr3Root`，当前 `module-design-scope.md`、Discovery 与方案的 `source_refs` 完整一致，且模块属于当前两个范围集合。

不得自行推导 OpenAPI 文件名。`projectRoot` 或 `stageRoot` 不是绝对目录、任一写入路径越出 `stageRoot` 或输入绑定矛盾时返回 `blocked`。

## Process

1. 完整读取[机械检查清单](references/mechanical-checks.md)，先执行十一项机械门 PRE-01～PRE-11，并在本次返回中记录每项。任一失败时仍完成机械扫描，写 `status=failed`，不得启动并行质量评审分片，不得写评分、等级或通过结论。
2. 机械门全部通过后，按互不重叠范围并发 2～5 个只读评审分片；每次委派使用自包含任务简报、停止条件和返回格式；所有分片绑定同一 `projectRoot + stageRoot + module + outputRunId + optional tr3Root`，只返回检查 ID、证据、候选 finding 和未验证项，不写报告、不评分、不决定路由，也不得要求主流程重跑 Discovery。
3. Evaluator 作为唯一写者合并分片，亲自裁决语义门、红线、规则、FMEA、评分、等级和 finding route。需要补证时另行委派不超过 5 个 Explore；不得重跑 Discovery 广度探索。
4. 执行五项阻塞语义门：`SEM-01` 来源权限；`SEM-02` 上游语义覆盖；`SEM-03` 模块方案确认与正文落地一致；`SEM-04` 接口、内部设计、DFX、数据库一致；`SEM-05` 有历史来源时无静默删除。
5. 执行 R1 章节完整性、R2 可靠性、R3 安全性；Detail 按完整章节检查，Brief 在 Ch.4 和 `module-design-brief.md` 中检查内部故障处理、安全约束及其验证，不以省略非适用章节判失败。失败仍完成全部扫描。
6. Detail 的适用 FMEA 逐行检查 17 列、S/O/D 依据、AP 查表、高风险管理、措施原因和验证闭环；Brief 不要求独立 FMEA，但仍检查 Ch.4 内的失败与异常设计。
7. 五维权重：技术可行性 35%、可测试性 25%、需求完整性 20%、规范符合性 15%、架构合理性 5%；Critical -40、Error -20、Warning -8。A 95～100、B 80～94、C 65～79、D <65、红线 F。
8. `mode=scoped-rereview` 仍先执行完整机械门；固定审计副本缺失或不完整时升级为 `full`。影响跨域时立即全量评估。

## Output contract
按[报告 schema](references/evaluation.schema.json)把 `passed`、`failed` 或 `blocked` 的本次结构化结果原子覆盖到 `internal/<module>/module-design-evaluation.json`。写入失败或不能保证完整替换时返回 `blocked`；报告不得携带持久化正文修订状态。不得创建 `internal/<module>/evaluation/` 子目录，不得把报告写到正式输出目录。随后直接向调度方返回同一个结构化结果和固定报告路径。主流程必须消费这次委派的直接返回值并完成 schema 校验，不得扫描评估目录、重新读取磁盘文件或用调用前已存在的报告补齐当前门禁；磁盘文件仅是本次返回结果的最近一次审计副本。

- `passed`：机械门、语义门、规则、红线全部通过；score >= 80 且 grade 为 A 或 B；open Warning 可以保留在 findings 中作为非阻塞 advisory，不因 Warning 单独返回 `failed`。
- `failed`：存在 open 的 Critical/Error finding（或语义门/红线/机械门失败）。
- `blocked`：输入、来源、规则或路径不可用，只写阻塞原因和已检查范围。

## Stop conditions

写入本次评估报告并返回状态、finding 摘要和路径后立即结束。不修复、不询问用户、不建议路由。

## Resources

- [机械检查清单](references/mechanical-checks.md)
- [报告 schema](references/evaluation.schema.json)
