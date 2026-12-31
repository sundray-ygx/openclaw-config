# PEV 修订合同

Plan、Execute（协调与文件写作）、总 V 和最终评估报告只使用以下三个流程状态：

```yaml
status: passed | revision_required | blocked
revisionItems:
  - id: RI-NNN
    owner: main | plan | execute
    problem: <需要关闭的单一问题>
    evidence: <已知依据或失败证据>
    affectedRefs: []
    recommendation: <下一步动作>
advisories: []
```

## 状态

- `passed`：当前职责已经完整完成，`revisionItems` 必须为空。
- `revision_required`：当前职责已经完成检查，但至少一个问题需要其他主体修订；`revisionItems` 必须非空。
- `blocked`：仅用于路径、权限、工具或输入不可读写等技术条件，必须返回阻塞原因和解除条件；不得用它表示设计、规划或正文质量问题。

## Owner

- `main`：需要主流程组织事实核实、补充外部证据、修正运行合同，或更新并确认 TRD / Design Brief。仓库事实由主流程按目标调用 Explore 核实并登记；外部材料仍走 External evidence 合同，不进入 Registry。设计语义变化后重新进入 Plan；只有证据变化时从受影响步骤继续。
- `plan`：confirmed 权威已经充分，但 Plan 的任务坐标、依赖或完成条件需要修订。交新的 Plan 实例处理。
- `execute`：权威与 Plan 已有唯一答案，正式总体设计或 OpenAPI 需要修订。主流程把完整 findings 交统一 Repair；Repair 依据 `artifactRefs`、`affectedReqs` 和 Plan 编排单文件 Execute，并按需最后同步 `index.md`。

`user_decision` 不是返回状态；主流程处理 `owner: main` 时按问题内容决定是否需要用户确认。外部证据同样由 `owner: main` 承接。非阻塞建议只进入 `advisories`，不得伪装成修订项。

## 完整性

- 每个修订项只描述一个可关闭问题，保留准确证据和受影响引用。
- 同一问题不得分配给多个 owner。
- 调用方只在全部修订项关闭后继续下一阶段。
- 不得返回 `plan_gap`、`authority_gap`、`fact_gap`、`user_decision`、`execute_repair` 或 `external_evidence` 等旧流程状态或路由。
