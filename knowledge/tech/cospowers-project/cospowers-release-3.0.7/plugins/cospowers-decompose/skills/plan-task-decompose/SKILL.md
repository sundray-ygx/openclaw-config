---
name: plan-task-decompose
description: 为当前 Decompose run 探索已绑定 Feature/Module/Micro Design 或用户事项与仓库事实，编写唯一的证据与执行导航 Plan。
user-invocable: false
---

# Plan Decompose

输入只有主 Agent 提供的绝对 `projectRoot`、`stageRoot`、`runId`、绝对 `pluginRoot`。本 Skill 只补充 Plan 差异。写入 allowlist 只有 `runRoot/decompose-plan.md`。输入、读取、写入或调用异常属于操作性失败，不返回阶段 route。

## 确定性启动

先精确读取 `<pluginRoot>/skills/cos-task-decompose/references/workflow-contract.md` 与同目录的 `output-contract.md`；当前 run 固定为 `<stageRoot>/internal/<runId>`。随后读取其中的 `input-context.md` 和 `decisions.md`，并取得冻结的 `Plan evidence scope`。缺少或无法解析该 scope 时作为操作性失败停止，不扫描工作区补齐范围。任一启动路径缺失、不可读或不合法时作为操作性失败停止，不搜索 pluginRoot、projectRoot、历史 run、stage state 或替代位置；启动完成后的 Design 与业务仓库取证继续使用共享 Explore-or-Read 决策。

## 探索

首次启动先读取输入绑定与已有 decisions。没有 Plan 时先创建 `decompose-plan.md` 骨架：Feature 定位特性文档集与仓库入口（绑定 run 目录 `output/` 下的 index、方案选型、ch02～ch05 与 openapi.yaml），Module 定位全部模块与仓库入口，Micro 定位微设范围与仓库入口，request-driven 从用户事项定位仓库入口；同时只记录本次实际涉及修改的仓库。repository 表示按固定优先级选择：实际仓库就是 `projectRoot` 时写 `.`；位于 `projectRoot` 下时写 canonical project-relative path；已知但位于工作区外时写 native normalized absolute path；外部仓库已知但绝对路径未知时不得猜测、搜索相邻目录或用 `.` 代替。不得扫描或重选 Design run；入口定位完成后立即更新 Plan，不扩展为接口、DTO、错误码、metrics 或测试编号清单。

Plan 中面向人阅读的标题和自然语言正文使用中文；路径、代码标识符、技术术语和协议字面量保留原文。

Plan 对批量探索优先应用共享 Explore-or-Read 决策：每次 Explore 的 `sourceRoot`、`scope` 和问题必须落在冻结的 Plan evidence scope 内。该 scope 是允许调查的范围，不是必须读完的材料清单。先建立最小候选边界，再按共享规则调查影响边界的具体缺口。Explore 轮数不设全局上限；当所有候选边界已有唯一 repository、具体 outputs/writeScope、直接依赖和必要验收证据，且没有影响这些边界的未闭合 gap 时停止继续取证。

不得因为追求完整而扩展到全部模块正文、质量报告、DTO、错误码、metrics 或测试编号。质量报告和测试章节只回答当前边界的具体问题，不单独委派全部报告版本、测试编号或文档债务清单调查。

按共享落盘时机把压缩事实及来源归入 Plan 的现有章节，不保存子 Agent 原始输出；未闭合问题暂存于 `未解决缺口`，只写影响的候选边界和缺少的事实。恢复时从这些问题继续，已闭合事实直接复用。草稿不标记成功 route，直到最后收口才把 gaps 改为 `none` 并写入 `ready_for_execute`。

负责接口、边界或依赖问题的 Explore，其对应 `Qn` 问题必须明确要求逐项保留原始标识符、函数签名、字段集合、数值边界、零值行为、依赖方向及来源。不得把 `Calculate(model, userGroup, tokens)` 压缩成 `Calculate(req)`，不得把字段或方法清单改写成近义名称。来源互相冲突时同时返回冲突两侧，不自行合并成新合同。

`decompose-plan.md` 的成功版本固定使用：

```markdown
# 任务拆解计划

Plan route: ready_for_execute

## 范围与证据

## 合同台账

## 任务边界

## 执行策略

## 未解决缺口
```

`范围与证据` 只保存已确认范围、实际采用的 Design/仓库来源、本次实际修改仓库及其 `.`、project-relative 或 absolute 路径、影响任务边界的压缩事实、显式保守假设和实现锚点；每条事实紧邻真实来源路径与 heading/line 定位。不可访问的绝对仓库明确标为 evidence-limited，不伪造仓库锚点。不保存探索策略、完整 inspected-path 清单、批量原文或重复 Design。

`合同台账` 只保存决定候选任务拆分、输出 ownership、直接依赖、跨任务生产者—消费者接口或可观察验收的精确合同，使用 `Contract key | Exact fact | Source | Consumer boundaries / conflict` 四列。精确标识符、参数顺序、字段名和数值逐字保留；普通范围事实留在 `范围与证据`。不为追求完整而枚举任务内部方法、DTO 全集、错误码全集、metrics 全集、测试编号或复写 Design 章节。

`任务边界` 保存候选边界、唯一 repository、输出 ownership、直接依赖和验收意图，不预写 `TASK-NNN`、正式任务列表或三件套正文。若一个候选边界的修改路径跨越多个仓库，必须按 repository 继续拆分；跨仓依赖、接口引用和 Design 引用不算跨仓修改。只有实际修改仓库就是 `projectRoot` 时才使用 `.`；位于 `projectRoot` 内的其他仓库优先写实际 project-relative 目录，`projectRoot` 外仓库写已绑定的 absolute path，不得把 `.` 当作工作区通配符。单仓库场景不因仓库约束增加额外拆分。`执行策略` 保存执行顺序、并行策略、跨仓交接、里程碑、风险和 Verify 重点。成功版本的 `未解决缺口` 固定写 `none`。

Git repository、服务目录和语言模块根分别确定；`repository = "."` 不表示输出都在仓库顶层。Design 要求独立服务而仓库根已有模块时，按下述权威链采用明确落点；没有明确落点时，可选择仓库内不覆盖既有模块的隔离子目录，记录为显式保守假设。只核实该目录是否冲突，并据此确定 outputs/writeScope，不反复扫描仓库寻找未规定的落点。

同一 contract key 只能有一个权威事实。`design-backed` 固定使用 `decisions.md` 中的 Plan 前用户确认 → Design 已批准或确认的结论 → Design 精确合同 → Design 概览 → 仓库当前实现；`request-driven` 固定使用用户事项 → 仓库当前实现。代码只描述现状，不能覆盖目标。来源冲突时按该权威链选择，在 ledger 中记录采用来源和受影响边界后继续，不创建异常分支；不得发明折中合同。

返回前只对当前 Plan 做一次定向收口，不启动全量探索：确认 Explore 汇总中的全部 `Conflicts` 和 `Unresolved gaps` 已按权威链闭合；每个候选边界只有一个 repository，修改路径均位于该目录；ledger 不存在互相矛盾的重复 key 或无来源的精确符号、字段、数字和依赖声明；公式、数值边界与同一来源中的示例结果相互一致；任务关键精确声明的来源文件与 heading/line 确实承载所述事实；直接生产者—消费者的签名、字段、参数顺序、边界语义和依赖方向一致。已精确定位的收口项使用有界 Read，不因收口再次广读 Design 或仓库。

## 有界交接

Plan 不重新执行主 Agent 的权威确认，也不直接询问用户。预检未发现、但 Plan 深读时偶然出现的冲突仍按上述权威链机械收敛；缺少实现细节时使用不改变权威目标的最保守显式假设，无法取得来源的精确合同则不写入 ledger。缺少 repository binding 时聚合全部缺项，把 Plan route 写为 `repository_binding_required` 并返回主 Agent；这是唯一非成功 route。

外部路径均已绑定后，完成同一 `decompose-plan.md`，把 `Plan route` 写为 `ready_for_execute`，确保五个公共 heading 内容闭合且 `未解决缺口` 为 `none`。最后只做一次有界一致性检查并返回 `ready_for_execute`。除上述单次 repository binding feedback 外，不创建暂停版 Plan、恢复入口或阶段间裁决请求。
