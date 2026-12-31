# 工作流速查

## 路线决策树

所有请求从 `brainstorming` Skill 进入，按以下逻辑自动分流：

```
你的需求是什么？
│
├── "我要做一个新东西"
│   └── 是绿地项目 / 原型 / 独立服务 / 模块 < 3 个？
│       ├── 是 → 🔵 创新路线
│       └── 否 → 进入增量判断 ↓
│
├── "我要在现有系统上加功能"
│   └── 你有书面的需求文档吗？
│       ├── 没有（只有口头需求 / 会议记录 / 粗略 PRD）→ 🟢 增量路线 A
│       └── 有（有编号章节 / 功能分类 / 验收条件）→ 🟡 增量路线 B
│
└── "我要修一个 Bug"
    └── 🔴 排障路线
```

> 💡 你不需要手动选择路线。只需告诉 AI 你的需求，`brainstorming` 会自动判断并分流。

---

## 四条路线流程图

### 🔵 创新路线

适用于：新项目、原型、独立服务

```
brainstorming（11 步完整流程）
  │ 恢复上下文 → 探索项目 → 高压追问 → 评估复杂度
  │ 提案方案 → 展示设计 → 写设计文档
  │ Spec 自检 → 子Agent 评审 → 用户确认
  ▼
writing-plans
  │ 分析代码库风格 → Skill Discovery → 生成计划文件
  ▼
[选择执行方式]
  ├── subagent-driven-development（推荐：每任务独立 Agent）
  └── executing-plans（内联：当前会话顺序执行）
  ▼
质量守卫层（每任务循环）
  ├── TDD（RED → GREEN → REFACTOR）
  ├── 验证（测试全部通过）
  ├── 合规检查（规范 + Lint）
  └── 代码评审（独立子Agent）
  ▼
spec-commit（14 段结构化提交）
```

### 🟢 增量路线 A（无需求文档）

适用于：企业级多服务项目，只有口头需求

```
brainstorming → requirement-analysis（14 步）
  │ 收集背景 → 查知识库 → 探索代码 → 澄清 → 分级
  │ 分解为 Epic → Feature → Story
  │ 写需求文档 → 预检 → 🚪 aireq-evaluator（≥ B）
  │ 用户确认
  ▼
system-requirement-analysis
  │ 深化为系统需求（每个 REQ + Given-When-Then）
  │ 🚪 sysreq-evaluator（75 条规则，≥ B）
  ▼
design-spec（两阶段）
  │ 系统级设计文档（7 个子文档）→ OpenAPI Spec
  │ 🚪 sysdesign-evaluator（≥ B）
  ▼
subsystem-design-spec（每个子系统）
  │ 职责边界 / 接口 / 时序图 / SQL DDL / 异常矩阵 / DFX
  │ 🚪 subsystem-evaluator（≥ B）
  │ 🚪 doc-quality-evaluator（最后一个子系统触发）
  ▼
writing-plans → [执行] → 质量守卫层 → spec-commit
```

### 🟡 增量路线 B（已有需求文档）

适用于：产品团队已产出结构化需求文档

```
brainstorming → system-requirement-analysis
  │（跳过 requirement-analysis，直接从系统需求开始）
  │ 🚪 sysreq-evaluator
  ▼
design-spec → 🚪 sysdesign-evaluator
  ▼
subsystem-design-spec → 🚪 subsystem-evaluator → 🚪 doc-quality-evaluator
  ▼
writing-plans → [执行] → 质量守卫层 → spec-commit
```

### 🔴 排障路线

适用于：Bug 修复、测试失败、异常行为

```
brainstorming → systematic-debugging
  │
  │ Step 0: 搜索知识库 → 有已知解？→ 直接应用，结束
  │
  │ Phase 1（只读）: 5W1H 信息收集
  │ Phase 2（只读）: 假设生成与排序
  │ Phase 3（只读）: 逐假设验证
  │ Phase 4: 根因确认 → 实施修复
  │
  │ ⚠️ 铁律：找到根因前禁止修改任何代码
  ▼
TDD（为 Bug 编写回归测试）
  ▼
verification-before-completion（提供修复实证）
  ▼
spec-commit（[FIX] 类型）
  ▼
（可选）evo-knowledge-wheel（贡献到知识库）
```

---

## 路线对照速查表

| 维度 | 🔵 创新 | 🟢 增量 A | 🟡 增量 B | 🔴 排障 |
|------|---------|----------|----------|---------|
| **触发条件** | 绿地 / 原型 / 单服务 | 多服务，无需求文档 | 已有结构化需求 | Bug / 测试失败 |
| **入口 Skill** | brainstorming（全流程） | brainstorming → requirement-analysis | brainstorming → system-requirement-analysis | brainstorming → systematic-debugging |
| **需求分析** | — | ✅ requirement-analysis | — | — |
| **系统需求** | — | ✅ system-requirement-analysis | ✅ system-requirement-analysis | — |
| **系统设计** | brainstorming 内完成 | ✅ design-spec | ✅ design-spec | — |
| **子系统设计** | — | ✅ subsystem-design-spec | ✅ subsystem-design-spec | — |
| **evaluator 门控** | 0 道 | 5 道 | 4 道 | 0 道 |
| **设计产出** | micro-design | 完整需求+设计链 | 完整需求+设计链 | 无 |
| **知识库搜索** | 可选 | ✅ | ✅ | ✅（强制 Step 0） |
| **知识贡献** | 可选 | 可选 | 可选 | ✅ 建议 |
| **提交标签** | [AI-COMMIT] | [AI-COMMIT] | [AI-COMMIT] | [FIX] |
| **典型时长** | 快（1-2 轮会话） | 慢（多轮，需文档交付） | 中（跳过需求分析） | 视 Bug 复杂度 |

---

## 常用操作速查

### 如何跳过某一步？

| 你想跳过的 | 方法 |
|-----------|------|
| 质量门控（evaluator） | `cospowers.config.json` 中 `evaluators.xxx` 设为 `false` |
| 知识库查询 | 不配置 `env.SPEC_DEVELOPER_SERVER_URL`，自动降级为跳过 |
| GitLab MR | 不配置 `env.GITLAB_TOKEN`，自动跳过 MR 创建 |
| 代码评审 | 目前不可单独跳过，是质量守卫层的标准环节 |

### 如何回退？

| 场景 | 方法 |
|------|------|
| brainstorming 方案不满意 | 直接告诉 AI "换一个方案"，重新走 Step 6 |
| 需求文档被 evaluator 打回 | AI 自动修复并重新提交，你也可以手动指出问题 |
| 代码实现不满意 | 在质量守卫层的评审环节指出问题，AI 会重新实现 |
| 想换执行方式 | 在 writing-plans 阶段选择：subagent-driven 或 inline |
| 整个任务想重来 | 告诉 AI "重新开始"，删除 `active-*.md` 文件 |

### 如何手动触发？

| 你想做的 | 在 Claude Code 中输入 |
|---------|---------------------|
| 配置 cospowers | `/cospowers-configure` |
| 检查环境冲突 | `/env-conflict-checker` |
| 开始一个新需求 | 直接描述你的需求，AI 自动进入 brainstorming |
| 排查 Bug | 描述 Bug 现象，AI 自动进入排障路线 |
| 生成 IPD 故事 | `/generate-ipd-story` |
| 构建 MCP 服务 | `/mcp-builder` |
| 查看会话状态 | AI 自动在 session 启动时展示活跃任务 |

### 如何查看当前进度？

cospowers 自动维护任务进度文件：

```
docs/agent-rules/cospowers/output/active-<task>.md
```

你可以随时让 AI "展示当前进度"，它会读取这些文件并汇报。

---

## 产出物一览

| 路线 | 主要产出文件 |
|------|------------|
| 🔵 创新 | `docs/agent-rules/specs/YYYY-MM-DD-<topic>-design.md` + `plans/*.md` + git commit |
| 🟢 增量 A | `1-ai-requirements/output/*.md` → `2-system-requirements/output/*/` → `3-system-design/output/*/` → `4-subsystem-design/output/*/` → `plans/*/` + git commit |
| 🟡 增量 B | 同增量 A，但跳过第 1 步 |
| 🔴 排障 | 回归测试 + git commit（[FIX] 标签）+ 可选知识库条目 |
