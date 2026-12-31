# cospowers → Hermes 适配分析：需改造的 Skill

> **版本**：2026-05-18 | 评估基于 cospowers v0.1.7 + Hermes Agent 当前架构

---

## 适配总览

31 个 Skill 按 Claude Code 依赖程度分为 4 档：

| 难度 | 数量 | 说明 |
|------|------|------|
| **简单** | 12 | 纯提示词型，直接迁移 |
| **中等** | 10 | 需替换工具调用方式，逻辑不变 |
| **困难** | 6 | 依赖 Hooks / 子Agent 调度，需重新设计 |
| **不可行** | 3 | 深度依赖 Claude Code Plugin 机制 |

---

## 简单（直接迁移）

以下 Skill 为纯流程指导，无 Claude Code 特有依赖：

| Skill | 当前实现 | Hermes 迁移 | 工作量 |
|-------|---------|-------------|--------|
| `using-spec-developer` | 行为指南，注入 system prompt | SKILL.md 直接放入 skills/ | 0.5h |
| `brainstorming` | 中央路由器，11步流程 | SKILL.md 直接放入，触发靠 skill_view 加载 | 1h |
| `requirement-analysis` | 14步需求结构化 | 直接迁移 | 1h |
| `system-requirement-analysis` | 系统需求细化 | 直接迁移 | 1h |
| `design-spec` | 两阶段设计文档 | 直接迁移 | 1h |
| `subsystem-design-spec` | 每子系统独立调用 | 直接迁移 | 1h |
| `writing-plans` | 计划编写+Skill Discovery | Skill Discovery 需改为 skills_list() | 2h |
| `systematic-debugging` | 4阶段排障 | 直接迁移 | 0.5h |
| `test-driven-development` | RED-GREEN-REFACTOR | 直接迁移 | 0.5h |
| `test-code-generator` | 测试代码生成 | 直接迁移 | 0.5h |
| `mcp-builder` | MCP服务器构建指南 | 直接迁移 | 0.5h |
| `writing-skills` | Skill编写指南 | 直接迁移 | 0.5h |

---

## 中等（需替换工具调用）

### `executing-plans`

| 维度 | 内容 |
|------|------|
| **当前实现** | Claude Code 内的 TodoWrite 工具管理任务列表，逐任务执行含8子步骤 |
| **Hermes 替代** | 用 todo 工具替代 TodoWrite，用 terminal(file) 替代文件操作 |
| **改造步骤** | 1. SKILL.md 中 TodoWrite → todo 工具调用 2. 子步骤的工具调用映射到 Hermes 等价物 3. 测试流程完整性 |
| **风险** | 低。逻辑不变，只是工具名映射 |
| **工作量** | 2h |

### `subagent-driven-development`

| 维度 | 内容 |
|------|------|
| **当前实现** | 用 Claude Code 的 Agent 工具派发子Agent |
| **Hermes 替代** | 用 delegate_task 替代 Agent 工具 |
| **改造步骤** | 1. Agent(implementer) → delegate_task(role=leaf) 2. Agent(spec-reviewer) → delegate_task + spec_reviewer skill 3. Agent(code-quality-reviewer) → delegate_task + review skill 4. 上下文构造方式不变（都需显式传入） |
| **风险** | 中。delegate_task 的上下文注入方式与 Claude Agent 略有差异 |
| **工作量** | 4h |

### `code-compliance-check`

| 维度 | 内容 |
|------|------|
| **当前实现** | 用子Agent 做 KB 语义检查 + lint |
| **Hermes 替代** | delegate_task 派检查子Agent + terminal 执行 lint |
| **工作量** | 3h |

### `requesting-code-review`

| 维度 | 内容 |
|------|------|
| **当前实现** | 派 code-reviewer 子Agent |
| **Hermes 替代** | delegate_task(role=leaf, toolsets=[terminal,file]) |
| **工作量** | 2h |

### `verification-before-completion`

| 维度 | 内容 |
|------|------|
| **当前实现** | 要求在当前回复中运行验证命令 |
| **Hermes 替代** | 用 terminal 工具执行验证命令，逻辑不变 |
| **工作量** | 1h |

### `finishing-a-development-branch`

| 维度 | 内容 |
|------|------|
| **当前实现** | git 工具操作分支 |
| **Hermes 替代** | terminal 执行 git 命令 |
| **工作量** | 1h |

### `using-git-worktrees`

| 维度 | 内容 |
|------|------|
| **当前实现** | git worktree 管理 |
| **Hermes 替代** | terminal 执行 git worktree |
| **工作量** | 1h |

### `evo-knowledge-wheel`

| 维度 | 内容 |
|------|------|
| **当前实现** | 远程Hub API + 本地 memory/kb/ |
| **Hermes 替代** | 用 terminal(curl) 或 web 工具调 API；本地降级用 file 工具读 memory/kb/ |
| **工作量** | 3h |

### `daedalus-knowledge`

| 维度 | 内容 |
|------|------|
| **当前实现** | REST API 查询 Daedalus |
| **Hermes 替代** | terminal(curl) 调 API |
| **工作量** | 2h |

### `generate-ipd-story`

| 维度 | 内容 |
|------|------|
| **当前实现** | 模板化生成 IPD 故事 |
| **Hermes 替代** | 直接迁移，模板用 file 工具读取 |
| **工作量** | 1h |

---

## 困难（需重新设计）

### `session-context`

| 维度 | 内容 |
|------|------|
| **当前实现** | 依赖 SessionStart/End Hook 自动触发，ENFORCE-IMMEDIATE-WRITE |
| **Hermes 替代** | Hermes 无 Hook 系统。需用 cronjob(session-start 模拟) + AGENTS.md 注入行为规则 |
| **改造步骤** | 1. 将 session-context 的行为规则写入 AGENTS.md 的「会话启动」节 2. 用 memory 工具替代 active-*.md 机制 3. 用 cronjob 做定期状态检查 4. ENFORCE-IMMEDIATE-WRITE 改为 SOUL.md 中的行为约束 |
| **风险** | 高。无 Hook 意味着无法自动触发恢复，依赖 AI 自觉执行 |
| **工作量** | 8h |

### `spec-commit`

| 维度 | 内容 |
|------|------|
| **当前实现** | 1161行，8步自动化，含保护分支检测、14段message、GitLab MR |
| **Hermes 替代** | terminal(git) 完成所有 git 操作，保护逻辑用脚本实现 |
| **改造步骤** | 1. 将 git 操作改为 terminal 命令 2. 保护分支检测改为 git branch 检查脚本 3. 14段 message 模板保留 4. GitLab MR 改为 terminal(curl) 5. 知识合规分析改为 terminal+file 读取缓存 |
| **风险** | 中。逻辑复杂但都是终端命令映射 |
| **工作量** | 6h |

### `cospowers-configure`

| 维度 | 内容 |
|------|------|
| **当前实现** | 交互式向导，验证并写入 config.json |
| **Hermes 替代** | 改为读写 Hermes 的 config.yaml |
| **改造步骤** | 1. JSON → YAML 格式转换 2. 验证逻辑保留 3. 用 file 工具读写 config |
| **风险** | 中。配置体系差异大 |
| **工作量** | 4h |

### `env-conflict-checker`

| 维度 | 内容 |
|------|------|
| **当前实现** | 扫描 system prompt 中的 skill 列表，L1/L2/L3 三级冲突分析 |
| **Hermes 替代** | 用 skills_list() 获取已安装 Skill，其余逻辑不变 |
| **工作量** | 3h |

### 5 个 `evaluator`（打包分析）

| 维度 | 内容 |
|------|------|
| **当前实现** | 子Agent 派发评估，按规则评分，红线判定 |
| **Hermes 替代** | delegate_task(role=leaf) 派发评估任务，评分逻辑内嵌在 SKILL.md 中 |
| **改造步骤** | 1. 子Agent 调用改为 delegate_task 2. 评分逻辑从 agents/evaluator-dispatch-prompt.md 合并到主 SKILL.md 3. 输出格式保持 ✅/⚠️/❌ |
| **风险** | 中。评分准确性取决于 AI 对规则的理解，无自动执行保障 |
| **工作量** | 每个 3h，共 15h |

### `brainstorming`（路由器强化）

虽然 brainstorming 本身可简单迁移，但要发挥路由器作用需额外工作：

| 维度 | 内容 |
|------|------|
| **当前实现** | using-spec-developer 注入行为，强制每次响应前检查 Skill |
| **Hermes 替代** | 在 AGENTS.md 的 skill mandatory 节中声明优先级 |
| **风险** | 中。无 Hook 强制注入，依赖 AI 遵守 AGENTS.md 中的指令 |
| **工作量** | 2h（含 AGENTS.md 集成） |

---

## 不可行

| Skill | 原因 | 替代方案 |
|-------|------|---------|
| `spec-commit` 的 Plugin Hook 集成 | 依赖 Claude Code 的 pre-commit Hook 机制 | 改为 terminal 脚本实现 |
| `session-context` 的自动恢复 | 依赖 SessionStart Hook，Hermes 无等价机制 | 改为 AGENTS.md 中的手动流程 |
| `hooks/*` 生命周期钩子 | Hermes 无 Hook 系统 | 用 cronjob 模拟定期任务 |

---

## 适配工作量汇总

| 难度 | 数量 | 单个工时 | 合计 |
|------|------|---------|------|
| 简单 | 12 | 0.5-1h | ~10h |
| 中等 | 10 | 1-4h | ~21h |
| 困难 | 6+5evaluator | 2-8h | ~38h |
| 不可行 | 3 项功能 | 需替代设计 | ~8h |
| **合计** | | | **~77h（约 10 人天）** |
