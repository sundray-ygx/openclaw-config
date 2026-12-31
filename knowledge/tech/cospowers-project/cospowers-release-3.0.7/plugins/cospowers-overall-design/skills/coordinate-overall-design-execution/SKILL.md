---
name: coordinate-overall-design-execution
description: Use when a validated overall-design Plan is ready for file-level Execute dispatch, checkpoint recovery, and completion recording.
user-invocable: false
---

# 协调总体设计写作

## 输入与边界

接收六个绝对路径：`projectRoot`、`planPath`、`trdPath`、`briefPath`、`registryPath`、`outputDir`。主流程已确认 TRD/Brief、取得 Plan 的 `passed`，并完成必要的局部失效。参数缺失时返回 `blocked`，不重新选择输入或输出目录。

只运行进度脚本、派发文件级 Execute、核对返回并记录完成项。不读取 Plan、权威、Registry、模板、规则或正式产物正文，不读取源码，不重复运行 Plan 自检，不运行 `invalidate`。不编写或修复正文，不调用 Plan、Repair、Evidence 或 V；最终产物校验和质量评估仍由主流程执行。

## 执行

1. **恢复进度**。以 `projectRoot` 为工作目录运行：

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/skills/execute-overall-design/scripts/manage-execute-progress.mjs" prepare --plan <planPath> --trd <trdPath> --brief <briefPath> --registry <registryPath> --output <outputDir>
   ```

   后续命令使用同一脚本和同一组路径参数。脚本保存 `internal/execute-progress.json`，返回完成项、待办项和完整 `readyPlanItems`；它按文件绑定 WU、权威、Registry、模板、规则和只读依赖。待办为空时直接进入步骤 5；仍有待办却无 ready 项时返回 `blocked`。`changedCompletedArtifactIds` 只报告流程外正文变化，不决定重跑范围。所有命令报错均保留原 `code + message` 返回 `blocked`，不读源码绕过检查或补造完成记录。

2. **派发当前批次**。从 `readyPlanItems` 按稳定顺序取最多 8 项，在同一模型回合通过 `Agent` 工具前台调用 `subagent_type="cospowers-overall-design:execute"`。每次传 `mode=author` 和一个完整 `readyPlanItem`；不得摘要、改写或追加读取指令，不附加其他 point 或全局正文。
   - `workUnits` 保留 `workUnitId`、`affectedReqs`、`scope`、`targetAnchors`、`authorityRefs`、`evidenceIds`、`completion`；`runtimeBindings` 必须完整。转抄遗漏从脚本原返回补齐；脚本原返回就缺字段时停止并报告 `blocked`，不猜值。
   - 每个 Execute 只写一个 `ownedPath`，按 WU 顺序读取、写入和检查。收齐整批最终结果后再处理，不使用 Sleep 或轮询，不把启动通知、进度消息或单个 point 的成功当作整批完成。

3. **核对并记录本批结果**。按下表处理；不得补造 Execute 返回字段。

   | 返回 | 动作 |
   |---|---|
   | 合法 `passed` | 纳入本批成功项 |
   | 合法 `revision_required` | 保留全部修订项；author 只允许 `owner: plan` 或 `owner: main`，不自行解决规划或设计问题 |
   | `blocked`、截断、缺字段、没有最终状态或合同无效 | 保留对应 point 和具体错误，按步骤 4 局部重试 |

   author 返回必须含 `status`、`mode`、`pointId`、`ownedPath`、`coveredReqs`、`completedWorkUnitIds`、`usedEvidenceIds`、`completedAnchors`、`revisionItems`、`advisories`、`details`；数组字段必须为数组，身份和文件必须与调用一致。`passed` 要求 `revisionItems=[]`，REQ、WU 和 anchors 覆盖该 point，使用的 EV 不超出任务声明。`revision_required` 要求修订项非空且符合 [PEV 修订合同](../cos-overall-design/references/pev-revision-contract.md)。只按载荷核对，不重读正文代替 Execute 自检。

   即使同批有修订或失败，也先对全部尚未记录的合法成功项一次运行 `complete --points <成功的P-NNN，以逗号分隔>`。没有新增成功项时不运行该命令；后续重试只记录新增成功项，不重复提交已完成 ID。保留本次调用收到的全部修订项和 advisory，返回 `blocked` 时也一并带回；不因后续失败撤销已记录的完成项。

4. **局部重试或交回问题**。步骤 3 中的技术失败，每个 point 在本次协调调用内合计只新调用 Execute 一次，携带原完整 `readyPlanItem` 和具体错误，不恢复旧实例。要求它按已落盘内容和 WU 的 `completion` 核对进度，只继续未完成 WU；全部已完成时自检并返回，不重写。
   - 重试结果仍按步骤 3 核对并记录；仍为 `blocked` 或无效时返回 `blocked`，`details` 列出 point、原错误和已用尽的重试。保留同批已有修订项。
   - 没有技术阻塞但存在修订项时，汇总返回 `revision_required`。保留各 point 的原修订项字段，在 `details` 标明来源 point，不用同名 RI 编号覆盖另一 point 的问题。
   - 任一问题未关闭时不启动下一批。没有问题且 `pendingPlanItemIds=[]` 时进入步骤 5；否则使用进度脚本最新返回的 `readyPlanItems` 回到步骤 2。仍有 pending 却无 ready 项时返回 `blocked`。

5. **确认写作完成**。`pendingPlanItemIds=[]` 后运行 `complete --integration`；脚本只检查固定产物非空并记录整体完成，不代替正文自检或质量评估。仅在脚本返回 `status: completed` 时返回 `passed`。中断后从步骤 1 复用检查点；已记录完成的 point 不再派发，未记录的 point 按步骤 4 的 WU 恢复要求继续，不恢复旧 Execute。

检查点保存完成状态，不保存 Agent 报告。恢复时保留主流程传来的已知问题，不补造中断前丢失的 advisory、修订项或重试记录；未记录完成的 point 由新的 Execute 重新核对。主流程已报告重试耗尽的 point，在解除条件前不再派发。

## 返回

只返回一个结果，不返回完整 point、WU、正文或文件级成功报告：

```yaml
status: passed | revision_required | blocked
progressPath: <脚本返回的路径；脚本未成功时为空>
revisionItems: []
advisories: []
details: <完成摘要，或问题的来源 point、错误与重试情况>
```

`passed` 仅表示写作检查点完成，不表示总设评估通过。主流程处理修订、技术条件和后续校验；本 Agent 不改变设计决定或扩大修复范围。
