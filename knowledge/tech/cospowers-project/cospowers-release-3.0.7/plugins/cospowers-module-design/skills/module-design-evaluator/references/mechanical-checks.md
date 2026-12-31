# 模块设计机械检查清单

Evaluator 从已批准《模块方案选型》的 `design_mode` 读取模式，在语义门、质量规则和评分前逐项执行以下检查，不得抽样：

1. `PRE-01`：所有写入路径都位于传入的绝对 `stageRoot` 下；`outputRunId` 符合 `YYYY-MM-DD-<project>`、项目名等于 `basename(projectRoot)`，Evaluator 不得读取系统日期；正式输出目录严格等于 `output/<outputRunId>/<module>`，且与 Plan 保存的绑定一致。模块方案和模式对应产物存在且非空。Detail 具备 index、ch02～ch05；Brief 同样具备 index、ch02～ch05、完整 Ch.4、其余章节“不涉及及原因”和 `module-design-brief.md`。正式输出目录不得出现 `plan.md`、`evaluation-report.md` 或 `fmea.md`。
2. `PRE-02`：模块方案中的目标、候选、取舍、结论、风险和正文落点完整且无 `[待确认]`。
3. `PRE-03`：按 `input_mode` 枚举当前权威条目：overall-design 使用绑定 TR3 分配给本模块的 REQ、设计决策、接口、DFX、部署和风险；evidence 使用当前范围 `source_refs` 中经确认分配给本模块的目标。每个条目在当前 `index.md` 的需求跟踪矩阵或模块方案中有唯一映射，且没有越权枚举其他模块条目。
4. `PRE-04`：每个当前权威条目都能从模块方案回指正式设计和实现落点；落点缺失、重复或越界时失败。evidence 的范围文件、Discovery 和方案 `source_refs` 必须完整一致。
5. `PRE-05`：正文只落实用户批准的模块方案，无参考、代码或历史设计越权。
6. `PRE-06`：OpenAPI 存在时，Detail 的 Ch.3 接口必须存在于绑定规范，依赖失败策略、超时、重试、幂等和错误码完整；`openapi_ref` 为“不适用”时，接口目标必须由其他已批准来源覆盖或明确“不涉及”，不得因缺少 OpenAPI 跳过语义检查。Brief 确认该章正确标明不涉及且未暗中定义新接口。
7. `PRE-07`：Ch.4 结构、流程、异常、并发和数据一致，Mermaid 与步骤表完整。
8. `PRE-08`：Detail 的 Ch.5 九个 DFX 维度承接上游指标，数值、责任和测试锚点无漂移；Brief 不得把适用的内部可靠性与安全约束遗漏出 Ch.4。
9. `PRE-09`：仅 detail 且 FMEA 适用时，`internal/<module>/module-fmea-result.json` 必须存在、符合 schema，且其 `outputRunId` 等于当前调用值和 Plan 绑定；17 列、S/O/D、AP 查表、措施和高风险管理有效，且正式内容已集成到 Ch.5。旧批次 JSON 不得参与当前门禁，不得存在独立 FMEA Markdown。Brief 不得生成该 JSON 或独立 FMEA。
10. `PRE-10`：涉及持久化时，正式目录的 `database-design.md` 与 `internal/<module>/database-result.json` 必须同时存在、非空、符合 schema，并与 Ch.4 摘要、数据归属、DDL、索引、安全和迁移一致；不涉及时两者均不得作为必需产物。
11. `PRE-11`：Plan、数据库结果、FMEA 结果、Module Evaluation 和 Cross Evaluation 的父目录及文件名符合固定目录规范，不存在 `database/`、`fmea/`、`evaluation/` 错层目录。R1 章节完整性通过，所有空章或不适用章均有原因；R2 可靠性通过，适用的故障检测、隔离、恢复和验证完整；R3 安全性通过，适用的鉴权、输入校验、敏感数据保护和审计完整。正文同时无跨章节矛盾、数量漂移、TODO/TBD、模板示例或未声明占位符。

发现一种问题后扫描全部同类实例。机械检查 finding 使用 `PRE-*` 作为 `ruleId`；模块方案已有唯一答案时路由 `execute_repair`，模块方案缺少必要决策、内部矛盾或无法唯一决定目标时路由 `user_decision`。

任一机械检查未完成或未通过时不得写 `status=passed`，也不得以评分抵消机械缺陷。
