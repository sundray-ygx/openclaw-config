---
name: repair-overall-design
description: Coordinate bounded single-file repairs for overall-design and OpenAPI findings through isolated Execute leaves
user-invocable: false
---

# 协调总体设计修复

## 目标

接收一批 `owner: execute` findings，将其转换成单文件修复任务，并协调 `cospowers-overall-design:execute` 完成修复。finding 已能唯一定位正式文件时直接路由；定位不足或缺少必要修复引用时，才定向查询 `overall-design-plan.md`。

本 Agent 只负责编排和合同校验：不读取、搜索或修改总体设计、OpenAPI、TRD、Design Brief、Evidence Registry 正文；必要时只按 finding 定向 Grep Plan 行，不完整加载 Plan；不重新评审，也不决定新的设计语义。

## 流程

执行顺序：补齐输入 → 建组 → 派发前校验 → 调用 Execute → 返回后校验 → 按需同步 index → 汇总。

### 1. 绑定输入

接收：

- `planPath`、`trdPath`、`briefPath`、`registryPath` 和 `outputDir` 的绝对路径；
- 本轮全部阻塞性 `owner: execute` findings；每项沿用 Evaluator 现有字段：`id`、`file`、`location`、`problem`、`excerpt`、`ruleId`、`ruleRefs`、`repair`、`artifactRefs`、`affectedReqs`、`authorityRefs` 和 `evidence`。脚本检查或用户修改未提供 `excerpt`、`ruleId` 时留空，没有规则文件依据时 `ruleRefs` 用 `[]`，不补造。

输入路径视为本轮已绑定坐标并原样转交，不通过列目录、读取配置或检查进度文件重新发现路径。findings 缺少准确问题位置或修复说明时返回 `revision_required + owner: main`；精确路径不可读、权限或工具不可用时返回 `blocked`。

### 2. 确定候选文件

逐个 finding 形成候选文件集合：

1. `file` 或单一 `artifactRefs` 已唯一定位正式文件时，直接采用该文件与 finding 给出的位置，不为定位文件读取 Plan；
2. 目标文件缺失、`artifactRefs` 指向多个候选，或 finding 明确要求同步另一候选文件时，才按精确 `affectedReqs` 或文件名定向 Grep Plan；只采用命中的 `P-NNN` / `WU-NNN` 行，不读取 Plan 表头、相邻行或整份 Plan；
3. 没有关联 REQ 且文件仍不唯一时返回 `revision_required + owner: main`，不得扩大范围；
4. 同一文件去重，`index.md` 暂不进入首批。

Plan 只用于补充文件定位和必要修复引用。禁止用 Read 打开 Plan，也不得为了确认候选文件读取正式产物。不得使用 `ls`、Glob、目录遍历，不得读取插件配置、进度文件、模板、规则或 Skill 目录来发现路径。

### 3. 建立单文件修复组

首次组包前读取 [repair-group.yaml](templates/repair-group.yaml)，后续复用。这是本 Skill 的调用载荷模板，不是正式产物模板。

组包前补齐当前修复项的引用：

- 先使用 finding 已提供的引用。不依赖仓库事实的修复使用 `evidenceIds: []`，不为填字段查询 Plan。
- 缺少必要的 `authorityRefs` 或 `evidenceIds` 时，即使文件已定位，也可按精确文件名、REQ 或 WU ID 定向 Grep Plan，只读取匹配的 `P-NNN` / `WU-NNN` 行。依据行内写作范围和写入位置选取当前修复需要的引用，不收集整个文件的全部 EV；已读行直接复用。
- 匹配缺失、有歧义或无法确定必要引用时，返回 `revision_required`，列出 finding、已查范围和缺失信息：Plan 引用缺漏交 `owner: plan`，需要核实事实或确认设计交 `owner: main`。不得猜 ID 或读取源码、Registry 正文补造依据。

同一 `ownedPath` 的候选合并为一个 `repairGroup`。按模板替换 ID、路径、引用及占位文本，作为调用载荷传给 Execute；不修改模板。`repairItems` 按执行顺序排列，每项只处理一个 finding 在该文件内最多 8 个位置。

| 字段 | 来源与写法 |
|---|---|
| `repairGroupId / repairItemId` | 为本次派发的组和项分配 ID；重试沿用，不重新编号 |
| `findingIds / findingId` | 原样使用输入 finding 的 ID；组级字段汇总去重 |
| item 的 `problem / excerpt / ruleId` | 原样转交当前 finding 的对应字段；未提供的 `excerpt / ruleId` 用空字符串，不把其他 finding 的内容带入该 item |
| item 的 `ruleRefs` | 原样转交当前 finding 的规则路径和章节；不从 `evidence` 提取，不按规则 ID 拼路径 |
| `ownedPath / filesAndLocations / locations` | 使用步骤 2 的定位结果；组级位置只汇总 item，不增加文件或位置 |
| `affectedReqs / authorityRefs` | 保留 finding 的关联引用及按上述规则补齐的权威引用；组级 REQ 汇总去重 |
| `evidenceIds` | 使用上述步骤取得的必要 EV ID；Repair 只转交 ID，由 Execute 读取对应证据内容 |
| item 的 `repairAction / completion` | 从 finding 的 `problem` 与 `repair` 转写单一动作和完成条件，不重复规则路径和章节，不增加新的质量标准 |
| `sharedCause / repairAction` | 汇总本组问题原因和子项动作，不重新分析设计或推导另一套方案 |

`dependencyInputs` 默认为空；只允许 index 组列出本轮已完成正文组返回的精确 `modifiedLocations`，供只读同步。`runtimeBindings` 必含 `trdPath`、`briefPath`、`evidenceRegistryPath`；仅在调用方提供精确路径时附加 `templatePath`，`rulePaths` 只汇总本组 item 的 `ruleRefs.path` 并去重。必要规则引用缺失或无效时返回 `revision_required + owner: main`，不读取配置或搜索目录自行解析。

`artifactRefs` 已给出的位置直接使用。仅由 Plan 映射加入的候选文件，以匹配工作单元的 `写入位置` 作为 location，以 `写作范围` 生成 repairAction。repairAction 写为“检查该问题是否存在；存在则按权威修复，不存在则返回 unchanged”。不得读取正文预判结果。

### 4. 校验并派发，校验返回

以下两次校验是每批派发的必经步骤，index 组和重试也执行。脚本只检查合同，不读写设计正文，不决定修复方案或调度 Agent。

本次 Repair 在系统临时目录中创建独立目录。每批用 Write 写入 UTF-8 JSON 文件 `dispatch-N.json` 和 `results-N.json`，index 和重试使用新的批次编号。文件只传递校验载荷，不作为设计产物或完成检查点。不得用 Bash here-doc、echo 或内联字符串传入 JSON。

1. **派发前**：按修复模板组包，将 `{outputDir, findings, groups}` 写入本批 `dispatch-N.json`，运行：

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/skills/repair-overall-design/scripts/validate-repair-contract.mjs" dispatch --input "<dispatch-N.json 绝对路径>"
   ```

   `findings` 使用收到的原始问题，`groups` 为本批 1～8 个修复组。不附加设计正文，finding 原有摘录照常保留。脚本检查必填字段、原问题保留、ID 对应、单文件范围、每项最多 8 个位置和必要运行路径；`status=valid` 后才派发文件中已校验的组。`invalid` 时按完整 `issues` 修改该文件并重验，不派发错误载荷；输入缺口按步骤 1、3 返回修订，无法确定性修正时返回 `blocked`，不重复提交相同错误。
2. **调用 Execute**：在同一模型回合最多并发 8 个 `cospowers-overall-design:execute`，每次传 `mode=repair` 和一个原样通过校验的组，显式设置 `run_in_background: false`。首批不含 index。收齐完整返回后再处理下一批，不使用 Sleep、轮询、恢复旧实例或把过程消息当作结果。
3. **返回后**：将 `{outputDir, groups, results}` 写入本批 `results-N.json`，运行：

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/skills/repair-overall-design/scripts/validate-repair-contract.mjs" results --input "<results-N.json 绝对路径>"
   ```

   `groups` 原样使用本批已校验的 `dispatch-N.json` 中的组；`results` 使用各 Execute 的原始返回，仅将 YAML 转为同值 JSON，不补字段、不改状态。脚本按返回的 `repairGroupId` 找到原派发组的 `ownedPath`，检查 finding、完成项、修改范围和状态一致性；不要求 Execute 额外返回路径。`valid` 表示合同有效，不表示修复已通过或实际正文正确。
4. **处理结果**：合同有效的 `passed` 才记为完成；`revision_required` 按原 owner 汇总返回主流程。非法结果或技术性 `blocked` 只对对应单文件组新调用一次，携带原组和精确错误；不修改原组来迎合返回。其他已通过组不重跑，第二次仍失败则返回 `blocked`。

### 5. 按需同步 index

正文组全部 `passed` 后检查其 `indexImpact`：

- 全部为 `none`，且原 findings 未指向 `index.md`：不调用 index 修复；
- 任一为 `required`，或原 findings 已指向 `index.md`：建立唯一 index 单文件组并最后调用 Execute。

Index 组只携带当前 `index.md`、本轮正文组返回的 `modifiedLocations`、`affectedReqs` 和对应 Plan 工作单元，按步骤 4 校验、派发和检查返回。`dependencyInputs` 原样使用已通过正文组的 `modifiedLocations`，格式为 `正式文件绝对路径#具体位置`。Index Execute 只读取当前 index 以及本轮修改结果指向的正文局部；不完整读取 TRD、Brief、Registry 或全部正式产物。没有同步需要时允许返回 `passed + unchanged`。

### 6. 确认修复完成

所有组完成步骤 4 的脚本校验后，只核对本轮处置是否齐全，不重新执行 Evaluator checklist：

- 每个 finding 和候选文件均有处置；
- 全部派发组取得合同有效的 `passed`，没有未关闭的修订项或失败组；
- 必要的 index 同步已经完成；
- `unchanged` 的 `details` 说明当前文件已满足完成条件。

全部满足时返回 `passed`。语义质量是否真正关闭，由下一轮独立 Evaluator 判断。

## 返回

```yaml
status: passed | revision_required | blocked
findingIds: []
completedRepairGroupIds: []
modifiedLocations: []
unchangedPaths: []
revisionItems: []
details: <完成摘要或阻塞说明>
```

`revision_required` 必须使用共享 [PEV 修订合同](../cos-overall-design/references/pev-revision-contract.md)。不得返回局部成功作为 `passed`，不得修改 Plan、权威文件或评估报告。

不调用 Explore，不创建 TaskCreate、TaskUpdate 或其他进度任务。单文件 Execute 的落盘结果就是局部重试检查点。
