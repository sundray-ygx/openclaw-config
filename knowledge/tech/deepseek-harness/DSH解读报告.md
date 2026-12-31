# DeepSeek Harness (DSH) 深度解读报告

> 报告日期：2026-08-14 ｜ 数据来源：GitHub 仓库真实抓取 ｜ 视角：平衡（架构有深度，不逐行分析代码）

---

## 一、DSH 是什么？

**一句话：DSH 是 DeepSeek 开源的 AI 智能体框架（Agent Harness），核心理念是"一切皆插件"。**

展开说：

- **名字**：DeepSeek Harness，简称 `dsh`
- **定位**：开源 Agent Harness —— 不是"模型"，而是让模型变成"能干活的智能体"的那层**软件骨架**
- **类比**：如果 DeepSeek 的 LLM 是"大脑"，DSH 就是"身体+神经系统+手脚"——它决定了 AI 如何看文件、执行命令、调用工具、管理会话
- **开发者**：DeepSeek AI（深度求索）
- **发布时间**：2026-08-13 公开
- **开源地址**：https://github.com/deepseek-ai/deepseek-harness
- **许可证**：MIT（最宽松的开源协议之一，商用无限制）
- **技术栈**：TypeScript（主框架）+ Python SDK
- **当前状态**：v0.1.0-rc.5，**开发者预览**阶段，明确提示"会有破坏性变更"
- **热度**：发布约 24 小时内 GitHub Star 突破 **78,871** ⭐

### 这个 Star 数意味着什么？

作为参照：Claude Code（Anthropic 官方 CLI Agent）发布数月累计约 30K Star，OpenHands（知名开源 Agent 框架）积累约半年达到 50K。DSH 一天内的关注度，说明市场对"DeepSeek 出品 + 插件化 Agent 架构"的高度期待。

---

## 二、解决了什么问题？

### 2.1 行业痛点

当前 AI Agent 领域面临三个核心矛盾：

| 痛点 | 具体表现 |
|---|---|
| **① 架构僵化** | 现有 Agent 工具（Cursor、Cline 等）功能耦合在核心代码中，想替换一个模型、换一个沙箱、加一个自定义工具，需要 fork 改源码 |
| **② 扩展困难** | 开发者想加"网页搜索""数据库查询""自定义审批流"等能力时，缺乏标准化的插件接口，每个工具的接入方式都不同 |
| **③ 不可组合** | 企业需要"用 A 的代码执行 + B 的模型 + C 的权限策略"，但现有工具的各层是焊死的，无法像积木一样自由拼装 |

### 2.2 DSH 的解法：一切皆插件

DSH 的根本设计决策是：**框架本身没有不可替代的核心（no privileged core）**。

- 模型适配器是插件 → 可换任意 LLM
- 工具注册表是插件 → 可加任意自定义工具
- 会话日志是插件 → 可换存储后端（JSONL / SQLite）
- **Agent 循环本身也是插件** → 连"AI 怎么思考和行动"的逻辑都可以替换
- 沙箱、权限策略、文件系统访问 → 全部可替换

这意味着你不需要改 DSH 的源码——只需要**在旁边挂一个插件**，就能替换或增强任何能力。

### 2.3 类比理解

| 传统 Agent 工具 | DSH |
|---|---|
| 一台焊死的笔记本电脑 | 一套**乐高积木**，每个零件都能拆换 |
| 想换 GPU？得拆主板 | 想换模型？挂个插件就行 |
| 想加外设？看有没有接口 | 想加工具？按标准写个插件 |

---

## 三、技术架构深度解读

### 3.1 整体架构一览

```
┌─────────────────────────────────────────────────┐
│                  用户交互层                       │
│   Web UI  │  CLI Headless  │  Python SDK  │ ACP  │
├─────────────────────────────────────────────────┤
│                Profile 组合层                     │
│    Profile = 有序的 Bundle 栈 + 用户覆盖           │
├─────────────────────────────────────────────────┤
│              Cordis 插件框架层                     │
│  插件注册 · 服务发现 · 事件总线 · 生命周期管理       │
├─────────────────────────────────────────────────┤
│                 核心能力层                         │
│ Session │ Tools │ Agent Loop │ LLM │ FS │ Shell  │
│ System Prompt │ Sandbox │ Subagent │ Goal │ ...  │
├─────────────────────────────────────────────────┤
│              底层运行时                           │
│    Node.js (TS) │ Python SDK │ Landlock 沙箱      │
└─────────────────────────────────────────────────┘
```

### 3.2 Cordis 框架：插件间的"操作系统"

DSH 的底层引擎叫 **Cordis**（来自 `cordiverse/cordis`），这是一套独立的插件框架，设计思想来自论文《A Programming Paradigm for Spatiotemporal Composability》（时空可组合性的编程范式）。

Cordis 的 5 个核心理念（通俗版）：

| 理念 | 通俗解释 | 类比 |
|---|---|---|
| **插件 = Service 实现** | 每个插件是一个"服务提供者"，实现某个接口 | 每个 USB 设备都遵循 USB 标准 |
| **Context = 服务仓库** | 有一个中心仓库（ctx），插件通过 key（如 `ctx.tools`、`ctx.llm`）找到彼此 | 操作系统的设备管理器 |
| **inject 声明依赖** | 插件声明"我需要哪些服务"，框架自动按依赖排序加载 | 即插即用，系统自动识别 |
| **Typed Events 通信** | 插件之间通过类型安全的事件通信（4种模式） | 消息总线 / 事件订阅 |
| **注册是可逆的** | 所有注册（工具、事件监听等）在插件卸载时自动清理 | USB 拔出后系统自动注销设备 |

**4 种事件分发模式**：

| 模式 | 行为 | 用途 |
|---|---|---|
| `emit` | 观察者模式，按注册顺序通知 | 日志、监控 |
| `waterfall` | 环形中间件，每个监听器可以修改数据再传递 | 请求拦截、策略注入 |
| `parallel` | 所有监听器并行执行 | 批量通知 |
| `serial` | 按顺序串行执行，有返回值 | 有序决策链 |

> **关键设计：waterfall 是 DSH 的核心扩展机制。** 比如你想在模型请求前加一道"敏感信息过滤"，只需注册一个 `agent/pre-step` 的 waterfall 监听器，拦截请求 → 过滤 → 调用 `next()` 传递。

### 3.3 核心概念地图

#### Profile 与 Bundle：分层配置系统

DSH 的运行实例是一棵插件树，启动时从有序的层叠组合而来：

```
启动顺序（后者覆盖前者）：
┌──────────────────┐
│  Bundle 1: base  │  ← 模型适配器、工具、持久化、沙箱、权限（所有 Profile 的基础层）
├──────────────────┤
│  Bundle 2: web   │  ← Web UI（或 headless 无界面运行）
├──────────────────┤
│ Profile 覆盖层    │  ← 用户自己的 cordis.patch.yml
├──────────────────┤
│ Home 覆盖层       │  ← 全局用户覆盖
├──────────────────┤
│ --patch 临时覆盖  │  ← 命令行参数覆盖
└──────────────────┘
```

- **Profile**：一个命名的组合方案，列出它叠加哪些 Bundle
- **Bundle**：一组插件配置的打包格式，可被任何 Profile 引用
- **预置 Profile**：`web`（带 Web 界面）和 `headless`（无界面一次性执行）

#### Capability Seam：可替换能力接口

这是 DSH 最核心的架构概念。一个 "Seam"（缝隙/接缝）包含三个角色：

```
   ┌─────────────────────┐
   │  Service Definition  │  ← 接口定义（"我提供什么能力"）
   │  例：ShellExecutor    │
   └──────────┬──────────┘
              │ 实现
   ┌──────────▼──────────┐
   │  Service Provider    │  ← 具体实现（"我怎么提供"）
   │  例：bash-local /     │
   │  bash-sandbox        │
   └──────────┬──────────┘
              │ 调用
   ┌──────────▼──────────┐
   │  Consumer            │  ← 使用者（"谁在用"）
   │  例：tool-bash        │
   │  （模型面对的工具）    │
   └─────────────────────┘
```

**为什么这很重要？** 因为换一个 Provider，整个产品行为就变了：

- 把 `bash-local`（本地执行）换成 `bash-sandbox`（沙箱执行）→ 所有 Bash 命令自动在隔离环境运行
- 把文件系统 Provider 指向远程机器 → Bash、终端、LSP 全跟着走，无需改任何其他代码
- 把子 Agent Provider 换成"在另一个产品中委派一轮"→ 子任务调度方式完全改变

> **一句话：Seam 是 DSH 实现"换一个零件，整条产线适配"的关键机制。**

#### Session Log：唯一的真相来源

DSH 的会话日志（Session Log）是 append-only（只追加）的事件流，是**模型上下文的唯一来源**。

- **模型看到的一切，都必须可从日志重建**（运行时不变式保证）
- 分支（Fork）、恢复（Resume）、回放（Transcript）、遥测、持久化 → 全部从这个流派生
- 这意味着：你随时可以重放一个 Agent 会话，看到模型当时看到了什么

#### Agent Loop：从输入到输出的完整链路

一个 **Turn（回合）** 的执行流程：

```
Turn 开始
  │
  ▼
领取输入消息 ──────────────────────────────┐
  │                                        │
  ▼                                        │
组装 System Prompt + 工具 Schema           │
  │                                        │
  ▼                                        │
agent/pre-step（拦截/重写/拒绝）             │
  │ ← 可拒绝此轮                            │
  ▼                                        │
Step 开始                                   │
  │                                        │
  ├─► 将消息追加到 Session Log              │
  ├─► 从日志推导模型历史                      │
  ├─► 发送给 LLM ──► 流式返回                │
  ├─► 模型调用工具 ──► tools/pre-execute     │
  │                    ├─► tools/execute    │
  │                    └─► tools/post-execute│
  │                                         │
  ▼                                         │
Step 结束                                    │
  │                                         │
  ├─ 还有工具要执行？──► 是 ─────────────────┘
  │
  ▼
agent/turn-stopping（串行决策，无 next()）
  │
  ▼
Turn 结束
```

**三个层次的循环**：

| 概念 | 定义 |
|---|---|
| **Turn（回合）** | 一次输入的完整处理，包含零或多个 Step |
| **Step（步骤）** | 一次模型请求 + 其触发的所有工具调用 |
| **Round（轮次）** | 外层策略迭代（如 Goal Round），包含一个 Turn |

#### Goal：持久化任务目标

DSH 有一个 "Goal"（目标）概念——一个绑定到会话的**持久化完成目标**，具有 `active / paused / blocked / complete` 四个状态。

- Goal 不是调度器，是**状态**：会话日志仍然是唯一真相来源
- `blocked` 状态携带策略码和解释
- Goal Round（目标轮次）= 驱动器为目标物化的一次 Turn
- 自动执行需要人类授权激活（`armed`），避免 AI 无限自动循环

#### Ralph Loop：多轮自动迭代

DSH 还包含一个 "Ralph Loop"——一种**前台全新 Agent 工作流**：

- 向一个**不可变目标**反复派生全新的子 Agent（无父对话上下文）
- 每轮之间通过共享工作区和**有界结构化交接报告（Ralph Handoff）**传递状态
- 适用于"反复尝试直到完成"的任务（如自动修 Bug）

### 3.4 工具与能力生态

DSH 目前内置的核心能力包（基于 `packages/` 目录）：

| 类别 | 包 | 说明 |
|---|---|---|
| **Shell** | bash-local, bash-sandbox, pwsh | Shell 命令执行，POSIX/Windows 双栈 |
| **文件系统** | fs-local, fs-sandbox | 文件读写，带权限策略 |
| **终端** | terminal | 持久化终端会话（PTY） |
| **代码运行** | code-runtime | 代码执行沙箱 |
| **Web** | tool-web | 网页搜索与抓取 |
| **LLM** | llm-deepseek, llm-replay, llm-pi-ai | 模型适配器 |
| **子Agent** | subagent-inprocess | 子任务委派 |
| **工作流** | workflow | 后台工作线程 |
| **MCP** | mcp | Model Context Protocol 客户端 |
| **会话** | session, session-query, session-persistence | 会话存储、查询、持久化 |
| **技能** | skill | 技能提供者注册 + 本地实现 + 目录加载 |
| **计划** | plan, todo | 计划模式与任务清单 |
| **目标** | goal | 持久化目标管理 |
| **压缩** | compaction-basic | 上下文压缩 |
| **沙箱** | sandbox-local, sandbox-windows-acl | 进程隔离（Linux Landlock / Windows ACL） |
| **凭据** | credentials-local | 凭据管理 |
| **遥测** | session-telemetry-otel | OpenTelemetry 遥测 |
| **E2B** | e2b | E2B 云沙箱 POC |
| **身份** | identity | 匿名身份 |

---

## 四、应用场景

### 4.1 软件开发（核心场景）

DSH 最直接的应用是作为 AI 编程助手：

- **代码编写**：Agent 可以读写工作区文件、运行命令、执行测试
- **代码审查**：通过 Python SDK 接入 CI/CD 流水线，自动审查 PR
- **自动修 Bug**：Headless 模式 + Ralph Loop，反复尝试修复失败测试
- **仓库探索**：让 Agent 分析陌生代码库，识别主要包和架构

> 示例命令：`python examples/jsonrpc-agent/minimal.py --workspace /path/to/repo "Inspect the repository and fix the failing tests."`

### 4.2 自动化任务执行（Headless 模式）

```sh
dsh --profile headless "run the tests"
```

- 一次性创建会话 → 执行任务 → 输出结果 → 退出
- 无需 Web UI，适合服务器端批量任务
- 可接入定时任务、CI/CD 触发

### 4.3 编程接入（SDK 与协议）

| 接口 | 适用场景 |
|---|---|
| **Python SDK** | 在自己的 Python 程序中嵌入 Agent 能力 |
| **JSON-RPC** | 远程调用 Agent，适合分布式系统 |
| **ACP**（Agent Client Protocol）| 自动化服务器，支持会话/权限/取消 |

```python
from deepseek_harness import DeepSeekHarness

with DeepSeekHarness(
    provider="deepseek-official",
    model="deepseek-v4-flash",
    workspace="/path/to/workspace",
) as harness:
    result = harness.run("Fix the failing tests.", session_id="task-001")
    print(result.final_response)
```

### 4.4 企业级定制

得益于插件化架构，DSH 天然适合企业定制：

- **权限审批流**：通过 `tools/pre-execute` waterfall 事件，在工具执行前注入企业审批策略
- **审计合规**：Session Log 是 append-only 事件流，天然满足审计需求
- **模型替换**：挂载自有模型适配器，不依赖 DeepSeek API
- **隔离执行**：Linux Landlock / Windows ACL 沙箱，限制 Agent 的文件系统和进程权限
- **遥测监控**：OpenTelemetry 集成，全链路追踪 Agent 行为

### 4.5 自我修改

DSH 有一个独特能力——`web-cordis` 示例展示了 Agent 可以**检查和修改自己的 Cordis 插件树**。这意味着 Agent 可以在运行时调整自己的能力和行为。

---

## 五、如何使用？

### 方式一：Web UI（最快上手）

```sh
# 前提：安装 Node.js 22+
npx @deepseek-ai/dsh web
```

打开浏览器访问 `http://127.0.0.1:3080`：

1. **Settings → Models**：输入 DeepSeek API Key
2. **Choose workspace**：选择项目目录
3. **发送任务**：直接聊天，Agent 会读写文件、运行命令、维护计划

### 方式二：Headless 模式（服务器端）

```sh
dsh --profile headless "your task description"
```

适合 CI/CD、定时任务、批处理。

### 方式三：Python SDK（编程集成）

```sh
pip install deepseek-harness-sdk
```

```python
from deepseek_harness import DeepSeekHarness

with DeepSeekHarness(
    provider="deepseek-official",
    model="deepseek-v4-flash",
    max_tokens=49152,
    cwd="/path/to/workspace",
    session_root="/path/to/sessions",
) as harness:
    result = harness.run("Fix the failing tests.", session_id="task-001")
    print(result.final_response)
```

### 方式四：从源码运行（开发者）

```sh
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

### 方式五：覆盖配置（高级用户）

```sh
# 查看当前插件树
dsh --profile web --dump-config

# 临时加载自定义配置
dsh web --patch my-custom-patch.yml

# 安装外部插件
dsh plugin --profile web @some-org/my-dsh-plugin
```

---

## 六、与竞品对比

| 维度 | DSH | Claude Code | Cursor | OpenHands | Cline |
|---|---|---|---|---|---|
| **开源** | ✅ MIT | ❌ 闭源 | ❌ 闭源 | ✅ MIT | ✅ MIT |
| **架构** | 一切皆插件 | 封闭单体 | IDE 集成 | Agent 框架 | VS Code 插件 |
| **模型绑定** | 任意（插件化）| Claude 限定 | 多模型 | 多模型 | 多模型 |
| **扩展机制** | Cordis 插件系统 | 无公开插件 | 无 | 有 | 有 |
| **Web UI** | ✅ 内置 | ❌ | ✅（编辑器）| ✅ | ❌ |
| **Headless** | ✅ | ✅ | ❌ | ✅ | ❌ |
| **SDK** | Python + JSON-RPC | ❌ | ❌ | Python | ❌ |
| **沙箱隔离** | Landlock / ACL | ❌ | ❌ | Docker | ❌ |
| **会话审计** | append-only 日志 | ❌ | ❌ | 有 | ❌ |
| **自我修改** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **成熟度** | 开发者预览 | 生产级 | 生产级 | 较成熟 | 成熟 |

**DSH 的差异化优势**：
1. **架构最彻底的插件化**——连 Agent Loop 本身都是插件
2. **企业级特性内置**——沙箱、审计、权限策略开箱即用
3. **多接口齐备**——Web UI + CLI + Python SDK + ACP，覆盖全场景
4. **MIT 协议**——最宽松，商用零顾虑

**DSH 的劣势**：
1. **极早期**——开发者预览，API 不稳定
2. **生态空白**——插件市场尚未形成
3. **学习曲线**——Cordis 框架需要理解，不是拿来就能用
4. **文档侧重架构师**——普通用户上手成本高

---

## 七、对行业的影响与判断

### 7.1 为什么一天 78K Star？

三个原因叠加：

1. **DeepSeek 品牌效应**——V3/R1 建立的信任，市场预期"DeepSeek 出品必属精品"
2. **架构方向正确**——"一切皆插件"是 AI Agent 框架演进的正确方向，解决了行业实际痛点
3. **开源 + MIT**——在 Agent 框架普遍闭源/限制性开源的当下，MIT 协议是最大诚意

### 7.2 对行业的三个影响

**① Agent 框架从"工具"向"平台"演进**

DSH 的 Cordis 架构本质上是一个 Agent 操作系统。如果成功，它将催生一个类似 VS Code 插件市场的 DSH 插件生态（`dsh-plugin` 话题已就绪）。

**② 插件化成为 Agent 框架标准**

DSH 的设计会推动其他 Agent 框架跟进插件化——模型可替换、工具可替换、Agent 循环可替换。未来的 Agent 框架如果不支持插件化，将很难竞争。

**③ 企业 Agent 的安全基线被拉高**

DSH 内置的 Landlock/ACL 沙箱、append-only 审计日志、权限审批策略，为"企业可接受的 AI Agent"设定了安全基线。其他框架如果不提供这些能力，将难以进入企业市场。

### 7.3 对 DeepSeek 的战略意义

DSH 是 DeepSeek 从"模型公司"向"AI 基础设施公司"转型的关键一步：

- 模型层：DeepSeek-V3/V4/R1（已有竞争力）
- **框架层：DSH（补齐 Agent 基础设施）**
- 应用层：Web UI、企业定制（未来）

通过开源框架，DeepSeek 可以：
- 锁定开发者心智
- 建立生态壁垒（插件生态）
- 降低使用 DeepSeek 模型的门槛（DSH 默认适配 DeepSeek API）

---

## 八、局限性与风险

| 风险 | 说明 |
|---|---|
| **稳定性** | 开发者预览阶段，"THERE WILL BE COMPATIBILITY-BREAKING CHANGES"，不应在生产环境使用 |
| **生态冷启动** | 目前插件市场空白，78K Star 大多是"观望者"而非"使用者" |
| **Cordis 学习成本** | Cordis 不是主流框架，理解成本较高，社区资源少 |
| **DeepSeek 模型耦合** | 虽然架构支持任意模型，但默认适配器和示例都围绕 DeepSeek API，迁移成本未知 |
| **维护持续性** | 大量自动化检查脚本（50+ verify-* 脚本），说明开发流程重，小团队 fork 维护成本高 |
| **竞品快速跟进** | 如果 OpenHands 等竞品快速复制插件化思路，DSH 的先发优势会被削弱 |

---

## 九、给研发团队的建议

### 9.1 短期（1-3 个月）：观望 + 小规模验证

- **不建议生产环境使用**——当前是开发者预览，API 不稳定
- **可以做的**：技术选型预研，评估 Cordis 架构是否适合你们的场景
- **推荐做的**：用 Headless 模式跑一些内部工具链任务（如自动修测试），评估效果
- **必须做的**：持续关注版本迭代，等正式版（v1.0）发布再考虑生产

### 9.2 中期（3-6 个月）：技术储备

- 学习 Cordis 插件开发模式
- 尝试写自定义插件（如接入内部知识库、代码规范检查工具）
- 评估 DSH 替代现有 CI/CD 中 AI 辅助环节的可行性

### 9.3 长期（6-12 个月）：战略判断

- 如果 DSH 生态成熟（v1.0+、插件市场活跃），考虑作为团队标准 Agent 框架
- 如果只是技术好奇——作为架构参考案例，学习"一切皆插件"的设计思想

### 9.4 值得学习的设计思想（即使不用 DSH）

无论是否采用 DSH，以下设计理念值得借鉴到自己的 AI 系统中：

1. **一切皆插件**——能力可替换，避免供应商锁定
2. **Session Log 作为唯一真相**——append-only 日志，可审计、可回放
3. **Capability Seam 三角色分离**——接口定义、实现、使用三者解耦
4. **工具执行前置拦截**——通过事件注入安全策略，而非硬编码
5. **Goal + Round 分层**——将"目标管理"与"单次执行"分离

---

## 附录：快速参考

### 关键链接

| 资源 | 地址 |
|---|---|
| GitHub | https://github.com/deepseek-ai/deepseek-harness |
| 官网 | https://deepseek.com/harness |
| Discord | https://discord.gg/Ycq5dCaS4 |
| npm | `@deepseek-ai/dsh` |
| 插件话题 | https://github.com/topics/dsh-plugin |

### 版本信息

| 项目 | 值 |
|---|---|
| 版本 | 0.1.0-rc.5 |
| 创建日期 | 2026-08-13 |
| 主要语言 | TypeScript |
| Node.js 要求 | 22.19+ 或 24+ |
| Python 要求 | 3.10+ |
| 包管理器 | pnpm 11.7.0 |
| 许可证 | MIT |

### Cordis 论文

《A Programming Paradigm for Spatiotemporal Composability》
地址：https://github.com/cordiverse/paper

---

*报告完*
