# 总体设计阶段（TR3）标准流程

> 适用范围：`cospowers-overall-design`。
> 本文件记录总体设计阶段的目标流程设计；入口 Skill 改造时以此为准。

## 核心架构

- 最新 confirmed TR2 是建立总设输入边界时的上游需求权威；主流程提炼其中的 `REQ-XXX`，不另铸需求或设计项编号。
- TRD 是 P 启动前必须由主流程编写并取得用户确认的技术分析和方案选型权威。
- `internal/design-brief.md` 随 TRD 一并创建：§1 以自包含需求设计义务建立 `REQ → TRD` 承接基线，§2 只记录设计决策门的确认修订和覆盖范围。confirmed Design Brief 是 PEV 的前向需求权威，不记录上游目录、位置或转引，也不复制或替代 TRD。
- confirmed TRD 与 Design Brief 共同约束 Execute。TRD 通过唯一的“REQ 风险、适用性与设计决策矩阵”控制分析深度，并在 Plan 前关闭技术目标、方案选型、系统级语义、硬约束、DFX 目标和风险接受边界；Design Brief §2 不新增设计结论。两者不得冲突。
- 总体设计 `index.md`、ch02～ch07 和 OpenAPI 按 Plan 的独占文件 DAG 写作。主流程调用总 E（`execute-coordinator`），总 E 根据进度脚本返回的 ready wave 并发委派叶子 Execute；每个 Execute 只执行一个 point、独占一个正式文件，并按 point 内的工作单元逐段读取和落盘；每批完成后固化内容哈希检查点。
- 主流程是唯一用户交互面，负责维护和确认 TRD 及 Design Brief；所有 subagent 不直接询问用户。
- 未启用 `autorun` 时，主流程只有在对话中已有用户对具体问题的明确答案，或提问后收到新的用户消息，才能写入选择或确认；需要提问时立即结束当前回合，不得把自己的推荐或摘要当作用户结论。
- `grill-with-docs` 必须先通过 Skill 工具完整加载 `grilling` 与 `domain-modeling`，不得以组合 Skill 的摘要代替。总设按依赖与风险组织提问：答案存在依赖或属于 L3 / 强制高风险决定时单问；相互独立的 L1/L2 问题每批展示 3～5 个，普通枚举、默认值和文案用表格批量确认；设计树、frontier、事实调查、领域检查和停止纪律仍完整执行。
- Discovery 只在 KB 存在广度缺口时调用 CSC 原生只读 Explore，并把非权威项目地图写入 `internal/project-context.md`；Discovery 不预建 Evidence。TRD 实际使用仓库现状行为时按机制聚合登记 `internal/evidence-registry.json` 并引用 `EV-NNN`；Plan 读取一次项目地图，只用于理解结构和既有名称，不把它写入权威引用或传给 Execute，并只按本轮使用的 TRD 引用定向读取 EV，不读取完整 Registry 或代码，也不补充 Evidence。Execute 只消费 Plan 的权威引用和 EV。
- 主流程只在 `knowledgeArchive.url` 已配置时，与 Discovery 同批委派 knowledge-search；knowledge-search 加载 `daedalus-knowledge` 检索设计指南、DFX 平台约束与技术标准，蒸馏后写入 `internal/team-knowledge-context.md`，与 `project-context.md` 同为下游非权威导航源。未配置时直接跳过，不读取旧文件。
- 所有 subagent 均以前台方式调用；Agent 只有返回完整业务结果才算完成。需要并发时，主流程或协调者在同一模型回合内一次性发出多个前台 Agent 调用，收齐完整结果后归并。
- 命名角色通过 `Agent` 工具的 `subagent_type` 调用，不是 Skill 或待搜索的工具。调用报错时修正 Agent 调用，无法调用时报告技术性阻塞，不由主流程加载内部 Skill 代执行。author 的单个 point 结果由总 E 处理，repair 结果仍由 Repair 处理；两者都不代表整个总设阶段完成。
- 命名协调 Agent 由自身定义中的 `background: false` 保持前台执行；内置 Explore 没有本地 Agent 定义，每次调用必须显式传入 `run_in_background: false`。多个独立 Explore 在同一模型回合批量发出，收齐完整业务结果后继续，不使用 Sleep、轮询或后台结果回收。
- 每个命名 agent 声明 `maxTurns`；超限即快速失败，不无声退化。
- Reviewer 只评估当前 TRD、总体设计和 OpenAPI，执行 2.0 原版规则扫描、12 项系统检查和 3 条红线；不扩张为上游语义、Evidence Registry 或源码审计。总 V（`evaluation-coordinator`）调度 Reviewer 并运行聚合评分脚本；主流程指定轮次、读取最终报告并组织修复，两者均不代评。
- master 统一维护并下发 TRD、Design Brief、总体设计与 OpenAPI 模板，以及编写规则、design-review、DFX 和 business 规则；运行时统一从项目根 `.cospowers/templates/3-overall-design/` 与 `.cospowers/rules/3-overall-design/` 读取。总体设计插件只保留服务 TRD 的方案分析方法。TRD grilling 读取 DFX 规则中的设计期条目，Plan 只读顶层总体设计模板、OpenAPI 结构和编写规则中的写作相关段落，不读取章节详细模板或 Checklist；Execute 按章节定向读取适用材料，Evaluator 独立读取评审范围内的原版规则。

总体设计借鉴用户需求阶段的 Discovery、`grill-with-docs` 和 PEV 分工，但不复制 Requirement Brief 或 E/F/S。总体设计先按风险关闭 TRD 及其 REQ 承接基线，再由 Plan 完成正常规划；Plan 发现权威缺口时保存完整检查点并退回设计决策门，不维护独立的用户问题或决定体系。

`projectRoot`、`docsRoot`、`stageRoot` 三个根由 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"` 输出，本次调用全程复用，不重新解析。`docsRoot` 按特性解析为 `.cospowers/<feature>/docs`，遗留模式为 `.cospowers/docs`；`stageRoot = <docsRoot>/3-overall-design/`。

## 主流程

```mermaid
flowchart TD
    A["绑定最新 confirmed TR2"] --> B["归集补充设计材料"]
    A --> C["Discovery：写入 project-context.md"]
    B --> D["主流程创建、澄清并确认 TRD + REQ 承接基线"]
    C --> C1["初始化空 Evidence Registry"]
    C1 --> D
    D --> D1["从固定配置绑定 Plan 绝对路径"]
    D1 --> E["Plan：生成总体设计写作 DAG"]
    E -->|"passed"| I["总 E：按 ready wave 并发文件 Execute"]
    E -->|"revision_required"| G["按 owner 关闭修订项"]
    G -->|"main"| F["核实事实或更新并确认 TRD + Brief"]
    G -->|"plan"| H["新 Plan 实例修正 DAG"]
    F --> H
    H --> E
    I -->|"revision_required"| G
    I -->|"passed"| I1["主流程：产物校验及必要的 Repair"]
    I -->|"blocked"| I2["停止；修复技术条件后恢复检查点"]
    I2 --> I
    I1 -->|"通过"| J["总 V：固定 Reviewer 调度 + 脚本归并评分"]
    J -->|"revision_required"| K["按 finding owner 分类处理"]
    K -->|"main"| Q["补证或更新并确认权威"]
    Q --> H
    K -->|"execute"| R["统一 Repair：按 Plan 编排单文件 Execute"]
    R --> J
    J -->|"blocked"| M["解除技术阻塞"]
    M --> J
    J -->|"passed"| N["告知结果，提示进入模块设计"]
    N --> O["进入模块设计"]
```

PEV 统一读取 `references/pev-revision-contract.md`，只使用 `passed | revision_required | blocked`。`revision_required` 的 `owner` 决定修订主体；`blocked` 只表示路径、权限、工具或输入不可读写等技术条件。所有重新进入 Plan 的路径受 round 门槛约束：当前 round 小于 4 时递增，已为 4 时停止自动恢复，不调用 round 5。

主流程把 `planPath` 固定绑定为 `stageRoot/internal/overall-design-plan.md` 并作为绝对路径传给 Plan；Plan 不根据当前工作目录自行拼接 `internal/`。TRD、Design Brief、Evidence Registry 和正式输出目录只作为 Plan 输入，不写入 Plan 正文。启动总 E 时，主流程传入 `projectRoot` 和同一组绝对路径；总 E 在项目根运行进度脚本，由脚本校验并生成文件级 `runtimeBindings`，不依赖主流程的对话上下文。

## 信息收集与 TRD 确认

材料到使用步骤再读取：初始化使用已读 TR2 的目标 REQ、类型依据和选定 TRD 模板；分析方法和相关 DFX 规则在澄清时读取；Design Brief 模板在建立承接基线时读取。已在当前上下文且未变化的内容直接复用。压缩或中断后先从已有 TRD 矩阵恢复确认结论和待决问题，只按已绑定路径补读当前问题缺失的精确依据；Read 去重不返回原文时，可换只读工具读取同一范围，不整套重读或重选版本。

### 1. 绑定输入并完成 Discovery

主流程只扫描 `<docsRoot>/2-system-requirements/output/` 的日期化输出（`2-system-requirements` 是 system-requirements 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.system-requirements.outdir` 配了 outdir，取配置值；未配则用默认 `2-system-requirements`），按目录名降序绑定第一个目录；不得跳过最新目录改用较旧但更完整的目录。固定目录、候选或已绑定目录的必读文件不存在时报告并停止，不改拼目录名、不扫描同级目录，也不递归搜索工作区寻找替代输入。本次执行后续不重新选择“最新目录”。TR2 中指向用户需求、原始材料或更早阶段的引用不扩张读取权限；未在 TR2 中写明的目标语义按“上游未规定”处理，不继续向前追溯。TRD 初始化阶段可读取 TR2 的 index、ch02（关键应用场景）、ch03（功能性需求）与 ch07（设计任务书），不读其余 TR2 章节。用户主动提供的补充设计材料归集到 `input/`，写入后保持只读。不创建 init。

Discovery 不读取本次 TR2，仅建立产品和仓库广度地图。项目根由 `paths.mjs` 从当前工作目录向上查到含 `.cospowers/` 的目录确定，命令非零退出即返回 `blocked`，不自行向上查找或改拼路径。有可用 KB 时直接检查整体结构、模块职责、上下游、技术栈和关键入口五项覆盖；五项完整时不调用 Explore，存在缺口时只针对缺失维度补充 Explore。KB 不可用时按互不重叠的产品域或代码仓库一次性并发 1～5 个 Explore。Discovery 不围绕目标 REQ、参考要求、相邻模块或候选方案进行定向深挖。

Discovery 是 `internal/project-context.md` 的唯一写者，写入完整项目广度地图、稳定来源和未验证项，但不写 `EV-NNN`。主流程随后初始化空的 `internal/evidence-registry.json`。TRD 真正采用某条仓库现状行为时，由主流程调用 Explore 核实并登记或复用 EV，主流程在使用位置显式引用；Plan 读取一次项目地图，并只按本轮使用的 TRD 正文实际引用定向读取 EV。没有被设计采用的导航信息和纯定位不进入 Registry。Plan 与 Execute 都不补证。

Discovery 只负责检查五项广度覆盖、拆分缺口任务和归并结果，不自行执行开放式代码探索。叶子 Agent 返回空结果或截断结果时，将其维度记为未验证并将总体结果标为 `partial`；不重新委派同一任务，不由 Discovery 串行重做。

### 2. 创建、澄清并确认 TRD 与承接基线

主流程先创建或复用体系规定的架构型或特性型 TRD 文件集，并立即完成最小初始化检查点：清除模板示例但保留结构，在总览记录绑定的 `TR2 目录` 和稳定来源，在分支 TRD 记录确认类型，并为全部目标 REQ 建立风险与决策矩阵基础行。初始化不填仓库现状事实、候选方案、推荐、目标结论或章节正文，也不复制项目地图。总览与对应分支 TRD 均已写入且非空，且绑定、类型和 REQ 骨架完整后，才可开始面向本次 TR2 的事实核实和 Evidence 登记。TRD 本身承担跨回合检查点，不新增预填文档或旁路状态文件。后续每轮只批量更新矩阵中的已核实事实和已确认结论，不反复扩写正文；frontier 清空后才按矩阵一次性补齐其余正文、回填精确落点并清除模板与占位内容，不执行第二轮内容预填。

主流程只加载一次 `cospowers-master:grill-with-docs`，并由其通过 Skill 工具完整加载 `grilling` 与 `domain-modeling`。本次 grilling 以全部目标 REQ、TRD 模板必答项和 TRD 方案分析方法建立唯一的“REQ 风险、适用性与设计决策矩阵”、设计问题 frontier 与证据目标清单；规则目录可读时，只补充与本次 REQ 相关的设计期 DFX 条目，不可读时跳过并继续。规则文件中的 DFX 条目只作澄清参考，不逐条治理；只有实际形成的设计目标和约束写入 TRD，与既有权威冲突时进入 frontier。遇到依赖事实的节点时暂停该节点，核实后继续同一 frontier，不重启流程。不得用摘要代替依赖 Skill，也不得只扫描 `[待确认]` 或显式空白。矩阵替代全维度闭合检查和独立设计树，每条 REQ 只枚举实际影响的端点、事件、消息、流程、状态、数据对象、模块或部署单元，不做无关组合。

每个 `REQ × 设计对象` 先分级，再决定分析深度：`L1` 为低风险直接落实，不强制候选比较；`L2` 只分析真实受影响的维度和取舍；`L3` 完整执行挑战者方案、适用 DFX、异常恢复和风险分析。鉴权/安全、敏感数据、外部或跨系统契约、不可逆迁移或数据变更、兼容承诺、模块职责或数据主归属、部署拓扑/容灾/高可用、量化性能容量 SLA 以及未知风险强制为 `L3`。新证据可以提升等级；降低强制等级必须记录证据并取得用户确认。

矩阵逐行记录风险等级与依据、实际适用维度及未列维度的统一裁剪依据、Plan 前必须关闭的系统级决定、已确认结论/处置/依据、可留给 Plan 的落实细节和 TRD 精确落点。Plan 只承接正式章节、OpenAPI、测试设计和写作依赖，以及已经明确或真正阻碍写作的必要定位；代码文件、符号和测试文件只作可选导航，不要求探索完整实现链路。模块协作、数据归属、流程语义、接口契约、部署语义及任何会改变目标的选择必须在矩阵和 TRD 正文中关闭。内容必须能从 TRD 恢复，不在旁边维护第二套表。同一批已核实事实先汇总全部受影响落点，再批量写回，不逐个 REQ 交替读取和修改。

完成当前证据目标核实并登记有效 EV 后，主流程将 EV ID 和必要事实摘要批量写入矩阵的“已确认结论、处置与依据”列，标明“已核实事实”，不复制报告或摘录；未确认方案留在“Plan 前必须关闭的系统级决定”列。从矩阵未关闭问题继续原 frontier，不重新加载或执行 `grill-with-docs`，不重建矩阵或重做广度证据收集。TR2 或用户此前确认的唯一答案作为既有权威直接承接；事实不新增、替换或削弱设计目标，现状与 TR2 冲突时记录差距，新增系统级结论仍须用户确认。边界已确认、只剩正式章节、OpenAPI、测试设计或写作依赖时记为 `Plan 细节`，提问仍按依赖和风险分批。收到回答后一次批量更新受影响行并保留事实依据，检查落盘成功后继续下一问题，不重新分析已确认结论；新矛盾或精确依据缺失时才定向补读。不重跑全量 Evidence、Brief 或 TRD 校验；frontier 清空后统一执行完整就绪校验。

主流程只列当前设计问题及其前置条件需要的事实，先复用已有 EV，细节按 ID 定向读取；不提前调查整套设计。剩余缺口按依赖和固定顺序，每批最多并发 5 个前台 Explore。任务包含问题、必要背景、相关 EV、REQ、risk、可读范围、停止条件和合同规定的 facts / unverified JSON 格式。只返回已核实事实条目与未解决缺口，证据足够或范围查完即结束。

收齐一批后，主流程按目标决定采用或复用。事实和来源明确重复时复用已有 ID、合并关联 REQ；其余采用条目只补 id、verifiedPhase: trd、source.digest: pending，其他字段原样登记，不重新改写 claim 或摘录，不为压缩条目数量重组事实。明显矛盾或不完整条目交 Explore 修正，每个目标最多补查一次，先保存其他可用条目。每批落盘后继续下一批；本次全部目标处理完后统一刷新新增或修改 ID，再用全部已登记 ID 执行 --require-ids。失败只修报错条目，校验通过后才使用 EV 继续设计。

主流程在矩阵保留有效 EV ID、必要事实和未解决问题，不长期反复读取完整 Explore 返回。压缩或中断后从矩阵和 Registry 恢复，未登记条目丢失时只补对应目标，pending 条目纳入统一校验。无法证实的事实不能关闭依赖它的设计决定；范围问题回到澄清，无法恢复的工具、写入或校验问题返回技术性 blocked。源码核实和摘录修复均由 Explore 完成，主流程不自行重摘，不新增事实交接或进度文件。

只有矩阵覆盖全部目标 REQ 和实际设计对象、风险等级有依据、强制 L3 没有被静默降级、适用维度和裁剪依据成立、全部 Plan 前必须关闭的系统级决定都有唯一结论及 TRD 精确落点，设计决策门才可关闭。不得用“按总体设计落定”“后续确定”“模块设计决定”、未限定范围的“A 或 B”或当前没有 `[待确认]` 代替闭合；确属 Plan 细节时必须先写明不可改变的边界。

设计决策门关闭后统一核验 TRD 就绪状态：删除或替换模板示例、`REQ-XXX`、`xxx/XXX`、必填空单元格等占位内容；核对字段数量、枚举、默认值、公式、成功/错误 envelope 和状态语义在矩阵与方案章节中一致。确定性表达错误直接修复，涉及风险等级、适用性或设计语义时恢复设计决策门。

模板中的过程字段按真实状态填写：已有材料时写明结论和路径；没有材料时如实写“未提供”“尚未开展”“尚未评审”“尚未达成一致”或“尚未指定”。不得为了填满模板编造预研结果、实测数据、评审结论、协作共识或责任人，也不因过程信息缺失本身专门询问用户。

`[待确认]` 只表示设计答案尚未关闭，允许存在于 TRD 草稿，但 confirmed TRD 中不得出现该字面量，包括否定声明或说明文字。预研、评审、验证和协作的未完成状态使用上述明确状态，不写成 `[待确认]`。

设计决策门关闭后，主流程从模板创建或复用 `internal/design-brief.md`，在 §1 枚举全部目标 REQ，写入自包含的需求设计义务、TRD 结论摘要和精确落点。每行只选一个决定该行设计权限的主处置；混合内容的其他分类写入结论摘要，不拼接多个处置值。表格字面量竖线必须转义或改写。缺少必要设计结论时返回设计决策门；只剩落实细节时写明 confirmed TRD 已确定的边界和 Plan 可处理的落点类型。Brief 不出现字面 `TR1`、`TR2`、上游章节名、目录、位置或“参见上游”等转引；§2 在整体确认前保持空表。

主流程把本次 TR2 目录和本次架构型或特性型 TRD 文件作为外部参数运行 Design Brief 机械校验，确认固定结构、ch03 目标 REQ 全集、风险矩阵覆盖与必填项、自包含需求设计义务、处置方式和 TRD 引用；这些绑定不写入 Brief。校验通过后按风险等级展示技术问题、适用性裁剪、方案选择、DFX 取舍、剩余风险和 REQ 承接摘要，取得用户对整套 TRD 与承接基线的整体确认，将 Brief 置为精确 `confirmed`，在 §2 逐个列出全部 REQ 且状态列只写 `confirmed`，更新 §4 后再以相同参数重跑机械校验。

**⛔ 硬关卡 —— Plan 启动**

TRD 与 Design Brief 未取得用户整体确认，Design Brief 不存在、未通过校验或未逐条绑定全部目标 REQ 的 TRD 处置，TRD 仍含模板示例、占位内容、必填空项或内部契约矛盾，或任一文件仍含 `[待确认]` 时，不得委派首轮 Plan。过程字段如实记录为未提供、尚未开展或尚未评审，不因其状态本身阻塞本关卡。

## Plan 与修订回退

### 3. 生成写作 DAG 并增量更新

调用 Plan 前，主流程只读取 `${CLAUDE_PLUGIN_ROOT}/cospowers.config.json`，把总体设计、章节和 OpenAPI 模板以及编写规则解析为项目根下的绝对路径；`planPath` 固定为 `stageRoot/internal/overall-design-plan.md`，Brief、Registry 和 project-context 从同一固定 `stageRoot/internal/` 派生。`outputDir` 必须是当前 confirmed TRD 所在 `technical-requirements-design/` 的父目录，不能重新扫描或选择最新输出目录。输入路径不存在、不可读、越出约定根或不包含当前 TRD，以及 `planPath` 父目录不可写时技术性阻塞，禁止搜索替代路径。

从 `round=1` 开始，主流程调用命名 Plan，传入上述已绑定路径、confirmed TRD、`changedAuthorityRefs` 和待 Plan 修订的 `revisionItems`；没有增量时两个列表均为空。任何 round 的同轮重跑都必须携带实际变化。

Plan 只负责把 confirmed 设计语义转换成主流程可直接派发的写作 DAG。初始化时把八个 P-NNN 的 ID、文件、职责和依赖写入同一个 `overall-design-plan.md`，保持 `status: building`，未知字段暂空；只有表头不算初始化完成。此时不读取 Brief、TRD、EV、项目地图、编写规则或 OpenAPI 模板。随后按每批最多 20 条 REQ 读取 Brief，只分配到文件，每批写回关联 REQ。分配完成后逐个 point、逐个 WU 规划：只取当前 WU 的 Brief/TRD 依据、必要 EV 与规则，完成一项立即写入，再读取下一项输入；point 全部 WU 处理后更新其汇总，index 最后处理。TRD 先搜索精确落点，再有界读取；OpenAPI 模板延迟到对应 WU 规划时读取。全部规划项落盘后统一检查覆盖、依赖和 EV 汇总，再补齐空项、定稿、自检。恢复时只继续未完成或受影响的 WU，已写 WU 可用于恢复尚未更新的 point 汇总；必要上下文无法定向恢复时保留 Plan 并返回技术阻塞，不循环整读输入。增量 Plan 仍返回实际变化的 `changedPlanItemIds` 及含必要下游的 `invalidatedPlanItemIds`，不使无关项失效。项目地图首次需要时只读一次作导航。Plan 不完整读取 TRD、OpenAPI 模板或 Registry，不读取 TR1/TR2、原始需求、本阶段 input、项目代码、章节详细模板、其他 Skill、Agent 定义、Evaluator Checklist、测试或校验器源码，也不建立辅助输入包。

规划项按正式文件聚合：ch02～ch07、唯一 OpenAPI 和 index 各由一个 `P-NNN` 独占，一个 point 不得拥有多个正式文件。每个 point 再按连续写作范围拆为一个或多个 `WU-NNN`；每个工作单元最多关联 20 条 REQ，只属于一个 point 和一个正式文件。多个 REQ 写入同一文件时仍聚合在同一 point，不机械地一条 REQ 对应一项。ch02～ch07 与 OpenAPI 都直接依据 confirmed 权威和各自资源写作，彼此不设依赖并进入同一 ready wave；index 固定依赖其余全部 point。工作单元只负责文件内分段执行，不建立依赖。每条目标 REQ 至少由一个工作单元承接测试设计锚点，该单元在完成条件中以 `测试锚点：<当前正式文件>#<精确位置>` 记录；全部带测试锚点的工作单元合计覆盖全部 REQ。OpenAPI point 在动作、落点和完成条件的组合中列清实际 path 与 schema。Plan 不写章节摘要、OpenAPI 正文摘要、Evidence 摘录、方案分析、覆盖矩阵、closed evidence 或代码实施步骤。

Plan 不设置权威预检，也不主动找问题。建立完整 DAG 时自然遇到 Brief/TRD 冲突、REQ 无处置、决定无法唯一落实、同一对象定义冲突、系统级决定缺失，或当前事实不足以形成写作单元时，记录 `RI-NNN + owner: main`。先完成全部不受影响项，最后一次性返回所有已发现问题。代码文件、函数、测试辅助方法和完整调用链未知只属于实现导航，不构成修订项。

主流程按 PEV 修订合同关闭 `owner: main`：仓库事实由主流程调用 Explore 核实并登记；只补充证据且不改变风险、适用性、系统或复用边界、模块或数据归属、接口或部署契约、方案、目标约束和系统级决定时，登记 EV、更新引用并在同一 Plan round 继续；改变任何设计语义时，更新并重新确认 TRD/Brief，递增 Plan round；仍无法核实则停止，不把质量问题伪装为技术 `blocked`。

Plan 不存在时只允许 `round=1` 建立完整核心表和可选 Revision Items 表。Plan 已存在且增量参数非空时，不论当前 round，都以 `changedAuthorityRefs` 和 `revisionItems.affectedRefs` 定位受影响项，只更新这些项及其写作依赖，其他项原样保留；`round>=2` 缺少相容 Plan 时技术性阻塞，不得静默重建。

`changedPlanItemIds` 记录 Plan 实际修改项。P 根据变化的权威位置和修订范围，核对相关 WU 的权威引用、关联 REQ 和写作范围；已确认设计结论变化要求重写正文时，即使 Plan 字段未变，也将所属 point 记入 `invalidatedPlanItemIds`，再合入实际修改项及上述全部 point 的 DAG 下游。仅格式变化或与该 WU 无关的变化不使其失效。

P 写完完整 Plan 后自行运行 `selfcheck-overall-design-plan.mjs`，确定性计算 REQ、正式产物、OpenAPI、测试锚点、依赖和修订项一致性；自检不从 Plan 读取运行绑定。校验器一次返回全部可检测问题，原 P 在当前调用内按完整问题集持续修正和复验，不读取校验器源码、不重读权威、不重建未受影响 DAG，也不限制机械修复次数。只有真实技术条件阻塞，或错误合同无法支持任何确定性修正时才返回 `blocked`。主流程只接收已经通过自检的 `passed | revision_required`，随后更新 Brief §3 的 round、状态、修订项和 changed refs，不重复运行脚本。

凡主流程更新设计语义、Execute 返回 `owner: plan | main`、V 返回 `owner: main` 或终审修改设计语义，需要重新进入 Plan 时统一应用 Plan round 门槛。普通技术 `blocked`、返回不完整或没有合法最终状态，在同一 round 最多新调用 P 一次；携带原绑定、增量信息和失败原因，从已有 Plan 继续，无检查点时才按 round 门槛创建骨架。不得 SendMessage 或恢复旧实例。新调用仍失败则报告阻塞；已有 Plan 文件不能代替合法最终结果。

**⛔ 硬关卡 —— Execute 启动**

本关卡不能由用户指令跳过。Plan 确定性校验只由 Plan 在返回前执行；主流程和叶子 Execute 信任已经通过自检的 point 合同，不重复运行 Plan 自检。实际执行暴露出任务坐标不完整时返回 `revision_required + owner: plan`。

TRD 或 Design Brief 未 confirmed、Design Brief 未以相同 TR2/TRD 绑定通过校验或未覆盖全部目标 REQ、Plan 文件未处于 `status: valid`、Plan 确定性校验未通过、Revision Items 非空，或任一矩阵必需决定没有唯一结论时，不得委派 Execute。TRD 与 Design Brief 不得冲突。

## Execute 与评估

### 4. 总 E 按 ready wave 并发文件 Execute

OpenAPI 按单个接口（path + HTTP method）拆 WU，schemas、扩展区另拆 WU。Execute 只定位并读取当前 WU 必需的权威、EV、模板和规则，输入齐后立即写入；接口可先写 `$ref`，由后续 WU 补 schema，文件完成时统一检查引用。上下文清理后只补当前 WU 的精确缺失位置；无法恢复则返回 `blocked`，不换工具循环重读，也不截断表格长行。

总 E 使用主流程绑定的路径运行 `manage-execute-progress.mjs prepare`。脚本校验稳定运行坐标，依据 Plan 依赖计算 `readyPlanItems`，为每项返回 action、REQ、精确权威引用、Evidence ID、唯一 `ownedPath`、anchors、已完成依赖路径、完成条件及 `runtimeBindings`。它不再因 Plan、权威、模板或规则的任意内容 hash 变化清空全部 point。增量 Plan 返回失效范围后，仍由主流程使用 `invalidate --points` 只把指定 point 及其 DAG 下游改回 pending；其余 completed point 继续复用。`changedCompletedArtifactIds` 只报告流程外正文变化，不自动决定重跑范围。总 E 不读取 Plan、权威、Registry、模板、规则或产物正文，不选择失效范围。V 仍使用主流程绑定的评审路径，不从 Plan 恢复运行路径。

总 E 从 `readyPlanItems` 按稳定顺序取最多 8 项，在同一模型回合一次性前台调用同批命名 Execute；每个调用传 `mode=author`，并把对应 `readyPlanItem` 的全部字段原样展开，保留其内部 `runtimeBindings` 和完整 `workUnits`。不得摘要、改写、遗漏字段，或只传 point ID、文件名和完成提示；也不附加其他 point。Execute 是不委派下级 Agent 的叶子，只定向读取当前 WU 列出的 TRD、Brief、EV、模板和规则，只写唯一 `ownedPath`；index 另外读取已完成依赖。仓库现状只能采用任务引用的 fresh EV；目标设计只能采用 confirmed 权威。Execute 只处理权威已明确适用于当前工作单元的 DFX 条目；其他规则条目忽略，不形成修订项。已适用条目缺少唯一结论时返回 `revision_required + owner: main`；规则与 confirmed 权威不一致时按权威写入，由 Evaluator 独立判断合规性。

收齐一批后，总 E 核对返回身份、范围和完成字段，先使用一次 `complete --points <成功ID列表>` 固化全部合法成功项；没有成功项时不调用。阻塞或无效返回仅对对应 point 新调用一次，从未完成 WU 继续。仍失败则返回 `blocked`；合法修订项原样汇总为 `revision_required` 交回主流程。任一问题未关闭时不启动下一批，已固化 point 不重写。总 E 自身返回不完整时，主流程用六个原路径和已知错误新调用一次，以 `prepare` 复用检查点，不恢复旧 Agent；已报告耗尽的 point 重试不因此重置。

检查点只保存完成状态，不保存 Agent 报告。中断前未交回的 advisory、修订项和重试记录不能从检查点恢复；不补造这些记录，未记录完成的 point 由新 Execute 核对。此恢复保证已完成文件不重跑，不保证还原中断前的全部会话信息。

全部 point 完成后，总 E 运行 `complete --integration`，只确认固定产物齐全并关闭整体检查点，不读取或修改正文；返回 `passed` 后，主流程运行 `validate-overall-design-output.mjs`。校验脚本直接返回 `passed | revision_required | blocked`：`revision_required` 携带可直接路由的完整 findings，先关闭 `owner: main`，再把 `owner: execute` 原样交统一 Repair；`blocked` 只表示路径、权限或输入条件不可用。Repair 通过后重跑校验一次，仍需修订则停止；主流程不得从 `code + message` 自行补造 finding。Plan 中 `Evidence ID` 为 `-` 合法；当前 point 必须陈述当前行为却缺少 fresh EV 时返回 `revision_required + owner: plan`。

主流程把本轮全部阻塞性 `owner: execute` findings 和已绑定运行路径一次交给统一 Repair。finding 的 `file` 或单一 `artifactRefs` 已唯一定位时，Repair 直接建立单文件组；只有目标缺失或歧义时，才按精确 `affectedReqs` 或文件名 Grep Plan 的 P/WU 行。Repair 不完整加载 Plan，不列目录、不读取配置、进度、模板、规则、正式产物、TRD、Brief 或 Registry 正文。

Repair 按候选文件建立单文件组；非 index 组在同一模型回合最多并发 8 个 Execute。每个 Execute 从当前 item 的 location 开始，对正文、权威、Evidence 和规则执行精确定位与最多 120 行的有界读取，逐项立即修改和验证，不预扫完整文件；候选文件不存在问题时返回 `unchanged`。正文组全部完成后，仅在原 finding 指向 index，或某个实际修改返回 `indexImpact: required` 时最后调用一次 index Execute。Repair 验证每个 finding 和候选文件均有处置、返回身份与范围一致、必要 index 同步完成；不重新执行 V。单组失败只重试该组，其他已通过组不重跑。

### 5. 总 V 协调单轮评估，主流程处理 findings

每轮先创建 `internal/evaluation/round-<round>/` 和八个固定评审路径，再为 12 项 `SYS-*` 检查和 `R1`～`R3` 三条红线生成位置型工作单。Reviewer 同时扫描 2.0 原版的总体设计、模块、国际化、Never Again、API、错误码、安全和性能规则。固定八分区只用于并发和 `inputHash` 增量复用，不新增 PRE、SEM、Evidence、Registry 或上游一致性检查。

主流程传入 `projectRoot`、`round`、`trdPath`、`outputDir`，前台调用总 V。总 V 在项目根按顺序执行 finalize prepare → mechanical-review → finalize reuse → manage-check-results prepare。首轮八个分区全部待评；后续轮次仅在 `inputHash` 和上一轮结果合同均有效时复用分区，否则列入 `pendingReviewIds`。

`manage-check-results.mjs prepare` 为每个 pending 分区写入工作清单，向总 V 返回最多八条 `groupId / reviewId / round / inputHash / worklistPath`。总 V 原样传给对应 Reviewer，不展开清单或转抄正文。Reviewer 在分区内顺序完成所属原版检查，相同位置直接复用，只补读新增位置。收齐后总 V 再运行该 prepare，以落盘合同确认尚未完成项，全部完成后运行 aggregate → finalize。

Reviewer 不运行合同脚本，只按固定工作单 Schema 写结果。上下文压缩后，以已有有效单项结果为检查点，只重读当前检查所需规则和正式产物。`aggregate` 统一校验身份、检查结论和 finding 字段；无效工作单只新调用一次，其他已通过工作单不重跑，第二次仍失败时返回 `blocked`。Reviewer 返回不完整但结果文件有效时，不重跑已完成 task。分区重试与聚合错误重试共用最多两次调用的额度，错误无法定位当前 pending 工作单时停止，不修改结果或快照。

技术输入修复或总 V 中断后，以同一轮恢复四步准备，保留有效逐项结果。不得在聚合后单独运行 reuse，否则会清理 pending 分区的聚合结果。总 V 不自行重试耗尽的分区或递增 round；主流程最多新调用一次返回不完整的总 V，保留原绑定和已知错误。

DFX Reviewer 只用规则检查总体设计/OpenAPI 已经表达的 DFX 方案。正文没有对应设计对象或 DFX 承诺，或已经明确写为“不适用”时跳过；不推断其是否应该出现，也不复核“不适用”结论。实际检查的 `[强制]` 规则违规可阻塞，`[建议]` 规则违规只能作为 advisory；固定 `SYS-*` 与红线仍按各自合同独立执行。

归并报告保留各分区 finding 以便追溯。主流程不拆分修复任务，只把完整的 `owner: execute` finding 集合交给统一 Repair；Repair 依据 Plan 路由到单文件 Execute 并返回一个封闭结果。

八个当前轮次评审文件齐全后，总 V 运行 Node 脚本校验完整性并合并 findings，按照 2.0 原版的严重度扣分、三条红线和五维权重计算分数、等级和 `passed | revision_required`，同时写入不可变轮次快照与最新报告。总 V 只返回状态、轮次、报告路径和脚本摘要；主流程读取本轮最终报告取得完整 findings，再调用 Repair、处理设计问题或进入终审。后续复用只以前一轮快照为基准；总 V 和主流程不参与评分判断，也不补做缺失检查。

#### `passed`

同时满足以下条件才能通过：

- 总分 ≥80，等级为 A/B；
- 无红线；
- 无 Critical；
- 无未关闭 Error；
- 无 `blocking: true` finding。

Warning 或 Info 级非阻塞建议保留在评估报告中，可以随 `passed` 返回，不要求用户逐项决定，也不主动发起修复。

#### `revision_required`

V 已完成评估并写出可信报告，但存在阻塞修订项。报告收齐全部不通过项，再按 owner 分类：

| finding owner | 含义 | 主流程动作 |
|---|---|---|
| `main` | 权威不能唯一决定目标，或需要主流程核实事实、补充外部证据、修正调用合同 | 主流程关闭问题；设计语义变化时重新确认 TRD/Brief 并进入增量 Plan，仅证据变化时从受影响步骤继续 |
| `execute` | 权威已有唯一答案，正式产物缺失、漏写、写错、引用不存在的 EV 或互相不一致 | 交统一 Repair 按 Plan 编排单文件 Execute，完成后进入下一轮评估 |
| `null` | 不阻塞本轮的 Warning 或 Info 建议 | 进入 `advisories`；用户采纳时作为新的正文修改处理 |

`owner: main` 的外部证据问题不表示所有外部文件都必需。V 先按原版 checklist 判断适用性：不适用且理由充分则通过；规则允许风险规避说明等替代处置时按原规则评判；确实适用且没有合法替代时，缺失才形成阻塞 finding。

用户关闭外部证据修订项的合法方式包括：提供已有真实证据；给出事实成立的不适用原因；提供原规则允许的替代处置；或先在外部完成预研、评审、协作确认后再继续。主流程用 `manage-external-evidence.mjs` 记录 `EX-NNN` manifest、来源哈希、规范化文本、作用域、理由和是否改变设计语义；非文本来源必须同时提供可评审的文本提取件。EX 不是设计权威、不进入 Evidence Registry，也不能仅凭“确认继续”替代第三方结论。

补充证据不改变设计语义时，只在确有正式产物引用变化时交统一 Repair，随后递增 V round；改变风险等级、适用维度、技术目标、选型或系统级决定时按统一 Plan round 门槛回设计决策门，再经 Plan/Execute 后复评。来源越界、哈希变化或绑定不完整时 EX 无效，Reviewer 继续返回 `blocking: true, owner: main`。只有对应 check 的分区因 EX 改变 inputHash。

#### `blocked`

V 因输入、规则、路径、权限、工具或报告写入条件不可用而无法完成评估。此时不创建或覆盖可被误认为有效的评估报告，也不产生质量结论。

主流程按以下顺序解除阻塞：

1. 路径、配置默认值、报告目录或可重试工具问题由主流程修复；
2. 约定输出缺失、写错目录、截断或完全无法解析时，把问题规范化为 finding 后交统一 Repair 修复评估输入；
3. 无法唯一绑定输入、仓库或规则不可访问、权限不足时，向用户说明已检查范围和需要提供的路径、选择或权限。

解除后以同一轮次重新执行受阻工作单；同一 `taskId` 只允许重试一次。`blocked` 不消耗质量修复轮次，不得降级为 advisory，也不得声称 V 已通过。

V 最多执行三轮设计质量评估；第三轮仅剩外部证据修订项时，登记 EX 后可使用专门的第 4 轮证据闭环复评，且只重评输入变化分区。第 4 轮仍为 `revision_required`，或第三轮还含其他阻塞修订项时停止自动循环。技术性 `blocked` 重试不计轮次。

## 评审与收尾

评估报告为 `passed` 后，主流程简要展示最终分数、等级、无阻塞项及总体设计 index、OpenAPI、评估报告入口，提示可以进入模块设计。不展开中间产物清单、历轮评分或长篇设计摘要，不要求确认评估结果或选择是否修复 advisory。

进入评审与收尾后，之前的阶段流程结束。用户明确提出修改时，主流程只澄清本次修改，直接修改正式总体设计产物，展示修改结果并继续等待用户指令；不创建 finding，不修改既有 Evaluation，不重新进入 Plan、Execute 或 Evaluation。

TRD 与 Design Brief 已确认、Plan 有效且无失效项、完整覆盖评估通过后，总体设计阶段完成。用户要求继续时进入模块设计；已有自动继续指令时按该指令执行，不为非阻塞建议新增确认关卡。

## 产物与唯一写者

```text
<stageRoot>/
├─ input/
│  └─ <补充设计材料>                     主流程归集；写入后全员只读
├─ internal/
│  ├─ project-context.md                  Discovery 唯一写；Plan 只读一次作非权威导航
│  ├─ team-knowledge-context.md           knowledge-search 唯一写；非权威导航源
│  ├─ evidence-registry.json              主流程初始化、逐目标登记，本次核实结束后统一校验
│  ├─ design-brief.md                     主流程随 TRD 创建并持续维护
│  ├─ overall-design-plan.md              Plan 唯一写
│  ├─ execute-progress.json                主流程 author 调度的 point/整体检查点
│  ├─ external-evidence/EX-NNN/            外部证据闭环 manifest
│  └─ evaluation/
│     ├─ round-<round>/review-1～8.json       各 Reviewer 唯一写
│     └─ overall-design-evaluation.json       归并脚本唯一写
└─ output/YYYY-MM-DD-<project>/
   ├─ technical-requirements-design/      主流程创建、澄清并确认 TRD
   ├─ index.md + ch02～ch07               Execute 唯一写
   └─ <project>-openapi.yaml              Execute 唯一写
```

本阶段不创建 init、`discovery-context.md` 或 `confirmed-design-scope.md`。`project-context.md` 只保存项目广度导航，不记录本次需求分析、设计决定或 EV；Evidence Registry 只保存被设计实际引用的仓库现状事实，不承担 REQ 追溯。REQ 守恒与正式落点由现有 Brief、Plan 和 Execute 合同处理，本轮不改 TRD、Design Brief 或 index 的追溯职责。

## 关键边界

- **TRD confirmed**：技术问题、方案选择、目标约束和风险接受已经关闭；过程信息可以如实记录为未提供、尚未开展或尚未评审，但不得伪造成已完成。
- **Design Brief confirmed**：§1 已覆盖全部目标 REQ，以自包含需求设计义务绑定 TRD 处置且不含上游目录、位置或转引；§2 已记录覆盖全部目标 REQ 的设计决策门确认修订且不新增设计语义。Plan 返回 `owner: main` 修订项且需要改变设计语义时恢复为 pending，关闭问题后更新确认记录并重新确认。
- **过程状态与设计语义**：过程状态缺失本身不触发 TRD 提问；只有 V 按原版适用规则形成阻塞 finding 时，才由主流程要求合法关闭。
- **revision_required 与 blocked**：`revision_required` 表示职责已完成但存在待修订问题；`blocked` 只表示技术条件不足、尚未形成有效结果。
- **修复职责**：主流程维护 TRD 和 Design Brief；统一 Repair 编排单文件 `mode=repair` Execute，让总体设计和 OpenAPI 符合权威；Reviewer 只发现并分类问题，归并脚本只校验合同、评分和生成报告。
