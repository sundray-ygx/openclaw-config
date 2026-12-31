# auto-test 执行契约

`auto-test` 只消费 `schemas/execute-context.schema.json` 中 `taskType=testing` 的上下文；capability 即本 skill 名，由 execute-tdd-loop 按 test-Lx 配置 spawn。

## 路由

- `framework=mcp`：调用 `auto-test-mcp`。
- `framework=rf`：调用 `auto-test-rf`。
- `framework=claw`：调用 `auto-test-claw`。

`framework` 现在可选：存在且为 `mcp|rf|claw` 时路由对应引擎；缺失时无法选择引擎，写 `technical_failed` 并提示「auto-test 需要 framework 或改用自定义 test skill」。执行期不再询问测试框架。

每次调用只路由一个执行引擎并执行一次。下游可以准备测试环境、运行测试、解析原始输出并保存证据，但不得修复产品代码或启动测试重试闭环。

## 结果

把 `schemas/test-execution-result.schema.json` 写到 context 的 `capabilityResultPath`。测试命令成功运行但存在失败用例时，仍写 `status=completed`，并在 `summary.failed` 中记录数量；只有测试工具、连接、配置或环境导致测试无法完成时写 `technical_failed`。日志、报告和失败堆栈只通过 artifacts 路径引用，不写进返回正文。

`completed` 只表示测试执行完成，不表示 gate PASS。Checker 独立读取源码和测试产物生成 fragment，PEV verdict 是唯一裁决源。
