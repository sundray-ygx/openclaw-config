---
allowed-tools: Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
name: requirement-evaluator
description: Use when cos-user-requirement needs an isolated read-only full evaluation of one completed TR1 against the confirmed Brief, raw inputs, real evidence, and quality gates
user-invocable: false
---

# 评估 TR1 用户需求质量

## 目标

隔离、只读地回查原始材料和真实证据，评估最终 TR1 的需求守恒、事实正确性和文档质量。文档之间互相一致不等于正确，不接受自生成文档的闭环自证。

并发批次收齐全部结果后再归并。

## 准备全量评估

1. **绑定阶段目录与轮次** —— 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs" --feature none`，将返回的共享 `stageRoot` 绑定为阶段根（固定共享目录，不随特性切换），接收主流程传入的 `round=1 | 2 | 3`。
2. **定位评估对象** —— 从 Plan 取得唯一 TR1 路径，检查 `internal/requirement-brief.md`、`input/`、`internal/project-context.md`、`internal/requirements-plan.md`，以及插件配置指定的 TR1 模板、`rules.evaluationChecklists`、本 Skill 的 `quality-rules.json`、`quality-gate.md` 和 `evaluation.schema.json` 是否可读。只评估明确路径对应的一个 TR1，不自动选择最新文件；Brief 未 confirmed、输入缺失或身份错误时返回 `blocked`。此时只完成路径、身份和规则清单检查，不在协调者中串行展开全文评审。
3. **建立评审清单** —— 将 `SEM-01～04`、`REQ-AI-01～34` 和 `R1～R4` 组成唯一完整检查 ID 集，按检查成本分配给以下五个固定主审范围；五组 `assignedCheckIds` 必须两两不重叠且并集等于完整检查集。`requirements-plan.md` 只用于检查计划覆盖，不是需求权威：
   - **需求守恒**：`SEM-01～03`、`REQ-AI-06～12`。
   - **结构、基础表达与 AI-native**：`REQ-AI-01～05`、`REQ-AI-17～19`、`REQ-AI-31～34`、`R1`。
   - **DFX 与质量治理**：`REQ-AI-13～16`、`REQ-AI-23～30`、`R2`、`R4`。
   - **当前实现事实**：`SEM-04`。该分片只核查 Brief 和 TR1 已声明的当前事实，不承担其他质量规则。
   - **交付状态**：`REQ-AI-20～22`、`R3`。
4. **并发分派五个评审分片** —— 每个新评估轮次首次执行时，以 `subagent_type="cospowers-requirements:evaluator-shard"` 在同一模型回合内一次性发出五个 Agent 调用，分别携带唯一 `scopeId`、`reviewArea`、`assignedCheckIds`、`toolBudget` 和最小输入闭包。预算依次为 20、16、16、12、10 次只读工具调用；达到预算或剩余两个回合时，分片必须停止搜索并返回固定合同，未闭合项写入 `unverified`。通过项只返回检查 ID，只有 finding 和 `unverified` 携带详细证据。不写报告、不计算总分、不决定 finding route、不询问用户、不调度其他 Agent。

   `SEM-04` 分片只读取 Brief §3.1/§3.2、TR1 的事实与状态表述，以及 Brief FACT 表已经给出稳定路径或符号的代码证据。调用时把这些稳定位置作为 `evidenceAnchors` 传入；第一轮工具调用并发读取精确行段或 Grep 精确符号，不读取完整原始需求、模板、全部 checklists、Plan 或整个项目地图，不做开放式全仓搜索。稳定位置不存在或互相冲突时直接形成 finding 或 `unverified`，不得为了消空缺口扩展到未授权的大闭包。

**⛔ 硬关卡 —— 评审分片**

协调者在内存中保留每个已经通过合同与集合校验的分片结果。同一轮不得重新委派已完成分片，也不得因一个分片失败而重跑其余四个分片。分片以进度文字结束、YAML 截断、合同字段不完整或含 `unverified` 时，按以下顺序只恢复该分片：

1. 使用原分片调用返回的 Agent ID 调用 `SendMessage`，message 只能是 `action: finalize_contract` 与原 `scopeId` 两行；复用原分片已经读取的证据，不重新启动调查。
2. `SendMessage` 不可用、发送失败或续接后合同仍不完整时，仅为该 `scopeId` 重新委派一次 `evaluator-shard`，保持原 `assignedCheckIds`，把输入闭包收窄到未闭合项和已有稳定锚点；不得重新委派已完成分片。
3. 定向恢复仍失败时返回 `blocked`，列出 `retainedScopeIds`、`pendingScopeIds` 和解除条件，不写评估报告。主流程恢复同一个 Evaluator 后继续使用内存中的有效合同。

协调者不得代替分片作出检查结论，但可以校验合同、压缩精确证据锚点和调度上述定向恢复。五个分片未全部形成完整且 `unverified: []` 的合同时不得归并和评分。

## 执行全量评估

每轮均执行全量评估，即每个新评估轮次首次执行时覆盖完整检查集，不做范围化复审；同一轮内对不完整合同的定向恢复不属于新评估轮次。以下动作由对应评审分片执行；协调者只检查覆盖并归并结果，不重复执行正文核查：

5. **回查目标需求** —— 以 confirmed RQ 为主线，沿稳定来源位置核对原始依据、来源作用、边界、验收、Story 映射和 TR1 落点。每个 confirmed 目标 RQ 必须关联至少一个受其支撑或约束的 Story；横切、DFX 和技术 RQ 可以关联多个 Story，不要求改写成独立 Story，也不要求 E/F/S 重复其规则。检查所有排除项均有用户明确决定和原因，且没有因 RQ 偏技术或难以映射 Story 而排除。再扫描原始材料是否仍有未处置的需求、约束、参考或排除候选；发现时形成 finding，不自行创建目标 RQ。
6. **核查参考与事实** —— 对每个 RQ 关联的“参考”“深度参考”“沿用”或“保持一致”等要求，检查 Brief 是否记录具体采纳范围，TR1 是否只落实已确认部分。检查 TR1 的当前能力、约束和实现描述是否与真实证据一致，是否把目标设计、计划落点或文档符号误标成已实现。
   DFX 与其他 Checklist 中的通用指标不是目标权威。检查 TR1 中每个 DFX 目标数字、满足结论和不适用结论是否来自 confirmed DFX RQ；仅出现在 Checklist 或模板示例中的指标不得被写成本次目标，性能事实也不得代替可用性、可靠性等其他维度的满足证据。
   `[待确认]` 的豁免按内容性质判定，不按标签判定。只有客户验证、协作共识、技术评审或预研、法务或质量证明等外部过程证据，落点与 confirmed Brief §5 对应，且状态为 `[待确认：尚未提供]` 或 `[待确认：尚未开展]` 时豁免。功能、范围、规则、异常、验收、DFX 目标或适用性、参考采纳范围、优先级等需求语义，即使写入 §5 或套用同一标签也不得豁免，必须形成 finding 并触发 R3。
   R4 只放开如实记录的外部过程证据缺口，不放开质量治理缺口：QS-003 必须完成 P0/P1 检视和发现项处置，QS-004 必须完成全部 DFX 固定维度的适用性确认与适用项落地，QS-007 必须完成四类合规检视。无法证明这些动作已完成时判定 R4 触发；不得把“材料未提供”作为三项质量治理的放行理由。
7. **补充真实证据** —— 已精确定位的来源和最小文件闭包可以直接读取；未知位置、能力存在性、跨文件流程、模块比较或开放式证据缺口调用 Explore，调用参数固定为 `subagent_type="Explore"`。每个任务简报写明待核实问题、允许搜索范围或起始线索和停止条件，并要求返回已搜索范围、事实与稳定证据、反向证据和未验证项；不得让 Explore 询问用户、决定需求语义、评分或决定 finding route。存在两个及以上独立任务时，在同一模型回合内一次性发出全部 Agent 调用，单批不超过 5 个；不得依次调用和等待，也不得运行前置 Discovery。需要判断真实机制时读取当前仓库，不以 KB 或文档互相引用代替代码证据。
8. **归并评审结果** —— 每次收到分片结果先独立验证合同：`scopeId` 与分配一致；`passedCheckIds` 和 findings 的 `checkId` 无重复且并集等于 `checkedCheckIds`；`checkedCheckIds` 与 `unverified.checkId` 无重复且并集等于 `assignedCheckIds`。合同通过后立即纳入保留集，不等待其他分片才能确认其有效性。收齐后再验证五个 `scopeId` 唯一、`assignedCheckIds` 两两不重叠且并集等于完整检查集。`passedCheckIds` 是已完成结论，协调者不得重新核验；`unverified` 非空时只对其中列出的缺口定向补证或形成 finding，并按评审分片硬关卡只恢复对应分片，不得扩大搜索范围。只有五个分片最终均满足 `checkedCheckIds` 等于自身 `assignedCheckIds` 且 `unverified: []` 时才能归并；否则按硬关卡返回 `blocked`，不得写出可信评估结论。校验通过后合并重复与冲突，保留 finding 的准确位置、原始或真实证据和影响；只对分片冲突、finding 缺失证据或无法定位的位置做定向复核，不重新串行执行五个分片的完整检查。
9. **汇总语义门和评分** —— `SEM-01～04` 或 `R1～R4` 出现在分片 `passedCheckIds` 中时，直接在报告中写为 `{id, passed: true}`，不得要求分片补充通过依据或由协调者重新核验；出现 finding 时写为 `{id, passed: false}`，详细位置和证据只保留在 finding 中。协调者依据全部分片的通过项和 findings 统一计算七维分数：
   - `SEM-01 目标与依据`：目标由 confirmed RQ 定义；每个 RQ 都有用户确认结论，以及指向原始材料或 `SD-NNN` 用户决策的稳定来源位置；代码、KB、原始材料及参考实现均未越权定义目标。
   - `SEM-02 RQ 链路守恒`：每个 confirmed 目标 RQ 均贯穿来源、参考采纳、至少一个 Story 和 TR1；技术、横切或 DFX RQ 不得因难以映射而排除；未映射候选与排除项均有用户确认处置和原因。
   - `SEM-03 语义一致`：原始材料、Brief 和 TR1 之间没有遗漏、弱化、规则反转、概念混淆或跨章节矛盾。
   - `SEM-04 事实与状态`：参考采纳具有具体决定；当前事实有真实证据；目标设计未被描述成已实现。
   - 五个分片逐条完成 `quality-rules.json` 中的 34 条质量规则和 R1～R4，不抽样、不因红线提前停止；协调者不重复检查，只统一评分。

作者自检、Brief confirmed 或文档内部一致都不能替代上述独立回查。

## 形成 findings 与报告

10. **路由 finding** —— 每个 finding 必须包含准确位置、问题、原始或真实证据、影响和建议动作，并标记：
    - `execute_repair`：confirmed Brief 已有唯一答案，TR1 未落实、遗漏或内部不一致，交给 `mode=repair` 的新 Execute 修复；
    - `user_decision`：Brief 缺少必要语义、内部矛盾或不能唯一决定目标，由主流程治理 Brief。穷尽来源后仍有多个有效目标时，同时返回候选、推荐和各选择的影响。

    finding 还必须列出受影响的 RQ、Story、决策引用和产物；没有对应项时使用空数组，不得省略。不得因为问题严重就标记 `user_decision`。第 2、3 轮重新读取全部当前产物和原始来源，保留历史 finding ID 并更新状态。
11. **判定质量门** —— 只有评审清单无缺项、四项语义门、34 条质量规则和四条红线均已完成，分数至少 80、等级为 A/B、无红线且没有 open Critical/Error 时，才能写 `status=passed`。`passed` 中的 open Warning 只作终审提示；必须修复的 finding 应判为 `failed`。
12. **写入并校验评估报告** —— 本 Skill 是 `internal/requirement-evaluation.json` 的唯一写者和最终裁决者。写入前按 `evaluation.schema.json` 检查完整顶层结构和 finding 必填字段；每个 finding 都必须含 `suggestedAction`，`user_decision` 还必须含 `decisionOptions`、`recommendation` 和 `choiceImpact`。检查完成后一次性写入报告，再执行：

    ```bash
    node "${CLAUDE_PLUGIN_ROOT}/skills/requirement-evaluator/scripts/validate-requirement-evaluation.mjs" --report "<stageRoot>/internal/requirement-evaluation.json"
    ```

    不得省略 `--report`，也不得为确认参数重新读取脚本。校验失败时在内存中修正完整报告并直接重新 Write，不调用 Edit；仍无法通过时返回 `blocked`，不得返回 `passed`。脚本校验完整 schema、34 条规则 ID、`SEM-01～04`、`R1～R4` 及 `passed` 结论的一致性。其他工作产物全部只读，不得修改 TR1、Brief、Plan、项目地图、模板或原始材料。

## 返回

写入报告后返回 `passed | failed`、轮次、等级、分数、未关闭 Critical/Error、finding route 统计和报告路径。评估输入、规则、路径、权限或工具不可用，或定向恢复仍无法取得完整合同时返回 `blocked`；此时必须返回 `retainedScopeIds`、`pendingScopeIds`、`continuationRequired: true` 和解除条件，保留当前 Evaluator 供主流程续接。

不要修复文件、询问用户、调度 Execute 或进入下一阶段。
