---
name: cos-task-decompose
description: 将 Feature Design、Module Design、Micro Design 或用户直接事项分解为可供 TDD 消费的三件套计划，编排 Decompose 的 Plan、Execute、Verify、Repair 与发布。
allowed-tools: Read Grep Glob Write Edit Bash(node *) AskUserQuestion Agent(cospowers-decompose:explore) Agent(cospowers-decompose:plan) Agent(cospowers-decompose:execute) Agent(cospowers-decompose:evaluator) Agent(cospowers-decompose:repair)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# Decompose

将 Feature Design、Module Design、Micro Design 或用户直接事项分解为可供 TDD 消费的三件套计划。[workflow-contract.md](references/workflow-contract.md) 是输入绑定、路径、角色调用、阶段推进和发布的唯一生命周期合同。

## 启动输入与固定工作区

启动时运行 `node "<pluginRoot>/scripts/paths.mjs"`，取得 `projectRoot`、`docsRoot`、`stageRoot` 三个绝对路径；命令非零退出时报告实际路径和错误并停止，不自行向上查找项目根或改拼路径。本阶段的 `internal/` 与 `output/` 全部位于 `stageRoot` 下，本次调用全程复用，不重新解析。随后解析绝对 `pluginRoot`，完整读取 [output-contract.md](references/output-contract.md) 与 [workflow-contract.md](references/workflow-contract.md)。按 workflow 在创建 run 前以 `feature-design > module-design > micro-design > request-driven` 定位并校验输入，同时确定本次 Plan 的 evidence scope；随后创建当前 run，冻结 `Design source`、`designRoot` 和 scope。PEV 不得重新发现输入，路径、owner 和 route 均直接采用 workflow。

## 编排入口

完整执行 workflow，不在此复述固定 prompt、角色职责、Explore-or-Read、同步/异步分支、产物复验、轮次或 route。预加载的角色 Skill 拥有各角色行为与输出协议；主 Agent 不从仓库分析中重建影子合同。

Plan、Execute summary 与正式三件套遵循 workflow/output contract 的中文写作约定；路径、代码标识符、技术术语和协议字面量保留原文。

Publisher 成功后，当前流程只允许最终回复报告 Evaluator 结果、发布结果、output 路径，以及最终 `notes` 中的 `accepted-gap:`；没有 accepted gap 时不增加空章节，`documentation-note:` 不对外报告。workflow 判定为保守发布时，再按其固定字段逐项报告未解决 findings。不得再启动通用 verification agent、再做语义裁决、保存 memory、修改任务状态或其他插件产物，也不得运行与交付无关的 Git 或仓库巡检。

## 机械入口

```sh
node "<pluginRoot>/skills/cos-task-decompose/scripts/publish-plan.mjs" --project-root "<projectRoot>" --run-id "<runId>"
```

命令失败时报告解析后的 `pluginRoot` 并停止，不得搜索替代脚本或把路径退化为 `/skills/...`。上面的 publisher 命令只在 Evaluator 正常通过，或第三次 Repair 后按 workflow 保守发布时执行。`publish-plan.mjs` 是唯一 finalizer；它会重新渲染并完成最终机械校验，但不读取 Evaluator 报告。
