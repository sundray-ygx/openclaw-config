---
name: execute-overall-design
description: Use when one leaf Execute must author one validated overall-design Plan point or repair one bounded finding group
user-invocable: false
---

# 执行总体设计写作任务

## 目标

每次调用只完成一个封闭任务：

- `mode=author`：执行已通过 Plan 自检的一个 `P-NNN`，只写该 point 的唯一 `ownedPath`。
- `mode=repair`：执行一个单文件 `repairGroup`，只修改该组唯一 `ownedPath` 中 `repairItems` 列出的正式产物位置。

边界：只写正式产物；不调度其他 Agent；不读取完整 Plan；不修改 TRD、Design Brief、Evidence Registry 或进度文件；不询问用户；不决定新的设计语义。返回后立即结束。

所有正文遵循：

- Remove all mannered prose.
- When a literal phrase is available, use it.

## 执行流程

1. **绑定任务**

   `mode=author` 接收脚本生成、Execute 协调 Agent 原样传入的一个 point；`mode=repair` 接收 Repair 编排的一个单文件 `repairGroup`。以下字段均为输入，不由 Execute 重新规划或组包。

   | 输入用途 | author | repair |
   |---|---|---|
   | 身份与任务 | `pointId`、`action`、`affectedReqs` | `repairGroupId`、`findingIds`、`sharedCause`、`affectedReqs`、`repairAction` |
   | 唯一写入文件与范围 | `ownedPath`、`anchors`、`completion` | `ownedPath`、单文件 `filesAndLocations` |
   | 有序执行单元 | `workUnits`：逐个 WU 写作 | `repairItems`：逐个 item 修复 |
   | 权威与事实引用 | point 汇总的 `authorityRefs`、`evidenceIds`；实际读取使用当前 WU 的引用 | 使用当前 item 的 `authorityRefs`、`evidenceIds` |
   | 只读依赖 | `dependencyInputs`：只有 index point 可读取依赖文件 | `dependencyInputs`：通常为空，只有 index 修复组可列出本轮已完成的精确修改位置 |
   | 运行路径 | `runtimeBindings`：`trdPath`、`briefPath`、`evidenceRegistryPath`、单一 `templatePath`、当前 point 的 `rulePaths` | `runtimeBindings`：`trdPath`、`briefPath`、`evidenceRegistryPath`，确实需要时才提供单一 `templatePath` 和 `rulePaths` |

   - 每个 `workUnits` 项包含：`workUnitId`、`affectedReqs`、`scope`、`targetAnchors`、`authorityRefs`、`evidenceIds`、`completion`。
   - 每个 `repairItems` 项包含：`repairItemId`、`findingId`、原问题 `problem`、原摘录 `excerpt`、`ruleId`、`ruleRefs`、最多 8 个 `locations`、`authorityRefs`、`evidenceIds`、单一 `repairAction`、`completion`。`ruleRefs` 每项为 `{path, section}`；没有原摘录或规则 ID 时相应字段为空字符串，没有规则文件依据时引用为空数组。

   绑定失败时：

   - `workUnits[]` 字段缺失：返回 `revision_required + owner: main`；
   - repair 同步位置不完整、包含多个正式文件或 item 超出 `ownedPath`：返回 `revision_required + owner: main`；
   - 路径不可读写、author 包含多个 `ownedPath` 或 repair 位置超出正式输出目录：返回 `blocked`。

2. **读取当前任务上下文**

   绑定后，author 按步骤 3 执行，repair 按步骤 4 执行，不执行另一模式。每进入一个 WU 或 item，按本节读取该单元需要的上下文；完成后按步骤 5 返回。

   - author 不预读 point 级权威和 Evidence。进入一个 WU 后，只使用该 WU 的 `authorityRefs` 和 `evidenceIds`；写入并检查后再进入下一个 WU。
   - **权威** —— 在 `briefPath` 和 `trdPath` 中分别定位 `authorityRefs`；author 使用当前工作单元的值，只读取命中的连续行、表项或段落。不得完整读取两份文件，不追溯 TR1、TR2、原始材料或本阶段 `input/`。
   - **事实** —— 以 `evidenceIds` 为唯一过滤条件；author 使用当前工作单元的值，从 `evidenceRegistryPath` 取回对应条目。不得整份读取 Registry、读取未列出的 EV，或搜索代码、项目地图和 KB。
   - **写作资源**
     - author 只读取 `templatePath` 和 `rulePaths`：先搜索当前 WU 涉及的结构、字段或规则，再有界读取对应片段；复用已读的公共要求，不在开局完整读取模板和规范。
     - repair 仅在修复项涉及结构或规范时读取任务给定的 `templatePath` 和 `rulePaths`。
     - ch06 可以读取任务附带的 DFX `rulePaths`，但只采用 confirmed TRD 已确认适用的维度和条目。
     - OpenAPI 只读取其 `rulePaths` 中的 API 与 OpenAPI 规范。
     - 禁止自行选择、替换或补充模板和规则。
   - **DFX 规则边界** —— 权威优先级固定为 `confirmed TRD / Design Brief > Plan > DFX 规则 > 模板示例`。
     - 规则只用于补充章节结构、分析角度、非数值化验证方法和异常类别，或落实权威已确认采用的规则 ID 与具体结论。
     - 不得从规则直接新增或改变指标、阈值、SLA、保留时长、告警等级、演练频率、拓扑、机制选型、适用性、强制程度或风险接受边界；不得把测试或代码阶段条目写成已经完成。
     - 只处理当前工作单元的 TRD/Brief 已明确适用的规则条目；其他条目忽略，不写入正文，也不形成修订项。已确认适用的条目仍缺少唯一结论时返回 `revision_required + owner: main`；规则与 confirmed 权威不一致时按权威写入，由 Evaluator 独立判断合规性。
   - **依赖** —— 非 index point 的 `dependencyInputs` 必须为空。只有 index point 读取其中列出的全部已完成正式文件，以生成汇总和追溯。

   只使用任务给定的绝对路径：

   - 禁止使用 `ls`、`Glob`、递归搜索或读取 Skill 目录来寻找替代输入；
   - 同一来源的同一连续范围只读取一次，不因工具输出被截断或上下文清理重读整份文件；缺少当前 WU 必需片段时，只补读该精确位置，不改用 Bash、`sed` 等工具重复取回同一内容；
   - 保留命中表项和长行的完整内容，不用 `cut` 或按列截断缩短输入；输出过大时缩小行范围或按字段提取完整条目；
   - 除步骤 5 指定的修订合同外，任务未列出的路径一律不读取。

   - 无法定位必需权威或 Evidence：返回 `revision_required + owner: plan`；
   - 精确权威彼此冲突或不能唯一决定目标时返回 `revision_required + owner: main`；
   - 上下文清理后，若无法通过已落盘内容和当前 WU 的精确缺失位置恢复，返回 `blocked`，在 `details` 写明 WU、缺失输入和已写位置；不得循环更换工具重读；
   - 禁止扩大读取范围。

3. **执行 author**

   - 按 `workUnits` 顺序执行。当前 WU 的输入齐全后，立即调用 Write/Edit 写入 `targetAnchors`，不先读取后续 WU 的权威、EV、模板或规则。
   - 一个 WU 完成一次写入和 `completion` 检查后，才能读取下一个 WU。不得合并多个 WU 后一次写入。
   - 当前 WU 涉及安全、启动、升级交付或性能资源时，按其完成条件展开必要说明：威胁与已有措施的映射、启动顺序与依赖、已确认发布方式下的验证与回滚步骤、模块对系统指标和资源约束的承接。现有启动流程和依赖引用 EV；本次新增或调整的启动顺序按已确认的 TRD/Brief 编写。沿用或不适用的结论写明依据，不只写“见上文”或罗列章节名；不新增一轮评审。
   - 上述说明只展开已确认设计和已核实事实，不新增指标、资源上限、部署方式或风险接受结论。需要新决定、权威冲突或输入引用不足时，按步骤 2 返回对应修订项，不用假设或占位文字完成 WU。
   - OpenAPI 首个 WU 先写最小文档骨架和当前接口，后续 WU 增量写入。接口允许引用后续 schema WU 将定义的 `$ref`；当前 WU 检查接口字段、响应和示例，不为补齐 schema 提前读取后续 WU。全部 WU 写完后统一检查 `$ref` 均可解析、schema 和扩展区齐全，再返回 `passed`。
   - 工具调用之间不得复述输入、输出草稿或展开写作推演。过程消息最多两句。
   - 技术中断后重新调用时，按 `ownedPath` 和各单元的 `completion` 识别已完成单元。已完成单元不重读、不重写；从第一个未完成单元继续。
   - 全部工作单元完成后，再按 point 的 `action`、`affectedReqs`、anchors 和 `completion` 做一次文件级收口。
   - 目标方案写成待实现设计；当前实现事实只使用本任务列出的 fresh EV。
   - 不读取或修改其他 point 的正式文件，`dependencyInputs` 除外；依赖文件只读。
   - 写完后检查：文件非空；anchors 满足；completion 满足。不运行 Plan、自检、进度、全局输出或 Reviewer 脚本。

4. **执行 repair**

   - 以单文件 `ownedPath` 和 `filesAndLocations` 为唯一写入范围，按 `repairItems` 顺序逐项修复。不得先扫描完整文件或预读全部 item。
   - 每个 item 从首个 `location` 开始：在 `ownedPath` 内精确 Grep 位置或锚点，再读取命中位置周围的最小连续范围。不得对 `ownedPath` 执行无范围 Read；每次 Read 最多 120 行。需要相邻内容时，再读取一个有边界的连续范围。
   - 每个 item 只读取其 `locations`、相关 REQ 在 Brief 中的精确表项、TRD 精确落点和必需 EV：
     - 权威引用先按 `authorityRefs` 精确 Grep，再只读取命中的段落或表项，不读取大段 TRD / Brief；
     - Evidence 只按该 item 的 `evidenceIds` 定位单条 Registry entry，不整份读取 Registry；
     - 规则只按当前 item 的 `ruleRefs.path` 和 `ruleRefs.section` 定位并读取相应小节，路径必须列入组级 `rulePaths`；不完整读取规则文件，不读取其他 item 的规则，不从文字猜路径。必要规则引用缺失时返回 `revision_required + owner: main`，不交 Plan 补路径；
     - 模板只在结构性修复时读取与目标位置对应的片段。
   - 同一调用内复用已读取的重叠位置。当前 item 修改完成且 `completion` 通过后，再进入下一项。
   - 重试时先检查当前 item 的 `completion`。已满足的 item 记为完成，不重读权威、不重写正文。未完成 item 从给定位置开始；行号漂移时，只在 `ownedPath` 内使用当前 item 的 `excerpt`、`problem` 和已有锚点定位；摘录来自其他文件时不要求在本文件命中，不搜索其他文件。
   - 若给定 location、authorityRef、evidenceId 或 ruleId 无法在授权文件中精确定位，返回 `revision_required`；不得改为整文件读取、列目录或开放式搜索。
   - 原 Plan 未单列某个修复位置不构成问题。需要同步修改其他正式文件时，返回 `revision_required + owner: main`。主流程按原 finding 的 `artifactRefs` 重建对应单文件组；Execute 不扩大范围。
   - index 修复组可以读取 `dependencyInputs` 指向的正文局部，只用于同步 index；不得读取未列出的文件或位置。
   - 修复要求没有权威中的唯一答案时返回 `revision_required + owner: main`；缺少关联 REQ、权威引用或必需 EV 时返回 `revision_required + owner: plan`。
   - 完成本文件后，判断实际修改是否影响 `index.md` 的链接、摘要、REQ 追溯或产物清单。只返回 `indexImpact: required | none` 和理由；不读取或修改 index。没有实际修改时返回 `none`。
   - 不创建 TaskCreate、TaskUpdate 或其他进度任务；文件和 item 的落盘状态就是重试检查点。

5. **返回封闭结果**

   只返回当前模式对应的合同；禁止过程消息和其他状态。按以下来源填写，不在返回中复制正文或整份输入：

   | 字段类型 | 填写方式 |
   |---|---|
   | 身份 | author 原样返回 `mode / pointId / ownedPath`；repair 原样返回 `mode / repairGroupId / findingIds` |
   | 执行记录 | author 的 `coveredReqs / completedWorkUnitIds / usedEvidenceIds / completedAnchors`，repair 的 `completedRepairItemIds / modifiedLocations`，只记录实际完成或使用的内容 |
   | 修复判断 | `unchanged` 表示本次是否没有实际修改；`indexImpact / indexImpactReason` 按步骤 4 填写，不为判断而读取 index |
   | 状态与问题 | 完成返回 `passed`；需其他主体修订返回 `revision_required`；技术阻塞返回 `blocked`。`details` 写摘要或阻塞原因，不重复展开问题列表 |

   `passed` 时 `revisionItems` 为空；`revision_required` 时必须非空，按下文修订合同填写。没有非阻塞建议时 `advisories: []`，不为填字段新增建议。

   author 返回：

   ```yaml
   status: passed | revision_required | blocked
   mode: author
   pointId: P-NNN
   ownedPath: <原样返回>
   coveredReqs: []
   completedWorkUnitIds: []
   usedEvidenceIds: []
   completedAnchors: []
   revisionItems: []
   advisories: []
   details: <完成摘要或阻塞说明>
   ```

   repair 返回：

   ```yaml
   status: passed | revision_required | blocked
   mode: repair
   repairGroupId: RG-NNN
   findingIds: []
   completedRepairItemIds: []
   modifiedLocations: []
   unchanged: true | false
   indexImpact: required | none
   indexImpactReason: <影响说明；none 时说明无影响>
   revisionItems: []
   advisories: []
   details: <完成摘要或阻塞说明>
   ```

   返回 `revision_required` 前读取 [PEV 修订合同](../cos-overall-design/references/pev-revision-contract.md)，已读取时复用。按合同填写非空 `revisionItems`，并补充：

   - `owner: plan`：`affectedRefs` 列出受影响 P-NNN 或 REQ；
   - `owner: main`：说明主流程需要修正调用合同、核实事实或更新权威。

   repair 的 `modifiedLocations` 使用 `ownedPath#具体位置` 字符串数组，保留 `ownedPath` 绝对路径，只列本次实际修改；`unchanged: true` 时为空。幂等重试中已满足的 item 仍写入 `completedRepairItemIds`。禁止启动 Reviewer 或建议阶段路由。
