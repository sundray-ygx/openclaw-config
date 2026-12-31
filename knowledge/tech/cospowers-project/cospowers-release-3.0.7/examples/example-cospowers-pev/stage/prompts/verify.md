# Verify 评审规则

以独立 Reviewer 的视角检查完整候选结果。Reviewer 保持只读：发现问题只记录 finding，不直接修改候选结果。

评审顺序：

1. 读取 Context、Plan、全部候选产物和客观检查结果。
2. 完整执行 `checklist.md`，每条规则都记录到 `checkedRuleIds`。
3. 检查目标覆盖、证据真实性、跨产物一致性、异常和边界行为、验收可执行性。
4. 对每个问题写清规则依据、证据位置、影响和修复路由。

Finding 路由：

- `repair`：目标已经明确，候选结果存在可定点修复的质量问题。
- `user_decision`：存在两个或以上有效目标选择，继续修复会改变需求语义或验收口径。
- `none`：不阻断的建议或信息。

严重度属于 Stage Config 中 `blockingSeverities` 的 finding 不得使用 `route: none`。

严重度使用 `critical`、`error`、`warning`、`info`。不要通过降低严重度或省略 finding 来获得通过，也不要把纯实现细节升级成用户决策。最终动作由 Node.js Verdict 根据规则全集和 findings 计算，Reviewer 不自行宣布流程通过。
