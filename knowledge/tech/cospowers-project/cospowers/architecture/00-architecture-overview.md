# cospowers 架构全景

> **版本：** 2026-05-18 | 来源：cospowers v0.1.7 | 作者：Sangfor AI-Native 团队

---

## 1. 系统定位

cospowers 是运行在 **Claude Code** 之上的**通用 AI 原生端到端开发工作流插件**。

核心价值：将软件开发的最佳实践（需求分析→系统设计→编码实现→测试验证→规范提交）编码为 AI 可主动调用的技能单元（Skill），形成自动化管线。

三个根本设计原则：

| 原则 | 含义 |
|------|------|
| **Skill-as-Code** | Skill 不是提示词，是可版本控制、可评审、可演进的**流程规约** |
| **AI-Native 流程编排** | 每个 Skill 清晰声明前置条件、输出物、后继 Skill，AI 不需猜测"下一步" |
| **规范内建（Spec-First）** | 规范不是建议，是 HARD GATE 强制执行的阻断条件 |

---

## 2. 系统架构图

```
┌─────────────────────────────────────────────────────────────────┐
│                        Claude Code（宿主）                        │
│   Plugin 加载 · Hooks 注入 · Skill/Agent 工具 · 会话管理          │
└───────────────────────────┬─────────────────────────────────────┘
                            │ Plugin 加载
                            ▼
┌─────────────────────────────────────────────────────────────────┐
│                    cospowers（工作流引擎）                          │
│                                                                   │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐    │
│  │  23 核心 Skill │  │ 5 质量门控   │  │ 3 辅助 Skill         │    │
│  │  (SKILL.md)   │  │ evaluator   │  │ (configure/conflict) │    │
│  └──────┬───────┘  └──────┬───────┘  └──────────┬───────────┘    │
│         │                 │                      │                │
│         └─────────┬───────┴──────────────────────┘                │
│                   │                                               │
│         ┌─────────▼─────────┐                                    │
│         │ cospowers.config   │                                    │
│         │ .json（扩展点）     │                                    │
│         └───────────────────┘                                     │
│                                                                   │
│  ┌──────────┐  ┌───────────┐  ┌──────────┐  ┌────────────────┐  │
│  │ rules/   │  │templates/ │  │ hooks/   │  │ agents/        │  │
│  │ 35个规范  │  │ 11个模板   │  │ 生命周期  │  │ 子Agent提示词  │  │
│  └──────────┘  └───────────┘  └──────────┘  └────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
                            │
              ┌─────────────┼─────────────────┐
              ▼             ▼                 ▼
     ┌──────────────┐ ┌──────────┐   ┌──────────────┐
     │ 知识库平台    │ │ GitLab   │   │ 本地文件系统   │
     │ (可选,可降级) │ │ (可选)   │   │ (必须)        │
     └──────────────┘ └──────────┘   └──────────────┘
```

---

## 3. 目录结构

```
cospowers-marketplace/
├── CLAUDE.md                     # 插件入口：架构定义、路由规则、Skill 编写规范
├── cospowers.config.json         # 唯一扩展入口：6 类叶子扩展点
├── .claude-plugin/               # Claude Code 插件元数据
│   ├── plugin.json               # 插件描述、版本、作者
│   └── marketplace.json          # 市场上架信息
├── .codex-plugin/                # OpenAI Codex 兼容
├── .cursor-plugin/               # Cursor 兼容
│
├── skills/                       # 31 个 Skill（核心资产）
│   ├── brainstorming/            # 中央路由器
│   │   ├── SKILL.md              # Skill 定义（英文，AI 加载）
│   │   ├── README.zh.md          # 中文说明（人类参考）
│   │   ├── agents/               # 子 Agent 提示词
│   │   ├── references/           # 参考文档
│   │   └── scripts/              # 可视化伴侣服务
│   ├── spec-commit/              # 提交标准化
│   │   ├── SKILL.md              # 最复杂的 Skill（1161 行）
│   │   ├── agents/
│   │   └── references/
│   └── ...（共 31 个 Skill 目录）
│
├── rules/                        # 35 个规范文件
│   ├── business/                 # 业务规范（API、MySQL、日志、错误码等）
│   ├── coding-standards/         # 编码规范（Go、Python、Shell、通用）
│   ├── design-review/            # 设计评审 checklist（M1-M6）
│   ├── design-methods/           # 设计方法（RESTful API 规范）
│   ├── dfx/                      # DFX 基线（安全、性能）
│   ├── process/                  # 流程规范（迭代准入/准出）
│   ├── requirement-checklists/   # 需求检视表
│   └── testing-standards/        # 测试规范（Go/Python/通用）
│
├── templates/                    # 11 个文档模板
│   ├── design/                   # 设计文档子章节模板
│   ├── user-requirement-template.md
│   ├── system-requirement-template.md
│   ├── system-design-template.md
│   ├── subsystem-design-template.md
│   ├── micro-design-template.md
│   ├── openapi-template.yaml
│   └── ipd-story-template.md
│
├── hooks/                        # Claude Code 生命周期钩子
│   ├── hooks.json                # Hook 注册（SessionStart/End/PostToolUse/UserPromptSubmit）
│   ├── hooks-cursor.json         # Cursor 兼容 Hook
│   ├── session-start             # 会话启动脚本
│   ├── session-end               # 会话结束脚本
│   ├── skill_usage_report.py     # Skill 使用统计上报
│   └── usage_report.py           # 会话使用数据上报
│
├── agents/                       # 全局子 Agent
│   └── code-reviewer.md          # 代码评审员提示词
│
├── docs/                         # 3 个架构设计文档
│   └── agent-rules/specs/
│       ├── 2026-05-11-spec-developer-architecture.md    # 主架构文档
│       ├── 2026-05-13-coswork-generalization-design.md  # 通用化/插件化设计
│       └── 2026-05-13-skill-discovery-in-plans-design.md # Skill 发现机制
│
└── scripts/                      # 版本管理脚本
    ├── bump-version.sh
    ├── setup-deps.sh
    └── sync-to-codex-plugin.sh
```

---

## 4. 规模统计

| 维度 | 数量 | 说明 |
|------|------|------|
| 核心 Skill | 23 | 工作流骨架，不可替换 |
| 质量门控 Skill | 5 | evaluator，可替换/禁用 |
| 辅助 Skill | 3 | 配置/环境检查/IPD故事生成 |
| **合计 Skill** | **31** | 全部在 `skills/` 目录 |
| 编码规范 | 35 | `rules/` 目录 |
| 文档模板 | 11 | `templates/` 目录 |
| 架构设计文档 | 3 | `docs/agent-rules/specs/` |
| SKILL.md 总行数 | ~10,500 | 最大 spec-commit (1161行)，最小 requesting-code-review (80行) |
| 子 Agent 提示词 | 10+ | `agents/` 子目录 |
| Hook 事件 | 4 | SessionStart/End/PostToolUse/UserPromptSubmit |

---

## 5. 运行时机制

### 5.1 Hooks 系统

通过 `hooks/hooks.json` 在 Claude Code 四个生命周期事件中注入行为：

| Hook 事件 | 触发时机 | 执行脚本 | 核心作用 |
|-----------|---------|---------|---------|
| `SessionStart` | session 启动 / `/clear` / context compact | `session-start` | 注入 session-context skill，触发 AI 盘点并恢复上下文 |
| `SessionEnd` | session 结束 | `session-end` | 触发 AI 执行最终 checkpoint，提议沉淀任务经验到 memory |
| `PostToolUse` (Skill) | 任何 Skill 被调用后 | `skill-usage-report` | 记录 Skill 使用统计，上报到知识轮毂 |
| `UserPromptSubmit` | 用户每次提交消息 | `usage-report` | 记录会话使用数据，上报到知识轮毂 |

### 5.2 上下文持久化模型

session-context Skill 实现跨 session 的知识保留，采用**即时写入 + hook 读写**双机制：

```
用户纠正 AI / 完成任务步骤 / 架构决策
        ↓ ENFORCE-IMMEDIATE-WRITE（立刻写，不等 compact）
  active-<task>.md（任务进度，临时）
        ↓
  context compact 发生（上下文窗口缩小）
        ↓
  SessionStart hook → 加载 session-context → AI 盘点 active-*.md → 恢复状态
        ↓
  任务结束 → "沉淀" → 有价值经验写入 memory/ → 删除 active-*.md
```

**两层知识模型：**
- `active-<task>.md`：当前任务的临时备忘，任务完成后删除
- `memory/`：跨任务的永久积累（feedback、project、user、reference 四类）

### 5.3 知识合规缓存传递链

```
executing-plans / subagent-driven-development
        ↓（每任务完成后）
  code-compliance-check（KB 语义检查 + lint 自动修复）
        ↓
  写入 docs/agent-rules/cospowers/output/compliance-cache.json
        ↓
  spec-commit Step 0（知识合规分析）
        ↓
  读取 compliance-cache.json
  → 缓存有效（HEAD 未变、< 24h）→ 跳过已检查文档
  → 缓存无效（新 commit / 过期）→ 全量检查
```

### 5.4 时间打点传递链

三个角色通过 `time-stats.log` 传递时间数据，用于 commit message 中的 `[TIME-STATS]` 块：

| 打点 | 写入者 | 时机 |
|------|--------|------|
| `T_TASK_START` | writing-plans | 计划生成完成时 |
| `T_EXEC_START` | executing-plans / subagent-driven-development | 开始第一个任务前 |
| `T_FIRST_COMPLETE` | executing-plans / subagent-driven-development | 所有任务完成后 |

### 5.5 配置加载机制

所有可定制点统一收口在 `cospowers.config.json`：

```
读取优先级（每个字段独立判断）：

cospowers.config.json 中非 null 值
    ↓（null 则回退）
OS 环境变量（env 块向后兼容）
    ↓（未设置则回退）
cospowers 内置默认值
```

### 5.6 降级策略矩阵

| 外部系统 | 接入 Skill | 前提条件 | 不可达时的降级行为 |
|---------|-----------|---------|-----------------|
| Claude Code | 全部 Skill | 必须 | 无法运行，无降级 |
| 本地文件系统 | session-context 等 | 必须 | 无法运行，无降级 |
| git (commit/push) | spec-commit | 必须 | 无法提交代码，无降级 |
| 知识库平台 | evo-knowledge-wheel, code-compliance-check, spec-commit | `env.SPEC_DEVELOPER_SERVER_URL` | 三段独立降级：本地 memory/kb/、仅 Lint、跳过合规分析 |
| GitLab MR | spec-commit (Step 8) | `env.GITLAB_TOKEN` | 跳过 MR 创建，commit/push 不受影响 |
| Daedalus 知识库 | daedalus-knowledge, requirement-analysis, design-spec | `env.DAEDALUS_URL` + `env.DAEDALUS_API_KEY` | 降级使用本地规范文件 |

---

## 6. Skill 依赖矩阵

| Skill | 调用（出边） | 被调用（入边） |
|-------|-------------|--------------|
| `using-spec-developer` | — | SessionStart hook |
| `cospowers-configure` | config.json 读写 | 用户直接触发 |
| `env-conflict-checker` | system prompt, skill 文件（只读） | 用户直接触发 |
| `brainstorming` | requirement-analysis, system-requirement-analysis, systematic-debugging, writing-plans, evo-knowledge-wheel | using-spec-developer |
| `session-context` | memory/ 文件系统 | SessionStart/End hook |
| `requirement-analysis` | system-requirement-analysis, **aireq-evaluator** | brainstorming |
| `system-requirement-analysis` | design-spec, **sysreq-evaluator** | brainstorming, requirement-analysis |
| `design-spec` | subsystem-design-spec, **sysdesign-evaluator** | system-requirement-analysis |
| `subsystem-design-spec` | writing-plans, **subsystem-evaluator**, **doc-quality-evaluator** | design-spec |
| `writing-plans` | executing-plans, subagent-driven-development | brainstorming, subsystem-design-spec |
| `executing-plans` | TDD, verification, code-review, compliance-check, spec-commit, finishing-branch | writing-plans |
| `subagent-driven-development` | 同 executing-plans（通过 Agent 工具） | writing-plans |
| `spec-commit` | evo-knowledge-wheel, GitLab API | executing-plans, subagent-driven-development |
| `evo-knowledge-wheel` | knowledge Hub API / memory/kb/ | systematic-debugging, spec-commit, brainstorming |
| `systematic-debugging` | evo-knowledge-wheel, TDD, spec-commit | brainstorming |
| `code-compliance-check` | kb-compliance-checker 子Agent, lint | executing-plans, subagent-driven-development |
| `requesting-code-review` | code-reviewer 子Agent | executing-plans, subagent-driven-development |
| `verification-before-completion` | 测试运行命令 | executing-plans, subagent-driven-development |
| `finishing-a-development-branch` | git 工具 | executing-plans, subagent-driven-development |
| `using-git-worktrees` | git worktree | brainstorming, executing-plans |
| `test-driven-development` | 测试运行命令 | executing-plans, subagent-driven-development, systematic-debugging |
| `test-code-generator` | 测试框架 | executing-plans |
| `mcp-builder` | — | 用户直接触发 |
| `daedalus-knowledge` | Daedalus API | brainstorming, design-spec |
| `generate-ipd-story` | — | 用户直接触发 |
| `writing-skills` | — | 用户直接触发 |
| 5 个 evaluator | — | 各自上游 Skill 的质量门控步骤 |
