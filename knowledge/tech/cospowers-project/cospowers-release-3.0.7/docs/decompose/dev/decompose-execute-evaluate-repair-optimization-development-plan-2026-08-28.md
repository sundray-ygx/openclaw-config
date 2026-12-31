# Decompose Execute / Evaluate / Repair 优化开发计划

日期：2026-08-28

## 目标

解决首轮 Execute 机械准确性不足，导致 Evaluator 重复做机械审计、Repair 扩大修改范围、后续轮次反复全文读取的问题。保持 PEV 结构和最多三次 semantic Repair，不改变最终三件套。

## 流程决策

1. Execute 是机械正确性的第一责任人。`tasks-only validation → renderer → full validation` 必须在当前 Execute 内闭合。
2. Evaluator 入口独立运行 full validator。失败时只返回 `mechanical_gate_failed`：不读取 Plan 或 draft 正文，不生成 evaluation，不展开 mechanical findings，也不路由 Repair。
3. round 1 首次机械失败时只允许调用一次 `mode: mechanical_correction`，再失败即终止；该纠错不计入三次 semantic Repair。主 Agent 不在相邻位置重复运行同一个 validator。
4. `tasks.json.tasks[].dependencies` 是唯一人工维护的精确依赖事实。Task Facts 和 Mermaid DAG 由 renderer 生成；`task-graph.md` 不再手写 ASCII DAG、dependency 值表或完整边集。
5. Evaluator round 1 在机械通过后做一次 collect-all semantic review。round 2–4 只检查上一轮 findings、四项 Repair delta、改动位置及直接耦合 tasks。
6. Repair 只消费 semantic findings；Repair 自己引入的机械问题必须在当前轮闭合。
7. 最多保持三次 semantic Repair；第三次 Repair 后由 Evaluator round 4 作最终评审，并保留原有保守发布规则。

## 实现范围

- 更新 Execute、Evaluator、Repair 的 Skill 与 agent invocation contract。
- 更新共享 workflow/output contract 和 README。
- 为 validator 增加 `DUPLICATE_DEPENDENCY_VIEW`，阻止 managed region 外的精确 dependency 表。
- 更新契约测试，覆盖单次 Execute 纠错、Evaluator 机械短路、semantic-only findings、增量 Repair/Evaluator 和重复依赖视图。

## 精简结果

- 删除 Execute correction marker；一次纠错由 workflow 计数，不再落第二套状态。
- 删除主 Agent 与 Evaluator 相邻的重复 full validation，只保留角色内校验、Evaluator 独立入口门和 publisher 最终校验。
- evaluation 删除恒为 passed 的 `mechanicalCheck`，并把覆盖面账本收缩为只保存非阻断信息的 `notes`。
- Repair delta 从六项合并为 `Findings`、`Changed`、`Coupled tasks`、`Evidence added` 四项。
- renderer 只渲染，validator 只校验；删除未使用的 completion receipt 与发布复验代码。

## 验收标准

- Execute 交接前自行运行 full validation；Evaluator 入口独立复验，漏出的机械问题最多获得一次 Execute 纠错。
- mechanical gate 失败不创建或覆盖 `evaluation.json`，不进入 Repair。
- evaluation 不保存重复的 mechanical 状态；findings 只允许 `semantic`。
- round 2–4 不完整重读 Plan、共享合同、未修改任务、未修改 Markdown 或 Design。
- 三次 semantic Repair 上限及 round 4 保守发布保持不变。
- 插件契约测试、插件校验和 diff 检查全部通过。

## 明确不做

- 不新增 receipt/digest 或第二套状态协议。
- 不修改 publisher、文件保留策略、source-map stable ID 或 build-closure 校验。
- 不改变 Plan 阶段、上游输入选择或最终发布三件套。
