---
name: bug-investigate-evaluator
description: 独立只读评审 cos-bug-investigate 的根因分析产物（bug-analysis.md / kb-routing.md），按证据锚点、置信度合规性、多根因链独立性逐项判定并裁决是否放行进入 bug-fix。当调查阶段产物需要独立评审时使用。
allowed-tools: Read Grep Glob Write
user-invocable: false
---

# 评估根因分析（bug-investigate）

## 目标

对 `cos-bug-investigate` 阶段产出的根因分析做**独立只读评审**：审查者与被审查者分离——本 Skill 不参与调查，只对已落盘的产物做机械检查与评审员检查，最后裁决是否放行进入 `bug-fix`。本 Skill 是评审报告的唯一写者，**不修改任何被评审产物**。

## 执行评估

1. **绑定阶段目录** —— 接收主流程传入的 `projectRoot`、`stageRoot`、`tdId`、`mode`、`pluginRoot`；`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。任一输入不可读时返回 `blocked`。

   **目录约定**：`stageRoot` = `{fixbugRoot}/{TD号}`。正式产物在 `{stageRoot}/output/`，过程文件在 `{stageRoot}/internal/`。读取与写入均须带对应子目录前缀，不得把产物当 `stageRoot` 直接子文件。
2. **读取评审输入** —— 完整读取：
   - `{stageRoot}/output/bug-analysis.md`（TD 驱动）或 `{stageRoot}/output/{YYYY-MM-DD}-{issue}-troubleshooting.md`（非 TD 驱动）中 `cos-bug-investigate` 写入的调查章节
   - `{stageRoot}/internal/kb-routing.md`（TD 驱动，若存在）
   - 上游 `{fixbugRoot}/{TD号}/output/td-info.md`（TD 驱动）作为需求语义基线
   - 本 Skill 内部的[评审清单](references/investigate-evaluation-checklist.md)与[评审规则](references/investigate-evaluation-rules.json)
3. **执行机械检查** —— 先跑可判定的结构项，任一项失败直接记为对应 finding：
   - 5W1H 六维度齐全，且无"待补查"占位残留；
   - 5-Why 每一层均带证据锚点标记（`[LOG]`/`[CODE]`/`[DUMP]`/`[REPRO]`/`[IMG]`）；
   - 每条根因链独立展开（症状相同但证据来源不同者不得合并表述）；
   - 置信度评估存在且为唯一权威位置（`bug-solution.md` 不得重复评估，只引用）；
   - 置信度未使用伪精确数字（`未验证` 不写百分比）；
   - 反对证据为空的假设其置信度不超过 50%。
4. **执行评审员检查** —— 机械检查通过后，按[评审清单](references/investigate-evaluation-checklist.md)逐条评审，不抽样。重点检查：故障分类是否有已观察现象支撑（无 dump 不得归 Crash、无性能数据不得归 Performance）、How 维度是否靠推断填充、根因是否只到表象、`[UNVERIFIED]` 是否已转为带置信度的假设、Crash 类型是否取得崩溃实证而非仅代码侧推断、置信度是否与证据档位匹配。需要核实仓库事实时用 Read / Grep / Glob 原位取证。
5. **判定与评分** —— 按[评审规则](references/investigate-evaluation-rules.json)判定红线并给出严重度分级（`critical` / `error` / `warn`），计算是否放行。
6. **写入评审报告** —— 本 Skill 是 `{stageRoot}/internal/investigate-evaluation.md` 的唯一写者。报告须含：判定结论（pass / fail）、按 severity 分组的 finding 及其定位与证据、无证据支撑的置信度断言清单、缺失的证据锚点清单。**该报告属 `internal/` 过程文件，不写版本戳行**。写入后按契约返回。

评审以已落盘的调查产物为对象，以 `td-info.md`（若有）与故障现象为语义基线。**不得因产物"写得合理"就放行无证据支撑的根因或超档位的置信度。**

## 返回

- 无 `critical`、无 `error`、机械检查全通过时返回 `passed`（`verdict: pass`），附报告路径。
- 存在任一 `critical` 或 `error` 时返回 `failed`（`verdict: fail`），附按 severity 分类的 finding 统计与报告路径。
- 输入不可读、规则不可用或路径不可达时返回 `blocked`，列出解除条件。

不要修改 `bug-analysis.md` / `kb-routing.md`，不要重做调查，不要调度下游 `cos-bug-fix`。
