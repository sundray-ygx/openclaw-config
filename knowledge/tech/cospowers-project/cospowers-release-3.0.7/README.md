# Cospowers v3

面向 AI-Native 研发的 **PEV（Plan–Execute–Verify）流水线插件集合**：把「用户需求 → 系统需求 →
设计 → 任务拆解 → 编码」这条研发流水线拆成一个个可独立安装的插件，由 Agent 逐阶段推进，
每个阶段都有自己的质量门与产物检视。

本仓库是这些插件的**聚合仓库兼插件市场（marketplace）**——装它、再从它装各阶段插件。

- 仓库地址：<https://git.sangfor.com/ai-native/cospowers/cospowers>
- **改动提到 `develop`**：日常贡献的 MR 一律打到 `develop`（集成分支）；**`v3` 是发布分支**
  （3.0 线），由维护者在发版时从 `develop` 合入并打 tag —— 使用者拿到的版本都从 `v3` 出。
- `master` 是 **2.0** 的主分支，3.0 线不往它合；等 2.0 全员切换完成后再收口，
  2.0 线的紧急修复才走 `master`。（本项目在 GitLab 上的**默认分支是 `v3`**）
- 本仓库已内部开源，欢迎共建：**先提议题（Issue），再提 MR**，规则见
  《AI-Native 基建内部开源治理公告》（议题分级、积分与激励、评审与发版都写在里面）。

## 快速开始

### 1. 一键安装（推荐）

用 `cospowers-cli` 一次把插件装到目标 Agent（Costrict / Claude Code / Codex）：

```sh
npx cospowers-cli install
```

交互式选目标 Agent、安装范围和插件，插件默认全选。不想交互就带上参数：

```sh
# Claude Code · 用户级（所有项目生效）
npx cospowers-cli install --agents=claude-code --scope=user --yes

# Codex（仅支持 user 级）
npx cospowers-cli install --agents=codex --scope=user --yes

# Costrict · 项目级（装到指定项目，随仓库共享）
npx cospowers-cli install --agents=costrict --scope=project --dir=. --yes

# 只装某几个插件
npx cospowers-cli install --agents=claude-code --plugins=cospowers-master,cospowers-tdd-loop --yes
```

装完**重启客户端或新开会话**，插件的 Skill 才会加载。同一个命令还管更新和卸载：

```sh
npx cospowers-cli update      # 更新已装的 v3 插件（保留原来的 scope）
npx cospowers-cli status      # 看安装状态与残留
npx cospowers-cli uninstall   # 卸载
```

> 完整参数、scope 语义（user / project / local）与常见问题见**[cospowers-cli 文档](https://git.sangfor.com/ai-native/cospowers/cospowers-cli)**。
> 它内部调用各 Agent 的官方插件命令（`csc plugin` / `claude plugin` / `codex plugin`），并处理旧版 Git 的 `git-subdir` 兼容与 Windows 长路径这类环境坑。
> 注意用**完整包名** `cospowers-cli`——只写 `cospowers` 时 npx 会把 `cospowers` 当包名去 registry 找，可能失败。
> 前提：本机有 Git，npm 能拉到内网源上的 `cospowers-cli`，且能访问 cospowers 与 SuperUEDC
> 仓库（marketplace 走 HTTPS，内部匿名可读，**不用配 SSH 密钥**）。

### 2. 手动安装（不走 CLI）

Claude Code：

```
/plugin marketplace add https://git.sangfor.com/ai-native/cospowers/cospowers.git
/plugin install cospowers-master@cospowers-v3
```

Codex：

```sh
codex plugin marketplace add https://git.sangfor.com/ai-native/cospowers/cospowers.git
codex plugin list        # 确认可装的插件，以及它所属的 marketplace 名
codex plugin add cospowers-master@cospowers-v3
```

只想用某一阶段（例如只要 TDD 编码阶段），把它单独装上即可：

```
/plugin install cospowers-tdd-loop@cospowers-v3
```

几个容易踩的点：

- `@` 后面是 **marketplace 的名字**（本仓库 `.claude-plugin/marketplace.json` 里的 `name`），
  不是仓库地址；
- 自建 GitLab 的地址**建议带 `.git` 后缀**，否则可能被当成「直接指向 marketplace.json 的 URL」
  而不是仓库去 clone；
- 装完**新开一个会话**，插件的 Skill 才会加载（`/reload-plugins` 不一定够）；
- 运行需要 **Node.js ≥ 18**。

### 3. 跑一条需求

在要开发的项目目录里新开会话：

```
/cos-master <需求原文，或需求文档路径> [-sop <sop-id>]
```

主控插件 `cospowers-master` 只做调度：状态文件不存在时先**立项**（按所选 SOP 生成
`.cospowers/stage-state.json`），之后每次调用**只推进一个阶段** —— 定位下一阶段 → 调它的入口
Skill → 成功后更新状态。**再敲一次同样的命令就是继续跑下一阶段**（支持断点续跑）。
阶段失败会如实标 `failed`，由你决定续做还是停下。

详细用法见 [`plugins/cospowers-master/USER_MANUAL.md`](plugins/cospowers-master/USER_MANUAL.md)。

## 插件清单

按流水线顺序（阶段 id 与入口 Skill 的完整映射见[主控使用文档 §2.3](plugins/cospowers-master/USER_MANUAL.md)）**版本以
[`.claude-plugin/marketplace.json`](.claude-plugin/marketplace.json) 为准**：

| 阶段 | 插件 | 入口 Skill | 做什么 |
| --- | --- | --- | --- |
| 调度 | `cospowers-master` | `/cos-master` | 主控流水线：立项、逐阶段推进、断点续跑（不产出业务成果） |
| 方案初稿 | `cospowers-draft-solution` | `cos-draft-solution` | 0 阶段：从用户给的需求出方案初稿与方案确认 |
| 系统需求 | `cospowers-system-requirements` | `cos-system-requirement` | TR2 系统需求：并行写手、候选合并、逐项清单评估 |
| 总体设计 | `cospowers-overall-design` | `cos-overall-design` | TRD、总体架构、OpenAPI、设计质量与 Route C 收尾 |
| 特性设计 | `cospowers-feature-design` | `cos-feature-design` | 融合总体设计与概要设计：一个特性一套设计文档 |
| 模块设计 | `cospowers-module-design` | `cos-module-design` | 概要设计：模块方案选型、数据库 / FMEA、跨设计质量 |
| 微型设计 | `cospowers-micro-design` | `cos-micro-design` | 小改动的单模块微型设计 |
| 计划阶段 | `cospowers-decompose` | `cos-task-decompose` | 拆成 `implementation-plan.md`、`task-graph.md`、`tasks.json` |
| 编码初始化 / 编码 | `cospowers-tdd-loop` | `cos-tdd-init` / `cos-tdd-development` | 多层 TDD：L1 单元测试、L2 功能测试，按冻结任务推进 |
| 轻量编码 | `cospowers-tdd-slim` | `cos-tdd-slim` / `cos-tdd-slim-config` | 按 tasks.json 分批起 coder，项目自配测试命令与 step；SOP `micro-slim` 不经编码初始化 |
| 旁路 | `cospowers-qianliu-ipd` | — | 千流 IPD 工作项与交付物管理（上游需求来源） |
| 旁路 | `superuedc` | — | 前端工作流插件，来自独立仓库 `uedc/architecture/superuedc`，不在本仓库维护 |

> **完整跑一条流水线 = 主控插件 + 该 SOP 用到的各阶段插件**。某个阶段的入口 Skill 没装，
> 那一步会失败——按上面表格补装对应插件即可。

> `plugins/cospowers-requirements/`（TR1 用户需求）源码仍在本仓库，但**已不在 marketplace 登记**：
> 它不在默认 SOP 序列里，不再随一键安装分发。需要时按目录自行加载。

## 产物版本号标识（doc-version）

阶段插件交付到 `<docsRoot>/<stage>/output/` 的 Markdown 与 YAML，会自动带上产出它的插件版本：

```markdown
<!-- cospowers:doc plugin=<插件名>@<插件版本> -->
```

标识行插在文档 YAML frontmatter 之后；没有 frontmatter 的文档插在首行；YAML 文件用 `# cospowers:doc ...` 注释。
**人工编辑产物时请保留这一行**——它是版本溯源的依据，各阶段的校验脚本都容忍它。它由 hook 按头部那一行
判定与补写（缺则插、不符则改、正确则跳过），所以请勿手写错误的插件名/版本。

盖印由 `cospowers-master` 自带的 hook 完成，不依赖模型记得执行：

- **只有 `cospowers-master` 携带这个 hook**，其余插件一律不带——无论从本地目录还是 Git 市场安装、
  启用哪些插件，每次工具调用都只触发一个盖印进程。代价：不安装/不启用 `cospowers-master` 就没有盖印
  （各阶段的校验脚本会发现缺标识）；
- `hooks/hooks.json`（Claude Code）与 `hooks/codex-hooks.json`（Codex）在工具调用后与每轮回复结束时触发盖印；
- 归属与版本：阶段目录 → 归属插件的映射由实现内的静态表维护，契约测试用各插件 `paths.mjs` 的
  权威阶段目录动态比对（阶段改名/漏登记立即转红）；版本从归属插件自己的清单读取；
- 每次触发都只处理**本轮活动目录**（本会话内被改写过文档的、`output/` 下的一级子目录）里的文档；
  窗口之外的历史产物严格不碰；
- 判定**只看文档头部**那一行标识：头部没有标识就插入、插件名或版本与产出插件不符就原位修正、
  已经正确就跳过（幂等，文件不重写）；**正文里的其它注释与 `cospowers:doc` 字样一律不动**，
  以它开头但形态不完整（缺 `plugin=<名>@<版本>`）的行也当正文保留——`cospowers:doc` 字面较通用，
  AI 可能在正文或说明注释里随手写到它，这种"宁可多补、绝不误伤"的取舍是有意为之；
- 超过 10MB 的单个文档跳过盖印（整读整写会逼近 hook 的执行超时），可用 `COSPOWERS_HOOK_DEBUG=1` 观察；
- 系统需求的候选文档在**校验时**盖印，因此评估报告的哈希绑定描述的就是最终交付的字节。

两个使用注意：

- **Codex 需要批准 hooks**：安装插件后首次运行会请求信任，插件升级导致 hook 内容变化时需要重新批准。这是 Codex 的 hook 信任机制，不是插件行为。
- 盖印发生在工具调用之后，模型可能察觉到"文件被外部修改"——这是预期现象，不必当成 formatter 去回改。

覆盖范围：

- 盖印覆盖本仓库 8 个阶段插件（方案初稿 → 编码）的正式产物。

排查盖印未生效时，在会话环境里设 `COSPOWERS_HOOK_DEBUG=1`，hook 会把诊断信息写到 stderr。

## 仓库结构

```
.
├── .claude-plugin/marketplace.json      # Claude Code 插件市场登记（版本以此为准）
├── .codex-plugin/marketplace.json       # Codex 插件市场登记
├── .gitlab/merge_request_templates/     # MR 模板（default / feature / bugfix / merge）
├── .gitlab/issue_templates/             # 议题模板（需求 / 建议 / 问题）
├── CHANGELOG.md                         # 版本变更记录（脚本生成 + 人工校对）
├── docs/
│   ├── standards/                       # 各阶段流程标准（阶段行为的权威描述）
│   ├── overall-design/                  # 3.0 整体设计文档
│   ├── decompose/ superpowers/          # 计划拆解、协作规范的开发文档
│   └── release/                          # 发版手册（流程 + 检查清单）+ 公告 / Release Notes 模板
├── examples/example-cospowers-pev/       # 最小 PEV 插件示例
├── plugins/<name>/                       # 各插件源码，一个目录一个插件
├── scripts/check-plugin-versions.mjs     # 版本门禁（CI 与本地都能跑）
├── scripts/bump-plugin-versions.mjs      # 发版时统一推进插件版本号（默认 dry-run，--write 落盘）
├── scripts/quality-gate.sh               # 门禁本体：千流CI 流水线 353675 的任务脚本
├── scripts/quality-gate.mjs              # 从外面触发那道流水线并等结论
├── scripts/update-changelog.mjs          # 从 git 历史按 Conventional Commits 生成 CHANGELOG
└── tests/                                # node --test
```

## 文档

| 文档 | 内容 |
| --- | --- |
| [cospowers-cli 文档](https://git.sangfor.com/ai-native/cospowers/cospowers-cli) | 一键安装 / 更新 / 卸载 Cospowers 插件（Costrict / Claude Code / Codex） |
| [`plugins/cospowers-master/USER_MANUAL.md`](plugins/cospowers-master/USER_MANUAL.md) | 主控流水线怎么用：概念、SOP、状态机、失败恢复、配置 |
| [`plugins/cospowers-tdd-loop/README.md`](plugins/cospowers-tdd-loop/README.md) | 编码阶段的 TDD 工作流与运行前提 |
| [`plugins/cospowers-tdd-slim/README.md`](plugins/cospowers-tdd-slim/README.md) | 轻量编码：接入、配置 `tdd-slim.json`、step 协议 |
| [`docs/standards/`](docs/standards) | 各阶段流程标准：用户需求 / 系统需求 / 总体设计 / 模块设计 / 特性设计 |
| [`docs/overall-design/`](docs/overall-design) | Cospowers v3 的总体设计与详细设计 |
| [`docs/release/`](docs/release/README.md) | 发版手册（节奏、检查清单、CHANGELOG 怎么生成与校对）与公告模板 |
| [`CHANGELOG.md`](CHANGELOG.md) | 每个版本面向使用者的变更 |

## 参与共建

1. **先提议题**：计划 → 议题 → 新建议题（`需求` / `建议` / `问题` 三类模板任选）。
   议题等级由维护者标注、owner 最终决策；有效议题与解决它的 MR 都计积分。
2. **从 `develop` 拉分支**：`feature/*`、`bugfix/*`（hotfix 按治理公告从发布分支拉）。
3. **提交信息遵循 Conventional Commits**（`feat:` / `fix:` / `docs:` …）—— CHANGELOG 由它生成。
4. **向 `develop` 提 MR**，选对应模板（`default` / `feature` / `bugfix`）填完整。
   **改动里不要动版本号** —— 合到 `develop` 的 CI 门禁（freeze）会拦：

   ```
   plugins/<name>/.claude-plugin/plugin.json      version
   plugins/<name>/.codex-plugin/plugin.json       version
   plugins/<name>/cospowers.config.json           _version
   plugins/<name>/package.json                    version
   .claude-plugin/marketplace.json                plugins[].version
   .codex-plugin/marketplace.json                 plugins[].version
   package.json（仓库版本）                        version
   ```

   版本号由维护者在把 `develop` 合到 `v3`、准备发版时**统一推进** —— 多人并行开发时各人
   改各人的版本号必然撞车（同一插件两处升到同一个号、升号顺序对不上）。唯一例外是**新增插件**，
   它天然要写版本号，门禁放行（但仍要求各位点一致、登记进 marketplace）。

   本地自查（与 CI 同一条脚本）：

   ```sh
   npm test                                              # node --test（含门禁自身的用例）
   npm run check:versions -- --base origin/develop --mode freeze   # 合 develop：不该有版本改动
   npm run check:versions -- --base origin/v3                      # 发版前：该升的升了吗
   ```

   **发版时升版不用手工改**（维护者在这一步跑，详见[发版手册](docs/release/README.md)）：

   ```sh
   npm run bump:versions -- --base origin/v3           # 看计划（dry-run，一个字节都不写）
   npm run bump:versions -- --base origin/v3 --write   # 落盘；随后自动跑 v3 门禁，不过则整批回滚
   ```

5. **评审**：至少 1 名维护者 Approve；关键目录（发布脚本、评测集、CI 配置）另需 1 名 Owner。
   首次反馈在 2 个工作日内。
6. **发版**：维护者把 `develop` 合到 `v3`（用 `merge` 模板），**在这一步统一升版**、更新
   CHANGELOG、打 tag、发公告 —— 见[发版手册](docs/release/README.md)。使用者拿到的版本都从 `v3` 出。

### 质量门禁（提了 MR 之后跑）

本仓库**不注册 GitLab Runner** —— 真正的门禁是千流CI 上的流水线
[353675](http://devops.sangfor.com/ci/pipeline/353675)：平台拉**源分支**的代码，在里面执行
[`scripts/quality-gate.sh`](scripts/quality-gate.sh)，它的退出码就是门禁结论。这个脚本按目标
分支验两件事：

- **版本门禁**：合 `develop` 走 `--mode freeze`（不许动版本号），合 `v3` 走 `--mode bump`
  （改动的插件必须升版、各位点一致）；
- **单元测试**：`node --test tests/*.test.mjs`（要连插件自带测试一起跑，用 `GATE_TEST_CMD="npm test"`）。

提完 MR 想自己确认一遍，跑一条命令触发它并等结果：

```sh
npm run quality-gate -- --mr <MR编号>          # 按 MR 触发（自动取源分支）并等结果
npm run quality-gate -- --mr <MR编号> --logs   # 失败时把失败任务的日志尾部打出来
npm run quality-gate -- --last                 # 只看最近一次执行的结论
```

退出码即门禁结论：`0` 通过 / `1` 未通过 / `2` 用法或环境错误 / `3` 等待超时。环境变量
`QIANLIU_TOKEN` 或 `~/.qianliu/config.json` 的 `ipd.token` 要配好（读 MR 还要 `git_gitlab.token`）。

> 角色、权限、积分与激励的完整规则见《AI-Native 基建内部开源治理公告》。

## 发版与 Changelog

版本号遵循语义化版本，发版按治理公告的节奏（MINOR 每两周的周二、MAJOR 每月、PATCH 按需）。
每个版本**面向使用者的变更**记在 [`CHANGELOG.md`](CHANGELOG.md)；发版流程、检查清单、以及
CHANGELOG 怎么生成与校对，都写在[发版手册](docs/release/README.md)里，公告文案用
[发布公告模板](docs/release/发布公告模板.md)。

装插件的同学要拿新版（保留原来的安装范围）：

```sh
npx cospowers-cli update                                      # 推荐：更新已装的全部 v3 插件
npx cospowers-cli update --yes --plugins=cospowers-tdd-loop   # 只更新某一个
```

不走 CLI 的话，按宿主手动来：先 `/plugin marketplace update cospowers-v3` 再
`/plugin update <插件名>@cospowers-v3`（Codex：`codex plugin marketplace upgrade` 再
`codex plugin add <插件名>@cospowers-v3`）。

> 插件版本没 bump 时，客户端会认为「已是最新」——这也是本仓库用 CI 强制插件升版的原因。

---

本仓库为公司**内部开源（内源）**项目，暂不对外开源；对外使用请按组织规定申请。
