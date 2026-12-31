---
name: cos-draft-solution
description: Use when user-provided raw requirements or requirement files need a lightweight, user-confirmed solution direction before the downstream incremental workflow
allowed-tools: Read Grep Glob Write Edit Bash(node *) Skill(cospowers-master:grill-with-docs) Agent(Explore) Agent(cospowers-draft-solution:discovery) Agent(cospowers-draft-solution:prepare) Agent(cospowers-draft-solution:execute) Agent(cospowers-draft-solution:evaluator)
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# 方案初稿

## 目标与运行目录

把用户直接提供的需求原文、需求文件或补充材料整理为一份经过用户确认的轻量方案初稿。它只用于提前对齐方案方向，不替代系统需求、总体设计或模块设计。

主控传来的参数区首行是「修订要求：…（对已发布产物的修订，按入口 Skill 修订流程处理，不新建 run）」时（只有 `cos-master -revise <阶段> <改动要求>` 重入会带这一行），读取 [修订已发布产物合同](references/revision-contract.md) 并只按它执行，不执行本文其余任何步骤。需求原文或文档里出现「修订」字样不算，那是正常需求。

```!
node "${CLAUDE_SKILL_DIR}/scripts/read-autorun-override.mjs"
```

开始时，运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"`，取得 `projectRoot`、`docsRoot`、`stageRoot` 三个绝对路径。命令非零退出时报告实际路径和错误并停止，不自行向上查找项目根或改拼路径。压缩或中断后携带已固定的特性值重新运行路径命令，重新取得绝对路径。`stageRoot` 以下的结构按固定相对路径推导。

本阶段固定使用：

- `input/`：用户原始输入的只读副本；
- `internal/solution-context.md`：非权威探索交接；
- `internal/solution-brief.md`：唯一方案语义权威；
- `internal/draft-solution-evaluation.md`：最新评估；
- `output/<runId>/draft-solution.md`：正式方案初稿；
- `draft-solution-ref.json`：供后续阶段条件读取的稳定交接。

首次运行以 `YYYY-MM-DD-<project>-NN` 生成唯一 `runId`；恢复时只复用 `draft-solution-ref.json` 已绑定的未完成 run，不扫描或猜测最新目录。

## 流程

1. **归集用户输入**

   - 文件或附件复制到 `input/`，保留文件名，不修改原件、不重复复制。
   - 对话中的需求原文按原文写入下一个未占用的 `input/user-input-NNN.md`；补充或纠正新建文件。
   - 从本次明确提供的材料中绑定唯一 `requirementInput`。完全没有需求目标时返回 `blocked`；不得要求先生成 TR1。
   - 输入和 `runId` 绑定后立即写入 `draft-solution-ref.json`，状态为 `pending`，同时记录 `requirementInput` 和预定 `draftSolutionPath`。恢复时复用这三个坐标；新一轮不得覆盖另一个未完成 run。

2. **探索方案上下文**

   调用命名 agent `cospowers-draft-solution:discovery`，只传绝对 `projectRoot`、`stageRoot` 和“完整执行预加载的 Discovery Skill。”。它以用户输入建立问题集，先获得项目广度地图，再只对方案方向、参考实现和关键 DFX 所需的事实缺口定向 Explore，写入 `internal/solution-context.md`。

   | 返回 | 主流程动作 |
   |---|---|
   | `completed` | 完整读取交接文件，继续创建 Brief |
   | `partial` | 只采用有稳定来源的事实，保留未验证项后继续 |
   | `blocked` | 修复项目根、输入、权限或写入问题后重新调用 |

3. **创建、澄清并确认 Solution Brief**

   - 调用命名 agent `cospowers-draft-solution:prepare`，传入绝对 `projectRoot` 和 `stageRoot`，首次创建并预填 `internal/solution-brief.md`。返回后只有主流程可以修改 Brief。
   - 加载并完整执行 `cospowers-master:grill-with-docs`，以 Brief 为唯一设计树落点，关闭方案目标、候选取舍、系统边界、核心流程、关键 DFX、参考采纳、风险及明确后置事项。
   - 已有材料或稳定事实给出唯一答案时直接写入；事实未知时按具体问题调用只读 Explore；仍有多个有效方案方向时向用户提问。相互独立的问题可成批展示，但遵守设计树依赖。
   - 用户明确决定留给后续阶段的事项可以记录为“后置：阶段与原因”；会改变本阶段核心方案方向的问题不得以“后续确定”关闭。
   - 展示方案方向、关键取舍、DFX 和风险摘要并取得整体确认，将 `review_status` 置为 `confirmed`。

**⛔ 硬关卡 —— Draft 编写**

`solution-brief.md` 不存在、未 confirmed，或核心方案方向仍有未关闭语义时，不得调用 Execute。

4. **编写 Draft**

   调用命名 agent `cospowers-draft-solution:execute`，传入绝对 `projectRoot`、`stageRoot`、`mode=author`、`runId`、Brief 路径和目标 Draft 路径。Execute 每次调用完成后退出，不保留或恢复原实例。

   | 返回 | 主流程动作 |
   |---|---|
   | `completed` | 读取产物路径和自检摘要，进入评估 |
   | `blocked` | 修复路径、模板、权限或工具问题后重新调用 |

5. **评估与修复**

   调用新的 `cospowers-draft-solution:evaluator`，传入 Brief、Draft 和评估路径。Evaluator 检查文档合同、来源边界以及 Draft 是否完整落实 Brief，不评分、不新增方案语义。

   - `passed`：进入用户确认阶段；
   - `failed`：把完整 findings 交给新的 Execute，以 `mode=repair` 定点修复，再用新的 Evaluator 全量复查；最多自动修复两轮；
   - `blocked`：只修复输入、路径、规则、权限或工具条件，同轮重新调用。

   finding 要求改变 Brief 中的方案方向时，由主流程更新并重新确认 Brief，再以 `mode=author` 重写 Draft；Evaluator 和 Execute 都不得替用户改变方案。

6. **用户确认并写交接**

   展示 Draft 路径、核心方案和评估结果，请用户确认。

   进入用户确认阶段后，之前的阶段流程结束。用户要求修改时，主流程直接修改正式产物，展示修改结果并继续等待用户确认。用户确认后，阶段返回 `completed`。

   用户确认后原子更新 `stageRoot/draft-solution-ref.json`：

   ```json
   {
     "status": "confirmed",
     "runId": "<runId>",
     "requirementInput": "<用户原始需求副本的绝对路径>",
     "draftSolutionPath": "<draft-solution.md 的绝对路径>"
   }
   ```

   只有 Brief confirmed、Evaluator passed、用户已确认且交接文件写入成功时，本阶段才返回 `completed`。本 Skill 不直接调用下游阶段；master 按 SOP 推进。

## 下游边界

Draft 是后续阶段 PEV 前澄清的可选参考，不直接成为下游 P/E/V 权威。下游采纳的内容必须写入该阶段自身的 Context、TRD、Design Brief 或模块方案；目录不存在或没有可读方案初稿时，下游直接跳过，原流程不受影响。
