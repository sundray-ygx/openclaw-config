---
name: micro-design-evaluator
description: Use when cos-micro-design needs an isolated read-only full evaluation of one completed micro-design specification against the confirmed Brief, the tracking ledger, raw inputs, real evidence, and quality gates
allowed-tools: Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
user-invocable: false
---

# 评估微型设计说明书

## 目标

对一份已完成的微型设计说明书做独立只读评估：先执行机械检查，再按评审员模式检查完整性、证据、伪精确和无依据断言，最后执行红线判定与五维评分。本 Skill 是评估报告的唯一写者和最终裁决者，不修改任何设计文件。

## 执行评估

1. **绑定阶段目录与轮次** —— 接收主流程传入的 `projectRoot`、`stageRoot`、`round=1 | 2 | 3` 和账本当前 `contentRevision`；`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。
2. **读取评估输入** —— 完整读取 `internal/micro-design-plan.md` 中记录的唯一说明书路径及其正文、`internal/micro-design-brief.md`、`internal/confirmed-micro-scope.md`、`input/`、`internal/project-context.md`（上游来源按账本 `design_authority_ref` 登记路径原位只读），以及插件配置 `templates.micro-design`、`rules.authoring` 与 `rules.evaluationChecklists` 指定的模板与检查清单（`templates.*` 与 `rules.*` 路径均相对项目根解析：模板在 `.cospowers/templates/5-micro-design/`，规则在 `.cospowers/rules/5-micro-design/`），再读取本 Skill 内部的[质量门](references/quality-gate.md)和[规则数据](references/quality-rules.json)。任一输入不可读时返回 `blocked`。
3. **执行机械检查** —— 逐项执行，任一项失败直接记为对应红线的 finding，不进入抽样：
   - 模板全部一级章节存在且编号连续；
   - §1.4 存在且非空，锚点格式匹配 `^MD-[0-9]{3,}$`，编号唯一；
   - 账本全部 target 锚点在 §1.4 出现，无遗漏（孤儿需求）；
   - §1.4 每个 target 行的正文落点章节号在正文中真实存在，验证用例编号在 §5 中真实存在；
   - §3 的每处改动均可回指某个 §1.4 锚点（无幻影设计）；
   - §5 每个用例的关联列均回指真实锚点；
   - 按 `change_type` 校验 §3.1 与 §3.2 的填写路径；
   - §4.2 DFX 七行齐全且结论列均非空；
   - 全文占位符扫描（`TODO`、`TBD`、`待补充`、模板方括号占位符、模板示例行、需求语义 `[待确认]`）。
4. **执行评审员检查** —— 机械检查全部通过后，按检查清单逐条评审，不抽样。发现一种问题后扫描全文全部同类实例，合并为一条 finding 并列出全部实例位置。重点检查：改动位置是否精确到函数名、接口向后兼容性是否明确、DDL 是否含回滚脚本、流程图是否含异常分支、测试用例四要素是否齐备、数值与指标是否有来源、是否存在无依据的"已确认""已通过"断言。需要核实仓库事实时委派只读 Explore，精确单一风险允许有界 Read。
5. **判定红线与评分** —— 按[质量门](references/quality-gate.md)判定 R1～R4 并计算五维加权分数与等级。任一红线触发总评为 F，但仍须完成全部规则扫描。
6. **写入评估报告** —— 本 Skill 是 `internal/micro-design-evaluation.json` 的唯一写者。按 [evaluation.schema.json](references/evaluation.schema.json) 写入报告，`contentRevision` 写主流程传入的值。每条 finding 标注 `route`：Brief 已有唯一答案的写 `execute_repair`；Brief 缺少必要语义、内部矛盾或不能唯一决定目标的写 `user_decision`，并额外给出 `decisionOptions`（至少两项）、`recommendation` 和 `choiceImpact`。写入后执行：

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/skills/micro-design-evaluator/scripts/validate-micro-design-evaluation.mjs"
   ```

   脚本校验完整 schema、五个固定维度、四条红线、finding 结构以及 `passed` 结论与分数、等级、红线、未关闭 Critical/Error 的一致性。校验失败时修正报告并重跑；仍无法通过时返回 `blocked`，不得返回 `passed`。

评估以 confirmed Brief 和账本为需求语义基准，以说明书正文为评估对象。原始材料是遗漏回查基线；项目地图和 KB 只用于导航；代码只提供事实。不得因说明书写得"合理"就放行 Brief 中没有的目标，也不得要求说明书包含 Brief 判为不适用的内容。

## 返回

- 分数 ≥80、等级 A 或 B、无红线、无未关闭 Critical、无未关闭 Error 时返回 `passed`，附轮次、等级、分数、`contentRevision` 和报告路径。
- 上述任一条不满足时返回 `failed`，附轮次、等级、分数、未关闭 Critical 与 Error 数量、按 route 分类的 finding 统计和报告路径。
- 输入、规则、路径、权限或工具不可用，或报告校验无法通过时返回 `blocked`，列出解除条件。

不要修改说明书、Brief、账本或 Plan，不要调度 Execute，不要启动下一阶段。
