# 更新日志（Changelog）

Cospowers v3 的版本变更记录：每个版本**新增了什么能力、修了什么、有没有破坏性变更与迁移动作**。
格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循
[语义化版本](https://semver.org/lang/zh-CN/)；插件内部的实现细节见 `git log`。

> 版本号有三层：仓库版本（`package.json`）、各插件版本（`plugin.json`）、市场登记版本
> （`marketplace.json`）。本文件按**仓库版本**分节，插件版本的变化在条目里点名（如 `tdd-loop 3.3.8`）。
> 发版时怎么生成与校对，见[发版手册](docs/release/README.md)。

## [未发布]

<!-- 未发布的改动攒在这里；发版时由 scripts/update-changelog.mjs 生成新小节 -->

## [3.0.6] - 2026-10-14

本批 7 个插件升 **PATCH**，并首次随一键安装分发 **cospowers-fixbug** 插件（TD 排障四阶段 SOP）；
仓库版本 3.0.5 → 3.0.6。

### ✨ 新特性

- **新增 cospowers-fixbug 插件**（`1.0.1`）：TD 排障 SOP —— 以 TD / 缺陷现象为入口，四个阶段串行编排
  （获取问题 → 根因调查 → 修复验证 → 闭环归档），每阶段一个入口 Skill，也可单独调用任一段。
- **cospowers-tdd-loop**（`3.3.10`）：`cos-tdd-init` 同一 Level 支持多个**具名 checker** —— C++ + Go
  这类混合工程可以各跑各的单测，不必挤在一个 checker 里。
- **cosknow**（`2.5.3`）：`kb-search` 支持**外层多仓布局** —— 项目根自身不是 git 仓时，逐个查询各子仓
  图谱再融合；分支对齐检查也按子仓分别做。

### 🔧 行为变更

- **SOP `fixbug`**：由「需求澄清 → 计划 → 编码初始化 → 编码」换成 TD 排障四阶段
  （`bug-triage` → `bug-investigate` → `bug-fix` → `bug-closure`），需要先装 `cospowers-fixbug`。
  已在跑的老 run 按自己状态文件里的阶段继续，不受影响。

### 🐛 缺陷修复

- **cospowers-tdd-loop**（`3.3.10`）：系列问题修复，如：
  - L1 证据门禁修复；
  - 大仓库的源码指纹与 L1 检查不再被子进程 1 MiB 输出上限卡死；
- **cospowers-module-design**（`3.0.11`）：修复全量重评放大器导致的耗时过长问题。

### 📦 本版插件版本

| 插件 | 版本 | 说明 |
| --- | --- | --- |
| cospowers-fixbug | 1.0.1 | 新增：TD 排障四阶段 SOP |
| cospowers-master | 3.2.10 | ↑ 3.2.9：SOP `fixbug` 换成四阶段 |
| cospowers-tdd-loop | 3.3.10 | ↑ 3.3.9：L1 证据门禁修复；同一 Level 多 checker |
| cosknow | 2.5.3 | ↑ 2.5.2：`kb-search` 支持外层多仓布局 |
| cospowers-module-design | 3.0.11 | ↑ 3.0.10：重评放大器导致的耗时修复 |
| cospowers-system-requirements | 3.2.17 | ↑ 3.2.16：内部（测试代码改动） |
| cospowers-feature-design | 3.2.3 | ↑ 3.2.2：内部（测试代码改动） |
| cospowers-decompose | 3.0.6 | ↑ 3.0.5：内部（测试代码改动） |

升级：`npx cospowers-cli update`（保留原来的安装范围）。

## [3.0.5] - 2026-09-29

本批 8 个插件升 **PATCH**，cosknow 随上游升到 **2.5.2**；仓库版本 3.0.4 → 3.0.5。

### ✨ 新特性

- **产物版本号标识（doc-version）**：阶段插件交付到 `<docsRoot>/<阶段>/output/` 的 Markdown 与 YAML
  会自动带上产出它的插件与版本 —— `<!-- cospowers:doc plugin=<插件名>@<插件版本> -->`，作为版本溯源的依据。
- **五个设计阶段支持「修订已发布产物」**（`cospowers-draft-solution` / `cospowers-overall-design` /
  `cospowers-feature-design` / `cospowers-module-design` / `cospowers-micro-design`）：
  `/cos-master -revise <阶段> <改动要求>` 在这五处都有落点 —— 直接改已发布的正式产物，不新建 run、
  不重跑下游、不重新评审
- **cospowers-tdd-loop**：`qianliu-tp`（千流 TP 测试平台）改为公共 Skill，恢复 2.x 的对话式用法 ——
  直接对用户开放查用例、修改用例并写回 TP、查修改历史与执行进度等。
- **cosknow**（`2.3.1` → `2.5.2`）：`kb-publish` 支持外层目录的**多仓批量发布**；`kb-relation` 支持
  **跨仓关联关系**构建；知识库支持**多分支管理**。

### 🔧 行为变更

- **cospowers-master 模板同步**：`cospowers.config.json` 改为**本地优先** —— 本地已有这个文件时同步不覆盖、
  也不删除它；其余受管文件（`rules/`、`templates/`、`stage-config.json` 等）仍是上游优先。

### 🐛 缺陷修复

- **cospowers-master 模板同步**：IPD token 失效后支持自愈，失败也不再静默，此前token过期后模板同步长期停滞而用户无感知。
- **cospowers-master 模板同步**：模板文件以远端优先，此前只比远端 HEAD，本地改动会被一直留着。
- **cospowers-master**：全部阶段 done 之后带文本不再被自动判成修订，修订语义交给模型判断。
- **cosknow**：`kb-init` 不再要求 git ≥ 2.28；构建图谱的提示不再每次消息重复注入。

### 📦 本版插件版本

| 插件 | 版本 | 说明 |
| --- | --- | --- |
| cosknow | 2.5.2 | ↑ 2.3.1：多仓批量发布、跨仓关联、多分支管理；kb-init 不再要求 git ≥ 2.28 |
| cospowers-master | 3.2.9 | ↑ 3.2.8：产物版本号盖印 hook；模板同步 401 自愈与三处修复 |
| cospowers-system-requirements | 3.2.16 | ↑ 3.2.15：候选文档校验时盖印并纳入哈希 |
| cospowers-draft-solution | 3.0.5 | ↑ 3.0.4：修订已发布产物合同 |
| cospowers-overall-design | 3.0.8 | ↑ 3.0.7：同上 |
| cospowers-feature-design | 3.2.2 | ↑ 3.2.1：同上 |
| cospowers-module-design | 3.0.10 | ↑ 3.0.9：同上 |
| cospowers-micro-design | 3.0.6 | ↑ 3.0.5：同上 |
| cospowers-tdd-loop | 3.3.9 | ↑ 3.3.8：`qianliu-tp` 改为公共 Skill |

升级：`npx cospowers-cli update`（保留原来的安装范围）。

## [3.0.4] - 2026-09-22

本批 6 个插件升 **PATCH**，并首次随一键安装分发 **cosknow** 知识库插件；仓库版本 3.0.3 → 3.0.4。

### ✨ 新特性

- **新增 cosknow 插件**（`2.3.1`）：AI 驱动的代码仓知识库管理（内置 `kb-*` 技能）—— 项目预分析与
  初始化、知识文档生成与增量更新、质量评估与修复、云端发布与拉取、统一知识查询与图谱问答。
- **cospowers-master**（`3.2.8`）：跨阶段修订 —— `/cos-master -revise <阶段> <改动要求>` 可带着改动
  要求重新打开已发布过产物的阶段，只改这一处、不重跑下游。
- **cospowers-system-requirements**（`3.2.15`）：评审产物改为固定契约的结构化文件（不符合契约判
  `incomplete`、本轮不能推进）；Verify 路由脚本化，阶段发布后的小修订不再重跑 PEV。

### 🔧 行为变更

- **cospowers-master 的 commit 技能**：提交消息不再附加任何 AI 署名 / `Co-Authored-By` / 会话链接
  尾行 —— `[AI-COMMIT]` 标签已经标明由 AI 执行。

### 🗑 移除

- **marketplace**：下架 `cospowers-requirements`（TR1 用户需求）—— 它不在默认 SOP 序列里，
  不再随一键安装分发（仓库里保留源码，见 `plugins/cospowers-requirements/`）。

### 📦 本版插件版本

| 插件 | 版本 | 说明 |
| --- | --- | --- |
| cosknow | 2.3.1 | 新增：知识库管理（`kb-*` 技能） |
| cospowers-master | 3.2.8 | ↑ 3.2.7：跨阶段修订 `-revise` |
| cospowers-system-requirements | 3.2.15 | ↑ 3.2.14：评审文件契约、Verify 路由脚本化 |
| cospowers-micro-design | 3.0.5 | ↑ 3.0.4：知识库入口指向 cosknow |
| cospowers-module-design | 3.0.9 | ↑ 3.0.8：同上 |
| cospowers-draft-solution | 3.0.4 | ↑ 3.0.3：同上 |
| cospowers-requirements | 3.0.5 | ↑ 3.0.4：已下架、不再分发 |

升级：`npx cospowers-cli update`（保留原来的安装范围）。

## [3.0.3] - 2026-09-19

**内源基线**：就是 tag [`v3.0.3`](https://git.sangfor.com/ai-native/cospowers/cospowers/-/tags/v3.0.3)
（v3 分支当前状态）。本文件从这版开始记，之后每个版本的条目由
`scripts/update-changelog.mjs` 从 `v3.0.3..<新 tag>` 区间的提交生成；
再往前的历史没有按 Conventional Commits 记录，逐条见 `git log`。

### 本版包含的插件

下表是 `v3.0.3` 当时的快照：

| 插件 | 版本 | 说明 |
| --- | --- | --- |
| cospowers-master | 3.2.7 | 3.0 主流水线：`/cos-master` 单命令立项与逐阶段推进 |
| cospowers-draft-solution | 3.0.3 | 方案初稿（0 阶段） |
| cospowers-requirements | 3.0.4 | 用户需求（TR1） |
| cospowers-system-requirements | 3.2.14 | 系统需求（TR2） |
| cospowers-overall-design | 3.0.7 | 总体设计（TRD / OpenAPI / 质量与 Route C 收尾） |
| cospowers-feature-design | 3.2.1 | 特性设计（总体 + 模块合并，一个特性一套设计文档） |
| cospowers-module-design | 3.0.8 | 模块设计（模块方案选型、数据库 / FMEA、跨设计质量） |
| cospowers-micro-design | 3.0.4 | 微型设计（小改动单模块） |
| cospowers-decompose | 3.0.5 | 任务拆解：`implementation-plan.md` / `task-graph.md` / `tasks.json` |
| cospowers-tdd-loop | 3.3.8 | 编码阶段的多层 TDD 工作流（L1 单测 / L2 功能测试） |
| cospowers-qianliu-ipd | 3.0.7 | 千流 IPD 工作项与交付物管理 |

另有 `superuedc`（3.0.2，前端工作流），来自独立仓库 `uedc/architecture/superuedc`，
以 `git-subdir` 方式登记在 marketplace 里，不在本仓库维护。
