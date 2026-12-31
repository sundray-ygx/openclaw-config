---
name: cos-system-requirement
description: Use when a confirmed TR1, requirement document, or inline requirement must become a complete, independently evaluated TR2 system-requirements specification
allowed-tools: Read Grep Glob Write Edit Bash(node *) AskUserQuestion Skill(cospowers-master:grill-with-docs) Skill(cospowers-master:grilling) Skill(cospowers-master:domain-modeling) Agent(Explore) Agent(cospowers-system-requirements:knowledge-search) Agent(cospowers-system-requirements:plan) Agent(cospowers-system-requirements:writer) Agent(cospowers-system-requirements:integrator) Agent(cospowers-system-requirements:evaluator)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# 系统需求分析

## 目标与初始化

把本轮唯一需求输入深化为符合当前系统需求模板的多文件 TR2，通过完整质量评估后发布。模板决定内容结构和命名，流程不使用预置章节清单。

```!
node "${CLAUDE_SKILL_DIR}/scripts/read-autorun-override.mjs"
```

上方运行模式已在 Skill 加载时注入，直接按注入结果执行，无需查找或再次运行该脚本。若结果为 `autorun 配置阻塞`，立即返回 `blocked`。

你是本阶段唯一可以按运行模式与用户交互的执行者。交互模式下，需求对齐直接加载并执行 `cospowers-master:grill-with-docs`，不另启 Agent；该 Skill 会完整加载 `grilling` 与 `domain-modeling`。其他被调度 Agent 不与用户交互，只返回状态、路径、计数、必要摘要或待决项。

开始时，运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"`，取得 `projectRoot`、`docsRoot`、`stageRoot` 三个绝对路径。命令非零退出时报告实际路径和错误并停止，不自行向上查找项目根或改拼路径。压缩或中断后携带已固定的特性值重新运行路径命令，重新取得绝对路径。`stageRoot` 以下的结构按固定相对路径推导。

然后确定本次 `runId`：

- 恢复已有 run：使用调用方明确指定的绝对 `runRoot` 或 `runId`，即使跨天也不改名；Context 已存在时沿用其中的输入和固定路径。
- 创建新 run：使用 `YYYY-MM-DD-<project>-NN`。日期取本次运行首次启动日期。`<project>` 使用目标仓库的项目标识，只包含英文字母、数字、点、下划线和连字符，并以英文字母或数字开头。`NN` 是 `01`～`99` 的两位十进制序号；从 `01` 开始选择 internal 和 output 目录都不存在的最小序号，序号耗尽时返回 `blocked`。

确定 `runId` 后，一次性绑定以下绝对路径，后续不再按当前工作目录重新解析：

- `runRoot=<stageRoot>/internal/<runId>`；
- `contextPath=<runRoot>/requirements-context.md`、`planPath=<runRoot>/plan.md`、`evaluationPath=<runRoot>/system-requirement-evaluation.md`；
- `writersRoot=<runRoot>/writers`、`candidateRoot=<runRoot>/candidate`、`reviewsRoot=<runRoot>/reviews`；
- `outputRoot=<stageRoot>/output/<runId>`。

同时绑定唯一绝对 `templatePath`。恢复时沿用已有 Context 中的模板；新运行使用用户指定模板，未指定时使用 `<projectRoot>/.cospowers/templates/2-system-requirements/system-requirement-template.md`。项目侧模板缺失、不可读、为空或无法识别文档主体和内容边界时返回 `blocked`。Context 落盘后，本 run 不切换模板；模板更新从下一次运行生效。

本轮机械检查、质量规则和评审分片固定从 `<projectRoot>/.cospowers/rules/2-system-requirements/` 读取，对应文件为 `mechanical-checks.md`、`quality-rules.json` 和 `review-partitions.json`。三者必须存在、可读且非空；任一文件不可用时返回 `blocked`，不搜索或回退到其他副本。

恢复时，先核对已有 Context 中的 `runId` 和固定路径；与上述绑定不一致时返回 `blocked`，保留现场。

创建 `<stageRoot>/input/`、`<stageRoot>/output/`、`writersRoot`、`candidateRoot` 和 `reviewsRoot`，发布前不创建 `outputRoot`。已有运行文件按原路径保留；目录创建后不再重命名。

不扫描或猜测“最新运行”，不覆盖、迁移或混用其他 run 的文件。所有脚本使用上述绑定的绝对路径，不通过切换工作目录重新解析。

目录就绪后运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-progress.mjs" <runRoot>`，初始化或读取本 run 的进度。用户明确要求只预览时追加 `--preview`；之后明确允许发布时才用 `--publish` 解除该限制。

根据返回的 `nextAction` 继续：新运行返回 `context`，进入下面的 Discovery；恢复运行按 [Execute 协议的中断恢复](references/execute-protocol.md#中断恢复) 进入对应步骤。进度 JSON 由脚本维护，无需读取源码或手工编辑。

你负责本阶段的初始化、Discovery 调度、需求对齐、检查、状态路由和发布。Discovery 直接调用 `Explore`；Plan、Writer、Integrator 和 Evaluator 始终通过对应的命名 Agent 执行，每个 Agent 都预加载与其职责对应的 Skill。

本 Skill 派发的每一个 Agent（Explore、knowledge-search、Plan、Writer、Integrator、Evaluator）都必须显式传 `run_in_background=false`；`run_in_background=false` 为必填参数，不得省略。同一批可并行的任务在同一轮工具调用中同时发出，收齐全部结果后再校验和推进。工具返回的不是该任务的完成消息——异步启动、后台恢复、以 `<analysis>` 开头的压缩摘要、`blocked` 或任何过程性文本——一律视为该实例失败：不用 `SendMessage` 续跑、不用 `TaskStop` 后继续等待、不用 `sleep` 或反复列目录轮询文件。失败的 Reviewer 按 Verify 协议的 incomplete 路径重派同一分片的剩余规则；其他角色重派同一任务的新实例。调度方自己不得写入或改写任何评审文件、候选或正式报告。

## Discovery、需求对齐与 Context

先确定本轮唯一 `requirementInput`。它可以是当前调用明确传入的 confirmed TR1、用户指定的需求文档，或用户在初始指令中给出的一句话或一段需求。标准 TR1 只是其中一种输入形式，本阶段不查询、验证或重新执行上游流程。

- 恢复已有 run 时，沿用 Context 已绑定的 `requirementInput`，不重新选择或改写输入；用户新增的目标说明作为当前决定写回 Context。
- 输入已经是可读文件时，直接绑定该文件的绝对路径，不修改原件；其他材料作为补充。
- 只有内联需求文字而没有输入文件时，把用户提供的需求原文写入 `<stageRoot>/input/<runId>-requirement-input.md`，不做归纳、扩写或预先生成 TR1，并将其绝对路径作为 `requirementInput`。
- 同时存在需求文件和补充说明时，以用户明确指定的文件为 `requirementInput`，补充说明写入 Context；不能唯一确定主输入且选择会改变目标时，按运行模式关闭该决定。
- 完全没有可识别的需求目标时，交互模式通过 `AskUserQuestion` 请求最小目标输入；无人值守模式返回 `blocked` 和恢复条件，不凭空创造产品目标。

输入检查只确认 `requirementInput` 非空、可读且项目仓库可探索，不要求它具备 TR1 结构或已经覆盖角色、场景、范围、DFX 和验收。Context 的 `requirementInput` 记录本轮实际读取文件的绝对路径。

首次绑定输入后，先在 `contextPath` 保存运行信息和已绑定路径；此时 Context 尚未通过可写作检查。后续探索和需求对齐继续更新同一文件，使中断后仍能找到原输入。

到达 Discovery 时读取 [Discovery 协议](references/discovery-protocol.md)和[上下文合同](references/context-contract.md)，再读取 `<projectRoot>/.cospowers/cospowers.config.json` 的 `knowledgeArchive.url`。团队知识只用于查找需求对齐和 DFX 所需的参考依据，不直接定义目标：

- URL 非空：调用命名 Agent `cospowers-system-requirements:knowledge-search`（`run_in_background=false`），只传绝对 `projectRoot`、`runRoot` 和“执行团队知识检索。”，不传需求正文。返回 `completed` 时确认 `<runRoot>/team-knowledge-context.md` 已写入；返回 `unavailable` 时跳过团队知识步骤。
- URL 为空或缺失：不调用 knowledge-search，也不读取或复用已有的 `<runRoot>/team-knowledge-context.md`。

1. 按 Discovery 协议先形成需求材料内容地图，再据此通过 `Agent` 工具调度目标仓库只读的 `Explore`（每次调用显式传 `run_in_background=false`）。仓库探索按独立问题域并行建立必要广度，合并结果后只对可写作检查所需的高价值证据缺口定向补查。
2. 进入需求对齐时合并内容地图和仓库 Explore 结果，并审计用户与角色、场景、范围、规则、异常、优先级、DFX、验收和参考材料采纳边界：
   - `<docsRoot>/0-draft-solution/`（`0-draft-solution` 是 draft-solution 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.draft-solution.outdir` 配了 outdir，取配置值；未配则用默认 `0-draft-solution`）不存在，或 `draft-solution-ref.json` 指向的方案初稿不可读时直接跳过，不记录缺口、不阻塞。文件可读时，仅在本步骤参考其中的方案方向、取舍、风险和后置事项；Discovery、Explore、Plan、Writer、Integrator 和 Evaluator 均不读取方案初稿。
   - 根据本次业务和当前模板确定适用的 DFX 要求，按上下文合同核对目标及适用条件。按需读取 `<runRoot>/team-knowledge-context.md`，将平台约束作为候选基线；尚未确定的目标或基线采纳决定进入 frontier，已有明确目标直接采用。
   - 方案初稿中与需求主输入一致的内容可作为候选理解；冲突或新增目标进入 frontier，实际采纳内容写入 Context。
   - `requirementInput` 已明确给出唯一结论的目标无需再次决定。仍需推断、默认或取舍且会改变需求语义的内容进入 frontier；仓库中可以查清的事实由你调度 Explore 调查，不转交用户决定。
3. 按运行模式完成需求对齐：
   - `autorun=false`（`runMode=interactive`）：加载并完整执行 `cospowers-master:grill-with-docs`。按该 Skill 的设计树、frontier、分轮提问和领域语义检查完成需求对齐，不另行执行 `grilling`、`domain-modeling` 或建立第二套设计树。
     - 使用 `AskUserQuestion` 提交该 Skill 根据 frontier 形成的问题，不改用普通正文提问。受工具单次容量限制时只拆分提交，不改变问题之间的依赖顺序。
     - 对缺失的 DFX 目标，先用业务语言解释指标影响，再结合使用场景、业务规模和已有基线给出建议及依据，请用户确认。用户不熟悉指标时，先问清可接受的等待、故障或数据损失等业务边界，再形成可验证的目标。
     - 第一批问题输出前创建或更新 `contextPath`，写入运行信息、已知目标、探索 Evidence、冲突、风险、技术未知、需求语义审计和当前 frontier。每次 frontier 或用户答案变化后立即更新。
   - `autorun=true`（`runMode=autorun`）：不加载 `cospowers-master:grill-with-docs`、`grilling` 或 `domain-modeling`。按已注入的无人值守覆盖规则代理关闭目标分叉，把决定及依据写回 Context，并且不输出问题、不请求确认或等待回复。
4. frontier 关闭后，按上下文合同检查可写作性。如果 Writer 仍需猜测目标，则补充探索或关闭相关决定；仍无法明确目标时返回 `blocked`。不改变目标语义的技术未知按上下文合同记录，留待后续设计核实。
5. 可写作检查通过后，按运行模式完成门禁：
   - 交互模式展示目标、范围、规则、异常、DFX 目标及适用条件、验收和剩余未知的紧凑摘要，由已加载的 `grill-with-docs` 取得用户对共享理解的确认，再写入 `grillResult: user_confirmed`。
   - 无人值守模式完成同等语义审计和必要代理决定后，写入 `grillResult: autorun_proxy`。
   - 只有 `frontier: none`、`authorability: passed` 且 `grillResult` 符合运行模式，才能进入 Plan。

门禁通过后运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-progress.mjs" <runRoot> plan`，按返回的 `nextAction` 接续。首次进入 Plan；已有 run 仅补充证据且原分工仍适用时，返回原执行位置，不重新规划。

## Plan

调用并等待命名 Agent `cospowers-system-requirements:plan`（`run_in_background=false`），传入 `projectRoot`、`stageRoot`、`runId`、`requirementInput`、`templatePath`、`contextPath`、`writersRoot`、`candidateRoot` 和 `planPath`。该 Agent 预加载 `plan-system-requirements`，按当前模板安排最多 4 个 Writer 的文件所有权、真实依赖、精确上下文入口和整合重点，不写 TR2，不规划固定 Verify 流程。

Planner 只负责写作分工。它返回 `needs_user_decision` 时，回到上述需求对齐步骤；关闭分叉并重新检查可写作性后，再次调用 Plan Agent，不自行补写 Plan。

Planner 返回 `completed` 后运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/check-plan.mjs" <planPath> <contextPath> <candidateRoot>`，检查通过后使用返回的 Task、波次和 Owner。

按 `check-plan.mjs` 的错误类型处理失败：

- Plan 元信息、任务表、文件所有权或 DAG 错误：把原始错误交给 Plan Agent 修正一次，只处理对应问题。保留模板推导出的文件集、章节标题及其原始语言，不为适配检查器翻译或重命名；仍不通过则返回 `blocked`。
- Context 或需求对齐状态错误：回到对应步骤。
- 路径错误：返回 `blocked`、实际路径和期望路径，不移动、复制、重命名或重新初始化已有运行文件。

## Execute

到达 Execute 时读取并执行 [Execute 协议](references/execute-protocol.md)。根据检查器返回的波次，为同一波的每个 Writer 使用独立 Agent 实例（`run_in_background=false`），并在同一轮工具调用中同时发出；全部调用发出后再等待结果，不逐个启动和等待。全部 Writer 完成后，再调用 Integrator（`run_in_background=false`）装配 candidate。

各任务使用协议规定的固定绝对路径和输入。你只在当前上下文保留状态、路径和紧凑交接摘要，完整内容由后继任务从文件读取。candidate 通过 `check-tr2.mjs` 后进入 Verify；补探索、补决定、结构修正、修复和恢复也按 Execute 协议处理。

## Verify 与修复

到达 Verify 时读取并完整执行 [Verify 协议](references/verify-protocol.md)。同一轮通过命名 Agent `cospowers-system-requirements:evaluator`（每个实例都显式传 `run_in_background=false`）并行执行全局 Reviewer 和当前配置的各分片 Reviewer；需要 Finalize 时使用该 Agent 的新实例，需要修复时使用 `cospowers-system-requirements:integrator` 的新实例，同样 `run_in_background=false`。

Reviewer 收齐后运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/review-gate.mjs" <runRoot> <round>`，后继动作以它输出的 `nextAction` 为准：`incomplete` 时按 Verify 协议重派缺失的规则再跑一次；`user_decision`、`repair`、`finalize` 分别按 Verify 协议推进。不从 Reviewer 的完成消息或自由文本推测路由。Review 文件、candidate 和 Evaluation 的完整内容由对应 Agent 从固定路径读取。按 Verify 协议执行 Review Gate、Finalize、版本绑定、修复和完整复评，自动修复最多两次。

用户在 Verify 进行中要求"全部修掉"、"继续修"时：gate 或正式报告没有阻断项就先 Finalize 并发布（此时 `run-progress repair` 会返回 `finalize` 指回去，不进入修复），把剩余 Warning 逐条列给用户，说明发布后仍可按下文「修订已发布产物」改具体位置、而每多修一轮大约需要一轮完整 Verify 的时间；不因用户这句话跳过 Finalize 或绕过修复上限。进度脚本返回 `blocked` 时，展示报告与 open findings 并停止；只有用户明确要求再修一轮，才运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-progress.mjs" <runRoot> extend --by user`，然后按 Verify 协议修复。

## 发布与结束

Evaluation 通过后，除非用户已经明确要求只预览草稿或暂不发布，否则直接运行：

`node "${CLAUDE_PLUGIN_ROOT}/scripts/publish-tr2.mjs" <candidateRoot> <evaluationPath> <outputRoot>`

用户明确要求预览时，展示候选目录、分数、等级、主要变化和未阻塞技术未知，保留候选并返回“按用户要求未发布”。其他情况下，只有报告通过且隐藏绑定匹配当前 Context、`requirementInput`、当前模板和候选时才发布。正式目录已有不同内容时停止；只有本 run 有进行中的修订（下节）时脚本才允许覆盖并返回 `amended`。

发布成功后，展示正式 TR2 目录、`index.md` 入口、评估报告路径，以及分数、等级和剩余 Warning 或技术未知的紧凑摘要，再按运行模式结束：

- `autorun=false`：使用 `AskUserQuestion` 请用户确认本次 TR2 产物，选项为 **确认**、**需要修改**；本次发布返回的是 `amended` 时再加一项 **重新评审一轮再发布**。进入本次 TR2 产物确认后，之前的阶段流程结束。用户选“需要修改”或直接提出修改意见时，按下节「修订已发布产物」处理，改完再回到本题；不将修改意见视为确认。用户选“重新评审一轮再发布”时按下节第 5 步。收到明确确认后才返回阶段 `completed`。
- `autorun=true`：直接返回阶段 `completed`，不提问或等待用户确认。

完成时返回精确 `tr2Path=<outputRoot>` 和 `evaluationPath`。进度脚本中的 `completed` 表示发布已完成，不代替交互模式下的用户确认；恢复到已发布产物时，继续本节收尾；进度返回 `amending` 时按下节继续。

## 修订已发布产物

用户在发布之后提出修改（不管外层阶段是否已标记完成、是从产物确认题进来还是由 `cos-master -revise` 带着修订要求重入），改的都是候选，正式目录只由发布脚本写：

1. 定位 run：调用方给了 `runRoot` 或 `runId` 就用它；没给时，`<stageRoot>/internal/` 下在 `<stageRoot>/output/` 有同名目录的 run 只有一个就用它，多个用 `AskUserQuestion` 让用户选，不猜。
2. 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-progress.mjs" <runRoot> amend --by user <要求原文>`。脚本把正式目录全量拷回候选、记下要求并返回 `amending`；随即告诉用户“找到已发布的 run `<runId>`（正式目录 `<outputRoot>`），开始修订：<要求原文>”。脚本说这个 run 还没发布过时，原话转告用户，然后按中断恢复续跑原流程；进度已经是 `amending` 时不再重复运行（脚本会把新要求并入当前修订，不重拷正式目录），直接继续改。
3. 只澄清本次改动，最多一问，选项里带上你数出来的位置（哪几个文件、几处）。能写成具体文字替换的改动，由你直接编辑 `candidateRoot` 下的文件；需要重新推导内容或调整结构的，调用一个新的 `cospowers-system-requirements:integrator` 实例（`run_in_background=false`），传入绝对 `projectRoot`、`stageRoot`、`runId`、`requirementInput`、`templatePath`、`contextPath`、`planPath`、`candidateRoot` 和要求原文，由它改候选。这是「调度方不得改候选」的唯一例外：只在 `amending` 下、只按用户明示的改动，不顺手改别处。
4. 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/check-tr2.mjs" <candidateRoot>` 通过结构检查，再运行上节的发布命令（参数不变）。返回 `amended` 时对用户按这个形状说：“已改 N 个文件（列出 `changedFiles`），已重新发布到 `<outputRoot>`；修订记录在 `amendments.md` 第 `<amendment>` 条；本次没有重新评审（`mode=direct`，评估报告仍是修订前那份，这是让用户知情不是警告）/ 已通过第 k 轮评审（`mode=verify`）。”然后回到产物确认题（确认 / 还要改 / 重新评审一轮再发布）。返回 `unchanged` 表示候选与正式目录相同，告诉用户这次没有产生改动，修订记录随之关闭。
5. 用户选“重新评审一轮再发布”：运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/run-progress.mjs" <runRoot> review` 开新轮，按 Verify 协议执行 Reviewer、Review Gate、Finalize 与修复；报告通过后再运行发布命令，返回 `amended` 且 `mode=verify`。

修订不新建 run，不重跑 Discovery、Plan 或 Execute；评估报告不改写、不假装评过修订后的内容。改动大小不由脚本判断，要不要评审由用户在确认题里选。

本节任何脚本失败，都用一段中文告诉用户做到了哪一步、为什么停、现在能做什么，不把 JSON 原样给用户，也不在没有说明的情况下结束。改完后 `check-tr2` 不通过（例如要求删掉整章）时，说明文档要保持模板的文件集，用 `AskUserQuestion` 让用户选：清空该文件内容但保留文件，或撤销本次改动（把 `<outputRoot>` 下的文件原样复制回 `candidateRoot`，正式目录就是修订前的基线；修订进行中再运行 `amend` 不会重拷）。
