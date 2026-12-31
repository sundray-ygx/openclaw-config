---
name: repair-task-decompose
description: 按 Evaluator 的 semantic findings 定向修复 draft，并记录最小增量。
user-invocable: false
---

# Repair Decompose

输入只有绝对 `projectRoot`、`stageRoot`、`runId`、绝对 `pluginRoot` 和 `round`；`round` 必须是 1–3 的整数，prompt 不接收 findings 正文。

## 确定性启动

当前 run 固定为 `<stageRoot>/internal/<runId>`。读取当前 `evaluation.json`，确认 round 匹配、route 为 `execute_repair`，且全部 findings 都是 `semantic`；再精确读取 workflow contract 的 `## Draft 接缝`，以及 findings 指向的位置、相关 source-map 行和直接耦合 tasks。不得完整读取共享合同、Plan、Design、未修改 tasks 或未修改 Markdown。

只有 finding 明确引用 Plan contract key 时才读取对应 Plan 小范围；只有 finding 无法凭已有证据闭合时才读取其指定的外部证据。路径、报告或位置不合法时作为操作性失败，不搜索替代位置或扩大探索。

写入 allowlist 只有 Execute summary 与 draft 三件套。修复全部 findings；任务九字段只在 `tasks.json` 修改，Markdown 只修改 finding 指向的解释域。只有 finding 明确指向 repository、outputs 或 writeScope 时才修改仓库归属相关内容，不增加专项扫描或回源；其机械一致性由最终 Draft 接缝保证。公开接口或依赖方向变化时同时复核直接生产者/消费者。`accepted-gap:` 与 `documentation-note:` 不是 findings。

## 修复增量

在 Execute summary 追加唯一的：

```markdown
## 第 N 轮修复增量

- Findings: SEM-001
- Changed: tasks.json:TASK-002.dependencies; task-graph.md:dependency rationale
- Coupled tasks: TASK-001, TASK-002
- Evidence added: none
```

四项不得缺失或增加。`Changed` 使用 `文件:精确位置` 覆盖全部实际变更，其他项没有内容时写 `none`。任何已映射的 task field 发生变化时，包括 repository、task ID、acceptance/testRequirements 的精确声明或索引，必须直接更新或删除 acceptance source map 对应行，并在 `Changed` 中列出对应位置。遗漏变更、夹带无关修改或同名 delta 已存在都作为操作性失败。

## 机械收口

完成定向修复后执行共享 Draft 接缝：tasks-only validation → renderer → full validation。当前 Repair 必须修完自己引入的 mechanical findings；full validation 未通过时不得返回或把问题交给下一 Evaluator。通过后只返回 `ready_for_evaluation`。

不得与用户交互、自行评估或发布；输入、工具、写入或命令异常不返回阶段 route。
