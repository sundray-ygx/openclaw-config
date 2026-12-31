# CoSpowers v3.0.0 使用说明与 v2.0.0 对比报告

> **分析对象**：`/volume1/homes/ygx/share/cospowers-v3/`（v3.0.0，插件集合）vs `/volume1/homes/ygx/share/cospowers-marketplace/`（v2.0.0，单体插件）
> **报告日期**：2026-09-09
> **分析方法**：源码只读深读（三路并行子代理 + 人工核读 USER_MANUAL / README / marketplace.json），全部结论有源码依据

---

## 1. 一页看懂：Cospowers 是什么

Cospowers 是深信服（Sangfor / costrict 团队）研发的 **AI-Native 端到端研发工作流插件**，宿主为 Claude Code / Codex（兼容 Cursor）。它把企业级软件研发的"需求 → 设计 → 计划 → 编码 → 测试 → 提交"全过程固化为 AI Agent 可执行的标准作业程序（SOP），并用多 Agent 编排 + 质量门禁保证产物质量。

**一句话定位演进**：
- **V2**：一个"智能但松散"的教练——用自然语言路由（brainstorming）把你带进正确的工作流，靠 LLM 评分判断质量。
- **V3**：一套"确定性流水线"——主控脚本调度、状态文件唯一真相、内核脚本裁决，AI 永不自评。

---

## 2. V3 总体架构

### 2.1 插件矩阵（11 个插件）

V3 是一个 **插件市场（marketplace）**，`.claude-plugin/marketplace.json` 注册 11 个插件：

| # | 插件 | 版本 | 角色 | 入口 Skill |
|---|---|---|---|---|
| 1 | cospowers-master | 3.0.0 | **主控调度中枢**（唯一串行编排者） | `cos-master` |
| 2 | cospowers-requirements | 3.0.1 | TR1 用户需求 | `cos-user-requirement` |
| 3 | cospowers-system-requirements | 3.2.3 | TR2 系统需求 | `cos-system-requirement` |
| 4 | cospowers-draft-solution | 3.0.0 | 0-方案初稿（可选前置） | `cos-draft-solution` |
| 5 | cospowers-overall-design | 3.0.0 | 总体设计 + OpenAPI | `cos-overall-design` |
| 6 | cospowers-module-design | 3.0.0 | 模块概要设计 + FMEA | `cos-module-design` |
| 7 | cospowers-micro-design | 3.0.1 | 微型设计（小改动直达） | `cos-micro-design` |
| 8 | cospowers-decompose | 3.0.0 | 计划：设计 → 冻结三件套 | `cos-task-decompose` |
| 9 | cospowers-tdd-loop | 3.2.0 | 编码：多层 TDD 运行时 | `cos-tdd-init` / `cos-tdd-development` |
| 10 | cospowers-qianliu-ipd | 3.0.2 | 千流 IPD 工作项桥接 | cosworkflow MCP |
| 11 | superuedc | 3.0.1 | 前端工作流（外部 git 引入） | — |

### 2.2 两层编排模型

```
┌─────────────────────────────────────────────────────────────┐
│  第一层：主控调度（cospowers-master）                          │
│  /cos-master <需求> → 立项 → stage-state.json（唯一真相）      │
│  状态机：pending → running → done|failed（reset 需确认）       │
│  每次调用只推进一格，断点续跑"免费"                              │
└──────────────────────────┬──────────────────────────────────┘
                           │ 按阶段调用入口 Skill
┌──────────────────────────▼──────────────────────────────────┐
│  第二层：阶段执行（各插件自持 PEV 闭环）                        │
│  Plan → Execute → Verify(Evaluator) → Repair                 │
│  内部再拆命名 Agent：discovery/prepare/author/reviewer...     │
└─────────────────────────────────────────────────────────────┘
```

- **master 只调度，不干活**：不产出需求、设计、计划或代码；状态只能通过 `stage_state.mjs` 子命令改变，禁止手编 `stage-state.json`。
- **阶段插件只干活，不自作主张跨阶段**：每个阶段内部是完整的 PEV（Plan→Execute→Verify）多 Agent 流水线。

### 2.3 核心技术原理（五大机制）

**① 状态文件唯一真相 + 确定性状态机**
`.cospowers/stage-state.json` 记录每个阶段状态；`stage_lib.mjs` 写前校验 → 原子写（tmp+rename）→ 回读核对。不变量：`done` 构成连续前缀、最多一个 `running`、失败只能跟 `pending`。违反即阻塞，**绝不自动修复**——这是 V3 与 V2 最本质的区别：把工程纪律写进代码而不是 prompt。

**② PEV 闭环 + 命名 Agent 隔离**
每个阶段 = Plan（≤4 轮）→ Execute（隔离 subagent 写作）→ Verify（独立只读 Evaluator）→ Repair（≤3 轮，到顶即保守发布）。Evaluator 独立上下文、只读、版本绑定（`check-evaluation.mjs --bind`），防止"评审对象漂移"——评的和写的必须是同一版本。

**③ 机械/语义分离**
确定性检查（占位符、锚点、结构、digest 校验）全部下沉到 Node 脚本（全仓零 npm 依赖，Node ≥18），Agent 只负责语义判断。**裁决权收敛于内核脚本**：tdd-loop 的 PEV 内核按声明式 `gate.json` 算退出码（0=PASS / 1=RETRY / 2=EXHAUSTED / 3=NO_VERDICT——证据坏绝不放行），AI 自评在结构上被禁止。

**④ 反幻觉纪律**
证据逐字 excerpt + SHA-256 digest（overall-design 的 EV Registry）；"文件存在 ≠ 业务成功"；`unverified` 显式列出；不接受文档闭环自证。micro-design 的 MD-NNN 锚点账本保证"孤儿需求、幻影设计、悬空用例"三条红线全部可检测。

**⑤ ⛔ 硬关卡 + 有界修复**
阶段间设不可绕过的门（Brief 未 confirmed 不得进入写作）；所有修复轮次封顶（2~4），耗尽即停或保守发布并如实列出 `accepted-gap`，禁止无据宣称通过。autorun=true 时子 Agent 可代理决策但明确"不扩权、不伪造质量通过"。

### 2.4 九种 SOP（内置场景覆盖）

| SOP id | 场景 | 阶段序列 |
|---|---|---|
| `full-workflow` | 全量流程 | 系统需求→总设→概设→计划→编码初始化→编码 |
| `incremental`（默认） | 增量开发 | 系统需求→概设→计划→编码初始化→编码 |
| `draft-incremental` | 方案初稿+增量 | 方案初稿→系统需求→概设→计划→编码初始化→编码 |
| `design` | 只做总设 | 系统需求→总体设计 |
| `module-development` | 承接总设做模块 | 概设→计划→编码初始化→编码 |
| `micro` | 小微需求 | 微型设计→计划→编码初始化→编码 |
| `micro-sysreq` | 小微+系统需求上游 | 系统需求→微型设计→计划→编码初始化→编码 |
| `fixbug` | 修复 TD | 需求澄清(grilling)→计划→编码初始化→编码 |
| `frontend` | 前端开发 | 前端阶段（superuedc） |

---

## 3. V3 解决了什么问题

| 痛点 | V3 的解法 |
|---|---|
| AI 编排不确定性高，同一需求两次跑结果不同 | 确定性状态机 + JSON 状态文件；SOP 阶段序列固定 |
| AI 自评不可信（自己写的自己说好） | 评估隔离 + 裁决权收敛到脚本退出码；AI 自评结构性禁止 |
| 长流程中断后无法恢复 | stage-state.json 断点续跑；tdd-loop 支持独立 resume/abort |
| 质量门"一票通过"或无限循环 | 五维加权评分（≥80 + A/B 等级 + 红线=F）+ 修复轮次封顶 |
| AI 幻觉（引用不存在的代码/事实） | 证据 digest 校验、锚点守恒红线、机械检查先行 |
| 单体插件难维护、难按需安装 | 微插件化：11 个插件独立版本、按阶段选装 |
| 平台锁定 | Claude Code / Codex / Cursor 三宿主适配 |

---

## 4. 应用场景

1. **企业级新特性开发**：`/cos-master <需求文档> -sop incremental`，从系统需求一路跑到编码，全程质量门。
2. **小微快速迭代**：`micro` SOP，单模块小改动跳过需求/架构全流程，直达质量门设计说明书（18 条规则 + 4 红线）。
3. **Bug 修复**：`fixbug` SOP，grilling 澄清后直接进计划+编码。
4. **深信服内部平台集成研发**：千流 IPD 领任务 → 自动生成 stage-state.json → cos-master 续跑；TDD 阶段接千流 TP/CI 平台执行测试。
5. **前端专项**：superuedc 插件提供需求评审→设计→编码→联调→测试→完成门禁。
6. **团队 SOP 沉淀**：`.cospowers/rules|templates` 项目侧自有化（首次复制后永不覆盖），各部门可定制规范与模板。

---

## 5. V2 → V3 对比

### 5.1 总览

| 维度 | V2.0.0（cospowers-marketplace） | V3.0.0（cospowers-v3） |
|---|---|---|
| **形态** | 单体插件（44 个 skills 一锅端） | 插件市场，11 个插件独立版本、按需安装 |
| **路由模型** | `brainstorming` 中央路由器（自然语言分流增量A/B/排障） | 确定性 SOP 序列 + stage-state.json 状态机 |
| **编排粒度** | writing-plans → DAG → subagent-driven 执行 | 两层：master 串行调度 + 各阶段内部 PEV 多 Agent |
| **质量裁决** | LLM 评分门（evaluator ≥B/80） | 内核脚本退出码硬闸 + 五维评分 + 红线，AI 永不自评 |
| **状态管理** | 会话工件 / Markdown | digest 校验 JSON 状态机，原子写，可 resume/abort |
| **Skill 封装** | 44 个 skills 全部对外开放 | 仅 4 个公共入口，其余 `user-invocable:false` |
| **任务合同** | 计划文档（.md） | 冻结三件套：implementation-plan.md / task-graph.md / **immutable tasks.json**（protocolVersion 3.0） |
| **测试执行** | TDD skill + test-code-generator（本会话内） | 四层 Level（单测/组件/集成/验收）+ 三引擎（千流TP平台/RobotFramework/testclaw） |
| **外部集成** | Daedalus KB、GitLab、SPEC_DEVELOPER | 继承 + 千流 IPD（cosworkflow MCP）、千流 TP/CI/aitest、ferret 远程操控 |
| **hooks** | SessionStart 注入 + usage-report 上报 | sync-template.mjs 幂等初始化 `.cospowers/`（存在即跳过） |
| **宿主** | Claude Code / Cursor / Codex | Claude Code / Codex（+ Cursor 兼容） |
| **依赖** | Node + Python hooks | Node ≥18，全仓零 npm 依赖 |

### 5.2 五个关键变化（新特性）

**① 从"AI 路由"到"确定性编排"** — V2 靠 brainstorming 理解意图再分流；V3 是 SOP 阶段序列写死在配置里，主控只按状态文件机械推进。换来的是可重复性和可审计性。

**② 从"LLM 评分"到"脚本裁决"** — V2 的 evaluator 也是 LLM，打分有主观性；V3 把"能不能过"收敛到 `pev` 内核的退出码门禁（证据坏 = NO_VERDICT = 绝不放行），评分只影响修复路由。这是信任模型的根本转变。

**③ 微插件化 + 接口收缩** — 44 个全开放 skills 收缩为 4 个公共入口；用户面对的复杂度从"43 个技能怎么选"降为"一个 /cos-master 命令"。插件独立版本化（3.0.0~3.2.3 各异），可独立演进。

**④ 不可变任务合同** — tasks.json `protocolVersion 3.0 + immutable`，planDigest/tasksDigest 失配即 fail-closed。计划一旦确认即冻结，执行期漂移在结构上不可能。

**⑤ 测试平台化** — V2 的 TDD 是"会话内写测试"；V3 四层 Level（L1 单测 RED→GREEN→REFACTOR / L2 组件 / L3 集成 / L4 验收），L2-L4 可路由到千流 TP / RobotFramework / testclaw 引擎真跑，每轮固定 Pre→Execute→Evidence→verdict。

### 5.3 保留不变的基因

- 深信服内部平台生态（千流 / TP / Daedalus / IPD）
- spec-commit 式提交纪律（`[AI-COMMIT][TYPE]` + 保护分支 + MR 流程，V3 master 内置 commit skill）
- subagent 隔离 + HARD-GATE + 反合理化表的 skill 写作风格
- 企业知识沉淀（daedalus-knowledge，强制中文关键词检索）

### 5.4 迁移注意事项

1. **安装方式变化**：V2 是单插件安装（`/plugin install cospowers`）；V3 需从 marketplace 装主插件 + 对应阶段插件，阶段入口 Skill 缺失会失败。
2. **配置体系变化**：V2 单个 `cospowers.config.json`；V3 拆为项目侧 `.cospowers/stage-config.json`（SOP/autorun）+ `.cospowers/cospowers.config.json`（KB/GitLab Token），均由 hook 自动生成、存在即不覆盖。
3. **V2 仓库内嵌旧副本**：`cospowers-marketplace/cospowers-marketplace/` 是旧版本嵌套拷贝，且顶层 CLAUDE.md 的"23 core skills"计数已落后实际（44 个目录），引用资料时注意以顶层为准。
4. **学习成本转移**：V2 要理解 44 个技能的路由关系；V3 要理解 SOP/状态文件/PEV 三个概念——概念更少但更深。

---

## 6. 附录：V3 各插件详解

### 6.1 cospowers-master（主控）

- `/cos-master <需求原文或.md/.txt路径> [-sop <id>]` = 立项 + 推进一格；再跑即免费断点续跑。需求只解析不落盘。
- **pilot.mjs** 七步判定：环境自举 → 解析参数 → 配置校验 → 状态文件缺失+有需求则立项/无需求阻塞 → 读状态（`-sop` 仅一致性校验）→ 解析需求 → 按 nextStage 分派（阶段指令/续跑确认/完成报告）。永远 exit 0，阻塞以文本输出。
- **stage_lib.mjs** 状态机：`pending→running→done|failed`，`reset` 需用户确认；写前校验→原子写→回读核对。
- `autorun:true` 时由 general-purpose 子 Agent 调入口 Skill 并自动续调，否则主控直调 + 逐阶段询问。
- 自带共享技能：**grilling**（设计树逐轮追问，每轮一次性问完整个决策前沿，每问给推荐答案）、grill-with-docs、domain-modeling、**commit**（保护分支/原子提交/敏感文件排除/MR 授权纪律）、**daedalus-knowledge**（强制中文关键词检索，url 缺失返回 unavailable 不降级）。

### 6.2 cospowers-requirements（TR1 用户需求）

- `cos-user-requirement`：原始想法/PRD/附件 → 用户确认 + 质量门通过的 TR1。stageRoot `.cospowers/docs/1-user-requirements/`。
- 流程：归集输入 + 并发 [discovery 项目地图 + knowledge-search] → ⛔硬关卡 → prepare 预填 Brief → grilling 澄清（"直接处理/必须询问/禁止询问"三档纪律）→ 机械校验 → 用户确认 E/F/S 结构 → PEV：plan（round 1–4，第 4 轮收敛）→ execute 写完整 TR1 → evaluator 五路并发评审分片（需求守恒/结构+AI-native/DFX/当前实现事实/交付状态）。
- 质量门：SEM-01~04 语义门 + 34 条 REQ-AI 规则 + R1~R4 红线，≥80 且 A/B；failed → findings 按 `execute_repair | user_decision` 路由，≤3 轮修复；终审后链式加载 cos-system-requirement。

### 6.3 cospowers-system-requirements（TR2 系统需求）

- 接受 confirmed TR1 或任意需求输入，不验证上游执行。
- 初始化最严格：一次性绑定全部绝对路径，模板与 `.cospowers/rules/2-system-requirements/` 三件套缺失即 blocked、不找副本（防幻觉设计：宁可阻塞不可脑补）。
- 流程：Explore 按问题域并行 Discovery → grill-with-docs 对齐 → **plan**（≤4 Writer 文件所有权 + 依赖 DAG，`check-plan.mjs` 校验仅一次修正机会）→ **execute** 同波 Writer 同回合并行、Integrator 装配 candidate 过 `check-tr2.mjs` → **verify** 三个 Reviewer 并行（各持固定分区），路由优先级 `user_decision > repair > finalize`；默认 ≤2 轮修复 → `publish-tr2.mjs` 发布。

### 6.4 cospowers-draft-solution（方案初稿，最轻量）

- 下游 PEV 前的用户确认方案方向，不替代正式阶段产物。
- 流程：discovery 探索 → prepare 预填 solution-brief → grill 澄清 + 用户确认 → execute 写 draft → evaluator（只查文档合同/来源边界，不评分）→ repair ≤2 轮 → 用户终审 → 原子写 `draft-solution-ref.json` 四坐标（status/runId/requirementInput/draftSolutionPath）。
- **松耦合关键**：对下游仅是可选参考，目录不存在直接跳过、零影响。

### 6.5 cospowers-overall-design（总体设计）

- 把 confirmed TR2 转化为 TRD + Design Brief + 总体设计正文（ch02~ch07）+ OpenAPI 契约。
- **Evidence Registry（EV-NNN）**：只登记"设计实际引用的仓库现状机制事实"，逐字 excerpt + SHA-256 digest，每个证据目标 1~3 条防碎片化；校验失败只许一次定向 Explore 修复。
- **TRD 风险矩阵**：L1（单模块直接落实）/ L2（受影响维度方案权衡）/ L3（挑战者模式完整分析；鉴权/敏感数据/跨系统契约等 8 类强制 L3）。
- **PEV 修订合同**：全流程仅 `passed | revision_required | blocked` 三态，revisionItems 按 `owner: main | plan | execute` 精确路由。
- 评估：固定 8 分区 Reviewer + 12 项 SYS-* 检查 + R1~R3 红线，最多 3 轮。

### 6.6 cospowers-module-design（模块概要设计）

- 双输入模式：`overall_design`（读 TR3 模块划分）/ `evidence`（用户直接给证据，权威顺序：用户确认 > 用户文档 > 系统需求 > 代码）。
- 双深度：`detail`（完整含数据库+FMEA）/ `brief`（全编 ch04，其余写"不涉及及原因"）。
- **Execute = 内存 DAG 调度器**：owned_paths 全局互斥、拓扑序单批 ≤5 并行、单节点失败只阻断传递后继闭包、每文件唯一写者。
- **FMEA**：17 列标准表（S/O/D 打分 + AP 查表），禁 RPN、禁主观 AP、禁空泛"加强测试"。
- **双质量门**：Module Evaluator（11 机械门 + 5 语义门 + R1~R3 红线 + 五维加权：技术可行性 35%/可测试性 25%/需求完整性 20%/规范 15%/架构 5%）→ 全部模块 passed 后才跑一次 Cross 跨模块一致性评估（责任守恒/契约/错误传播/幂等）。`user_decision` 出现即作废本轮全部 execute_repair。

### 6.7 cospowers-micro-design（微型设计）

- 单模块小改动（Bug 修复/参数调整/小特性）直达质量门设计说明书。
- **规模判定三判据**（scale-boundary）：单模块、无跨模块交互、范围小——rejected 必须建议改走 incremental SOP，**autorun 也不得放行**。
- **MD-NNN 锚点账本**：prepare-brief 铸造锚点，每锚点绑定改动位置 + 可执行验证点；confirmed-micro-scope.md 追踪账本记录 change_type/scale_verdict/锚点 disposition。
- 质量门：18 条规则不抽样 + 四红线（主表空 / DFX 缺结论 / 占位符 / **锚点守恒破裂**——孤儿需求、幻影设计、悬空用例）+ 五维评分（改动明细 30%/关联影响 25%/用例可执行性 25%/锚点守恒 15%/文档质量 5%）。
- 边界明确："单模块"以部署与所有权为准，"范围小"看设计复杂度不看行数，根因未知的 Bug 不适用。

### 6.8 cospowers-decompose（任务分解）

- Module Design > Micro Design > 用户事项（优先级冻结）→ 冻结三件套（implementation-plan.md / task-graph.md / **immutable tasks.json**）。
- **整个 PEV 唯一用户确认点**：Plan 前对高风险权威冲突的单轮合并确认；之后任何角色不得再请求用户裁决。
- 轮次：round 1 collect-all 语义评审，round 2–4 只复核 Repair delta；≤3 轮修复，round 4 仍失败 → publisher **保守发布**并逐项列 `accepted-gap:`。

### 6.9 cospowers-tdd-loop（编码运行时，v3.2.0）

- 169 文件 / 23 skills，**仅 4 个公共入口**：`cos-tdd-init`（plan→确认→apply 两阶段，planDigest 确认制）、`cos-tdd-development`（唯一执行入口）、`cos-code-review`（lint+SDL+覆盖率，四 Finally 共用）、`cos-merge-branch`。
- **四层 Level**：L1 单测（RED→GREEN→REFACTOR，task 级 Execute/Verify 隔离，拓扑层并行 maxParallelTasks=3）/ L2 组件 / L3 集成 / L4 验收（initial=testing, retry=coding；引擎 mcp/rf/claw，禁 auto）。
- **PEV 内核** `framework/bin/pev`（787 行零依赖 Node，10 个 PEV 插件共享）：verdict 退出码门禁，0=PASS / 1=RETRY / 2=EXHAUSTED / 3=NO_VERDICT（证据坏绝不放行）/ 10=技术失败；可选 aggregate 加权聚合、F1 凭证互锁（mark-complete 须带 proof）、C7 收敛守卫（非单调回归交人）。
- **测试引擎三选一**：auto-test-mcp（千流 TP 平台）/ auto-test-rf（RobotFramework）/ auto-test-claw（本地 testclaw pytest）；12 个扩展挂载点（pre/post/finally × L1-L4）。
- 配套：ferret（远程服务器操控，内嵌 ferret-server 二进制）、qianliu-ci/tp/aitest（深信服 CI/测试用例/远程测试平台）。

### 6.10 cospowers-qianliu-ipd（千流 IPD 桥接）

- 唯一非设计流程插件，通过内置 **cosworkflow MCP**（读 csc 登录态免凭据）操作 IPD 研发工作项。
- 能力：查询 Epic/Feature/Story/Tech/Task 清单与详情（含绑定 SOP `flow_json`）、创建子任务、状态流转（目标导向自动多跳接力）、改派、交付物上传/下载（场景化自动打包 zip 强制 UTF-8、下载自动修复 GBK 乱码）。
- **关键衔接**：按需求 id 拉正文转 Markdown 存入 `.cospowers/docs/1-user-requirements/input/` → 按 `flow_json` 生成/校验 `stage-state.json`（已存在时内容比对、替换但保留本地进度）→ 推荐用户"清理上下文后断点续跑 cos-master"。

### 6.11 examples/example-cospowers-pev（PEV 参考实现）

- 完整可复制的**单阶段通用 PEV 框架**（Context→Plan→Execute→Integration→Verify→Repair→Complete），是所有阶段插件编排模式的"最小通用内核"。
- 开发新阶段插件 = 复制到 `plugins/<name>/`，只改 manifest + `stage/`（stage.json + prompts + checklist + checks）。
- 核心设计：任务 DAG 表 → 波次并行（"并行是优化不是质量目标"）→ Verify 只读 → **Reviewer 不写 passed，Node.js Verdict 统一裁决**（complete/repair/user_decision/blocked）→ 修复后必须完整复验不复用旧结论；`state.json` 只由 pev.mjs 写。
- CLI 退出码语义化：0/2/3/10/11 区分参数错/产物不完整/环境错/配置错；业务路由（repair）不算命令失败。

---

## 7. 总结

Cospowers v3 是一次"从智能到确定"的架构升级：V2 证明了 LLM 能理解研发流程并路由工作流，V3 解决的是**工程化落地**——把编排权交给状态机、把裁决权交给脚本、把 AI 限定在语义工作（写作与评审）上，用不可变合同和证据链对抗幻觉，用有界循环对抗失控。它更适合作为团队级研发基础设施推广，而不是个人效率工具；前提是团队接受"SOP 先行、流程约束 AI"的 AI-Native 研发理念。

> 附注：本报告基于源码快照分析。V3 仓库无 git 历史（正常快照），`docs/` 目录基本为空，使用时以插件内 USER_MANUAL 和 SKILL.md 为准。
