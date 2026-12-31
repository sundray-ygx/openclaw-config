# CoSpowers Master 使用文档

> 版本：3.0.0 ｜ 适用宿主：Claude Code / Codex ｜ 运行环境：Node.js ≥ 18

`cospowers-master` 是 CoSpowers 3.0 的**主控流水线插件**。它本身不产出需求、设计、计划或代码，只负责一件事：把一条需求从"立项"到"编码"的各个阶段，按 SOP 顺序**一次推进一格**。

- 你只需记住一个命令：`/cos-master <需求原文或需求文档路径> [-sop <id>] [-f <feature>]`，一个命令同时立项与推进。
- 断点续跑是"免费"的：单特性可用 `/cos-master` 继续；多特性必须用 `/cos-master -f <feature>`。
- 状态文件是唯一真相：`stage-state.json` 记录每个阶段的完成情况，主控只按它决定下一步。

---

## 目录

- [CoSpowers Master 使用文档](#cospowers-master-使用文档)
  - [目录](#目录)
  - [1. 插件能做什么 / 不能做什么](#1-插件能做什么--不能做什么)
    - [能做什么](#能做什么)
    - [不能做什么](#不能做什么)
  - [2. 核心概念](#2-核心概念)
    - [2.1 状态文件（唯一真相）](#21-状态文件唯一真相)
    - [2.2 SOP](#22-sop)
    - [2.3 阶段与入口 Skill](#23-阶段与入口-skill)
    - [2.4 阶段状态机](#24-阶段状态机)
    - [2.5 手动模式与自动模式（autorun）](#25-手动模式与自动模式autorun)
    - [2.6 项目侧 .cospowers 目录](#26-项目侧-cospowers-目录)
  - [3. 快速开始（5 分钟上手）](#3-快速开始5-分钟上手)
    - [第一步：安装插件](#第一步安装插件)
    - [第二步：立项](#第二步立项)
    - [第三步：逐阶段执行](#第三步逐阶段执行)
    - [第四步：完成](#第四步完成)
  - [4. 日常使用指南](#4-日常使用指南)
    - [4.1 开始一条新需求](#41-开始一条新需求)
    - [4.2 续跑 / 断点续跑](#42-续跑--断点续跑)
    - [4.3 阶段失败后如何恢复](#43-阶段失败后如何恢复)
    - [4.4 查看流水线进度](#44-查看流水线进度)
    - [4.5 修复 TD（fixbug SOP）](#45-修复-tdfixbug-sop)
  - [5. 配置详解](#5-配置详解)
    - [5.1 stage-config.json](#51-stage-configjson)
    - [5.2 cospowers.config.json](#52-cospowersconfigjson)
      - [固定产物目录](#固定产物目录)
    - [5.3 stage-state.json](#53-stage-statejson)
  - [6. 命令与脚本参考](#6-命令与脚本参考)
  - [6. 命令与脚本参考](#6-命令与脚本参考-1)
    - [6.1 /cos-master](#61-cos-master)
    - [6.3 stage\_state.mjs 状态 CLI](#63-stage_statemjs-状态-cli)
  - [7. 规则与模板](#7-规则与模板)
    - [7.1 同步机制](#71-同步机制)
    - [7.2 如何自定义规则与模板](#72-如何自定义规则与模板)
    - [7.3 插件自动补齐](#73-插件自动补齐)
  - [8. 配套技能](#8-配套技能)
    - [8.1 grilling（需求澄清）](#81-grilling需求澄清)
    - [8.2 commit（AI 原生 Git 提交）](#82-commitai-原生-git-提交)
    - [8.3 daedalus-knowledge（团队知识检索）](#83-daedalus-knowledge团队知识检索)
  - [9. 与其它插件的关系](#9-与其它插件的关系)
  - [10. 常见问题（FAQ）](#10-常见问题faq)
  - [若状态文件已存在，直接断点续跑：推进到下一阶段、进入续跑确认或输出完成报告；若状态文件缺失，阻塞并提示提供需求立项。](#若状态文件已存在直接断点续跑推进到下一阶段进入续跑确认或输出完成报告若状态文件缺失阻塞并提示提供需求立项)

---

## 1. 插件能做什么 / 不能做什么

### 能做什么

- 为一条需求完成**立项**：状态文件缺失且提供需求时，按所选 SOP 自动生成 `.cospowers/<feature>/stage-state.json`；状态已存在时只校验不覆盖。同时解析需求输入作为入口 Skill 参数（不落盘 request.md）。
- 按 SOP 顺序**逐阶段调度**：每次调用只推进一个阶段，输出该阶段的入口 Skill、参数与执行闭环。
- **断点续跑**：状态文件记录进度，随时可以继续。
- **失败恢复**：阶段失败后进入续跑确认，确认后 `resume` 在失败处续做该阶段。
- **自动/手动两种模式**：`autorun` 开启后，阶段由子 Agent 自动执行并自动续调，无需逐个确认。
- 安装时自动补齐项目侧配置、规则与模板（`.cospowers/`）。

### 不能做什么

- **不分析需求、不产出业务成果**：需求、设计、任务计划、业务代码由各阶段的入口 Skill（由其它插件提供）完成。
- **不手写状态**：状态只能通过 `stage_state.mjs` 子命令改变，主控禁止直接编辑 `stage-state.json`。
- **不覆盖状态文件**：`stage-state.json` 已存在时，master 只读取并做运行期状态转移，绝不覆盖；立项只在状态文件缺失且提供需求时发生。
- **不并行推进阶段**：任意时刻只处理当前阶段，不得预先启动后续阶段。
- **不替失败阶段干活**：阶段失败就如实标记 `failed`，由用户决定是否继续执行或停止。

> 一句话：**主控只做调度，业务交给阶段插件。**

---

## 2. 核心概念

### 2.1 状态文件（唯一真相）

master 按特性隔离状态，每条特性各有一个 SOP。默认状态路径为 `.cospowers/<feature>/stage-state.json`；feature 由工作区目录标识，SOP 与进度仍以状态文件为准：

- 状态文件缺失且提供需求时，master 按所选 SOP 自动**立项**：从 `stage-config.json` 生成初始状态（全部阶段 `pending`）并写入；
- 状态文件已存在时，master 只读取并做运行期状态转移，**绝不覆盖**；
- `from` 字段标记来源（`manual` 或 `ipd`），供入口 Skill 判断是否需要自行读取上游产物。

```text
.cospowers/
├── .active-feature     # 本地默认特性指针，不入库
├── <feature>/
│   ├── stage-state.json
│   └── docs/           # 本特性的阶段文档
└── stage-state.json    # 遗留状态，保留不迁移
```

### 2.2 SOP

SOP（标准作业程序）是**阶段的固定序列**。默认配置提供以下 SOP：

| SOP id | 名称 | 阶段序列 |
|---|---|---|
| `full-workflow` | 全量流程 | 系统需求 → 总体设计 → 概要设计 → 计划 → 编码初始化 → 编码 |
| `design` | 总设阶段 | 系统需求 → 总体设计 |
| `module-development` | 模块开发（承接总设） | 概要设计 → 计划 → 编码初始化 → 编码 |
| `incremental` | 增量开发 | 系统需求 → 概要设计 → 计划 → 编码初始化 → 编码 |
| `draft-incremental` | 方案初稿增量开发 | 方案初稿 → 系统需求 → 概要设计 → 计划 → 编码初始化 → 编码 |
| `micro` | 小微需求 | 微型设计 → 计划 → 编码初始化 → 编码 |
| `micro-sysreq` | 小微需求（系统需求上游） | 系统需求 → 微型设计 → 计划 → 编码初始化 → 编码 |
| `micro-slim` | 小微需求（轻量编码） | 微型设计 → 计划 → 轻量编码（`cos-tdd-slim`，不需要编码初始化） |
| `fixbug` | 修复TD | TD获取与知识预检 → TD根因调查 → TD修复与验证 → TD闭环总结 |
| `feature-development` | 特性开发 | 系统需求 → 特性设计 → 计划 → 编码初始化 → 编码 |

> 立项时 SOP 由 `-sop <id>` 指定；未指定则取 `stage-config.json` 的 `default` 字段（默认 `incremental`）。
> 状态文件已存在时以 `stage-state.json` 的 `sopId` 为准，`-sop <id>` 仅做一致性校验。

### 2.3 阶段与入口 Skill

每个阶段绑定一个**入口 Skill**（由对应阶段插件提供）。默认映射：

| 阶段 id | 名称 | 入口 Skill | 提供插件 |
|---|---|---|---|
| `draft-solution` | 方案初稿 | `cos-draft-solution` | cospowers-draft-solution |
| `system-requirements` | 系统需求 | `cos-system-requirement` | cospowers-system-requirements |
| `overall-design` | 总体设计 | `cos-overall-design` | cospowers-overall-design |
| `module-design` | 概要设计 | `cos-module-design` | cospowers-module-design |
| `feature-design` | 特性设计 | `cos-feature-design` | cospowers-feature-design |
| `micro-design` | 微型设计 | `cos-micro-design` | cospowers-micro-design |
| `task-decompose` | 计划阶段 | `cos-task-decompose` | cospowers-decompose |
| `tdd-init` | 编码初始化 | `cos-tdd-init` | cospowers-tdd-loop |
| `tdd-coding` | 编码阶段 | `cos-tdd-development` | cospowers-tdd-loop |
| `tdd-slim` | 轻量编码 | `cos-tdd-slim` | cospowers-tdd-slim |
| `req-clarify` | 需求澄清 | `grilling` | cospowers-master 自带 |
| `bug-triage` | TD获取与知识预检 | `cos-bug-triage` | cospowers-fixbug |
| `bug-investigate` | TD根因调查 | `cos-bug-investigate` | cospowers-fixbug |
| `bug-fix` | TD修复与验证 | `cos-bug-fix` | cospowers-fixbug |
| `bug-closure` | TD闭环总结 | `cos-bug-closure` | cospowers-fixbug |

### 2.4 阶段状态机

每个阶段在 `stage-state.json` 中有一个状态，合法转移见 [`TRANSITIONS`](scripts/stage_lib.mjs:265)：

```text
pending ──start──▶ running ──done──▶ done
                      │
                      └──fail──▶ failed
running / failed ──reset（需用户确认）──▶ pending
running / failed ──resume（需用户确认）──▶ running（继续执行，在失败处续上）
done ──reopen（需用户确认）──▶ running（修订已发布产物：`/cos-master -revise <阶段> <改动要求>`，下游不重跑）
```

整体不变量（违反即阻塞，绝不自动修复）：

- `done` 构成连续前缀；
- 最多一个 `running`，其前只能是 `done`，其后只能是 `pending`/`failed`；
- `failed` 之后只能是 `pending`；
- `start` 额外要求前序阶段全部 `done`。

状态图标：`✅ done` ｜ `▶ running` ｜ `✗ failed` ｜ `○ pending`。

### 2.5 手动模式与自动模式（autorun）

由 `stage-config.json` 的 `autorun` 字段控制，差异只体现在执行闭环的第 2、4 步：

| 环节 | 手动模式（`autorun: false`） | 自动模式（`autorun: true`） |
|---|---|---|
| 谁调用入口 Skill | 主控直接调用 | 创建一个 `general-purpose` 子 Agent 调用 |
| 阶段完成之后 | 询问用户是否继续 | 直接续调 `cos-master`，不询问 |
| 适用场景 | 需要逐阶段把关 | 全流程自动跑 |

### 2.6 项目侧 .cospowers 目录

插件安装后，在**项目根目录**自动初始化（由 SessionStart hook 完成）：

```text
.cospowers/
├── stage-config.json        # 阶段流程配置（SOP、阶段、autorun、default）——以上游为准
├── cospowers.config.json    # 项目级运行配置（GitLab Token 等）——本地已存在则以本地为准，否则以上游为准
├── tdd-loop-config.json     # TDD 循环配置（模板仓库提供时才有）——以上游为准
├── rules/                   # 规则与 Checklist——以上游为准
├── templates/               # 各阶段文档模板——以上游为准
├── <feature>/stage-state.json # 特性状态；同步永不触碰
├── <feature>/docs/          # 特性文档；同步永不触碰
├── stage-state.json         # 遗留状态
└── .ipd-sync/               # 同步记忆：manifest.json（上次上游 commit 与每个受管文件的哈希）
```

> master 立项时（缺失且提供需求）创建 `stage-state.json`；已存在时绝不覆盖，缺失且无需求时阻塞提示提供需求立项。

---

## 3. 快速开始（5 分钟上手）

```text
1. 安装插件            → 自动生成 .cospowers/stage-config.json 等
2. /cos-master <需求>   → 立项（按所选 SOP 自动创建状态文件）并推进第一格（每次仅推进一格）
3. /cos-master          → 断点续跑，逐阶段执行，直到全部 done
```

> 默认手动模式：每完成一个阶段询问是否继续，不会自动跑完整个 SOP；将 `stage-config.json` 的 `autorun` 设为 `true` 后，阶段由子 Agent 自动执行并自动续调，直至全部完成。

### 第一步：安装插件

通过 marketplace 安装 `cospowers-master` 及其配套阶段插件（见 [第 9 节](#9-与其它插件的关系)）。

插件安装后，每次会话启动时由 [`sync-template.mjs`](hooks/sync-template.mjs:1) 自动初始化并同步 `.cospowers/`：优先从 IPD 模板服务拉取模板仓库；若拉取失败，则回退为把插件自带 `rules/`、`templates/` 复制到 `.cospowers/` 下，并生成 `.cospowers/stage-config.json` 与 `.cospowers/cospowers.config.json`。之后每次启动都会跟随上游更新（见 [7.1 同步机制](#71-同步机制)）。

> `cospowers-feature-design` 的模板与评审 checklist 与其它阶段一致，由 `cospowers-master` 统一管理（master 插件内 `templates/3-feature-design/`、`rules/3-feature-design/`），随会话启动同步到项目 `.cospowers/` 下。存量项目不会自动获得新增的 `feature-design` 阶段与 `feature-development` SOP（hook 绝不覆盖已有配置）：需手工向 `.cospowers/stage-config.json` 增补对应条目，或等待 IPD 模板服务统一下发。

### 第二步：立项

**前提**：`.cospowers/stage-config.json` 已由 hook 自动生成（含 `default` SOP）。

在会话中向助手描述你的需求：

```text
/cos-master 给登录页加上图形验证码，防暴力破解
```

助手会：

1. 状态文件缺失且提供需求 → 按所选 SOP（`-sop` 或 `default`）**自动创建** `.cospowers/<feature>/stage-state.json`（全部阶段 `pending`）；
2. 解析需求输入作为入口 Skill 参数；源文档复制到本特性 `docs/1-user-requirements/input/` 留档（`1-user-requirements` 是 user-requirements 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.user-requirements.outdir` 配了 outdir，取配置值；未配则用默认 `1-user-requirements`；之后只读，中途改了需求文档见 [4.2](#42-续跑--断点续跑)）；
3. 立即输出当前阶段调度指令（SOP 从状态文件读取）并推进第一格。

> 状态文件缺失且未提供需求时 `/cos-master` 会阻塞并提示提供需求立项。

### 第三步：逐阶段执行

立项后每完成一个阶段，运行：

```text
/cos-master
```

主控输出当前阶段的调度指令（阶段名、入口 Skill、参数、执行闭环）。手动模式下每完成一个阶段，会询问你是否继续；输入 `/cos-master`（或按提示继续）推进下一阶段。

### 第四步：完成

当所有阶段标记为 `done` 后，`/cos-master` 输出完成报告，不再调度任何阶段。

---

## 4. 日常使用指南

### 4.1 开始一条新需求

```text
/cos-master <需求原文或需求文档路径> [-sop <id>] [-f <feature>]
```

参数说明：

| 参数 | 含义 | 备注 |
|---|---|---|
| 需求原文或文档路径 | 需求描述，或文本格式需求文档（.md/.txt 等）路径 | 作为入口参数；源文档在特性工作区复制留档；续跑时同名文档须与留档一致（见 4.2） |
| `-f <id>` / `--feature <id>` / `--feature=<id>` | 指定特性 | 显式覆盖自动派生名；none 强制遗留 |
| `-sop <id>` | 指定 SOP | 立项时作为 SOP；状态已存在时仅做一致性校验（不一致阻塞） |

重复对同一需求执行 `/cos-master` 是安全的：状态已存在时只做一致性校验，不覆盖已有状态，并刷新当前特性指针。

### 4.2 续跑 / 断点续跑

单特性可直接续跑；多特性在下列命令后追加 `-f <feature>`：

```text
/cos-master
```

主控根据 `stage-state.json` 计算下一步：

- 下一阶段 `pending` → 输出该阶段的调度指令；
- 下一阶段 `failed` → 输出**续跑确认**（见下）；`running` → 输出**续做指令**（在失败处续上）；
- 全部 `done` → 输出完成报告；
- 未提供需求 → 直接按当前状态文件断点续跑。
- 带了需求文档、本特性留档里有同名文件 → 先比对：内容相同照常推进（交给入口的是留档）；内容不同 → 阻塞，提示「源需求留档已存在且内容不同」，留档、状态文件和当前特性都不改，并给出出路：不带文档按原需求继续；带 `-f <新特性名>` 按改后的需求另立特性；有已完成阶段时还会列出用 `-revise` 按新需求改。和留档不同名的文档当补充材料，照常交给入口。

### 4.3 阶段失败后如何恢复

阶段执行失败（或异常退出、超时、被取消等）后，状态为 `running` 或 `failed`。再次运行 `/cos-master` 时，主控会：

- `running`（上次执行未留下成功结果）：直接输出该阶段的**续做指令**，入口 Skill 在既有成果上继续，而非从头重做；
- `failed`（入口 Skill 明确失败，附原因）：进入**续跑确认**，请你选择：
  1. **继续执行该阶段**：执行 `stage_state.mjs resume <stageId>` 将阶段置回 `running`，再重调 `cos-master` 续做；
  2. **停止**：不执行 `resume`，下次运行 `/cos-master` 会再次进入本确认。

> 未确认时不得把该阶段标记为 `done`，也不得调用入口 Skill。

### 4.4 查看流水线进度

```text
node plugins/cospowers-master/scripts/stage_state.mjs list
```

直接查看当前状态文件（`.cospowers/<feature>/stage-state.json`）即可看到 SOP 与进度（如 `2/6`）。使用 `stage_state.mjs list` 查看全部特性和遗留进度；多特性无参数调用主控会列出并要求 -f。

### 4.5 修复 TD（fixbug SOP）

`fixbug` SOP 面向**缺陷排障**：以 TD（缺陷单）编号或 bug 现象为入口，走"调查 → 修复 → 闭环"四阶段，直接由 `cospowers-fixbug` 插件提供入口 Skill。

```text
/cos-master <TD编号或bug现象描述> -sop fixbug
```

四阶段各司其职（`stage-state.json` 中记为 `bug-triage` / `bug-investigate` / `bug-fix` / `bug-closure`）：

| 阶段 | 入口 Skill | 职责 | 是否写代码 | 人工介入点 |
|---|---|---|---|---|
| `bug-triage` | `cos-bug-triage` | 拉取 TD/5W1H 预填 + 知识 Hub 预检 | 否 | — |
| `bug-investigate` | `cos-bug-investigate` | 根因调查 + KB 定位代码 + 假设与置信度 + 独立评审 | 否 | — |
| `bug-fix` | `cos-bug-fix` | 变更确认门 + 实施修复 + 验证（HARD GATE + 质量门禁） | **是** | 变更确认门、commit 门 |
| `bug-closure` | `cos-bug-closure` | TD 闭环四项 + 知识归档 + 重跑看板 | 否 | 闭环四项审查 |

- **产物落点**：被排查项目 `.cospowers/docs/fixbug/{TD号}/`，分 `output/`（正式交付：`td-info.md`、`bug-analysis.md`、`bug-solution.md`、`bug-closure.md`、`dashboard.html`）与 `internal/`（过程文件：`kb-routing.md`、`investigate-evaluation.md`、`fix-review.md`、图片/附件等）。
- **验证降级**：本地无法编译/部署验证时按改动类型自动跳过命令型验证（noRun），无需配置；跳过须留痕且禁止伪造 PASS。
- **断点续跑与手动/自动模式**与其它 SOP 一致（见 [4.2](#42-续跑--断点续跑)、[2.5](#25-手动模式与自动模式autorun)）。

> 需安装 `cospowers-fixbug` 插件；缺少入口 Skill 时该阶段会失败。

---

## 5. 配置详解

### 5.1 stage-config.json

路径：`.cospowers/stage-config.json`。示例（默认值）：

```json
{
  "version": "1.0",
  "kind": "cospowers-stage-config",
  "autorun": false,
  "default": "incremental",
  "sops": [
    { "id": "module-development", "name": "模块开发（承接总设）",
      "stages": ["module-design", "task-decompose", "tdd-init", "tdd-coding"] },
    { "id": "incremental", "name": "增量开发",
      "stages": ["system-requirements", "module-design", "task-decompose", "tdd-init", "tdd-coding"] },
    { "id": "draft-incremental", "name": "方案初稿增量开发",
      "stages": ["draft-solution", "system-requirements", "module-design", "task-decompose", "tdd-init", "tdd-coding"] }
  ],
  "stages": {
    "draft-solution":      { "name": "方案初稿", "entrySkill": "cos-draft-solution" },
    "system-requirements": { "name": "系统需求", "entrySkill": "cos-system-requirement" },
    "module-design":       { "name": "概要设计", "entrySkill": "cos-module-design" },
    "task-decompose":      { "name": "计划阶段", "entrySkill": "cos-task-decompose" },
    "tdd-init":            { "name": "编码初始化", "entrySkill": "cos-tdd-init" },
    "tdd-coding":          { "name": "编码阶段", "entrySkill": "cos-tdd-development" }
  }
}
```

字段约束（违反会阻塞并提示，不自动修复）：

| 字段 | 约束 |
|---|---|
| `version` | 非空字符串 |
| `kind` | 必须为 `cospowers-stage-config` |
| `autorun` | 可选；布尔值 |
| `default` | 可选；非空字符串，指向 `sops` 中某个 `id`（立项时未指定 `-sop` 时使用） |
| `sops` | 非空数组；`id` 唯一、非空；`stages` 为非空字符串数组、无重复、引用的阶段必须存在于 `stages` |
| `stages` | 对象；每个阶段必须有非空 `name` 与 `entrySkill` |

> 新增 SOP 时，请确保阶段 id 与 `stages` 中定义一致，且对应入口 Skill 已被某插件提供。

### 5.2 cospowers.config.json

路径：`.cospowers/cospowers.config.json`。默认值：

```json
{
  "version": "1.0",
  "kind": "cospowers-config",
  "kb": {
    "skill": "cosknow:kb-search",
    "localPath": ".cosknow/repos"
  },
  "knowledgeArchive": {
    "skill": "cospowers-master:daedalus-knowledge",
    "url": null,
    "apiKey": null
  },
  "env": { "GITLAB_TOKEN": "", "GITLAB_TOKEN_PATH": "" }
}
```

- `kb`：各需求与设计阶段共享的项目知识入口，统一按 `skill` → `localPath` → 代码仓库探索降级；相对 `localPath` 只以项目根解析；
- `knowledgeArchive`：各阶段共享的团队知识检索 Skill、服务地址与访问密钥；`url` 为空时跳过团队知识检索；
- `env`：GitLab Token 相关配置（供 `commit` 等技能读取）；
- 模块设计深度不是 `cospowers.config.json` 配置项；模块设计插件把每个目标模块的 `designModes` 写入 `<docsRoot>/4-module-design/input/module-design-scope.md`（`4-module-design` 是 module-design 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.module-design.outdir` 配了 outdir，取配置值；未配则用默认 `4-module-design`），供中断恢复和后续模块调度读取。

#### 多特性与遗留兼容

新立项未传 -f 时，从文件名或需求首行派生标识；但项目已有遗留流程状态（`.cospowers/stage-state.json`）且没有选中特性时不派生，需求照旧交给遗留流程，与旧版一致，要另开特性请显式 -f；显式 -f 覆盖派生名。已有多条特性且未传 -f 时，主控要求选择；新需求与隐式选中特性不一致时也要求明确选择。独立插件按显式参数 → COSPOWERS_FEATURE → `.active-feature` → 遗留模式解析，不扫描唯一特性。

特性工作区默认为 `.cospowers/<feature>/`（docsRoot 基座可配 `paths.docsRoot`），文档在 `docs/` 下，状态在 `stage-state.json`。`--feature none` 强制使用遗留 `.cospowers/stage-state.json` 和 `.cospowers/docs`。指针失效时独立解析器告警回落；显式特性不存在则报错，只有主控带需求立项可创建它。

stage 1 是共享需求输入，TR1 读取特性根优先、共享根回退。主控输出的状态命令与入口参数固定特性，后续独立 shell 调用均携带同一 COSPOWERS_FEATURE，不能只 export 一次后依赖指针。

千流 IPD 插件按需求 ID 下载的需求文档仍落共享根，交给主控的命令带 `-f`，特性名由文件名折叠得到（空格和非法字符换成 `-`，与主控自动派生一致）。上传或下载系统需求、特性总设、模块设计、特性设计这些交付物时，千流插件按同样的顺序解析特性，取该特性 `docs/` 下的产物，并先告诉用户取的是哪个特性。

同步忽略运行时指针、各特性状态和 TDD 输出，保留设计文档入库；在 `.cospowers/.gitignore` 补充忽略项，保留用户规则。

#### 固定产物目录

特性文档默认在 `.cospowers/<feature>/docs/`（docsRoot 基座可配 `paths.docsRoot`），遗留与共享需求文档默认在 `.cospowers/docs/`。各插件通过路径解析器取得绝对目录。

`/commit` 排除解析后的产物目录及其子文件，已暂存的产物只取消暂存、保留本地内容。Master 的配置、规则和模板仍共享；状态按特性隔离。

### 5.3 stage-state.json

路径：`.cospowers/<feature>/stage-state.json`。master 立项时按所选 SOP 生成（全 `pending`）；已存在时运行期只由 `stage_state.mjs` 做状态转移写入，绝不覆盖。结构示例：

```json
{
  "version": "1.0",
  "kind": "cospowers-stage-state",
  "from": "manual",
  "sopId": "incremental",
  "stages": {
    "system-requirements": { "status": "done" },
    "module-design":       { "status": "pending" },
    "task-decompose":      { "status": "pending" },
    "tdd-init":            { "status": "pending" },
    "tdd-coding":          { "status": "pending" }
  }
}
```

- `from`：`manual` 或 `ipd`（IPD 来源时通常不提供需求输入，由入口 Skill 读取上游产物）；
- `stages.<id>.status`：`pending` / `running` / `done` / `failed`；
- `stages.<id>.error`：`fail` 时记录失败原因；
- `stages.<id>.entrySkill`：可选，覆盖配置中的入口 Skill（IPD 可能下发不同值）。

---

## 6. 命令与脚本参考
## 6. 命令与脚本参考

### 6.1 /cos-master

| 用途 | 命令 |
|---|---|
| 立项并推进（最简） | `/cos-master <需求原文>` |
| 需求文档路径 | `/cos-master <路径/to/需求.md> [-sop <id>]` |
| 指定/校验 SOP | `/cos-master <需求> -sop <id>` |
| 断点续跑 | `/cos-master` |

判定顺序（任一步得出结论即结束）：环境自举 → 解析输入 → 配置校验 → 状态文件存在性（缺失且提供需求 → 立项；缺失且无需求 → 阻塞提示）→ 读取状态（SOP）→ 解析需求输入并复制源文档留档（续跑时同名文档与留档比对，不同即阻塞）→ 按 `nextStage` 输出续跑确认 / 完成报告 / 阶段指令。
### 6.3 stage_state.mjs 状态 CLI

状态文件的**运行期写入通道**（立项由 master 的 `createState` 完成）。脚本位于 `plugins/cospowers-master/scripts/stage_state.mjs`：

```text
node stage_state.mjs next
node stage_state.mjs start <stageId>
node stage_state.mjs done  <stageId>
node stage_state.mjs fail  <stageId> "<原因>"
node stage_state.mjs reset <stageId>
node stage_state.mjs list
```

> 脚本通过 `--feature <id>` 绑定工作区后读取阶段状态；未传时按环境变量、指针、遗留模式解析；状态文件由 master 立项生成或上游预置，`stage_state.mjs` 只做运行期状态转移。
> 成功 `exit 0`；参数或约束错误 `exit 1` 并在 stderr 给出中文原因。正常使用由主控在闭环中调用，一般无需手工执行。

---

---

## 7. 规则与模板

### 7.1 同步机制

`.cospowers/` 以 IPD 模板仓库为准。每次会话启动时 [`sync-template.mjs`](hooks/sync-template.mjs:1) 都会：

1. 读 `.cospowers/.ipd-sync/manifest.json`（上次从 IPD 拿的 commit 与每个受管文件的哈希），先 `git ls-remote` 比远端 HEAD；没变、受管文件一个不缺、内容也和上次同步时一致，就什么都不做。本地改过任何受管文件（比如手改了 `stage-config.json` 的 `autorun`），哪怕模板仓库没有新 commit，下次启动也会被冲回上游版本（`cospowers.config.json` 除外，见第 2 条）；
2. 否则浅 clone 到临时目录，逐文件应用「上游优先」：本地没有的补上，和上游不同的直接换成上游版本（不管是谁改的，不备份），上游删掉的本地也删；`stage-config.json`、`tdd-loop-config.json` 整份以上游为准，唯一例外是 `cospowers.config.json`——本地已存在则以本地为准（不覆盖、不删除）；
3. 上游没有、清单里也没有的文件（你自己新增的）不碰；`stage-state.json`、`docs/` 等不属于模板的内容永远不碰。

其它要点：

- **本地改动会被冲掉（`cospowers.config.json` 除外）。** 想改规则/模板/`stage-config.json` 等，改到 IPD 模板仓库里；`cospowers.config.json` 只要本地已存在就以本地为准（可放心在项目里放自己的 token 等本地配置，不会被上游冲掉）。
- **IPD 不可达时**：已经从 IPD 拉过的项目保持不变（不会退回插件默认内容）；从没拉过的项目用插件自带的 `rules/`、`templates/` 与默认配置补缺（只补缺、不覆盖）。
- 任何网络 / git 错误都不会阻断会话：内容不动，stderr 记一行。
- **只在会话启动时拉一次。** 会话中间敲 `/cos-master` 不会重新拉 IPD：它的自举走 `--local-only`，只在从没同步过的项目里用插件种子补缺。IPD 那头改了（比如换了部门默认模板），要重启 csc 才生效，跑到一半的项目不会被中途换配置。
- 手动执行：`node "plugins/cospowers-master/hooks/sync-template.mjs"`（在项目根执行）；加 `--local-only` 则不联网。

### 7.2 如何自定义规则与模板

直接在 `.cospowers/rules` 与 `.cospowers/templates` 下增删改即可，无需改动插件。规则按阶段组织：

| 目录 | 内容示例 |
|---|---|
| `rules/1-user-requirements/` | 文档写作规范、DFX 基线、体验指南、规划原则、产品规格基线、质量标准等 Checklist |
| `rules/2-system-requirements/` | 系统需求机械检查（PRE-01~11）、质量规则、评审分区 |
| `rules/3-overall-design/` | 编写规则、TRD 分析方法、业务规范（API / OpenAPI）、设计评审 Checklist、DFX（安全/性能） |
| `rules/3-feature-design/` | 编写规则、业务规范（MySQL / I18N / 日志 / 错误码）、6 份设计评审 Checklist、DFX（含安全需求识别检视表） |
| `rules/4-module-design/` | 编写规则、源码与设计治理、业务规范（MySQL / I18N / 日志 / 错误码）、6 份设计评审 Checklist、DFX |
| `rules/5-micro-design/` | 编写规则、确认范围契约、规模边界（eligible/rejected 判据）、Checklist |

模板同理：`templates/1-user-requirements/` ～ `templates/5-micro-design/`，是各阶段文档结构的唯一权威。

---

### 7.3 插件自动补齐

与模板同步并列，**每次会话启动**还会跑 `hooks/plugin-self-heal.mjs`：检测本机缺失/需更新的 cospowers 插件，自动安装/更新。

**期望全集从哪来**：直接**从市场清单 `marketplace.json` 派生**——市场里有什么插件，就期望本机有什么（新增插件无需改本插件代码即可被识别）。

| 市场类型 | 怎么取清单 |
|---|---|
| **本地清单优先** | 直接读 `<市场根>/.claude-plugin/marketplace.json`（目录市场用它的目录；git 市场用**本地克隆**）—— **零网络、快**；git 市场的克隆由宿主 `autoUpdate` 刷新 |
| 本地读不到时（git 市场）| 再 `git fetch` 拿远端后读 `FETCH_HEAD:.claude-plugin/marketplace.json` |
| 两者都取不到 | 明确提示「无法确认市场最新」并**不安装**（**绝不拿旧清单假装"无缺失"**）|

**黑名单（不想装谁）**：用户级文件 `~/.cospowers/plugins-disabled.json`（**三宿主共用一份**）

```json
{
  "disabled": ["superuedc", "cospowers-tdd-loop", "cosknow"]
}
```

- **首次启动自动创建**该文件：**模板里已写好默认排除项**，用户照此增删即可。文件已存在时不覆盖用户内容，但对**缺失的默认排除项做最小迁移**：把新加入的内置默认（如 `cosknow`）**追加**进 `disabled` 数组，用户自定义项与 `_comment` 原样保留
- **默认已排除**：`superuedc`（部分环境老 Git 装不上）、`cospowers-tdd-loop`、`cosknow`（其版本常为 git 哈希，无法可靠判更新；独立闭环，默认不自动装/更新）
- **覆盖语义**：以文件里的 `disabled` 为准 —— **删掉某条即恢复安装它**（可放开内置默认）、加别的插件名即额外排除；文件缺失/损坏/无 `disabled` 数组则回退内置默认

**装到哪（scope）**：**新增**插件参照 **`cospowers-master` 自己的 scope** —— master 是 `user` 就装 `user`；master 是 `project`/`local`（某项目）就装同名 scope（`--scope project|local` 按**当前目录**落盘，而"能触发本 hook"说明当前目录就是 master 生效的那个项目，所以正好落回来）；读不到 master 则 `user`。**更新**则沿用**该插件自己原来的 scope**（先卸后装，装回原处）。已装的按市场清单里的版本判断是否需更新——**仅当两端版本都是标准"数字.数字.数字"格式**（如 `2.5.3`）才比较是否落后；任一方是 git 哈希等非语义串（如 cosknow 的版本）则**跳过更新判断、视为就绪**，避免每次启动误更新。

**失败不阻断会话**：任何失败只在会话里给提示 + 可手动执行的命令，不影响启动；齐全时**静默放行**（天然防循环）。

> codex 侧需先在 `/hooks` 信任该 hook（**批准后还要再重启一次**）；且其 SessionStart 会**延迟到首次 user prompt** 才触发。

---

## 8. 配套技能

### 8.1 grilling（需求澄清）

`req-clarify` 阶段的入口 Skill（供需要需求澄清的 SOP 选用）。以"设计决策树 + 逐轮追问"的方式澄清需求：每轮一次性询问整个决策前沿（已确定前置条件的决策），每个问题给出推荐答案，直到所有分支走完、无决策被默默假设。**只用于需求澄清场景，用户不可手动调用。**

> 注：`fixbug` SOP 已改为 TD 排障四阶段（`bug-triage` → `bug-investigate` → `bug-fix` → `bug-closure`），**不再**包含 `req-clarify`。`req-clarify` 仍保留为可用阶段，供自定义 SOP 引用。

### 8.2 commit（AI 原生 Git 提交）

统一的 Git 提交规范与执行技能，覆盖 commit → push → GitLab MR 全链路：

- **保护分支**：禁止直接提交/推送 `main`、`master`、`develop`、`release/*`、`m-feature-*`，命中时自动创建新分支（分支名 ≤ 50 字符）；
- **原子提交**：逐文件 `git add`，禁止 `git add .` / `-A`；敏感文件（`.env`、密钥等）与运行期文件自动排除；
- **提交消息**：使用 `[AI-COMMIT][TYPE]` 格式（`ADD | OPT | UPDATE | TAG | FIX | REFACTOR | DOCS`），按模板填写并附带 IPD 追溯 trailer；
- **授权纪律**：Push 与创建 MR 必须逐项获得用户确认，禁止 force push；
- **版本一致性**：提交前校验 `.claude-plugin/plugin.json` 与 `.codex-plugin/plugin.json` 的 version 一致。

配套参考：[GitLab MR 流程](skills/commit/references/gitlab-mr.md)、[IPD Feature 追溯](skills/commit/references/ipd-trace.md)、[提交消息模板](skills/commit/templates/commit-message-template.md)。

### 8.3 daedalus-knowledge（团队知识检索）

远端 Daedalus 知识 Hub 检索技能，供各阶段 `knowledge-search` 子代理预取团队标准、技术指南与历史方案。

- 由调用方传入 `url` 与 `apiKey`（来自项目根 `.cospowers/cospowers.config.json` 的 `knowledgeArchive`）；
- **必须使用中文关键词**检索（`LIKE %keyword%`），禁止把中文翻译成英文；
- `url` 缺失时返回 `unavailable`，不降级、不落本地、不贡献；
- 只返回命中清单（类型、标题、摘要、来源、可否直接采用），正文由调用方蒸馏落盘。

---

## 9. 与其它插件的关系

`cospowers-master` 是**调度中枢**，各阶段的实际执行由其它插件提供入口 Skill：

| 插件 | 提供的入口 Skill |
|---|---|
| `cospowers-requirements` | `cos-user-requirement`（TR1 用户需求，不在默认 SOP 序列中，可自行扩展） |
| `cospowers-draft-solution` | `cos-draft-solution`（0-方案初稿） |
| `cospowers-system-requirements` | `cos-system-requirement`（TR2 系统需求） |
| `cospowers-overall-design` | `cos-overall-design`（总体设计） |
| `cospowers-module-design` | `cos-module-design`（概要设计） |
| `cospowers-feature-design` | `cos-feature-design`（特性设计：融合总体设计与概要设计，一个特性一套设计文档） |
| `cospowers-micro-design` | `cos-micro-design`（微型设计） |
| `cospowers-decompose` | `cos-task-decompose`（计划阶段） |
| `cospowers-tdd-loop` | `cos-tdd-init`、`cos-tdd-development`（编码初始化、编码阶段） |
| `cospowers-tdd-slim` | `cos-tdd-slim`、`cos-tdd-slim-config`（轻量编码、其配置） |
| `cospowers-fixbug` | `cos-bug-triage`、`cos-bug-investigate`、`cos-bug-fix`、`cos-bug-closure`（TD 排障四阶段） |
| `cospowers-qianliu-ipd` | 千流 IPD 工作项与交付物管理（上游来源） |

> 完整运行流水线需要安装主插件 + 对应阶段插件。若某阶段入口 Skill 缺失，该阶段会失败——请先安装对应插件。

---

## 10. 常见问题（FAQ）

**Q1：怎么指定 SOP？**
立项时用 `-sop <id>` 指定；未指定则取 `stage-config.json` 的 `default`（默认 `incremental`）。状态文件已存在时以 `stage-state.json` 的 `sopId` 为准，`-sop <id>` 仅做一致性校验：不一致会阻塞，请按状态文件推进，或用新的 `-f <feature>` 另立需求并保留已有状态。

**Q2：阶段执行到一半中断了，怎么继续？**
直接重新运行 `/cos-master`。若阶段处于 `running`，主控会直接输出续做指令，在既有成果上继续；若处于 `failed`，主控会让你选择「继续执行该阶段」（`resume`）或「停止」。

**Q3：`/cos-master` 报"主控阻塞"，状态文件不合法，怎么办？**
主控**绝不自动修复**状态。按提示检查 `stage-config.json` 与 `stage-state.json`（常见：`done` 不构成连续前缀、SOP id 不匹配、JSON 解析失败），修复后重新运行。

**Q4：想改规则/模板，改了会被覆盖吗？**
会（`cospowers.config.json` 除外）。`.cospowers/` 以 IPD 模板仓库为准：下次会话启动时上游有新 commit，你本地改过的受管文件会被换成上游版本，没有备份。要改就改到 IPD 模板仓库。`cospowers.config.json` 本地已存在则以本地为准（token 等本地配置不会被冲掉）。你自己新增的文件（上游没有的）不会被动。

**Q5：如何切换手动 / 自动模式？**
修改 `.cospowers/stage-config.json` 的 `autorun` 字段为 `true`（自动）或 `false`（手动）。

**Q6：立项后需要重开会话吗？**
不需要。`/cos-master <需求>` 立项后会立即推进第一格；之后每完成一个阶段，直接运行 `/cos-master` 断点续跑即可。

**Q7：`/cos-master` 不带参数会怎样？**
若状态文件已存在，直接断点续跑：推进到下一阶段、进入续跑确认或输出完成报告；若状态文件缺失，阻塞并提示提供需求立项。
---
---
