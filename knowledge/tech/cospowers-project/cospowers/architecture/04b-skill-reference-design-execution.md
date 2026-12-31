# cospowers Skill 解剖：设计组 + 规划执行组

> **版本：** 2026-05-18 | 本文件覆盖 7 个 Skill

---

## 概览

| Skill | 角色 | 触发时机 |
|-------|------|---------|
| `design-spec` | 系统设计生成 | system-requirement-analysis 完成后 |
| `subsystem-design-spec` | 子系统设计生成 | design-spec 完成后，每个子系统调用一次 |
| `writing-plans` | 实施计划编写 | 设计完成后（创新路线/增量路线） |
| `executing-plans` | 内联计划执行 | 用户选择内联执行时 |
| `subagent-driven-development` | 子Agent并行执行 | 用户选择子Agent执行时（推荐） |
| `using-git-worktrees` | Git worktree 管理 | 功能开发前的空间隔离 |
| `finishing-a-development-branch` | 分支收尾 | 所有实现完成后 |

---

## 1. design-spec

### Skill 标识
- **name**: `design-spec`
- **description**: 系统级设计文档 + OpenAPI Spec 生成
- **SKILL.md**: 566 行

### 触发时机
system-requirement-analysis 完成，需要系统级设计文档时。

### 核心逻辑（两阶段产出，顺序强制）

**阶段一：系统级设计文档**（按 `templates/system-design-template.md`，7 个子文档）

| 步骤 | 内容 |
|------|------|
| 1 | 加载系统需求文档，扫描所有 REQ-XXX 和 DFX 项 |
| 2 | 通过 init-sysdesign-template.md 收集已有架构约束 |
| 3 | **HARD GATE**：§1（现有架构图）和 §2（历史设计文档）至少提供一项，否则无法识别子系统边界 |
| 4 | 读取本地服务代码（§8 代码路径），理解现有实现模式 |
| 5 | 产出系统架构图（Mermaid ⭐必填）、子系统分解、跨子系统交互流程 |
| 6 | 增量对齐检查点（架构 / 数据架构 / DFX / 部署），每个暂停等用户确认 |

**阶段二：OpenAPI Spec**（按 `templates/openapi-template.yaml`）

| 步骤 | 内容 |
|------|------|
| 7 | 先展示端点清单获取用户确认 |
| 8 | 写完整 schema |
| 9 | **HARD GATE（自检）**：文件存在 + YAML 合法 + 每子系统至少一个端点 + 所有 $ref 可解析 |

### 两级 Review 门控

| 级别 | 执行者 | 检查内容 |
|------|--------|---------|
| 第一级 | design-document-reviewer 子Agent | REQ 追溯完整性、伪精确数字、接口覆盖 |
| 第二级 | 🚪 **sysdesign-evaluator** | M1-M6 + 12 SYS- + 3 红线，≥ B |

### 输入/输出
- **输入**：系统需求文档 + 现有代码 + 架构约束
- **输出**：`3-system-design/output/YYYY-MM-DD-<project>/`（7 子文档 + openapi.yaml）

### 上游/下游
- **上游**：system-requirement-analysis
- **下游**：subsystem-design-spec

### 关键设计决策
**为什么要两个 HARD GATE？** 第一个 HARD GATE（§1/§2 至少提供一项）确保设计不是凭空想象，而是基于现有架构。第二个 HARD GATE（OpenAPI 自检）确保 API 定义在进入子系统设计前就是合法的——后续所有子系统设计都依赖这份 OpenAPI。

---

## 2. subsystem-design-spec

### Skill 标识
- **name**: `subsystem-design-spec`
- **description**: 各子系统实现设计文档（每个子系统独立调用一次）
- **SKILL.md**: 432 行

### 触发时机
design-spec 完成后，每个子系统负责人独立调用一次（一次调用 = 一个子系统）。

### 核心逻辑

1. 读取系统设计文档 + OpenAPI Spec
   - **HARD GATE**：OpenAPI 文件必须存在、合法、有端点
2. 展示子系统列表，用户确认负责哪个
3. 通过 init-{subsystem}-subsystem.md 收集实现约束：
   - §1（代码仓库/语言）**阻断必填**
   - §4（技术债务）**阻断必填**（"无"也算，空白不可接受）
4. 按 `templates/subsystem-design-template.md` 产出，含对齐检查点
5. 产出内容：职责边界、对外接口（引用 OpenAPI 不复制）、内部流程（Mermaid 时序图含 alt/else）、SQL DDL、异常矩阵、DFX

### 三级 Review 门控

| 级别 | 执行者 | 触发时机 |
|------|--------|---------|
| 第一级（轻量） | design-document-reviewer 子Agent | 每次子系统设计后 |
| 第二级（质量 Gate） | 🚪 **subsystem-evaluator** | 每次子系统设计后 |
| 第三级（跨文档） | 🚪 **doc-quality-evaluator** | 仅最后一个子系统后触发一次 |

### 输入/输出
- **输入**：系统设计文档 + OpenAPI + 实现约束
- **输出**：`4-subsystem-design/output/YYYY-MM-DD-<project>/<subsystem>/`

### 上游/下游
- **上游**：design-spec
- **下游**：writing-plans

### 关键设计决策
**为什么每个子系统独立调用？** 企业项目中不同子系统由不同团队/负责人开发。独立调用意味着每个负责人可以按自己的节奏完成设计，最后一个负责人才触发跨文档一致性检查。

---

## 3. writing-plans

### Skill 标识
- **name**: `writing-plans`
- **description**: 实施计划编写 + 执行方式选择
- **SKILL.md**: 414 行

### 触发时机
设计文档完成后：
- 创新路线：brainstorming 设计批准后
- 增量路线：subsystem-design-spec 完成后

### 核心逻辑

**来源检测（自动判断模式）：**
- 扫描 `4-subsystem-design/output/` → 有 → **子系统模式**（每服务一份计划）
- 否则扫描 `3-system-design/output/` → 有 → **系统模式**（单份计划）

**代码库风格分析（强制）：**
写计划前必须分析现有代码的命名规范、错误处理、测试框架等。

**Skill Discovery（Step 5）：**
扫描 session 已加载的 skill，按 4 类归类写入计划 header 的 Domain Skills 区块：
- 单测编写 / 测试方法 / 排障调试 / 代码编写

**计划结构（每个任务）：**
- 文件列表（创建/修改/测试）
- 分步骤（每步 2-5 分钟）
- **完整代码**（无占位符）
- 预期输出

**OpenAPI HARD GATE（子系统模式）：**
计划开始前验证 OpenAPI 文件存在、YAML 合法、至少有一个端点。

**执行交接：** 计划完成后提供两种执行方式选择。

### 输入/输出
- **输入**：设计文档 + 现有代码风格分析
- **输出**：
  - 系统模式：`plans/YYYY-MM-DD-<feature>.md`
  - 子系统模式：`plans/YYYY-MM-DD-<project>/<service>-plan.md`

### 上游/下游
- **上游**：brainstorming（创新路线）/ subsystem-design-spec（增量路线）
- **下游**：executing-plans 或 subagent-driven-development

### 关键设计决策
**为什么强制"完整代码，无占位符"？** 传统 AI 生成的计划常含 `// TODO: implement this`，执行时还需大量手动补充。cospowers 要求计划中的每段代码都是可直接运行的完整实现，减少执行阶段的不确定性。

---

## 4. executing-plans

### Skill 标识
- **name**: `executing-plans`
- **description**: 当前会话内联计划执行（含质量门禁）
- **SKILL.md**: 144 行

### 触发时机
用户选择内联执行时，writing-plans 调用。

### 核心逻辑（3 步）

**Step 1：加载并评审计划**
- 读取计划文件
- 识别问题
- 读取 Domain Skills 区块（如有）
- 创建 TodoWrite 任务列表

**Step 2：逐任务执行**（每任务含 8 个子步骤）：

| 子步骤 | 内容 |
|--------|------|
| 1 | 标记任务进行中 |
| 2 | 读取代码规范约定（计划头部） |
| 3 | TDD 循环（RED → GREEN → REFACTOR） |
| 4 | verification-before-completion（运行测试，提供证据） |
| 5 | Spec 合规评审（对比计划，最多 3 轮） |
| 6 | code-reviewer 子Agent（代码质量，最多 3 轮） |
| 7 | code-compliance-check（KB 语义 + lint） |
| 8 | spec-commit（AI 标签、结构化 message） |

**Step 3：完成**
- 记录 T_FIRST_COMPLETE
- 派发 final code-reviewer
- 运行完整测试套件
- finishing-a-development-branch

### 关键设计决策
**为什么每任务都有完整的质量守卫循环？** 而不是全部任务完成后再统一检查。因为早期任务的质量问题会传导到后续任务——如果第一个任务的接口定义有误，后续所有依赖它的任务都会出错。逐任务检查可以尽早发现问题。

---

## 5. subagent-driven-development

### Skill 标识
- **name**: `subagent-driven-development`
- **description**: 并行子Agent分发执行（推荐执行方式）
- **SKILL.md**: 264 行

### 触发时机
用户选择子Agent执行时（推荐路径），writing-plans 调用。

### 核心逻辑

```
读取计划 → 创建 TodoWrite
    ↓（每任务）
派发 implementer 子Agent（agents/implementer-prompt.md）
    ↓
Gate 1：派发 spec-reviewer 子Agent（规格合规，最多 3 轮）
    ↓
Gate 2：派发 code-quality-reviewer 子Agent（代码质量，最多 3 轮）
    ↓
verification-before-completion（证据）
    ↓
标记任务完成 → 下一任务
    ↓（所有任务完成后）
派发 final code-reviewer（全量 diff）
    ↓
运行完整测试套件
    ↓
finishing-a-development-branch
```

### 子Agent 上下文构造原则

子Agent **没有**当前 session 的历史上下文，orchestrator 必须：
1. 提供完整的任务描述
2. 提供代码规范约定（计划 header Conventions）
3. 提供设计文档引用
4. 提供明确的完成标准

### 与 executing-plans 的差异

| 维度 | executing-plans | subagent-driven-development |
|------|----------------|---------------------------|
| 执行环境 | 当前 session | 独立子Agent（上下文隔离） |
| 任务间隔离 | 共享上下文 | 完全隔离 |
| 门控方式 | 同 session 内函数调用 | 独立子Agent 评审 |
| 并行潜力 | 顺序执行 | 理论可并行 |
| 推荐度 | 备选 | **推荐** |

### 关键设计决策
**为什么推荐子Agent模式？** 上下文隔离是核心优势——每个任务从干净状态开始，避免前序任务的错误或偏见累积。实现者和评审者是不同 Agent，天然形成交叉验证。

---

## 6. using-git-worktrees

### Skill 标识
- **name**: `using-git-worktrees`
- **description**: 隔离的 git worktree 管理
- **SKILL.md**: 177 行

### 触发时机
功能开发开始前需要隔离工作空间时，或用户明确说"worktree"。

### 核心逻辑

1. 在 `.claude/worktrees/` 下创建独立的 git worktree
2. 将 session 工作目录切换到新 worktree
3. 确保开发工作不影响主分支
4. 包含目录选择智能（避免 symlink 问题）和安全验证

### 输入/输出
- **输入**：分支名 + 工作目录
- **输出**：新的 worktree 目录路径

### 上游/下游
- **上游**：brainstorming、executing-plans
- **下游**：无

### 关键设计决策
**为什么用 worktree 而非 branch？** worktree 在物理文件系统层面隔离工作目录，允许同时在多个分支上工作而不互相干扰。对于 AI 来说，这避免了频繁 checkout 带来的状态混乱。

---

## 7. finishing-a-development-branch

### Skill 标识
- **name**: `finishing-a-development-branch`
- **description**: 开发分支收尾流程
- **SKILL.md**: 105 行

### 触发时机
所有实现完成、测试通过后，由 executing-plans / subagent-driven-development 末尾调用。

### 核心逻辑

1. **验证**：运行测试套件确认全部通过
2. **展示三种选项**：
   - 直接合并到目标分支
   - 创建 PR（Pull Request）
   - 清理并放弃
3. **执行用户选择**

### 上游/下游
- **上游**：executing-plans、subagent-driven-development
- **下游**：无（分支收尾是工作流终点）

### 关键设计决策
**为什么提供"放弃"选项？** AI 生成代码后，用户可能评审发现方向不对。此时需要有干净的退出路径，回退所有变更而不留痕迹。
