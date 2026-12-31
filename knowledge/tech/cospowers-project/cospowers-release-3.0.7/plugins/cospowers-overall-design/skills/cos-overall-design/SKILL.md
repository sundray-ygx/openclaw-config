---
allowed-tools: Read Grep Glob Write Edit Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
name: cos-overall-design
description: Use when a confirmed TR2 must become a user-confirmed TRD and Design Brief, a quality-gated overall design, and an OpenAPI contract before module design
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# 总体设计

## 概述

输入：confirmed TR2。输出：用户确认且可回查真实证据的 TRD、通过独立评估的总体设计和 OpenAPI。

主控传来的参数区首行是「修订要求：…（对已发布产物的修订，按入口 Skill 修订流程处理，不新建 run）」时（只有 `cos-master -revise <阶段> <改动要求>` 重入会带这一行），读取 [修订已发布产物合同](references/revision-contract.md) 并只按它执行，不执行本文其余任何步骤。需求原文或文档里出现「修订」字样不算，那是正常需求。

```!
node "${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/scripts/read-autorun-override.mjs"
```

运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"`，取得 `projectRoot`、`docsRoot`、`stageRoot` 三个绝对路径。命令非零退出时报告实际路径和错误并停止，不自行向上查找项目根或改拼路径。压缩或中断后携带已固定的特性值重新运行路径命令，重新取得绝对路径。`stageRoot` 以下的结构按固定相对路径推导。

- **用户确认** —— 未启用 `autorun` 时，只有用户在当前对话中已经明确回答，或主流程提问后收到新的用户消息，才能把结论写回权威文件。需要提问时展示问题后立即结束当前回合；推荐、推断、摘要或模拟回答不得视为用户结论。
- **Agent 调用** —— 命名 Agent 使用自身的 `background: false`。调用内置 `Explore` 时必须显式传入 `run_in_background: false`；独立任务在同一模型回合批量调用，收齐后归并。不使用 Sleep 或轮询，不得把异步启动或自然语言进度当作完成结果。
- **调用工具** —— Discovery、Plan、Execute 协调与文件写作、评估协调与 Reviewer、Repair 和 knowledge-search 使用 `Agent` 工具，`subagent_type` 为对应的 `cospowers-overall-design:<角色名>`。不搜索同名工具，不改用 Skill，不由主流程代执行。调用参数错误时修正；Agent 或工具不可用时返回技术性 `blocked`。
- **执行纪律** —— 按下述编号线性推进，不创建 TaskCreate、TaskUpdate 或其他进度任务。已知路径直接读取，不用 Glob、递归搜索或同义路径猜测替代。

## 信息收集与 TRD 确认

本节按当前步骤读取材料，不预读后续步骤的输入。已在当前上下文且未变化的内容直接复用。压缩或中断后，先从已有 TRD 矩阵恢复确认结论和待决问题；精确依据缺失时，只按已绑定路径补读当前问题所需的章节、片段或 EV 条目。Read 因文件未变不返回原文时，可用其他只读工具读取同一范围，不扩大为整份文件或整套输入，不重新选择输入版本。

1. **绑定 TR2 并建立项目地图**

   - **绑定 TR2** —— 只扫描 `<docsRoot>/2-system-requirements/output/` 的 `YYYY-MM-DD-*` 子目录（`2-system-requirements` 是 system-requirements 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.system-requirements.outdir` 配了 outdir，取配置值；未配则用默认 `2-system-requirements`），按目录名降序绑定第一个目录。本次执行始终复用该目录，不得改拼目录名、扫描同级或递归搜索工作区寻找替代版本。完整读取 `index.md` 链接的功能性需求和设计任务书；链接不可解析时，仅在该目录按 `ch03-*.md`、`ch07-*.md` 取唯一候选。TRD 初始化可额外读取 `ch02-*.md`。候选、必读章节或链接存在缺失和歧义时，报告实际路径并停止。TR2 中的更早阶段引用不扩张读取权限，未规定的目标语义按“上游未规定”处理。
   - **归集补充材料** —— 用户提供的文件复制到 `stageRoot/input/`，保留文件名，不重复复制、不原位修改；对话中的补充设计材料按原文写入下一个 `input/user-input-NNN.md`，相同原文不重复写入。澄清时读取与本次设计相关的补充材料并与 TR2 核对；明确且无冲突的结论直接承接，影响设计的歧义或冲突纳入澄清。
   - **并发建立导航** —— 直接读取 `<projectRoot>/.cospowers/cospowers.config.json` 的 `knowledgeArchive.url`，不得搜索其他配置文件。在同一模型回合：
     - 始终调用 `cospowers-overall-design:discovery`，只发送“完整执行预加载的 Discovery Skill。”。Discovery 是 `internal/project-context.md` 的唯一写者；主流程等待返回状态、文件路径和覆盖摘要，再完整读取该文件。
     - URL 非空时同时调用 `cospowers-overall-design:knowledge-search`，只发送“完整执行预加载的团队知识检索。”；不得传入 TR2 或设计方向。`completed` 时确认 `internal/team-knowledge-context.md` 已写入，`unavailable` 时跳过。URL 为空或缺失时不调用，也不复用旧文件。

     | Discovery 返回 | 主流程动作 |
     |---|---|
     | `sufficient` | 采用有稳定来源的导航与广度事实 |
     | `partial` | 只采用已验证事实，保留未验证项 |
     | `blocked` | 解除项目根、配置、权限或写入阻塞后重新调用 |

     两份地图都只用于导航，不把项目地图内容复制进 TRD。
   - **初始化 Evidence Registry** —— 运行 `validate-evidence-registry.mjs --init` 创建或复用 `internal/evidence-registry.json`。Discovery 不写 Registry；主流程负责后续条目的登记和校验，源码核实与摘录交 Explore。只登记设计实际使用的仓库现状事实，纯导航定位不登记。

2. **创建、澄清并确认 TRD 与承接基线**

   - **选择 TRD 类型** —— 根据设计任务书选择架构型或特性型。存在多个有效分类且模板不同时，展示依据、推荐和影响，取得用户确认。
   - **初始化输出与 TRD 骨架** —— 首次执行时创建或复用唯一的 `stageRoot/output/YYYY-MM-DD-<project>/`，本次 TRD 固定放在其 `technical-requirements-design/` 子目录。读取 `${CLAUDE_PLUGIN_ROOT}/cospowers.config.json` 的 `templates.trd`，将配置值相对 `projectRoot` 解析为模板目录，并据此创建或读取 `1-技术需求设计.md` 及对应的 `1-1-架构技术需求设计.md` 或 `1-2-特性技术需求设计.md`。日期目录属于整套总体设计输出；不得放在 `technical-requirements-design/` 之下，也不得把 index、ch02～ch07 或 OpenAPI 写到 `stageRoot/output/` 根目录。
     - 初始化只做机械检查点：清除示例但保留结构，记录本次 TR2 目录、稳定来源和确认类型，为全部目标 `REQ-XXX` 建立风险与决策矩阵基础行。
     - 此时只使用已读 TR2 的目标 REQ、类型依据和选定 TRD 模板，完成骨架后再进入澄清；分析方法和 DFX 规则到澄清时读取，Design Brief 模板到建立承接基线时读取。
     - 不得在初始化中填入仓库现状事实、候选方案、推荐、目标结论或章节正文，不把项目地图内容复制进 TRD。
     - 两份 TRD 非空且绑定、类型、REQ 骨架完整后才可继续；在此之前不得开展面向本次 TR2 的仓库事实搜索、定向核实或 Evidence 登记。TRD 本身就是跨回合检查点，不另建预填或状态文件。
   - **读取可选方案初稿** —— TRD 澄清前检查 `<docsRoot>/0-draft-solution/draft-solution-ref.json`（`0-draft-solution` 是 draft-solution 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.draft-solution.outdir` 配了 outdir，取配置值；未配则用默认 `0-draft-solution`）。引用的初稿可读时作为可选参考；目录、引用或初稿不可读时跳过。跳过不阻塞、不新增门禁。Discovery 不读取方案初稿。
   - **澄清设计（grilling）**：理解全部目标 REQ 及其约束，分析并确认满足要求的设计方案，将结论写入 TRD 决策矩阵，供后续补齐 TRD 正文和建立 Brief。只加载一次 `cospowers-master:grill-with-docs`，由其完整加载 `grilling` 与 `domain-modeling`。
     - **澄清记录**：基于全部目标 REQ、TRD 必答项和 [TRD 方案分析方法](../../rules/trd-analysis-method.md)，在 TRD 中建立“REQ 风险、适用性与设计决策矩阵”。矩阵每行记录适用维度与裁剪依据、待确认的系统级决定、确认结论与依据、留给 Plan 的落实细节，以及 TRD 文件路径和章节锚点。同时维护待澄清问题（frontier）和证据目标清单，不另建设计树或检查表。
     - **澄清内容与原则**
       - **REQ 理解与设计**：逐项理解 REQ 的目标、边界和验收要求，分析需要完成的设计；已有明确要求直接承接，影响设计的歧义、冲突或缺口纳入原 frontier。
       - **承接上游 DFX 要求**：读取已绑定 TR2 第四章“非功能性需求 DFX”（`ch04-*.md`），结合功能性需求和设计任务书，提取与本次 REQ 相关的要求；其中引用同一 TR2 的其他章节时，按引用位置补读。按原有澄清流程确定满足要求的设计方案，并写入 TRD 和 Brief，保留指标、单位和验收口径；已有结论直接承接，未决方案或要求调整进入原 frontier。通用 DFX 规则不替代上游要求。
       - **DFX 参考**：读取 `${CLAUDE_PLUGIN_ROOT}/cospowers.config.json` 的 `rules.dfx`，相对 `projectRoot` 定位规则目录。可读时参考与本次 REQ 相关的设计期条目，不可读时跳过。无需逐条处置规则；实际形成的设计目标和约束写入 TRD，与既有权威冲突的问题加入 frontier。
       - **接口契约**：澄清接口前，从同一配置的 `rules.business` 定位 `projectRoot` 下的规则目录，按当前问题读取 `API开发规范.md`、`OpenAPI文档规范.md`、`错误码规范.md` 的相关条目；条目引用模板时，按 `templates.openapi` 定位并读取对应片段。一起核对路径与资源命名、字段命名、响应包络、错误码、HTTP 状态和请求/响应头，不只确认其中一项。既有要求与规范一致时直接承接；存在冲突时按同一接口设计问题展示差异和影响，确认后写入原矩阵与 TRD。保留偏离时记录规则条目、理由和允许例外的依据；没有例外依据时说明仍有 V 不通过的风险，不把用户确认写成规范豁免。不扫描整个规则目录，也不逐条执行 V 检查。
       - **升级、交付与资源边界**：结合本次变更明确发布方式、新旧版本混跑与回滚边界、是否涉及托管云等交付形态，以及性能目标和资源约束。已有结论直接承接；沿用既有方式或本次不涉及时记录依据，不重复提问。确需新增或改变的系统级决定进入原 frontier，按既有风险与依赖顺序确认；不默认采用灰度发布，不为每个逻辑模块新增独立指标，也不由 E 决定是否上云或填写资源上限。确认后的结论与适用边界纳入 TRD 和 Brief，具体写作与验证步骤交给 P/E。
       - **方案初稿参考**：有可读初稿时，按需参考方案方向、取舍和风险。初稿不覆盖 TR2 的需求语义；采纳内容写入 TRD 或 Design Brief，P/E/V 不再读取初稿。
       - **风险分级**：每条 REQ 只分析实际受影响的端点、事件、消息、流程、状态、数据对象、模块或部署单元。`L1` 直接落实；`L2` 分析受影响维度；`L3` 完成挑战者、适用 DFX、异常恢复和风险分析。
       - **强制 L3**：涉及鉴权或安全、敏感数据、外部或跨系统契约、不可逆迁移或数据变更、兼容承诺、模块职责或数据主归属、部署拓扑或容灾或高可用、量化性能容量 SLA，以及未知风险。新证据可升级风险；降低强制等级须有证据并经用户确认。
       - **Plan 边界**：模块协作、数据归属、流程、接口契约、部署语义及其他目标选择，必须在 TRD 中确定。Plan 只规划正式章节、OpenAPI、测试设计和依赖顺序；代码文件、符号和测试文件仅作可选导航，不要求探索完整实现链路。
     - **澄清方法**
       - **按问题推进**：分析当前问题，先复用已有要求、结论和 EV；有事实缺口时按下述规则核实，再回到同一问题分析方案并按需确认。结论写回矩阵后继续下一个问题，直到 frontier 清空；事实核实不是独立阶段，不重新启动 grilling。
       - **核实设计事实（有事实缺口时执行）**
         - **准备与复用**：首次核实前完整读取 [Evidence Registry 合同](references/evidence-registry.md)。只列当前设计问题及其前置条件需要的事实，按机制去重，不提前调查整套设计。先复用已有 EV；摘要不足时按已知 ID 读取完整条目，当前上下文已有的内容直接复用，只探索仍未覆盖的缺口。
         - **派发 Explore**：主流程按依赖和固定顺序，每批最多并发 5 个 `subagent_type="Explore"`，显式传入 `run_in_background: false`。每个任务写明问题、必要背景及相关 EV、关联 REQ、risk、可读范围和停止条件，并附合同的 `facts` / `unverified` JSON 格式与精简输出要求。不附完整 TR2、TRD、Brief 或项目地图；只查一个行为及必要边界，不要求完整语义、全部字段或所有调用链。证据足够或限定范围查完即返回已核实事实条目与未解决缺口。
         - **采用与登记**：收齐一批后按目标处理 `facts`。主流程只决定采用或复用：已有同一事实和来源时复用原 ID、合并关联 REQ；其余采用条目只补 `id`、`verifiedPhase: "trd"` 和 `source.digest: "pending"`，其他字段原样写入。不重新改写 claim 或摘录，不为减少条目数重组事实。发现明显矛盾或条目不完整时按合同退回 Explore，先保存其他可用条目，落盘后继续下一批。
         - **统一校验**：本次核实的全部目标处理并落盘后，按合同统一刷新新增或修改条目的 digest，再用全部已登记 ID 执行 `--require-ids`，不逐批校验。只修复报错条目，保留已通过结果；校验通过后才使用 EV 继续设计。未核实事实不能关闭依赖它的决定；范围不足或无法证实时回到澄清，工具、写入或校验无法恢复时报告技术性 `blocked`。
         - **上下文与恢复**：将有效 EV ID、必要事实和未解决问题写入原矩阵；后续只保留这些信息，不反复读取完整 Explore 返回。压缩或中断后按矩阵与 Registry 恢复，细节按 ID 定向读取；pending 条目纳入本次统一校验，未登记条目丢失时只补对应目标。Explore 返回截断或缺字段时按合同补查，不重跑已完成目标，不增加事实交接或进度文件。
         - **职责边界**：主流程只登记设计采用的仓库事实，不自行从源码或历史日志摘录；核实与摘录修复均交 Explore。用户决定、目标方案、模板、规则和未采用线索不登记。EV 校验通过后才在 TRD 引用；事实差异不自动成为新设计目标。不重跑 Discovery，不全量深挖 REQ，不追溯更早阶段。
       - **确认并记录当前问题**
         - **衔接事实**：核实事实后，将有效 EV ID 和必要事实摘要批量写入对应矩阵行的“已确认结论、处置与依据”列，标明“已核实事实”，不复制 Explore 报告或 excerpt。未确认方案留在“Plan 前必须关闭的系统级决定”列，不因事实已核实而视为方案已确认。从矩阵未关闭问题继续原 frontier；不重新加载或执行 grill-with-docs，不重建矩阵或重做广度证据收集，缺失上下文按本节读取规则恢复。TR2 和用户已有结论作为既有权威；新增系统级结论须经用户确认。
         - **确认方案**：未启用 `autorun` 时，展示约束、排除项、理由和推荐，再取得用户确认。只有一个合规候选也须确认；多个候选效果等价时仍由用户选择。无需用户确认的细节排除出系统级决定，或明确交给 Plan，不得静默写入权威。
         - **组织提问**：存在后续问题依赖当前答案，或涉及 `L3`/强制高风险决定时，每回合只问 frontier 中优先级最高的一项。相互独立的 `L1/L2` 问题每批问 3～5 项；普通枚举、默认值和文案用表格批量确认。风险和依赖优先，不为凑批次合并问题。不使用 AskUserQuestion，展示问题后结束回合。
         - **回写回答**：收到用户消息后，按当前问题定位受影响的全部分支和 REQ，一次批量更新矩阵，只写已核实事实和已确认结论，保留已有事实依据。只检查受影响行的结构和答案是否已写入，再从矩阵继续下一个未关闭问题；未回答项保留在 frontier，不自行补全。不按 REQ 逐次修改、不提前扩写章节正文，也不重新分析已确认结论；出现新矛盾或缺少精确依据时才定向补读。

   - **澄清完成：整理 TRD 与 Brief**
     - **补齐正文**：frontier 清空后，按矩阵一次性补齐其余 TRD 正文，回填文件路径和章节锚点，清理残留内容，校验 Evidence 引用和 TRD 就绪状态。缺失的过程材料如实记录，不专门追问或伪造，由 V 判断其适用性。
     - **完成条件**：矩阵覆盖全部目标 REQ 和实际设计对象，风险等级有依据，全部适用的系统级决定均有明确结论和 TRD 落点。“按总体设计落定”“后续确定”“模块设计决定”或未限定的“A 或 B”不算关闭。不另建 `CONTEXT.md`、ADR、独立设计树或其他旁路产物。
     - **核验 TRD** —— 清理示例、`REQ-XXX`、`xxx/XXX`、占位内容和必填空项；禁止残留 `[待确认]`。核对字段数量、枚举、默认值、公式、成功/错误 envelope 和状态语义。确定性表达错误直接修复；设计语义、风险或适用性变化时恢复设计决策门。运行 `validate-evidence-registry.mjs --refs-dir <本次 TRD 目录>`，验证 EV 引用。 引用笔误直接修正；EV 缺失或 stale 时按“核实设计事实”调用 Explore 修复，不由主流程重摘原文。
     - **建立 REQ 承接基线** —— 从 `${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/templates/design-brief-template.md` 创建或复用 `stageRoot/internal/design-brief.md`。§1 枚举全部目标 `REQ-XXX`，写入自包含需求设计义务、TRD 处置摘要和精确落点；§2 只记录风险矩阵的确认修订和覆盖范围，不新增语义。Design Brief 确认后成为 PEV 的前向需求权威；正文不得出现字面 `TR1`、`TR2`、上游章节名、目录或转引。
     - **校验并整体确认** —— 运行：

       ```bash
       node "${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/scripts/validate-design-brief.mjs" --tr2 <本次绑定的具体TR2目录> --trd <本次架构型或特性型TRD文件>
       ```

       机械问题直接修复，系统级语义未关闭时恢复设计决策门。校验通过后展示风险、裁剪、方案、DFX、剩余风险和 REQ 承接摘要，取得整套确认；将 Design Brief 的 `review_status` 置为精确值 `confirmed`，更新 §2 与 §4。§2 的覆盖列逐个枚举全部 `REQ-XXX`，状态只写 `confirmed`；随后以相同 `--tr2`、`--trd` 参数重跑校验。

**⛔ 硬关卡 —— Plan 启动**

TRD 与 Design Brief 未整体确认，Brief 不存在、校验失败或未绑定全部目标 REQ，TRD 仍有示例、占位、必填空项、内部矛盾，或任一文件仍含设计语义 `[待确认]` 时，不得委派首轮 Plan。过程信息如实记录为未提供、尚未开展或尚未评审，不因状态本身阻塞。

## Plan 与权威回退

3. **完整分析并生成 Plan**

   启动 PEV 前读取 [PEV 修订合同](references/pev-revision-contract.md)。主流程只处理 `passed | revision_required | blocked`；修订项按 `owner` 路由，不再识别其他 gap 或 decision 状态。

   - **绑定 Plan 路径** —— 只读取 `${CLAUDE_PLUGIN_ROOT}/cospowers.config.json`，不得搜索其他配置文件。解析并校验：
     - `planPath = stageRoot/internal/overall-design-plan.md`
     - `overallDesignTemplatePath = ${projectRoot}/<templates.overall-design>`
     - `openapiTemplatePath = ${projectRoot}/<templates.openapi>`
     - `authoringRulesPath = ${projectRoot}/<rules.authoring>`
     - `projectContextPath`、`briefPath`、`registryPath` 分别为 `stageRoot/internal/` 下的对应文件。
     - `outputDir` 唯一绑定为当前 confirmed `trdPath` 所在 `technical-requirements-design/` 的直接父目录，即本次 `stageRoot/output/YYYY-MM-DD-<project>/`；`trdPath` 与 TRD 总览必须直接位于其 `technical-requirements-design/` 下，不允许再嵌套日期目录。

     除首次尚未创建的 `planPath` 外，输入文件必须可读；`planPath` 的父目录必须可写。`outputDir` 必须位于 `stageRoot/output/` 并包含当前 TRD；失败时技术性 `blocked`。不得使用 Glob、`ls`、递归搜索、同义路径猜测或其他目录兜底。
   - **调用 Plan** —— 从 `round=1` 开始，前台调用 `cospowers-overall-design:plan`。传入上述已绑定绝对路径（包含固定 `planPath`）、当前 `round`、`changedAuthorityRefs` 和待 Plan 修订的 `revisionItems`；无增量时两个列表传空。任何 round 的同轮重跑都必须携带本轮实际变化，不得只在 `round>=2` 时传递。

     Plan 返回 `passed | revision_required` 时，同时返回 `changedPlanItemIds`、含必要下游的 `invalidatedPlanItemIds` 和 `revisionItems`；主流程按下表处理。

     | 返回 | 主流程动作 |
     |---|---|
     | `passed` | Plan 已通过自身确定性校验；更新 Brief §3，完成下述检查点失效后进入 Execute |
     | `revision_required` | Plan 已通过自身确定性校验；更新 Brief §3 后按 `revisionItems.owner` 关闭问题，不运行 `invalidate` 或 Execute |
     | `blocked` | 修复路径、权限、工具或输入条件，同一轮最多重试一次；再次失败时停止 |
     | 返回不完整或没有合法最终状态 | 携带原绑定、round、增量信息和失败原因，新建一次 P 调用；要求从已有 `building` Plan 继续，有检查点就续写，没有检查点才从骨架开始（仍遵守 round 门槛）。已有完整 Plan 则复用并完成自检与返回；新调用仍失败则报告 `blocked`，不反复自动重试 |
     Plan 技术恢复统一使用新实例，同一轮最多重试一次；不得用 `SendMessage`、resume 或恢复旧实例。文件存在不代表 Plan 已通过，必须取得合法最终结果。
     重试沿用 Plan 的定向读取与 WU 续写规则，不追加完整重读 Brief、TRD 或其他输入的要求。
   - **接收 Plan 结果** —— 主流程将 `passed | revision_required` 写入 Brief §3，分别记录文件状态 `valid | revision_required`，并更新 round、修订项与 `changedAuthorityRefs`，不改变设计语义。“失效规划项”合并本次 `invalidatedPlanItemIds` 与尚未处理的历史范围并去重，“结论”注明待处理；同轮重跑、跨轮修订或技术恢复都不得只保留最后一次返回的范围。
   - **失效 Execute 检查点** —— 仅在 P 返回 `passed`、Plan 为 `status: valid` 且修订项全部关闭后执行。读取 Brief §3 尚未处理的累计失效范围；已有 `internal/execute-progress.json` 且范围非空时，将该范围作为 `--points` 运行：

     ```bash
     node "${CLAUDE_PLUGIN_ROOT}/skills/execute-overall-design/scripts/manage-execute-progress.mjs" invalidate --points <Brief中累计待处理的失效规划项> --plan <Plan绝对路径> --trd <trdPath> --brief <briefPath> --registry <registryPath> --output <outputDir>
     ```

     命令成功后，在 Brief §3 的“结论”中将对应范围标为已处理，再进入 Execute；未列出的 completed point 保持不变。命令失败时保留待处理范围，按技术阻塞处理，不进入 Execute。检查点不存在或范围为空时跳过命令，在“结论”中记录无需失效，再进入 Execute。后续累计不再包含已处理或无需失效的记录。
   - **关闭 Plan 修订项** —— `owner: main` 由主流程处理：仓库事实缺口按“核实设计事实”调用 Explore 并登记；需要设计结论时更新并确认 TRD/Brief。只补充证据时在同一 Plan round 重跑 P；设计语义变化时按 Plan round 门槛递增。Execute 产生的 `owner: plan` 项交新的 P 在同一 round 增量修正；Plan 自检的机械错误由原 Plan 在返回前自行关闭。
   - **统一 Plan round 门槛** —— 只有主流程更新设计语义、V 要求更新权威或终审修改设计语义时，才在当前 Plan round 小于 4 时递增。Plan round 已为 4 时停止自动恢复，不调用 round 5；Plan 自身修正和技术性 `blocked` 使用同一 round。

**⛔ 硬关卡 —— Execute 启动**

TRD/Brief 未确认或冲突，Brief 未通过校验或未覆盖全部目标 REQ，Plan 未返回 `passed`、Plan 文件未处于 `status: valid`、Revision Items 非空，或矩阵决定没有唯一结论时，不得委派 Execute；用户要求跳过也不能覆盖本关卡。Execute 信任 Plan 已完成自身确定性校验，不重复运行该脚本。

## Execute 与评估

4. **并发编写总体设计与 OpenAPI**

   - **调用总 E** —— 通过 `Agent` 工具前台调用 `subagent_type="cospowers-overall-design:execute-coordinator"`，传入 `projectRoot`、`planPath`、`trdPath`、`briefPath`、`registryPath`、`outputDir` 六个绝对路径。总 E 运行进度脚本，按依赖最多并发 8 个文件级 Execute，记录成功项、局部重试并完成整体写作检查点。主流程不读取或转传 point、WU 和正文，不直接派发 author Execute；局部失效仍由主流程在 Plan 通过后执行。

     | 总 E 返回 | 主流程动作 |
     |---|---|
     | `passed` | 进入下述产物校验，不视为总设评估通过 |
     | `revision_required` | 保留全部原修订项及 advisory；`owner: plan` 进入增量 Plan，`owner: main` 修正调用、核实事实或更新并确认 TRD/Brief；全部关闭后以原绑定重新调用总 E，复用成功检查点 |
     | `blocked` | 保留随附修订项，展示具体技术条件和已用尽的重试，停止当前执行；条件修复且修订项关闭后才重新调用，不通过新建总 E 重置已报告耗尽的 point 重试 |
     | 返回不完整或没有合法最终状态 | 携带六个原路径和已知错误，新调用总 E 一次，从落盘检查点继续；仍失败则停止，不恢复旧实例、不由主流程接管文件写作 |

     总 E 返回须含 `status`、`progressPath`、`revisionItems`、`advisories`、`details`；`passed` 的修订项为空、进度路径非空，`revision_required` 的修订项非空且 owner 只能为 `plan` 或 `main`。缺字段或合同无效按返回不完整处理。已明确报告重试耗尽的 point 不走返回不完整分支。
   - **校验产物** —— 总 E 返回 `passed` 后运行 `validate-overall-design-output.mjs --brief <briefPath> --output <outputDir>`。

     `passed` 时进入评估；`revision_required` 时先关闭全部 `owner: main` finding，权威稳定后按下文“Repair 调用准备”，把脚本返回的完整 `owner: execute` findings 原样交统一 Repair；`blocked` 时修复报告的路径、权限或输入条件后重跑校验一次，再次 `blocked` 时停止。
     Repair 返回 `passed` 后重跑校验一次；仍为 `revision_required` 时停止。Repair 返回 `revision_required` 时按 `revisionItems.owner` 进入相应修订路径；返回 `blocked` 时修复技术条件并新调用 Repair 一次，再次失败时停止。主流程不得从 `code + message` 自行补造 finding 字段。

5. **评估并修复**

   - **调用总 V** —— 首轮使用 evaluation `round=1`。通过 `Agent` 工具前台调用 `subagent_type="cospowers-overall-design:evaluation-coordinator"`，传入 `projectRoot`、`round`、`trdPath`、`outputDir`。总 V 负责本轮准备、固定 8 分区 Reviewer 的派发与局部重试、聚合和评分脚本；不修复设计，不增加轮次。主流程不读取工作清单或中间结果，不直接调度 Reviewer。

     每轮仍只评估 2.0 原版范围：动态扫描原版总体设计、模块、国际化、Never Again、API、错误码、安全和性能规则，执行 12 项 `SYS-*` 检查与 `R1`～`R3` 三条红线。不增加 PRE、SEM、Evidence、Registry 或上游一致性检查。Reviewer 不读取 TR2、Design Brief、Plan、Registry 或源码。
   - **接收评估结果** —— 总 V 返回 `status`、`round`、`reportPath`、`summary`、`details`。`passed` 和 `revision_required` 必须来自本次 finalize 的 `reportStatus`；主流程读取本次返回的 `reportPath` 指向的本轮最终报告，用于展示结论、按 owner 处理问题和原样传递完整 findings；不使用历史报告补齐。报告不可读、round 与本轮不符或报告状态与返回不一致时，按技术性 `blocked` 处理。

     | 总 V 返回 | 主流程动作 |
     |---|---|
     | `passed` | 总分 ≥90 且没有 Critical；保留剩余 Error 和建议，不自动修复，按下文收尾并提示进入模块设计 |
     | `revision_required` | 按全部阻塞 finding 的 `owner` 关闭后启动下一轮完整覆盖评估 |
     | `blocked` | 停止当前评估；修复报告的配置、路径、权限或合同问题后，携带原绑定和精确错误以同一轮重新调用总 V，不绕过已报告耗尽的重试 |
     | 返回不完整、缺字段或没有合法最终状态 | 携带原绑定和已知错误，新调用总 V 一次，复用逐项结果；仍失败则停止，不恢复旧实例、不由主流程代评 |
   - **处理 findings**：仅在 `revision_required` 时自动执行下述分流；`passed` 时直接收尾。低于 90 分但只有非阻塞建议时，报告未通过及扣分原因，等待用户决定，不派发空 Repair 或无变更复评。
      - `owner: main`：先处理全部主流程问题。需要事实或外部证据时按问题建议补齐；需要设计结论时更新并确认 TRD/Brief，再进入增量 Plan。外部材料仍执行 [External evidence 闭环合同](references/external-evidence.md)，不进入 Registry，也不自动成为设计权威。
      - `owner: execute`：只在主流程问题关闭且权威稳定后，把本轮全部阻塞性 execute findings、`planPath`、`trdPath`、`briefPath`、`registryPath` 和 `outputDir` 一次交给前台命名 agent `cospowers-overall-design:repair`。Repair 依据 Plan 完成候选文件映射、单文件分组、最多 8 路并发 Execute、局部重试与按需 index 同步；主流程不读取正文、不拆组，也不直接调用 `mode=repair` Execute。

        **Repair 调用准备**：原样传入完整 findings，包括已有的 `ruleRefs`；不从 `evidence` 提取路径，不附加规则正文。规则型评审结果缺少 `ruleRefs` 时，携带精确错误交总 V 按结果合同恢复，取得合法报告后再派发；无法定位待修工作单时按技术阻塞处理，不交 Plan 或 Repair 查找。脚本检查或用户修改没有规则文件依据时无需补规则引用。

       | Repair 返回 | 主流程动作 |
       |---|---|
       | `passed` | 确认全部 finding 已有处置，递增 evaluation round |
       | `revision_required` | 按 `revisionItems.owner` 关闭问题；已通过的单文件组不重跑 |
       | `blocked` | 修复路径、权限、工具或调用合同后新调用 Repair 一次；再次失败时停止 |

     - 非阻塞 finding 只作为 advisory 保留在评估报告中，不要求用户逐项决定，也不主动发起 Repair；用户明确要求修改时再处理。
   - **控制轮次** —— repair 完成后递增 evaluation round，只调用输入变化的分区。修订项由对应 owner 关闭；技术性 `blocked` 同组重试一次。最多执行三轮设计质量评估；只有第三轮仅剩外部证据问题时允许第 4 轮证据闭环复评。其后仍需修订则停止自动循环。技术性重试不消耗轮次。

## 评审与收尾

6. **告知结果并提示进入模块设计**

   - 评估通过后，简要展示最终分数、等级、无 Critical、剩余 Error 数量及总体设计 index、OpenAPI、评估报告入口，并提示“总体设计已通过评估，可以进入模块设计”。不展开中间产物清单、历轮评分或长篇设计摘要，不再要求用户确认评估结果或选择是否修复剩余问题。

   进入评审与收尾后，之前的阶段流程结束。用户明确提出修改时，主流程只澄清本次修改，直接修改正式总体设计产物，展示修改结果并继续等待用户指令；不创建 finding，不修改既有 Evaluation，不重新进入 Plan、Execute 或 Evaluation。

**⛔ 硬关卡 —— 阶段完成**

TRD 与 Design Brief 已确认、Plan 为 `status: valid` 且无失效项、完整覆盖评估通过后，总体设计阶段完成。用户要求继续时，加载 `cospowers-module-design:cos-module-design` 进入模块设计；已有自动继续指令时按该指令执行，不为非阻塞建议新增确认关卡。
