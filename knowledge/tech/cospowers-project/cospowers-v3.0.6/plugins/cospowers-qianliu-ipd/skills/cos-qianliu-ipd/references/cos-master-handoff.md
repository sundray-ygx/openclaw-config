# cos-master 交接细则（只指定需求 SOP；stage-state 由 cos-master 生成）

适用：SKILL.md「按需求 ID 获取需求内容 / 联动 cos-master」场景在确定需求（正文已按 conventions.md「转 Markdown 落盘」）与 SOP id（详情绑定 `sopId`，或经 `list_requirement_sops` / `update_requirement_sop` 确认）之后，向用户汇报并弹「推进选项」，联动 cos-master 启动/续跑流水线。

本插件**不生成、不校验、不替换** `.cospowers/stage-state.json`。cos-master 的立项/续跑以其侧代码为准（`plugins/cospowers-master/scripts/pilot.mjs`、`stage_lib.mjs`）；交接词必须按下述真实规则给出——老项目（含 3.0.3 残留状态）或平台换绑 SOP 后，若仍按「`-sop` 必然自动生成状态文件」执行必触发阻塞且无处置指引。本文件是该项规则的**唯一权威细则**，其余文档只做摘要或指针。

## 0. 立项 / 续跑规则（据 pilot.mjs / stage_lib.mjs 实证）

以项目根 `.cospowers/stage-state.json` 是否存在为分界：

| 状态文件 | cos-master 行为（代码依据） | 带 `-sop <id>` 时 |
| --- | --- | --- |
| **不存在** 且本次带需求（文档路径或原文） | **立项**：`sopId` 取 `-sop` 或 `stage-config.json` 的 `default`（两者皆无 → 阻塞）；按该 SOP 创建全 pending 状态文件并推进第一格（pilot.mjs:180-196；stage_lib.mjs:145-162） | `-sop` 即立项选用的 SOP |
| **不存在** 且本次无需求 | 阻塞：提示先提供需求立项（pilot.mjs:181-183） | — |
| **已存在** | **只读续跑**：按文件内 `sopId` 定位 SOP 并推进，**绝不覆盖**；`done` 跳过、`running`/`failed` 走续跑确认（pilot.mjs:197-199、221-224）。仍可附需求文档作入口 Skill 参考，不改 SOP（pilot.mjs:209-218） | `-sop` **仅一致性校验**：与文件内 `sopId` 不一致 → 阻塞「请按状态文件推进，或删除状态文件后重新立项」（pilot.mjs:200-202） |

两条硬约束（未命中时的处置统一为下方「删状态文件重立项」）：

1. **SOP 候选必须在本项目 `.cospowers/stage-config.json` 的 `sops[]` 内**：`-sop`、状态文件引用的 `sopId`、`default` 均须命中（stage_lib.mjs:120-121、138-142），未命中 → 阻塞并列出可选，cos-master **不猜测、不自动注册**。注意 IPD 平台侧绑定 SOP（`cospowersSop.sopId`）与 stage-config `sops[]` 是两套清单：平台绑定值不在 stage-config 内时需先注册才能立项/续跑（stage-config 属 cos-master 侧配置，本 skill 不修改）。
2. **状态文件结构不满足当前约束**（如 3.0.3 旧版残留、`version`/`kind` 不符、阶段集合与 SOP 不一致）→ 阻塞「状态文件不满足约束，不得自动修复」（pilot.mjs:206-207），不得手写/猜测内容。

> **处置口径**（覆盖 `-sop` 冲突与上述两条硬约束）：**确认无 running/failed 进行中工作、成果已归档后，删除 `.cospowers/stage-state.json` 重新立项**——删除会使未归档的阶段进度丢失，删前须与用户确认。

## 1. 汇报已确定的输入

向用户汇报：需求 feature 标识（`{需求类型}-{需求id}-{需求名称}`）、需求文档落盘路径、选定的 `sopId`。本地不落任何阶段状态文件。

需求文档使用本次下载成功的实际绝对路径 `requirementPath`。用户需求输入目录保持不变，不用 `docsRoot` 重新拼接；清理上下文时保留该路径。`/cos-master` 通过 stdin 接收整段参数，路径含空格也不加引号；实际 Shell 命令中的路径参数仍须加引号。

## 2. 弹推进选项（AskUserQuestion）

### 选项 A：清理上下文后继续（推荐）

1. 清理上下文：用户执行 `/clear`，或 AI 用 `Snip` 压缩早期大块内容（保留：项目根、feature 标识、文档落盘路径、`sopId`）。
2. 交付前查项目根 `.cospowers/stage-state.json` 是否存在（本会话已查过则直接用结论），按分支交付（AI 不在本会话调用 cos-master）：

   - **状态文件不存在**（干净立项；前置：`{sopId}` 已在 stage-config `sops[]` 内，见「0」硬约束 1）：
     ```
     在项目根目录执行：
     /cos-master <requirementPath> -sop {sopId}

     cos-master 按 -sop {sopId} 立项（生成 .cospowers/stage-state.json）并从第一格开始推进。
     ```
   - **状态文件已存在**（不直接复制带 `-sop` 的命令，会触发一致性阻塞）：
     - 文件内 `sopId` 与本次一致 → 交付不带 `-sop` 的续跑命令：`/cos-master`（读取状态文件按文件内 SOP {sopId} 续跑）。
     - 本次改用其他 SOP（平台换绑 / 3.0.3 残留不满足约束）→ 按「0」处置口径删状态文件后，再按「不存在」分支带 `-sop {sopId}` 交付；目标 SOP 不在 stage-config 时先注册（硬约束 1）。

   > 若用户粘贴的新会话工作目录不是项目根：提示先 `cd` 到项目根再粘贴（cos-master 按「工作目录」定位 `.cospowers/`）。

### 选项 B：立即启动 cos-master（当前上下文继续）

1. 先经 grilling 确认：
   - **启动参数**：查状态文件是否存在并汇报其 `sopId`——不存在 → 参数为需求文档路径 + `-sop <sopId>`（按「0」立项）；已存在且一致 → 直接续跑、不带 `-sop`；已存在但不一致/不在 stage-config → 按「0」处置口径删状态文件后带 `-sop` 重立项。默认值展示确认，不做默默假设。
   - **运行模式**：全自动（串行跑完整 SOP、无阶段确认）或手动（每阶段询问）；全自动依赖 `.cospowers/stage-config.json` 的 `autorun=true`（由用户自配，本 skill 不修改该文件）。
   - **边界提示**：交付物上传不在本流程内自动执行，由用户在设计阶段完成后按 SKILL.md「场景化上传」触发；失败/中断阶段按 cos-master 续跑确认规则处理；上下文较长时可改用选项 A。
2. 本会话调用 `cos-master`：按上述确认传需求文档路径（或需求原文）与 `-sop`（仅状态文件缺失/重立项时需要），并按所选运行模式说明。**不传 stage-state.json**。

需求文档缺省取 SKILL.md 场景 4 步骤 2 落盘文件（`.cospowers/docs/1-user-requirements/input/{需求类型}_{需求id}_{需求名称}.md`）。cos-master 一律按「0」规则自行立项/续跑（含项目根已存在其先前生成的同名状态文件时），本 skill 不校验、不替换 stage-state.json 内容。
