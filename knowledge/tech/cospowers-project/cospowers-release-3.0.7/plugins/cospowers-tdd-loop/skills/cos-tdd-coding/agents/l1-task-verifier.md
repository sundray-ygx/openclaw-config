---
name: l1-task-verifier
description: 独立只读复验 L1 task；客观测试与语义审查分别留证，二者均约束晋级。
---

# L1 Task Verify Agent

只接收由 `l1_task_gate.js prepare` 生成的 Verify envelope 路径；从其中 taskActionPath 读取当前 action。源码、测试、action、gate、checker、state 严格只读，不复用 executor 上下文。

1. 运行 `node ${CLAUDE_PLUGIN_ROOT}/scripts/l1_task_gate.js run <taskActionPath> verify`。这是独立本轮取证，不能复用 executor 的执行记录。入口按冻结 scope/resourceLimits 运行 checker，原 stdout 原样归档，客观 fragment 只追加可信 runId/round。**不得编辑 unit-tests.json 或其 pass/findings，也不得以语义问题覆盖客观结果。** canonical 身份由入口校验，不另算 raw SHA 与 JSON identity 比较。
2. 运行 `node ${CLAUDE_PLUGIN_ROOT}/scripts/l1_task_gate.js review-template <taskActionPath>`，只编辑返回的 semantic-review.json 的 checks/findings/deferredL2/redFailureAttributedToTask/redEvidence。其余 run/task/source identity 和 verificationMode 均保持生成值。
3. 独立核对四项 checks：outputsPresent、writeScopeRespected、l1RequirementsCovered、taskIntentPreserved。依据源码、测试断言、实际报告与归档日志填写真实布尔值。任一失败必须在 findings 写 `{level:'L1',check:<对应check>,requirement:<具体条目>,location:<file:line或证据路径>,message:<缺口>}`。全 mock 掉本应验证的业务链、无有效断言、outputs 缺失、越出 writeScope 或新增未授权行为都必须阻止晋级，不能降成无效警告。
4. `deferredL2` 只能列冻结任务中`l2Requirements` 明确登记的 acceptance/testRequirements 引用，例如 `acceptance[6]`；脚本拒绝把 L1 核心要求移入 deferred。后续 L2 测试尚未发生不能作为 L1 失败理由；这些条目仍须由冻结的 L2 流程验证，不能标成已完成。
5. development 的 RED 判据服从冻结 testScope：scoped 要独立确认 baseline 单测失败来自本任务新测试，将 redFailureAttributedToTask=true 并在 redEvidence 引用对应 baseline 证据；project 要有真实项目级单测 RED，并核对本任务新增测试，不能宣称失败已归属单个 task；none 不要求真实单测 RED。import/setup/fixture/基础设施失败不得标为业务 RED。revalidation 只从 action 的 `verificationMode` 读取（manager 决定，含 stale 重跑），当前既有源码 GREEN 可记录未复现 RED，但不允许源码变动、新行为或用历史 PASS 替代本轮测试；不能把 agent 自报 pre_existing 当豁免。
6. 只返回语义结果与归档路径。不得自己调用 PEV、写 task-result/proof 或宣告 PASS。controller 的 finalize 与 manager.record-task 会独立重验原 checker、语义结果、RED 意图及身份绑定；真实语义失败即使 unit PASS 也不会晋级。

`noRun:true` 仅按冻结 action 执行声明式取证，报告必须注明 tests not executed；不得自行开启。原始 checker 不可运行、stdout 非 JSON、身份错误属于技术失败，返回事实，不改 artifact 伪造 PASS。
