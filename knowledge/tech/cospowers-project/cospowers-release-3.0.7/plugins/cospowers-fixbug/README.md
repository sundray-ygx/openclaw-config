# cospowers-fixbug

TD 排障（fixbug）SOP 插件：以 TD/缺陷现象为入口，按**多阶段 SOP** 编排「获取问题 → 根因调查 → 修复验证 → 闭环归档」。

## 定位

- **多技能 SOP**：SOP `fixbug` 含 4 个阶段，各有一个独立 entry skill，由 `cospowers-master` 串行编排（多 stage 串行编排）。亦可直接调用任一阶段。
- **PEV 对齐**：调查阶段（triage/investigate）只读，修复阶段（fix）需置信度 ≥ High 或用户显式批准，与原项目 Plan-Execute-Verify 的「证据门禁」精神一致。

## SOP 四阶段

| SOP stage | entrySkill | 职责 | 主要产出 | 可跳过验证 |
|-----------|-----------|------|---------|-----------|
| `bug-triage` | `cos-bug-triage` | 获取 TD/问题 + 5W1H 预填 + 知识 Hub 预检 | `output/td-info.md` | — |
| `bug-investigate` | `cos-bug-investigate` | 根因调查 + KB 定位代码 + 假设与置信度 + **独立评审** | `output/bug-analysis.md` + `internal/kb-routing.md` + `internal/investigate-evaluation.md` | — |
| `bug-fix` | `cos-bug-fix` | 变更确认门 + 实施修复 + **验证** | `output/bug-solution.md` + `internal/fix-review.md` | ✅（noRun）|
| `bug-closure` | `cos-bug-closure` | TD 闭环四项 + 知识归档 + **重跑看板** | `output/bug-closure.md` + 闭环四项 + Capsule/Recipe | — |

调查阶段不写代码；人仅在 `bug-fix` 阶段的变更确认门、commit 门、闭环四项审查三处介入。

## 验证流程（bug-fix 阶段）

`bug-fix` 阶段的验证 = HARD GATE 三段 + Quality Gate：

- **3a** bug 场景测试必须 PASS（先失败后通过）
- **3b** 关联回归套件必须仍通过
- **3c** 证据：跑验证命令读完整输出，不无证据声称成功
- **Quality Gate**：语言/覆盖率/复杂度/DFX/SDL 检查，P0/P1 阻塞 commit

### 验证降级（noRun，自动推导，无需配置）

某些产品线本地无法完成编译/部署验证（如需远程编译部署的场景）。**本插件不提供配置文件**，是否跳过由主 agent 在 `bug-fix` 阶段依据改动的文件类型与本地可验证性推导，拿不准即按正常验证执行。

推导判据、留痕格式与对照表的**唯一权威来源**是 `cos-bug-fix/SKILL.md` 的「验证步骤与跳过对照表 / 验证跳过」段——本 README 只给结论概要，不重复判据。要点：可跳过 3a/3b/3c 命令型检查与 Quality Gate 命令型检查；**不可跳过**根因消除的静态论证、`bug-fix` 阶段变更确认门、闭环四项；跳过须在 `internal/fix-review.md` 的「验证记录」留痕且**禁止伪造 PASS**。

## 目录结构

```
plugins/cospowers-fixbug/
  .claude-plugin/plugin.json       Claude 清单
  .codex-plugin/plugin.json        Codex 清单（skills + interface）
  cospowers.config.json            规则位点（_version）
  package.json                     零依赖，validate / test 脚本
  agents/                          叶子子代理（investigate / evidence / quality-gate / evaluator / knowledge-search）
  references/                      共享引用池（阶段详情/模板/约束文档，含 knowledge-base-discovery.md）
  scripts/                         共享脚本（paths/get/td_api/search/render_dashboard/validate-structure/read-autorun-override）
  skills/
    cos-bug-triage/       SKILL.md + agents/openai.yaml
    cos-bug-investigate/  SKILL.md + agents/openai.yaml
    cos-bug-fix/          SKILL.md + agents/openai.yaml
    cos-bug-closure/      SKILL.md + agents/openai.yaml
  tests/contracts.test.mjs         合同测试（agents / allowed-tools / 配置 / 编排器契约）
```

## 子代理（上下文隔离）

按仓库两层架构：`skills/*/SKILL.md` 只做编排合同并声明 `Agent(...)`，真正的执行体是 `agents/<role>.md` 叶子子代理，跑在独立上下文，主上下文只收结论。

| 叶子 Agent | 形态 | 职责 |
|-----------|------|------|
| `cospowers-fixbug:investigate` | thin wrapper（`skills: bug-investigate-root-cause`）| 根因调查、KB 路由、模式分析、假设与置信度 |
| `cospowers-fixbug:evidence` | self-contained（maxTurns 24）| 图片证据提取 + 图片↔日志↔知识库交叉验证 |
| `cospowers-fixbug:quality-gate` | self-contained（maxTurns 20）| commit 前修复质量门禁 6 维度检查 |
| `cospowers-fixbug:evaluator` | thin wrapper（`skills: bug-investigate-evaluator`）| 独立只读评审根因分析产物（作者/评审者分离）|
| `cospowers-fixbug:knowledge-search` | self-contained（maxTurns 40）| 闭环归档前查重；**目标目录由调用方显式传入 `stageRoot`**，不用其他插件的 knowledge-search |

叶子 Agent 不与用户交互：需用户决策时返回 `status: blocked` + 原因，由主 agent 按运行模式处理（`interactive` 询问用户 / `autorun` 代理决定并记录依据）。

## 输出产物目录

所有产物写入**被排查项目**的产物根下，路径在全 SOP 生命周期内**固定不变**（后续阶段追加内容，不新建、不改名）。

产物根由 `scripts/paths.mjs` 统一解析：从当前目录逐级向上找含 `.cospowers/` 的目录作为项目根，产物根 = `<docsRoot基座>/docs/fixbug`；`docsRoot` 基座默认 `.cospowers`（可配 `paths.docsRoot`），各阶段 outdir 默认 `docs/fixbug`（可配 `stages.<key>.outdir`）：

```bash
node {插件根}/scripts/paths.mjs
# → {"projectRoot":"...","docsRoot":"...","fixbugRoot":"<projectRoot>/<docsRoot>/fixbug"}
```

下文以 `{fixbugRoot}` 代指该绝对路径。

**TD 驱动**（输入含 TD 号）：`{fixbugRoot}/{TD号}/`，其下分 `output/`（正式产物）与 `internal/`（过程文件）两层（与 `cospowers-micro-design` 等插件一致）：

```
{fixbugRoot}/{TD号}/
  output/                                 面向用户/TD 缺陷单的正式交付物
    td-info.md             Stage 1 · bug-triage      TD 信息 + 5W1H 预填
    bug-analysis.md        Stage 2 · bug-investigate 根因分析（置信度唯一权威位置）
    bug-solution.md        Stage 3 · bug-fix         修复方案 + 变更清单
    bug-closure.md      Stage 4 · bug-closure     闭环四项
    dashboard.html         调查阶段收尾生成、闭环阶段必做重跑（render_dashboard.js）
  internal/                               过程文件（可追溯，非交付物）
    kb-routing.md          Stage 2 · bug-investigate 知识库模块路由结论 + 降级记录
    investigate-evaluation.md Stage 2 · bug-investigate 独立评审报告（评审者写入）
    fix-review.md          Stage 3 · bug-fix         修复审查 + 验证记录（含 noRun 留痕）
    image_evidence_N.md    Stage 2 · bug-investigate 图片证据附录（TD 含图片附件时）
    _image_index/{图片名}.json                       图片索引（evidence 叶子产出）
    image_N.png            Stage 1 · bug-triage      TD 描述截图（get.js 下载，过程材料）
    attachment_N.<ext>     Stage 1 · bug-triage      TD 附件原始文件（get.js 下载，过程材料）
```

> 所有 `output/` 产物首行写入**插件版本戳** `> 由 cospowers-fixbug v{X.Y.Z} 生成于 {YYYY-MM-DD HH:mm:ss}`；看板 `dashboard.html` 页头/页脚同样带版本戳。

**非 TD 驱动**（仅描述现象、无 TD 号）：`{fixbugRoot}/_reports/`

```
{fixbugRoot}/_reports/
  output/
    {YYYY-MM-DD}-{issue}-troubleshooting.md   单文件，investigate 建立、fix / closure 追加同一文件
    dashboard.html                            本地 HTML 看板（调查阶段生成、闭环阶段必做重跑）
  internal/                                   评审、图片证据等过程文件
```

- `{YYYY-MM-DD}` = 排障开始日期；`{issue}` = 现象短语 kebab-case（如 `tray-crash-on-stop`）。
- 非 TD 驱动**不产出** `bug-analysis.md` / `bug-solution.md` 等分散文件，全部并入同一份 Troubleshooting Report。

看板生成与重生成：

```bash
node {插件根}/scripts/render_dashboard.js {fixbugRoot}/{TD号}
node {插件根}/scripts/render_dashboard.js {fixbugRoot}/_reports --title 2026-09-21-tray-crash-on-stop
```

**纯本地、无网络上报**：看板为自包含单文件 HTML（内联 CSS、无外部依赖），浏览器直接打开；产物更新后可重跑覆盖。

**内容结构（精简优先）**：首页默认只呈现关键信息——顶部关键指标（置信度 / 故障分类 / 验证状态 / 改动量），然后是「总结」（原因、解决方案、影响模块、测试建议）与「修复信息」（变更文件、代码改动量、bug 场景与回归测试结果）；各阶段产物全文收入页面底部**可折叠附录**，点击展开查阅。改动量优先取产物登记（`fix-review.md` 的「修复记录」），未登记时回退到在 stageRoot 所属 git 仓库跑 `git diff --numstat`（含未跟踪新增文件），**无数据时显示「未登记」而非编造**。

看板在**调查阶段收尾**首次生成（此时「总结」「修复信息」多为空），在**闭环阶段必做重跑**后才能得到完整报告——重跑是闭环收尾的组成部分，非可选增强；执行后须确认 `output/dashboard.html` 的「总结」「修复信息」两区非空。页面顶部关键指标中的**置信度取自 `bug-analysis.md` 的权威值**，仅在 0–100 且带 `%` 的行内取值，>100 一律判为抽取失败显示「未登记」（不会出现 >100% 的失真数字）。

## 依赖（均为可选，不可用即降级）

- `cospowers-master:daedalus-knowledge` —— 知识 Hub 预检索/归档（bug-triage / bug-closure，入口读项目 `.cospowers/cospowers.config.json` 的 `knowledgeArchive.skill`）
- **项目 KB skill** —— KB 模块路由（bug-investigate，入口读同配置的 `kb.skill` / `kb.localPath`，可降级到 Grep/Glob）；选择与降级链见 `references/knowledge-base-discovery.md`
- 千流网关 token：`~/.qianliu/config.json` 的 `qianliu-gateway.token`（TD 自动拉取）

> Crash dump 分析、图片证据提取、质量门禁均为**本插件内置子代理**（`agents/`）。图片解析能力按 `scripts/probe-image-capability.mjs` 自动探测：模型有视觉则直接读图，否则委托**已安装**的图片解析 skill（如 `superuedc:pic-to-code`），都没有才降级留档——探测本身零配置，不强制依赖任何外部 skill。插件领域无关：不内置任何具体业务流文档，具体业务通过项目 KB skill 查询知识库获得。测试/构建命令由项目自行提供，插件不写死任何产品线或构建系统。

## 结构校验与测试

- `npm run validate` = 语法检查（`node --check`）+ 结构校验（`scripts/validate-structure.js`）
- `npm test` = 合同测试（`tests/contracts.test.mjs`）：agents 集与 frontmatter、allowed-tools 声明的角色、编排器契约、flows 已移除、无死配置

结构校验覆盖以下不变量，防止文档漂移：

1. 每个 `SKILL.md` 具备合法 frontmatter（name / description / allowed-tools），且 name 与目录名一致
2. SKILL.md / config / references 中引用的 `references/xxx.md` 路径都存在（**防悬空引用**）
3. `references/` 下每个文档至少被一处引用（**防孤儿文档**）
4. 四个 SOP stage 与 `cospowers-master/hooks/sync-template.mjs` 注册一致，entrySkill 目录存在
5. `cospowers.config.json` 的 rules 位点指向存在的文件，且每个位点被某 SKILL.md 的「强制约束」段在运行时引用（**防 rules 断链**）
6. KB 查询入口不硬编码具体 skill 名，统一走 `knowledge-base-discovery.md` 的降级链（**防产品线/skill 绑死**）

> **阶段约定**：四个阶段各司其职、只做本阶段的事——`bug-triage`（TD 获取 + 知识预检）、`bug-investigate`（根因调查 / 模式分析 / 假设与置信度）、`bug-fix`（变更确认 / 实施与验证）、`bug-closure`（闭环四项 + 知识归档）。跨阶段引用一律用阶段名，不再使用全局 Phase 编号。

## SOP 注册

`.cospowers/stage-config.json`：

```jsonc
"sops": [
  {
    "id": "fixbug",
    "name": "TD排障修复",
    "stages": ["bug-triage", "bug-investigate", "bug-fix", "bug-closure"]
  }
],
"stages": {
  "bug-triage":      { "name": "TD获取与知识预检", "entrySkill": "cos-bug-triage" },
  "bug-investigate": { "name": "TD根因调查",       "entrySkill": "cos-bug-investigate" },
  "bug-fix":     { "name": "TD修复与验证",     "entrySkill": "cos-bug-fix" },
  "bug-closure":     { "name": "TD闭环总结",       "entrySkill": "cos-bug-closure" }
}
```

> **注意（上游同步）**：`.cospowers/stage-config.json` 是 git 忽略文件，SessionStart hook
> （`cospowers-master/hooks/sync-template.mjs`）会按「上游优先」从 IPD 模板仓库
> （`http://ipd.sangfor.com/api/ipd/cospowers_template/get_template`）覆盖。因此：
> - 本插件已在 `sync-template.mjs` 的 `DEFAULT_CONFIG`（IPD 不可达时的本地回退）中注册 `fixbug` SOP 四阶段；
> - 对**已纳入 IPD 同步**的项目，需同时在 **IPD 模板仓库的 `stage-config.json`** 中追加上述 SOP 与 stages，
>   否则会话启动时 IPD 版本会覆盖本地注册。