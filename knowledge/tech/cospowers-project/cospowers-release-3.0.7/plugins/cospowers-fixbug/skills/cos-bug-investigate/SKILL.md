---
name: cos-bug-investigate
description: fixbug SOP 的「根因调查 + 定位代码 + 假设置信度」阶段。基于 Triage 阶段产出的 5W1H，做证据驱动根因分析（5W1H 实测、故障分类、证据收集、5-Why）、KB 模块路由定位代码、模式分析找同类正常代码、形成单一假设并量化置信度，并委派独立评审者对产物做只读裁决。产出 bug-analysis.md。当调查排障根因时作为 SOP 第二阶段使用。
allowed-tools: Read Grep Glob Write Bash(node *) Skill Agent(cospowers-fixbug:investigate) Agent(cospowers-fixbug:evidence) Agent(cospowers-fixbug:evaluator) AskUserQuestion
---

# fixbug 阶段 2：Investigate（根因分析 + 定位代码 + 假设置信度）

**Skill 标识**: `cospowers-fixbug:cos-bug-investigate`。

输入为 `cospowers-fixbug:cos-bug-triage` 的 5W1H 与知识预检结果。本阶段**只读**，不改代码。

- 共享资源池（references / scripts）位于插件根：`{本插件根}`（Claude Code 下为 `${CLAUDE_PLUGIN_ROOT}`）。
- 本阶段以**编排者**身份运行：根因调查、模式分析、假设与置信度三件事的实际执行委派给叶子 Agent `cospowers-fixbug:investigate`（独立上下文，只回结论）。

## 强制约束（rules 位点，运行时必读）

本节及后续阶段的判定必须建立在下列约束之上。位点由 `cospowers.config.json` 的 `rules` 声明，路径相对本插件根；**进入阶段工作前先 Read，未读不得产出阶段结论**：

- `rules.rootCauseTransparency` → `references/root-cause-transparency.md`（5-Why 证据锚点、多根因链独立展开、置信度上限）
- `rules.stopAndAsk` → `references/stop-and-ask-detail.md`（本阶段触发类 1/2/4/5）
- `rules.redFlags` → `references/red-flags-rationalizations.md`（红旗信号与借口对照）

委派叶子 `cospowers-fixbug:investigate` 时，上述三份约束随叶子预加载的执行契约 Skill（`bug-investigate-root-cause`）一并生效；叶子返回的 `blocked` 判定须能对应到约束条款。

## 产物根解析（本阶段独立根，不复用 triage 根）

本阶段产物根有**独立 outdir**（`stage-config.json` 的 `stages.bug-investigate.outdir`，未配则回落 `docs/fixbug`），**不得沿用 triage 阶段的 `{fixbugRoot}`**。进入阶段先解析一次：

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"
```

取返回的 `investigateRoot` 为本阶段产物根（TD 驱动 `stageRoot = {investigateRoot}/{TD号}`，非 TD 驱动 `{investigateRoot}/_reports`）。若编排者已传入与之不一致的 `{fixbugRoot}`，以 `investigateRoot` 为准。

## 运行模式（加载时注入）

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs"
```

上方注入块在 Skill 加载时产生，含 `<RUN_MODE>` 与 `<RUN_MODE_ROOT>`。已有值时直接采用，不再重跑。仍是原始 `!` 代码块或无输出时，唯一补救是执行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs" <绝对项目根>`，失败即 `run-mode-unavailable`（返回 `blocked`）。

- `interactive` → Stop-and-Ask 照常询问用户。
- `autorun` → **不得向用户提问**，但**置信度门禁不放宽**（<50% 仍禁止进入修复；缺不可替代的根因证据时保留产物并返回 `blocked`）。
- `autorun 配置阻塞` 或 `<RUN_MODE_ROOT>` 与项目根不一致 → 返回 `blocked`。

## 执行方式（委派叶子 Agent）

**前置能力自检（委派前必做，一次即可）**：本方案要求调用方**具备 `Agent`（委派）工具**。委派前先确认工具集内存在 `Agent`；若不存在，**立即返回 `blocked`**，`blocked_reason` 明确写「harness 未授予 Agent/委派工具，无法委派叶子 `cospowers-fixbug:investigate`」。**禁止**为此反复尝试 `SearchExtraTools` / 逐层探测（实测会空转 4+ 轮仍无解），也**禁止**由编排者就地重建叶子的执行流程（那会产出 provenance 违规的影子产物）。

本阶段全部工作（references、KB 路由、源码、日志、dump、图片的读取与推理）在 `cospowers-fixbug:investigate` 内完成，主上下文只接收结论。委派方式：

```
Agent tool（前台，background: false）:
  subagent_type: cospowers-fixbug:investigate
  prompt（白名单参数，按此顺序，不得附加其它指令）:
    projectRoot=<被排查项目绝对根>
    stageRoot=<{investigateRoot}/{TD号} 或 {investigateRoot}/_reports 绝对路径>
    tdId=<TD 编号 或 空>
    mode=<td-driven | manual>
    pluginRoot=<本插件根绝对路径>
```

返回 `status` / `blocked_reason` / `root_cause` / `confidence` / `evidence_chain` / `located_code_files` / `classification` / `crash_evidence` / `artifacts`。

**主 agent 的职责边界**：
- 只消费上述结构化返回，**不自行重建影子流程**（不重复读 references、不重复推理叶子已给出的 dump/图片实证）
- `bug-analysis.md` / `kb-routing.md` / `image_evidence_N.md` 由叶子写入，主 agent 不重写
- 叶子返回 `blocked` → 按运行模式处理：`interactive` 用 `AskUserQuestion` 澄清后重新委派；`autorun` 按证据代理决定并记录依据与风险，缺不可替代证据时返回 `blocked`
- **置信度门禁由主 agent 判定**（阈值与档位见叶子执行契约 Skill `bug-investigate-root-cause`），不交给叶子

## 本阶段职责（执行委派给叶子）

根因调查、模式分析、假设与置信度三件事的**实际执行**在叶子 `cospowers-fixbug:investigate` 内完成，其行为权威是叶子预加载的执行契约 Skill `bug-investigate-root-cause`（含三件事的完整契约、rules 位点、数据验证优先级、置信度阈值、Stop-and-Ask 触发条件）。**编排者不重复这些执行细节，也不得自行重建**。

编排者只负责：运行模式判定、委派叶子、判定置信度门禁、委派独立评审、按运行模式处置 `blocked`。

## 本阶段收尾：生成本地 HTML 看板（不阻塞）

置信度写入 `{stageRoot}/output/bug-analysis.md` 后，生成本地静态看板报告（**纯本地，无任何网络上报**）：

```
node {本插件根}/scripts/render_dashboard.js {stageRoot}
```

- `{stageRoot}`：TD 驱动为 `{investigateRoot}/{TD号}`，非 TD 驱动为 `{investigateRoot}/_reports`。
- 输出 `<stageRoot>/output/dashboard.html`：自包含单文件（内联 CSS、无外部依赖、不发起网络请求），浏览器直接打开即可纵览。首页默认精简——只呈现关键指标、「总结」（原因/解决方案/测试建议/影响模块）与「修复信息」（变更文件/改动量/测试结果）；各阶段产物全文收入下方可折叠附录，点击展开。脚本同时扫描 `{stageRoot}/output/` 与 `{stageRoot}/internal/` 下的产物。
- **不阻塞**：脚本仅读产物、写 HTML；产物缺失时跳过而非报错。失败不中断本阶段，也**不得**在报告中声称看板已生成（看板是可选增强，非流程必经）。
- **本阶段生成时**「修复信息」「总结」多数字段为空（`bug-fix`/`bug-closure` 尚未产出）；这些字段在其产物出现后自动填充。**闭环阶段必须重跑一次**以保证看板为完整报告（见 `cos-bug-closure` 的「重跑看板」）。

## 独立评审（作者/评审者分离）

调查产物落盘后、交接给 `cos-bug-fix` 之前，**委派独立评审者**对根因分析做只读评审。评审者与调查者分离：评审者不参与调查，只对已落盘的 `bug-analysis.md` / `kb-routing.md` 做机械检查与评审员检查（作者自评不算过门）。评审者与叶子耦合度低（不共享调查上下文），故**不随 `investigate` 叶子预加载**，按需委派：

```
Agent tool（前台，background: false）:
  subagent_type: cospowers-fixbug:evaluator
  prompt（白名单参数，按此顺序，不得附加其它指令）:
    projectRoot=<被排查项目绝对根>
    stageRoot=<{investigateRoot}/{TD号} 或 {investigateRoot}/_reports 绝对路径>
    tdId=<TD 编号 或 空>
    mode=<td-driven | manual>
    pluginRoot=<本插件根绝对路径>
```

返回 `status`（passed|failed|blocked）/ `blocked_reason` / `verdict` / `findings` / `unsupported_confidence` / `missing_evidence` / `report`。

**主 agent 的职责边界**：
- `passed` → 报告路径登记后放行，进入 `cospowers-fixbug:cos-bug-fix`
- `failed` → **不得放行**：按 findings 补强调查（缺证据补证据、超档位降置信度、根因链拆分）后重新委派评审；同一产物连续 2 轮 `failed` 时按运行模式处理（`interactive` 交用户决策；`autorun` 返回 `blocked`）
- `blocked` → 按解除条件处理后重试；不可解除时按运行模式处理
- 评审不修改 `{stageRoot}/output/bug-analysis.md` / `{stageRoot}/internal/kb-routing.md`；补强由本阶段重新委派 `cospowers-fixbug:investigate` 完成，评审报告 `{stageRoot}/internal/investigate-evaluation.md` 由评审者独占写入

评审配置见 `cospowers.config.json` 的 `evaluators.bug-investigate`。

## 产出与交接

产物路径（全 SOP 统一口径，后续阶段沿用同一路径；`output/` 存正式产物、`internal/` 存过程文件）：
- TD 驱动：
  - `output/bug-analysis.md`（模板见 `references/td-analysis-template.md`；**须带插件版本戳**，格式与取值来源见叶子执行契约 `bug-investigate-root-cause` 的「产物版本戳」节——本阶段不写产物，由叶子写入）
  - `internal/kb-routing.md`（过程性模块路由结论）
  - `internal/investigate-evaluation.md`（评审报告，评审者写入）
- 非 TD 驱动：`output/{YYYY-MM-DD}-{issue}-troubleshooting.md`（模板见 `references/troubleshooting-report-template.md`）

**Troubleshooting Report 路径规则**（非 TD 驱动专属，`cos-bug-fix` / `cos-bug-closure` 追加同一文件）：
- `{YYYY-MM-DD}` = 排障开始日期；`{issue}` = bug 现象短语化（kebab-case，如 `tray-crash-on-stop`）
- 路径在整个 SOP 生命周期内**固定不变**；后续阶段追加内容时不新建文件、不改名

- 交接给下一阶段：`{根因定位, 置信度, 证据链, 定位到的代码文件}`

## Stop-and-Ask（本阶段集中触发）

1. 缺失真实数据；2. 置信度 <50% 且无可继续调查路径；3. 分析与故障环境不匹配；
4. 5W1H 关键维度缺失；5. Crash dump 环境缺口。
根因透明度违规（无证据锚点/伪精确数字/反对证据为空但置信度≥50%）也触发。

叶子 Agent 无法与用户交互：上述条件在叶子内触发时返回 `status: blocked` + `blocked_reason`，由本阶段（主 agent）按运行模式处理——`interactive` 向用户澄清后重新委派；`autorun` 按证据代理决定并记录，缺不可替代证据或触发置信度门禁时返回 `blocked`。

完成本阶段、置信度满足门槛**且独立评审 `passed`** 后，进入 `cospowers-fixbug:cos-bug-fix`。