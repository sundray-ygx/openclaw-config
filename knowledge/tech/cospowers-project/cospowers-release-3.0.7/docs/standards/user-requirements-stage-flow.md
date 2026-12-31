# 用户需求阶段（TR1）标准流程

## 核心架构

- 主流程唯一负责用户交互、Brief 维护、最终评审和阶段迁移；TR1 首次编写与每轮评估修复均独立调用同一命名 Execute 角色。
- 原始输入归集完成后，主流程调用命名 Discovery；Discovery 只建立与本次需求无关的项目广度地图。
- 主流程在调用 Discovery 的同一模型回合并发委派 knowledge-search；knowledge-search 加载 `daedalus-knowledge` 检索团队需求规范、历史方案与领域经验，蒸馏后写入 `team-knowledge-context.md`，与 `project-context.md` 同为下游非权威导航源，服务未配置时写入 `unavailable` 且不阻塞。
- `requirement-brief.md` 以 confirmed RQ 为主体，是唯一需求语义权威；每个 RQ 反向绑定原始材料位置或 `SD-NNN` 用户决策、来源作用和 E/F/S，存在参考要求时再绑定采纳边界。
- E/F/S 使用固定 Epic、Feature、Story 结构，只组织价值层次、用户场景和验收落点；每个 confirmed 目标 RQ 必须关联至少一个 Story，横切、DFX 和技术 RQ 可以关联多个 Story，不必改写成独立 Story。
- 不得因 RQ 偏技术或难以映射 Story 而排除；只有用户明确决定不纳入、确认已被其他 RQ 完整覆盖或确认原要求已废弃时，才能记录为排除项并保留原因。
- 原始 `input/` 是 RQ 的来源与遗漏回查基线，不自动定义目标；`project-context.md` 只是导航。
- 原始输入明确指定的约束即使包含技术名称，也必须经 RQ 和 TR1 原样承接；不得因涉及技术而跳过、泛化或替换，TR1 不继续补充实现设计。
- Plan、Execute、Evaluator 可直接读取精确来源，开放式事实探索必须调用 Explore；不得重跑前置 Discovery。
- 主流程每轮 grilling 收齐当前 frontier 的事实与用户回答后一次性写回 Brief，不按单个 RQ 或状态反复编辑。
- grilling 完成后先运行一次 Brief 机械校验；只有固定维度、RQ/Story 映射、参考采纳、决策状态和外部证据状态均合法时才向用户展示 E/F/S，用户确认后置为 confirmed。用户修改 Brief 时重新校验，不在 PEV 前重复检查同一版本。
- Plan 只记录 TR1 路径、章节落点、写作顺序、依赖、证据交接和最终检查；稳定位置可直接核实的证据标记为 `closed`，只有开放式证据缺口标记为 `execute_verify`，不复制 Brief 正文，也不预判 checklist 结论。
- Execute 直接使用固定阶段坐标和 Plan 绑定路径，复用 `closed` 证据，只探索 `execute_verify`、不可读或冲突证据及新发现的开放缺口；完成正文后只执行机械校验，语义质量交由独立 Evaluator 评估。
- Evaluator 每个新轮次固定并发五个分片：需求守恒、结构与 AI-native、DFX 与质量治理、当前实现事实、交付状态；通过项只返回 ID，详细证据只随 finding 或未验证项返回。协调者独立校验并保留每个有效合同；合同截断或含 `unverified` 时只通过 `SendMessage` 续接或替换对应分片，不重跑已完成分片。当前实现事实分片只读取 Brief FACT 已给出的稳定代码锚点并受独立工具预算约束。
- Plan 和 Evaluator 分片使用固定返回合同；协调者必须校验 scope 唯一、分配范围互斥、分片回传与分配一致且完整覆盖后才能写入 Plan 或评估报告。
- Discovery、Plan、Execute、Evaluator 是命名协调 agent，完成内部调度和文件写入后，主流程再处理返回结果。并发批次收齐全部结果后再归并。
- 需要并发时，协调者在同一模型回合内一次性发出多个 Agent 调用。Discovery 的 Explore 单批为 1～5 个，随后调用 Challenger；Plan、Execute 和 Evaluator 对各自独立叶子遵守同一规则。
- Brief 预填全部 L0 Rule ID；grilling 将每条规则关闭为适用并关联 confirmed RQ，或不适用并记录原因。P/E 使用填写规则，V 使用验证规则，任何 checklist 都不能自行定义需求语义。
- V 只放开如实记录的外部过程证据缺口；QS-003 的 P0/P1 检视与处置、QS-004 的 DFX 适用性治理与落地、QS-007 的四类合规检视必须完成，否则触发 R4。

## 主流程图

```mermaid
flowchart TD
    A["进入用户需求阶段"] --> C["归集当前原始材料"]
    C --> B["命名 Discovery"]
    B --> D["同轮并行 Explore → Challenger"]
    D --> E["project-context.md"]
    E --> F["命名 Brief agent 预填 requirement-brief.md"]
    F --> G["主流程 grilling + 定向 Explore"]
    G --> V["Brief 机械校验"]
    V --> H["展示并确认完整 E/F/S"]
    H --> I["Plan：三轮补充 + 第四轮收敛"]
    I --> J["Execute：连续编写 TR1"]
    J --> K["Evaluator：最多三轮全量评估"]
    K --> L["最终评审"]
    L --> M["直接加载系统需求阶段"]
```

## 回环路径（Evaluator 失败怎么走）

```mermaid
flowchart LR
    V["全量 Evaluator"] -->|"passed"| R["最终评审"]
    V -->|"execute_repair"| F1["新 Execute：mode=repair"]
    V -->|"user_decision"| F2["主流程治理 Brief"]
    F2 --> F3["新 Execute：mode=repair"]
    F1 --> V2["新 Evaluator 全量复评"]
    F3 --> V2
    V2 -->|"最多三轮"| V
```

`execute_repair` 和 `user_decision` 是 `failed` 报告中 finding 的 route。评估修复不重跑 Plan：主流程先关闭全部 `user_decision` 并更新 Brief，再调用新的 Execute，传入 `mode=repair` 和本轮完整修复集。每次 Execute 返回后调用即结束。第三轮仍失败时停止自动循环并展示剩余 findings。

进入最终评审后，之前的阶段流程结束。用户要求修改时，主流程直接修改正式产物，展示修改结果并继续等待用户确认。用户确认后，阶段返回 `completed`。

用户确认后直接加载 `cospowers-system-requirements:cos-system-requirement`，不调用额外路由器。

Evaluator 返回 `passed` 时，open Warning 只在最终评审展示，不触发自动修复；必须修复的 finding 应返回 `failed`。

## 三个维度汇总表

| 动作 | 主体 | 输入 | 写入 | 关键边界 |
|---|---|---|---|---|
| 项目广度 Discovery | Discovery | 项目、KB、仓库 | `project-context.md` | 不读本次需求，不深挖 |
| Brief 预填 | Brief subagent | `input/`、项目地图、模板、DFX 基线 | `requirement-brief.md` | 形成候选 RQ 并反向绑定材料；预填全部 L0 Rule ID；未映射候选只回传 |
| Brief 澄清 | 主流程 | Brief、未映射候选、用户决策、定向 Explore | `requirement-brief.md` | 处置候选并形成目标 RQ；唯一需求语义写者 |
| E/F/S 确认 | 主流程与用户 | 完整 E/F/S、关联 RQ、验收落点 | `requirement-brief.md` | 展示前完成一次机械校验；默认展示紧凑结构，细节按 ID 展开，确认后置为 confirmed |
| Plan | Plan | confirmed Brief、原始材料、项目地图、上一轮规划检查点 | `requirements-plan.md` | 第 1～3 轮保留可确定规划并增量补充，只重算受新答案影响的范围；第 4 轮收敛为有效 Plan |
| Execute | Execute | Brief、材料、地图、Plan、规则、`mode=author | repair` 和本轮修复集 | 日期化 TR1 | 复用已关闭证据，只补开放缺口；自主选择连续写入批次并执行机械校验；不询问用户、不改 Brief |
| Evaluator | Evaluator | TR1、Brief、原始材料、真实证据 | `requirement-evaluation.json` | 每个新轮次固定五分片并发全量评估；同轮只恢复不完整分片，保留有效合同；只读正文 |

## 规范文件清单（谁读 + config 键）

| 文件 | 读取主体 | config 键或加载方式 |
|---|---|---|
| `templates/requirement-brief-template.md` | Brief subagent | `templates.requirement-brief` |
| `templates/user-requirement-template.md` | P/E/V | `templates.ai-requirement` |
| `references/authoring-rules.md` | P/E | `rules.authoring` |
| `references/checklists/dfx-baseline.md` | Brief subagent | `rules.briefDfxBaseline` |
| 填写用 checklists | P/E | `rules.authoringChecklists` |
| 验证用 checklists | V | `rules.evaluationChecklists` |
| `requirement-evaluator/references/quality-rules.json` | Evaluator | Skill 内部资源 |
| `cospowers-master:grilling` | 主流程 | 从 master 插件加载 |

## 产物文件 owner（写权限）

```text
.cospowers/docs/1-user-requirements/
├─ input/
│  └─ <原始材料>                         主流程归集；写入后全员只读
├─ internal/
│  ├─ project-context.md                 Discovery 唯一写；其他主体只读，非权威
│  ├─ requirement-brief.md               Brief subagent 首次写；之后主流程唯一写
│  ├─ requirements-plan.md               Plan 唯一写
│  └─ requirement-evaluation.json        Evaluator 唯一写
└─ output/
   └─ <日期化 TR1>                       Execute 首次写并修复；最终评审由主流程写
```

## 关键概念

- **RQ-NNNN**：一条可独立确认、修改、排除或验收的需求含义，是 Brief 的治理主体；它反向绑定材料位置，材料不反向拥有目标权威。
- **E/F/S**：Epic 组织业务价值与范围，Feature 组织完整价值场景，Story 组织角色、行为、价值和验收落点；通过关联 RQ 承接具体需求语义。
- **SD-NNN**：事实已充分但仍需要选择目标语义时形成的稳定决策。
- **项目地图**：项目广度和关键入口索引，不是需求或当前实现权威。
- **confirmed Brief**：目标 RQ、事实、参考采纳、SD 和 E/F/S 的唯一需求语义权威。
- **评估修复职责**：主流程只治理 Brief；`mode=repair` 的新 Execute 根据权威结论修复 TR1；Evaluator 只读并通过 finding route 交接问题。
- **未映射候选**：材料中尚不能可靠归入已有或新 RQ 的需求、约束、参考或排除线索；Brief 确认前必须完成处置，但不另建来源台账。
- **需求守恒**：Plan、Execute 和 Evaluator 以 RQ 为主线沿来源位置回查，同时检查是否仍有未映射候选，不允许 AI 文档通过互相一致自证正确。
- **外部过程证据**：统一写为 `已提供`、`[待确认：尚未提供]`、`[待确认：尚未开展]` 或 `不适用：原因`；其中 `[待确认]` 不属于需求语义缺口，不阻塞 PEV。
