# cospowers 8 个设计模式的 Hermes 可移植性评估

> **版本**：2026-05-18 | 评估基于 cospowers v0.1.7 + Hermes Agent 当前架构

---

## 评估总览

| # | 模式 | 保留度 | 评估 |
|---|------|--------|------|
| 1 | 中央路由器 | **90%** | 核心逻辑直接复用，触发机制需适配 |
| 2 | 质量门控层 | **70%** | 评分逻辑可迁移，但无自动执行保障 |
| 3 | 子 Agent 调度 | **85%** | delegate_task 是等价替代 |
| 4 | 会话持久化 | **60%** | 无 Hook，需改为手动/半自动 |
| 5 | 知识合规缓存链 | **95%** | 纯文件系统操作，完全兼容 |
| 6 | 规范内建（Spec-First） | **85%** | HARD GATE 作为 SKILL.md 内容直接有效 |
| 7 | Skill 即代码 | **90%** | Hermes 的 SKILL.md 体系高度兼容 |
| 8 | 插件隔离 | **50%** | Hermes 无 config.json 扩展点机制 |

---

## 模式 1：中央路由器模式 — 保留度 90%

### Claude Code 实现

brainstorming Skill 作为唯一入口，通过 Step 5 评估项目类型后分发到 4 条路线。由 using-spec-developer（SessionStart Hook 注入）强制每次响应前检查 Skill。

### Hermes 可行性

**可直接复用**。brainstorming 的 11 步流程逻辑完全写在 SKILL.md 中，与平台无关。

**需适配的点**：
- 触发机制：Hermes 无 SessionStart Hook，需依赖 AGENTS.md 中的 skill mandatory 规则（已有类似机制——`available_skills` 列表）
- 路由判断：纯逻辑，无平台依赖

### 移植方案

```
1. brainstorming/SKILL.md → 直接放入 ~/.hermes/skills/
2. using-spec-developer 的行为规则 → 合并到 AGENTS.md
3. 路由到下游 Skill 的调用 → 依赖 skill_view + 执行逻辑
```

### 结论

核心路由逻辑完美兼容。唯一损失是 Hook 自动注入改为 AGENTS.md 规则约束，但 Hermes 已有 skill 加载机制。

---

## 模式 2：质量门控层模式 — 保留度 70%

### Claude Code 实现

5 个 evaluator，每个由上游 Skill 通过子 Agent（agents/evaluator-dispatch-prompt.md）派发。评估结果（≥B 通过 + 红线判定）作为流程阻断条件。

### Hermes 可行性

**可迁移但有风险**。

**可迁移的部分**：
- 评分规则（33/75/M1-M6 等规则）全部是文本，写在 SKILL.md 中
- 红线机制作为 HARD GATE 文本约束，AI 理解并执行

**关键风险**：
- **无自动执行保障**：Claude Code 中 evaluator 通过子 Agent 工具强制执行，Hermes 中 delegate_task 虽等价但需要 Skill 显式调用
- **评分准确性**：AI 自评的客观性不如确定性代码执行

### 移植方案

```
1. 每个 evaluator 的规则合并到主 SKILL.md
2. 上游 Skill 在流程中增加 delegate_task 调用评估器
3. 评分结果写入文件（如 eval-result.json），下游读取判断
4. 红线判定作为 HARD GATE 写入 SKILL.md
```

### 结论

规则可迁移，但"强制阻断"从代码级保障降级为提示词级约束。对 Hermes 来说这是可接受的——因为 Hermes 的 Skill 本身就是提示词驱动。

---

## 模式 3：子 Agent 调度模式 — 保留度 85%

### Claude Code 实现

subagent-driven-development 用 Claude Code 的 Agent 工具派发独立子 Agent。每个子 Agent 有专门的提示词（implementer / spec-reviewer / code-quality-reviewer / final-code-reviewer）。

### Hermes 可行性

**delegate_task 是直接等价物**。

| Claude Code | Hermes | 差异 |
|-------------|--------|------|
| Agent 工具 | delegate_task | 相同概念 |
| 子 Agent 提示词文件 | delegate_task(goal=...) | goal 替代提示词文件 |
| 上下文隔离 | 天然隔离 | 同样隔离 |
| 工具集控制 | 无 | enabled_toolsets 参数（更精细） |

### 移植方案

```
Claude: Agent(agents/implementer-prompt.md, context=...)
Hermes: delegate_task(goal="实现任务...", toolsets=["terminal","file"])
```

### 结论

高度兼容。Hermes 的 delegate_task 甚至有更精细的工具集控制（enabled_toolsets）。

---

## 模式 4：会话持久化模式 — 保留度 60%

### Claude Code 实现

session-context Skill 通过 SessionStart/End Hook 自动触发。两层知识模型：active-<task>.md（临时）+ memory/（永久）。ENFORCE-IMMEDIATE-WRITE 机制确保关键事件立即写入。

### Hermes 可行性

**部分可行，核心损失在自动触发**。

| 能力 | Claude Code | Hermes |
|------|-------------|--------|
| 自动触发恢复 | SessionStart Hook | ❌ 无 Hook |
| 永久记忆 | memory/ 文件 | ✅ memory 工具（跨会话） |
| 临时状态 | active-*.md | ✅ file 工具写文件 |
| 即时写入 | ENFORCE-IMMEDIATE-WRITE | ⚠️ 需在 SOUL.md 中约束 |

### 移植方案

```
1. 永久记忆 → Hermes 内置 memory 工具（更优，跨会话自动注入）
2. 临时状态 → ~/.hermes/memory/ 下的日期文件（已有此习惯）
3. 自动恢复 → 改为 AGENTS.md 中的「会话启动」流程
4. ENFORCE-IMMEDIATE-WRITE → 写入 SOUL.md 的行为约束
5. 用 cronjob 做定期状态检查和清理
```

### 结论

Hermes 的 memory 工具实际上比 cospowers 的文件系统方案更优（自动注入每轮对话）。损失的是 Hook 自动触发，需改为行为规范。

---

## 模式 5：知识合规缓存链 — 保留度 95%

### Claude Code 实现

compliance-cache.json 存储检查结果，spec-commit Step 0 读取缓存，HEAD 未变且 < 24h 则复用。

### Hermes 可行性

**完全兼容**。纯文件系统操作，无平台依赖。

### 移植方案

```
1. compliance-cache.json → 直接用 file 工具读写
2. 缓存有效性判断（HEAD + 时间）→ terminal(git rev-parse HEAD) + file 读取时间戳
3. 无需任何改造
```

### 结论

最容易迁移的模式。

---

## 模式 6：规范内建模式（Spec-First） — 保留度 85%

### Claude Code 实现

HARD GATE 作为 SKILL.md 中的文本约束，spec-commit 的 14 段 message 模板、保护分支检测等都是 SKILL.md 中定义的行为规则。

### Hermes 可行性

**高度兼容**。Hermes 的 SKILL.md 体系同样是「文本定义行为」，HARD GATE 约束直接有效。

### 移植方案

```
1. HARD GATE 文本 → 直接保留在 SKILL.md 中
2. 保护分支检测 → terminal(git branch --show-current) + 条件判断
3. 14 段 message → 模板保留，terminal(git commit) 执行
4. 敏感文件排除 → 在 SKILL.md 的 HARD GATE 中声明
```

### 结论

Spec-First 的核心思想（规范作为强制约束而非建议）在 Hermes 中同样有效，因为两者都是提示词驱动的行为定义。

---

## 模式 7：Skill 即代码模式（Skill-as-Code） — 保留度 90%

### Claude Code 实现

每个 Skill 是 SKILL.md 文件，含 YAML frontmatter + Markdown body。结构化元素：步骤列表、HARD GATE、反模式、上游/下游声明。

### Hermes 可行性

**高度兼容**。Hermes 的 SKILL.md 格式几乎相同：

| 元素 | Claude Code | Hermes |
|------|-------------|--------|
| YAML frontmatter | ✅ | ✅ |
| 结构化步骤 | ✅ | ✅ |
| HARD GATE | 文本约束 | 文本约束 |
| 反模式 | ✅ | ✅ |
| 上游/下游 | ✅ | 非标准但可写在 body 中 |
| triggers 声明 | ✅ | ❌ 无此机制 |
| dependencies 声明 | ✅ | ❌ 无此机制 |

### 移植方案

```
1. YAML frontmatter → 直接兼容
2. triggers → 移除，改为 AGENTS.md 中的触发规则
3. dependencies → 写在 body 中作为参考信息
4. 其余内容直接复制
```

### 结论

两个平台的 Skill 体系同源（都是 Markdown + YAML），迁移成本低。损失的是声明式的触发和依赖管理，但这不影响核心功能。

---

## 模式 8：插件隔离模式（Plugin Isolation） — 保留度 50%

### Claude Code 实现

cospowers.config.json 作为唯一扩展入口，6 类扩展点（env/kb/templates/rules/evaluators/project）。Plugin Isolation 边界：骨架不可改，叶子可替换。

### Hermes 可行性

**部分可行**。Hermes 有自己的配置体系但结构不同：

| 能力 | Claude Code | Hermes |
|------|-------------|--------|
| 统一配置文件 | cospowers.config.json | config.yaml |
| 动态扩展点 | 6 类 JSON 字段 | 无等价机制 |
| Plugin 打包 | .claude-plugin/ | 无 |
| 配置覆盖 | config.patch.json | 无 |

### 移植方案

```
1. cospowers.config.json → 转为 Hermes config.yaml 的自定义字段
2. 扩展点 → 每个 Skill 内部读取配置文件（用 file 工具）
3. Plugin 打包 → 改为 skills/ 目录下的 skill 集合
4. 配置覆盖 → 约定一个 config.yaml 扩展节
```

### 结论

这是差异最大的模式。需要为 Hermes 设计一套简化版的扩展点机制，或者放弃配置化扩展，改为直接替换 Skill 文件。

---

## 综合结论

### 可直接复用（保留度 ≥ 85%）

- 中央路由器
- 子 Agent 调度
- 知识合规缓存链
- 规范内建（Spec-First）
- Skill 即代码

### 需要改造（保留度 60-84%）

- 质量门控层（评分保障需替代方案）
- 会话持久化（Hook 需替代）
- Skill 即代码的元信息管理

### 需重新设计（保留度 < 60%）

- 插件隔离（需为 Hermes 设计扩展点机制）

### Hermes 的独特优势

cospowers 没有但 Hermes 有的能力：
- **cronjob**：定时任务（周报、安全审计等）
- **多平台消息**：飞书/Telegram/Discord 推送
- **持久 memory**：跨会话自动注入，优于文件系统方案
- **vision**：视觉分析能力
