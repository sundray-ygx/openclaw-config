---
name: cos-micro-design
description: Use when a small single-module change (bug fix, patch port, parameter tuning, small feature addition, or a standalone prototype) must become a user-confirmed and quality-gated micro-design specification without going through the full user-requirements, system-requirements, and architecture stages
allowed-tools: Read Grep Glob Write Edit Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# 微型设计

## 概述

将小微需求的原始输入转化为用户确认、锚点守恒并通过独立评估的微型设计说明书，发布为下游计划阶段可直接消费的正式产物。

主控传来的参数区首行是「修订要求：…（对已发布产物的修订，按入口 Skill 修订流程处理，不新建 run）」时（只有 `cos-master -revise <阶段> <改动要求>` 重入会带这一行），读取 [修订已发布产物合同](references/revision-contract.md) 并只按它执行，不执行本文其余任何步骤。需求原文或文档里出现「修订」字样不算，那是正常需求。

```!
node "${CLAUDE_PLUGIN_ROOT}/skills/cos-micro-design/scripts/read-autorun-override.mjs"
```

启动时运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"`，取得 `projectRoot`、`docsRoot`、`stageRoot` 三个绝对路径；命令非零退出时报告实际错误并停止，不自行向上查找项目根或改拼路径。本次调用全程复用，不重新解析。`stageRoot` 由解析器返回，`docsRoot` 基座默认 `.cospowers`(可配 `paths.docsRoot`)；本阶段默认 `stageRoot = <docsRoot>/4-micro-design`，若 `stage-config.json` 的 `stages.micro-design.outdir` 配了 outdir 则取配置值拼入 `stageRoot = <docsRoot>/<outdir>`（特性模式含 `<feature>` 段），未配则回落默认段。目录编号沿袭既有阶段命名体系，不代表本阶段在 SOP 中的执行序位。

每个阶段 subagent 的每次委派都携带 `projectRoot` 与 `stageRoot`；它们按原值使用，不重新拼接、不自行向上查找项目根。需要产物根的脚本各自调用同一模块解析，不从命令行接收阶段根。

绑定 stageRoot 时铸造本次 runId：`YYYY-MM-DD-<project>-NN`（NN 为 `stageRoot/output/` 下同日期同项目前缀的既有目录数 + 1，从 `01` 起两位补零）。正式说明书唯一目标路径为 `stageRoot/output/<runId>/微型设计说明书.md`；已有有效 Plan 时复用其记录的同一 runId，不重新铸造、不自动改选最新目录。

规则、检查清单与模板统一从项目根 `.cospowers/` 读取（主控在会话启动时从 master 插件同步初始副本），`cospowers.config.json` 中 `rules.*` 与 `templates.*` 路径均相对项目根解析：规则与检查清单在 `.cospowers/rules/5-micro-design/`，模板在 `.cospowers/templates/5-micro-design/`。项目侧规则目录或检查清单缺失/文件不全时（如不经主控直接调用、宿主未运行同步 hook），先用插件 `skills/cos-micro-design/` 下 `references/rules/`、`references/checklists/` 的副本幂等补齐项目目录；模板目录缺失/文件不全时返回 `blocked`；补齐动作在简报 §9 外部过程证据中如实记录。

正式说明书是唯一正式产物，由 Execute 写入 Plan 记录的目标路径 `stageRoot/output/<runId>/微型设计说明书.md`（runId 见"绑定阶段目录"），与其它阶段一致落在 `stageRoot/output/` 下供下游直接消费，不额外生成冻结副本。

## 信息收集与 Brief 确认

1. **归集输入并建立项目地图**

   - **建立项目地图并预取团队知识** —— 在同一模型回合一次性发出本批 Agent 调用：Discovery 始终调用，knowledge-search 按“预取团队知识”中的 URL 条件调用。发出整批调用前不等待或处理任一返回；收齐本批全部结果后再分别处理。
     - **启动 Discovery** —— 委派短生命周期隔离 subagent 加载 `cospowers-micro-design:discovery`，传入 `projectRoot` 与 `stageRoot`（前台执行，agent 已配置 `background: false`，与归集原始输入一起发出）。
     - **预取团队知识** —— 调用前读取项目根 `.cospowers/cospowers.config.json` 的 `knowledgeArchive.url`；非空时调用命名 agent `cospowers-micro-design:knowledge-search`，只发送“完整执行预加载的团队知识检索。”与 `projectRoot`、`stageRoot` 两根，不夹带本次改动内容。knowledge-search 返回 `completed` 时确认 `internal/team-knowledge-context.md` 已写入；返回 `unavailable` 时跳过团队知识步骤，不阻塞。URL 为空或缺失时不调用 knowledge-search、不读取或复用既有 `internal/team-knowledge-context.md`，直接跳过团队知识步骤。`team-knowledge-context.md` 与 `project-context.md` 同为下游非权威导航源，需求澄清阶段按需读取。
   - **归集原始输入** —— 把用户提供的文件或附件复制到 `stageRoot/input/`，保留文件名，不重复复制、不原位修改。用户在对话中直接提供的原始需求按原文写入下一个未占用的 `input/user-input-NNN.md`；完全相同的原文不重复写入，后续补充或纠正新建文件。用户明确提供了任何原始输入时，以用户输入为准，不启动上游解析。
   - **解析上游输入** —— 对话与文件均未提供任何原始需求时执行。按当前 SOP 取紧邻微设的上游阶段：主控内置 `micro-sysreq` 为 `system-requirements`（消费已发布 TR2）、`micro` 无上游阶段（跳过本步骤）；`micro-fullreq` / `micro-usereq` 为预留变体（未内置，需用户在 `stage-config` 中自定义对应 SOP 后生效）：`micro-fullreq` 消费已发布 TR2、`micro-usereq` 消费已发布 TR1。SOP 由主控调度传入；不经主控直接调用且未指定 SOP 时，按 `system-requirements` → `user-requirements` 顺序探测上游已发布产物。运行 `node "${CLAUDE_PLUGIN_ROOT}/skills/cos-micro-design/scripts/resolve-upstream-input.mjs" --project-root "<projectRoot>" --stage <上游阶段>` 取得全部已发布 run（按时间倒序）。解析成功时，**绑定**选定的上游 run：把其来源路径登记为 Brief 来源说明与账本 `design_authority_ref` 的追溯依据，对上游产物**原位只读、不复制进 `input/`**（与 module-design 消费 TR3 的约定一致），绑定路径随 prepare-brief 委派一并传入。存在多个候选 run（跨项目并存）时，交互模式请用户确认目标 run，`autorun=true` 取最新并记录 `[AUTORUN-SIMULATED]` 标记。解析失败且上游确实不存在时：交互模式请用户提供需求、指定文件或选择 SOP 变体；`autorun=true` 按 OVERRIDE 规则生成带 `[AUTORUN-SIMULATED]` 标记的最小输入写入 `input/user-input-001.md`。上游输入属于原始材料，仍须经规模判定、需求澄清与用户确认门禁，不得因来自已发布 TR1/TR2 而跳过本阶段的确认门禁。
   - **等待项目地图** —— 原始需求归集完成后等待 Discovery 返回。`sufficient` 时完整读取 `internal/project-context.md`；`partial` 时只采用有稳定来源的事实并保留未验证项；`blocked` 时修复其报告的项目根、配置、权限或写入问题后重新委派。

**⛔ 硬关卡 —— Brief 创建**

原始需求尚未归集，或 `internal/project-context.md` 尚未生成时，不得进入“创建微设简报”。

2. **创建微设简报**

   委派短生命周期隔离 subagent 加载 `cospowers-micro-design:prepare-brief`，传入 `projectRoot`、`stageRoot` 与解析到的上游来源路径（无上游时传 `none`）。

   | 返回 | 主流程动作 |
   |---|---|
   | `completed` | 完整读取 Brief，接收候选锚点摘要和规模判定线索，进入“判定规模与改动类型” |
   | `blocked` | 修复模板、输入、项目地图、路径或权限后重新创建 Brief |

   `completed` 只表示预填完成，不表示 Brief 已充分；此后 Brief 仅由主流程维护。

3. **判定规模与改动类型**

   按 `.cospowers/rules/5-micro-design/rules/scale-boundary.md`（项目根）的三条判据逐项取证并判定，`team-knowledge-context.md` 的历史小改动方案作为判据参考线索；把结论、判据命中情况和证据写入 Brief §2，同时按 Brief §3 判定 `change_type`。判据事实未知时委派只读 Explore 调查真实仓库，不询问用户可自行查证的事实。

   判为 `rejected` 时，向用户展示命中的判据、跨越的模块与接口等具体证据，建议改走 `incremental` SOP，把结论和原因写入账本 `scale_verdict`，返回阶段失败。`autorun=true` 同样判 `rejected` 并返回 `blocked`，理由固定为需求规模超出本阶段职责边界。不得因改动行数少或用户希望加快而放行，不得把本阶段当概要设计使用。

**⛔ 硬关卡 —— 微设适用性**

`scale_verdict` 未唯一判定，或判定为 `rejected` 时，不得进入澄清、不得委派 Plan、不得编写任何设计正文。

4. **澄清并形成 Brief**

   加载 `cospowers-master:grilling`，围绕 `micro-design-brief.md` 开展 grilling，直到 Brief 足以作为 PEV 的稳定输入。

   本次 grilling 必须完成：

   - 为每条纳入本次的需求铸造 `MD-NNN` 并写入 §4.1，绑定改动位置（模块加文件加函数）或接口、数据、流程落点，以及至少一个可执行验证点；
   - 不纳入本次的需求写入 §4.2 排除项或 §4.3 延期项，每项绑定用户明确的决定和原因；
   - 逐项确认 §7 的 DFX 七维：适用时形成结论并绑定锚点，不适用时写明判断依据，不得留空；
   - 确认 §5 涉及模块与文件范围，并显式声明容易被误认在范围内但本次不动的部分；
   - 形成 §6 全局强约束和 §8 验收口径，验收标准须客观可执行；
   - §9 外部过程证据按真实状态记录，不得伪造已通过、评审人或日期。

   已知并精确定位的阶段文件、Brief、原始材料、项目地图、文件或符号可以直接读取；未知位置、能力存在性、跨文件流程、模块比较或开放式证据缺口必须委派只读 Explore。知识库、项目地图和团队知识（`team-knowledge-context.md`）只用于导航；代码只提供事实，不自动定义本次目标。

   每轮先收齐当前 frontier 的事实、用户回答和受影响项，在内存中形成完整修改集，再一次性写回 Brief 并复核锚点、范围与 DFX 结论的一致性。

   grilling 的提问尺度：

   - **直接处理** —— 原始材料或既有用户结论已经明确且无冲突时，直接写入 Brief；能够通过授权来源得到唯一答案的事实，由主流程调查后写入，不询问用户。
   - **必须询问** —— 穷尽材料和必要 Explore 后仍存在多个有效目标，且选择会改变改动范围、改动位置、接口契约、数据归属、DFX 适用性、验收含义或排除决定时，必须向用户提问。
   - **禁止询问** —— 不重复确认已关闭且没有新冲突的结论；不询问能够自行调查的事实；不追问算法实现、类结构、线程模型或部署细节等属于 Execute 职责的内容；不因外部过程证据尚未提供而追问需求语义。
   - **停止条件** —— 全部需求分叉均已处置，每个 target 锚点均有改动位置和可执行验证点，每个排除项与延期项均有用户明确决定和原因，DFX 七维均有结论后停止 grilling，不为追求额外完整度继续发散提问。

5. **展示并确认锚点与改动范围**

   grilling 达到停止条件后，主流程先运行一次 Brief 机械校验：

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/skills/cos-micro-design/scripts/validate-micro-brief.mjs"
   ```

   退出码为 `0` 时，向用户展示紧凑的整体结构：`change_type`、涉及模块与文件范围、全部 `MD-NNN` 及其一句话需求描述与改动位置、排除与延期项、DFX 七维结论摘要。明确提示用户可以按锚点编号请求查看细节，收到请求时只展开指定范围。

   校验未通过时，主流程读取问题清单：结构、编号或引用等确定性问题直接修复；问题涉及尚未关闭的需求选择时，重新进入 grilling。修复后重新运行同一校验，通过前不得向用户提交确认。

   用户确认后，将 Brief 的 `review_status` 置为 `confirmed`。用户提出修改时写回 Brief，仅重新打开受影响的 frontier；完成修改后重新运行机械校验，通过后再次展示并确认。

6. **建立追踪基线**

   按 `.cospowers/rules/5-micro-design/rules/confirmed-scope-contract.md`（项目根）写入 `stageRoot/internal/confirmed-micro-scope.md`：登记 `change_type`、`scale_verdict`、`design_authority_ref`，把 Brief 的全部锚点按 disposition 落账，`target` 条目置为 `brief_confirmed`，排除项置为 `excluded_confirmed`，延期项置为 `deferred_confirmed`，并将 `review_status` 置为 `confirmed`。账本只保存来源、映射和后续落点，不复制 Brief 的结论正文。所有 subagent 只读该账本。

**⛔ 硬关卡 —— PEV 启动**

`micro-design-brief.md` 未 confirmed，`change_type` 未唯一绑定，任一 target 锚点缺少改动位置或可执行验证点，任一排除项与延期项缺少用户明确决定和原因，DFX 七维存在未给结论的维度，或账本 `review_status` 非 `confirmed` 时，不得委派 Plan。客户验证、协作共识、技术评审或预研、法务或质量证明等外部过程证据按真实状态写为 `已提供`、`[待确认：尚未提供]`、`[待确认：尚未开展]` 或 `不适用：原因`，不阻塞 PEV。

## PEV

7. **生成 Plan**

   从 `round=1` 开始委派短生命周期隔离 subagent 加载 `cospowers-micro-design:plan`，每次委派携带 `projectRoot`、`stageRoot` 与当前 `round`。

   | 返回 | 主流程动作 |
   |---|---|
   | `completed` | 读取 `internal/micro-design-plan.md`、其中记录的唯一说明书路径和锚点覆盖摘要，进入“连续编写微型设计说明书” |
   | `needs_user_decision` | 仅在第 1～2 轮接收问题集。主流程向用户展示问题、已查证事实、建议及影响并取得回答，写回 Brief 与账本；锚点集合或改动范围改变时重新取得用户确认，完成后递增 `round` 并重新委派 Plan |
   | `blocked` | 修复路径、配置、模板、权限或工具后以同一轮次重新委派 Plan |

   第 3 轮是收敛轮，不再接收用户补充项。Plan 使用前两轮已经写回 Brief 的结论生成完整计划；剩余非语义写作缺口明确交由 Execute 根据证据保守补齐。Plan 是写作导航，不是需求权威，也不需要用户单独确认。

8. **连续编写微型设计说明书**

   委派长期隔离 subagent 加载 `cospowers-micro-design:execute`，携带 `projectRoot` 与 `stageRoot`。

   | 返回 | 主流程动作 |
   |---|---|
   | `completed` | 读取说明书路径、自检摘要和锚点落点；递增账本 `content_revision`，将 `validation_status` 置为 `stale`，清空 `evaluation_revision`，回填落点并将 target 条目置为 `implemented`，再进入“评估并修复” |
   | `needs_user_decision` | 按 Plan 的同类规则处理：关闭决定并写回 Brief 与账本后重新进入 PEV |
   | `blocked` | 修复输入、模板、路径、权限或工具后重新委派 Execute |

9. **评估并修复**

   从 `round=1` 开始委派短生命周期隔离、只读 subagent 加载 `cospowers-micro-design:evaluator`，每次委派携带 `projectRoot`、`stageRoot`、当前 `round` 和账本当前 `content_revision`。

   | 返回 | 主流程动作 |
   |---|---|
   | `passed` | 报告 `contentRevision` 等于账本当前值时，将 `validation_status` 置为 `verified`、记录 `evaluation_revision`、将 target 条目置为 `verified`，进入“最终评审”；修订号不一致时废弃报告并重新委派 |
   | `failed` | 读取报告中的全部未关闭 findings；先关闭其中的 `user_decision`，再把本轮完整修复集交回原 Execute |
   | `blocked` | 修复评估输入、规则、路径、权限或工具后以同一轮次重新委派 Evaluator |

   - `execute_repair`：Brief 已有唯一答案。主流程不修改 Brief，把完整 findings 交回原 Execute；Execute 扫描同类问题并修复说明书。
   - `user_decision`：Brief 缺少必要语义、内部矛盾或不能唯一决定目标。主流程先核实证据；答案唯一时直接更新 Brief 与账本，仍有多个有效目标时向用户澄清并写回。锚点集合或改动范围改变时重新取得用户确认，再把已关闭的决定和 findings 交回原 Execute。

**🔁 返工与失效规则**

Verify 与修复期间，任何说明书正文修改都必须递增账本 `content_revision`、将 `validation_status` 置为 `stale`、清空 `evaluation_revision`，使旧 Evaluator 结论失效，并使受影响的 target 条目回退到 `implemented`。纯表达性修改同样适用。前两轮修复复用原 Execute，第三轮使用新 Execute；Evaluator 最多执行三轮，第三轮仍失败时停止自动循环，展示剩余 findings、证据和影响，不声称质量门通过。评估修复不重新运行 Plan。Evaluator 通过、决定替换当前 Execute、自动修复轮次耗尽或阶段终止时，主流程向当前长期 Execute 发送 `close` 内部指令。

## 评审与发布

10. **最终评审**

    展示说明书路径、评估等级与分数、锚点覆盖摘要和主要修改，请用户最终确认。

    进入最终评审后，之前的阶段流程结束。用户要求修改时，主流程只澄清本次修改，直接修改正式说明书，展示修改结果并继续等待用户最终确认；不创建 finding，不修改既有 Evaluation，不更新账本修订号，不重新进入 Plan、Execute 或 Verify。用户最终确认后继续“发布确认并报告阶段完成”。

11. **发布确认并报告阶段完成**

    从 Plan 记录的说明书目标路径确认正式产物已落盘：`stageRoot/output/<runId>/微型设计说明书.md` 存在且为普通文件；同时核对账本 `validation_status` 为 `verified`、`evaluation_revision` 与 `content_revision` 一致、用户最终评审已完成。

    报告阶段成功时展示 stageRoot 正式产物路径、锚点覆盖摘要和质量结论，明确返回阶段成功，由主控写入阶段状态并调度下一阶段。不得自行加载下一阶段入口能力，不得代主控推进或写入阶段状态。不经主控直接调用本 Skill 时，只报告产物路径并提示下一步为计划阶段。

**⛔ 硬关卡 —— 阶段完成**

只有账本已 confirmed、Evaluator 已通过、用户已完成最终评审且正式产物已在 `stageRoot/output/` 就位时，才能报告阶段成功。
