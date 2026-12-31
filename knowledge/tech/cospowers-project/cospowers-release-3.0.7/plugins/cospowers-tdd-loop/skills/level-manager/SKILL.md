---
name: level-manager
description: 多层 TDD 的内部确定性状态管理器。仅由 cos-tdd-development 调用，用于选择下一动作、校验 Level 结果与晋级凭证、检测 stale/停滞/耗尽，并执行显式 resume 或 abort；不执行任何 Level 工作。
user-invocable: false
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# level-manager

调用 `${CLAUDE_PLUGIN_ROOT}/scripts/level_manager.js`，不要用自然语言模拟状态转换。

## 权限边界

- 只管理 L1-L2 的顺序、状态、attempt、round、identity、晋级和中断。
- 不规划、编码、构建、部署、测试、修复或调用任意未配置 Skill。
- 不解析 Markdown 或 agent 结论。
- 不把受控中断视为 PASS。

## 路径契约

上层通过 `tdd_paths.js --project-root <projectRoot> --workflow-run-id <workflowRunId>` 取得 `stageRoot`、`initReceiptPath` 和 `statePath`；Manager 与消费者使用返回的路径。

- 只从 `<stageRoot>/output/<encoded-workflowRunId>/init-result.json` 定位 `config`、冻结 `tasks` 和 `testConfig`。`init --config/--tasks` 若提供非 locator 登记的 canonical 项目路径，立即拒绝；不回退到插件配置或调用方任意文件。
- state 的唯一位置是 `<stageRoot>/output/<encoded-workflowRunId>/state.json`。该目录是本次运行的 `runRoot`；`environment-proof.json`、`final-result.json` 和上层生成的 `final-report.md` 都只能位于此处。
- action 的 `artifactRoot` 固定为 `<runRoot>/<Lx>/attempt-<n>/round-<n>/`。Manager 先在其中持久化 action envelope，并返回 canonical `envelopePath`、`resultPath` 等字段；所有消费者必须原样使用，不能把结果写到自选路径。

## 命令

- `init`：验证 init-result locator、冻结 tasks、配置和 Level gate，计算 gate.required checker identity，在 canonical state 路径创建原子 state。
- `next`：返回且仅返回下一条 invoke_extension、run_level、stop 或 complete。L2 run_level 的 taskType 恒为 terminal `testing`（L1 恒 coding），并通过 `execute.plan` 表达修复轮的前置 coding 步（`[{type:'coding'}]`）；不携带或选择 Skill 名称。
- `extension-complete`：完成当前 round 的 Pre/Post。Post 消费 `schemas/post-result.schema.json`，登记可选 analysis；**Post 只做分析、不再决定下一轮类型**（下一轮 plan 由 executePolicy(initial/retry) 推导）。
- `extension-record`：消费 `schemas/finally-result.schema.json`。Finally 只在 Level 已 passed 后运行；完成前阻止下一 Level，但不撤销 promotion。
- `record`：按 verdict 退出码与 proof 推进、重试或中断。
- `resume`：只接受 `<runRoot>/environment-proof.json` 并显式恢复；Level LOOP 中断从最早 stale Level 新建 attempt，Finally 中断继续同一 passed Level 和 actionId。
- `abort`：显式终止，写 `aborted`。
- `report`：只向 `<runRoot>/final-result.json` 投影最终机器结果，不改变裁决。

Pre 每轮派发；Post 仅在 RETRY 后派发；Finally 在 PASS 后派发一次。Finally 必须自行解决其清理或检查引入的问题，写 action 指定的 resultPath，并仅在 `checksPassed=true` 时返回 completed。它可通过 receipt 把 PASS 时 source 转换为**本级**新的 accepted source（只刷本级；兄弟 passed Level 走 gate-first 惰性仲裁）；该转换不重跑已完成 Level。

`cos-tdd-init` 生成的 Finally 默认使用公共 Skill `cospowers-tdd-loop:cos-code-review`（选中 L2 时 `finally-L1` 为空，代码评审收口到 `finally-L2`）。Manager 只冻结并派发配置中的 canonical 名称，不搜索或组合其他检查 Skill。

`activeAction` 将结果绑定到唯一合法的 Level/run/round/actionId。重复读取返回相同 action；Finally Skill 必须按 actionId 幂等，防止崩溃重放重复产生副作用。

每个 Level 的 initialTaskType/retryTaskType 来自冻结配置。L2 首轮恒为纯 testing 首测（validateConfig 强制 `initialTaskType=testing`）；RETRY 后的轮次按 retryTaskType 推导 `execute.plan`：coding ⇒ 一个 `[coding→testing]` 修复轮（coding 修复与 terminal testing 合在同一 round，round 只 +1）；testing ⇒ 纯重测轮。testing 的 execute.skills 由冻结的 `extensions.test-Lx` 决定（空则回退 `auto-test`），capability 映射由 Execute 适配层完成；Level Manager 不认识或接受任意 Skill 名称。

L2 的 round 是 **gate 单元**，`functional-tests.sh` 默认是 brief 型 gate：每轮都以绿 testing 步的 execute-brief 判 PASS（round1 纯 testing；RETRY 后每轮为 coding+testing 修复轮），不再有独立 coding-only round，也不再有交替收敛。默认 `gate.max_rounds=3` ⇒ 首测 + 至多 2 次自动修复，需更多修复调大 L2 gate `max_rounds`（retry=testing 表示只重测不改码）。

**兄弟 passed Level 的 source 差异走 gate-first 惰性仲裁**：`record`/finally 不再仅凭 acceptedSource 差异 reset 兄弟；`next` 在无活跃 Level 的收口边界，对 acceptedSourceIdentity ≠ state.sourceIdentity 的 passed 兄弟先跑其自己的冻结聚合 gate（`run_sibling_gate.js`，L1→unit-tests.sh）——通过 → 刷 acceptedSource、保留 promotion 不重跑；失败 / 无可运行 gate / 技术失败 → reset stale 重跑（fail-closed）。`currentExecuteTaskType` 语义 = terminal 类型（L2=testing、L1=coding），不随轮次 toggle。

任何输入缺失、结果畸形、tasks/gate/checker identity 或 run/round 不一致都返回非零并保持 fail-closed。
