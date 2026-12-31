# 可直接复用的 Skill 清单

> **版本：** 2026-05-18 | 筛选标准：无 Claude Code 特有依赖

---

## 1. 筛选标准

一个 Skill 可"直接复用"需满足以下**全部**条件：

| 条件 | 说明 |
|------|------|
| ✅ 无 Hook 依赖 | 不依赖 SessionStart/End/PostToolUse/UserPromptSubmit 自动触发 |
| ✅ 纯提示词型 | 核心逻辑由 Markdown 描述的流程步骤组成，非代码执行 |
| ✅ 无 Plugin API 调用 | 不依赖 `.claude-plugin/` 元数据或 Claude Code Plugin 系统 |
| ✅ 无 TodoWrite 依赖 | 不使用 Claude Code 原生 TodoWrite 任务列表 |
| ✅ 无外部 API 强依赖 | 核心流程可在 API 不可达时降级执行 |
| ✅ SKILL.md 格式兼容 | YAML frontmatter + Markdown body 结构可直接识别 |

---

## 2. 可直接迁移的 Skill

### 优先级：高（核心工作流节点，迁移价值大）

#### 2.1 brainstorming（中央路由器）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `brainstorming` |
| **SKILL.md 行数** | 333 行 |
| **迁移工作量** | 2 小时 |
| **迁移步骤** | ① 复制 SKILL.md → ② 移除 references 路径中的 Claude Code 特有路径 → ③ 确认 11 步流程无需修改 → ④ 测试路由判断逻辑 |
| **测试要点** | 4 条路线的路由判断是否正确；高压追问技法是否有效；HARD GATE（禁止在设计批准前实现）是否被遵守 |
| **依赖** | session-context（用于 Step 1 恢复上下文）→ 需适配 Hermes memory |

#### 2.2 systematic-debugging（排障流程）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `systematic-debugging` |
| **SKILL.md 行数** | 310 行 |
| **迁移工作量** | 1.5 小时 |
| **迁移步骤** | ① 复制 SKILL.md → ② 移除 `~/.claude/.evo_node_profile.json` 路径 → ③ 将 evo-knowledge-wheel 调用改为 Hermes memory 搜索 → ④ 调整 references 路径 |
| **测试要点** | Step 0 知识库搜索降级是否正常；Phase 1-3 只读约束是否遵守；证据层次是否严格执行 |
| **依赖** | evo-knowledge-wheel（Step 0，可降级） |

#### 2.3 test-driven-development（TDD 流程）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `test-driven-development` |
| **SKILL.md 行数** | 393 行 |
| **迁移工作量** | 1 小时 |
| **迁移步骤** | ① 复制 SKILL.md → ② 验证 RED-GREEN-REFACTOR 流程无需修改 → ③ 确认反模式列表完整保留 |
| **测试要点** | 是否先写测试再写实现；失败验证步骤是否执行；REFACTOR 阶段是否保持绿色 |
| **依赖** | 无外部依赖 |

#### 2.4 verification-before-completion（完成前验证）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `verification-before-completion` |
| **SKILL.md 行数** | 128 行 |
| **迁移工作量** | 0.5 小时 |
| **迁移步骤** | ① 直接复制 SKILL.md → ② 无需修改 |
| **测试要点** | 验证命令是否在当前回复中运行（非引用历史结果）；C1+C2 条件是否同时满足 |
| **依赖** | 无 |

#### 2.5 writing-plans（实施计划编写）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `writing-plans` |
| **SKILL.md 行数** | 414 行 |
| **迁移工作量** | 2 小时 |
| **迁移步骤** | ① 复制 SKILL.md → ② 调整 Skill Discovery 逻辑（Step 5 从扫描 Claude Code Skill 改为扫描 Hermes Skill） → ③ 调整路径引用（plans/ → Hermes 工作目录） → ④ 移除 TodoWrite 引用，改为文件系统记录 |
| **测试要点** | 来源检测是否正确（子系统模式 vs 系统模式）；计划结构是否完整（无占位符）；执行交接选择是否正常 |
| **依赖** | 设计文档输入 |

#### 2.6 writing-skills（Skill 编写指南）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `writing-skills` |
| **SKILL.md 行数** | 146 行 |
| **迁移工作量** | 1 小时 |
| **迁移步骤** | ① 复制 SKILL.md → ② 调整 references 路径 → ③ 将"通过子Agent测试"改为"通过 delegate_task 测试" |
| **测试要点** | 生成的 Skill 是否符合 SKILL.md 格式规范；是否遵循 Hermes Skill 命名约定 |
| **依赖** | references/ 下的指导文件 |

---

### 优先级：中（辅助型 Skill，价值较高但非核心）

#### 2.7 using-git-worktrees（Git worktree 管理）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `using-git-worktrees` |
| **SKILL.md 行数** | 177 行 |
| **迁移工作量** | 1 小时 |
| **迁移步骤** | ① 复制 SKILL.md → ② 将 `.claude/worktrees/` 路径改为 Hermes 工作目录下的 worktrees/ → ③ 调整目录选择逻辑 |
| **测试要点** | worktree 创建是否成功；分支切换是否正常；symlink 问题是否避免 |
| **依赖** | git（Hermes terminal 支持） |

#### 2.8 finishing-a-development-branch（分支收尾）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `finishing-a-development-branch` |
| **SKILL.md 行数** | 105 行 |
| **迁移工作量** | 0.5 小时 |
| **迁移步骤** | ① 直接复制 → ② 无需修改 |
| **测试要点** | 测试验证是否通过；三种选项是否正确展示和执行 |
| **依赖** | 无 |

#### 2.9 test-code-generator（测试代码生成）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `test-code-generator` |
| **SKILL.md 行数** | 175 行 |
| **迁移工作量** | 1 小时 |
| **迁移步骤** | ① 复制 SKILL.md → ② 复制 templates/ 下的测试模板 → ③ 调整模板路径引用 |
| **测试要点** | 生成的测试数据是否使用真实格式（非 test_xxx）；是否覆盖多种业务场景 |
| **依赖** | 模板文件 |

#### 2.10 mcp-builder（MCP 服务器构建指南）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `mcp-builder` |
| **SKILL.md 行数** | 328 行 |
| **迁移工作量** | 0.5 小时 |
| **迁移步骤** | ① 直接复制 → ② 复制 reference/ 下的参考文件 → ③ 无需修改核心逻辑 |
| **测试要点** | 生成的 MCP 服务器是否符合规范；Python/Node 两种路径是否可用 |
| **依赖** | references/ 下的参考文件 |

#### 2.11 generate-ipd-story（IPD 故事生成）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `generate-ipd-story` |
| **SKILL.md 行数** | 130 行 |
| **迁移工作量** | 0.5 小时 |
| **迁移步骤** | ① 直接复制 → ② 无需修改 |
| **测试要点** | 生成的 IPD 故事格式是否正确 |
| **依赖** | 无 |

---

### 优先级：低（有价值但使用频率低）

#### 2.12 env-conflict-checker（环境冲突检测）

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `env-conflict-checker` |
| **SKILL.md 行数** | 299 行 |
| **迁移工作量** | 2 小时 |
| **迁移步骤** | ① 复制 SKILL.md → ② Phase 1 "从 system prompt 枚举 Skill"改为 Hermes Skill 发现机制 → ③ 移除 `cospowers:` 前缀相关逻辑 → ④ 调整配置文件扫描目标（CLAUDE.md → SOUL.md/AGENTS.md） |
| **测试要点** | 三级冲突分析是否有效；配置文件扫描是否覆盖 Hermes 特有文件 |
| **依赖** | references/ 下的 spec-domains.yaml 和 config-files.yaml |

---

## 3. 汇总统计

| 优先级 | Skill 数量 | 总工作量 | Skill 列表 |
|--------|-----------|---------|-----------|
| **高** | 6 | ~8 小时 | brainstorming, systematic-debugging, test-driven-development, verification-before-completion, writing-plans, writing-skills |
| **中** | 5 | ~3.5 小时 | using-git-worktrees, finishing-a-development-branch, test-code-generator, mcp-builder, generate-ipd-story |
| **低** | 1 | ~2 小时 | env-conflict-checker |
| **合计** | **12** | **~13.5 小时** | |

---

## 4. 可复用的规范与模板资产

除 Skill 外，以下资产可直接在 Hermes 环境中使用：

| 资产类型 | 数量 | 复用方式 |
|---------|------|---------|
| 编码规范（rules/） | 35 个 | 直接作为 Hermes Skill 的参考文件或 knowledge/ 下的知识文档 |
| 文档模板（templates/） | 11 个 | 直接复制到 Hermes 工作目录 |
| 子 Agent 提示词（agents/） | 10+ | 适配为 Hermes delegate_task 的提示词 |
| 参考资料（references/） | 若干 | 作为 Skill 的参考文件直接引用 |

---

## 5. 迁移通用步骤

每个 Skill 的迁移遵循以下标准流程：

```
① 复制 SKILL.md 到 ~/.hermes/skills/<skill-name>/SKILL.md
② 复制相关 references/、templates/ 到 Skill 目录下
③ 调整文件路径引用（Claude Code 路径 → Hermes 路径）
④ 移除 Claude Code 特有引用（TodoWrite、~/.claude/、cospowers: 前缀等）
⑤ 在 Skill 提示词中明确说明 Hermes 环境下的工具使用方式
⑥ 测试：触发 Skill → 验证流程步骤是否完整执行
⑦ 边界测试：降级场景、无输入场景、中断恢复场景
```

---

## 6. 风险提示

| 风险 | 影响 | 缓解措施 |
|------|------|---------|
| 提示词执行力下降 | Hermes 无 HARD GATE 阻断机制，AI 可能跳过"禁止"步骤 | 在 AGENTS.md 中强化流程意识；关键步骤添加用户确认 |
| Skill 间依赖断裂 | 部分 Skill 调用其他 Skill（如 brainstorming → writing-plans） | 确保 Skill 按依赖顺序迁移；用显式调用替代隐式路由 |
| 规范文件路径不一致 | references/ 路径从 Claude Code 环境迁移到 Hermes 环境 | 使用相对路径；在 SKILL.md 开头声明基准目录 |
