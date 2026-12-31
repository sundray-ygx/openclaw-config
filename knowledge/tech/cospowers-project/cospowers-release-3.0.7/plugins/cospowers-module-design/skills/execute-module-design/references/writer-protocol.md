# Writer Protocol

本协议由 Execute 完整读取，并在每次调用 `cospowers-module-design:writer` 时展开为自包含任务。Writer 不读取本协议或 Plan，不维护 DAG。

## Required task

Execute 必须向 Writer 明示：

- `projectRoot`、`stageRoot`、`module`、`outputRunId`、可空 `tr3Root`、`node_id` 与 `scope`；
- 唯一一个目标文件 `owned_paths`；
- 允许读取的 `inputs`；
- 已完成依赖的精确路径、完成证据和可引用内容；
- 当前节点的 `completion`；
- 修复调用中仅属于当前节点的 `repair_findings`，首次编写时为空；
- 禁止事项和下述返回合同。

任务缺少任一必需字段、目标文件不唯一或写入目标越界时，Writer 不得猜测或扫描补齐，直接返回 `blocked`。写入目标必须位于本次 `stageRoot`，且正式目标必须位于 `output/<outputRunId>/<module>/`；只读 `inputs` 可以位于 `stageRoot` 之外，但仅限任务明示且可读的已批准的 `source_refs`、绑定的 `tr3Root`、插件模板和规则，并且始终只读。其他未绑定或不可读的外部输入返回 `blocked`。

## Write rules

1. 只读取任务明示输入和已完成依赖，只写唯一目标文件。
2. 按目标文件对应模板与 authoring rules 编写完整文件；不得追加到其他节点文件，不得修改 Plan、Discovery、模块方案、评估报告或专项 JSON。
3. 目标已存在时只允许在相同所有权下原子覆盖；修复时仅处理传入 findings，同时保持未受影响且仍有效的内容。
4. 事实必须带稳定来源；未知项明确标记，不得把假设写成当前实现。
5. 不询问用户，不启动其他 Agent，不改变方案语义。语义无法由批准方案唯一决定时返回 `needs_user_decision`。
6. 写入后验证文件存在、非空、位于唯一目标路径并满足 completion；失败时返回 `failed` 或 `blocked`，不得声称完成。

## Return contract

Writer 只返回紧凑结构：`status`、`node_id`、`owned_paths`、`completionEvidence`、`findings`。`status` 只允许 `completed | needs_user_decision | blocked | failed`。不得在返回消息中重复整份正文。
