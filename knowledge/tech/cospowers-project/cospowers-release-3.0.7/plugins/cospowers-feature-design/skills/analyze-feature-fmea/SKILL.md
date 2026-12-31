---
name: analyze-feature-fmea
description: 对已确认特性的关键流程开展 FMEA，输出内部分析，由 DFX Writer 集成。
user-invocable: false
---

# FMEA

读取 [调用与文件约定](../cos-feature-design/references/contracts.md)。接收 `stageRoot`、三项绑定、FMEA task 和相关 findings，只写 `internal/fmea-analysis.md`，不修改正式文档、不调度写者。

1. 确认方案明确 FMEA 适用，流程任务已完成。只读取 task 指定的需求、方案、事实和流程位置。
2. 完整读取 [字段](references/fmea_fields.md)、[S](references/s_scoring.md)、[O](references/o_scoring.md)、[D](references/d_scoring.md)、[AP](references/ap_priority.md) 与 [自检表](references/review_checklist.md)。
3. 按功能、失效模式、影响、原因逐项分析，一个原因一行。输出新模板规定的 17 列，附 S/O/D 依据、AP 查表依据和措施验证方式。评分是设计评估时须标明依据，不编造历史频度、扫描、测试或实际完成情况。
4. AP 从表中查得，不使用 RPN 代替；模板示例中的 S/O/D/AP 数值仅供说明，一律以查表结果为准。H/M 项写具体措施，S=9～10 且 AP=H/M 标记管理评审要求，不声称已经获得审批。
5. 事实不足时明确未验证内容；如果它影响可靠性方案选择，返回 needs_user_decision，由主流程先核实或确认。规则或必要来源不可用时返回 blocked，不用主观值填满表格。
6. 每完成一组失效原因即写入；完整自检后返回 completed、taskId、file 和检查摘要。人员、时间、开发自检和测试用例尚未产生时如实记录，不制造设计阶段之外的证据。
