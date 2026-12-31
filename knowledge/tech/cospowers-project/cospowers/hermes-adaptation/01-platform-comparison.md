# Claude Code vs Hermes Skill 体系差异对比

> **版本：** 2026-05-18 | 评估对象：cospowers v0.1.7 → Hermes Agent 平台适配

---

## 1. 架构差异总览

| 维度 | Claude Code + cospowers | Hermes Agent |
|------|------------------------|--------------|
| **Skill 定义** | `SKILL.md`：YAML frontmatter（name/description）+ Markdown body（流程/门控/反模式） | `SKILL.md`：YAML frontmatter（name/description）+ Markdown body |
| **Skill 加载** | Plugin 系统自动扫描 `skills/` 目录，注入到 system prompt | 按名称匹配注入 system prompt，存放在 `~/.hermes/skills/` |
| **Skill 触发** | YAML frontmatter 声明 `triggers`/`dependencies`；using-spec-developer 元 Skill 强制路由 | 无声明式触发机制；靠 AI 自主判断或显式调用 |
| **Skill 执行** | 严格步骤流程（Checklist/Process Flow），含 HARD GATE 阻断 | Markdown 指导型，AI 遵循提示词执行，无内建阻断机制 |
| **上下文管理** | `session-context` + Hook 自动恢复；active-*.md 临时 + memory/ 永久 | memory 工具 + 文件系统；会话启动读 SOUL.md + MEMORY.md + 日志 |
| **子代理** | Claude Code 原生 Agent 工具；子 Agent 提示词在 `agents/` 目录 | `delegate_task` 支持 leaf 和 orchestrator 角色 |
| **质量门控** | 5 个 evaluator Skill，两级评审，红线一票否决，评分 ≥ B 才通过 | 无内置评分机制；需自行实现 |
| **Hook 系统** | 4 个生命周期 Hook（SessionStart/End/PostToolUse/UserPromptSubmit） | 无原生 Hook 系统 |
| **配置系统** | `cospowers.config.json`：6 类扩展点，JSON 格式 | `config.yaml`：YAML 格式 |
| **插件隔离** | Plugin Isolation 模式：骨架不可改，只通过 config 叶子节点扩展 | Skill 独立管理，无隔离约束 |
| **定时任务** | 无 | `cronjob` 工具，支持 cron 表达式 |
| **消息通知** | 无内建 | `send_message` 支持多平台消息推送 |
| **会话搜索** | 无 | `session_search` 跨会话回忆 |
| **MCP 支持** | 外部 MCP 服务器 | 同样支持 MCP 配置 |
| **外部集成** | Daedalus 知识库、GitLab API、知识轮毂 Hub | MCP 服务器、Web 搜索、Browser 工具 |

---

## 2. 能力映射

### Claude Code 能力 → Hermes 对应

| Claude Code 能力 | cospowers 使用方式 | Hermes 对应能力 | 映射质量 |
|-----------------|-------------------|----------------|---------|
| Skill 定义（SKILL.md） | 31 个 Skill 定义 | SKILL.md（同格式） | ✅ **直接兼容** |
| Agent 工具（子 Agent） | subagent-driven-development 中派发实现/评审子 Agent | `delegate_task`（leaf/orchestrator） | ⚠️ **需适配** |
| SessionStart Hook | 自动注入 using-spec-developer + 恢复 session-context | 无 Hook；可通过 AGENTS.md "会话启动"流程模拟 | ⚠️ **需改造** |
| SessionEnd Hook | 触发 checkpoint + 经验沉淀 | 无对应；需在 Skill 流程中显式触发 | ⚠️ **需改造** |
| PostToolUse Hook | Skill 使用统计上报 | 无对应 | ❌ **缺失** |
| UserPromptSubmit Hook | 会话使用数据上报 | 无对应 | ❌ **缺失** |
| TodoWrite 任务列表 | executing-plans 中的任务跟踪 | 无原生 TodoWrite；可写入文件 | ⚠️ **替代方案** |
| 文件读写（Read/Write/Glob） | Skill 全流程文件操作 | `read_file` / `write_file` / `search_files` | ✅ **等价** |
| 终端命令 | git、测试、lint 执行 | `terminal` 工具 | ✅ **等价** |
| 质量门控（evaluator） | 5 个独立 Skill，规则化评分 | 需在 Skill 中内嵌评审逻辑 | ⚠️ **需重建** |
| cospowers.config.json | 6 类扩展点配置 | config.yaml（YAML 格式不同） | ⚠️ **格式转换** |
| 知识轮毂 API | evo-knowledge-wheel 远程知识搜索 | 可通过 MCP 或 Web API 替代 | ⚠️ **需适配** |
| GitLab MR 创建 | spec-commit Step 8 | terminal 调用 GitLab CLI/API | ✅ **等价** |
| 浏览器工具 | brainstorming 可视化伴侣 | `browser` 工具 | ✅ **等价** |

---

## 3. Hermes 特有优势

| 能力 | 说明 | 可补偿的 cospowers 痛点 |
|------|------|----------------------|
| **cronjob 定时任务** | 支持 cron 表达式的定时触发 | 可替代 PostToolUse/UserPromptSubmit Hook，实现定期统计上报 |
| **send_message 多平台通知** | 跨平台消息推送 | spec-commit 的 MR 通知、质量门控不通过的告警可自动推送 |
| **memory 持久化** | 跨会话的内置记忆工具 | 替代 session-context 的文件系统方案，更轻量 |
| **session_search 会话搜索** | 搜索历史会话内容 | 替代 evo-knowledge-wheel 的部分知识搜索功能 |
| **delegate_task 子代理** | 原生子代理支持 | 直接对应 subagent-driven-development 的核心需求 |
| **background process** | 长时间运行任务后台执行 | 大规模代码检查、测试套件执行可后台运行 |
| **NAS 部署** | 运行在 NAS 上，天然持久化 | 知识库、文件系统存储天然可靠 |
| **skill_manage** | 工作流持久化为可复用 Skill | 动态创建/管理 Skill 的能力 |
| **SOUL.md + AGENTS.md** | 身份与行为规范分离 | 可替代 using-spec-developer 的"流程意识"注入 |

---

## 4. Claude Code 特有优势

| 能力 | 说明 | 对迁移的影响 |
|------|------|------------|
| **Hooks 系统** | 4 个生命周期事件自动触发 | 最大的适配挑战；Hermes 无 Hook，需在 Skill 流程或 AGENTS.md 中模拟 |
| **Plugin 系统** | `.claude-plugin/` 元数据、市场分发 | Hermes 无插件市场；Skill 直接文件部署 |
| **YAML 声明式触发** | frontmatter 中的 triggers/dependencies | Hermes 无声明式触发，靠 AI 自主判断 |
| **质量门控内建** | HARD GATE 阻断 + evaluator 评分 + 红线 | Hermes 无内建评分/阻断，需在提示词中模拟 |
| **Plugin Isolation** | 骨架不可改，配置叶子节点扩展 | Hermes 的 Skill 是独立的，无隔离约束，但也没统一扩展机制 |
| **上下文自动压缩（compact）** | compact 时自动触发 session-context | Hermes 依赖 memory 工具，无自动压缩恢复 |
| **TodoWrite 原生** | 任务列表内建到 UI | Hermes 需用文件系统替代 |

---

## 5. 关键差异分析

### 5.1 Hook 系统缺失 → 最大的结构性差异

cospowers 的 4 个 Hook 构成了自动化骨架：

```
SessionStart → 注入行为指南 + 恢复上下文
SessionEnd   → 经验沉淀 + checkpoint
PostToolUse  → Skill 使用统计
UserPromptSubmit → 会话数据上报
```

Hermes 无 Hook 系统。影响评估：

| Hook | 影响程度 | 替代方案 |
|------|---------|---------|
| SessionStart | 🔴 **高** | AGENTS.md 的"会话启动"流程可部分替代，但非自动触发 |
| SessionEnd | 🟡 **中** | 在 Skill 流程末尾添加显式"沉淀"步骤 |
| PostToolUse | 🟢 **低** | 通过 cronjob 定期统计，或移除此功能 |
| UserPromptSubmit | 🟢 **低** | 同上 |

### 5.2 质量门控 → 需重建核心机制

cospowers 的质量门控是多层嵌套的严格执行系统：

```
两级评审（轻量子Agent → 全量 evaluator）+ 红线一票否决 + 评分阈值
```

Hermes 无内建评分和阻断机制。适配策略：
- **方案 A**：在 Skill 提示词中内嵌评审逻辑，要求 AI 自行评分和阻断
- **方案 B**：用 `delegate_task` 派发独立的评审子代理
- **方案 C**：简化为单层评审，去掉评分制，改为 pass/fail 检查清单

### 5.3 配置系统 → 格式转换

| 维度 | Claude Code | Hermes |
|------|------------|--------|
| 格式 | JSON（cospowers.config.json） | YAML（config.yaml） |
| 扩展点 | 6 类叶子节点 | 按 Skill 需要自定义 |
| 优先级链 | config > env > 默认 | 需在 Skill 中自行实现 |

---

## 6. 总结评估

| 评估维度 | 结论 |
|---------|------|
| **Skill 定义兼容性** | 🟢 高度兼容（SKILL.md 格式相同） |
| **流程逻辑可移植性** | 🟡 中等（HARD GATE/阻断机制需重建） |
| **子代理能力** | 🟢 可映射（delegate_task 功能等价） |
| **Hook 系统替代** | 🔴 困难（最大的结构性缺口） |
| **质量门控重建** | 🟡 中等（可在提示词中模拟，但执行力弱于代码级阻断） |
| **文件操作/终端** | 🟢 等价 |
| **外部集成** | 🟡 需适配（知识轮毂 API → MCP/Web） |
| **整体适配可行性** | 🟡 **可行，需要架构级改造约 30% 的 Skill** |

**核心结论**：cospowers 约 70% 的 Skill 逻辑可直接或经轻量适配后在 Hermes 上运行，30% 需要架构级改造，主要集中在 Hook 依赖、质量门控机制和配置系统三个方面。Hermes 的 cronjob、memory、delegate_task 等特有能力可在部分场景提供更好的替代方案。
