# cospowers 场景 Playbook

> 8 个常见场景的完整操作手册，每个场景包含触发词、路线选择、关键步骤和注意事项。

---

## 场景 1：新项目从零开始（创新路线 🔵）

### 适用情况
- 个人项目或小团队项目
- 功能不复杂，不需要完整的增量流程
- 从一个想法或简单描述开始

### 触发词
```
我想做一个 XXX
帮我从零开始构建 YYY
我有一个想法，想快速验证
```

### 路由
brainstorming → 🔵 创新路线

### 关键步骤

| 步骤 | Skill | 你要做什么 |
|------|-------|-----------|
| 1. 需求澄清 | brainstorming | 回答 AI 的高压追问（触发方式、边界场景、约束条件） |
| 2. 方案选择 | brainstorming | 从 2-3 种方案中选择，确认 DFX 维度可接受 |
| 3. 设计文档 | brainstorming | 审阅 AI 产出的简要设计文档，确认或调整 |
| 4. 实施计划 | writing-plans | 选择执行方式（子Agent 推荐 / 内联） |
| 5. 执行 | subagent-driven-development | 等待执行完成，关注中间报告 |
| 6. 提交 | spec-commit | 确认 commit message，决定是否推送/创建 MR |

### 注意事项

- ⚠️ **不要跳过 brainstorming**："太简单不需要设计"是 cospowers 的反模式。简单项目几句话的设计就行，但必须呈现并获批准
- 💡 创新路线跳过了需求分析和系统设计阶段，直接从设计到执行
- 💡 如果 brainstorming 评估后发现项目复杂度超预期，AI 会建议切换到增量路线

---

## 场景 2：接口头需求做增量开发（增量路线 A 🟢）

### 适用情况
- 你有一个口头需求、会议记录或非正式文档
- 项目已存在，需要增加新功能/模块
- 需要完整的工程流程保障质量

### 触发词
```
我们需要加一个 XXX 功能
这个迭代要做 YYY，需求是这样的...
根据会议记录，实现 ZZZ
```

### 路由
brainstorming → 🟢 增量路线 A → requirement-analysis → system-requirement-analysis → design-spec → subsystem-design-spec → writing-plans → 执行

### 关键步骤

| 步骤 | Skill | 你要做什么 |
|------|-------|-----------|
| 1. 需求澄清 | brainstorming + requirement-analysis | 提供背景信息、补充材料、确认 Epic/Feature/Story 分解 |
| 2. 需求文档 | requirement-analysis | 审阅产出的需求文档 |
| 3. 需求评估 | 🚪 aireq-evaluator | 等待评估结果（≥ B 通过） |
| 4. 系统需求 | system-requirement-analysis | 确认 REQ-XXX 编号和 Given-When-Then 场景 |
| 5. 系统需求评估 | 🚪 sysreq-evaluator | 等待评估结果（≥ B 通过） |
| 6. 系统设计 | design-spec | 提供现有架构信息，确认系统架构图 |
| 7. 系统设计评估 | 🚪 sysdesign-evaluator | 等待评估结果（≥ B 通过） |
| 8. 子系统设计 | subsystem-design-spec | 每个子系统负责人分别操作（可能需要多次） |
| 9. 跨文档检查 | 🚪 doc-quality-evaluator | 等待一致性检查通过 |
| 10. 实施与提交 | writing-plans → 执行 → spec-commit | 同场景 1 的步骤 4-6 |

### 注意事项

- ⚠️ **增量路线 A 是最完整的流程**，包含所有质量门控。适合团队协作的重要功能
- ⚠️ 每个评估器评分 < B 会阻断流程，必须修复后重评
- 💡 requirement-analysis 的 Step 6（逐一澄清）很重要，不要急着让 AI 分解需求
- 💡 子系统设计是每个子系统独立调用的，不同负责人可以按自己的节奏完成
- 💡 最后一个子系统设计完成后才触发跨文档一致性检查

---

## 场景 3：有 PRD 要做开发（增量路线 B 🟡）

### 适用情况
- 你已经有一份结构化的 PRD 或需求文档
- 不需要再做需求分析，直接从系统需求开始

### 触发词
```
这份 PRD 要做开发
需求文档已经写好了，开始做设计
根据这个需求文档实现功能
```

### 路由
brainstorming → 🟡 增量路线 B → system-requirement-analysis → design-spec → ...

### 关键步骤

| 步骤 | Skill | 你要做什么 |
|------|-------|-----------|
| 1. 需求理解 | brainstorming | 提供需求文档，回答 AI 的澄清问题 |
| 2. 系统需求细化 | system-requirement-analysis | 确认 REQ-XXX 和 Given-When-Then 场景 |
| 3. 后续流程 | 同场景 2 的步骤 5-10 | — |

### 与路线 A 的区别

| 维度 | 增量路线 A | 增量路线 B |
|------|-----------|-----------|
| 起点 | 口头需求 | 结构化 PRD |
| requirement-analysis | ✅ 走 | ❌ 跳过 |
| system-requirement-analysis | ✅ 走 | ✅ 走 |
| 质量门控数量 | 5 个 | 4 个（少一个 aireq-evaluator） |
| 总时长 | 更长 | 相对较短 |

### 注意事项

- 💡 PRD 质量直接影响后续流程。如果 PRD 本身很模糊，AI 可能建议先走路线 A 补全需求
- 💡 即使跳过了 requirement-analysis，brainstorming 的高压追问仍然会执行

---

## 场景 4：Bug 修复（排障路线 🔴）

### 适用情况
- 线上故障、测试发现的 Bug
- 需要先定位根因再修复

### 触发词
```
有个 Bug：XXX 不工作了
线上出了个问题
这个功能异常，帮我排查
Y 报错了
```

### 路由
brainstorming → 🔴 排障路线 → systematic-debugging → TDD → verification → spec-commit

### 关键步骤

| 步骤 | Skill | 你要做什么 |
|------|-------|-----------|
| 1. 症状描述 | brainstorming | 描述现象（发生了什么、何时发生、影响范围） |
| 2. 知识库搜索 | systematic-debugging (Step 0) | AI 自动搜索已知解（如有则直接应用） |
| 3. 信息收集 | systematic-debugging (Phase 1) | 提供日志、错误信息、复现步骤 |
| 4. 假设验证 | systematic-debugging (Phase 2-3) | 确认或否认 AI 的假设，提供补充信息 |
| 5. 根因确认 | systematic-debugging (Phase 4) | 确认 AI 找到的根因 |
| 6. 修复实施 | test-driven-development | AI 先写回归测试（RED），再实现修复（GREEN） |
| 7. 验证 & 提交 | verification → spec-commit | 确认测试通过，提交 |

### 注意事项

- ⚠️ **Phase 1-3 严格只读**——AI 在找到根因前不会修改任何代码。不要催促 AI "先修了再说"
- 💡 提供尽可能多的上下文：日志、报错截图、复现步骤、环境信息
- 💡 如果 AI 的假设看起来不对，直接说"不是这个原因"并提供你的判断
- 💡 Bug 修复会写回归测试，确保这个 Bug 不会再发生
- 💡 如果 AI 在 Step 0 就找到了已知解，会直接跳到修复阶段

---

## 场景 5：代码评审

### 适用情况
- 审查已有代码（自己或他人的）
- PR 评审
- 代码质量改进

### 触发词
```
帮我 review 一下这段代码
审查一下最近的变更
看看这个文件有什么问题
```

### 关键步骤

| 步骤 | Skill | 你要做什么 |
|------|-------|-----------|
| 1. 指定范围 | requesting-code-review | 指定要审查的文件或 git diff 范围 |
| 2. 独立评审 | requesting-code-review（子Agent） | AI 派发独立的 code-reviewer 子Agent |
| 3. 查看报告 | — | 审阅评审报告（PASS/FAIL + 具体问题列表） |
| 4. 决定行动 | — | 根据报告决定是否修复 |

### 注意事项

- 💡 评审由独立的子Agent 完成，不是实现者自审，更容易发现盲点
- 💡 评审覆盖 5 个维度：代码结构、测试质量、场景覆盖、容错设计、DFX
- 💡 如果是 reviewing 他人的 PR，可以直接把 diff 范围给 AI

---

## 场景 6：部门接入 cospowers

### 适用情况
- 团队/部门首次使用 cospowers
- 需要定制化配置以匹配部门规范

### 触发词
```
我们部门要用 cospowers
帮我配置 cospowers
检查一下环境有没有冲突
```

### 接入步骤

#### 1. 环境检查

> **你**：检查环境冲突

AI 运行 `env-conflict-checker`，产出冲突报告：
- 🔴 BLOCKER：必须处理
- 🟡 WARN：建议处理
- 🔵 INFO：无害共存

#### 2. 配置定制

> **你**：配置 cospowers

通过 `cospowers-configure` 向导逐步配置：

| 配置类别 | 配置内容 | 何时需要 |
|---------|---------|---------|
| env | 项目路径、Git 仓库 | 首次必配 |
| kb | Daedalus 知识库 URL + API Key | 有知识库时 |
| templates | 自定义模板目录路径 | 需要定制模板时 |
| rules | 自定义规范目录路径 | 有部门编码规范时 |
| evaluators | 替换/禁用评估器 | 有自己的质量标准时 |

#### 3. 团队规范接入

如果部门有自己的编码规范，可以：
1. 将规范文档放入 `rules/` 对应目录
2. 在 `cospowers.config.json` 中指定自定义规范目录
3. `code-compliance-check` 和各评估器会自动加载

#### 4. 知识库接入

如果部门有 Daedalus 知识库或 evo-knowledge-wheel：
1. 配置 `DAEDALUS_URL` + `DAEDALUS_API_KEY`
2. 配置 `SPEC_DEVELOPER_SERVER_URL`
3. brainstorming 和 design-spec 会自动查询产品知识

### 注意事项

- 💡 先跑一次 `env-conflict-checker` 确保环境干净
- 💡 配置是渐进式的——可以先用默认值，后续逐步接入
- 💡 `cospowers.config.json` 是唯一扩展入口，不修改 Skill 文件本身
- 💡 所有配置立即生效，无需重启

---

## 场景 7：编写自定义 Skill

### 适用情况
- 部门需要特定的 Skill（如特定框架的代码生成）
- 扩展 cospowers 工作流

### 触发词
```
帮我写一个新的 Skill
我想创建一个 YYY 的 Skill
如何编写自定义 Skill
```

### 关键步骤

| 步骤 | 说明 |
|------|------|
| 1. 调用 writing-skills | 获取 Skill 编写指南和最佳实践 |
| 2. 编写 SKILL.md | 按规范格式：标识/触发时机/核心逻辑/HARD GATE/输入输出 |
| 3. 测试 Skill | 通过子Agent 测试 Skill 的行为是否符合预期 |
| 4. 安装 Skill | 将 Skill 文件放入对应目录 |

### SKILL.md 格式要点

```markdown
# Skill 名称

## Skill 标识
- **name**: `your-skill-name`
- **description**: 一句话描述

## 触发时机
什么情况下触发这个 Skill

## 核心逻辑
步骤化的执行流程

## HARD GATE 约束
不可绕过的限制条件

## 输入/输出
- **输入**：...
- **输出**：...

## 上游/下游
- **上游**：...
- **下游**：...
```

### 注意事项

- 💡 参考现有 Skill 的写法，特别是 brainstorming（中央路由器）和 systematic-debugging（独立流程）
- 💡 新 Skill 如果需要被 brainstorming 路由到，需要在 brainstorming 的路由逻辑中注册
- 💡 Skill 质量直接影响 AI 行为——逻辑模糊的 Skill 会导致 AI 行为不一致
- 📖 参考 `references/persuasion-principles.md` 和 `references/anthropic-best-practices.md`

---

## 场景 8：构建 MCP 服务器

### 适用情况
- 需要为 Claude Code 接入新的外部工具
- 扩展 AI 的能力边界（如数据库操作、API 调用）

### 触发词
```
帮我构建一个 MCP 服务器
我想创建一个 MCP 工具
需要接入 XXX 到 Claude Code
```

### 关键步骤

| 步骤 | 说明 |
|------|------|
| 1. 调用 mcp-builder | 获取 MCP 服务器构建指南 |
| 2. 选择技术栈 | Python (FastMCP) 或 Node/TypeScript (MCP SDK) |
| 3. 设计工具接口 | 确定工具名、参数、返回值 |
| 4. 实现服务器 | 按 mcp-builder 指南实现 |
| 5. 测试 | 使用 evaluation.md 中的评估方法 |

### 注意事项

- 💡 MCP 服务器是 cospowers 生态的扩展机制，不是主工作流的一部分
- 💡 工具设计遵循单一职责原则——每个工具做一件事
- 💡 错误处理要完善，MCP 工具的异常需要能被 cospowers 的排障流程捕获
- 📖 参考 `reference/mcp_best_practices.md`、`reference/python_mcp_server.md`、`reference/node_mcp_server.md`

---

## 路由速查

不知道该走哪个场景？用这个快速判断：

```
你有想法但没文档？      → 场景 1（创新路线）
你有口头需求？          → 场景 2（增量路线 A）
你有现成 PRD？         → 场景 3（增量路线 B）
你要修 Bug？           → 场景 4（排障路线）
你要 review 代码？      → 场景 5（代码评审）
团队首次接入？          → 场景 6（部门接入）
你要写自定义 Skill？    → 场景 7（编写 Skill）
你要构建 MCP 工具？     → 场景 8（MCP 服务器）
```
