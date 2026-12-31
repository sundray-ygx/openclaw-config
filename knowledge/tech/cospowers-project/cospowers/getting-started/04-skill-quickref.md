# cospowers Skill 速查表

> **版本：** 2026-05-18 | 共 31 个 Skill
>
> 分类标记：⭐ 核心 (23) | 🚪 质量门控 (5) | 🔧 辅助 (3)

---

## 总览

cospowers 的 31 个 Skill 按功能分为 7 组，形成完整的"需求→设计→实现→交付"工作流。

| 组别 | Skill 数 | 核心职责 |
|------|---------|---------|
| 入口组 | 4 | 会话初始化、环境诊断、中央路由 |
| 需求组 | 3 | 需求结构化、系统需求细化、IPD 故事 |
| 设计组 | 2 | 系统设计 + OpenAPI、子系统设计 |
| 规划执行组 | 5 | 计划编写、执行（内联/子Agent）、分支管理 |
| 质量守卫组 | 4 | TDD、验证、代码评审、规范检查 |
| 提交组 | 2 | 标准化提交、分支收尾 |
| 评估器组 | 5 | 质量门控评分（嵌入各阶段） |
| 辅助组 | 6 | 知识库、排障、配置、Skill编写、MCP构建 |

---

## 入口组（4 个）

所有交互的入口点，负责会话初始化和工作流路由。

### ⭐ using-spec-developer

| 项 | 内容 |
|----|------|
| **名称** | `using-spec-developer` |
| **描述** | 入口行为指南——让 AI 在每次响应前检查是否该走 Skill 流程 |
| **分类** | ⭐ 核心 |
| **触发时机** | SessionStart hook 自动注入 |
| **上游** | 系统自动（Hook） |
| **下游** | brainstorming、所有其他 Skill |

### ⭐ session-context

| 项 | 内容 |
|----|------|
| **名称** | `session-context` |
| **描述** | 跨 compact/重启的会话状态持久化，关键信息写入文件系统 |
| **分类** | ⭐ 核心 |
| **触发时机** | SessionStart/End hook、compact 事件、用户说"保存上下文" |
| **上游** | 系统自动（Hook） |
| **下游** | brainstorming（Step 1 恢复上下文） |

### ⭐ brainstorming

| 项 | 内容 |
|----|------|
| **名称** | `brainstorming` |
| **描述** | 中央路由器——高压追问需求、评估复杂度、分流到 4 条路线（创新/增量A/增量B/排障） |
| **分类** | ⭐ 核心 |
| **触发时机** | **所有**创意/开发工作之前**强制调用** |
| **上游** | using-spec-developer |
| **下游** | requirement-analysis / system-requirement-analysis / systematic-debugging / writing-plans |

### 🔧 cospowers-configure

| 项 | 内容 |
|----|------|
| **名称** | `cospowers-configure` |
| **描述** | 交互式配置向导，4 步引导用户配置 cospowers 扩展点 |
| **分类** | 🔧 辅助 |
| **触发时机** | 用户需要自定义行为时显式调用 |
| **上游** | 用户直接触发 |
| **下游** | 无（配置供其他 Skill 读取） |

---

## 需求组（3 个）

将模糊需求转化为结构化、可追踪的需求文档。

### ⭐ requirement-analysis

| 项 | 内容 |
|----|------|
| **名称** | `requirement-analysis` |
| **描述** | 口头需求/非正式 PRD → Epic/Feature/Story 三层结构化需求 |
| **分类** | ⭐ 核心 |
| **触发时机** | brainstorming 识别为**增量路线 A**（只有口头需求） |
| **上游** | brainstorming |
| **下游** | system-requirement-analysis |
| **输出** | `1-ai-requirements/output/` |

### ⭐ system-requirement-analysis

| 项 | 内容 |
|----|------|
| **名称** | `system-requirement-analysis` |
| **描述** | AI 需求 → 系统需求（REQ-XXX 编号 + Given-When-Then 格式，5 种场景覆盖） |
| **分类** | ⭐ 核心 |
| **触发时机** | requirement-analysis 完成后（路线A）/ brainstorming 识别为**增量路线 B**（已有 PRD） |
| **上游** | requirement-analysis（路线A）/ brainstorming（路线B） |
| **下游** | design-spec |
| **输出** | `2-system-requirements/output/`（ch01~ch09） |

### ⭐ generate-ipd-story

| 项 | 内容 |
|----|------|
| **名称** | `generate-ipd-story` |
| **描述** | 基于 IPD 流程框架生成用户故事 |
| **分类** | ⭐ 核心 |
| **触发时机** | 用户直接触发，需求分析阶段辅助使用 |
| **上游** | 用户直接触发 |
| **下游** | 无（可与 requirement-analysis 配合） |

---

## 设计组（2 个）

从需求到系统架构和子系统实现设计。

### ⭐ design-spec

| 项 | 内容 |
|----|------|
| **名称** | `design-spec` |
| **描述** | 系统级设计文档 + OpenAPI Spec 生成，产出系统架构图、子系统分解、跨系统交互流程 |
| **分类** | ⭐ 核心 |
| **触发时机** | system-requirement-analysis 完成后 |
| **上游** | system-requirement-analysis |
| **下游** | subsystem-design-spec |
| **输出** | `3-system-design/output/`（7 子文档 + openapi.yaml） |
| **HARD GATE** | 现有架构图/历史设计文档至少提供一项；OpenAPI 自检通过 |

### ⭐ subsystem-design-spec

| 项 | 内容 |
|----|------|
| **名称** | `subsystem-design-spec` |
| **描述** | 各子系统实现设计（每个子系统独立调用一次），含时序图、SQL DDL、异常矩阵、FMEA |
| **分类** | ⭐ 核心 |
| **触发时机** | design-spec 完成后，每个子系统负责人独立调用 |
| **上游** | design-spec |
| **下游** | writing-plans |
| **输出** | `4-subsystem-design/output/<subsystem>/` |
| **HARD GATE** | OpenAPI 文件必须存在且合法；代码仓库和技术债务信息必填 |

---

## 规划执行组（5 个）

将设计转化为可执行的实施计划并执行。

### ⭐ writing-plans

| 项 | 内容 |
|----|------|
| **名称** | `writing-plans` |
| **描述** | 实施计划编写——自动检测子系统/系统模式，强制完整代码（无占位符） |
| **分类** | ⭐ 核心 |
| **触发时机** | 设计文档完成后（创新路线/增量路线） |
| **上游** | brainstorming（创新路线）/ subsystem-design-spec（增量路线） |
| **下游** | executing-plans 或 subagent-driven-development |
| **输出** | `plans/` 目录 |

### ⭐ executing-plans

| 项 | 内容 |
|----|------|
| **名称** | `executing-plans` |
| **描述** | 当前会话内联计划执行——逐任务执行 + 完整质量守卫循环 |
| **分类** | ⭐ 核心 |
| **触发时机** | 用户选择内联执行时 |
| **上游** | writing-plans |
| **下游** | test-driven-development → verification → compliance → code-review → spec-commit → finishing |

### ⭐ subagent-driven-development

| 项 | 内容 |
|----|------|
| **名称** | `subagent-driven-development` |
| **描述** | 并行子Agent分发执行（**推荐方式**）——上下文隔离，实现者与评审者天然交叉验证 |
| **分类** | ⭐ 核心 |
| **触发时机** | 用户选择子Agent执行时（推荐路径） |
| **上游** | writing-plans |
| **下游** | 同 executing-plans 的质量守卫链 |

### ⭐ using-git-worktrees

| 项 | 内容 |
|----|------|
| **名称** | `using-git-worktrees` |
| **描述** | 隔离的 git worktree 管理——物理文件系统层面隔离工作目录 |
| **分类** | ⭐ 核心 |
| **触发时机** | 功能开发开始前需要隔离空间时 |
| **上游** | brainstorming、executing-plans |
| **下游** | 无 |

### ⭐ finishing-a-development-branch

| 项 | 内容 |
|----|------|
| **名称** | `finishing-a-development-branch` |
| **描述** | 开发分支收尾——验证测试、提供合并/PR/放弃三种选项 |
| **分类** | ⭐ 核心 |
| **触发时机** | 所有实现完成、测试通过后 |
| **上游** | executing-plans、subagent-driven-development |
| **下游** | 无（工作流终点） |

---

## 质量守卫组（4 个）

嵌入执行过程中的质量关卡。

### ⭐ test-driven-development

| 项 | 内容 |
|----|------|
| **名称** | `test-driven-development` |
| **描述** | 严格 RED→GREEN→REFACTOR 循环——先写失败测试，再写最小实现，最后重构 |
| **分类** | ⭐ 核心 |
| **触发时机** | 每个实现/bugfix 任务前**强制调用** |
| **上游** | executing-plans、subagent-driven-development、systematic-debugging |
| **下游** | verification-before-completion |

### ⭐ test-code-generator

| 项 | 内容 |
|----|------|
| **名称** | `test-code-generator` |
| **描述** | 从测试用例文档生成测试代码，强制使用真实格式测试数据 |
| **分类** | ⭐ 核心 |
| **触发时机** | executing-plans 中基于测试文档生成代码时 |
| **上游** | executing-plans |
| **下游** | 无 |

### ⭐ verification-before-completion

| 项 | 内容 |
|----|------|
| **名称** | `verification-before-completion` |
| **描述** | 完成前验证门禁——**必须**在当前回复中运行验证命令并展示输出 |
| **分类** | ⭐ 核心 |
| **触发时机** | 声称任何工作完成、修复通过、测试通过前**强制调用** |
| **上游** | test-driven-development |
| **下游** | code-compliance-check |

### ⭐ requesting-code-review

| 项 | 内容 |
|----|------|
| **名称** | `requesting-code-review` |
| **描述** | 派发独立 code-reviewer 子Agent——独立于实现者进行代码评审 |
| **分类** | ⭐ 核心 |
| **触发时机** | 实现完成后、合并前 |
| **上游** | executing-plans、subagent-driven-development |
| **下游** | spec-commit |
| **检查维度** | 代码结构 / 测试质量 / 场景覆盖 / 容错设计 / DFX |

### ⭐ code-compliance-check

| 项 | 内容 |
|----|------|
| **名称** | `code-compliance-check` |
| **描述** | KB 语义检查 + Lint 自动修复——编码规范两阶段检查 |
| **分类** | ⭐ 核心 |
| **触发时机** | git commit 之前，每任务末尾调用 |
| **上游** | verification-before-completion |
| **下游** | spec-commit |
| **输出** | `compliance-cache.json` |

---

## 提交组（2 个）

标准化的代码提交和分支管理。

### ⭐ spec-commit

| 项 | 内容 |
|----|------|
| **名称** | `spec-commit` |
| **描述** | Git 提交标准化——8 步自动化 + 14 段 commit message + 知识合规 + 保护分支检测 |
| **分类** | ⭐ 核心（最复杂，1161 行） |
| **触发时机** | 任何 git commit / push / MR 操作 |
| **上游** | code-compliance-check、requesting-code-review |
| **下游** | finishing-a-development-branch |
| **保护措施** | 禁止 push 到保护分支、禁止 force push、禁止 git add -A、敏感文件排除 |

### ⭐ finishing-a-development-branch

（已在规划执行组中列出）

---

## 评估器组（5 个）— 🚪 质量门控

嵌入各阶段的评分关卡，评分 ≥ B（80分）且无红线命中方可通过。

### 🚪 aireq-evaluator

| 项 | 内容 |
|----|------|
| **名称** | `aireq-evaluator` |
| **描述** | AI 需求评估——33 条规则 + 4 条红线，检查需求结构/用户故事/AC/AIN 质量 |
| **触发时机** | requirement-analysis Step 13 |
| **通过条件** | 评分 ≥ B（80）且无红线命中 |
| **红线** | 孤立层级 / 安全空白 / 占位符未替换 / QS 一票否决 |

### 🚪 sysreq-evaluator

| 项 | 内容 |
|----|------|
| **名称** | `sysreq-evaluator` |
| **描述** | 系统需求评估——75 条规则（最大的 evaluator）+ 3 条红线 |
| **触发时机** | system-requirement-analysis Step 4.2 |
| **通过条件** | 评分 ≥ B（80）且无红线命中 |
| **红线** | 章节完整性缺失 / 可靠性空白 / 安全性空白 |

### 🚪 sysdesign-evaluator

| 项 | 内容 |
|----|------|
| **名称** | `sysdesign-evaluator` |
| **描述** | 系统设计评估——M1-M6 规范动态加载 + 12 条 SYS- 内置检查 + 3 条红线 |
| **触发时机** | design-spec Step 12 |
| **通过条件** | 评分 ≥ B（80）且无红线命中 |
| **红线** | 章节完整性 / 可靠性设计空白 / 安全性设计空白 |

### 🚪 subsystem-evaluator

| 项 | 内容 |
|----|------|
| **名称** | `subsystem-evaluator` |
| **描述** | 子系统设计评估——M1/M4/M5/M6 规范 + 9 条 SUB- 检查 + FMEA 分析 + 3 条红线 |
| **触发时机** | subsystem-design-spec Step 6（每个子系统设计后） |
| **通过条件** | 评分 ≥ B（80）且无红线命中 |
| **红线** | 章节完整性 / 可靠性设计空白 / 安全性设计空白 |

### 🚪 doc-quality-evaluator

| 项 | 内容 |
|----|------|
| **名称** | `doc-quality-evaluator` |
| **描述** | 跨文档一致性评估——检查 REQ 追踪/方案一致/API 契约/DFX 数字/子系统边界 |
| **触发时机** | subsystem-design-spec 完成后（**仅最后一个子系统**，触发一次） |
| **通过条件** | pass / fail（非评分制） |

---

## 辅助组（6 个）

独立工具型 Skill，不参与主工作流管线，但为特定场景提供支持。

### 🔧 env-conflict-checker

| 项 | 内容 |
|----|------|
| **名称** | `env-conflict-checker` |
| **描述** | 环境冲突诊断——L1/L2/L3 三级深度分析外部 Skill 冲突 + 配置文件扫描 |
| **分类** | 🔧 辅助 |
| **触发时机** | 用户说"检查环境冲突"/"env check"/"环境诊断" |
| **上游** | 用户直接触发 |
| **下游** | 无（只读诊断报告） |

### ⭐ systematic-debugging

| 项 | 内容 |
|----|------|
| **名称** | `systematic-debugging` |
| **描述** | 证据驱动排障——Phase 1-3 严格只读收集证据，Phase 4 确认根因后修复 |
| **分类** | ⭐ 核心 |
| **触发时机** | brainstorming 路由到**排障路线** |
| **上游** | brainstorming |
| **下游** | test-driven-development → verification → spec-commit |

### 🔧 daedalus-knowledge

| 项 | 内容 |
|----|------|
| **名称** | `daedalus-knowledge` |
| **描述** | 通用知识库查询——通过 Daedalus 平台获取产品领域知识 |
| **分类** | 🔧 辅助 |
| **触发时机** | brainstorming / design-spec 需要产品知识时 |
| **上游** | brainstorming、design-spec |
| **下游** | 无 |
| **降级** | URL 未配置或不可达 → 跳过，不阻断流程 |

### 🔧 evo-knowledge-wheel

| 项 | 内容 |
|----|------|
| **名称** | `evo-knowledge-wheel` |
| **描述** | 团队知识轮毂——搜索已有方案（Capsule/Recipe/Gene），贡献新方案 |
| **分类** | 🔧 辅助 |
| **触发时机** | systematic-debugging / spec-commit / brainstorming |
| **上游** | systematic-debugging、spec-commit、brainstorming |
| **下游** | 无 |
| **降级** | 无远程服务器 → 搜索本地 `memory/kb/` |

### 🔧 writing-skills

| 项 | 内容 |
|----|------|
| **名称** | `writing-skills` |
| **描述** | Skill 编写指南——如何编写高质量的 Skill，含格式规范和测试方法 |
| **分类** | 🔧 辅助 |
| **触发时机** | 用户需要编写新 Skill 时 |
| **上游** | 用户直接触发 |
| **下游** | 无 |

### 🔧 mcp-builder

| 项 | 内容 |
|----|------|
| **名称** | `mcp-builder` |
| **描述** | MCP 服务器构建指南——Python (FastMCP) / Node (MCP SDK) 两种实现路径 |
| **分类** | 🔧 辅助 |
| **触发时机** | 用户需要构建 MCP 服务时 |
| **上游** | 用户直接触发 |
| **下游** | 无 |

---

## 路由速查：用户意图 → Skill 链

| 用户场景 | 路由 | 完整 Skill 链 |
|---------|------|--------------|
| 新功能，只有想法 | 🔵 创新路线 | brainstorming → writing-plans → executing/subagent → 质量守卫 → spec-commit → finishing |
| 有口头需求，做增量 | 🟢 增量路线 A | brainstorming → requirement-analysis → system-requirement-analysis → design-spec → subsystem-design-spec → writing-plans → ... |
| 有 PRD/结构化文档 | 🟡 增量路线 B | brainstorming → system-requirement-analysis → design-spec → subsystem-design-spec → writing-plans → ... |
| Bug / 故障排查 | 🔴 排障路线 | brainstorming → systematic-debugging → TDD → verification → spec-commit |
| 配置 cospowers | — | cospowers-configure |
| 检查环境冲突 | — | env-conflict-checker |
| 写新 Skill | — | writing-skills |
| 构建 MCP 服务 | — | mcp-builder |
| 生成 IPD 故事 | — | generate-ipd-story |

---

## 质量门控通过条件汇总

| 评估器 | 规则数 | 红线数 | 通过条件 | 触发频率 |
|--------|-------|--------|---------|---------|
| aireq-evaluator | 33 | 4 | 评分 ≥ B 且无红线 | 每次需求分析 |
| sysreq-evaluator | 75 | 3 | 评分 ≥ B 且无红线 | 每次系统需求分析 |
| sysdesign-evaluator | M1-M6 + 12 | 3 | 评分 ≥ B 且无红线 | 每次系统设计 |
| subsystem-evaluator | M1/M4/M5/M6 + 9 + FMEA | 3 | 评分 ≥ B 且无红线 | 每次子系统设计 |
| doc-quality-evaluator | 5 类 | 0 | pass | 最后子系统后仅一次 |
