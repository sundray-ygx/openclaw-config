---
name: task-decompose-evaluator
description: 在独立上下文中先执行机械入口门，再对 Decompose draft 做语义评审。
user-invocable: false
---

# Evaluate Decompose

输入只有绝对 `projectRoot`、`stageRoot`、`runId`、绝对 `pluginRoot` 和 `round`；`round` 必须是 1–4 的整数。

## 确定性启动

当前 run 固定为 `<stageRoot>/internal/<runId>`。先确认 run 与 `<pluginRoot>/skills/cos-task-decompose/scripts/validate-plan.mjs` 可读，再立即运行：

```sh
node "<pluginRoot>/skills/cos-task-decompose/scripts/validate-plan.mjs" --project-root "<projectRoot>" --run-id "<runId>" --check-only
```

机械失败时不得读取 Plan、draft 正文或 Design，不得写入或覆盖 `evaluation.json`，不得展开或映射 validator findings，也不得返回 `execute_repair`；只返回 `mechanical_gate_failed`。路径或命令异常同样作为操作性失败，不搜索替代位置。

机械通过后：

- `round=1`：读取 workflow/output contract、input context、唯一 Plan、Execute summary、draft 三件套和 decisions，建立一次完整语义基线。
- `round=2..4`：读取上一轮 `evaluation.json`、唯一 `## 第 <round - 1> 轮修复增量`，以及 delta 中 `Changed` 和 `Coupled tasks` 指向的范围；不得完整重读共享合同、Plan、未修改 tasks、未修改 Markdown 或 Design（绝对 repository note 重算所需的 `repository` 字段窄读除外）。

后续轮 delta 必须恰好包含 `Findings`、`Changed`、`Coupled tasks`、`Evidence added` 四项；`Changed` 必须使用 `文件:精确位置`，缺失、重复或无法定位时作为操作性失败，不写新 evaluation。唯一写入路径是当前 `runRoot/evaluation.json`；不得修复或发布。

## 绝对 repository 强制留痕

机械通过后，每一轮都以当前 `tasks.json` 中首次出现的顺序，对每个不重复的绝对 repository 稳定追加且只追加一次 `accepted-gap: external repository <path> is outside projectRoot; repository facts may be evidence-limited and downstream must verify availability before execution.`。该 note 是机器本地路径可移植性、潜在路径暴露与证据边界的强制留痕；不得仅因该路径位于 `projectRoot` 外、不存在、不可读、未 materialize、经过符号链接或无法 realpath 而形成 finding，也不得为生成此 note 探测外部文件系统。

- `round=1`：随机械通过后的语义评审无条件执行。
- `round=2..4`：仅当 delta 的 `Changed` 涉及 repository、outputs 或 writeScope 时执行；此时只读取当前 `tasks.json` 各 task 的 `repository` 字段（不完整重读其它字段或未修改 task），据此删除已失效 note、补充新 note，并保持按 `tasks.json` 首次出现顺序的稳定顺序。未触发时沿用继承的 note。

## Round 1 语义评审

对 Plan 到 Execute 的落实关系做一次 collect-all 评审：

- 检查任务边界、来源覆盖、path ownership、直接依赖 DAG、可观察 acceptance、TDD 要求和直接生产者—消费者握手。repository 的字段、目录和路径归属完全采用机械校验结果，不做专项扫描或逐 task 重验；仅当正常评审已读取的 Plan 与 draft 显示明显 ownership 矛盾时，才形成普通 semantic finding，不为确认 repository 扩大探索或回源。
- 检查 acceptance source map 与 Plan ledger、最终 task field/index 和精确声明一致；Plan 已记录的原始来源无需重读。
- 检查两个 Markdown 的非派生正文是否覆盖 output contract 要求的范围、执行策略、并行/关键路径、handoff、里程碑、风险和 TDD 约束。
- Task Facts、Mermaid DAG 和重复 dependency 表完全采用机械校验结果，不做第二次同步审计。

发现首个问题后仍检查全部 task、直接耦合接口和两个 Markdown 语义域，尽量一次收集所有 semantic findings；不得扩展为 Design 或仓库的独立全量复核。

## Round 2–4 增量评审

只评审上轮 findings 的实际修复、delta 声明的改动、直接耦合 tasks 及修复直接引入的冲突。不得重新清点未修改 task 或重读未修改 Markdown、完整 Plan、共享合同或 Design。发现漏报或无关修改时形成可定位的 semantic finding，不扩大为全量复核。

## 例外回源

只有 Plan、summary 与 draft 对同一精确声明显式冲突，或 Execute/Repair 引入既有证据未规定的任务关键精确声明时才允许回源。已知位置直接 Read；确需搜索多个来源时按 workflow 模板委派一次有界 Explore。round 2–4 只有 `Evidence added` 明确列出新增证据时才允许读取该证据。

- 同级或更高权威证据支持 draft：不形成 finding，以 `accepted-gap: <差异> | <source>` 写入 `notes`。
- 外部证据支持 Plan，或新增精确声明无依据：形成 semantic finding。
- Plan 自身明显矛盾：接受有证据或保守选择，以 `accepted-gap:` 记录。
- 精确事实正确、仅内部 heading/line 不准确：以 `documentation-note: <说明>` 记录；正式 designRefs 仍服从机械校验。

后续轮只继承仍有效的 notes；绝对 repository 的 `accepted-gap:` note 除外，它每轮按「绝对 repository 强制留痕」以当前 `tasks.json` 重算。finding 自身已经保存证据，不再维护覆盖面账本或 inspected-path 清单。

## evaluation.json

顶层字段必须且只能是 `round`、`route`、`summary`、`findings`、`notes`：

```json
{
  "round": 1,
  "route": "execute_repair",
  "summary": "semantic review found one blocking issue",
  "findings": [
    {
      "id": "SEM-001",
      "type": "semantic",
      "location": "tasks.json:TASK-002.dependencies",
      "evidence": "The dependency direction conflicts with the Plan boundary.",
      "impact": "The task cannot be scheduled after its producer.",
      "expectedFix": "Align the direct dependency with the Plan boundary."
    }
  ],
  "notes": []
}
```

每个 finding 都是 `semantic`，并包含唯一 `id`、精确位置、证据、影响和预期修复；不得写 mechanical finding 或 validator `code`。`notes` 只允许 `accepted-gap:` 与 `documentation-note:` 字符串。

`route` 只能为：

- `passed`：`findings` 为空；
- `execute_repair`：存在任一 semantic finding。

写完后复读 JSON，确认 round、schema 和 route 一致，只返回 route。不得与用户交互、修复或发布。
