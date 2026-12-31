---
name: plan-user-requirements
description: Use when cos-user-requirement has a confirmed requirement Brief and needs a compact execution plan for writing one complete TR1
user-invocable: false
---

# 规划用户需求文档

## 目标

从 confirmed Brief 和原始材料生成可由 Execute 连续完成的紧凑 TR1 写作导航。Plan 只确定落点、顺序、依赖和证据缺口，不重复 Brief，也不得改变其中已确认的语义。

并发批次收齐全部结果后再归并。

## 核对并补充规划输入

1. **绑定阶段目录与轮次** —— 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs" --feature none`，将返回的共享 `stageRoot` 绑定为阶段根（固定共享目录，不随特性切换），接收主流程传入的 `round=1 | 2 | 3 | 4`。
2. **读取规划输入** —— 完整读取 `internal/requirement-brief.md`、`input/`、`internal/project-context.md`，以及插件配置 `templates.ai-requirement`、`rules.authoring` 和 `rules.authoringChecklists` 指定的模板与填写规则。Brief 必须为 `review_status: confirmed`，每个 confirmed 目标 RQ 均关联至少一个 Story，每个排除项均有用户明确决定和原因，需求语义不得含未关闭标记；输入不可用时返回 `blocked`。
3. **恢复规划检查点** —— `internal/requirements-plan.md` 存在时完整读取。其目标 TR1 路径与当前运行一致、检查点记录的原始输入仍存在且未被替换，并且状态为 `awaiting_user_decision | valid` 时，将其作为规划检查点；用户新增的输入作为受影响范围，不使检查点失效。`round > 1` 却没有相容的上一轮检查点时返回 `blocked`，不得静默从头规划。对比检查点记录的 RQ、SD、E/F/S 和模板项与当前 Brief，只把新增、变化、待决项及其依赖标为受影响范围；其余规划落点、已关闭证据和精确来源继续有效。
4. **核对需求链路** —— 以目标 RQ 为主线，逐条核对目标语义、稳定来源位置、来源作用、Story 映射和预期 TR1 落点；存在参考要求时核对采纳边界。检查 Epic、Feature、Story 层级引用完整，Story 具有用户场景和正常、异常、边界验收落点；横切、DFX 和技术 RQ 可以关联多个 Story，不要求改写成独立 Story，也不要求 E/F/S 重复 RQ 中的业务规则、DFX 或参考采纳内容。续写时只核对受影响范围及其依赖，并复用检查点中未受影响的核对结论。
5. **补齐规划事实** —— 优先复用检查点的 `closed` 证据，再读取 Brief 和项目地图已绑定的精确位置，不重新做开放式定位。已有稳定路径和精确位置、可由 Read 或 Grep 得出唯一结论时直接核实并标记为 `closed`；只有未知位置、能力存在性、跨文件流程、模块比较或开放式证据缺口才调用 Explore，调用参数固定为 `subagent_type="Explore"`。每个任务简报写明待核实问题、允许搜索范围或起始线索和停止条件，并要求返回已搜索范围、事实与稳定证据、反向证据和未验证项；不得让 Explore 询问用户或决定需求语义。存在两个及以上独立任务时，在同一模型回合内一次性发出全部 Agent 调用，单批不超过 5 个；不得依次调用和等待。Explore 只补证，也不得运行前置 Discovery。收回后保留精确路径、符号或章节及核实结论；上一轮已关闭且没有受到新答案影响的事实不得重新读取或重新探索。
6. **收集待决问题** —— 回查中发现新的未映射需求候选时，不自行升级为目标。第 1～3 轮在穷尽输入和必要 Explore 后仍缺少会影响 TR1 内容的用户信息时，收集当前可独立回答的完整问题集，但继续完成不受这些问题影响的规划；不得因发现第一个问题立即终止本轮：

```yaml
status: needs_user_decision
round: 1
planPath: internal/requirements-plan.md
retainedItemIds: [<已完成且可供下一轮复用的规划项>]
pendingItemIds: [<受待决问题影响、下一轮需重算的规划项>]
questions:
  - id: PLAN-Q001
    question: <需要用户补充什么>
    searched: [<已读取来源和探索范围>]
    reason: <为什么现有信息不足>
    impact: <影响哪些 RQ 或 TR1 内容>
    recommendation: <建议答案或默认处置>
    writeback: <应写入的已有 RQ、新建 RQ 或 SD-NNN>
    efsImpact: <none 或受影响的 Epic/Feature/Story>
```

主流程逐项取得答案后，写入指定的已有 RQ、新建 RQ 或 `SD-NNN`，并同步受影响的 E/F/S。该轮用户答案即为增量语义确认；E/F/S 整体结构未改变时 Brief 保持 confirmed，结构改变时必须重新取得整体确认。随后以递增后的 `round` 重新委派 Plan；新 Plan 调用自行读取固定检查点，不依赖上一 agent 的会话记忆。`blocked` 不消耗轮次。

## 形成或续写完整 Plan

7. **执行第四轮收敛** —— `round=4` 时不得返回 `needs_user_decision`。使用前三轮已经写回 Brief 的用户结论和规划检查点完成剩余规划，不新增目标语义；剩余非语义写作缺口明确交给 Execute 根据证据保守补齐。
8. **规划受影响范围** —— 首轮建立覆盖全部 Epic、Feature、Story、目标 RQ、模板结构和规则的规划清单；续写轮次保留检查点中未受影响的规划，只把 `pendingItemIds`、当前 Brief 新增或变化项及其依赖组成重算清单。为本轮需要规划的分片分配唯一 `scopeId` 和互不重叠的 `assignedItemIds`。存在两个及以上互不重叠的需求追踪、业务场景、DFX、文档结构或验收范围时，以 `subagent_type="cospowers-requirements:plan-shard"` 在同一模型回合内一次性发出 2～5 个 Agent 调用；不得依次调用和等待。只有一个范围时自行规划；没有受影响范围时直接复用。规划分片严格按命名 agent 中的固定合同返回，不写文件、不决定需求、不询问用户、不调度其他 Agent。
9. **归并规划结果** —— 收齐分片后确认 `scopeId` 唯一、各 `assignedItemIds` 两两不重叠、其并集等于本轮重算清单，且每个分片的 `coveredItemIds` 等于自身 `assignedItemIds`。将本轮结果替换检查点中的受影响项，保留其余项；随后对完整规划清单重新检查缺项、越界、重复、依赖和冲突，确认模板结构、Story 和目标 RQ 覆盖率均为 100%，原始材料的明确语义没有遗漏或弱化。不得把“全量覆盖复核”实现为重新规划或重新探索未受影响范围。
10. **写入规划检查点** —— 本 Skill 是 `internal/requirements-plan.md` 的唯一写者。首轮确定本次唯一目标 TR1 路径 `output/YYYY-MM-DD-<project>-requirements.md`，并以“唯一目标 TR1”为固定字段名记录；后续轮次必须沿用检查点中的同一路径，不自动改选最新文件。Plan frontmatter 的 `status: awaiting_user_decision | valid` 表示只能按当前结果二选一，并记录当前 `round`；正文记录当前原始输入文件集合、完整规划项 ID、`retainedItemIds`、`pendingItemIds` 及其问题引用。其余只写：
   - 唯一目标 TR1：`output/YYYY-MM-DD-<project>-requirements.md`；
   - 章节落点表：模板章节或表格、关联 Story/RQ、应读取的稳定来源；落点精确到章节、表格或 Story 区域；
   - 连续写作顺序与章节依赖；
   - 证据交接表：证据 ID、关联 RQ/落点、用途、精确位置、结论或待核实任务、`closed | execute_verify` 状态；
   - 完成后必须执行的覆盖、占位符和结构检查。

   `closed` 记录已核实结论和精确位置；`execute_verify` 只记录仍需开放式探索的核实任务。Brief 已记录的 RQ 全文、来源解释、E/F/S 内容和用户决策不得复制进 Plan；同一组 RQ 使用 ID 范围或列表引用。Checklist 只能写为待执行的检查项。没有真实执行记录和稳定证据时，不得在 Plan 中声称“已检索”“满足”“通过”或“不适用”，也不得预写 TR1 的结论和正文措辞。

   第 1～3 轮仍有问题时，先以 `status: awaiting_user_decision` 原子写入包含全部可确定内容的检查点，再返回上述 `needs_user_decision`；不得留下半写文件。问题全部关闭或第四轮收敛完成时，将同一文件更新为 `status: valid`。

Brief 中经用户确认的 RQ 是唯一需求语义权威。原始材料是来源与遗漏回查基线，不自动定义目标；项目地图和 KB 只用于导航；代码、参考实现和当前实现只提供事实，不自动升级为目标需求。

填写规则只用于规划 TR1 的结构、落点、自检和表达要求，不定义需求语义。Plan 只能规划 confirmed DFX RQ 的落点；Checklist 出现但 Brief 未确认适用的 DFX 要求或指标，不得写入 Plan 作为目标、满足项或默认值。

## 返回

- 第 1～3 轮可以返回结构化 `needs_user_decision`；返回前必须写入 `status: awaiting_user_decision` 的可恢复 Plan，并报告 `planPath`、`retainedItemIds` 和 `pendingItemIds`。
- 有效 Plan 写入后返回 `completed`、Plan 路径和覆盖摘要；第 4 轮必须以此状态收敛。
- 路径、配置、模板、规则、权限或工具不可用时返回 `blocked`，列出解除条件。

不要编写 TR1、修改 Brief、运行 Discovery 或启动下一阶段。
