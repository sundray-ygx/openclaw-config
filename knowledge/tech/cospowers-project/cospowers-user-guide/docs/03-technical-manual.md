# cospowers 技术手册

> **TL;DR**: 本手册面向插件开发者和高级用户,深入解释 cospowers 的技术实现细节,包括 Hooks 系统、Session Context 机制、知识流转等核心技术。

---

## 目录

1. [Hooks 系统工作原理](#1-hooks-系统工作原理)
2. [Session Context 持久化机制](#2-session-context-持久化机制)
3. [知识流转与缓存机制](#3-知识流转与缓存机制)
4. [业务部门扩展开发指南](#4-业务部门扩展开发指南)
5. [故障排查与调试](#5-故障排查与调试)

---

## 1. Hooks 系统工作原理

### 1.1 Hooks 生命周期

cospowers 通过 Claude Code 的 Hooks 系统在关键生命周期事件中注入行为:

```mermaid
sequenceDiagram
    participant User as 用户
    participant CC as Claude Code
    participant Hook as Hook脚本
    participant Plugin as cospowers插件

    Note over User,Plugin: Session启动流程
    User->>CC: 启动新session / /clear
    CC->>Hook: SessionStart事件
    Hook->>Plugin: 加载 session-context
    Plugin->>Plugin: 盘点 active-*.md
    Plugin->>CC: 注入上下文指令
    CC->>User: 恢复对话状态

    Note over User,Plugin: Skill调用流程
    User->>CC: 发送消息
    CC->>CC: 识别需调用Skill
    CC->>Plugin: Skill工具调用
    Plugin->>CC: 执行Skill内容
    CC->>Hook: PostToolUse(Skill)事件
    Hook->>Hook: 记录Skill使用统计

    Note over User,Plugin: Session结束流程
    User->>CC: 结束session
    CC->>Hook: SessionEnd事件
    Hook->>Plugin: 触发最终checkpoint
    Plugin->>Plugin: 提议沉淀经验到memory
    Plugin->>CC: 完成清理
```

### 1.2 四个关键Hook

| Hook事件 | 触发时机 | 执行脚本 | 核心作用 |
|---------|---------|---------|---------|
| `SessionStart` | session启动 / `/clear` / context compact | `session-start` | 注入 session-context skill,恢复上下文 |
| `SessionEnd` | session结束 | `session-end` | 触发最终checkpoint,提议沉淀经验 |
| `PostToolUse` (Skill) | 任何Skill被调用后 | `skill-usage-report` | 记录Skill使用统计 |
| `UserPromptSubmit` | 用户每次提交消息 | `usage-report` | 记录会话使用数据 |

### 1.3 Hook配置文件

Hook配置位于 `hooks/hooks.json`:

```json
{
  "hooks": {
    "SessionStart": [
      {
        "command": "python hooks/session-start.py",
        "description": "Inject session-context skill"
      }
    ],
    "SessionEnd": [
      {
        "command": "python hooks/session-end.py",
        "description": "Trigger final checkpoint"
      }
    ],
    "PostToolUse": [
      {
        "command": "python hooks/skill_usage_report.py",
        "description": "Record Skill usage statistics",
        "filter": {
          "tool": "Skill"
        }
      }
    ],
    "UserPromptSubmit": [
      {
        "command": "python hooks/usage_report.py",
        "description": "Record session usage data"
      }
    ]
  }
}
```

**关键特性:**
- Hook在Claude Code进程层执行,不依赖AI上下文
- Hook脚本退出码0表示成功,非0表示失败(但不影响主流程)
- Hook执行有超时限制(默认30秒),超时会自动终止

### 1.4 Hook开发规范

如果需要开发自定义Hook,遵循以下规范:

```python
#!/usr/bin/env python3
import sys
import json

def main():
    # 1. 从stdin读取hook事件数据
    event_data = json.load(sys.stdin)

    # 2. 处理事件(不要执行耗时操作)
    # ...

    # 3. 输出结果(可选)
    # 通过stdout输出会被Claude Code记录

    # 4. 返回退出码
    sys.exit(0)  # 0=成功,非0=失败

if __name__ == "__main__":
    main()
```

**注意事项:**
- ❌ 不要在Hook中执行耗时操作(如网络请求)
- ❌ 不要修改文件系统(风险太高)
- ✅ 只做轻量级的数据记录和状态检查

---

## 2. Session Context 持久化机制

### 2.1 两层知识模型

cospowers 使用双层知识模型实现跨session的知识保留:

```
┌─────────────────────────────────────────────────────────────┐
│  第一层: active-*.md (临时任务备忘)                          │
│  - 位置: memory/active-*.md                                 │
│  - 生命周期: 任务开始 → 任务完成                              │
│  - 用途: 记录当前任务的进度、决策、待办                        │
│  - 删除时机: 任务完成后                                      │
└─────────────────────────────────────────────────────────────┘
           ↓ 任务完成后"沉淀"
┌─────────────────────────────────────────────────────────────┐
│  第二层: memory/ (永久知识积累)                               │
│  - 位置: memory/                                            │
│  - 生命周期: 永久(除非手动删除)                               │
│  - 用途: 记录跨任务的经验、反馈、决策                         │
│  - 四类: user, feedback, project, reference                │
└─────────────────────────────────────────────────────────────┘
```

### 2.2 即时写入机制(ENFORCE-IMMEDIATE-WRITE)

为了避免上下文compact导致信息丢失,cospowers 强制要求关键事件发生时**立即写入**:

```mermaid
graph TD
    A[关键事件发生] --> B{事件类型?}

    B -->|用户纠正AI| C[写入feedback memory]
    B -->|架构决策| D[写入project memory]
    B -->|任务步骤完成| E[更新active-*.md]

    C --> F[立即写入磁盘]
    D --> F
    E --> F

    F --> G[✅ 数据已持久化]

    style A fill:#e1f5fe
    style F fill:#c8e6c9
    style G fill:#2e7d32,color:#fff
```

**关键事件列表:**

| 事件类型 | 写入目标 | 触发时机 |
|---------|---------|---------|
| 用户纠正AI | `memory/feedback-*.md` | AI生成错误结果后用户纠正 |
| 架构决策 | `memory/project-*.md` | brainstorming中做出重要设计决策 |
| 术语定义 | `active-*.md` | 确定领域术语的含义 |
| 任务步骤完成 | `active-*.md` | 每个任务步骤完成后更新进度 |
| 任务完成 | 删除`active-*.md` | 所有任务完成,有价值的部分沉淀到memory |

**为什么必须立即写入?**

```
错误场景:
1. AI做出架构决策,记在脑子里(上下文)
2. 用户继续对话,上下文空间变小
3. Claude Code执行context compact
4. 架构决策信息丢失
5. 后续对话AI忘记之前的决策

正确做法:
1. AI做出架构决策
2. 立即写入memory/project-*.md
3. 用户继续对话
4. context compact发生
5. SessionStart hook加载session-context
6. AI读取memory恢复决策
7. ✅ 决策不丢失
```

### 2.3 Context Compact恢复流程

当Claude Code执行context compact时,SessionStart hook会触发恢复:

```mermaid
sequenceDiagram
    participant CC as Claude Code
    participant Hook as SessionStart Hook
    participant SC as session-context Skill
    participant Memory as memory/

    Note over CC,Memory: Context Compact发生
    CC->>Hook: SessionStart事件
    Hook->>SC: 调用session-context
    SC->>Memory: ls枚举active-*.md和memory/
    Memory->>SC: 返回文件列表
    SC->>Memory: 读取MEMORY.md和所有引用文件
    Memory->>SC: 返回内容
    SC->>SC: 判断是否恢复旧任务
    SC->>CC: 注入恢复指令
    CC->>CC: AI理解上下文
    CC->>CC: 继续对话
```

**恢复决策逻辑:**

```python
def should_resume_active_task(active_files, current_intent):
    """
    判断是否需要恢复旧任务
    """
    if not active_files:
        return False  # 无active文件,是新任务

    for active_file in active_files:
        content = read_file(active_file)
        # 检查active文件内容与当前意图的相关性
        if is_related(content, current_intent):
            return True  # 相关,恢复任务

    return False  # 不相关,开始新任务
```

### 2.4 Memory文件结构

`memory/` 目录下的四类文件:

```
memory/
├── user/
│   └── role.md              # 用户角色、偏好
├── feedback/
│   ├── 2026-05-10-go-error-handling.md  # AI错误的纠正记录
│   └── 2026-05-12-testing-approach.md   # 测试方法的反馈
├── project/
│   ├── architecture-decisions.md        # 架构决策
│   └── terminology.md                   # 领域术语定义
└── reference/
    └── external-systems.md               # 外部系统引用
```

**文件命名规范:**
- `user/*.md`: 按主题命名(如`role.md`, `preferences.md`)
- `feedback/*.md`: `YYYY-MM-DD-<topic>.md`
- `project/*.md`: 按主题命名(如`architecture-decisions.md`)
- `reference/*.md`: 按系统/工具命名(如`external-systems.md`)

---

## 3. 知识流转与缓存机制

### 3.1 知识合规缓存传递链

为了避免重复检查同一份规范文档,cospowers 设计了缓存传递机制:

```mermaid
graph TD
    A[executing-plans / subagent-driven-development] --> B[每任务完成后]

    B --> C[code-compliance-check]
    C --> D[检查KB语义规范]
    D --> E[检查Lint规范]
    E --> F[写入缓存]

    F --> G["docs/agent-rules/cospowers/output/<br/>compliance-cache.json"]

    G --> H[spec-commit Step 0]

    H --> I{缓存有效性检查}
    I -->|有效| J[跳过已检查文档]
    I -->|无效| K[全量检查]

    J --> L[继续提交]
    K --> L

    style C fill:#e1f5fe
    style G fill:#fff3e0
    style H fill:#e8f5e9
```

**缓存有效性判断:**

```json
{
  "cache_key": "abc123...",
  "git_head": "commit-sha-xyz",
  "timestamp": "2026-05-16T10:30:00Z",
  "valid_until": "2026-05-17T10:30:00Z",
  "checked_documents": [
    {
      "path": "rules/coding-standards/go-standards.md",
      "hash": "md5-abc...",
      "rules_checked": 12,
      "violations": []
    }
  ]
}
```

**失效条件:**
- Git HEAD变更(新commit)
- 缓存时间超过24小时
- 规范文件内容变更(hash不匹配)

### 3.2 时间打点传递链

为了在commit message中生成`[TIME-STATS]`块,三个角色通过`time-stats.log`传递时间数据:

```mermaid
sequenceDiagram
    participant WP as writing-plans
    participant Exec as executing-plans/subagent
    participant SC as spec-commit

    WP->>WP: 计划生成完成
    WP->>Exec: T_TASK_START = "2026-05-16T10:00:00Z"

    Exec->>Exec: 开始第一个任务
    Exec->>Exec: T_EXEC_START = "2026-05-16T10:05:00Z"

    Exec->>Exec: 所有任务完成
    Exec->>Exec: T_FIRST_COMPLETE = "2026-05-16T10:45:00Z"

    Exec->>SC: 传递时间数据
    SC->>SC: 生成[TIME-STATS]块
    SC->>SC: 总耗时 = T_FIRST_COMPLETE - T_TASK_START
```

**时间数据用途:**
- 分析不同类型任务的耗时分布
- 优化工作流程
- 项目管理参考

### 3.3 知识库搜索机制

`evo-knowledge-wheel` Skill 实现知识库搜索与贡献:

```mermaid
graph TD
    A[遇到技术问题] --> B[evo-knowledge-wheel]

    B --> C{SPEC_DEVELOPER_SERVER_URL<br/>已配置?}

    C -->|是| D[远程模式]
    C -->|否| E[本地降级模式]

    D --> F[搜索远程Hub]
    F --> G{找到匹配?}

    G -->|Capsule| H[直接应用方案]
    G -->|Recipe| I[执行Recipe步骤]
    G -->|Gene| J[基于Gene生成实现]
    G -->|无匹配| K[继续传统方式]

    E --> L[搜索memory/kb/]
    L --> M{找到匹配?}
    M -->|是| N[应用本地知识]
    M -->|否| K

    H --> O[记录消费事件]
    I --> O
    J --> O
    N --> P[继续开发]

    K --> Q[问题解决后]
    Q --> R{是否贡献?}
    R -->|满足条件| S[贡献到Hub]
    R -->|不满足| P

    style D fill:#e8f5e9
    style E fill:#fff3e0
    style H fill:#c8e6c9
    style S fill:#e1f5fe
```

**贡献条件(必须同时满足):**
1. 问题属于Bug/配置陷阱/框架未文档用法
2. 解决过程需要用户多次指导或AI多次失败

**原因**: 避免贡献过于简单的问题,保持知识库质量。

---

## 4. 业务部门扩展开发指南

### 4.1 Plugin目录结构

业务部门Plugin的标准目录结构:

```
<dept>-cospowers-plugin/
├── .claude-plugin/
│   └── plugin.json                    # Plugin元数据(必须)
├── skills/                            # A类:流程型Skill
│   ├── <dept>-go-service-dev/
│   │   └── SKILL.md                   # 开发SOP
│   ├── <dept>-db-debugging/
│   │   └── SKILL.md                   # 排障Skill
│   ├── <dept>-unit-test/
│   │   └── SKILL.md                   # 单测Skill
│   └── <dept>-aireq-evaluator/
│       └── SKILL.md                    # B类:评估器Skill
├── templates/                          # B类:文档模板
│   ├── system-requirement-template.md
│   └── system-design-template.md
├── rules/                              # B类:规范目录
│   ├── coding-standards/
│   │   └── <lang>-standards.md
│   ├── design-review/
│   │   └── <dept>-checklist.md
│   └── dfx/
│       └── <dept>-baseline.md
├── cospowers.config.patch.json        # 配置覆盖片段
└── README.md                           # Plugin说明
```

### 4.2 Plugin元数据格式

`.claude-plugin/plugin.json` 示例:

```json
{
  "name": "sangfor-backend-cospowers",
  "description": "深信服后端团队的 cospowers 扩展包:包含Go编码规范、数据库排障流程、安全评估器",
  "version": "1.2.0",
  "author": {
    "name": "深信服后端研发部",
    "team": "云安全团队"
  },
  "cospowers": {
    "extends": "cospowers",
    "cospowersVersion": ">=0.1.3"
  },
  "keywords": [
    "cospowers-extension",
    "sangfor",
    "backend",
    "go",
    "evaluator"
  ],
  "repository": "git@git.sangfor.com:ai-native/sangfor-backend-cospowers-plugin.git"
}
```

**关键字段说明:**
- `cospowers.extends`: 必须为 `"cospowers"`,声明这是扩展Plugin
- `cospowers.cospowersVersion`: 声明兼容的最低版本,防止版本不兼容

### 4.3 配置覆盖文件

`cospowers.config.patch.json` 示例:

```json
{
  "_comment": "深信服后端团队 cospowers 配置覆盖片段",
  "_dept": "sangfor-backend",
  "_version": "1.2.0",

  "templates": {
    "system-requirement": "{{PLUGIN_ROOT}}/templates/system-requirement-template.md",
    "system-design": "{{PLUGIN_ROOT}}/templates/system-design-template.md"
  },

  "rules": {
    "coding-standards": "{{PLUGIN_ROOT}}/rules/coding-standards/",
    "design-review": "{{PLUGIN_ROOT}}/rules/design-review/",
    "dfx": "{{PLUGIN_ROOT}}/rules/dfx/"
  },

  "evaluators": {
    "aireq": "sangfor-aireq-evaluator",
    "sysreq": "sangfor-sysreq-evaluator",
    "sysdesign": "sangfor-sysdesign-evaluator"
  },

  "kb": {
    "skill": "sangfor-kb-query"
  },

  "env": {
    "SPEC_DEVELOPER_SERVER_URL": "http://daedalus.sangfor.com:9008",
    "GITLAB_TOKEN_PATH": "/run/secrets/gitlab-token"
  }
}
```

**占位符处理:**
- `{{PLUGIN_ROOT}}`: 安装时自动替换为实际路径
- 未覆盖的字段保持cospowers默认值

### 4.4 开发流程型Skill(A类)

**开发SOP Skill示例:**

```markdown
# sangfor-go-service-dev

**Skill 标识**: `sangfor-go-service-dev`

## 触发时机
用户开发深信服内部的Go微服务时,在 `writing-plans` 后、`executing-plans` 前,由用户或流程显式调用。

## 核心内容

### 项目结构约定
```
service-name/
├── cmd/
│   └── main.go           # 入口,调用internal层
├── internal/
│   ├── handler/          # HTTP handler
│   ├── service/          # 业务逻辑
│   ├── repository/       # 数据访问
│   └── model/            # 领域模型
├── pkg/                  # 可被外部引用的公共包
└── api/
    └── proto/            # gRPC proto定义
```

### Repository Pattern 写法

✅ **正确示例:**
```go
// internal/repository/user_repository.go
type UserRepository interface {
    FindByID(ctx context.Context, id string) (*model.User, error)
    Create(ctx context.Context, user *model.User) error
}

type userRepositoryImpl struct {
    db *sql.DB
}

func (r *userRepositoryImpl) FindByID(ctx context.Context, id string) (*model.User, error) {
    // 通过Repository层访问DB
    // 禁止在handler层直接调DB
}
```

❌ **禁止模式:**
```go
// BAD: handler层直接调DB
func (h *Handler) GetUser(w http.ResponseWriter, r *http.Request) {
    db.Query("SELECT * FROM users WHERE id = ?", id) // ❌ 禁止
}
```

### 内部SDK使用
- 使用 `github.com/sangfor/internal-go-sdk` 进行日志、监控、追踪
- 日志格式: JSON,字段必须包含 `trace_id`, `span_id`, `service_name`
- 错误码: 使用内部错误码规范(见 `rules/coding-standards/error-codes.md`)

### 禁止模式清单
- ❌ 禁止goroutine泄露(每个goroutine必须有退出路径)
- ❌ 禁止裸panic(必须recover并转换为业务错误码)
- ❌ 禁止在handler层直接访问DB
- ❌ 禁止使用全局变量存储请求状态

## 下一步
用户确认后,返回 `executing-plans` 或 `subagent-driven-development` 继续执行。
```

### 4.5 开发评估器Skill(B类)

**评估器Skill示例:**

```markdown
# sangfor-sysdesign-evaluator

**Skill 标识**: `sangfor-sysdesign-evaluator`

## 前置条件
- 内置 `sysdesign-evaluator` 已完成评审,评分 ≥ B (80)
- 或:本评估器完全替换内置评估器(配置 `evaluators.sysdesign: "sangfor-sysdesign-evaluator"`)

## 追加规则清单(SANGFOR-01 ~ SANGFOR-10)

| 规则编号 | 检查内容 | 严重级别 | 扣分权重 |
|---------|---------|---------|---------|
| SANGFOR-01 | 架构设计是否遵循内部微服务规范(Repository-Service-Handler分层) | 阻断 | 10 |
| SANGFOR-02 | 是否使用内部SDK进行日志、监控、追踪 | 阻断 | 10 |
| SANGFOR-03 | 错误处理是否使用内部错误码规范 | 警告 | 5 |
| SANGFOR-04 | 数据库表设计是否符合内部命名规范(snake_case,软删除字段) | 警告 | 5 |
| SANGFOR-05 | API接口是否定义了正确的权限控制 | 阻断 | 10 |
| SANGFOR-06 | 是否考虑了多租户隔离(如适用) | 警告 | 5 |
| SANGFOR-07 | DFX可用性指标是否符合内部基线(99.95%) | 阻断 | 10 |
| SANGFOR-08 | 性能指标是否符合内部基线(P99 < 100ms) | 警告 | 5 |
| SANGFOR-09 | 是否设计了限流和熔断机制 | 警告 | 5 |
| SANGFOR-10 | 安全设计是否符合内部安全规范(加密、鉴权) | 阻断 | 10 |

## 评分方式
- 继承内置 `sysdesign-evaluator` 的基础分
- SANGFOR规则追加扣分
- 最终综合分 ≥ B 才通过

## 输出格式
与内置评估器相同:按规则逐项输出(✅/⚠️/❌),加权评分,红线判定。
```

### 4.6 Plugin安装流程

```mermaid
sequenceDiagram
    participant User as 用户
    participant CC as Claude Code
    participant Plugin as Plugin仓库
    participant Config as cospowers.config.json

    User->>CC: /plugin install git@...plugin.git
    CC->>Plugin: clone仓库
    Plugin->>CC: 下载完成
    CC->>CC: 解析plugin.json
    CC->>User: 展示Plugin信息

    User->>User: 运行 cospowers-configure
    User->>Config: 选择"导入部门Plugin配置"
    Config->>Plugin: 读取cospowers.config.patch.json
    Plugin->>Config: 返回配置片段
    Config->>Config: merge到cospowers.config.json
    Config->>User: 展示变更摘要
    User->>User: 确认应用

    User->>CC: /env-conflict-checker
    CC->>CC: 检查环境冲突
    CC->>User: ✅ 无冲突

    Note over User,Config: Plugin安装完成,立即生效
```

---

## 5. 故障排查与调试

### 5.1 常见问题诊断

**问题1: Skill没有被调用**

检查步骤:
```bash
# 1. 确认Plugin已安装
/plugin list | grep cospowers

# 2. 确认Skill在列表中
# (Skill会自动出现在system-reminder中)

# 3. 检查触发条件是否匹配
# 阅读Skill的"触发时机"章节

# 4. 强制调用Skill
/skill-name
```

**问题2: Hook执行失败**

检查步骤:
```bash
# 1. 检查Hook脚本路径
cat .claude/settings.json | grep hooks

# 2. 手动测试Hook脚本
python hooks/session-start.py < test_event.json

# 3. 检查Hook日志
tail -f ~/.claude/logs/hooks.log
```

**问题3: Memory没有持久化**

检查步骤:
```bash
# 1. 确认memory目录存在
ls -la memory/

# 2. 检查active-*.md是否生成
ls -la memory/active-*.md

# 3. 确认触发了关键事件(用户纠正、架构决策等)
# 这些事件会触发ENFORCE-IMMEDIATE-WRITE
```

### 5.2 调试技巧

**启用调试日志:**

```bash
# 设置环境变量
export COSPOWERS_DEBUG=true

# 或在cospowers.config.json中配置
{
  "debug": true,
  "logLevel": "debug"
}
```

**查看Skill执行流程:**

```bash
# 查看Skill使用统计
cat ~/.claude/logs/skill-usage.log

# 查看时间打点
cat docs/agent-rules/cospowers/output/time-stats.log

# 查看合规缓存
cat docs/agent-rules/cospowers/output/compliance-cache.json
```

**手动触发Session Context恢复:**

```bash
# 强制触发session-context
/session-context
```

### 5.3 性能优化建议

**优化1: 减少不必要的知识库查询**

如果不需要知识库功能,禁用远程查询:

```json
{
  "env": {
    "SPEC_DEVELOPER_SERVER_URL": null
  }
}
```

此时 `evo-knowledge-wheel` 会自动降级到本地模式。

**优化2: 调整评估器严格程度**

对于探索性项目,可以适度放宽评估器:

```json
{
  "evaluators": {
    "sysdesign": false  // 禁用sysdesign-evaluator
  }
}
```

**⚠️ 警告**: 禁用评估器会降低文档质量,仅建议在探索性项目中使用。

**优化3: 使用Subagent执行模式**

对于复杂项目,推荐使用 `subagent-driven-development`:
- 每个任务独立子Agent,避免上下文膨胀
- 任务间自动review,质量问题早期发现
- 失败任务可以单独重试,不影响其他任务

---

## 总结

本技术手册涵盖了cospowers的核心技术实现:

1. **Hooks系统**: 四个生命周期事件注入点
2. **Session Context**: 两层知识模型+即时写入机制
3. **知识流转**: 缓存传递链+时间打点传递链
4. **扩展开发**: Plugin目录结构+开发流程+安装流程
5. **故障排查**: 常见问题诊断+调试技巧+性能优化

**关键设计原则:**
- **Plugin Isolation**: 核心不可改,扩展点可定制
- **ENFORCE-IMMEDIATE-WRITE**: 关键事件立即持久化
- **缓存传递**: 避免重复检查,提升效率
- **降级机制**: 远程服务不可用时自动降级到本地

**下一步建议:**
- 阅读[设计哲学](02-design-philosophy.md)理解为什么这样设计
- 尝试开发一个简单的业务部门Plugin
- 参与cospowers社区讨论和贡献

---

## 📚 延伸阅读

- [快速上手指南](01-quick-start-guide.md) - 从实践中理解技术
- [设计哲学](02-design-philosophy.md) - 深入理解设计决策
- [官方架构文档](https://git.sangfor.com/ai-native/cospowers/cospowers/blob/main/docs/agent-rules/specs/) - 查看完整设计文档
- [业务部门扩展指南](https://git.sangfor.com/ai-native/cospowers/cospowers/blob/main/docs/agent-rules/specs/2026-05-13-coswork-generalization-design.md) - 详细扩展开发指南

---

*最后更新: 2026-05-16*
