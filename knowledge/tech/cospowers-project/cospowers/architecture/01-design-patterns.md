# cospowers 核心设计模式

> **版本：** 2026-05-18 | 来源：cospowers v0.1.7 架构设计文档

---

## 模式总览

| # | 模式名称 | 定义 | 核心体现 |
|---|---------|------|---------|
| 1 | 中央路由器模式 | 单一入口节点评估输入，按条件分发到不同处理管线 | brainstorming |
| 2 | 质量门控层模式 | 每个文档产出后嵌入两级评审，不合格则阻断 | 5 个 evaluator |
| 3 | 子 Agent 调度模式 | 每个任务派发独立上下文隔离的子 Agent，orchestrator 精确构造输入 | subagent-driven-development |
| 4 | 会话持久化模式 | 即时写入 + Hook 读写双机制，跨 session 保持状态 | session-context |
| 5 | 知识合规缓存链 | 检查结果写入缓存文件，下游 Skill 直接读取避免重复 | compliance-cache.json |
| 6 | 规范内建模式（Spec-First） | 规范编码为 HARD GATE，违规即阻断，而非警告 | spec-commit, code-compliance-check |
| 7 | Skill 即代码模式（Skill-as-Code） | Skill 是可版本控制、可评审的流程规约，而非提示词 | 全部 SKILL.md |
| 8 | 插件隔离模式（Plugin Isolation） | 骨架不可改，扩展只通过 config 叶子节点注入 | cospowers.config.json |

---

## 模式 1：中央路由器模式

### 定义

所有用户请求通过单一入口节点进入，该节点评估请求特征后，按预设条件分发到不同的处理管线。分发后入口节点不再参与后续流程。

### cospowers 中的体现

**`brainstorming` Skill 是整个系统的唯一入口路由器。**

```
用户意图 → brainstorming（11步流程）
                │
                ├── 评估项目类型（Step 5）
                │
                ├── 🔵 创新路线 → writing-plans（继续 Step 6-11）
                ├── 🟢 增量路线A → requirement-analysis（停止）
                ├── 🟡 增量路线B → system-requirement-analysis（停止）
                └── 🔴 排障路线 → systematic-debugging（停止）
```

### 路由判断逻辑

1. **创新应用**：绿地项目、原型、独立服务、模块 < 3 个
2. **增量项目 A**：企业级多服务项目，用户只有口头需求或非正式 PRD
3. **增量项目 B**：产品团队已产出结构化需求文档（含编号章节、功能分类、验收标准等至少2项）
4. **排障**：Bug 报告、测试失败、异常行为

### 设计动机

- **避免 AI 猜测**：不靠 AI 自由发挥判断走哪条路，而是用明确的结构化条件
- **统一入口**：所有 Skill 调用有且仅有一个入口，便于追踪和审计
- **高压追问在路由前**：在分流之前先完成需求理解（grill the idea），确保后续管线拿到的是高质量输入

### 关键约束

- `HARD GATE`：在展示设计并获得用户批准之前，禁止进行任何实现、写代码、搭建项目
- 路由是**单向**的：分流后不再回到 brainstorming

---

## 模式 2：质量门控层模式

### 定义

在工作流的每个文档产出步骤后，嵌入两级评审机制。第一级是轻量快速检查（子 Agent），第二级是全量规则扫描（evaluator）。不合格的产出不能流入下一步。

### cospowers 中的体现

每个关键文档产出步骤后都有内嵌的门控：

```
文档产出 → 第一级（轻量子Agent review）→ 第二级（evaluator 评分 ≥ B = 80）
                │                              │
                │ 阻断级缺陷修复                  │ 全量规则扫描
                ↓                              ↓
               通过                      评分 < B → 返工重评
```

### 五道门控详情

| 门控 | 触发位置 | 规则数 | 评分维度 | 红线数 |
|------|---------|-------|---------|-------|
| `aireq-evaluator` | requirement-analysis step 13 | 33条（REQ-AI-01~33） | 结构完整性、用户故事质量、AC质量、AIN质量、QS基线 | 4条 |
| `sysreq-evaluator` | system-requirement-analysis step 4.2 | 75条 | REQ-01~38 + AIN-01~16 + FN-01~04 + IA-01~05 + SUP-01~09 | 3条 |
| `sysdesign-evaluator` | design-spec step 12 | M1-M6 + 12 SYS- | 技术可行性30% + 需求完整性25% + 可测试性20% + 规范符合性15% + 架构合理性10% | 3条 |
| `subsystem-evaluator` | subsystem-design-spec step 6 | M1/M4/M5/M6 + 9 SUB- + FMEA | 技术可行性35% + 可测试性25% + 需求完整性20% + 规范符合性15% + 架构合理性5% | 3条 |
| `doc-quality-evaluator` | subsystem-design-spec 最后子系统 | 5类跨文档检查 | pass/fail | — |

### 设计动机

- **AI 生成内容需要校验**：AI 生成的需求/设计文档可能存在占位符、矛盾、遗漏，需要自动化检查
- **两级各有侧重**：第一级快速扫阻断问题（子Agent，低延迟），第二级全量扫描（evaluator，高覆盖）
- **红线机制**：某些致命问题（如安全空白、章节缺失）直接一票否决，不看总分

### 可替换/可禁用

每道门控可通过 `cospowers.config.json → evaluators.*` 替换为部门自定义评估器，或设为 `false` 禁用。

---

## 模式 3：子 Agent 调度模式

### 定义

将复杂任务拆分为独立子任务，每个子任务派发一个全新的、上下文隔离的子 Agent 执行。Orchestrator 负责精确构造子 Agent 所需的所有信息。

### cospowers 中的体现

**`subagent-driven-development` Skill 是推荐执行方式。**

```
Orchestrator（主 Agent）
    │
    │ 读取计划 → 为每个任务构造完整上下文
    │
    ├── 派发 implementer 子Agent → 代码实现
    │       ↓
    ├── Gate 1: 派发 spec-reviewer 子Agent → 规格合规（最多 3 轮）
    │       ↓
    ├── Gate 2: 派发 code-quality-reviewer 子Agent → 代码质量（最多 3 轮）
    │       ↓
    ├── verification-before-completion → 证据验证
    │       ↓
    └── 标记完成 → 下一个任务
```

### 子 Agent 上下文构造原则

子 Agent **没有**当前 session 的历史上下文，orchestrator 必须：
1. 提供完整的任务描述（来自计划文件）
2. 提供代码规范约定（计划 header 的 Conventions）
3. 提供相关的设计文档引用
4. 提供明确的完成标准

### 使用的子 Agent 提示词

| 子 Agent | 提示词文件 | 用途 |
|---------|-----------|------|
| implementer | `agents/implementer-prompt.md` | 代码实现 |
| spec-reviewer | `agents/spec-reviewer-prompt.md` | 规格合规审查 |
| code-quality-reviewer | `agents/code-quality-reviewer-prompt.md` | 代码质量审查 |
| final-code-reviewer | `agents/final-code-reviewer-prompt.md` | 全量 diff 评审 |

### 设计动机

- **上下文隔离**：每个任务从干净状态开始，避免前序任务的错误或偏见累积
- **并行潜力**：独立子任务理论上可并行执行
- **双重门控**：实现者和评审者是不同的 Agent，天然形成交叉验证

---

## 模式 4：会话持久化模式

### 定义

通过即时写入 + Hook 触发读取的双机制，将 AI 的短期上下文转化为可跨 session 恢复的持久化状态。

### cospowers 中的体现

**`session-context` Skill 管理跨会话状态。**

```
两层知识模型：
├── active-<task>.md    → 临时（任务进行中）
│   包含：任务进度、架构决策、术语定义、待办事项
│   生命周期：任务开始创建 → 任务完成删除
│
└── memory/             → 永久（跨任务积累）
    ├── feedback/       → 用户纠正和偏好
    ├── project/        → 架构决策和技术背景
    ├── user/           → 用户工作习惯
    └── reference/      → 常用参考资料
```

### ENFORCE-IMMEDIATE-WRITE 机制

关键事件发生时，**必须在同一回复中写入**，禁止延迟：

| 事件类型 | 写入什么 | 写到哪里 |
|---------|---------|---------|
| 用户纠正 AI | 纠正内容和正确做法 | memory/feedback/ |
| 架构决策 | 决策内容、理由、备选方案 | memory/project/ |
| 任务步骤完成 | 当前进度、下一步 | active-<task>.md |
| 术语确定 | 术语及精确定义 | active-<task>.md |

### 恢复流程

```
SessionStart hook 触发
    ↓
session-context Skill 加载
    ↓
ls 枚举所有 active-*.md + memory/ 文件
    ↓
判断：有活跃任务？
    ├── 是 → 展示任务状态 → 用户选择恢复或新建
    └── 否 → 直接开始新任务
```

### 设计动机

- **AI 上下文窗口有限**：compact 后丢失中间过程，需要外部存储
- **多 session 协作**：大型任务跨多个 session 完成，状态不能丢
- **用户纠正不能忘**：AI 犯过的错误必须在后续 session 中避免

---

## 模式 5：知识合规缓存链

### 定义

检查结果写入中间缓存文件，下游消费者根据缓存状态决定是复用还是重新检查，避免同一份内容被重复扫描。

### cospowers 中的体现

```
code-compliance-check（执行阶段）
    │
    │ 1. KB 语义规范检查（逐文档派发子Agent）
    │ 2. Lint 自动修复
    │ 3. 检查结果写入
    ↓
compliance-cache.json
    │ 内容：已检查的文件列表、规范ID、结果、时间戳
    │ 条件：HEAD 未变 && < 24h → 缓存有效
    ↓
spec-commit Step 0（提交阶段）
    │
    │ 读取缓存
    ├── 缓存有效 → 跳过已检查文档，仅检查新增/变更
    └── 缓存无效 → 全量重新检查
```

### 设计动机

- **性能**：同一个 commit 可能触发多次检查（每任务一次 + 提交时一次），缓存避免重复
- **一致性**：检查结果标准化存储，多个 Skill 读同一份数据
- **24h 过期**：防止过时的检查结果放过新增的违规

---

## 模式 6：规范内建模式（Spec-First）

### 定义

将编码规范、提交格式、分支命名等规则编码为 HARD GATE，违规直接阻断流程，而非产生可忽略的警告。

### cospowers 中的体现

**`spec-commit` Skill 最典型——1161 行，其中大量是 HARD GATE 和保护措施。**

```
保护措施清单：
├── 禁止 git push origin main/master/develop
├── 禁止 --force 推送
├── 禁止 git add -A（必须逐文件暂存）
├── 禁止自动 push（须用户确认）
├── 保护分支检测（main/master/develop/release/*/m-feature-*）
├── 敏感文件排除（.env、*.key、*.pem 等）
├── agent-rules/ 目录排除（不提交工作流文件）
└── 14 段 commit message 模板（强制结构化）
```

### 14 段 Commit Message 结构

1. AI 标签（如 `[AI-COMMIT]`）
2. 标题（50 字符内）
3. 空行
4. 问题描述
5. 改动思路
6. 影响分析
7. 测试内容
8. 知识合规报告
9. 文件清单
10. 变更类型标签
11. 关联需求/Issue
12. 审核状态
13. 时间统计（TIME-STATS）
14. 签名

### 设计动机

- **规范执行靠强制，不靠自觉**：AI 每次提交都按统一格式，与人类开发者标准一致
- **知识合规可追溯**：commit message 中必须包含"涉及 N 篇规范文档，检查 M 条规则，通过 X / 未涉及 Y / 违规 Z"
- **AI 标签**：明确标识哪些 commit 是 AI 生成的，便于审计

---

## 模式 7：Skill 即代码模式（Skill-as-Code）

### 定义

每个 Skill 是一份 `SKILL.md` 文件，用结构化的 YAML frontmatter + Markdown body 定义行为。Skill 不是提示词模板，而是可被版本控制、可演进、可评审的流程规约。

### cospowers 中的体现

每个 SKILL.md 包含以下结构化元素：

```markdown
---
name: skill-name
description: "..."
---

# Skill Title

**Skill 标识**: `skill-name`

## Checklist / Process Flow
（有序步骤列表，每步明确做什么）

## HARD-GATE
（硬性约束，违反即阻断）

## Anti-Patterns / Red Flags
（明确禁止的行为，以及 AI 常见的"合理化逃避"模式）

## 上游/下游
（调用谁、被谁调用）
```

### 设计动机

- **可审计**：Skill 变更走 git commit，可追溯
- **可复现**：同一 Skill 在不同 session 产生一致的行为
- **可组合**：Skill 通过名称互相引用，形成调用链
- **可扩展**：新 Skill 只需创建目录 + SKILL.md

---

## 模式 8：插件隔离模式（Plugin Isolation）

### 定义

核心骨架不可修改，扩展只通过预定义的配置叶子节点注入。这保证了跨团队工作流的一致性，同时允许各部门叠加专属能力。

### cospowers 中的体现

```
cospowers.config.json（唯一扩展入口）
├── env.*          → 服务端点与凭据
├── kb.*           → 知识库 skill 名 / 本地路径
├── templates.*    → 文档模板路径（6 种）
├── rules.*        → 规范目录路径（3 类）
└── evaluators.*   → 质量门控 skill 名（5 个，false=禁用）
```

**能做的：**
- 替换文档模板（追加部门章节）
- 替换编码规范目录
- 替换/禁用质量评估器
- 接入部门知识库
- 构建部门专属流程 Skill（协同调用）

**不能做的：**
- 替换 brainstorming、spec-commit 等骨架 Skill
- 向 cospowers Skill 文件中直接添加内容
- 在 CLAUDE.md 中覆盖 cospowers 流程
- 注入 Hook 拦截 cospowers Skill 执行

### 设计动机

- **跨团队一致性**：所有部门共享同一套核心工作流，输出物格式统一
- **独立演进**：cospowers 升级不影响部门扩展，部门扩展不破坏核心
- **可审计**：通过 config.json 可精确知道每个项目使用了哪些扩展
