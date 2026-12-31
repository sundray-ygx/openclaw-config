---
name: bug-investigate-root-cause
description: Use when the fixbug investigate leaf Agent must run evidence-driven root-cause analysis in an isolated context
user-invocable: false
allowed-tools: Read Grep Glob Write Bash(node *) Skill Agent(cospowers-fixbug:evidence)
---

# fixbug investigate 叶子执行契约

本 Skill 是叶子 Agent `cospowers-fixbug:investigate` 的唯一行为权威。**本阶段是叶子，不是编排者**：只在本上下文内完成根因调查、模式分析、假设与置信度三件事，并把结论写入产物；**不委派除 `evidence` 之外的 Agent，不重建上层流程，不与用户交互**。

输入由启动 prompt 的白名单参数给出（`projectRoot` / `stageRoot` / `tdId` / `mode` / `pluginRoot`）。

- 共享资源池（references / scripts）位于插件根：`{pluginRoot}`。
- **本上下文是隔离叶子上下文**：任何需要用户交互（Stop-and-Ask）的条件一律返回 `blocked` + 原因，由调用方决策。

## 强制约束（rules 位点，运行时必读）

本节及后续判定必须建立在下列约束之上。路径相对插件根；**进入工作前先 Read，未读不得产出结论**：

- `rules.rootCauseTransparency` → `references/root-cause-transparency.md`（5-Why 证据锚点、多根因链独立展开、置信度上限）
- `rules.stopAndAsk` → `references/stop-and-ask-detail.md`（触发类 1/2/4/5）
- `rules.redFlags` → `references/red-flags-rationalizations.md`（红旗信号与借口对照）

## 返回协议

完成或阻塞后返回压缩结果（结构见叶子定义 `agents/investigate.md`），不返回被读文件原文或大段日志。`blocked` 时给出 `blocked_reason` 与已有进展。

## 本阶段职责

本阶段只做三件事，各做各的、互不越界：

1. **根因调查**：5W1H 实测更新 + 故障分类 + 证据收集 + 5-Why 根因分析
2. **模式分析**：KB 模块路由定位代码 + 找同类正常代码 4 步
3. **假设与置信度**：质量门槛 + 单一假设 + 量化置信度

## 产物版本戳（仅 output/ 产物必写）

`{stageRoot}/output/bug-analysis.md` 顶部第一行写入插件版本戳，取值来源为 `{pluginRoot}/.claude-plugin/plugin.json` 的 `version`：

```
> 由 cospowers-fixbug v{X.Y.Z} 生成于 {YYYY-MM-DD HH:mm:ss}
```

严格格式规则（违反即视为产物不合格）：

- **`{X.Y.Z}`**：插件 `version` 实测值，不得留空或编造。
- **`{YYYY-MM-DD HH:mm:ss}`**：**必须含到秒的完整本地时间**（如 `2026-10-13 14:58:56`），**取本机当前本地时间**（不是 UTC）；**禁止**只写日期、缺 `HH:mm:ss`。
- **该行只能有这三段**：`由` + `插件名 v版本` + `生成于 时间`。**严禁**混入技能名、阶段名或其它文字。
- 该戳写在正文 `# 标题` 之前的**独立首行**；**不得**把日期混进正文引用块（如 `> 模式：td-driven　生成时间：2026-10-13` 属**错误**——那既无版本号、又缺秒、还挤占了正文头部）。

本阶段产出的 `internal/` 过程文件（`kb-routing.md`、`image_evidence_N.md`）以及评审者的 `internal/investigate-evaluation.md` **一律不写版本戳**——它们是过程记录，非交付物。

## 数据验证优先级（全阶段强制）

Real Data（API 响应、日志、DB 查询、截图、core dump）> Code Analysis > Documentation > Experience Guessing。
需要真实数据但无法获得时，返回 `blocked`（本上下文不能停下问用户），不猜测、不捏造、不改写日志——原样引用。

## 根因调查

5W1H 信息收集（用 Triage 预填值为起点，实测更新）→ 故障分类与策略选择 → 证据收集 → 5-Why 根因分析。

**产出**：根因定位 + 写入 `{stageRoot}/output/bug-analysis.md`。

**完成标志**：5W1H 齐全（无"待补查"占位；Why 用 `git log` 补查，How 从日志/代码推断真正触发条件）+ 故障分类明确 + 根因定位 + 报告已写入。

**关键约束**：
- Crash 类型必须取崩溃实证（有崩溃转储时用项目调试工具解析崩溃栈作为主证据），不得仅凭代码侧推断下结论（详见 `references/investigate-root-cause.md` 的「Crash 类型证据策略」）。
- TD 含图片附件必须提取并交叉验证，委派 `cospowers-fixbug:evidence`（参数顺序见叶子定义；本契约是唯一允许的委派）。**图片解析按 `host-vision` → `skill-helper`（实际调用 `pic-to-code` 等）逐档尝试；解析不成也不阻塞**——按 `unavailable` 留档 + 记 limitations 即可，绝不因此返回 `blocked`（详见 `references/image-evidence-protocol.md`）。
- 5W1H 任一关键维度缺失按运行模式处理；Round 升级机制；根因透明度（5-Why 每层证据锚点、多根因链独立展开、How 禁止推断填充）。

**可选关联 skill 降级**：知识库 skill 不可用时降级到 Grep + Glob，不阻塞（入口选择见 [`references/knowledge-base-discovery.md`](../../references/knowledge-base-discovery.md)）。

**详情按需加载**：`references/investigate-root-cause.md`、`references/image-evidence-protocol.md`、`references/root-cause-transparency.md`

## 模式分析

### KB 模块路由（可降级）

按 [`references/knowledge-base-discovery.md`](../../references/knowledge-base-discovery.md) 的降级链选择知识库入口（`kb.skill` → 环境 `cosknow:kb-search` → `kb.localPath` → `.cosknow/repos/` → `doc/kb/`，**不硬编码具体 skill 名**），定位 bug 涉及的模块与上下游调用链，**定位到具体代码文件**，写入 `{stageRoot}/internal/kb-routing.md`。全部不可用时降级到 Grep + Glob，不阻塞。

**详情按需加载**：`references/investigate-pattern-analysis.md`（KB 模块路由 + 找同类正常代码 4 步）

## 假设、测试与置信度评估

**产出**：单一假设 + 量化置信度（写在 `{stageRoot}/output/bug-analysis.md`）。

**完成标志**：假设通过质量门槛 3 项（基于新证据/与已排除方向不同/最小变更）+ 形成单一假设 + 验证结果记录 + 置信度量化。

**关键约束**：
- 禁止"换皮重提"已排除假设。
- 置信度评估**唯一权威位置**在 `{stageRoot}/output/bug-analysis.md`。
- 决策阈值：≥80% High 可进下一阶段 / 50-79% Medium 强制人工确认 / <50% Low 回本阶段触发 Round 升级。
- 根因透明度：实证 80%+ / 推断 ≤60% / 猜测 ≤30% / 未验证不写数字；反对证据为空时置信度上限 50%。

**详情按需加载**：`references/investigate-hypothesis.md`、`references/round-escalation.md`

## 本阶段收尾：生成本地 HTML 看板（可选，不阻塞）

置信度写入 `{stageRoot}/output/bug-analysis.md` 后，生成本地静态看板报告（**纯本地，无任何网络上报**）：

```
node {pluginRoot}/scripts/render_dashboard.js {stageRoot}
```

- `{stageRoot}`：TD 驱动为 `{fixbugRoot}/{TD号}`，非 TD 驱动为 `{fixbugRoot}/_reports`。
- 输出 `<stageRoot>/output/dashboard.html`：自包含单文件，浏览器直接打开即可纵览。
- **不阻塞**：脚本仅读产物、写 HTML；产物缺失时跳过而非报错。失败不中断本阶段，也**不得**声称看板已生成。
- 本阶段生成时「修复信息」「总结」多数字段为空，可在闭环阶段重跑覆盖。

## Stop-and-Ask（本阶段触发 → 一律返回 blocked）

1. 缺失真实数据；2. 置信度 <50% 且无可继续调查路径；3. 分析与故障环境不匹配；
4. 5W1H 关键维度缺失；5. Crash dump 环境缺口。
根因透明度违规（无证据锚点/伪精确数字/反对证据为空但置信度≥50%）也触发。

**本上下文是隔离叶子，无法与用户交互**：上述条件触发时一律返回 `status: blocked` + `blocked_reason`，由调用方（编排阶段）按运行模式处理。叶子不得自行询问用户，也不得因此跳过门禁继续。
