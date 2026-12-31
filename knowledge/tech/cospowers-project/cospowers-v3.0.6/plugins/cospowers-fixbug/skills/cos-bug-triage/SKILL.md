---
name: cos-bug-triage
description: fixbug SOP 的「获取 TD/问题 + 知识预检」阶段。TD 编号或 bug 现象入口，自动拉取缺陷信息形成 5W1H，检索团队知识 Hub 判断是否有已验证方案（Capsule/Recipe）。当用户提供 TD 编号、描述 bug 现象、或使用「分析bug/排障/缺陷分析/定位bug/排查问题」等触发词时作为 SOP 第一阶段使用。
allowed-tools: Read Grep Glob Write Bash(node *) Skill AskUserQuestion
---

# fixbug 阶段 1：Triage（获取 TD / 问题 + 知识预检）

**Skill 标识**: `cospowers-fixbug:cos-bug-triage`。

本插件为多阶段 SOP，本节只做 TD/问题的**获取与预检**，不做根因分析。
完成本阶段后把 5W1H 与知识预检结果交给下一阶段 `cospowers-fixbug:cos-bug-investigate`。

- 共享资源池（references / scripts / 模板）位于插件根：`{本插件根}`（Claude Code 下为 `${CLAUDE_PLUGIN_ROOT}`）。

## 强制约束（rules 位点，运行时必读）

本节及后续阶段的判定必须建立在下列约束之上。位点由 `cospowers.config.json` 的 `rules` 声明，路径相对本插件根；**进入阶段工作前先 Read，未读不得产出阶段结论**：

- `rules.stopAndAsk` → `references/stop-and-ask-detail.md`（Stop-and-Ask 权威清单，本阶段触发类 1/4/5）
- `rules.redFlags` → `references/red-flags-rationalizations.md`（红旗信号与借口对照，跨阶段总览）

## 运行模式（加载时注入）

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs"
```

上方注入块在 Skill 加载时产生，含 `<RUN_MODE>` 与 `<RUN_MODE_ROOT>`。已有值时直接采用，不再查找、不再重跑该脚本。仍是原始 `!` 代码块、无输出或含未展开 `${...}` 时才算缺失，唯一的补救是执行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs" <绝对项目根>`（脚本在插件根 `scripts/` 下，不得猜其它路径），失败即视为 `run-mode-unavailable`（返回 `blocked`）。

- `<RUN_MODE>interactive</RUN_MODE>` → 下方 Stop-and-Ask 照常询问用户。
- `<RUN_MODE>autorun</RUN_MODE>` → **不得向用户提问**：缺 TD 号时按现象描述走非 TD 驱动；缺 What/Where/How 时用 `[AUTORUN-SIMULATED]` 生成最小自洽预填并记录依据，交由 investigate 阶段实测覆盖。无任何可识别现象时返回 `blocked`。
- 输出 `autorun 配置阻塞` 或 `<RUN_MODE_ROOT>` 与项目根不一致 → 返回 `blocked`，不得默认按 interactive 执行。

## 产物根解析（本阶段唯一一次，后续阶段复用）

产物根不写死。进入阶段工作前解析一次：

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"
```

返回 `{projectRoot, docsRoot, fixbugRoot}`，其中 `fixbugRoot = <docsRoot>/fixbug`，`docsRoot` 默认 `<projectRoot>/.cospowers/docs`，由项目配置 `paths.docsRoot` 覆盖。命令非零退出（找不到含 `.cospowers/` 的项目根）时报告实际错误并停止，不自行向上查找或改拼路径。

- **TD 驱动 stageRoot** = `{fixbugRoot}/{TD号}`
- **非 TD 驱动 stageRoot** = `{fixbugRoot}/_reports`

> **`{TD号}` 取裸号**：TD 驱动的 `{TD号}` 统一由 `node {本插件根}/scripts/td-id.mjs "<需求原文或TD号>"` 提取（输出裸号，如 `2026101200327`），不得直接用用户输入里的原字面量（可能带 `TD` 前缀或空格）。非 TD 驱动不使用 `{TD号}`。

本次 SOP 全程复用该结果，不重新解析。下文所有产物路径均以 `{fixbugRoot}` 为根。

## 产物目录分层（全 SOP 统一约定）

每个 stageRoot 下分两层，与 `cospowers-micro-design` 等插件一致：

- **`output/`** —— 正式交付产物：`td-info.md`、`bug-analysis.md`、`bug-solution.md`、`bug-closure.md`、`dashboard.html`。面向用户与 TD 缺陷单。
- **`internal/`** —— 过程文件：`kb-routing.md`、`investigate-evaluation.md`、`fix-review.md`、`image_evidence_N.md`、`_image_index/`。可追溯但不作为交付物。

两目录首次使用时由 AI `mkdir -p` 创建，无需用户手动建目录。

## 本阶段职责

1. **触发判断与 TD 拉取**（Input）
2. **5W1H 预填**
3. **知识 Hub 预检索**（可降级）

本阶段为**只读**，不改代码。

## Step 1：触发与 TD 拉取

满足任一即进入 TD 拉取：
- 输入含"TD"二字（大小写不敏感）→ 必须拉取
- 输入含排障语义触发词：`分析bug`、`bug分析`、`排障`、`缺陷分析`、`定位bug`、`排查问题` → 必须拉取；未附带 TD 编号时先索取
- 直接描述 bug 现象（无 TD 编号、无触发词）→ 默认不做 TD 拉取，直接手工 5W1H；**可选**用 `search.js` 以现象关键词反查是否存在对应 TD：
  ```
  node {本插件根}/scripts/search.js "<错误信息或关键现象>" <productId> [pageSize]
  ```
  - `productId` **必填**：不同产品线的缺陷库不同，插件不预设默认值。缺失时先向用户索取（interactive）或跳过反查直接手工 5W1H（autorun）
  - 命中且用户认可某条 → 转入 TD 驱动流程（用该 TD 号走正常 TD 拉取）
  - 未命中/用户不认可/无 productId → 继续手工 5W1H（非 TD 驱动）

TD 拉取：
```
node {本插件根}/scripts/get.js <TD号> --output-dir {fixbugRoot}/{TD号}/internal
```
认证与细节见 `references/td-auto-fetch.md`（千流网关认证 + 拉取 + 5W1H 映射 + 中途补 TD 号 + 错误处理）。

## Step 2：5W1H 预填

把 TD 拉取（或用户描述）的信息落成 5W1H，写入 `{fixbugRoot}/{TD号}/output/td-info.md`（TD 驱动）/ 直接用于下一步调查（非 TD 驱动）：
- **What** 现象是什么；**Where** 哪个模块/接口/版本；**When** 何时开始/频率；
- **Who** 哪个版本/进程；**Why** 已知触发条件（占位）；**How** 复现步骤。

> 预填值**必须**被下一阶段调查阶段实测更新覆盖，不得保留"待补查"占位。

## Step 3：知识 Hub 预检索（可降级）

**入口选择（按顺序，逐项尝试，不得跳过降级链）**，关键词从错误信息或问题描述提取（完整契约见 [`references/knowledge-base-discovery.md`](references/knowledge-base-discovery.md)）：
1. `.cospowers/cospowers.config.json` 的 `kb.skill`（默认 `cosknow:kb-search`）—— 纯**检索/查询**入口，用 Skill 工具加载后传自然语言问题查询。
2. 环境中可用的 `cosknow:kb-search` Skill（裸名加载失败时按同名后缀匹配已安装的 `<plugin>:<kb.skill>`，如 `kb-search` → `cosknow:kb-search`）。
3. `kb.localPath`（相对 `<projectRoot>`）—— 知识库数据源；有查询脚本（如 `kb_query.py`）优先调用脚本，否则按目录结构与关键词直接读文件。
4. `<projectRoot>/.cosknow/repos/`。
5. `<projectRoot>/doc/kb/`。

命中处理：
- 命中高置信度 **Capsule**（完全相同的错误 + 已验证修复）→ **提前收敛**：记录下来交给后续阶段直接应用，可省略根因调查。
- 命中 **Gene / Recipe** → 记录为参考供调查阶段使用。
- 无配置、skill 不可用或无 Hub → 降级继续，不阻塞本 SOP。

> **`knowledgeArchive.skill`（默认 `cospowers-master:daedalus-knowledge`）是「归档」入口，不是检索入口** —— 它只用于闭环阶段写回团队知识 Hub，禁止作为本步的检索入口（误用它只会得到一个"Launching skill"空回执，拿不到任何知识内容）。
> 知识 Hub（历史排障经验）与知识库 KB（产品模块文档）是两个不同入口：前者用于"这个错以前修过吗"，后者用于"这个 bug 涉及哪些模块"。二者统一按 [`references/knowledge-base-discovery.md`](references/knowledge-base-discovery.md) 的降级链选入口。

## 产出与交接

- TD 驱动：`{fixbugRoot}/{TD号}/output/td-info.md`（5W1H + 知识预检 hits）
- 交接给下一阶段的内容：`{TD号, 5W1H 表, 知识库 hits（Capsule/Gene/Recipe）, 触发词/现象原文}`

**插件版本戳（仅 `output/` 产物必写）**：`td-info.md` 顶部第一行写入插件版本戳，取值来源为插件根 `.claude-plugin/plugin.json` 的 `version`：

```
> 由 cospowers-fixbug v{X.Y.Z} 生成于 {YYYY-MM-DD HH:mm:ss}
```

严格格式规则（违反即视为产物不合格）：
- **`{X.Y.Z}`**：插件 `version` 实测值，不得留空或编造。
- **`{YYYY-MM-DD HH:mm:ss}`**：**必须含到秒的完整本地时间**（如 `2026-10-13 14:58:56`），**取本机当前本地时间**（不是 UTC）；**禁止**只写日期、缺 `HH:mm:ss`。
- **该行只能有这三段**：`由` + `插件名 v版本` + `生成于 时间`。**严禁**混入技能名、阶段名或其它文字（如 `` > 由 cospowers-fixbug v1.0.2 `cos-bug-fix` 阶段生成于 2026-10-13`` 属**错误**）。

后续所有 `output/` 产物（`bug-analysis.md`、`bug-solution.md`、`bug-closure.md`）与看板 `dashboard.html` 同样带版本戳，口径一致。

**`internal/` 过程文件不得带版本戳**：`kb-routing.md`、`investigate-evaluation.md`、`fix-review.md`、`image_evidence_N.md` 等 `internal/` 文件**一律不写**版本戳行——它们是过程记录，非交付物。发现 `internal/` 文件带版本戳即为违规，须删除该行。

## Stop-and-Ask（本阶段触发）

- TD 拉取失败且 What/Where/How 任一缺失 → 按运行模式处理：`interactive` 停下让用户提供，不猜测；`autorun` 用 `[AUTORUN-SIMULATED]` 生成最小自洽预填并记录依据。
- 无 TD 编号、无触发词、但用户要求"排障" → `interactive` 先索取 TD 号或现象描述再继续；`autorun` 无任何可识别现象时返回 `blocked`。

**详情按需加载**：`references/td-auto-fetch.md`、`references/related-skills-and-scripts.md`

完成本阶段后，进入 `cospowers-fixbug:cos-bug-investigate`。