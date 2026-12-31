# tdd-loop 内部说明

`tdd-loop` 只消费 `level-manager` 已派发的单 Level、单 round action。每轮执行 Execute→Evidence→PEV verdict；L2 round 是 **gate 单元**，action.taskType 恒为 terminal `testing`（L1=coding），修复轮在 `execute.plan` 前置 `{type:'coding'}`。它把冻结 tasks、source、上一轮 fragments 和可选 analysis 写成 execute-context；dispatcher subagent 顺序执行 plan：coding 步固定 spawn `cos-tdd-coding`（改码返回新 sourceIdentity S'），terminal testing 按 `action.execute.skills`（extensions.test-Lx 冻结，空则回退 auto-test）逐个 spawn。

checker 名称及裁决规则只来自 `gate.required`，加载仍使用插件既有 `stages/verifiers/`、`stages/checklists/` 与 rubric/aggregate 机制。测试执行完成或用例全绿都不等于 PASS；禁止扫描其他插件或项目目录发现执行能力。

Pre-Lx 每轮执行；只有 RETRY 才执行本轮 Post-Lx。Post 只做失败分析（登记可选 analysis），不再选择下一轮类型——下一轮类型由该 Level 的 executePolicy 推导。PASS 后可由顶层执行一次 Finally-Lx；当前 Skill 不调用或管理 Finally。
