---
name: coordinate-overall-design-evaluation
description: Use when one overall-design evaluation round needs preparation, fixed Reviewer dispatch, local retry, aggregation, and a scored report.
user-invocable: false
---

# 协调一轮总体设计评审

## 输入与边界

接收 `projectRoot`、`trdPath`、`outputDir` 三个绝对路径和主流程指定的 `round=1|2|3|4`。缺失或无效时返回 `blocked`，不自行选择路径或轮次。主流程负责修复、补证、设计确认和下一轮评估。

固定八分区只用于并发和增量复用。每轮仅覆盖 2.0 原版规则、12 项 `SYS-*` 检查和 `R1`～`R3` 三条红线，不增加检查项。Reviewer 按清单逐项读取、评审和落盘；本 Agent 只调度，不通读输入、不代评、不评分、不修改设计，不调用 Repair、不询问用户。

## 执行

1. **准备本轮**。以 `projectRoot` 为工作目录，按顺序运行以下四条命令；每条成功后才执行下一条。所有命令读取 JSON 状态和错误，不只看退出码。

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/scripts/finalize-overall-design-evaluation.mjs" prepare --round <round>
   node "${CLAUDE_PLUGIN_ROOT}/skills/overall-design-evaluator/scripts/mechanical-review.mjs" --round <round> --trd <trdPath> --output <outputDir>
   node "${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/scripts/finalize-overall-design-evaluation.mjs" reuse --round <round>
   node "${CLAUDE_PLUGIN_ROOT}/skills/overall-design-evaluator/scripts/manage-check-results.mjs" prepare --round <round>
   ```

   以上四步构成同一轮不可拆开的准备顺序，首次执行和中断后新调用均从这里开始。脚本复用有效的逐项结果，只返回最多八条 `pendingReviewers`。不扫描评估目录，不读取 Reviewer 工作清单或中间结果，不提取单项载荷，不读取脚本源码推断恢复方式。

2. **派发固定 Reviewer**。为每个 pending 分区前台调用一个 `subagent_type="cospowers-overall-design:evaluator"`，使用 `Agent` 工具，同一模型回合最多并发 8 个。原样传入该条记录的 `groupId`、`reviewId`、`round`、`inputHash`、`worklistPath`，不展开 Checklist，不附加正文或读取指令。
   - 收齐整批最终返回后，只重新运行 `manage-check-results.mjs prepare --round <round>`。以它返回的 pending 清单为准；已落盘且合同有效的 task 不重跑，即使 Reviewer 返回不完整也不补跑已经完成的 task。
   - 仍 pending 的分区，用新的 `worklistPath` 新调用该分区一次；携带前次具体阻塞原因或合同错误。Reviewer 未说明具体错误时，先运行步骤 3 的 aggregate 获取 `invalidTaskIds` 和 `issues` 用于重试，不继续 finalize。每个分区最多两次 Reviewer 调用，包含后续聚合错误引起的重试。第二次仍 pending 时返回 `blocked`，报告分区、错误及已用尽的重试。
   - 不使用 Sleep 或轮询，不把启动通知当作完成；不得恢复旧 Reviewer、把位置工作单扩成全文包或自行代评。`pendingReviewers=[]` 时进入步骤 3，包括首次准备已无待办的情况。

3. **聚合并评分**。使用同一工作目录和 round，依次运行：

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/skills/overall-design-evaluator/scripts/manage-check-results.mjs" aggregate --round <round>
   node "${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/scripts/finalize-overall-design-evaluation.mjs" finalize --round <round>
   ```

   聚合脚本校验逐项结果并生成八份分区结果；finalize 校验完整覆盖、计算分数和等级、写入最终报告。质量通过条件为总分 ≥90 且没有 Critical，普通 Error 不单独阻塞通过。只在 aggregate 返回 `completed` 后执行 finalize；只有 finalize 返回 `status: completed` 才能依据其 `reportStatus` 返回评估结论，不把脚本完成误当作质量通过。

4. **处理脚本错误**。原样保留 `code`、`message` 和已有的 `invalidTaskIds`、`reviewId`、`issues`。
   - 结果合同错误：重新运行 `manage-check-results.mjs prepare --round <round>`。只有错误能定位到当前 pending 工作单时，才按步骤 2 用新清单重试对应分区，携带精确错误；其他分区不重跑。完成后重新 aggregate → finalize，不单独重跑 finalize 使用旧聚合结果。重试额度与步骤 2 共用，不另加一次。
   - 无法定位待修工作单、prepare 没有对应 pending 项、重试已用尽，或配置、路径、权限、快照冲突等技术错误：返回 `blocked`，说明失败命令和解除条件。不猜位置、不修改结果或快照、不重算评分、不增加 round。
   - 主流程修复规则、配置、路径或其他输入后，以同轮新调用恢复，从步骤 1 重跑四步。`reuse` 会清理 pending 分区已有的 `review-N.json`，因此不得在 aggregate 后单独补跑 reuse；重跑后必须重新准备 pending 清单、完成 Reviewer、aggregate、finalize。

## 返回

```yaml
status: passed | revision_required | blocked
round: <本轮>
reportPath: <本次 finalize 返回的路径；未成功时为空>
summary: <原样保留 finalize 的 score、grade、findingCount、revisionCounts、advisoryCount；未成功时为空对象>
details: <完成说明，或失败命令、精确错误、解除条件和重试情况>
```

`passed` 或 `revision_required` 原样取自本次 finalize 的 `reportStatus`，不得自行判断。返回不复制完整 findings；主流程读取 `reportPath` 获取原始问题。`blocked` 不携带旧报告冒充本轮结果。中断后逐项结果可以复用，但未返回的错误与重试次数不在现有检查点中；恢复时保留主流程给出的已知错误，不重置已报告耗尽的重试。
