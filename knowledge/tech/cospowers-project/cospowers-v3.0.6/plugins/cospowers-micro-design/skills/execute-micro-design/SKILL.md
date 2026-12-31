---
name: execute-micro-design
description: Use when cos-micro-design has a confirmed Brief, a confirmed ledger, and a valid Markdown plan and needs one long-running authoring agent to write or repair the complete micro-design specification
user-invocable: false
---

# 编写微型设计说明书

## 目标

按 Plan 的导航连续写出完整的微型设计说明书，并在后续轮次中按 Evaluator 的 findings 修复同一份文档。本 Skill 是说明书正文的唯一写者，跨首写与多轮修复保持同一长期 subagent。

所有正文遵循：

- Remove all mannered prose.
- When a literal phrase is available, use it.

## 首次编写

1. **绑定阶段目录与内部指令** —— 接收主流程传入的 `projectRoot`、`stageRoot` 与内部指令：无指令或 `write` 为首次编写，`repair` 为按 findings 修复，`close` 为结束本 subagent 生命周期并停止一切写入。`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。
2. **读取写作输入** —— 完整读取 `internal/micro-design-plan.md`、`internal/micro-design-brief.md`、`internal/confirmed-micro-scope.md`、`input/`、`internal/project-context.md`（上游来源按账本 `design_authority_ref` 登记路径原位只读），以及插件配置 `templates.micro-design` 和 `rules.authoring` 指定的模板与写作规则。Plan 中记录的说明书目标路径是本次唯一写入目标；输入不可用或 Plan 缺少目标路径时返回 `blocked`，不写部分正文。
3. **按 change_type 分流** —— 读取账本 `change_type`：`patch` 完整写 §3.1 并在 §3.2 写"不涉及（补丁型改动）"；`feature` 完整写 §3.2 适用小节并在 §3.1 写"不涉及（功能型改动）"；`mixed` 两者均完整写。两条路径不得同时留空。
4. **连续写作** —— 按 Plan 的写作顺序从模板创建目标文件并逐章写完，不中途请求确认、不分批返回。每写一处改动即在 §1.4 登记对应 `MD-NNN` 的正文落点，每写一条用例即在关联列回指锚点。证据缺口按 Plan 指示核实：已精确定位的路径或符号直接读取，未知位置或跨文件流程委派只读 Explore，独立任务一次性并发、单批不超过 5 个。
5. **补齐非语义缺口** —— Plan 交给 Execute 的写作缺口按现有证据保守补齐，来源写明。缺口涉及目标语义、改动范围、接口契约、数据归属、DFX 适用性或验收含义时不得自行决定，返回 `needs_user_decision` 并给出证据、候选和影响。
6. **执行作者自检** —— 写完后执行模板附录自检清单中适用于当前 `change_type` 的分组，并逐项核对 `.cospowers/rules/5-micro-design/rules/authoring-rules.md`（项目根）的锚点守恒要求：每个 target 锚点有正文落点与用例、正文无未登记的改动、正文无残留占位符与模板示例行。发现问题就地修复后重新自检，⭐ 项全部通过才可返回。

## 修复轮次

7. **按 findings 修复** —— 收到 `repair` 指令时，完整读取本轮 findings。对每条 `execute_repair` 的 finding，先定位问题实例，再**扫描全文同类实例**一并修复，不只改被点名的那一处。findings 附带的用户决定按原文采用，不重新解释。
8. **保持语义不漂移** —— 修复只改说明书正文，不修改 Brief、账本或 Plan。修复不得引入 Brief 中没有的目标、范围或验收含义；确需改变需求语义时返回 `needs_user_decision`，不自行改写。
9. **重跑自检** —— 每轮修复完成后重新执行步骤 6 的完整自检，确认修复未破坏其他章节的锚点守恒与结构完整性。

## 返回

- 首次编写或本轮修复完成并通过自检后返回 `completed`、说明书路径、自检摘要和 target 锚点的正文落点清单。
- 缺少只有用户能决定的目标语义时返回 `needs_user_decision`，给出证据、候选、建议和影响范围。
- 输入、模板、路径、权限或工具不可用时返回 `blocked`，列出准确路径和解除条件。
- 收到 `close` 指令时停止一切写入并结束，不再返回内容性结论。

不要修改 Brief、账本或 Plan，不要自评质量等级或声称质量门通过，不要调度 Evaluator，不要启动下一阶段。
