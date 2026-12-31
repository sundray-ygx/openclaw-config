---
name: plan-overall-design
description: Convert a confirmed Design Brief and TRD into an Execute-ready overall-design writing DAG without investigating design facts, reconsidering solutions, or planning code implementation
user-invocable: false
---

# 规划总体设计

## 目标

把 confirmed Design Brief 与 TRD 转换成 Execute 可直接执行的 `internal/overall-design-plan.md` 写作 DAG。

Plan 只确定设计义务写入哪个正式文件、读取哪些精确权威、依赖什么前置写作以及怎样算完成。规划由本 Plan 统一完成，不委派规划分片，不调查设计事实，不规划代码实现，不调用 Explore，不编写正文、不修改权威、不向用户提问。

## 流程

初始化八个文件级任务 → 分批分配 REQ 并写回 → 逐个 P-NNN、逐个 WU 补齐并写回 → 汇总、自检、返回。前三步保持 `status: building`，不要求中间文件通过最终校验。

### 1. 绑定本轮输入

- 接收 `round=1 | 2 | 3 | 4`、`planPath`、`trdPath`、`briefPath`、`registryPath`、`projectContextPath`、`overallDesignTemplatePath`、`openapiTemplatePath`、`authoringRulesPath`、`outputDir`、`changedAuthorityRefs` 和 `revisionItems`。后两个字段始终存在，无增量时为空列表。
- `planPath` 必须精确等于 `stageRoot/internal/overall-design-plan.md`。Plan 只在该路径创建、续写和读取 Plan，不根据当前工作目录拼接 `internal/`。
- 这些路径必须由主流程预先绑定为绝对路径并校验。Plan 直接使用；首次定向读取或写入失败时返回技术性 `blocked`。
- 不读取配置，不使用 Glob、`ls` 或目录扫描，不搜索替代路径。
- 禁止读取 TR1、TR2、用户需求、系统需求、原始需求、本阶段 `input/`、项目代码、其他 Skill、Agent 定义、Execute/Evaluator Skill、Checklist 或测试。不读取校验器源码或历史 tool-results，不得建立辅助输入包、manifest 或 Evidence 摘录副本。

### 2. 确定本轮规划范围

- `planPath` 不存在时：仅允许 `round=1`，按步骤 3 初始化，再执行步骤 4～9。
- `planPath` 已存在且 `changedAuthorityRefs` 或 `revisionItems` 非空时：不论当前 round，读取既有 Plan，定位受影响的工作单元并沿写作依赖更新下游；未命中项原样保留。
- `round>=2` 但 `planPath` 不存在，或既有 Plan 与本次 Brief、TRD 无法相容时返回 `blocked`，不得静默重建。
- 本轮实际修改写作范围、权威引用、关联 REQ、工作单元、完成条件或依赖的 point 记入 `changedPlanItemIds`。
- 根据 `changedAuthorityRefs` 和 `revisionItems.affectedRefs`，核对相关 WU 的权威引用、关联 REQ 和写作范围。已确认设计结论变化、需要重写正文的 WU，其所属 point 即使 Plan 字段未变，也记入 `invalidatedPlanItemIds`；再合入 `changedPlanItemIds` 及上述全部 point 的 DAG 下游。仅修改格式、状态说明或无关文字不得使 point 失效。
- Plan 中间状态写为 `status: building`。恢复时先读已有 Plan：缺少文件级任务行则补齐；REQ 尚未分配完则继续步骤 4；否则从首个未完成或受影响的 point 继续步骤 5，保留其已完成 WU。字段未补齐的工作单元只补缺失内容，不得重读和重算已经落盘且未受影响的部分。增量修改开始前也先设为 `building`；全部规划项处理完才改为 `valid | revision_required`，技术中断时保留已写内容。
- `owner: plan` 的修订项必须给出受影响 P-NNN 或 REQ、缺失闭包和修正要求。消费全部修订项并修正命中的写作闭包；不得把命中项原样保留或仅重跑自检，不得据此修改 TRD/Brief 或要求用户重新决定。
- 旧 DAG 无法映射本轮范围时才全量重建，并在 Plan 中说明原因；不得静默从头规划。

### 3. 初始化 Plan

仅首次创建 Plan 或步骤 2 已确定需要全量重建时执行本节。已有 Plan 的正常续写或增量修订跳过骨架创建，按步骤 2 确定的范围继续规划，不清空已有表格。

- 读取 [Plan 模板](templates/overall-design-plan-template.md)，保留八个文件级任务行和各表表头，将 `round` 改为本次调用值。续写时需要核对格式可定向读取该模板，不覆盖已有 Plan，不另建副本。
- 从 `overallDesignTemplatePath` 只提取 index、ch02～ch07 的文件名和章节职责；不得完整读取模板正文或章节详细模板。
- OpenAPI 文件按已绑定 `outputDir` 的 `YYYY-MM-DD-<project>` 中的项目标识命名为 `<project>-openapi.yaml`。本步只确定文件名，不读取 OpenAPI 模板；恢复时沿用 Plan 已记录的名称。
- 将八个 `P-NNN` 的 ID、写作职责、独占文件和依赖写入规划项表：ch02～ch07、唯一 OpenAPI 和 index 各占一行；除 index 依赖其他全部规划项外，依赖均为 `-`。已有任务保留原 ID，不重新编号。
- REQ、权威引用、Evidence、完成条件和行状态在 `building` 时允许暂空；空白表示尚未规划，`-` 表示已确定无需该列表。完整任务才写合法行状态，不用 `valid` 标记未完成任务。
- 立即写入 `round`、`status: building`、八个任务行和空的 `## Work Units` 表。检查八行均有 ID、文件和职责；只有表头不算初始化完成。写入成功后才读取 Brief；本步不读取 TRD、项目地图、编写规则、Evidence Registry 或正式产物正文。

### 4. 分批分配 REQ 并写回

- Design Brief §1 是自包含的 REQ 义务和 `REQ → TRD` 承接索引；补充决定、排除项和适用性处置也只从 Brief 取得。
- 按 Brief §1 的顺序分批读取，每批最多 20 条 REQ。不得在开局把完整 Brief 驻留在上下文中。
- 每批只判断 REQ 由哪些正式文件承接，将 REQ ID 合并写入对应 `P-NNN` 的“关联 REQ”，再读下一批。本步不展开 WU，不读取 TRD、EV、项目地图或编写规则。
- 本期不适用的必备文件，关联支持“不适用”判断的 REQ；index 关联全部 REQ。无法确定的分配在现有 `Revision Items` 表记录问题，继续其他 REQ，不猜测目标。
- 全部批次分配落盘后才进入步骤 5。恢复时按 Brief §1 的 REQ ID 与已写入的分配和修订项核对，只补未处理部分；增量修订只重新分配步骤 2 确定的受影响 REQ，不移除无关分配。

### 5. 逐个 WU 规划并写回

按规划项表顺序处理未完成或受影响的 point，index 最后处理。按需读取当前 point 关联的 Brief 条目，每次最多 20 条 REQ；选定下一个 WU 后，再读取它需要的依据，不先准备所有 point 的输入。增量修订只替换受影响 WU；与未变化 WU 共用一个 point 时保留后者。

**确定当前 WU**

- `WU-NNN` 是文件内执行单元。一个 WU 只写一个连续位置或一个独立流程，并有独立完成条件。每个 WU 最多关联 20 条 REQ，只属于一个 `P-NNN` 和一个正式文件。
- 按固定拆分轴生成适用 WU，不固定数量：
  - ch02：架构概述；每个适用视图；模块划分/依赖；技术选型/收口。
  - ch03：不适用声明用一个 WU；存在硬件方案时按独立硬件域拆分。
  - ch04：核心机制；每条独立流程；收口。
  - ch05：设计决策；模块静态结构；数据架构；模块设计要求/收口。
  - ch06：每个适用 DFX 一级章节；收口。
  - ch07：单一影响说明用一个 WU；存在多类架构变化时按变化类型拆分。
  - OpenAPI：每个接口（path + HTTP method）一个 WU，包含该接口的成功/错误响应与示例；schemas 按独立模型或关联模型组另拆 WU；扩展区/收口另拆 WU。接口 WU 可先写 `$ref`，由后续 schema WU 补齐定义，不把多个接口合入一个 WU。
  - index：聚合。
- 简单内容可以只有一个 WU。不得用一个 WU 承载多个独立流程或多个拆分轴。
- 每条目标 REQ 至少进入一个规划项和一个工作单元；发现局部缺口时，继续规划其他可确定的工作单元。
- 每条目标 REQ 至少由一个工作单元承接测试设计锚点；不要求每个工作单元都重复规划测试。

规划相关 WU 时，将下列说明纳入其写作范围和完成条件；沿用现有章节和拆分轴，不为每条说明固定新增 WU，不增加独立审查或读取 V Checklist。

| 相关内容 | WU 完成条件 |
|---|---|
| 安全设计 | 主要资产、攻击面与威胁对应已确认的安全措施，残留风险沿用权威结论；不以措施清单代替威胁分析 |
| 启动流程 | 写明本次变更在启动链中的加载顺序、依赖和可用条件；沿用既有流程时说明复用边界，并提供支持该顺序的 EV |
| 升级与交付 | 承接已确认的发布方式、混跑和回滚边界，展开验证、放行与中止步骤；托管云等交付形态沿用已确认结论及依据 |
| 性能与资源 | 说明相关模块如何承接已确认的系统指标和资源约束；共享预算、沿用既有约束或不适用时写明依据，不给每个逻辑模块另定数值 |

只规划本次适用的内容。仅需展开已有结论时直接规划；缺少使当前 WU 成立的决定或事实时按步骤 7 记录修订项，不把“由 E 确定指标、发布方式或适用性”写成完成条件。

**读取当前 WU 的依据并写入**

1. 首次需要识别既有模块名称、结构或上下游时，完整读取一次 `projectContextPath`，后续 WU 复用；它不是权威，不写入 `权威引用`，也不作为 Execute 输入。
2. 从 `authoringRulesPath` 只读取当前 WU 所需的章节职责、REQ 追溯、跨文件一致性和当前实现与目标设计表达边界；已读片段复用，不读取评审或 DFX 规则。规划 OpenAPI WU 时才从 `openapiTemplatePath` 定向提取对应的 paths、schemas、三个 `x-sf-` 扩展区或测试设计锚点；不得完整读取 OpenAPI 模板。
3. 按当前工作单元汇总并去重 Brief `TRD 精确落点`，先 Grep 定位，再用带 offset/limit 的 Read 读取命中的完整段落或表项。禁止无范围 Read 或完整读取 TRD，也不重新比较方案或核实 TRD 是否正确。
4. 从已读取的 TRD 段落提取实际引用的 `EV-NNN`。Evidence Registry 不完整读取；仅当工作单元要求正文陈述当前行为时，才按 ID 读取对应条目。无需当前实现事实时，全部规划项均为 `-` 也合法。
5. 为当前 WU 填写所属规划项、关联 REQ、写作范围、写入位置、权威引用、Evidence ID 和完成条件，立即调用 Write/Edit 写入 `Work Units`，再读取下一个 WU 的输入；不等整个 point 补齐。`写入位置` 使用 `<当前正式文件名>#<精确章节、operation、schema 或扩展区>`。承担测试的 WU 在完成条件中写 `测试锚点：<当前 point 的正式文件>#<精确章节、operation、example 或测试设计位置>`，不写“后续测试”或“模块阶段补充”。
6. 当前 point 的 WU 全部处理后，从已落盘 WU 汇总关联 REQ、写作动作、权威引用、正式文件与锚点、必要 EV、完成条件和状态，写回该 point，再处理下一个 point。未被 WU 覆盖的已分配 REQ 必须补规划或记录修订，不得直接删除。中断时允许 WU 已写入而 point 汇总未更新，恢复后先从已有 WU 补汇总，不重做这些 WU。

当前上下文中已读且未变化的片段直接复用。不得在开局批量读取全部输入，不得因旧工具结果被清理而重读完整文件；恢复当前 WU 时只补读它缺失的精确位置。仍无法取得必要上下文时保留已有 Plan，返回 `blocked`，说明 point、WU、缺失输入和已写位置，不循环更换工具重读。设计依据本身缺失或冲突则按步骤 7 记录修订项，继续可规划内容；发现时即写入现有 `Revision Items` 表，不等最终汇总才保存。

### 6. 建立写作依赖

全部规划项和工作单元落盘后，统一核对 REQ/测试覆盖、依赖和 point 的 EV 汇总；修正漏项，再执行步骤 7～9 的汇总、定稿和自检。

- ch02～ch07 与 OpenAPI 都直接依据 confirmed Brief、TRD、EV 和各自模板写作，彼此不声明依赖，保持同一 ready wave。
- 跨文件一致性写成稳定章节或 operation 锚点，不通过等待并读取另一份正式产物解决；如果 confirmed 权威不足以唯一确定内容，登记修订项，不增加章节间依赖。
- index 是唯一汇聚项，直接依赖 ch02～ch07 与 OpenAPI 的全部规划项。除 index 外，`依赖项` 必须写 `-`。
- 工作单元只在所属 point 内按顺序执行，不建立工作单元依赖。
- 全部规划项合计覆盖 Brief §1 的全部 REQ、index、ch02～ch07、唯一 OpenAPI 的 paths/schema/三个 `x-sf-` 扩展区。全部带 `测试锚点：` 的工作单元合计覆盖 Brief §1 的全部 REQ；锚点必须位于该工作单元所属 point 独占的正式文件。

### 7. 汇总本轮修订项

先完成全部可规划项，最后一次性返回所有已发现问题。返回前读取 [PEV 修订合同](../cos-overall-design/references/pev-revision-contract.md)。Plan 不做独立预检，不为了穷举问题重新审计设计。

- Brief 与 TRD 冲突、confirmed REQ 没有 TRD 处置、同一对象定义不一致、缺少系统级决定，或缺少使写作单元成立的当前事实时，登记 `RI-NNN + owner: main`。直接受阻项写 `blocked_by_revision`，其依赖项写 `invalidated_by P-NNN`，其他项写 `valid`。
- 当前事实不足时只描述需要核实的单一事实、受影响 REQ/规划项和可能影响；不探索代码，也不判断核实结果是否改变设计语义。
- **非缺口**：不知道代码文件、函数名、测试辅助方法、完整调用链或未来编码方式。

每个问题使用共享合同；Plan 额外在 `affectedRefs` 中写入受影响的 P-NNN、REQ 和权威落点：

```yaml
status: revision_required
revisionItems:
  - id: RI-001
    owner: main
    problem: <缺失或冲突的单一问题>
    evidence: <触发问题的权威或事实依据>
    affectedRefs: [REQ-001, P-001, <权威落点>]
    recommendation: <核实事实，或更新并确认 TRD / Design Brief>
advisories: []
```

### 8. 写入完整 Plan

按 [Plan 模板](templates/overall-design-plan-template.md) 的固定表头在已有 `planPath` 中定稿，已读取的模板复用，不重新覆盖文件。补齐 `building` 阶段暂空的字段，删除模板注释；无修订项时删除 `Revision Items` 节。frontmatter 只记录 `round` 和最终 `status: valid | revision_required`，以下要求用于最终 Plan。

Plan 不记录运行绑定路径。`trdPath`、`briefPath`、`registryPath` 和 `outputDir` 只作为本次规划输入使用，不复制到正文、不添加说明，也不作为后续 Execute 的运行坐标；主流程直接把已绑定路径交给 Execute 进度脚本。

**规划项表**

- `关联 REQ`、`依赖项` 和 `Evidence ID` 的多个值只用半角逗号分隔；空列表写 `-`。
- 每项使用唯一 `P-NNN`，且至少关联一个实际 `REQ-XXX`。
- 每行都是主流程可以原样派发的 Execute 任务坐标；`权威引用` 必须足以让 Execute 定向读取，不复制章节摘要或 Evidence 原文。
- `正式产物落点` 只能指向正式章节、OpenAPI 区域或测试设计锚点，且只能位于该 point 独占的正式文件。OpenAPI point 必须在写作动作、正式产物落点和完成条件的组合中列清实际 path 与 schema 写作对象，不要求把全部对象压入某一列。模板强制但本期不适用的文件，关联使“不适用”成立的 REQ，并在写作动作和完成条件中说明边界。

**Incremental Impact**

- 首次规划及其续写：将全部 P-NNN 写入两行，表示首次完整规划的范围。
- 已有完整 Plan 的增量规划及其续写：不论当前 round，按步骤 2 的判定分别填写 `changed` 和 `invalidated`，与返回的两个 ID 列表一致；各行无对应项时写 `-`。
- `invalidated` 包含 Plan 实际修改项、已确认设计结论变化要求重写的项，以及它们的全部 DAG 下游；允许 `changed` 为 `-` 而 `invalidated` 非空。

**Work Units**

- 每个 `WU-NNN` 只属于一个 `P-NNN`；按表中顺序执行。
- 每个规划项至少包含一个工作单元。工作单元的 REQ、权威引用和 Evidence 必须来自所属规划项，全部工作单元合计完整覆盖所属规划项。
- `写入位置` 只列当前 WU 修改的 `<当前正式文件名>#<位置>`；多个值用半角逗号分隔。
- `写作范围`、`写入位置` 和 `完成条件` 必须足以完成并检查一个连续片段，不复制正文。
- 每条目标 REQ 至少出现在一个完成条件含 `测试锚点：<当前正式文件>#<精确位置>` 的工作单元中；多个 REQ 可共享同一可执行测试锚点。

**Revision Items**：仅存在修订项时，按模板填写步骤 7 汇总的问题。

不得写章节正文、OpenAPI 正文摘要、Evidence 摘录、方案分析、代码锚点清单、REQ 覆盖矩阵、closed evidence 或代码实施步骤。`status: building` 不得作为返回结果。

### 9. 自检并返回

完整 Plan 写入后，由当前 Plan 自行运行确定性校验：

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/plan-overall-design/scripts/selfcheck-overall-design-plan.mjs" --plan <planPath> --brief <briefPath> --registry <registryPath>
```

- 校验器一次返回全部可检测问题；失败结果包含 `issueCount` 和完整 `issues[]`，每项提供 `code` 与 `message`。
- 校验失败时，当前 Plan 必须依据完整 `issues[]` 一次修正全部能够确定性关闭的问题，再运行同一校验。不得只修第一项便返回，也不得把机械错误包装成 `revisionItems` 或交给主流程、新 Plan 实例。
- 修复与复验不限制次数，持续到校验通过。每轮只修改问题实际涉及的 Plan 字段；不得读取校验器源码，不得使用 `head`、`grep`、临时脚本或重新读取 TRD、Brief、Registry 来反推合同，也不得重建未受影响的 DAG。
- 自检阶段只有路径、权限、工具或输入不可读写，或者当前完整 `issues[]` 无法据其 `code + message` 得出任何确定性修正时，才返回技术性 `blocked`。不得仅因校验失败次数较多而停止；若修正后问题集合与 Plan 内容都没有变化，应返回 `blocked` 并说明无法继续推进的具体条件。

## 返回

- `passed`：完整 Plan 已写入、`status: valid` 且确定性校验通过，返回 Plan 路径、`changedPlanItemIds`、`invalidatedPlanItemIds` 和 `revisionItems=[]`。
- `revision_required`：完整 Plan、Incremental Impact 和 Revision Items 已写入且确定性校验通过，返回 `changedPlanItemIds`、`invalidatedPlanItemIds` 并按共享合同返回全部 `RI-NNN`。
- `blocked`：符合本 Skill 规定的输入或自检阻塞条件，或步骤 5 的上下文无法恢复时，返回具体原因、已写位置和解除条件；不得用它表示待其他主体修订的设计问题。

写入、自检并返回后立即结束，不编写正式正文、不修改权威、不启动 Execute 或 Reviewer。
