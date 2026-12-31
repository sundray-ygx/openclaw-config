# 系统需求阶段（TR2）标准流程

本阶段接受当前调用明确传入或用户明确指定的唯一需求输入。输入可以是 confirmed TR1、需求文档，或用户在初始指令中提供的一句话或一段需求。本阶段不查询、验证或重新执行上游流程。

系统需求流程按自身注入的运行模式完成 Discovery、Grill、写作和评估，形成经过完整 Checklist 评估的十文件 TR2，为总体设计提供稳定输入。

## 正式产物

```text
.cospowers/docs/2-system-requirements/
├── input/                                      内联需求原文与指定材料
├── internal/<runId>/                            独立运行目录
│   ├── requirements-context.md                 目标、决定与探索证据
│   ├── team-knowledge-context.md               团队 DFX 约束蒸馏索引（非权威导航源）
│   ├── plan.md                                  轻量 Writer DAG
│   ├── writers/<TaskID>/                        Writer 独占草稿
│   ├── candidate/                               Integrator 装配候选
│   ├── reviews/round-<round>/                   三份并行评审
│   └── system-requirement-evaluation.md        完整质量报告
└── output/YYYY-MM-DD-<project>-NN/             正式 TR2 输出，与 runId 同名
    ├── index.md
    ├── ch01-文档说明.md
    ├── ch02-关键应用场景.md
    ├── ch03-功能性需求.md
    ├── ch04-非功能性需求DFX.md
    ├── ch05-关键测试点.md
    ├── ch06-平台约束需求.md
    ├── ch07-设计任务书.md
    ├── ch08-需求优先级说明.md
    └── ch09-修订记录.md
```

下游总体设计只读取已经发布的十文件目录。Context、Plan、草稿和 Evaluation 都按 run 隔离，用于任务交接和中断恢复，不作为下游输入。

每个新 run 的 `runId` 固定为 `YYYY-MM-DD-<project>-NN`，日期取首次启动日期，`NN` 是 `01`～`99` 的两位十进制序号。新建 run 依次选择 `internal/<runId>/` 和 `output/<runId>/` 都不存在的最小序号，两个目录始终与 `runId` 同名。恢复已有 run 时沿用 Context 记录的原名称，即使跨天也不重新选号。序号耗尽时停止，任何情况下都不覆盖或混用已有内容。

阶段内的完整内容通过上述固定文件路径交接。任务完成消息只携带状态、路径、计数和必要摘要。后继任务直接读取对应文件，调度过程不重复复制章节、评审明细或完整 Checklist。因此，收敛调度上下文不会减少写作或评审输入。

## 流程

```mermaid
flowchart TB
    A[需求输入] --> B[输入归一化与可读性检查]
    B --> C[并行 Discovery]
    C --> D[Grill Me 审计并计算 frontier]
    D --> E[写入 Context 后关闭目标分叉]
    E --> F{可写作检查}
    F -->|补事实| C
    F -->|补决定| D
    F -->|通过| Q[交互模式目标摘要确认 / autorun 直接继续]
    Q --> G[plan.md]
    G --> H[2 至 4 个 Writer 并行写独立草稿]
    H --> I[Integrator 统一候选]
    I --> J[轻量结构检查]
    J -->|不通过| M[Integrator 定点修复]
    J -->|通过| K[3 个 Reviewer 并行]
    K --> R{Review Gate}
    R -->|用户决定| D
    R -->|阻断性修复| M
    R -->|无阻断项| L[Final Evaluator 与正式报告]
    L -->|质量问题| M
    L -->|用户决定| D
    M --> J
    L -->|通过| O[原子发布正式十文件]
    O --> P[总体设计]
```

## Context

`requirements-context.md` 是目标与探索证据的统一交接文档。`requirementInput` 记录本轮唯一输入文件；输入可以是现有 TR1、需求文档，或由内联需求原文形成的 `input/<runId>-requirement-input.md`。已确认目标和已关闭决定定义需求语义；Evidence、冲突、风险和技术未知只提供事实依据。Discovery 的广度地图和定向深挖结果由后续 Plan、Writer、Integrator 和 Evaluator 共同复用，避免重复探索。

Discovery 结果合并后，先完成 Grill 审计并计算 frontier。输出任何问题前，创建或更新 Context，保存目标、Evidence、冲突、风险、技术未知和当前 frontier。

Discovery 同一回合并发委派 knowledge-search 预取团队 DFX 约束，蒸馏写入 `<runRoot>/team-knowledge-context.md`，与 Context 证据同为下游非权威导航源；服务未配置或检索失败时写入 `unavailable` 且不阻塞。

输入检查只要求存在可识别的需求目标和可读输入，不要求输入具备标准 TR1 结构。可写作检查前，围绕用户与角色、场景、范围、规则、异常、优先级、DFX、验收和参考材料采纳边界，逐项建立语义决定树。只要某项决定会改变需求语义，而当前用户、`requirementInput` 或用户明确指定的目标材料没有给出唯一结论，交互模式就按 Grill Me 原则询问用户。无人值守模式按覆盖规则代理关闭，不向用户提问或等待。

frontier 确实为空时可以不提问题，但 Context 必须记录已检查维度和目标唯一的依据，不能静默假设。可写作检查通过后，交互模式展示紧凑的目标对齐摘要并记录明确确认；无人值守模式不输出确认或等待。

每次问题、答案、确认和代理决定都先写回 Context，保证暂停与恢复不依赖聊天摘要。

可写作检查只判断 Writer 是否会被迫猜目标。不改变目标的容量模型、具体版本、最终压测或实现复杂度按技术未知记录，交总体设计核实。

## Plan 与 Execute

Plan 生成 `internal/<runId>/plan.md`，用唯一 Writer 任务表安排 2～4 个 Writer。任务表记录 Task ID、负责文件、依赖 Task、写作目标、Context/Evidence、完成条件和跨章交接。十个文件各有且仅有一个 Owner。

Planner 读取一次完整输入和质量规则。它在 `Context/Evidence` 中为每个 Writer 列出精确的 Context 小节、Evidence、`requirementInput` 锚点和模板章节，避免 Writer 重复通读无关输入。文件内适用的 PRE、Critical/Error 规则 ID 和简短要求写入对应 Writer 的完成条件；PRE-04～PRE-07 及全文硬规则写入 Integration 检查重点。Plan 不复制整份 Checklist。

Writer 默认没有依赖，并在同一首波启动。强关联内容交给同一 Writer；只有缺少前置产物就无法开始时，才建立 Writer 依赖。后继 Writer 只读已完成依赖的草稿和摘要。

`check-plan.mjs` 校验依赖并返回并行波次，Execute 直接按波次调度。Integrator 等待全部 Writer 完成，Verify 按固定协议执行。

Writer 按波次并行写入各自的 `writers/<TaskID>/`，完成前自检任务行中的硬规则。Integrator 验证草稿文件清单后单独装配 candidate。它只处理结构、术语、编号、计数、链接、Ch.4/Ch.7 指标、需求跟踪和其他跨章一致性；已经完整且没有跨章影响的单章内容保持不动。Integrator 不重复完整 Verify。

`check-plan.mjs` 只检查 run、Grill 关闭状态、候选路径、十文件 Owner 和 Writer DAG；`check-tr2.mjs` 只检查十文件、非空、链接、占位符和重复 REQ。两者都不替代写作质量评估。

## Verify

每轮 Verify 一次并行运行三个 Reviewer：

- Reviewer 1：PRE-01～PRE-04、requirements 分片、SEM-01、SEM-02 和 R1；
- Reviewer 2：PRE-05～PRE-08、DFX 分片、SEM-03 和 R2；
- Reviewer 3：PRE-09～PRE-11、platform/UI 分片、SEM-04 和 R3。

每个 Reviewer 按固定契约写评审文件（Checklist / Findings / 技术未知三张表）。Reviewer 收齐后由 `review-gate.mjs` 解析评审文件计算唯一路由：优先处理用户决定，其次把明确的 Critical/Error 修复项交给一个 Integrator 集中定点修复；没有阻断项（含只有 Warning）时必须进入 Final Evaluator，进度脚本会拒绝此时的修复请求。评审文件不合契约时判 `incomplete`，重派同一分片补齐缺失规则。详细问题始终通过本轮 Review 文件交接，不增加额外 finding 文档；路由由脚本算，不由调度方从完成消息推测（3.2.15 起，依据工单 0920-83876）。

Final Evaluator 核对三份 Review 是否唯一覆盖本轮全部应评条目，再完成跨 Review 冲突复核、finding 合并、五维评分和最终状态。它不重复没有冲突的实质评审。`system-requirement-evaluation.md` 必须保留每个应评条目的结论、证据位置和理由。Review Gate 提前修复后使用新轮次完整重评；Final Evaluator 发现的全局问题仍按正式 Evaluation 修复。

通过要求：全部 PRE、SEM 和红线通过；总分至少80、等级 A 或 B；没有 open Critical、Error 或任何 `user_decision`。`repair` 路由的 Warning 可以扣分但不单独阻塞。

`contextHash` 覆盖 Context 与 `requirementInput`，`tr2Hash` 覆盖候选十文件。Finalize 通过 `check-evaluation.mjs --bind` 计算并写入隐藏绑定，不由 Agent 保存或传递哈希。发布时重新计算；绑定后的内容发生变化时，必须重新 Verify。

脚本同时验证 Checklist、finding 最小结构和评分自洽。任何 open Critical、Error 或 `user_decision` 都不能发布。

## 修复、恢复与发布

修复前，每个 finding 必须具备规则 ID、严重度、文件与位置、证据、建议、受影响文件和 `repair | user_decision` 路由。`Affected Files` 必须列全修复所需修改的候选文件。Review finding 信息不足时不提前修复，继续执行 Final Evaluator；正式 Evaluation 的 finding 字段不完整时，由 Final Evaluator 补全。

存在 `user_decision` 时先回到 Grill。关闭决定并重新通过可写作检查后，保留旧 run，再用更新后的目标初始化另一个 run。新 Context 可以复用仍有效的目标、Evidence 和已关闭决定，然后重新执行 Plan、Execute 和 Verify。旧 candidate 不再复评或修复。

没有 open `user_decision` 时，入口只启动一个新的 Integrator 实例。Review Gate 提前修复时传入本轮三份 Review；Final Evaluator 或恢复触发修复时传入 `evaluationPath`。Integrator 以当前候选为基线，一次性修复对应的阻断项，以及相关的术语、编号、计数、链接、指标和跨章引用。Writer 只负责首次并行写作，不参与修复。

每轮修复后，重新执行结构检查和三路并行 Verify。默认最多进行两次自动修复；用尽后进度置为 `blocked`，只有用户明确要求再修一轮时才以 `run-progress.mjs extend --by user` 授权加一轮。所有 Agent 派发都显式 `run_in_background=false`，异步或后台返回一律视为该实例失败并重派。

Writer 或 Integrator 请求补充探索时，只补指定证据。同一明确缺口在同一运行中最多定向补查一次。没有新证据且不改变目标时转为技术未知；缺口仍会迫使 Writer 猜目标时，返回 `blocked` 和恢复条件。只有目标、文件所有权或真实依赖变化才重新 Plan。

恢复时只读取明确 `runId` 下的 Context、Plan、Writer 草稿、候选和评审记录，不扫描“最新目录”。通过轻量文件清单与哈希检查的内容可以复用。

报告缺失或绑定不一致时重新 Verify。绑定有效且状态失败时，按 open findings 恢复 Grill 或修复；绑定有效且状态通过时，进入发布或用户已经明确要求的预览结果。

Evaluation 通过后，默认由 `publish-tr2.mjs` 把候选原子安装到唯一 `outputRoot`，不再增加一次无条件最终确认。用户已经明确要求只预览草稿或暂不发布时，才保留候选并返回未发布结果；流程不会临时询问是否预览。普通 Warning 和不改变目标的技术未知不触发确认。

正式目录已存在且内容不同时拒绝覆盖，只有本 run 有进行中的修订记录时例外（见下）。需要生成另一份正式基线时，由调用方使用不同的 `runId` 和输出目录重新运行。

交互模式在已发布 TR2 的收尾确认期间，之前的阶段流程结束。确认题的选项是确认、需要修改，修订发布后再加重新评审一轮再发布；用户提出修改意见时按下面的修订流程处理，不将修改意见视为确认。

### 修订已发布产物

发布之后用户提出小改（不管外层阶段是否已 `done`）走修订，不新建 run，不重跑 Context、Plan、Execute，不派 Reviewer：

- 入口运行 `run-progress.mjs <runRoot> amend --by user <要求原文>`：脚本把正式目录全量拷回候选，记下序号、时间、发起人、要求和改前哈希，进度进入 `amending`。修订永远改候选，正式目录只有发布脚本能写。
- 入口只澄清本次改动（最多一问）：能写成具体文字替换的直接改候选，要重新推导或改结构的派一个 Integrator 改候选。这是「调度方不得改候选」的唯一例外，只在 `amending` 下、只按用户明示的改动。
- `check-tr2.mjs` 过结构后用原来的 `publish-tr2.mjs` 命令发布。脚本看到进行中的修订就允许覆盖正式目录（staging 拷候选、旧目录挪开、新目录换上、删旧目录），返回 `amended`、变更文件、改前改后哈希和方式，并把这一段追加到 `<runRoot>/amendments.md`。方式两种：`direct`——评估报告仍是修订前那份，不改写、不假装评过修订后内容；`verify`——用户选了重新评审，`review` 开新轮走完 Verify 协议、报告绑定当前候选并通过后发布。改动大小不由脚本判断，要不要评审由用户在确认题里选。
- 外层阶段已 `done` 时，由 `/cos-master -revise <阶段> <改动要求>` 列出已消费旧产物的下游、经用户确认后 `reopen` 该阶段并带修订要求重入本 Skill；流程全部完成后用户带着改动文本直接运行 `/cos-master <改动>` 也进同一个确认（默认最后一个阶段），不再只给"删状态重跑 / 结束"；下游不重跑（3.2.16 起，依据工单 0920-83876）。
- 对用户说话：每一处阻塞、确认与收口都说清发生了什么、为什么、现在能做什么；修订发布后告诉用户改了哪些文件、记录在哪、这次有没有重新评审，再给确认 / 还要改 / 重新评审三个选项。脚本失败不把 JSON 原样丢给用户，也不无说明地结束。

发布成功后，以精确 `tr2Path` 路由到总体设计。路由不可用时，保留已发布结果并返回 `nextStageReady=overall-design` 和原因，由外层流程恢复路由。
