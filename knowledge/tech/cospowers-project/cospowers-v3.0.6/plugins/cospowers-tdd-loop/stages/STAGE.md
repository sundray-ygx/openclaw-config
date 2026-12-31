---
stage: tdd-development
stage_kind: autonomous
human_review: off
inputs:
  tasks: 调用方显式提供且 immutable=true 的 tasks.json
outputs:
  workflow_result: final-result.json
---

# TDD Development Stage

公共入口固定为 `cos-tdd-development`。入口按配置选择 L1-L2，由确定性 level-manager 串联；本文件只声明插件阶段边界，不承担循环或裁决。

- L1：`cos-tdd-coding` 对冻结 task 执行独立 Execute→Verify 单测 TDD；所有 task PASS 后，收口逐个执行冻结的 L1 checker（默认 `unit-tests.sh`；init 可为同一 Level 声明多个）作为聚合 gate，各自 stdout 原样写为 round 目录 fragment，全部通过才合成 L1 PASS proof。
- L2：`tdd-loop` 每次只执行一个 Level round，按 Execute→Evidence→verdict 运行；RETRY 后由顶层执行可选 Post，再进入下一轮 Pre。
- `stages/levels/Lx/gate.json` 是各层功能轮次上限与 required checker 的唯一来源。
- checker 继续按 `stages/verifiers/`、`stages/checklists/` 和既有 rubric/aggregate 规则加载；gate identity 同时绑定解析到的 checker 资产。
- `final-result.json` 只由 state 投影；Markdown 报告不能推进状态。

顶层 `gate.json` 仅供既有 PEV stage-lint 接口保持完整。多层晋级以 Level gate 的 PASS proof 和 `level_manager.js` 校验为准。
