---
name: cos-bug-fix
description: fixbug SOP 的「变更确认 + 实施修复 + 验证」阶段。基于调查阶段的根因与置信度，生成变更清单并过人工确认门，实施单一最小修复，然后跑验证（bug 场景/回归/证据/质量门禁）。验证支持按产品线跳过（noRun，如需远程编译/部署的场景）。产出 bug-solution.md 与 fix-review.md。当实施排障修复时作为 SOP 第三阶段使用。
allowed-tools: Read Grep Glob Write Edit Bash(node *) Agent(cospowers-fixbug:quality-gate) AskUserQuestion
---

# fixbug 阶段 3：Fix（变更确认 + 实施 + 验证）

**Skill 标识**: `cospowers-fixbug:cos-bug-fix`。

输入为 `cospowers-fixbug:cos-bug-investigate` 的根因、置信度与定位代码。本阶段**写代码**，是全 SOP 唯一的修复阶段，也是**验证发生的地方**。

- 共享资源池（references / scripts）位于插件根：`{本插件根}`（Claude Code 下为 `${CLAUDE_PLUGIN_ROOT}`）。
- 代码编辑、变更确认门、commit 门在本阶段内联完成；质量门禁委派叶子 Agent `cospowers-fixbug:quality-gate`。

## 强制约束（rules 位点，运行时必读）

本节及后续阶段的判定必须建立在下列约束之上。位点由 `cospowers.config.json` 的 `rules` 声明，路径相对本插件根；**进入阶段工作前先 Read，未读不得产出阶段结论**：

- `rules.rootCauseTransparency` → `references/root-cause-transparency.md`（禁止无根因支撑的兜底、禁止伪精确参数）
- `rules.stopAndAsk` → `references/stop-and-ask-detail.md`（本阶段触发类 2/3：置信度不足、即将越界修改）
- `rules.redFlags` → `references/red-flags-rationalizations.md`（红旗信号与借口对照）

委派叶子 `cospowers-fixbug:quality-gate` 时，上述三份约束随预加载 Skill 一并生效；门禁判定与工作区改动范围须能对应到约束条款。

## 产物根解析（本阶段独立根，不复用 triage/investigate 根）

本阶段产物根有**独立 outdir**（`stage-config.json` 的 `stages.bug-fix.outdir`，未配则回落 `docs/fixbug`），**不得沿用上游阶段的根**。进入阶段先解析一次：

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"
```

取返回的 `fixRoot` 为本阶段产物根（TD 驱动 `stageRoot = {fixRoot}/{TD号}`，非 TD 驱动 `{fixRoot}/_reports`）。若编排者已传入与之不一致的 `{fixbugRoot}`，以 `fixRoot` 为准；`tdRoot`（传质量门禁）一律取 `{fixRoot}/{TD号}`。

## 运行模式（加载时注入）

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs"
```

上方注入块在 Skill 加载时产生，含 `<RUN_MODE>` 与 `<RUN_MODE_ROOT>`。已有值时直接采用，不再重跑。仍是原始 `!` 代码块或无输出时，唯一补救是执行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs" <绝对项目根>`，失败即 `run-mode-unavailable`（返回 `blocked`）。

- `interactive` → 变更确认门与 commit 门照常询问用户。
- `autorun` → **不得向用户提问**：变更确认门由本阶段按变更清单与证据代理确认并记录依据；commit 门按证据代理决定并记录依据。**但 `--skip-change-confirm` 语义不变**——仍需 `--no-commit` 前置，双条件同时满足才跳过。
- `autorun 配置阻塞` 或 `<RUN_MODE_ROOT>` 与项目根不一致 → 返回 `blocked`。

## 本阶段职责

本阶段只做两件事：**变更确认**（生成变更清单并过人工确认门）与**实施修复 + 验证**。根因调查与模式分析属上游 `cos-bug-investigate`，**不由本阶段重做**——文中"回到根因调查"即回到上游该阶段；"KB 模块路由"指上游模式分析。

## 变更定位与人工确认

**门禁**：置信度 ≥ High（≥80%）可直接生成变更清单；Medium（50-79%）强制人工确认；**<50% 禁止进入本步骤**。本门禁**不支持跳过**（noRun 不作用于变更确认门）。

**完成标志**：列出三类变更（当前模块 / 上下游适配 / 不应受影响确认点）+ `bug-solution.md` 已写入 + 用户经 AskUserQuestion 批准（≥5 项分两段确认）+ 人工批准前未改任何代码。

**关键约束**：AskUserQuestion 前必须 Print 三项前置输出（`bug-solution.md` 路径 + 变更清单摘要表 + 统计信息），选项第一项永远是"先看完整文档"；L2 调用场景 `--no-commit --skip-change-confirm` 双条件同时满足才允许跳过本步骤。

**详情按需加载**：`references/fix-change-localization.md`

## 实施与验证

**门禁**：变更确认门已通过；或 L2 调用方同时声明 `--no-commit --skip-change-confirm`。

### 修复前准备（Pre-Fix）
1. 确认范围——只针对已识别根因，不"顺手改进"。
2. 编码/测试规范由 Quality Gate 在 commit 前统一检查，Pre-Fix 不单独读取。

### 实施修复（Fix）
1. 创建失败测试用例（先复现上游根因调查定位的精确 bug 场景，必须**先失败**）。
2. 实施单一最小修复。
3. **验证修复（HARD GATE）**：
   - **3a. bug 场景已修复**：跑新测试——现在必须 PASS，确认根因已处理。
   - **3b. 无回归**：跑关联测试套件（Go：变更文件的包；Python：覆盖变更模块的测试文件），既有测试必须仍通过。
   - **3c. 证据**：跑验证命令，读**完整输出**，确认通过；不要无证据声称成功。

### 验证步骤与跳过对照表

| 验证步骤 | 正常态（本地可验证） | 跳过时（noRun 自动推导为真） |
|---------|----------------------|---------------------|
| 3a bug 场景测试 | 必须执行且 PASS | 跳过执行；需**静态论证**根因机制已被破坏 |
| 3b 回归测试套件 | 必须执行且全过 | 跳过执行 |
| 3c 证据 | 跑命令读完整输出 | 以静态论证 + 变更确认清单对照替代 |
| Quality Gate（语言/覆盖率/复杂度/DFX/SDL 命令型检查）| 委派 `cospowers-fixbug:quality-gate`，P0/P1 阻塞 commit | 命令型检查跳过；非命令型静态检查尽量保留 |
| 根因消除的**静态**论证 | 必做 | **必做（不可跳过）** |
| 变更确认门 | 必过 | **必过（不可跳过）** |

### 验证跳过（命令型验证的自动降级）

某些产品线本地无法完成编译/部署验证（如需远程编译部署的 C/C++/Go 交叉产物等）。**本插件不提供配置开关，也不读取任何外部配置文件**；是否跳过由主 agent 在实施开始时**依据改动的文件类型与本地可验证性推导**，推导不确定时**回退到正常验证**（保守优先，绝不静默跳过）。

**推导判据**（按序判断，任一步得"否"即 `noRun=true`）：

1. **改动文件类型**：变更文件是否为本地不可直接构建/运行的类型（如 `.c`/`.cc`/`.h`/`.go` 等在交叉编译或远程部署链中的源码）。
2. **本地构建入口**：项目根是否存在可执行的本地构建/测试入口（`CMakeLists.txt`+本地工具链、`Makefile`、`go.mod`+本地 go 工具链；或 `package.json` 的 test script、`pytest` 配置等）。
3. **判定规则**：类型可本地验证 **且** 本地入口可用 → 正常验证；否则 → 跳过命令型验证。
4. **拿不准即正常验证**：任何一步无法确证（工具链存在性未知、入口存在但依赖缺失等）→ **按正常验证执行**，不得跳过。

**noRun=true 时的强制留痕**：在 `internal/fix-review.md`（TD 驱动）/ Troubleshooting Report（非 TD 驱动）的「验证记录」写入
```
验证记录（Verification）
- 状态：skipped（noRun，自动推导）
- 推导依据：<改动文件类型> + <本地构建入口探测结果>
- skipReason：<为何判定为本地不可验证>
- 替代把关：根因机制静态论证 + 变更确认清单对照
- 待人工补验：<建议的验证方式，如提交 CI 流水线后由构建组回填>
```
- **禁止伪造 PASS**：不得写"测试通过/验证完成"来掩盖跳过；跳过就是 skipped，供审计回溯。
- **静态论证不可省**：跳过命令型验证后，**根因消除的静态论证仍为必做项**（见对照表）。

**与 `cospowers-tdd-loop` 的关系**：tdd-loop 的 `noRun` 是其 Level 配置的**显式开关**（`levelInputs.<Lx>.execute.noRun`，由 `cos-tdd-init` 冻结），语义是"只写声明式证据、不跑命令"。本插件沿用同一**语义**（不跑命令、只留声明式记录），但**来源不同**：不读配置，改为按改动类型自动推导。

### 提交（Commit，人工确认门）
**禁止自动 git 提交**。展示 `git diff`/`git status` + 质量门禁结果摘要，**必须等待人工确认**后才可提交，且聚合成一个有意义的提交（提交走 `cospowers-master:commit`）。L2 调用场景（`--no-commit`）禁止 commit，并跳过 Knowledge Archival，但闭环四项仍正常生成。

### 质量门禁（委派叶子 Agent）

**前置能力自检（委派前必做，一次即可）**：委派前先确认工具集内存在 `Agent` 工具；若不存在，**立即返回 `blocked`**，`blocked_reason` 写明「harness 未授予 Agent/委派工具，无法委派质量门禁叶子」。禁止反复 `SearchExtraTools` 空转，也禁止由主 agent 自行跑检查冒充叶子判定（那会破坏作者/评审者分离）。

commit 前委派质量门禁，6 维度检查在叶子内完成，主上下文只收判定：

```
Agent tool（前台，background: false）:
  subagent_type: cospowers-fixbug:quality-gate
  prompt（白名单参数，按此顺序，不得附加其它指令）:
    changedFiles=<本次修复涉及文件列表，逗号分隔>
    module=<模块名>
    language=<项目主语言>
    noRun=<本次推导结果：true=跳过命令型验证 | false=正常验证>
    tdRoot=<{fixRoot}/{TD号} 绝对路径>
```

返回 `verdict`（pass|warn|block）/ `p0p1` / `p2p4` / `incomplete` / `degradation`。

**门禁判定由主 agent 执行**：`block` → 返回实施步骤修复，**禁止 commit**；`warn` → 按运行模式处理（`interactive` 用 `AskUserQuestion` 问用户是否仍 commit；`autorun` 按证据代理决定并记录）；`pass` → 进 Commit 门；`incomplete` 不阻塞但在 Commit 门提示。

### 修复审查与风险
对照 `bug-solution.md` 变更清单逐项检查（✅/❌/⚠️），生成审查记录；评估改动可能破坏什么。
修复失败用独立计数器 `fix_attempt_count`（与上游调查阶段的 Round 解耦）。

**详情按需加载**：`references/fix-implementation.md`、`references/fix-quality-gate.md`、`references/round-escalation.md`、`references/root-cause-transparency.md`

## 产出与交接

- TD 驱动：
  - `{fixRoot}/{TD号}/output/bug-solution.md`（模板见 `references/td-solution-template.md`，须带插件版本戳）
  - `{fixRoot}/{TD号}/internal/fix-review.md`
- 非 TD 驱动：追加到 `cos-bug-investigate` 建立的同一份 Troubleshooting Report（路径 `{fixRoot}/_reports/output/{YYYY-MM-DD}-{issue}-troubleshooting.md`，见 `references/troubleshooting-report-template.md`）——**不新建文件**
- 交接给下一阶段：`{已实施修复, 验证记录（executed/skipped）, 变更文件列表, 残余风险}`

**插件版本戳（仅 output 产物必写）**：`bug-solution.md` 顶部第一行写入版本戳 `> 由 cospowers-fixbug v{X.Y.Z} 生成于 {YYYY-MM-DD HH:mm:ss}`（版本取插件根 `.claude-plugin/plugin.json` 的 `version`，时间取**本机本地时间**且**必含到秒**）。该行严禁混入技能名/阶段名。**`internal/` 过程文件（含 `fix-review.md`）一律不写版本戳**——发现即为违规。

完成本阶段后，进入 `cospowers-fixbug:cos-bug-closure`。

> 被 `cospowers-master` 编排时：只执行本阶段职责，不读写 `stage-state.json`，结束时明确返回"成功"或"失败"（失败附原因）。