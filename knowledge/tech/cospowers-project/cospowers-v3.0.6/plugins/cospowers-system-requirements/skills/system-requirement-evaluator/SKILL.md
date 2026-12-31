---
name: system-requirement-evaluator
description: Use when one fixed TR2 candidate needs an independent scoped checklist review or final complete Markdown quality report
user-invocable: false
allowed-tools: Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
---

# 评估系统需求文档

## 任务与输入

按调度方指定的 `mode=review | finalize` 评估同一候选 TR2。接收的 Context、Plan、候选、评审和报告路径均为冻结的绝对路径，按原值使用，不重新拼接或迁移。不得修改候选、Context、Plan、其他评审结果或正式输出，不启动其他任务，不询问用户或等待。

`projectRoot` 由调度方传入，按原值使用，不推断也不自行向上查找；两种模式的规则文件都从 `<projectRoot>/.cospowers/rules/2-system-requirements/` 读取。Review 模式使用其中的 `mechanical-checks.md`、`quality-rules.json` 和 `review-partitions.json`；任一文件不可用时返回 `blocked`，不搜索其他副本。目标只来自 `requirementInput` 中明确表达的内容与 Context 的已确认目标和决定；Evidence 只提供事实，输入未提及的内容不构成目标结论。具体读取范围由下文的 `scope` 决定，Finalize 模式按其轻量输入工作。

## Review 模式

调度方传入 `projectRoot`、`scope=global | partition`、唯一评审文件路径以及本轮 `Run ID`、`Round`。`scope=partition` 时同时传入 `partitionId`：

- `global`：检查 PRE-01～PRE-11、SEM-01～SEM-04，以及 `quality-rules.json` 中的全部红线；
- `partition`：从 `review-partitions.json` 读取与 `partitionId` 完全匹配的分片，只检查其中的全部 `ruleIds`。分片不存在、为空或包含未知规则时返回 `blocked`。

确认评审范围后，先在指定评审文件开头写入 `Run ID`、`Round`、`Scope`、Reviewer 和候选目录；分片任务同时写入 `Partition ID`。按下文要求读取证据，每核查完少量相关规则，就把逐项结论、证据和发现的问题保存到同一文件，不等全部评审结束后一次性输出长报告。补充时只追加或局部修改，不反复重写全文。

### 评审文件契约

评审文件由 `review-gate.mjs` 解析，形状固定；不符合契约的文件会被判 `incomplete`，本轮不能推进。文件只包含下面这些部分，顺序固定：

```markdown
# 系统需求评审 — <global | 分片 ID>

- Run ID: `<runId>`
- Round: `<round>`
- Scope: `global | partition`
- Partition ID: `<分片 ID>`        ← global 写 `-`
- Reviewer: `cospowers-system-requirements:evaluator`
- 候选目录: `<candidateRoot>`

## Checklist

| ID | Outcome | Evidence | Details |
|---|---|---|---|
| REQ-08 | passed | <章节文件名>:L120-L134 | ... |
| SUP-06 | failed | <章节文件名>:L474 | 覆盖表未登记对应测试点 |

## Findings

| Finding ID | Rule ID | Severity | Route | Affected Files | Description |
|---|---|---|---|---|---|
| ISSUE-P2-001 | SUP-06 | Warning | repair | <章节文件名> | 位置、证据、建议 |

## 技术未知

无。
```

- `## Checklist` 每行一条规则，本任务的规则 ID 恰好各出现一次，不多不少；`Outcome` 只写 `passed`、`failed`、`not_applicable` 三个词之一，不加括号、映射或说明；`Evidence` 必须是具体位置（文件与行或章节），不能空或 `-`。PRE、SEM 和红线不得 `not_applicable`。
- `## Findings` 每个 `failed` 规则至少一行，且每行的 Rule ID 都必须在 Checklist 里是 `failed`。`Finding ID` 形如 `ISSUE-G-001`（global）或 `ISSUE-P<n>-001`（`review-partitions.json` 中第 n 个分片），编号从 001 起连续；`Severity` 只写 `Critical | Error | Warning`（AIN 的 High/Medium/Low 先映射再写）；`Route` 只写 `repair | user_decision`；`Affected Files` 只写候选目录里的裸文件名，逗号分隔，列全修复要改的文件；没有 finding 时写 `无。`。
- `## 技术未知` 没有时写 `无。`。
- 不写其他章节，不写机械核对过程、方法说明或汇总统计；这些不是交接内容。

全局检查含义如下：

- `SEM-01`：目标没有被当前实现、历史实现或参考材料越权定义；
- `SEM-02`：`requirementInput` 中明确表达的目标，以及 Context 已确认的用户、场景、范围、规则和验收目标，都有正文落点；
- `SEM-03`：Context、REQ、场景、DFX、测试点和跨章引用语义一致；
- `SEM-04`：所有会改变需求语义的决定都有唯一有效结论，代理决定没有伪装成用户确认，技术未知没有伪装成已实现或已验证；
- R1～R3 是红线触发条件：触发条件成立时写 `failed`，未触发时写 `passed`，不得使用 `not_applicable`。R1 检查章节完整性，R2 检查可靠性，R3 检查安全性；具体触发条件以 `quality-rules.json` 为准。

`global` 完整读取 Context、`requirementInput`、当前模板和 Plan 声明的全部候选文件，并完成全部全局条目。`partition` 先读取本分片规则、Plan 和 `index.md`，使用 Plan 的 `Context/Evidence`、`完成条件`、Integration 检查重点和文档链接定位证据，再打开 Context、`requirementInput`、模板和候选中的直接相关部分；跨章规则或现有证据不足以得出结论时扩大读取范围。定位只用于建立证据闭包，每项结论都要基于打开核实的原文，不能因内容尚未读取而判定通过或不适用。

**边查边写**：每核查完 4 条规则就把它们的 Checklist 行写进评审文件，不攒到最后一次性写。原文打开核实过一次就是证据，不再用 grep 反复"确认"同一事实——反复确认只消耗上下文，不增加证据。确实无法继续（上下文不足、输入不可读）时，把已核查的行写完，Findings 与技术未知照常写，然后返回 `incomplete` 并列出未覆盖的规则 ID；不猜测、不用 `not_applicable` 填空。调度方传入 `resumeFrom=true` 和 `ruleIds` 时，只核查这些规则：Checklist 行追加到已有 `## Checklist` 表的末尾，新 finding 接着已有编号追加到 `## Findings` 表（原来是 `无。` 就换成表），不重写文件头和已有行。

每项写出 `passed | failed | not_applicable`、具体证据位置和实质理由。PRE、SEM 和红线不得使用 `not_applicable`；质量规则的检查对象同时未被当前模板、`requirementInput` 或 Context 要求时可以使用 `not_applicable`，并在 Evidence 中引用模板和目标依据，不能只因正文遗漏而使用。每个 failed 项另外记录严重度、文件与位置、证据、建议、受影响文件和建议的 `repair | user_decision` 路由，使后继任务可以直接处理；同时列出本任务规则直接涉及的技术未知，没有则写“无”。PRE 与 SEM 使用 `Error`，红线使用 `Critical`；AIN 的 `High` 使用 `Error`，`Medium` 和 `Low` 使用 `Warning`；其他条目沿用规则定义的 `Critical | Error | Warning`。不要计算总分、等级或最终状态。

结束前对照本任务的全部规则 ID，核对逐项结果无遗漏、无重复，证据、问题和技术未知已完整落盘；后续证据改变已有判断时，修正对应结论。全部完成后再统计检查项数、失败项数。分次写入中的文件不代表评审已完成。

Review 模式不计算或抄写哈希；候选及上游输入保持只读，版本绑定由 Finalize 模式完成。

成功后返回 `completed`、文件路径、已检查项数和失败项数；无法继续、未覆盖全部规则时返回 `incomplete`、文件路径和未覆盖的规则 ID。后继动作由调度方运行 `review-gate.mjs` 计算，本任务不给出路由建议。逐项结果和问题只保存在评审文件中，不在完成消息中展开。

## Finalize 模式

调度方传入 `projectRoot`、同一轮全部 Review 文件的绝对路径列表、Context、候选目录和本 run 的 `system-requirement-evaluation.md`。读取这些 Review、`<projectRoot>/.cospowers/rules/2-system-requirements/` 下的 `review-partitions.json` 和 `quality-rules.json`、候选的 `index.md`，以及 Context 的已确认目标、已关闭决定和技术未知。不读取机械检查，也不常态通读 `requirementInput` 或其他候选文件。

根据 `Scope` 和 `Partition ID` 核对文件：Global Review 恰好一份，每个配置分片也各有一份 Review。确认所有文件的 `Run ID` 和 `Round` 一致，本轮应评条目完整且无重复。再检查各 Review 的结论、证据、finding 和路由是否存在实质冲突。有冲突时，只读取冲突项引用的输入或候选位置，形成唯一结论，不扩展为完整复评。

合并全部 Review 的 Checklist、finding 和技术未知，按冻结规则完成五维评分、总分、等级和最终状态。对同一规则 ID 的重复描述只保留一份结论；同一根因导致多个规则失败时，每个 failed ID 仍各保留一条 finding，并在 Description 中相互关联。不得重新执行已由 Reviewer 完成且不存在冲突的实质评审。

最终报告使用 Markdown，包含：结论摘要、五维评分、`## Open Findings`、技术未知和唯一的 `## Checklist` 章节。Checklist 表的每个数据行使用：

`| <ID> | <passed|failed|not_applicable> | <证据位置> | <具体理由> |`

本轮每个应评 ID 恰好出现一次。`## Open Findings` 使用表头 `Finding ID | Rule ID | Severity | Route | Affected Files | Description`；每个 failed 条目对应唯一 `ISSUE-NNN`（Review 里带 scope 前缀的 `ISSUE-G-001` / `ISSUE-P2-001` 在这里重编为 `ISSUE-NNN`，并在 Description 末尾注明来源，如 `(from ISSUE-P2-001)`）。AIN 规则的 `High` 映射为 `Error`，`Medium` 和 `Low` 映射为 `Warning`；其他质量规则沿用 `quality-rules.json` 的 `Critical | Error | Warning`，最终 finding 不得直接使用 `High | Medium | Low`。PRE 与 SEM 固定为 `Error`，R1～R3 固定为 `Critical`；Route 使用 `repair | user_decision`。`Affected Files` 用逗号分隔并列出完成该 finding 所需修改的全部候选文件，不能只写主要证据文件；Description 紧凑包含位置、证据和建议。没有 finding 写“无”。

报告开头包含：

- `Status: passed | failed`
- `Score: 0～100`
- `Grade: A | B | C | D | F`
- `Run ID`、`Round`

通过要求：全部 PRE、SEM 和红线通过，总分至少80、等级 A 或 B，没有 open Critical、Error 或任何 `user_decision`。`repair` 路由的 Warning 可以扣分但不单独阻塞。

Review 模式写完指定评审文件后可以运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/review-gate.mjs" <runRoot> <round> --dry-run` 自检本文件是否符合契约（`--dry-run` 不写进度；其他 Reviewer 未完成时它们会报不合格，只看自己那份的原因），修正格式后按该模式的返回合同结束，不运行 `check-evaluation.mjs`。Finalize 模式写完正式报告后运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/check-evaluation.mjs" <evaluationPath> <candidateRoot> --bind`，由检查器校验报告并计算当前 Context、`requirementInput`、当前模板与候选哈希，写入隐藏绑定。命令返回 `invalid` 时，只修正报告格式或计算一次，不改变实质评审结论；`reportStatus=failed` 是有效质量结论，也不作为格式错误修正。命令返回 `valid` 且 `bound=true` 后，输出 `completed`、`reportStatus`、分数、等级、报告路径和 open finding 摘要。输入、评审文件、规则或写入路径不可用时返回 `blocked` 并给出恢复条件。
