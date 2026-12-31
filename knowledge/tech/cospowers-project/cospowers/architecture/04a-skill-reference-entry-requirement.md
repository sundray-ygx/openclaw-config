# cospowers Skill 解剖：入口组 + 需求组 + 知识辅助组

> **版本：** 2026-05-18 | 本文件覆盖 10 个 Skill

---

## 概览

| Skill | 角色 | 触发时机 |
|-------|------|---------|
| `cospowers-configure` | 配置向导 | 用户需要自定义行为时显式调用 |
| `env-conflict-checker` | 环境诊断 | 用户要求检查环境冲突时 |
| `using-spec-developer` | 行为指南 | SessionStart hook 自动注入 |
| `session-context` | 会话持久化 | SessionStart/End hook、compact 事件 |
| `brainstorming` | 中央路由器 | 所有创意/开发工作之前强制调用 |
| `requirement-analysis` | 需求结构化 | brainstorming 识别为增量路线A |
| `system-requirement-analysis` | 系统需求细化 | brainstorming(路线B) 或 requirement-analysis(路线A) |
| `generate-ipd-story` | IPD 故事生成 | 用户直接触发 |
| `daedalus-knowledge` | 知识库查询 | brainstorming/design-spec 中查询产品知识 |
| `evo-knowledge-wheel` | 知识轮毂 | systematic-debugging/spec-commit/brainstorming 中搜索团队知识 |

---

## 1. cospowers-configure

### Skill 标识
- **name**: `cospowers-configure`
- **description**: 交互式配置向导，引导用户配置 cospowers 扩展点
- **SKILL.md**: 235 行

### 触发时机
用户需要自定义 cospowers 行为时显式调用——替换规范目录、模板文件、评估器 skill、KB 地址、凭据等。

### 核心逻辑

交互式向导流程（4 步）：

1. **读取当前配置**：加载 `cospowers.config.json`，展示已配置项与默认项
2. **选择配置类别**：env / kb / templates / rules / evaluators
3. **逐项配置**：每项给出推荐答案，用户提供路径/skill名后立即验证
   - 路径验证：用 Read/Glob 检查存在性
   - Skill 名验证：检查已安装列表
4. **写入变更**：merge 到 `cospowers.config.json`，展示变更摘要

### HARD GATE 约束
- Plugin Isolation 声明：`cospowers.config.json` 是唯一扩展入口
- 骨架 Skill（brainstorming、spec-commit 等）的 SOP 不可被覆盖

### 输入/输出
- **输入**：用户交互 + 当前 `cospowers.config.json`
- **输出**：更新后的 `cospowers.config.json`（立即生效，无需重启）

### 上游/下游
- **上游**：用户直接触发
- **下游**：无（配置完成后其他 Skill 读取新配置）

### 反模式/红线
- 不自动修改任何 Skill 文件
- 不允许配置指向不存在的路径或未安装的 Skill

### 关键设计决策
**为什么用交互式向导而非手动编辑 JSON？** 因为 `cospowers.config.json` 有 6 类扩展点共 20+ 字段，每个字段有验证规则。向导确保每项配置都经过验证，降低配置错误导致工作流中断的风险。

---

## 2. env-conflict-checker

### Skill 标识
- **name**: `env-conflict-checker`
- **description**: 检查当前环境是否存在与 cospowers 冲突的外部 skill 或配置指令
- **SKILL.md**: 299 行

### 触发时机
用户显式调用。触发词："检查环境冲突"、"env check"、"冲突检测"、"环境诊断"。

### 核心逻辑

**4 个 Phase 的只读诊断流程：**

**Phase 1 — 环境扫描：**
- 从 system prompt 枚举所有已安装 skill
- 带 `cospowers:` 前缀的为基线，其余为外部 skill 候选
- 同名去重：无前缀名与 `cospowers:<name>` 完全一致 → 排除
- 读取 `references/spec-domains.yaml`（9 个能力域定义）
- 读取 `references/config-files.yaml`（配置文件扫描目标）

**Phase 2 — 三级深度冲突分析（仅外部 skill）：**

| 层级 | 检查 | 结论 |
|------|------|------|
| L1 关键词匹配 | skill 名/描述 vs 能力域关键词 | 无匹配 → NO_CONFLICT |
| L2 触发条件对比 | 外部 skill 触发场景 vs cospowers 同域 skill | 场景不同 → INFO |
| L3 工作流内容对比 | 读取外部 skill 全文，检查绕过/矛盾 | 直接矛盾 → BLOCKER |

**Phase 3 — 配置文件扫描：**
检查 CLAUDE.md、AGENTS.md、settings.json 等是否包含：
- 覆盖 cospowers 优先级的指令
- 绕过工作流步骤的指令
- 禁用核心 skill 的指令

**Phase 4 — 输出报告：**
按 🔴 BLOCKER / 🟡 WARN / 🔵 INFO 分级输出，每项附具体冲突说明和可执行的处置建议。

### HARD GATE 约束
- **只读**：不自动修改任何文件、禁用任何 skill、变更任何配置
- 所有处置动作需用户明确确认

### 输入/输出
- **输入**：system prompt skill 列表 + 外部 skill 文件 + 配置文件（全部只读）
- **输出**：冲突报告（不写入文件，直接展示）

### 上游/下游
- **上游**：用户直接触发
- **下游**：无

### 关键设计决策
**为什么需要环境冲突检查？** 在企业环境中，用户可能安装了多个 Plugin，不同 Plugin 的 skill 可能在触发条件或工作流逻辑上冲突。L1/L2/L3 三级递进分析避免误报（L1 只看关键词就报警），同时确保真正的工作流矛盾被捕获（L3 读全文比对）。

---

## 3. using-spec-developer

### Skill 标识
- **name**: `using-spec-developer`
- **description**: 入口点——Skill 使用指导
- **SKILL.md**: 126 行

### 触发时机
SessionStart hook 自动注入，作为 AI 行为指南加载。

### 核心逻辑

1. **声明 Skill 优先级规则**：用户指令 > cospowers Skill > 默认系统行为
2. **提供 Skill 使用决策树**：
   - 收到用户消息 → 判断是否有 1% 可能涉及某个 Skill → 必须先调用再响应
3. **列举"合理化逃避"的红旗（Red Flags）**：
   - "这个太简单了不需要走流程" ❌
   - "用户没说要走工作流" ❌
   - "我可以直接写代码" ❌

### HARD GATE 约束
AI 在响应任何消息（包括澄清问题）之前，必须先完成 Skill 检查。

### 关键设计决策
**为什么需要这个"元 Skill"？** 因为 AI 天然倾向于"直接回答"而非"先检查有没有适用的流程"。using-spec-developer 就是给 AI 装"流程意识"，确保每次响应前先想"该不该走 Skill"。

---

## 4. session-context

### Skill 标识
- **name**: `session-context`
- **description**: 跨 compact/重启的会话状态持久化
- **SKILL.md**: 210 行

### 触发时机
- SessionStart hook（自动）
- SessionEnd hook（自动）
- context compact 事件
- 用户说"保存上下文"/"沉淀"/"checkpoint"

### 核心逻辑（盘点流程）

1. 读取 `references/agent-paths.md` 确定平台路径
2. `ls` 枚举 memory 目录 + 所有 `active-*.md`
3. 读取 `MEMORY.md` 及所有引用的记忆文件
4. 判断是否恢复旧任务：
   - 有 active-*.md 且与当前意图相关 → 恢复
   - 否则 → 新任务
5. 执行变更影响矩阵：
   - 用户纠正 → 写 feedback memory
   - 架构决策 → 写 project memory

### HARD GATE 约束
**ENFORCE-IMMEDIATE-WRITE**：关键事件发生时必须在同一回复中写入，禁止延迟：
- 用户纠正 AI → 立即写
- 任务步骤完成 → 立即写
- 架构决策 → 立即写

### 输入/输出
- **输入**：`active-*.md` + `memory/` 目录
- **输出**：更新后的 `active-<task>.md` + memory 文件

### 上游/下游
- **上游**：SessionStart/End hook
- **下游**：被 brainstorming step 1 调用

### 关键设计决策
**为什么不依赖 AI 的"记忆"？** AI 的上下文窗口有限，compact 后会丢失中间过程。session-context 把关键信息写入文件系统，下次 session 启动时自动恢复。两层知识模型（active 临时 + memory 永久）平衡了粒度和持久性。

---

## 5. brainstorming

### Skill 标识
- **name**: `brainstorming`
- **description**: "You MUST use this before any creative work" — 中央路由器
- **SKILL.md**: 333 行

### 触发时机
**所有**创意/开发工作之前强制调用——创建功能、构建组件、修改行为、排障。

### 核心逻辑（11 步流程）

| 步骤 | 内容 |
|------|------|
| 1 | **恢复会话上下文**（如有 active-*.md） |
| 2 | **探索项目上下文**：文件、文档、最近提交、知识库、已有设计文档、memory/ |
| 3 | 可选：提供可视化伴侣（浏览器内 mockup/图表） |
| 4 | **高压追问（Grill the idea）**：逐枝遍历设计决策树 |
| 5 | **评估复杂度并路由** → 分流到 4 条路线 |
| 6 | 提案 2-3 种方案（含 DFX 6 维度评估） |
| 7 | 分节展示设计，逐节获取确认 |
| 8 | 写设计文档到 specs/ |
| 9 | Spec 自检 + 子Agent 评审 |
| 10 | 用户评审确认 |
| 11 | 调用 writing-plans |

### 四种高压追问技法

| 技法 | 做什么 |
|------|--------|
| **术语挑战** | 模糊术语立即叫停，提出精确候选词 |
| **场景压测** | 构造边界场景逼出精确定义 |
| **代码交叉验证** | 先查代码确认用户陈述 |
| **ADR 三条件门控** | 难逆转 + 无上下文会困惑 + 真实取舍 → 才建 ADR |

### HARD GATE 约束
**在展示设计并获得用户批准之前，禁止任何实现、写代码、搭建项目。**

"太简单不需要设计"是反模式——简单项目用几句话的设计即可，但必须呈现并获批准。

### 输入/输出
- **输入**：用户意图 + 项目文件 + 知识库 + 已有设计文档
- **输出**：
  - 设计文档：`docs/agent-rules/specs/YYYY-MM-DD-<topic>-design.md`
  - ADR：`docs/agent-rules/specs/adr/NNNN-<slug>.md`
  - 路由决策：调用下游 Skill

### 上游/下游
- **上游**：using-spec-developer（触发检查）
- **下游**：requirement-analysis / system-requirement-analysis / systematic-debugging / writing-plans

### 关键设计决策
**为什么"高压追问"在路由之前？** 避免带着模糊需求进入下游管线。在分流之前先完成需求理解，确保后续管线拿到的是高质量输入。四种追问技法从不同维度挤压模糊地带。

---

## 6. requirement-analysis

### Skill 标识
- **name**: `requirement-analysis`
- **description**: 原始需求 → Epic/Feature/Story 结构化需求
- **SKILL.md**: 323 行

### 触发时机
brainstorming 识别为增量路线 A（用户只有口头需求或非正式 PRD）。

### 核心逻辑（14 步）

| 步骤 | 内容 |
|------|------|
| 1 | 收集背景情报（init-aireq-template.md 结构化表单） |
| 2 | 查询产品知识库（如配置了 kb-query） |
| 3 | 探索项目上下文和代码库 |
| 4 | 加载 Epic/Feature/Story 模板 |
| 5 | 阅读所有输入材料（不立即分解） |
| 6 | 逐一澄清模糊需求 |
| 7 | 确认是否有补充材料 |
| 8 | 对材料分级（权威/参考/孤立） |
| 9 | **分解为 Epic → Feature → Story 三层结构** |
| 10 | 展示分解树，获取用户确认 |
| 11 | 写需求文档 |
| 12 | 快速预检（结构完整性扫描） |
| 13 | 🚪 派发 **aireq-evaluator** 子Agent（33 条规则，≥ B） |
| 14 | 用户评审确认 |

### 输入/输出
- **输入**：用户口头需求 / 会议记录 / 非正式 PRD + 产品知识库
- **输出**：`1-ai-requirements/output/YYYY-MM-DD-<project>-requirements.md`

### 上游/下游
- **上游**：brainstorming
- **下游**：system-requirement-analysis

### 关键设计决策
**为什么先"阅读所有材料不立即分解"（Step 5）再"澄清"（Step 6）？** 先通读建立全局理解，再针对性澄清，避免在信息不完整时过早分解导致结构扭曲。"材料分级"（Step 8）确保后续分解基于可信来源。

---

## 7. system-requirement-analysis

### Skill 标识
- **name**: `system-requirement-analysis`
- **description**: AI 需求 → 系统需求（REQ-XXX + Given-When-Then）
- **SKILL.md**: 485 行

### 触发时机
两个入口：
- (A) requirement-analysis 完成后自动调用
- (B) brainstorming 识别为增量路线 B（已有结构化需求文档）时直接调用

### 核心逻辑

1. 深化 Epic/Feature/Story 或结构化需求为正式系统需求
2. 为每个功能点生成 `REQ-XXX` 编号
3. 使用 **Given-When-Then** 格式覆盖 **5 种场景类型**：
   - 正常场景（Happy Path）
   - 边界场景（Boundary）
   - 异常场景（Error/Exception）
   - 性能场景（Performance）
   - 安全场景（Security）
4. 产出设计任务书（各 REQ 分配到子系统负责人）

### 两级 Review 门控

| 级别 | 执行者 | 检查内容 | 阻断条件 |
|------|--------|---------|---------|
| 第一级（轻量） | system-requirement-reviewer 子Agent | 缺失章节、REQ 未覆盖、DFX 空、数值矛盾 | 任何阻断级问题 → 修复 |
| 第二级（质量 Gate） | 🚪 **sysreq-evaluator** | 75 条规则 + 3 红线 | 评分 < B → 修复重评 |

### 输入/输出
- **输入**：需求文档（来自 requirement-analysis 或用户提供）
- **输出**：`2-system-requirements/output/YYYY-MM-DD-<project>/`（ch01~ch09 多章节文件）

### 上游/下游
- **上游**：brainstorming（路线B）或 requirement-analysis（路线A）
- **下游**：design-spec

### 关键设计决策
**为什么要求 5 种场景类型？** 大多数需求文档只描述正常路径，边界和异常场景在测试阶段才发现，导致返工。强制 5 种场景类型确保在设计前就识别所有边界和异常。

---

## 8. generate-ipd-story

### Skill 标识
- **name**: `generate-ipd-story`
- **description**: 基于 IPD 流程生成用户故事
- **SKILL.md**: 130 行

### 触发时机
用户直接触发，通常在需求分析阶段辅助生成 IPD 格式的用户故事。

### 核心逻辑
基于 IPD（Integrated Product Development）流程框架，从原始需求生成符合 IPD 规范的用户故事。

### 输入/输出
- **输入**：用户需求描述
- **输出**：IPD 格式的用户故事文档

### 上游/下游
- **上游**：用户直接触发
- **下游**：无（可与 requirement-analysis 配合使用）

### 关键设计决策
这是一个**辅助工具型 Skill**，不参与主工作流管线，但为采用 IPD 流程的团队提供格式化支持。

---

## 9. daedalus-knowledge

### Skill 标识
- **name**: `daedalus-knowledge`
- **description**: 通用知识库查询（通过 Daedalus 平台）
- **SKILL.md**: 220 行

### 触发时机
- brainstorming（探索项目上下文时）
- design-spec（查询架构指南和团队标准）

### 核心逻辑

1. 读取 `cospowers.config.json` 获取 `DAEDALUS_URL` 和 `DAEDALUS_API_KEY`
2. 构造查询请求（产品标识 + 查询关键词）
3. 发送 REST API 请求到 Daedalus 平台
4. 解析返回的结构化知识（模块信息、技术栈、业务描述）
5. 将查询结果注入当前上下文

### 降级策略
- `DAEDALUS_URL` 未配置 → 跳过远程查询
- API 不可达 → 跳过，不阻断流程
- `DAEDALUS_API_KEY` 未设置 → 请求不携带鉴权头

### 输入/输出
- **输入**：查询关键词 + 产品标识
- **输出**：结构化知识条目（注入 AI 上下文）

### 上游/下游
- **上游**：brainstorming、design-spec
- **下游**：无

### 关键设计决策
**为什么需要独立的知识查询 Skill？** cospowers 的需求分析和设计阶段需要大量产品领域知识。daedalus-knowledge 封装了知识库查询的细节，使其他 Skill 只需调用即可获取产品知识，无需关心 API 细节。

---

## 10. evo-knowledge-wheel

### Skill 标识
- **name**: `evo-knowledge-wheel`
- **description**: 团队知识轮毂——搜索已有方案，贡献新方案
- **SKILL.md**: 541 行（最复杂的辅助 Skill 之一）

### 触发时机
- systematic-debugging Step 0（排障前先搜已知解）
- spec-commit（知识合规分析）
- brainstorming（探索阶段搜索团队知识）

### 核心逻辑（双模式）

**远程模式**（`SPEC_DEVELOPER_SERVER_URL` 已配置）：

```
1. 优先搜索本地知识库（doc/kb/ → agent-rules/kb/ → Skills）
2. 读取节点档案（~/.claude/.evo_node_profile.json）
3. 提取中文搜索关键词（强制中文，禁止翻译为英文）
4. 搜索远程 Hub：Capsule → Recipe → Gene → 无匹配
5. 按结果类型处理：
   - Capsule（封装方案）→ 直接应用
   - Recipe（步骤配方）→ 执行步骤
   - Gene（基因/模式）→ 基于模式生成实现
6. 记录消费事件（更新节点进化状态）
```

**本地降级模式**（无 `SPEC_DEVELOPER_SERVER_URL`）：
- 搜索 `memory/kb/` 目录下的本地知识文件
- 知识贡献写入 `memory/kb/<topic-slug>.md` + 更新 `INDEX.md`

### 知识贡献规则

**不是所有解决方案都值得贡献**，仅在同时满足以下条件时才贡献：
1. 问题属于 Bug / 配置陷阱 / 框架未文档化用法
2. 解决过程需要用户多次指导或 AI 多次失败

### 输入/输出
- **输入**：问题关键词 / 问题描述
- **输出**：匹配的知识条目（Capsule/Recipe/Gene）

### 上游/下游
- **上游**：systematic-debugging、spec-commit、brainstorming
- **下游**：无

### 关键设计决策
**为什么强制中文搜索关键词？** cospowers 的主要用户是中文开发团队，团队知识库中的 Capsule/Recipe 用中文描述。如果 AI 自动翻译为英文搜索，会导致命中率骤降。

**为什么限制贡献条件？** 避免知识库被大量低价值条目淹没。只有"AI 多次失败后才找到解"的方案才有沉淀价值——这意味着该问题对 AI 来说不trivial，未来遇到时可能再次卡住。
