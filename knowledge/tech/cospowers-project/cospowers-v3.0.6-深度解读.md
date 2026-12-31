# CoSpowers v3.0.6 深度解读：解决什么、怎么用、原理是什么

> 源码版本：cospowers v3.0.6（2026-10-14 发布）· Sangfor AI-Native 研发插件套件
> 本文基于源码通读（13 个插件全部覆盖 + 权威设计文档），面向团队引进使用视角。
> 归档：`/root/.hermes/knowledge/tech/cospowers-project/`

---

## 目录

1. [套件定位：解决什么问题](#一问题定位)
2. [应用场景](#二应用场景)
3. [技术实现原理](#三技术原理)
4. [实际应用详细流程](#四使用流程)
5. [附录 A：13 插件速查表](#附录-a13-插件速查表)
6. [附录 B：引进评估要点](#附录-b引进评估要点)

---

## 一、问题定位

**一句话：CoSpowers 把"AI 写代码不可控"这个核心痛点，用确定性工程手段关进笼子——LLM 负责干活，脚本负责裁决。**

没有这套东西时，用 Claude Code / Codex 做研发的典型失控模式：

| 失控点 | 传统 AI 编码的表现 | CoSpowers 的对策 |
|---|---|---|
| LLM 自由路由 | 同一个需求，每次问路径都不一样，长链路任务做着做着跑偏 | 主控 `/cos-master` 按 SOP 确定性串行调度，<br>`stage-state.json` 唯一真相，"绝不自动修复状态" |
| AI 自评放行 | Agent 自己说"我检查过了，没问题"就交付 | 裁决权收归内核脚本：<br>tdd-loop `framework/bin/pev` 的 verdict 按退出码判过没过<br>（0=PASS / 1=RETRY / 2=EXHAUSTED / 3=NO_VERDICT）<br>**"agent 声称成功不构成 PASS"** |
| 无限修复循环 | 一个 bug 反复修，改 A 坏 B | 有界修复：<br>默认最多 3 轮 Repair（decompose 最多 3 次、draft-solution 最多 2 轮、<br>tdd-loop `maxTotalRounds:6`）；<br>超限保守发布并显式标 `accepted-gap:`，<br>绝不带病放行也绝不死循环 |
| 阶段产物黑箱交接 | 需求→设计→代码全靠会话上下文，换个会话全丢 | "skill 负责协议、subAgent 负责具体任务"；<br>阶段间**显式文档产物交接，不靠隐式会话**；<br>产物固定 `stageRoot/{input,internal,output}` + runId 隔离 |
| 无证据声称成功 | "测试都跑过了"（实际没跑） | Evidence Registry / verdict-fragment JSON 证据 / F1 通过凭证<br>（sha256 gateHash 互锁防换门重放）；<br>C7 收敛守卫检测"修 A 坏 B"直接交人 |

设计文档原文（`docs/overall-design/New_Cospowers_v3_detaled-design.md`）的定位：**长链路研发工作流拆为可独立执行、可组合的阶段插件，建立 SOP→阶段→流程三级状态机，"上层只消费下层稳定事件，下层不能越级修改祖先状态"**。

## 二、应用场景

### 2.1 九种 SOP 选型对照

| 场景 | 推荐路径 | 说明 |
|---|---|---|
| 从零做一个完整特性 | `full-workflow` | 系统需求→总设→概设→计划→编码初始化→编码，最重 |
| 中大特性（有 TR2） | `feature-development` / feature-design 单入口 | 特性设计=总设+概设合并版，"不要求先有总体设计" |
| 日常增量开发 | `incremental`（默认） | 不指定 `-sop` 时走这条 |
| 微小改动（bugfix/参数调优/补丁移植/原型） | `micro` | micro-design 旁路：<br>18 条规则 + 锚点守恒红线，跳过 TR1/TR2/架构 |
| 只有想法、方向未定 | `draft-incremental` | draft-solution 出方向初稿对齐，<br>"不替代系统需求或设计" |
| TD/缺陷修复 | `fixbug`（3.0.6 新增） | bug-triage→bug-investigate→bug-fix→bug-closure 四阶段 |
| 纯设计任务 | `design` / `module-development` | 到设计/概设为止 |
| 需求先想清楚 | 先 `cos-user-requirement` 出 TR1 | 再接系统需求 |

### 2.2 典型使用画像

- **中型及以上特性开发**：全链路 PEV 纪律 + 机械门/语义门双层 + 产物可追溯（Evidence Registry、锚点账本、runId 隔离）+ 企业规范内嵌（信锐 MySQL/I18N/日志/错误码规范、AIAG FMEA、公司 IPD 状态机）——收益最大。
- **小微改动**：走 micro / draft 旁路，避免全流程的文档成本。
- **公司内研发**：qianliu-ipd 打通千流 IPD 平台——需求从 IPD 拉入、交付物回传归档、SOP 绑定，即"**IPD 平台是需求来源与交付归档库，CoSpowers 插件链是 AI 执行引擎**"。
- **不适用**：一句话小脚本改动（用 micro 都嫌重）、探索性 notebook 类工作。

## 三、技术原理

### 3.1 总体架构：一个主控 + 阶段插件 + 两个横切层

```
┌─ 横切：cosknow 知识层（kb-search 图谱，PreToolUse hook 软引导，不参与状态机）
│
├─ 主控 cospowers-master（横向）
│    /cos-master <需求> [-sop <id>]
│    pilot.mjs 串行调度 · stage-state.json 三级状态机 · 一次调用推进一格
│
├─ 阶段插件（纵向，各自内持 PEV 闭环）
│    draft-solution → requirements(TR1) → system-requirements(TR2)
│      → overall-design(TRD+OpenAPI) ─┬→ module-design ─┐
│      └→ feature-design(合并旁路) ────────────────────┴→ decompose(任务三件套) → tdd-loop
│    小微旁路: micro-design → decompose
│    排障线: fixbug 四阶段（bug-triage→investigate→fix→closure）
│    对接: qianliu-ipd（MCP 14 工具，需求拉入/交付回传/状态流转）
└─
```

三层职责铁律（设计文档原文）：
- **Master/Orchestrator 只做控制面**：解释意图、选 SOP、驱动 Runtime、处理 Gate 与异常。明确"不负责"表：不读整个仓库做全部分析、不直接改产物正文、不自验证批准自己的内容、不把未验证结果交下游、不保存隐式会话作唯一事实源。
- **阶段插件**：标准结构 `framework + pev orchestrator + skills + stages(STAGE.md+gate.json) + hooks`；SKILL.md 正文 ≤300 行防上下文爆载，description 是自动触发关键。
- **subAgent**：探索/编写/编码/测试等执行体，独立上下文运行，"主上下文只收结论"。

### 3.2 确定性编排：主控状态机

**入口只有一个**：`skills/cos-master/SKILL.md` 的动态块把参数原样喂给 `scripts/pilot.mjs`。pilot 的判定顺序固定 8 步（环境自举→解析参数→配置校验→状态文件→读 SOP→解析需求→`-revise` 分支→按 nextStage 四分支调度）。

三个关键设计：

1. **永远 exit 0**（pilot.mjs:30）：动态块内命令非零退出会中止整个 skill 调用，所以阻塞信息一律以文本输出，让模型读文本决定下一步——这是"脚本对模型说话"的协议。
2. **stage-state.json 唯一真相 + 状态机**（stage_lib.mjs `TRANSITIONS`）：
   ```
   pending ─start→ running ─done→ done
                       └─fail→ failed
   running/failed ─resume(需确认)→ running；done ─reopen(需确认)→ running
   ```
   不变量：done 构成连续前缀；最多一个 running 且前序全 done；failed 后只能是 pending。**违反即阻塞，绝不自动修复**。状态只能经 `stage_state.mjs` 子命令（next/start/done/fail/reset/resume/reopen/list）改变，"不得手写状态文件，不得并行/后台/预先启动后续阶段"。
3. **调度输出是"执行闭环"指令**：主控不干活，输出 `start → 调用入口 Skill → done|fail → 续调`，把选择权还给模型但轨道是钉死的。

手动/自动两种模式（`stage-config.json` 的 `autorun`）差异只在闭环两端：手动=主控直调入口 Skill、done 后问用户；自动=创建唯一 `general-purpose` 前台子 Agent 执行、done 后自递归续调不问。

### 3.3 PEV 闭环：Plan → Execute → Verify → Repair

每个阶段插件内部同一套纪律（设计文档原文）："Plan 定模板/rule/checklist 与 subagent 分工；Execute 由 subagent 产出并隔离上下文；Verify 跑 checklist+evaluator，不达标自动修正后复验。" 配角是"**推理三明治**"：两端大模型把控方向与质量（Plan/Verify），中间可换小模型高效执行（Execute）。

统一的横切合同（9 个需求/设计插件逐字一致的纪律）：

- **机械门先行**：每阶段都有 `.mjs` 机械校验脚本（如 `validate-tr1.mjs`、`check-design.mjs`、`validate-plan.mjs`），机械失败不进入语义评审，直接短路（不读正文、不路由 Repair）。
- **独立只读 Evaluator**：作者/评审者分离，"报告只代表本次调用，历史报告不能用它满足当前质量门"；评分制各阶段自定义（如 feature-design：feasibility .35/testability .25/requirements .20/standards .15/architecture .05，Critical 扣 40，"存在 Critical 即 grade=F，无 Critical/Error 且 score≥80 才 passed"）。
- **硬关卡**：Brief/Context 未 confirmed 不得写作（"solution-brief.md 不存在或未 confirmed，不得调用 Execute"）；"Evaluator 和 Execute 都不得替用户改变方案"。
- **修订合同**：`-revise` 重入走修订流程不新建 run；评估三状态闭集 `passed | revision_required | blocked`，修订项 `RI-NNN` 带 owner，"调用方只在全部修订项关闭后继续下一阶段"。
- **autorun 不降级**：运行模式门 `read-autorun-override.mjs` 决定 interactive/autorun，但"质量门、修复上限和真实性边界不因无人值守放宽"。
- **路径绑定**：启动即跑 `scripts/paths.mjs` 取 projectRoot/docsRoot/stageRoot，失败返回 blocked，不自行猜路径。

### 3.4 裁决权内核：tdd-loop 的 pev 脚本

这是全套件技术含量最高的部分。`framework/bin/pev`（787 行、零依赖 node≥14、三个单阶段插件逐字共用）把"过没过"从 AI 手里收走：

**verdict 裁决流程**（pev:461-552）：
1. 开局 `clearProof()` 清旧凭证——任何非 PASS 结局不留凭证，防复用；
2. 读 state 校验 round/max_rounds 为整数（F6 fail-closed）；
3. `validateGate`：gate.json 顶层键闭集 `['required','rules','max_rounds','human_review']`，未知键直接 NO_VERDICT；
4. 扫 `fragments/round-<N>/*.json` 证据片段：同一 checker 冲突证据拒绝"侥幸裁决"；缺 required checker 的证据即 NO_VERDICT；
5. 逐规则求值——原语闭集五种：`pass_true / metric_true / metric_max / metric_min / metric_range`；证据不可裁（unruleable）即 NO_VERDICT；
6. 全过才产凭证 PASS。

**退出码门禁**（CONTRACTS 附录 B）：

| 码 | 含义 | 后续 |
|---|---|---|
| 0 | PASS | 交付/晋级 |
| 1 | RETRY | 未过且 round<max_rounds，回退重跑 execute |
| 2 | EXHAUSTED / REGRESSED | 轮次耗尽或 C7 判非单调回归（修 A 坏 B）→ 交人 |
| 3 | NO_VERDICT | 证据缺失/畸形/state 损坏 → **绝不放行** |
| 10 | 硬失败 | doctor 失败/凭证校验失败 |

命门原文（CONTRACTS §0）："过没过、要不要再来一轮由 pev verdict 按声明的 gate.json 算出退出码，永不由 AI 自评。worst case 是卡住/交人，绝不是带病放行。"

配套机制：
- **checker 机制**：gate.json 声明 `required:[checker...]` 与规则列表，每个 checker 必须有对应 `verifiers/<checker>.sh`（stage-lint 强制映射，防悬空声明）。verify agent 跑检验器产出 verdict-fragment JSON（`{checker, pass, metrics 扁平标量, findings}`）——**AI 只给布尔判定，`aggregate` 子命令按 spec 的 weights/deductions 算加权分与严重度计数，"AI 自己加总分=自评"被禁止**。
- **F1 通过凭证互锁**（再保险）：PASS 时原子写 `verdict-pass.json`（runId+stage+round+gateHash sha256+proof token）；`mark-complete` 必须带 `--proof`+`--gate` 且全部重算比对，防"换门重放"。CONTRACTS 诚实声明这是 tamper-evident 非 tamper-proof——堵不住"verify 直接写假 pass=true 片段"。
- **C7 收敛守卫**：本轮 fail 的规则若上一轮曾 ok（修 A 坏 B），不再 RETRY，直接 REGRESSED 交人。
- **gate-first 兄弟仲裁**：多 Level 时，已 passed 的兄弟 Level 若源码 identity 变了，不盲目整轮重跑，而是在收口边界跑兄弟自己的冻结聚合 gate——过则保留晋级，不过才 fail-closed 重跑。
- **冻结合同**：tasks.json `immutable:true` + planDigest/tasksDigest，任务文件变动即失效；decompose 的 `tasks.json` dependencies 是"唯一人工维护的依赖事实（DAG 由 renderer 生成不手写）"。

### 3.5 质量门的两级结构

- **阶段内**：机械校验脚本（结构/路径/占位符/证据完整性）+ 独立 Evaluator 语义评审 + 红线机制（requirements 34 条规则 4 条红线、micro-design 18 条规则 4 条红线，任一红线触发总评 F）。
- **仓库级（发版）**：`scripts/quality-gate.sh` 挂千流 CI——合 develop 时版本 freeze（不许动版本号），合 v3 时 bump 模式（改动插件必须升版、6 个位点一致）+ `node --test`；`update-changelog.mjs` 零依赖从 Conventional Commits 生成 CHANGELOG。

### 3.6 cosknow 知识层

- 图谱存 `<仓根>/.cosknow/repos/graphify-out/graph.json`，本体是独立 git 仓，代码分支 `main`↔KB 分支 `_main_` 分支对齐检查，不齐自动 sync。
- **kb-search 四路径分流**：A 有图直查；B 图+外部源各派子 agent（SKILL.md 全文粘进子 agent，因子 agent 看不到父 SKILL）；C 只外部源；D 全无则**直接源码检索作答**——"知识库是可选增强，不能作为回答问题的前置条件"，检索不到就明说，不编造。
- **PreToolUse 软引导**：guard hook 拦 grep/rg/read，发现图谱可用时注入"你 MUST 先调 kb-search"的 system context；未 sync 时每个 tool call 重复提醒直到 sync。对 `kb-cli.js sync` 本身放行防递归。
- 3.0.6 新增：外层多仓布局（项目根非 git 仓、多个子仓）逐仓查图融合。

### 3.7 fixbug 排障线（3.0.6 新增）

四阶段两层架构：`skills/*/SKILL.md` 只做编排合同并声明 `Agent(...)`，执行体是 5 个叶子子代理（evidence 图片证据交叉验证 / quality-gate 6 维 commit 门禁 / evaluator 作者-评审者分离 / knowledge-search 归档查重）。核心门禁是**置信度门禁**：根因置信度 ≥80% 直接生成变更清单，50-79% 强制人工确认，<50% 禁止进入修复阶段且**不支持跳过**。验证是 HARD GATE 三段：bug 场景测试先失败后通过 + 回归套件仍过 + 证据完整（"读完整输出，不无证据声称成功"），noRun 可降级命令型检查但**不可跳过**静态根因论证、变更确认门、闭环四项，禁止伪造 PASS。

## 四、使用流程

### 4.1 安装

```sh
# 一键安装（推荐；注意完整包名 cospowers-cli）
npx cospowers-cli install --agents=claude-code --scope=user --yes

# Codex（仅 user 级）
npx cospowers-cli install --agents=codex --scope=user --yes

# 只装核心件
npx cospowers-cli install --agents=claude-code --plugins=cospowers-master,cospowers-tdd-loop --yes

# 维护
npx cospowers-cli update / status / uninstall
```

- 前提：Git + npm 内网源 + 能访问 cospowers 仓库（HTTPS 匿名可读，不用 SSH key）；Node ≥18。
- 也可手动：`/plugin marketplace add <仓库.git>` + `/plugin install cospowers-master@cospowers-v3`（`@` 后是 marketplace 名非地址）。
- **装完必须重启客户端或新开会话**，Skill 才加载。
- SessionStart hook 会自动把 rules/templates 同步到项目 `.cospowers/` 并生成 stage-config.json（绝不覆盖已有配置）。

### 4.2 一次完整研发（推荐节奏：手动模式起步）

```sh
# 1. 立项——给需求原文或文档路径，选 SOP
/cos-master 需求文档.md -sop feature-development

# 2. 之后每次敲 /cos-master 只推进一格
/cos-master          # → 输出当前阶段指令：调用 cos-feature-design
                     #    阶段插件跑 PEV：Brief 确认 → 执行 → 评审 → 评估
#    产物落 <docsRoot>/<阶段>/output/<runId>/，你在 confirmed 硬关卡处检视

# 3. 对某阶段产物不满意
/cos-master -revise feature-design 把支付重试策略改为幂等设计

# 4. 全部阶段 done 后 all-done 收口，提交走配套 /cos:commit
```

**使用要点**（来自 USER_MANUAL 与源码的实际行为）：

1. **一次一格**：每次调用只推进一个阶段，别指望一条命令跑完全链路——这是刻意设计，保证每格产物有人检视。
2. **confirmed 是你的职责**：每个阶段的 Brief（需求简报/方案 brief/模块方案）未确认前插件不会写作。检视重点看 Brief，Brief 对了后面 PEV 才有意义。
3. **状态坏了手动修，别手改文件**：状态异常主控会阻塞并给原因，用 `/cos-master` 续跑或 `stage_state.mjs resume/reopen` 处理；直接编辑 stage-state.json 属于明确禁止项。
4. **修复超限的产物**：Evaluator 三轮修不过会保守发布并标 `accepted-gap:`——看到这个标记说明有已知缺口没修掉，需要人工决策接受或介入。
5. **autorun 模式**：确认流程稳定后再开 `stage-config.json` 的 autorun，质量门不放宽但会自递归连跑；autorun 下 fixbug 的置信度门禁照常卡 <50%。
6. **排障线独立用**：装 fixbug 后 `/cos-master <TD号或现象> -sop fixbug`；也可单独调 `cos-bug-investigate` 等任一阶段。
7. **知识库先建**：大仓库建议先 `/kb-init`（14 个 prompt 建图谱）再开工，编码阶段 kb-search 会显著减少瞎猜；没有图谱也不阻塞（路径 D 直查源码）。
8. **IPD 联动**：`/cos-qianliu-ipd` 按 ID 拉需求正文落盘 → `/cos-master` 立项 → 各阶段产物 `upload_deliverable` 回传 IPD；SOP 绑定可从 IPD 侧改。

### 4.3 常见异常处理

| 现象 | 原因 | 处理 |
|---|---|---|
| 主控阻塞"rules/templates 缺失" | 项目未自举 | 新开会话触发 SessionStart sync，<br>或手动复制插件 rules/ |
| 阶段 Skill 不触发 | 装完没重启会话 | 重启客户端/新开会话 |
| verdict 返回 3 (NO_VERDICT) | 证据片段缺失/畸形/state 损坏 | 按输出提示补跑 verify，不要绕过——3 的存在就是防侥幸放行 |
| verdict 返回 2 (REGRESSED) | 修 A 坏 B | 人工介入看回归项，调整方案后 reset 该轮 |
| `-sop` 与 state 不一致 | 换 SOP | 主控阻塞；确认要换就 reset 状态文件重来 |

## 附录 A：13 插件速查表

| 插件 | 版本 | 职责 | 入口 Skill | 关键质量门 |
|---|---|---|---|---|
| cospowers-master | 3.2.10 | 主控串行调度，stage-state 状态机 | `/cos-master` | 状态机不变量，绝不自动修状态 |
| cospowers-requirements | 3.0.5 | 用户需求→TR1 | `cos-user-requirement` | 34 规则+4 红线，A≥95/B≥80/C≥65 |
| cospowers-system-requirements | 3.2.17 | TR1→TR2 多文件规格 | `cos-system-requirement` | review-gate.mjs 路由由脚本算，<br>publish 唯一 finalizer |
| cospowers-overall-design | 3.0.8 | TR2→TRD+总体设计+OpenAPI | `cos-overall-design` | 三态修订合同+Evidence Registry |
| cospowers-feature-design | 3.2.3 | 系统需求→特性设计（总设+概设合并） | `cos-feature-design` | 6 检查项加权评分，Critical 即 F |
| cospowers-module-design | 3.0.11 | 总设→模块概设+数据库+FMEA | `cos-module-design` | 独立只读评估+跨模块一致性评估 |
| cospowers-micro-design | 3.0.6 | 小微需求→微型设计说明书 | `cos-micro-design` | 18 规则+锚点守恒红线 |
| cospowers-decompose | 3.0.6 | 设计→plan/graph/tasks 三件套 | `cos-task-decompose` | 机械门短路，tasks.json immutable |
| cospowers-draft-solution | — | 方向初稿对齐（最轻） | `cos-draft-solution` | 无评分制，passed/failed 二态，最多修 2 轮 |
| cospowers-tdd-loop | 3.3.10 | L1 单测/L2 功能测试 TDD 闭环 | `cos-tdd-init` / `cos-tdd-development` | pev 退出码门禁+F1 凭证+C7 守卫 |
| cospowers-fixbug | 1.0.1 | TD 排障四阶段 | `cos-bug-triage` 等 | 置信度门禁 <50% 禁修，HARD GATE 三段 |
| cosknow-plugin | 2.5.3 | 知识图谱构建/查询 | `cosknow:kb-search` 等 | 软引导 hook+来源标注，故障降级不阻塞 |
| cospowers-qianliu-ipd | — | 千流 IPD 双向适配 | `cos-qianliu-ipd` | MCP 14 工具；一致性测试门 |

另有 examples/example-cospowers-pev：单阶段 PEV 参考实现（不随 marketplace 安装），扩展新阶段插件时整目录复制改造。

## 附录 B：引进评估要点

**优势**
1. 把 AI 编码从"玄学"变成"工程"：裁决权在脚本，退出码门禁的 fail-closed 设计（NO_VERDICT 绝不放行）在同类方案里少见。
2. 与公司 IPD/千流原生打通，规范（信锐 MySQL/I18N/日志/错误码、AIAG FMEA）内嵌。
3. 产物全程可追溯（Evidence Registry / 锚点账本 / runId / doc-version 盖印），审计友好。
4. 插件可拆装，micro/draft/fixbug 旁路覆盖轻量场景。

**成本与风险**
1. 流程重量大：中大特性全链路 = 每阶段多 agent 多轮 + 大量文档产物，token/时间成本高——务必按 SOP 分级使用，小微改动走 micro。
2. 设计文档（四阶段蓝图）与实际插件清单（12+1 个）有演进差异，培训时以 marketplace.json 为现状口径。
3. framework 是"逐字相同、一个字不改"的共享内核——升级时三个插件必须同步升，不能只升一个。
4. tdd-loop 的 F1 凭证是 tamper-evident 非 tamper-proof，verify agent 可写假片段——防线在审查 verify 的 findings 与 CI 侧真实验证，不要假设绝对防篡改。
5. 依赖内网环境（npm 源、千流网关、GitLab）；依赖缺失时各插件有降级链（如 KB→源码直查、IPD 模板→本地回退），但 IPD 回传等能力不可用。
