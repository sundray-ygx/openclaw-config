---
allowed-tools: Read Grep Glob Write Edit Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
name: cos-user-requirement
description: Use when raw product ideas, PRDs, meeting notes, issue descriptions, attachments, paths, or an existing TR1 must become a confirmed and quality-gated TR1 user-requirements specification
---

# 用户需求分析

## 概述

将原始产品输入转化为经过用户确认、可回查原始来源并通过独立评估的 TR1 用户需求规格。

```!
node "${CLAUDE_PLUGIN_ROOT}/skills/cos-user-requirement/scripts/read-autorun-override.mjs"
```

运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs" --feature none`，将返回的共享 `stageRoot` 绑定为阶段根（固定共享目录，不随特性切换）。

并发批次收齐全部结果后再归并。

## 信息收集与 Brief 确认

1. **归集输入并建立项目地图**

   - **归集原始输入** —— 把用户提供的文件或附件复制到 `stageRoot/input/`，保留文件名，不重复复制、不原位修改。用户在对话中直接提供的原始需求按原文写入下一个未占用的 `input/user-input-NNN.md`；完全相同的原文不重复写入，后续补充或纠正新建文件。
   - **建立项目地图并预取团队知识** —— 原始需求归集完成后，在同一模型回合一次性发出本批 Agent 调用：Discovery 始终调用，knowledge-search 按“预取团队知识”中的 URL 条件调用。发出整批调用前不等待或处理任一返回；收齐本批全部结果后再分别处理。
     - **建立项目地图** —— 调用命名 agent `cospowers-requirements:discovery`，只发送“完整执行预加载的 Discovery Skill。”；不得传入需求内容、输入文件内容或需求定向调查方向。Discovery 返回 `completed` 时确认并完整读取 `project-context.md`；文件尚未成功写入时不得按正常完成处理。返回 `blocked` 时修复其报告的项目根、配置、权限或写入问题后重新调用。
     - **预取团队知识** —— 调用 knowledge-search 前读取项目根 `.cospowers/cospowers.config.json` 的 `knowledgeArchive.url`。非空时与 Discovery 在同一模型回合调用命名 agent `cospowers-requirements:knowledge-search`，只发送“完整执行预加载的团队知识检索。”；不得传入需求内容。knowledge-search 返回 `completed` 时确认 `internal/team-knowledge-context.md` 已写入；返回 `unavailable` 时跳过团队知识步骤，不阻塞。URL 为空或缺失时不调用 knowledge-search、不读取或复用既有 `team-knowledge-context.md`，直接跳过团队知识步骤。`team-knowledge-context.md` 与 `project-context.md` 同为下游非权威导航源，grilling 按需读取。

**⛔ 硬关卡 —— Brief 创建**

原始需求尚未归集，或 `internal/project-context.md` 尚未生成时，不得进入“创建需求简报”。

2. **创建需求简报**

   调用命名 agent `cospowers-requirements:prepare-requirement-brief`，只发送“完整执行预加载的 Brief 预填 Skill。”

   | 返回 | 主流程动作 |
   |---|---|
   | `completed` | 完整读取 Brief，并接收 RQ 摘要和全部未映射候选，进入“澄清并形成 Brief” |
   | `blocked` | 修复模板、输入、项目地图、路径或权限后重新创建 Brief |

   `completed` 只表示预填完成，不表示 Brief 已充分；此后 Brief 仅由主流程维护。

3. **澄清并形成 Brief**

   加载 `cospowers-master:grilling`，围绕 `requirement-brief.md` 开展 grilling，直到 Brief 足以作为 PEV 的稳定输入。

   本次 grilling 必须完成：

   - 处理全部未关闭语义和未映射候选，以 RQ 为主体记录目标、约束和参考采纳；不纳入本次目标的候选只记录到全局排除项，并绑定用户明确的排除决定和原因；
   - 逐条关闭 §2.2.2 的全部 L0 Rule ID：适用项要么形成独立的 confirmed DFX RQ，要么在 §2.2.1 中留空 DFX RQ ID 并在“覆盖关联 RQ”列建立对已有 confirmed RQ 的维度覆盖关系；已有 RQ 能完整承接该 DFX 维度时，不得为消除跨表重复而新建语义重复的 RQ。不适用项记录原因。基线示例和等级本身不构成用户确认；
   - 调查真实仓库、参考实现或技术约束等事实问题，历史方案线索优先取自团队知识（`team-knowledge-context.md`），命中不自动成为目标；开放式探索调用 Explore，使用 `subagent_type="Explore"`。每个任务简报写明待核实问题、允许搜索范围或起始线索和停止条件，并要求返回已搜索范围、事实与稳定证据、反向证据和未验证项；不得让 Explore 询问用户或决定需求语义。存在多个独立任务时，在同一模型回合内一次性发出 Agent 调用，单批不超过 5 个；收齐结果后归并；
   - 将事实、用户决策及其来源持续写回 RQ、`SD-NNN` 和相关章节；SD ID 必须严格使用 `SD-001`、`SD-002` 这种恰好三位数字的格式，匹配 `^SD-[0-9]{3}$`，禁止使用 `SD-0001`；新 ID 取已有最大编号加一并补齐为三位；
   - 按模板形成完整 E/F/S，使每个 confirmed 目标 RQ 映射到至少一个受其支撑或约束的 Story；横切、DFX 和用户明确提出的技术 RQ 可以关联多个 Story。
   - 不得因 RQ 偏技术或难以映射 Story 而将其排除；暂时找不到 Story 时补充或调整 E/F/S。只有用户明确决定不纳入、确认已被其他 RQ 完整覆盖或确认原要求已废弃时，才能记录为排除项。

   - 已知并精确定位的阶段文件、Brief、原始材料、项目地图、文件或符号可以直接读取；未知位置、能力存在性、跨文件流程、模块比较或开放式证据缺口必须调用 Explore。
   - KB、项目地图和团队知识（`team-knowledge-context.md`）只用于导航；代码与参考实现只提供事实，不自动定义本次目标。影响需求语义的当前实现和参考机制必须回查真实仓库。

   每轮先收齐当前 frontier 的事实、用户回答和受影响项，在内存中形成完整修改集，再一次性写回 Brief 并复核 RQ、`SD-NNN` 与 E/F/S 的一致性。`requirement-brief.md` 已存在时禁止用 `Write` 整篇覆盖；必须保留未受影响的原文，按受影响的连续章节归并修改，并将修改次数降到最少。除写入失败重试或用户改变本轮答案外，不按单个 RQ、状态、表格单元或校验 issue 反复修改 Brief。

   grilling 的提问尺度：

   - **直接处理** —— 原始材料或既有用户结论已经明确且无冲突时，直接写入 Brief；能够通过授权来源得到唯一答案的事实，由主流程调查后写入，不询问用户。
   - **必须询问** —— 穷尽材料和必要 Explore 后仍存在多个有效目标，且选择会改变角色、场景、范围、规则、异常、优先级、验收、适用 DFX 或参考采纳边界时，必须向用户提问。
   - **禁止询问** —— 不重复确认已关闭且没有新冲突的结论；不询问能够自行调查的事实；不追问 API、类、表结构、算法、线程或部署等技术实现细节；不因外部过程证据尚未提供而追问需求语义。
   - **停止条件** —— 全部未映射候选和需求语义分叉均已处置，每个 confirmed 目标 RQ 均已关联至少一个 Story，且每个排除项均有用户明确决定和原因后停止 grilling，不为追求额外完整度继续发散提问。

4. **展示并确认 E/F/S**

   grilling 达到停止条件后，主流程先运行一次 Brief 机械校验：

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/skills/cos-user-requirement/scripts/validate-requirement-brief.mjs"
   ```

   退出码为 `0` 时，向用户展示紧凑的 E/F/S 整体结构：Epic、Feature、Story 的层级、ID、名称，以及每项的一句话价值或场景。明确提示用户可以按 Epic、Feature、Story 或 RQ 的 ID 请求查看细节，收到请求时只展开指定范围。

   校验未通过时，主流程必须先收齐全部 issues，按共同根因归并成一个完整修复集：结构、引用或状态等确定性问题使用最少次数的连续章节修改直接修复，不得按单条 issue 边分析边修改；问题涉及尚未关闭的需求选择时，重新进入 grilling。完整修复集全部写回后只重新运行一次同一校验，通过前不得向用户提交 E/F/S 确认。

   用户确认整体结构后，将 Brief 的 `review_status` 置为 `confirmed`。用户提出修改时写回 Brief，仅重新打开受影响的 frontier；完成修改后重新运行机械校验，通过后再次展示并确认整体结构。

**⛔ 硬关卡 —— PEV 启动**

`requirement-brief.md` 未 confirmed，存在尚未处置的未映射候选或 L0 Rule ID，任一 confirmed 目标 RQ 未关联 Story，任一排除项缺少用户明确决定和原因，或为什么做、用户与场景、功能、范围、业务规则、异常、验收、适用 DFX、参考采纳范围、E/F/S 中仍有未关闭的需求语义时，不得委派 Plan。客户验证、协作共识、技术评审或预研、法务或质量证明等外部过程证据按真实状态写为 `已提供`、`[待确认：尚未提供]`、`[待确认：尚未开展]` 或 `不适用：原因`，不阻塞 PEV。

## PEV

5. **生成 Plan**

   从 `round=1` 开始调用命名 agent `cospowers-requirements:plan`，每次携带当前 `round`。Plan 完成内部调度和文件写入后，主流程再处理返回结果。

   | 返回 | 主流程动作 |
   |---|---|
   | `completed` | 读取 `internal/requirements-plan.md`、其中记录的唯一 TR1 路径和覆盖摘要，进入“连续编写完整 TR1” |
   | `needs_user_decision` | 仅在第 1～3 轮接收问题集，并确认 `internal/requirements-plan.md` 已保存 `status: awaiting_user_decision` 的规划检查点。主流程向用户展示问题、已查证事实、建议及影响并取得回答。回答用于补充现有需求时更新对应 RQ，构成独立需求时新建 RQ，属于目标选择时记录为 `SD-NNN`；随后同步更新相关 E/F/S。E/F/S 整体结构改变时重新取得用户确认，完成后递增 `round` 并重新委派 Plan；新调用从已有规划检查点继续，只重算受答案影响的范围及其依赖 |
   | `blocked` | 修复路径、配置、模板、权限或工具后以同一轮次重新委派 Plan |

   第 4 轮是收敛轮，不再接收用户补充项。Plan 使用前三轮已经写回 Brief 的结论和已有规划检查点完成剩余计划；剩余非语义写作缺口明确交由 Execute 根据证据保守补齐。Plan 是写作导航，不是需求权威，也不需要用户单独确认。

6. **连续编写完整 TR1**

   调用命名 agent `cospowers-requirements:execute`，携带 `mode=author`。Execute 完成本轮内部调度和文件写入后，主流程再处理返回结果；返回后本次调用结束。

   | 返回 | 主流程动作 |
   |---|---|
   | `completed` | 读取 TR1 路径、机械校验摘要和 RQ 落点，进入“评估并修复” |
   | `blocked` | 修复输入、模板、路径、权限或工具后重新委派 Execute |

7. **评估并修复**

   从 `round=1` 开始调用命名 agent `cospowers-requirements:evaluator`，每次携带当前 `round`。Evaluator 完成五路评审分片并发、结果归并、评分和报告校验后，主流程再处理返回结果。

   | 返回 | 主流程动作 |
   |---|---|
   | `passed` | 读取等级、分数和主要结论；未关闭 Warning 只在最终评审展示，不自动修改 TR1；进入最终评审 |
   | `failed` | 读取报告中的全部未关闭 findings；先关闭其中的 `user_decision`，再以 `mode=repair` 调用新的 Execute 处理本轮完整修复集 |
   | `blocked` | 修复其报告的输入、规则、路径、权限或工具问题；若返回 `continuationRequired: true`，使用原 Evaluator Agent ID 调用 `SendMessage` 续接同一轮次，不新建 Evaluator |

   Evaluator 的合法续接 message 只能包含以下两行：

   ```text
   action: resume_incomplete_shards
   round: <同一 round>
   ```

   续接时复用 Evaluator 已保留的 `retainedScopeIds`，只恢复 `pendingScopeIds`，不得重跑已完成分片。发送失败、原 Evaluator 无法恢复，或评估对象、Brief、规则输入已经变化时，才允许以同一 round 新建 Evaluator；新建调用必须重新执行完整五分片评估，不能把旧合同应用到已变化的输入。

   - `execute_repair`：Brief 已有唯一答案。主流程不修改 Brief，把完整 findings 交给 `mode=repair` 的新 Execute；Execute 扫描同类问题并修复 TR1。
   - `user_decision`：Brief 缺少必要语义、内部矛盾或不能唯一决定目标。主流程先核实证据；答案唯一时直接更新 Brief，仍有多个有效目标时向用户澄清并写回 Brief。E/F/S 整体结构改变时重新取得用户确认，再把已关闭的决定和 findings 交给 `mode=repair` 的新 Execute 修复 TR1。

   `mode=repair` 返回 `blocked` 时，修复其报告的输入、路径、权限或工具问题后，以同一修复集重新调用；返回 `completed` 后本次调用结束，主流程递增 `round` 并委派新的全量 Evaluator。Evaluator 最多执行三轮；第三轮仍失败时停止自动循环，展示剩余 findings、证据和影响，不声称质量门通过。评估修复不重新运行 Plan。

## 最终评审与收尾

8. **最终评审**

   展示 TR1 路径、评估结果、关键 E/F/S 摘要和主要修改，请用户最终确认。

   进入最终评审后，之前的阶段流程结束。用户要求修改时，主流程直接修改正式产物，展示修改结果并继续等待用户确认。用户确认后，阶段返回 `completed`。

   - **进入系统需求** —— 用户确认后直接加载 `cospowers-system-requirements:cos-system-requirement`，不调用额外路由器。

**⛔ 硬关卡 —— 阶段完成**

只有 Brief 已 confirmed、Evaluator 已通过且用户已完成最终评审，才能进入系统需求阶段。
