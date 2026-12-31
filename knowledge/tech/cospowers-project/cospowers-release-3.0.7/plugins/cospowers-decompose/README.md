# cospowers-decompose

`/cospowers-decompose:cos-task-decompose` 每次创建新的 Decompose run，把完整 Feature Design、Module Design、Micro Design 发布批次或用户直接事项分解为 TDD 可消费的冻结三件套：

```text
<stageRoot>                           # = <docsRoot>/5-task-decompose
├── internal/<runId>/
│   ├── input-context.md
│   ├── decisions.md
│   ├── decompose-plan.md
│   ├── execute-exploration-summary.md
│   ├── evaluation.json
│   └── draft/{implementation-plan.md,task-graph.md,tasks.json}
└── output/<runId>/{implementation-plan.md,task-graph.md,tasks.json}
```

`runId` 使用 `YYYY-MM-DD-<project>-NN`。主 Skill 启动时运行 `scripts/paths.mjs` 取得 `projectRoot`、`docsRoot`、`stageRoot`；`docsRoot` 基座默认 `.cospowers`(可配 `paths.docsRoot`)，本阶段默认产物根 `stageRoot = <docsRoot>/5-task-decompose`(特性模式含 `<feature>` 段)，若 `stage-config.json` 的 `stages.task-decompose.outdir` 配了 outdir 则取配置值，`stageRoot` 由解析器返回。Skill、Agent 与脚本都不自行拼装。主 Skill 在创建 run 前按 `3-feature-design > 4-module-design > 4-micro-design > 用户事项` 选择并冻结输入；Execute 以 Plan 物化为主，只对完整消费 Plan 后新发现的明确缺口做增量探索。所有 internal 和正式 output 都写入上述 `stageRoot`。

工作流保持 Plan → Execute → Verify。Plan 只维护一个 `decompose-plan.md`；Execute 完整读取后生成 draft，并在当前调用内修完机械问题。每个 task 必填唯一 `repository`；同一 `projectRoot` 目录树内优先使用 `.` 或 project-relative path，已知但位于 `projectRoot` 外的仓库可使用 native absolute path。多仓库工作区不得把 `.` 当作覆盖全部仓库的通配符。outputs/writeScope 必须与 repository 使用同一种路径形式并位于该目录，跨仓修改拆成多个 task，跨仓依赖仍由 DAG 表达。Evaluator 入口机械失败时不生成 evaluation 或 Repair route；round 1 首次失败只允许一次 Execute mechanical correction，再失败即终止。机械通过后 round 1 做 collect-all 语义评审，round 2–4 只复核四项 Repair delta 与直接耦合范围。semantic findings 最多进入三轮 Repair，第三轮后可保守发布。`tasks.json` 是唯一人工维护的 task 与依赖事实源，renderer 生成含 Repository 的 Task Facts 与 Mermaid DAG，普通 Markdown 不复制精确边集。

详细合同见 `skills/cos-task-decompose/references/workflow-contract.md` 与 `output-contract.md`。

Plan 在冻结的 evidence scope 内按具体缺口取证，不以读完 Design 为目标。已取得的有效证据增量保存在同一 Plan 中；Explore 部分返回时只局部补读剩余缺口，压缩恢复后复用已有事实。Git repository、服务目录和语言模块根分别确定，独立服务的落点不覆盖仓库既有模块。

手工端到端验收时，检查轨迹是否复用已完成证据、在继续取证前保存 Plan、避免质量报告全集调查，以及是否因部分返回重启整批探索。合同测试只验证规则文本与既有机械行为；宿主通知延迟和 Read 正文恢复问题不由本插件修复。
