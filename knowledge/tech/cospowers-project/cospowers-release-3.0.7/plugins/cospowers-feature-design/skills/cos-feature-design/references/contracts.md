# 调用与文件约定

## 绑定

Discovery、P、E、V 接收三项绑定：`projectRoot`、`runId`、`requirementsPath`。`requirementsPath` 是整份系统需求文件或含 index.md 的输出目录。主流程首次绑定后不切换来源；恢复时沿用原绑定。

主流程向子角色附带已解析的 `stageRoot`，各角色及其派生任务原样传递并使用，不自行拼接默认产物根。机械脚本从 `projectRoot` 调用同一解析器定位阶段目录，不新增路径参数。

`stageRoot` 由入口解析器返回，`docsRoot` 基座默认 `.cospowers`(可配 `paths.docsRoot`)；阶段默认产物根 `.cospowers/<feature>/docs/3-feature-design`(特性)或 `.cospowers/docs/3-feature-design`(遗留)，与其他阶段一致：`input/` 与 `internal/` 为阶段级共享，正式产物按轮次放在 `output/<runId>/`。`runId` 使用 `YYYY-MM-DD-<特性名>-NN`（特性名仅限字母、数字、连字符与下划线，不得包含路径分隔符；`NN` 为 01～99 两位序号，取 `output/` 下不存在的最小序号，序号耗尽返回 blocked），恢复已有 run 沿用原 `runId`，不覆盖旧任务。所有角色先核对路径；写入前解析符号链接后的真实路径，写入不得越出本次目录。系统需求和代码库始终只读。

| 本次 run 内路径（`output/` 前缀位于 `output/<runId>/`，`internal/` 前缀位于阶段 `internal/`） | 写者 | 用途 |
|---|---|---|
| `input/<runId>-init-feature.md` | 主流程 | 背景简报，记录三项绑定、代码根、补充材料和适用项目规则路径 |
| `internal/discovery-context.md` | Discovery，返回后由主流程补充 | 项目地图与后续核实事实 |
| `output/方案选型.md` | 主流程 | 设计依据，顶部 `approval: pending / confirmed / autorun_simulated` |
| `internal/plan.json` | P | 写作任务，不保存 E 的运行状态 |
| `internal/fmea-analysis.md` | FMEA | 适用时生成的分析表及评分依据 |
| `internal/reviews/round-N/review-<checkId>.md` | 对应 Reviewer | 逐项评审记录，每个 checkId 一个文件；同一分片含多个检查时逐检查各写一个文件 |
| `internal/evaluation.json` | V | 最新整体报告，含 round |
| `output/` 下的 index、ch02、ch03、ch04、ch05 和 openapi.yaml | E 调度的对应 Writer | 六份正式正文与契约文件 |
| index 的文档状态字段 | 主流程 | 写者表唯一例外：仅在 V 通过且用户确认后由主流程更新为「已批准」，不改其余正文；autorun 下由主流程按覆盖规则代理确认后同样更新 |

模板与规则由 `cospowers-master` 统一管理并随会话启动同步到项目根 `.cospowers/`，与总设/模设/微设同机制：模板在 `.cospowers/templates/3-feature-design/`；公共写作要求在 `.cospowers/rules/3-feature-design/authoring-rules.md`；评审 checklist 与通用规范在 `.cospowers/rules/3-feature-design/rules/` 下的 `design-review/`、`business/`、`dfx/`。项目专用规范由主流程在背景简报列出精确路径，未提供时只使用统一下发的模板、checklist 和内置检查，不搜索旧阶段规则目录作为替代。

落盘产物面向读者：删除模板中给写作者的指引（`[图示规范]`、`AI 生成要求`、填空提示等，用完即删）；`index.md` 的「文档目录」节与需求落点（§1.5）保留并回填，章节标题保持模板原样。

已读取且未变化的片段可复用。恢复或压缩后按任务中的路径和章节定向重读，不重跑完整探索。依赖旧上下文仍无法取得必需事实时返回缺口，不循环换工具通读。

## Plan

JSON 顶层为 `status: building | ready`、三项绑定及 `tasks`。每项任务包含：

```json
{
  "id": "structure",
  "writer": "writer",
  "file": "output/ch03-结构设计.md",
  "dependsOn": [],
  "units": [
    {
      "scope": "本单元需要完成的设计内容和需求编号",
      "target": "负责文件内的章节",
      "inputs": [{"path": "绝对文件路径", "section": "相关章节或明确的整份短文件"}]
    }
  ],
  "completion": "可检查的完成条件"
}
```

`writer` 只有 `writer | fmea`。每个文件一个任务、一个写者；`units` 按写入顺序排列，每次只处理当前单元。任务依赖必须存在且无环。输入引用其他任务产物时须声明依赖，输入不可指向其他 run。

方案不归 Writer 修改。index 最后汇总各正式产物；接口清单依赖 OpenAPI；FMEA 依赖流程设计，DFX 在需要 FMEA 时依赖其结果。其余依赖只按真实读取需要建立。

## 返回与修复

P、E 和叶子写者返回 `status: completed | needs_user_decision | blocked`、`details` 和相关产物路径。P 返回计划路径；E 返回本次完成文件及未完成任务；叶子写者返回 taskId、file、完成依据。`completed` 必须表示本角色工作已落盘且自检通过，不表示阶段整体完成。

V 返回与 `internal/evaluation.json` 相同的 JSON，以下仅展示字段形状；完整报告须包含评审规则中的全部检查，不可只复制示例中的 FD-REQ：

```json
{
  "runId": "本次特性 run 的 runId，与调用绑定一致",
  "round": 1,
  "status": "passed",
  "checks": [{"id": "FD-REQ", "verdict": "pass", "details": "检查依据与结论", "refs": ["文件与章节"]}],
  "findings": [],
  "score": 100,
  "grade": "A",
  "details": "整体结论"
}
```

V 状态为 `passed | failed | blocked`；单项 `verdict` 为 `pass | fail | not_applicable`，不适用须说明原因。未检查完的结果不能用于通过判定。完整检查集合与计分方式见 V 的评审规则。

每条 finding 包含 `id`、`checkId`、`severity`（Critical / Error / Warning / Info）、`dimension`、`route`（execute_repair / user_decision）、`file`、`location`、`problem`、`evidence`、`repair`、`relatedFiles`。证据写路径和具体观察；语义 finding 引用 checklist 时必须附文件与条目号（如 `.cospowers/rules/3-feature-design/rules/design-review/design-04-high-level-design-checklist.md §1.1`）。`file`、`relatedFiles` 使用本次 run 内相对路径（`output/` 前缀位于 `output/<runId>/`，`internal/` 前缀位于阶段 `internal/`）；不得只返回抽象建议。

主流程优先消费本次返回；返回截断时可读取同一 run、同一轮刚写入的报告并校验，不把历史报告当成本次评审。E 修复调用增加 `mode: repair` 和本次完整 `findings`；只传 execute_repair。存在 user_decision 时先关闭方案问题，再重新 PEV，不混入正文修复。

作者自检不能代替 V。技术阻塞或无合法最终返回时报告具体缺口，停止当前自动循环；明确解除条件后新建调用恢复，不把启动通知当作完成。
