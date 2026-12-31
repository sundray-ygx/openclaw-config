---
name: execute-task-decompose
description: 完整消费唯一 Decompose Plan 并作为扁平 Decompose draft 的初始作者生成三个计划草稿。
user-invocable: false
---

# Execute Decompose

输入只有主 Agent 提供的绝对 `projectRoot`、`stageRoot`、`runId`、绝对 `pluginRoot` 和 `mode`。`mode` 只能为 `initial` 或 `mechanical_correction`。本 Skill 只补充 Execute 差异。`initial` 在完整读取 Plan 之前不得创建 Execute summary、探索 Design/仓库或生成 draft；`mechanical_correction` 只修首次 Execute 漏出的机械问题。不得扫描或重选上游输入。

## 确定性启动

当前 run 固定为 `<stageRoot>/internal/<runId>`。

`initial` 模式先精确读取 `<pluginRoot>/skills/cos-task-decompose/references/workflow-contract.md` 与同目录的 `output-contract.md`，再从头到尾完整读取 run 中的 `decompose-plan.md`，校验公共 heading、`Plan route: ready_for_execute` 和 `未解决缺口` 为 `none`，最后读取 `input-context.md` 与 `decisions.md`。Plan 缺失、不可读、缺少任一公共 heading、route 非 `ready_for_execute` 或 gaps 非 `none` 时以操作性失败停止，不写任何 Execute 产物或阶段 route。

`mechanical_correction` 模式只读取 output contract 的 Mechanical Verify 段、workflow contract 的 `## Draft 接缝`、已有 Execute summary 与 draft 三件套，然后立即运行 full validator；不得完整重读共享合同、Plan、Design、decisions 或仓库。只有某项 mechanical finding 无法仅凭当前 draft 和 output contract 保守修复时，才精确读取 Plan 中对应 task boundary 或 contract key；不得调用 Explore。任一启动路径缺失、不可读或不合法时作为操作性失败停止，不搜索 pluginRoot、projectRoot、历史 run、stage state 或替代位置。

写入 allowlist 只有当前 run 的：

- 初始 `executeSummaryPath`
- `draftRoot/implementation-plan.md`
- `draftRoot/task-graph.md`
- `draftRoot/tasks.json`

## 持久化检查点

完成唯一 Plan、输入绑定和 decisions 的启动读取后才创建 `execute-exploration-summary.md`。在 `事实与来源` 与 `验收来源映射` 中只保存当前 draft 实际消费的 contract key、精确声明和原始来源，不复制 Plan prose；它是抗上下文压缩的工作检查点，不取代 Plan、decisions 或冻结来源。

Execute summary 与正式三件套中面向人阅读的标题和自然语言内容使用中文；路径、代码标识符、技术术语、表字段和其他协议字面量保留原文。

Execute 按共享合同的落盘时机保存有效结果，不等 Plan 后新发现的 gap 全部闭合才更新该检查点。取证方式与停止条件采用共享 Explore-or-Read 决策，不重做 Plan inventory。

上下文不再保留必要事实时，先读取当前检查点或本角色已写的 draft。若仍缺少当前 gap 的事实，才允许针对该 gap 重读已定位的 Plan、Design 或仓库小范围，并立即持久化结果；不得重新完整读取 Plan 输入或重建 inventory。

## 增量探索

`decompose-plan.md` 和 decisions 是本轮可信的阶段交接输入，Execute 直接消费，不重复 Plan 的 inventory、广度探索或 ledger 审计。Plan ledger 中保存的原始来源可直接传播到 acceptance source map；Evaluator 验证 Execute 是否完整、准确地落实 Plan，只对显式冲突或 Plan 缺少依据的新增精确声明例外回源。

两种输入模式都按 Plan 物化，不重新判断或推翻 Plan 的语义正确性。固定使用 `decisions.md` → `decompose-plan.md` 的 `合同台账` → Plan 其他章节 → Design/仓库实现事实的优先级；后置来源与 Plan 冲突时以 Plan 为准，记录实际采用依据后继续生成 draft。

只有完整消费 Plan 后新发现以下明确 gap 时，Execute 才允许定向探索已绑定 Design 或可访问仓库：

- ledger 引用的仓库锚点不存在，且必须定位当前实现落点；
- Plan 任务边界无法映射到唯一 repository、具体输出或 write scope；
- 跨模块直接生产者—消费者关系缺少实现锚点。

取证只闭合上述明确实现定位 gap；按共享协议处理已返回的 Explore 证据和剩余缺口。探索只能补充实现事实，不能覆盖 Plan 目标、任务边界或精确合同。不得为了“更确定”建立 inventory、常规重复读取相同范围，或读取 `validate-plan.mjs`、`render-plan.mjs`、`publish-plan.mjs` 源码。只有当前工具列表实际提供 `Agent(cospowers-decompose:explore)` 时才委派 Explore；不可用时直接做同范围的有界 Read，不尝试或重试缺失工具。

绝对 repository 不可访问、尚未 materialize 或权限不足时，不把它改写成 `.`、project-relative path 或其他仓库，也不把取证失败升级成阶段阻断；停止该仓库的探索，在 Execute summary 中记录 evidence-limited 风险，并只消费 Plan、用户事项、Design 与 decisions 已有证据。Execute 不重新绑定 Plan 已冻结的 repository。

Plan 与后置来源出现矛盾时不建立异常分支，不向主 Agent或用户确认，也不修改 `decisions.md`；始终按固定优先级继续。缺少实现细节时使用不改变 Plan 目标的最保守显式假设，无来源的任务关键精确声明必须删除而不是发明。

写入 Execute 摘要：

```markdown
# 执行阶段探索摘要

## 初始执行增量

### 探索策略

### 已检查路径

### 事实与来源

### 验收来源映射

### 未解决缺口
```

`探索策略` 写 `direct-read`、`delegated-explore`、`mixed` 或 `none`，说明选择或 fallback 原因。`事实与来源` 只记录 draft 实际消费的 Plan 合同和相对 Plan 的增量事实；没有新增读取或探索时仍保留 Plan 证据映射，并明确写 `无增量证据。`。Explore 只保存聚合后的事实、来源和采用的 Plan 依据，不复制原始返回。成功交接时 `未解决缺口` 固定写 `none`。

`验收来源映射` 使用 `Task field | Contract key | Exact claim | Source / decision` 四列，只覆盖任务关键精确合同及 repository ownership，不复制一般性 prose。`Task field` 精确到 `TASK-NNN repository`、`acceptance[i]` 或 `testRequirements[i]`；`Source / decision` 传播 ledger 中的冻结 Design heading/line、仓库锚点或 decisions 裁决，不把 `decompose-plan.md` 本身写成来源。design-backed 不新增无来源的精确声明；request-driven 没有来源的精确声明必须删除，或按上述触发条件定向取证。不能把推断伪装成 Design 事实。返回成功前按最终 `tasks.json` 重新对齐全部 task ID、字段索引和精确声明，移除已失效的初始行。

## 固定写作接缝

严格执行共享 workflow 的唯一 Draft 接缝，不在本 Skill 复制步骤。根据 Plan 证据编写 canonical `tasks.json`、acceptance source map 和两个解释性 Markdown；每个 task 写入唯一 repository，只有实际修改仓库就是 `projectRoot` 时才写 `.`，`projectRoot` 内其他仓库优先写 project-relative path，`projectRoot` 外已绑定仓库写 native normalized absolute path，多仓库场景不得用 `.` 覆盖多个仓库。outputs/writeScope 与 repository 使用同一种路径形式并全部位于该目录，跨仓修改拆成多个 task，并保证直接生产者—消费者接口一致。不手写 managed region 或 Mermaid DAG。full validation 通过后确认四个必需产物存在且可解析，返回 `ready_for_evaluation`。

新 draft 在 render 前不得运行 full validation。tasks-only、render 或 full validation 发现由 Execute 生成的机械问题时，当前 Execute 必须消费全部 validator findings，从受影响步骤现场修复并重跑，不能把机械问题交给 Evaluator；不清空 draft、不修改输入绑定。完整机械接缝通过后只返回 `ready_for_evaluation`。

## 单次机械纠错

`mechanical_correction` 修复 full validator 返回的全部 findings。只允许修改 Execute summary 与 draft 三件套；不创建 Repair delta、不改变任务边界或无 mechanical finding 指向的语义。任何已映射的 task field 发生变化时，包括 repository、task ID、acceptance/testRequirements 的精确声明或索引，必须同步修正或删除 acceptance source map 对应行。完成后按完整 Draft 接缝重跑 tasks-only、renderer 与 full validation；通过后返回 `ready_for_evaluation`，仍失败则作为操作性失败停止。一次纠错上限由主 Agent workflow 保证，本 Skill 不再维护第二份计数状态。

输入、工具、写入或脚本异常作为操作性失败停止，不返回阶段 route；不得与用户交互、自行评估或发布。
