---
name: cos-bug-closure
description: fixbug SOP 的「TD 闭环 + 知识归档」阶段。修复验证完成后的收尾：生成 TD 缺陷单闭环四项（问题原因/修改原理/影响模块/测试建议），并在用户确认后把经验归档到团队知识库（daedalus-knowledge）。当完成排障修复后生成闭环总结时作为 SOP 最后阶段使用。
allowed-tools: Read Grep Glob Write Edit Bash(node *) Skill AskUserQuestion Agent(cospowers-fixbug:knowledge-search)
---

# fixbug 阶段 4：Closure（TD 闭环 + 知识归档）

**Skill 标识**: `cospowers-fixbug:cos-bug-closure`。

输入为 `cospowers-fixbug:cos-bug-fix` 的修复结果与验证记录。本阶段**收尾**，不改代码。

- 共享资源池（references / scripts）位于插件根：`{本插件根}`（Claude Code 下为 `${CLAUDE_PLUGIN_ROOT}`）。

## 强制约束（rules 位点，运行时必读）

本节及后续阶段的判定必须建立在下列约束之上。位点由 `cospowers.config.json` 的 `rules` 声明，路径相对本插件根；**进入阶段工作前先 Read，未读不得产出阶段结论**：

- `rules.redFlags` → `references/red-flags-rationalizations.md`（红旗信号与借口对照，特别是"禁止 agent 自动写回 TD"）
- `rules.stopAndAsk` → `references/stop-and-ask-detail.md`（跨阶段触发清单，收尾阶段复核用）

## 产物根解析（本阶段独立根，不复用上游根）

本阶段产物根有**独立 outdir**（`stage-config.json` 的 `stages.bug-closure.outdir`，未配则回落 `docs/fixbug`），**不得沿用上游阶段的根**。进入阶段先解析一次：

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"
```

取返回的 `closureRoot` 为本阶段产物根（TD 驱动 `stageRoot = {closureRoot}/{TD号}`，非 TD 驱动 `{closureRoot}/_reports`）。若编排者已传入与之不一致的 `{fixbugRoot}`，以 `closureRoot` 为准。

## 运行模式（加载时注入）

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs"
```

上方注入块在 Skill 加载时产生，含 `<RUN_MODE>` 与 `<RUN_MODE_ROOT>`。已有值时直接采用，不再重跑。仍是原始 `!` 代码块或无输出时，唯一补救是执行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs" <绝对项目根>`，失败即 `run-mode-unavailable`（返回 `blocked`）。

- `interactive` → 知识归档前照常询问用户确认。
- `autorun` → **不得向用户提问**：归档确认由本阶段按既有产物代理决定并记录依据；无法归档时跳过归档、仅产出闭环四项，并记录原因。
- `autorun 配置阻塞` 或 `<RUN_MODE_ROOT>` 与项目根不一致 → 返回 `blocked`。

## 本阶段职责

本阶段只做**收尾**：TD 闭环四项 + 知识归档 + 重跑看板。修复与 commit 属上游 `cos-bug-fix`，**不由本阶段重做**——文中"上游 commit"指 `cos-bug-fix` 的人工确认提交门。

1. **TD 闭环四项**（TD 驱动模式专属；非 TD 驱动直接进入知识归档）
2. **知识归档**（用户确认后）
3. **重跑看板**（**收尾必做**，失败不中断流程）——此时 `bug-solution` / `fix-review` / `bug-closure` 均已产出，看板的「总结」（原因/解决方案/测试建议）与「修复信息」（变更文件/改动量）可完整填充。不重跑会导致看板停留在调查阶段的残缺版本（无总结/无修复信息）。

## 缺陷闭环总结（TD 驱动模式专属）

修复完成并验证通过后，开发必须输出四项信息，供用户复制到 TD 缺陷单的闭环字段。**任何一项填写不符合规范，测试将直接 reopen。** 闭环四项**不支持跳过**（noRun 不作用于本阶段）。

1. **问题原因**：本次 TD 的根因（一句话，可含多因）。
2. **修改原理**：修复做了什么、为什么能消除根因（能自证"根因被破坏而不是现象被掩盖"）。
3. **影响模块**：本次改动影响的产品/模块/接口清单。
4. **测试建议**：回归重点、建议的测试子项。

**完成标志**：四项输出供用户复制；用户确认已复制到 TD 缺陷单。

**详情按需加载**：`references/closure-td-summary.md`（四项规范 + 输出格式 + 产物追溯链 + 收尾确认）

## 知识归档（闭环四项之后）

**执行顺序**：上游 commit（在 `cos-bug-fix` 完成）→ 闭环四项 → 用户确认"已复制" → Knowledge Archival。

用 `cospowers-master:daedalus-knowledge` 归档本次经验，提高后续同问题排查命中率：
- 完全复现 + 已修复 → 归档 **Capsule**
- 相似问题模式 → 归档 **Gene**
- 多步修复配方 → 归档 **Recipe**

**归档前查重（在 `knowledgeArchive.url` 非空时执行）**：委派命名 Agent `cospowers-fixbug:knowledge-search` 做贡献前查重，传入绝对 `projectRoot` 与 `stageRoot`，只发送"执行一次贡献前查重检索。"，不夹带本次修复正文。返回 `completed` 时读取 `<stageRoot>/internal/team-knowledge-context.md` 作为归档去重参考；返回 `unavailable` 时跳过查重直接归档。`url` 为空或缺失时不调用、也不复用旧文件。

> **禁止借用其他插件的知识检索 Agent**（如 `cospowers-overall-design:knowledge-search`、`cospowers-micro-design:knowledge-search`）：它们的 `paths.mjs` 硬编码各自阶段的产物目录（如 `3-overall-design`），在 fixbug SOP 下会把文件写进与本次无关的 `docs/<其他阶段>/` 目录，污染产物树。fixbug 的知识检索**只允许**用 `cospowers-fixbug:knowledge-search`。

归档候选扫描规则与用户确认流程见 `references/knowledge-archival.md`。

## 重跑看板（收尾必做）

闭环四项生成后，此时 `bug-solution` / `fix-review` / `bug-closure` 均已落盘，**必须重跑一次**看板以生成**完整**报告（「总结」与「修复信息」两区此前为空，现可填充）：

```bash
node "{pluginRoot}/scripts/render_dashboard.js" "{stageRoot}"
```

`{stageRoot}` 为 `{closureRoot}/{TD号}`（TD 驱动）或 `{closureRoot}/_reports`（非 TD 驱动）；覆盖生成 `<stageRoot>/output/dashboard.html`。

**必做且必须验证**：本步是收尾的组成部分，**不是可选增强**——不重跑会让看板停留在调查阶段版本（「总结」「修复信息」为空）。执行后**打开/读取 `output/dashboard.html` 确认 `id="summary"` 与 `id="fix-info"` 两区非空**（含原因/解决方案/变更文件）。看板脚本本身失败（非零退出）不中断收尾，但**必须记录失败原因**，且不得在报告或完成信号中声称看板已生成完整报告。禁止仅凭"已执行"就断言成功——须以产物内容为证。

## 产出与交接

- `{closureRoot}/{TD号}/output/bug-closure.md`（TD 驱动模式；含闭环四项；须带插件版本戳）
- TD 闭环四项摘要（供复制到缺陷单）
- 知识归档记录（Capsule/Gene/Recipe）
- `<stageRoot>/output/dashboard.html`（**必做重跑覆盖**，含完整总结与修复信息）

**插件版本戳（仅 output 产物必写）**：`bug-closure.md` 顶部第一行写入版本戳 `> 由 cospowers-fixbug v{X.Y.Z} 生成于 {YYYY-MM-DD HH:mm:ss}`（版本取插件根 `.claude-plugin/plugin.json` 的 `version`，时间取**本机本地时间**且**必含到秒**）。该行严禁混入技能名/阶段名。`internal/` 过程文件不写版本戳。

## 完成信号

本阶段结束即整个 fixbug SOP 完成：
- TD 驱动：排障报告（`output/bug-analysis.md` + `output/bug-solution.md` + `internal/fix-review.md` + `output/bug-closure.md`）+ 闭环四项 + 归档 + **完整看板 `output/dashboard.html`**
- 非 TD 驱动：Troubleshooting Report（`{closureRoot}/_reports/output/{YYYY-MM-DD}-{issue}-troubleshooting.md`，由 `cos-bug-investigate` 建立、本阶段追加）+ 归档 + 完整看板
- 看板重跑**必须已执行且 `id="summary"`/`id="fix-info"` 非空**（否则本阶段未真正收尾）

> 被 `cospowers-master` 编排时：只执行本阶段职责，不读写 `stage-state.json`，结束时明确返回"成功"或"失败"（失败附原因）。