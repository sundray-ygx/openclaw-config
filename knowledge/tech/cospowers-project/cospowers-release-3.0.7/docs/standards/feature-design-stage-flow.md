# 特性设计阶段流程标准（feature-design）

本文是 `cospowers-feature-design` 阶段的权威流程标准，对应 SOP：`feature-development`（系统需求 → 特性设计 → 计划 → 编码初始化 → 编码）。

## 1. 目标与权威链

一份系统需求对应一个特性，整体承接并产出一套完整设计；特性可以涉及多个模块。不区分 detail/brief，不按模块分别运行完整流程，不要求先有总体设计。本阶段不修改或调用旧总设（overall-design）、概设（module-design）流程。

权威顺序：当前系统需求（`<docsRoot>/2-system-requirements/output/` 的确认输出；`2-system-requirements` 是 system-requirements 阶段的默认产物段，若该阶段在 `stage-config.json` 的 `stages.system-requirements.outdir` 配了 outdir，取配置值；未配则用默认 `2-system-requirements`）定义目标；代码和知识库描述现状；**用户确认的 `output/方案选型.md` 是 PEV 唯一设计语义权威**（顶部 `approval: pending/confirmed/autorun_simulated`：交互模式用户统一确认后写 `confirmed`，autorun 模式主流程代理确认后写 `autorun_simulated`；方案变化先恢复 pending 再重新确认）。不建立 TRD、Design Brief、EV Registry，不设独立数据库文档或 Cross 角色（跨模块一致性并入集中评审的 FD-STRUCT/FD-API 检查）。

## 2. 统一运行绑定

Discovery、Plan、Execute、Evaluator 接收三项绑定：`projectRoot`、`runId`、`requirementsPath`。

```text
stageRoot  = <docsRoot>/3-feature-design/
runId      = YYYY-MM-DD-<特性名>-NN（NN 为 output/ 下不存在的最小两位序号）
outputRoot = <stageRoot>/output/<runId>/
```

`projectRoot`、`docsRoot`、`stageRoot` 三个根由 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"` 输出，本次调用全程复用，不重新解析。`docsRoot` 按特性解析为 `.cospowers/<feature>/docs`，遗留模式为 `.cospowers/docs`；`stageRoot = <docsRoot>/3-feature-design`。主流程向各角色及派生任务下发 `stageRoot`。脚本从收到的 `projectRoot` 自行解析同一产物根做归属校验；命令行的项目根和需求来源使用绝对路径，`--run` 传 `runId`，阶段根不出现在参数里。

**stage-first 布局**（与其他阶段一致）：`input/` 与 `internal/` 为阶段级共享，正式产物按轮次放在 `output/<runId>/`。run 目录必须是绝对、可读、无符号链接的普通目录；单 run 目录可整体归档或移除，归档不影响 `internal/` 中的最新工作区。

本阶段运行模式由项目根 `.cospowers/stage-config.json` 的 `autorun` 决定，入口 Skill 加载时经注入脚本取得：`autorun=false` 按用户交互确认执行，澄清、方案统一确认与用户确认阶段均等待用户答复；`autorun=true` 时主流程作为用户决策代理，按注入的无人值守覆盖规则完成澄清、方案确认与正式产物确认，不提问、不等待，机械门与质量门不因此放宽。特性设计每 run 只处理一个特性，无多模块循环场景。恢复时沿用原绑定，不重新选择输入。

## 3. 产物与所有权（每文件唯一写者）

| 路径（`output/` 前缀位于 `output/<runId>/`，其余位于阶段目录） | 写者 |
|---|---|
| `input/<runId>-init-feature.md` | 主流程（背景简报） |
| `internal/discovery-context.md` | Discovery（返回后主流程可补充事实） |
| `output/方案选型.md` | 主流程（唯一审批门，`approval: pending/confirmed/autorun_simulated`） |
| `internal/plan.json` | Plan（写作任务 DAG，`writer` 只有 `writer | fmea`） |
| `internal/fmea-analysis.md` | FMEA（适用时） |
| `internal/reviews/round-N/review-N.md` | 对应 Reviewer |
| `internal/evaluation.json` | Evaluator（最新整体报告） |
| `output/` 下 index.md、ch02-对外接口.md、ch03-结构设计.md、ch04-流程设计.md、ch05-DFX特性设计.md、openapi.yaml | Execute 调度的对应 Writer |

模板与规则由 `cospowers-master` 统一管理并随会话启动同步到项目根（`.cospowers/templates/3-feature-design/`、`.cospowers/rules/3-feature-design/`），与总设/模设/微设同机制；不搜索旧阶段规则目录。

## 4. 质量门（FD 检查体系）

- **FD-PRE 机械门**：`scripts/check-design.mjs` 的 `plan` / `output` / `report` 三个子命令校验方案已确认（`confirmed` 或 `autorun_simulated`）、7 件产物齐全、Plan 绑定/所有权/依赖合法、报告结构与计分一致。
- **六项语义检查**：FD-REQ / FD-STRUCT / FD-API / FD-FLOW / FD-DFX / FD-FMEA，依据 master 统一下发的 checklist（`.cospowers/rules/3-feature-design/rules/design-review/` 的 design-01~06 与 `模块设计规范.md`，源头逐字节取自 cospowers-module-design，由仓库测试守卫）驱动，条目与新模板章节的落点映射见 `skills/evaluate-feature-design/references/review.md`。
- **计分**：五维权重 feasibility 35% / testability 25% / requirements 20% / standards 15% / architecture 5%；扣分 Critical -40 / Error -20 / Warning -8 / Info -0；A ≥95、B ≥80、C ≥65、D <65，存在 Critical 即 F。passed 需无 Critical/Error、无失败检查且总分 ≥80。
- **修复链**：仅正文问题走 Execute（mode: repair）后复评；含 user_decision 先关闭方案问题再重新 PEV。最多三轮有效评估，第三轮仍失败停止自动修复。V 通过后进入用户确认阶段。

进入用户确认阶段后，之前的阶段流程结束。用户要求修改时，主流程直接修改正式产物，展示修改结果并继续等待用户确认。用户确认后，阶段返回 `completed`。确认后才把 index 文档状态更新为已批准。无人值守（`autorun=true`）时不设用户等待：主流程按注入的覆盖规则代理本次确认并在交接摘要记录依据，代理后同样返回 `completed` 并更新 index 状态；代理确认不能模拟或代替 V 的质量通过。

## 5. 与下游交接

`<docsRoot>/3-feature-design/output/` 是 Decompose 的 feature-design 输入源。Decompose 按 `feature-design > module-design > micro-design > request-driven` 的固定优先级绑定：Feature 绑定 `output/` 下的 run 目录，正式文档为该 run 目录内的 index、方案选型、ch02～ch05 与 openapi.yaml，质量结论为阶段级 `internal/evaluation.json`。项目同时存在新旧设计输出且需 Decompose 继续消费旧 module-design 输出时，归档（移除）对应的 `3-feature-design/output/<runId>` 目录即可。

## 6. 与旧流程的关系

`3-overall-design`、`4-module-design` 目录与插件并行保留，本阶段不读写它们；老 SOP（design、module-development、incremental 等）不变。两条路线产出的设计目录互不影响。
