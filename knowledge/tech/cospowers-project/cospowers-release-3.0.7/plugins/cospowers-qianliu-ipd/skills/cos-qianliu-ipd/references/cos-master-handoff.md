# cos-master 交接细则（指定特性与需求 SOP；stage-state 由 cos-master 生成）

适用：SKILL.md「按需求 ID 获取需求内容 / 联动 cos-master」场景在确定需求（正文已按 conventions.md「转 Markdown 落盘」）与 SOP id（详情绑定 `sopId`，或经 `list_requirement_sops` / `update_requirement_sop` 确认）之后，向用户汇报并弹「推进选项」，联动 cos-master 启动/续跑流水线。

本插件**不生成、不校验、不替换**任何阶段状态文件（各特性的 `stage-state.json` 与遗留的 `.cospowers/stage-state.json`）。cos-master 的立项/续跑以其侧代码为准（`plugins/cospowers-master/scripts/pilot.mjs`、`stage_lib.mjs`）；交接词必须按下述真实规则给出。本文件是该项规则的**唯一权威细则**，其余文档只做摘要或指针。

## 0. 特性标识（`-f` 的值）

每条需求在本地有自己的特性工作区 `.cospowers/<feature>/`，状态文件和各阶段产物都在里面，多条需求互不覆盖。交接命令一律带 `-f <feature>`（`<feature>` 即下面得到的特性标识），把本次流水线固定在这条需求上。

特性标识从需求文档文件名得到，规则与 cos-master 自动派生一致：

1. 取文件名 `{需求类型}_{需求id}_{需求名称}.md` 去掉 `.md`；
2. 去掉首尾空白，再去掉首尾的 `.`；
3. 空格以及字母、数字、`_`、`.`、`-` 以外的字符都换成 `-`，连续多个只留一个（中文算字母，保留）。

例：`Feature_12345_订单 导出（CSV）.md` → `Feature_12345_订单-导出-CSV-`；`Feature_12346_库存告警 .md` → `Feature_12346_库存告警`；`Tech_12347_支持 -f 参数.md` → `Tech_12347_支持-f-参数`。不要用 `{需求类型}-{需求id}-{需求名称}` 原样拼接：名称里有空格时 `-f` 会在空格处截断，特性名变短、后半截混进需求参数，需求文档随之被当成一段原文。

## 1. 立项 / 续跑规则（据 pilot.mjs / stage_lib.mjs 实证）

cos-master 按 `-f` 选中特性，再以该特性的状态文件（默认 `.cospowers/<feature>/stage-state.json`，下同）是否存在为分界：

| 该特性状态文件 | cos-master 行为 | 带 `-sop <id>` 时 |
| --- | --- | --- |
| **不存在** 且本次带需求（文档路径或原文） | **立项**：建特性工作区；`sopId` 取 `-sop` 或 `stage-config.json` 的 `default`（两者皆无 → 阻塞）；按该 SOP 创建全 pending 状态文件，把需求文档复制到 `<feature>/docs/1-user-requirements/input/` 留档（`1-user-requirements` 是 user-requirements 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.user-requirements.outdir` 配了 outdir，取配置值；未配则用默认 `1-user-requirements`），推进第一格 | `-sop` 即立项选用的 SOP |
| **不存在** 且本次无需求 | 阻塞：提示先提供需求立项 | — |
| **已存在** | **只读续跑**：按文件内 `sopId` 定位 SOP 并推进，**绝不覆盖**；`done` 跳过、`running` 在已有成果上续做、`failed` 走续跑确认。仍可附需求文档作入口 Skill 参考，不改 SOP；附的文档与该特性留档同名时内容须一致，不一致阻塞「源需求留档已存在且内容不同」，什么都不改 | `-sop` **仅一致性校验**：与文件内 `sopId` 不一致 → 阻塞「请按状态文件推进，或删除状态文件后重新立项」 |

两条硬约束（未命中时的处置统一为下方「处置口径」）：

1. **SOP 候选必须在本项目 `.cospowers/stage-config.json` 的 `sops[]` 内**：`-sop`、状态文件引用的 `sopId`、`default` 均须命中，未命中 → 阻塞并列出可选，cos-master **不猜测、不自动注册**。注意 IPD 平台侧绑定 SOP（`cospowersSop.sopId`）与 stage-config `sops[]` 是两套清单：平台绑定值不在 stage-config 内时需先注册才能立项/续跑（stage-config 是仓库级共享配置，本 skill 不修改）。
2. **状态文件结构不满足当前约束**（如 `version`/`kind` 不符、阶段集合与 SOP 不一致）→ 阻塞「状态文件不满足约束，不得自动修复」，不得手写/猜测内容。

**遗留流程**：项目根的 `.cospowers/stage-state.json` 是改版前旧布局的流程（没有特性）。带 `-f` 时 cos-master 不碰它，旧流程原样保留，之后用 `/cos-master -f none` 续跑。

> **处置口径**（覆盖 `-sop` 冲突与上述两条硬约束）：**确认该特性无 running/failed 进行中工作、成果已归档后，删除该特性的状态文件 `.cospowers/<feature>/stage-state.json` 重新立项**——删除会使未归档的阶段进度丢失，删前须与用户确认。只删本特性的状态文件，不得为这条需求删除其他特性或遗留流程的状态文件。重新立项时若阻塞「源需求留档已存在且内容不同」，说明 IPD 上的需求正文改过：与用户确认后删掉该特性 `docs/1-user-requirements/input/` 下那份同名旧留档再立项。续跑时附了重新下载的需求文档也会碰到同一句阻塞，说明 IPD 上的正文或文件头元数据（如「状态」）变过：只想接着做 → 交付不带文档的 `/cos-master -f <feature>`；要按新需求重做 → 与用户确认后按本处置口径删该特性状态文件和同名旧留档，再重新立项。上述留档路径中的 `1-user-requirements` 是 user-requirements 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.user-requirements.outdir` 配了 outdir，取配置值；未配则用默认 `1-user-requirements`。

## 2. 汇报已确定的输入

向用户汇报：特性标识（`-f` 的值）、需求文档落盘路径、选定的 `sopId`。本地不落任何阶段状态文件。

需求文档使用本次下载成功的实际绝对路径 `requirementPath`，不用 `docsRoot` 重新拼接；清理上下文时保留该路径。交接命令里的需求文档路径**一律用双引号包住整个路径**：`/cos-master` 通过 stdin 接收整段参数并按选项拆分，路径里若出现独立的 `-f`、`-sop`、`--feature=` 一类字样，不加引号会被当成选项。实际 Shell 命令中的路径参数同样加引号。

## 3. 弹推进选项（AskUserQuestion）

交付前先查两件事（本会话已查过则直接用结论）：

- 该特性的状态文件是否存在，存在时文件内的 `sopId`；
- 项目根有没有遗留状态 `.cospowers/stage-state.json` 且仍有未 `done` 的阶段。有就在汇报里说明：本次按 `-f` 另开特性，旧流程不受影响，之后可用 `/cos-master -f none` 续跑。如果用户说旧流程就是这条需求（升级插件前已经开始做），让用户选续跑旧流程还是按特性从头开始，不要替用户决定。

### 选项 A：清理上下文后继续（推荐）

1. 清理上下文：用户执行 `/clear`，或 AI 用 `Snip` 压缩早期大块内容（保留：项目根、特性标识、文档落盘路径、`sopId`）。
2. 按分支交付（AI 不在本会话调用 cos-master）：

   - **该特性状态文件不存在**（新立项；前置：`{sopId}` 已在 stage-config `sops[]` 内，见「1」硬约束 1）：
     ```
     在项目根目录执行：
     /cos-master "<requirementPath>" -f <feature> -sop {sopId}

     cos-master 为特性 <feature> 立项（生成该特性的 stage-state.json）并从第一格开始推进。
     ```
   - **该特性状态文件已存在**（不直接复制带 `-sop` 的命令，SOP 不一致会触发一致性阻塞）：
     - 文件内 `sopId` 与本次一致 → 交付不带 `-sop` 的续跑命令：`/cos-master -f <feature>`（按文件内 SOP {sopId} 续跑）。
     - 本次改用其他 SOP（平台换绑）→ 按「1」处置口径删该特性状态文件后，再按「不存在」分支带 `-sop {sopId}` 交付；目标 SOP 不在 stage-config 时先注册（硬约束 1）。
   - **用户选择续跑遗留流程** → 交付 `/cos-master -f none`。

   > 若用户粘贴的新会话工作目录不是项目根：提示先 `cd` 到项目根再粘贴（cos-master 按「工作目录」定位 `.cospowers/`）。

### 选项 B：立即启动 cos-master（当前上下文继续）

1. 先经 grilling 确认：
   - **启动参数**：汇报特性标识、该特性状态文件是否存在及其 `sopId`、有无遗留流程在途——不存在 → 参数为加引号的需求文档路径 + `-f <feature>` + `-sop <sopId>`（按「1」立项）；已存在且一致 → `-f <feature>` 续跑、不带 `-sop`；已存在但不一致/不在 stage-config → 按「1」处置口径删该特性状态文件后带 `-sop` 重立项；用户选续跑遗留流程 → `-f none`。默认值展示确认，不做默默假设。
   - **运行模式**：全自动（串行跑完整 SOP、无阶段确认）或手动（每阶段询问）；全自动依赖 `.cospowers/stage-config.json` 的 `autorun=true`（由用户自配，本 skill 不修改该文件）。
   - **边界提示**：交付物上传不在本流程内自动执行，由用户在设计阶段完成后按 SKILL.md「场景化上传」触发（上传取该特性的产物）；失败/中断阶段按 cos-master 续跑确认规则处理；上下文较长时可改用选项 A。
2. 本会话调用 `cos-master`：按上述确认传参——立项/重立项时传加引号的需求文档路径（或需求原文）、`-f <feature>` 与 `-sop`；续跑只传 `-f <feature>`，不带需求文档（重新下载的文档与留档不一致会被阻塞），并按所选运行模式说明。**不传 stage-state.json**。

需求文档缺省取 SKILL.md 场景 4 步骤 2 落盘文件（`<docsRoot>/1-user-requirements/input/{需求类型}_{需求id}_{需求名称}.md`，`docsRoot` 用 `--feature none` 解析；`1-user-requirements` 是 user-requirements 阶段的默认产物段，若该阶段在 `stage-config.json` 的 `stages.user-requirements.outdir` 配了 outdir，取配置值；未配则用默认 `1-user-requirements`）。cos-master 一律按「1」规则自行立项/续跑，本 skill 不校验、不替换任何 stage-state.json 内容。
