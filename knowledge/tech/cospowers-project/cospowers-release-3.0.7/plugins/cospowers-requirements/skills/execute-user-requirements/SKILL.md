---
allowed-tools: Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
name: execute-user-requirements
description: Use when cos-user-requirement has a confirmed requirement Brief and valid Markdown plan and needs one foreground invocation to author or repair the complete TR1
user-invocable: false
---

# 编写用户需求文档

## 目标

在一次调用中编写或修复并自检整份 TR1，完整承接 confirmed Brief 中的目标 RQ 和 E/F/S。权威语义已经关闭；主动补齐事实和写作细节，不向用户提问，也不把未决语义留进正文。

并发批次收齐全部结果后再归并。

## 准备写作

1. **绑定并检查输入** —— 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs" --feature none`，将返回的共享 `stageRoot` 绑定为阶段根（固定共享目录，不随特性切换），接收主流程传入的 `mode=author | repair`。两种模式都先读取 `internal/requirements-plan.md` 以取得唯一目标 TR1 路径，并确认 `internal/requirement-brief.md` 为 confirmed、目标路径位于 `output/`、配置和写权限有效。`mode=author` 完整读取 Brief、Plan 及 `templates.ai-requirement`、`rules.authoring`、`rules.authoringChecklists` 指定的文件，再按 Plan 的证据交接表读取 `input/`、`internal/project-context.md` 和真实来源中的精确位置，不重新扫描整个输入或仓库；`mode=repair` 改为读取本轮 findings、受影响的 Brief/RQ/SD/E/F/S 位置和当前 TR1 的相关正文。所有路径均从固定阶段坐标、配置和 Plan 取得，不执行目录发现，也不重新读取已预加载的本 Skill。条件不满足时返回 `blocked`，不得自行选择路径或写入部分产物。
2. **建立全文理解** —— 仅在 `mode=author` 执行。以目标 RQ 为主线沿稳定来源位置回查原始依据，再核对参考采纳边界、Story 映射和 Plan 落点。通过 Epic、Feature、Story 组织价值层次、用户场景和验收落点，不从 E/F/S 复制或推导新的需求规则。
3. **补齐写作证据** —— `closed` 项只读取交接的精确位置，不重新定位或探索同一问题；`execute_verify` 项按交接任务调用 Explore，调用参数固定为 `subagent_type="Explore"`。只有精确位置不可读、结论冲突或写作中出现新的开放式事实缺口时，才新增 Explore。每个任务简报写明待核实问题、允许搜索范围或起始线索和停止条件，并要求返回已搜索范围、事实与稳定证据、反向证据和未验证项；不得让 Explore 询问用户或决定需求语义。存在两个及以上独立任务时，在同一模型回合内一次性发出全部 Agent 调用，单批不超过 5 个；不得依次调用和等待，也不得运行前置 Discovery。正文采用当前事实或参考机制前，必须读取真实仓库或稳定原始来源，KB 只作导航。

## 编写并校验 TR1

所有正文遵循：

- Remove all mannered prose.
- When a literal phrase is available, use it.

4. **初始化正式产物** —— 仅在 `mode=author` 执行。从 TR1 模板初始化 Plan 指定的日期化 TR1。本 Skill 只修改该文件，不得修改 Brief、Plan、项目地图、模板、规则、checklists 或原始材料。
5. **连续完成正文** —— 仅在 `mode=author` 执行。按 Plan 的业务价值链和章节蓝图连续完成全文，自主选择连续写入批次，中途不等待逐项指令。保持用户需求层表达，不下沉为 API、类、表或部署设计。
6. **执行机械校验** —— 运行以下脚本；失败时根据问题清单修复 TR1 并重跑，校验通过后才能返回：

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/skills/execute-user-requirements/scripts/validate-tr1.mjs"
   ```

   脚本只检查文件身份、模板结构、目标 RQ/Story 落点、占位符和待确认标记。需求守恒、事实正确性、参考采纳边界和 DFX 完整性由后续独立 Evaluator 评估，Execute 不为此重新读取完整 Brief。

## 修复评估问题

`mode=repair` 时，主流程同时传入本轮完整 findings；Brief 已更新时还传入受影响的 RQ、SD 和 E/F/S 位置。除定位唯一 TR1 路径和核对 Brief 状态外，只读取这些权威变更、当前 TR1 的受影响正文和本轮 findings，不重复读取完整 Brief、Plan 或评估报告：

1. 按主流程提供的已确定结论和完整修复集修改 TR1；修复要求尚无唯一答案或与 confirmed Brief 冲突时返回 `blocked`。
2. 以 finding 的位置、证据、影响范围和建议动作为起点，扫描整份 TR1 的同类问题，一次性修复全部受影响落点，不只修改报告指出的单点。
3. 不修改 Brief、Plan、评估报告、项目地图、模板或原始材料；修复要求与当前 confirmed Brief 冲突时返回 `blocked`，不得自行选择。
4. 修复后重新执行机械校验，返回已处理 finding ID、修改位置和校验摘要，本次调用随即结束。

Brief 中经用户确认的 RQ 是唯一需求语义权威。原始材料只用于沿 RQ 来源位置回查依据、遗漏和弱化；项目地图和 KB 只用于导航；Read 和 Explore 只取得事实，不得把代码现状或参考实现升级为目标。Brief §5 的外部过程证据按真实状态写为 `已提供`、`[待确认：尚未提供]`、`[待确认：尚未开展]` 或 `不适用：原因`；不得编造客户、人员、日期、评审、验证或外部系统结论。

填写规则只用于按模板表达和自检 confirmed Brief，不定义需求语义。只有 Brief 已确认的 DFX 目标、指标或不适用结论才能写入 TR1；不得从 Checklist 示例、L0/L1 基线或模板示例新增目标数字，也不得用其他维度的事实证明某项 DFX 已满足。

## 返回

- `mode=author` 完成时返回 `completed`、TR1 路径、紧凑校验摘要，以及每个目标 `RQ-NNNN` 的实际 TR1 落点，本次调用随即结束。
- `mode=repair` 完成时返回 `completed`，并附已处理 finding ID 和全部修改位置，本次调用随即结束。
- 输入、模板、规则、路径、权限或工具不可用时返回 `blocked`，列出解除条件。

不得返回 `needs_user_decision`，也不要询问用户、启动 Evaluator 或路由下一阶段。
