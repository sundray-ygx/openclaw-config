---
name: auto-test
description: 根据显式 PEV Execute 上下文路由 MCP/TP、Robot Framework、testclaw pytest 执行引擎，执行一次测试并输出标准化结果与原始证据；不得分类失败、修改产品代码、自动重试或宣布 PASS。
user-invocable: false
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# auto-test

核对 TDD 初始化凭据时，以 context 的 `inputs.source` 和 `workflowRunId` 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/tdd_paths.js" --project-root "<inputs.source>" --workflow-run-id "<workflowRunId>"`，使用返回的 `projectRoot`、`stageRoot` 和 `initReceiptPath`。解析命令失败时返回 `technical_failed`。向执行引擎传入 `projectRoot` 和 `taskOutputDir=context.artifactRoot`；本轮证据不写入独立调用的 auto-test 任务目录。

只执行测试。把失败分析交给 Post-Lx，把质量判断交给用户配置的 Checker，把代码编写交给 `cos-tdd-coding`。

## 职责边界

- 负责：识别一个测试框架、调用一个对应执行引擎、运行一次测试、记录全量用例状态和原始证据、写结构化结果。
- 不负责：失败分类、差距分析、代码或用例修复、部署产品代码、自动重试、多轮收敛、Dashboard、PEV verdict、Level 推进。
- 测试失败是有效执行结果，不是技术失败，也不触发本 Skill 内部重试。
- `status=completed` 只表示测试执行完成，不表示用例全通过或 Level PASS。

## 输入契约

1. 只接收 `execute-context.json` 路径，不接收上游正文。
2. 运行：

   ```sh
   node ${CLAUDE_PLUGIN_ROOT}/scripts/validate_execute_context.js <execute-context.json>
   ```

3. 只接受 `taskType=testing`；capability 即本 skill 名（由 execute-tdd-loop 按 test-Lx 配置 spawn）。framework 与 inputs.testConfig 均为可选：framework 存在时用于路由执行引擎，缺失时本 skill 无法选择引擎，写 `technical_failed` 并明确提示「auto-test 需要 framework 或改用自定义 test skill」。tasks 必须与 `<stageRoot>/output/<workflowRunId 经 percent-encoding 的目录>/init-result.json` 登记值完全一致；从 context 读取上一轮 fragments/analysis，不要猜 cwd、替换配置或补载其他 Skill。
4. 使用 context 的 runId、round、artifactRoot、capabilityResultPath 和 sourceIdentity，不自行生成身份字段。

路由与输出要求读取 [execution-contract.md](references/execution-contract.md)。不要读取 `unified-config.md` 中的独立调用、分类、修复、轮次或 Dashboard 章节来扩张职责。

## 执行

1. 只使用 context 中已经冻结的 framework 选择执行引擎：
   - MCP/TP → `auto-test-mcp`
   - Robot Framework → `auto-test-rf`
   - testclaw pytest → `auto-test-claw`
2. 只调用选中的一个执行引擎一次，透传动态路径上下文与测试参数。
3. 要求执行引擎运行测试并产出 `case_status.json` 和原始输出/日志路径。允许解析测试结果以形成统计，但不得进行根因分类或修改产品代码。
4. 将 `schemas/test-execution-result.schema.json` 形状的小型结果原子写到 context.capabilityResultPath；写入与 context 相同的 sourceIdentity，日志、报告和失败堆栈只通过 context.artifactRoot 内的 artifacts 绝对路径引用：
   - 测试已完整运行：`status=completed`，无论 failed 是否为 0；
   - 测试因工具、连接、配置或环境未能完整运行：`status=technical_failed`。
5. 运行 `node ${CLAUDE_PLUGIN_ROOT}/scripts/validate_test_execution_result.js <context.capabilityResultPath> <execute-context.json>`；校验失败视为 technical failure，不得交给 Checker 猜测。
6. 返回结果路径。不要读取 Checker fragment，不调用 verdict，不决定下一轮。

## 禁止事项

- 禁止调用任何代码修复能力。
- 禁止因为失败用例再次运行测试；重试只能由外层 Level 状态机发起。
- 禁止生成或更新 analysis、round_stats、修复记录和 Dashboard。
- 禁止把 `summary.failed=0` 转写为 PASS；Checker 必须独立取证。
