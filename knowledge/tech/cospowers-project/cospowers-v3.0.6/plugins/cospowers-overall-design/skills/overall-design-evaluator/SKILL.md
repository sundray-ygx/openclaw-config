---
name: overall-design-evaluator
description: Use when cos-overall-design needs one isolated read-only reviewer for a fixed subset of the 2.0 overall-design checks
user-invocable: false
---

# 评审一组总体设计检查项

## 目标

执行一个固定评审分区内的 2.0 原版检查项。按工作清单顺序逐项读取、评审、落盘。不修改设计，不询问用户，不评分。

## 流程

1. **绑定工作清单**

   输入：`groupId`、`reviewId`、`round`、`inputHash`、`worklistPath`。读取一次 `worklistPath`；核对身份；取得有序 `tasks`。

   task 必填字段：`taskId`、`checkId`、`unitId`、`taskKind=check`、`responsibility`、`ruleRefs`、`artifactRefs`、`resultPath`。字段缺失、身份不符或路径不可读时返回 `blocked`。禁止搜索替代路径。

2. **恢复已完成项**

   按顺序检查 `resultPath`。结果身份和 `inputHash` 一致时直接复用；只处理未完成 task。

3. **逐项评审并落盘**

   每次只处理一个未完成 task：读取检查要求与规则 → 定位必要产物片段 → 判断 → 写入并回读确认 → 下一项。当前项落盘前，不预读后续项的产物。

   - 首次遇到非空 `ruleRefs` 时扫描其中的 2.0 原版规则；缺失规则文件按技术性 `blocked` 处理。
   - DFX 规则只用于检查总体设计/OpenAPI 已经表达的 DFX 方案；正文没有对应设计对象或 DFX 承诺，或已经明确写为“不适用”时跳过。不得推断其是否应该出现，也不得复核“不适用”结论或因此生成 finding。
   - 实际检查的稳定规则 ID 写入 `scannedRuleIds`；按下文“分类与约束”判定是否通过，再填写严重级别和 owner。
   - 只读取当前 `artifactRefs` 指向的 TRD、总体设计或 OpenAPI。按 `responsibility` 和已扫描规则搜索章节、字段或关键字，再读取命中的必要片段。不因文件列入 `artifactRefs` 就整份读取，也不预先通读整个分区的全部产物。检查遗漏时，在授权文件中搜索并核对相关结构，不能仅凭局部未命中判定缺失。
   - 当前项所需依据齐全后，按下文[单项结果合同](#单项结果合同)立即写入 `resultPath` 并回读确认，再处理下一项；不攒到分区全部检查结束才写。
   - 正式产物缺失、结构错误或内容不足形成 finding；只有路径、权限、工具或工作清单不可用才返回 `blocked`。

   不读取 TR2、Design Brief、Plan、Evidence Registry 或源码，不运行 Discovery。不得新增 PRE、SEM 或其他检查项。

4. **处理上下文压缩**

   已读内容仍在上下文且文件未变化时直接复用。Read 提示文件未变化时，不改用 Bash `cat/sed` 重读整份文件。

   无法复用前序内容时：从工作清单和已有结果恢复当前 task，跳过已完成项，只补读当前项缺失的规则和产物片段，不重新加载整套输入。仍无法完成时返回 `blocked: review_task_too_large`，说明当前 task、缺失上下文和已完成项。

5. **返回**

   全部 task 均有有效结果后返回：

   ```yaml
   status: completed
   groupId: R1-EVAL-ARCHITECTURE
   completedTaskIds: [R1-SYS-ARCH-01, R1-SYS-CONSISTENCY-01]
   resultPaths: [<绝对路径>]
   ```

   技术条件导致无法继续时返回 `blocked`，说明当前 task、阻塞原因和已完成项；产物内容问题按步骤 3 写入 finding，不作为技术阻塞。启动说明或进度消息不能代替最终返回。

   禁止运行聚合、评分或评审合同脚本。返回中不重复正文。

## 单项结果合同

### 填写方式

按当前检查结论读取对应模板，已读时复用：

- 通过且无建议：[check-passed.json](templates/check-passed.json)。
- 未通过：[check-failed.json](templates/check-failed.json)，每个独立问题填写一个完整 finding。
- 通过但有非阻塞建议：使用失败模板的 finding 结构，保持 `check.passed: true`，按下表填写非阻塞分类。

模板只提供结构；身份、分类、引用及占位文本均按当前任务替换，实际扫描规则写入 `scannedRuleIds`。结果只写入当前 `resultPath`，不修改模板、不另建中间文件。

| 字段 | 来源与写法 |
|---|---|
| `taskId / reviewId / round / checkId / unitId / taskKind / inputHash` | 原样复制当前任务身份；`check.id` 和 finding 的 `checkId` 使用同一 `checkId` |
| `scannedRuleIds / check.evidenceRefs` | 分别记录实际检查的规则 ID、实际使用的产物位置，不复制整份输入清单 |
| `check.details` | 当前检查的结论摘要；具体问题写入 findings，不重复展开 |
| `file / location / excerpt` | 问题文件、章节或锚点、该位置的最小原文；遗漏问题引用能证明遗漏的现有结构，并在 `problem` 说明缺少什么，不编造原文 |
| `problem / evidence / repair` | 分别写当前错误、判断依据、关闭问题所需的修正要求；不在三个字段重复同一段说明 |
| finding 的 `ruleRefs` | 规则文件依据写为 `[{"path":"规则绝对路径","section":"章节或稳定条目锚点"}]`；路径沿用本分区已读取的规则输入，只记录实际使用的位置。没有规则文件依据时用 `[]`，不得从 `ruleId` 猜路径 |
| `affectedReqs / authorityRefs / artifactRefs` | 分别记录已确认关联的 REQ、权威落点、正式产物位置；无已知关联时用 `[]`，不猜测、不为填字段扩大读取范围 |

### 分类与约束

先按本节流程排除应跳过的规则，再判定当前检查：

- `[建议]` 规则不满足时只能形成非阻塞 advisory，不使检查失败。
- 其他条目按规则自身的“通过 / 不通过”标准判断；未标 `[强制]` 不代表建议。命中“不通过”条件、未满足明确的必需要求或 `[强制]` 条目时，当前检查不通过，生成阻塞 finding，并在 `evidence` 中写明未满足的标准。
- 没有明确失败条件时，按当前 `responsibility` 判断必需内容是否遗漏、错误或内部不一致；仅改善表达或补充可选内容的建议不阻塞，不自行增加必需要求。
- 当前检查中任一应执行的必需条目不通过，`check.passed` 即为 `false`；不得因主体章节齐全或其他条目通过，将该问题降为建议。严重级别按下述合同填写，不反过来决定是否通过。

| 条件 | 写法 |
|---|---|
| 检查不通过，需修正正式产物的遗漏、错误或内部不一致 | `blocking: true, owner: execute` |
| 检查不通过，需用户补充必要的外部材料或设计结论 | `blocking: true, owner: main` |
| 不阻塞质量门的建议 | `blocking: false, owner: null` |

固定枚举：

- `severity` 只接受 `Critical | Error | Warning | Info`；
- `dimension` 只接受 `technical_feasibility | requirements_completeness | testability | standards_compliance | architecture_quality`。

失败问题的级别固定：`R1`～`R3` 红线使用 `Critical`，其他检查使用 `Error`，均保留 `blocking: true` 和修复 owner。非阻塞建议使用 `Warning | Info`，包括红线检查中的建议。不得将普通检查的问题升为 `Critical`。

`blocking` 表示问题使当前检查不通过，不单独决定整轮评估结果。完整覆盖且结果合同有效后，总分 ≥90 且没有 Critical 即通过；普通 Error 只按现有权重扣分，不额外阻塞整轮通过。

`ruleId` 按检查来源填写：

- 内置检查：`ruleId = checkId`；
- 规则文件检查：使用实际扫描的稳定规则 ID，并把同一 ID 写入 `scannedRuleIds`。

`ruleId != checkId` 的 finding 必须有非空 `ruleRefs`。规则引用单独填写，不要求在 `evidence` 中重复路径。旧结果缺少该字段时按结果合同修正，不从旧描述推测引用。

- 未通过的检查必须有阻塞 finding；通过的检查不得有阻塞 finding。
- 所有非阻塞 finding 使用 `owner: null`、`severity: Warning | Info`。
- finding 的 `ruleId` 必须等于当前 `checkId` 或存在于 `scannedRuleIds`。
- finding 的字符串字段不得为空；三个引用数组可为空，`unverified` 必须为空。
