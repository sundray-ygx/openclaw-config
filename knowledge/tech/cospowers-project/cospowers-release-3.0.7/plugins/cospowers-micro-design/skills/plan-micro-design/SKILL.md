---
name: plan-micro-design
description: Use when cos-micro-design has a confirmed micro-design Brief and a confirmed tracking ledger and needs a compact execution plan for writing one complete micro-design specification
user-invocable: false
---

# 规划微型设计说明书

## 目标

从 confirmed Brief、账本和原始材料生成可由 Execute 连续完成的紧凑写作导航。Plan 只确定落点、顺序、依赖和证据缺口，不重复 Brief，也不得改变其中已确认的语义。

## 核对并补充规划输入

1. **绑定阶段目录与轮次** —— 接收主流程传入的 `projectRoot`、`stageRoot` 与 `round=1 | 2 | 3`；`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。
2. **读取规划输入** —— 完整读取 `internal/micro-design-brief.md`、`internal/confirmed-micro-scope.md`、`input/`、`internal/project-context.md`（上游来源按账本 `design_authority_ref` 登记路径原位只读），以及插件配置 `templates.micro-design`、`rules.authoring` 和 `rules.confirmedScopeContract` 指定的模板与规则（`templates.*` 与 `rules.*` 路径均相对项目根解析：模板在 `.cospowers/templates/5-micro-design/`，规则在 `.cospowers/rules/5-micro-design/`）。Brief 必须为 `review_status: confirmed`，账本 `scale_verdict` 必须为 `eligible`、`change_type` 必须唯一绑定、全部 target 条目状态不低于 `brief_confirmed`，需求语义不得含未关闭标记；任一条不满足时返回 `blocked`，不写部分 Plan。
3. **核对锚点链路** —— 以 target 锚点为主线，逐条核对需求语义、改动位置、可执行验证点和预期正文落点。落点必须落到 `change_type` 对应的路径：`patch` 落 §3.1，`feature` 落 §3.2 的适用小节，`mixed` 两者按锚点分派。同时核对 §4.1 中标记需要回归的影响项在 §5.2 有计划中的用例落点，§3.2.4 的每个异常场景在 §5.3 有落点。
4. **补齐规划事实** —— 已精确定位的路径或符号可以直接读取；未知位置、能力存在性、跨文件流程、模块比较或开放式证据缺口委派只读 Explore。独立任务一次性并发，单批不超过 5 个；Explore 只补证，不改变目标语义，也不得运行前置 Discovery。
5. **处理新增候选** —— 回查中发现新的需求候选时，不自行升级为目标。第 1～2 轮只有在穷尽输入和必要 Explore 后仍缺少会影响说明书内容的用户信息时，返回当前可独立回答的完整问题集：

```yaml
status: needs_user_decision
round: 1
questions:
  - id: PLAN-Q001
    question: <需要用户补充什么>
    searched: [<已读取来源和探索范围>]
    reason: <为什么现有信息不足>
    impact: <影响哪些 MD 锚点或说明书章节>
    recommendation: <建议答案或默认处置>
    writeback: <应写入的已有锚点、新建锚点或排除项>
    scopeImpact: <none 或受影响的模块与文件范围>
```

主流程逐项取得答案后，写入指定的已有锚点、新建锚点或排除项，并同步更新账本。锚点集合或改动范围改变时必须重新取得用户确认。随后以递增后的 `round` 重新委派 Plan。`blocked` 不消耗轮次。

## 形成完整 Plan

6. **执行第三轮收敛** —— `round=3` 时不得返回 `needs_user_decision`。使用前两轮已经写回 Brief 的用户结论和现有证据完成规划，不新增目标语义；剩余非语义写作缺口明确交给 Execute 根据证据保守补齐。
7. **并发规划独立范围** —— 建立覆盖全部 target 锚点、模板结构和写作规则的规划清单。存在两个及以上互不重叠的改动范围、接口域、数据结构域或测试范围时，一次性并发委派 2～5 个短生命周期隔离的规划分片 subagent；只有一个范围时自行规划。分片不写文件、不决定需求、不询问用户、不调度其他 Agent。
8. **归并规划结果** —— 收齐分片后解决依赖和冲突，确认模板结构覆盖率和 target 锚点覆盖率均为 100%，原始材料的明确语义没有遗漏或弱化，Execute 无需重新规划即可连续完成说明书。
9. **写入 Plan** —— 本 Skill 是 `internal/micro-design-plan.md` 的唯一写者。先确定并记录本次唯一目标说明书路径 `output/<runId>/微型设计说明书.md`（runId 由主流程铸造并随委派传入）；已有有效 Plan 时复用其中的同一路径，不自动改选最新目录。Plan 只写：
   - 说明书目标路径；
   - 章节落点表：模板章节或表格、关联 `MD-NNN`、应读取的稳定来源；落点精确到章节号或表格；
   - §1.4 锚点映射表的预期行集合：每个 target 锚点对应的正文落点章节号与计划中的用例编号；
   - 连续写作顺序与章节依赖；
   - 尚需 Execute 核实的明确证据缺口；
   - 完成后必须执行的锚点守恒、占位符和结构检查。

   Brief 已记录的需求全文、来源解释和用户决策不得复制进 Plan；同一组锚点使用 ID 范围或列表引用。检查项只能写为待执行的检查。没有真实执行记录和稳定证据时，不得在 Plan 中声称"已检索""满足""通过"或"不适用"，也不得预写说明书的结论和正文措辞。

Brief 中经用户确认的锚点是唯一需求语义权威。原始材料是来源与遗漏回查基线，不自动定义目标；项目地图和 KB 只用于导航；代码和当前实现只提供事实，不自动升级为目标需求。写作规则只用于规划结构、落点、自检和表达要求，不定义需求语义。Plan 只能规划 Brief 已确认适用的 DFX 维度的落点；Checklist 出现但 Brief 判为不适用的 DFX 要求，不得写入 Plan 作为目标或默认值。

## 返回

- 第 1～2 轮可以返回结构化 `needs_user_decision`。
- 有效 Plan 写入后返回 `completed`、Plan 路径、说明书目标路径和锚点覆盖摘要；第 3 轮必须以此状态收敛。
- 路径、配置、模板、规则、权限或工具不可用，或输入门禁不满足时返回 `blocked`，列出解除条件。

不要编写说明书、修改 Brief 或账本、运行 Discovery 或启动下一阶段。
