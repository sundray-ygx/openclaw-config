# cospowers v2.0.0 升级报告

> **版本**: v0.1.7 → v2.0.0  
> **升级日期**: 2026-07-02  
> **报告目的**: 梳理 v2.0.0 的新特性、技术原理、解决的问题、与 v0.1.7 的差异、应用场景及迁移注意事项

---

## 目录

1. [架构转型概览](#1-架构转型概览)
2. [核心技术原理](#2-核心技术原理)
3. [新增特性及解决的核心问题](#3-新增特性及解决的核心问题)
4. [技能变更对照表](#4-技能变更对照表)
5. [模板与规则变更](#5-模板与规则变更)
6. [配置与升级迁移注意事项](#6-配置与升级迁移注意事项)
7. [应用场景与决策建议](#7-应用场景与决策建议)

---

## 1. 架构转型概览

### 1.1 宏观架构对比

| 维度 | v0.1.7 | v2.0.0 |
|------|--------|--------|
| 技能总数 | ~20 个 | 40 个（23 核心 + 6 评估器 + 11 其他） |
| 工作流路径 | 单一线性流程 | 两条路由路径（增量项目 A / B）+ 排障路径 |
| 执行模式 | 顺序执行 | DAG 并行编排 + Sub Agent 主从模式 |
| 规划模式 | 单一固定模式 | Detail / Brief 双模式，通过 DESIGN_MODE 切换 |
| 质量门 | 无自动化评估 | 6 个自动化评估器（Score ≥ B / 80） |
| 重技能 | 技能即执行者 | 技能分为路由层和执行层，职责分离 |
| 知识管理 | evo-knowledge-wheel（本地文件） | daedalus-knowledge（API + 本地双模式） |
| 设计方法论 | 无 | 嵌入 Design Master（5 心智模型 + 11 决策启发） |
| 模板结构 | 扁平 | 分层（design/overall-design/、design/module-design/ 子目录） |

### 1.2 从"线性流程"到"路由层 + DAG 编排"

**v0.1.7 架构**（简化）：

```
用户意图 → brainstorming → [requirement-analysis] → system-requirement-analysis
→ design-spec → subsystem-design-spec → writing-plans → executing-plans → spec-commit
```

每一个技能都是"执行者"，按固定顺序执行。所有需求走同一套流程，无法根据项目复杂度灵活调整。

**v2.0.0 架构**（简化）：

```
用户意图 → brainstorming
    │
    ├─ 增量项目 A（无需求文档）→ brainstorming → requirement-analysis
    │   → system-requirement-analysis → overall-design-spec
    │   → module-design（路由层）
    │       ├─ DESIGN_MODE=detail → module-design-spec
    │       └─ DESIGN_MODE=brief  → module-design-brief
    │   → writing-plans（路由层）
    │       ├─ DESIGN_MODE=detail → writing-plans-detail
    │       └─ DESIGN_MODE=brief  → writing-plans-brief
    │   → executing-plans-brief（DAG 编排）/ subagent-driven-development
    │   → [test gates] → verification-before-completion → spec-commit
    │
    └─ 排障 → brainstorming → systematic-debugging
        → test-driven-development → verification-before-completion → spec-commit
```

关键变化：
- **路由层引入**：`module-design` 和 `writing-plans` 不再直接执行，而是根据 `DESIGN_MODE` 分发给 detail 或 brief 子技能
- **执行路径降级**：`executing-plans` 从主要执行路径降级为后备方案，主推 `executing-plans-brief`（DAG 编排）和 `subagent-driven-development`
- **质量门后置**：执行完成后进入 TDD → 测试代码生成 → 代码合规检查 → 代码评审 → 前置验证 → 提交的完整流程

### 1.3 工作流路由图

```
                        ┌─ 增量项目 A（无用户需求文档）                    ─┐
用户意图 ──→ brainstorming ──┤  brainstorming → requirement-analysis        │
                        │  → system-requirement-analysis                │
                        │  → overall-design-spec → module-design-spec    │
                        │  → writing-plans → [execution] → spec-commit  │
                        │                                               │
                        │  增量项目 B（已有用户需求文档）                   │
                        ├─ brainstorming → system-requirement-analysis  │
                        │  → overall-design-spec → module-design-spec    │
                        │  → writing-plans → [execution] → spec-commit  │
                        │                                               │
                        └─ 排障 ───────────────────────────────────────┘
                           brainstorming → systematic-debugging
                           → test-driven-development
                           → verification-before-completion
                           → spec-commit
```

---

## 2. 核心技术原理

### 2.1 路由层模式（Routing Layer Pattern）

**原理**：将一个原本直接执行任务的 skill 变为"调度器"，读取配置后决定将控制权转交给哪个子 skill。

**实现方式**：

```
用户请求 → [路由 skill] → 读取 cospowers.config.json 中的 DESIGN_MODE
    ├─ "detail" → 调用 detail skill（完整流程）
    └─ "brief"  → 调用 brief skill（轻量流程）
```

**涉及的技能**：
- `module-design`（路由层）→ `module-design-spec`（detail） / `module-design-brief`（brief）
- `writing-plans`（路由层）→ `writing-plans-detail`（detail） / `writing-plans-brief`（brief）

**配置位置**：`cospowers.config.json` 的 `env.DESIGN_MODE` 字段

**解决的问题**：
- v0.1.7 只有一种流程，小需求被迫走完整设计流程（过度设计），大需求又嫌流程不够严谨
- 无法在项目层面统一控制流程深度

### 2.2 DAG 任务编排（DAG-based Execution）

**原理**：通过有向无环图（Directed Acyclic Graph）定义任务之间的依赖关系，调度器计算"就绪集"（Ready Set），并行分发无依赖的任务给 Sub Agent 执行。

**工作流程**（`executing-plans-brief`）：

```
writing-plans-brief 产出：
    ├─ index.md（计划概览）
    ├─ dag.json（任务依赖图）
    └─ tasks/<task-id>.md（每个任务的详细卡片）

执行器循环：
    步骤1：读取 dag.json，计算 ready set（所有上游已完成的节点）
    步骤2：将 ready set 并行分发给 Sub Agent（每任务一个）
    步骤3：Sub Agent 执行后将结果写入 manifest.json
    步骤4：标记节点完成
    步骤5：重复步骤1-4，直至所有节点完成
```

**dag.json 结构示例**：

```json
{
  "nodes": {
    "task-1": { "dependencies": [] },
    "task-2": { "dependencies": ["task-1"] },
    "task-3": { "dependencies": ["task-1"] },
    "task-4": { "dependencies": ["task-2", "task-3"] }
  }
}
```

**解决的问题**：
- v0.1.7 的任务必须顺序执行，多模块无法并行
- Sub Agent 上下文不受控，单次任务信息过载
- 任务间的依赖管理混乱

### 2.3 Sub Agent 主从模式（Orchestrator-Only Pattern）

**原理**：主 Agent（Orchestrator）只负责调度和状态管理，不参与实际编码或测试。执行工作由 Sub Agent 完成，结果通过 manifest.json 文件传递。

**Sub Agent 最小返回契约**：

| 字段 | 说明 |
|------|------|
| Status | 成功 / 失败 / 阻塞 |
| Task | 完成的任务 ID |
| Manifest Path | manifest.json 文件路径 |
| Ready for Downstream | 下游是否可依赖此任务 |
| Blocking Reason | 阻塞时的原因说明 |

**主 Agent 行为约束**（HARD GATE）：
- 不得写入代码文件
- 不得运行测试
- 不得粘贴任务 body 内容给 Sub Agent
- 只能读取 DAG、计算 ready set、分发任务、读取 manifest

**解决的问题**：
- v0.1.7 中主 Agent 上下文易膨胀，同时承担调度和执行导致效率下降
- Sub Agent 收到的指令中混杂大量不相关的上下文信息
- 无法准确判断 Sub Agent 的执行结果是否可用于下游

### 2.4 Init 模板模式（Init Template Pattern）

**原理**：AI 根据已有信息（前序文档、配置等）预填充模板中的已知字段，然后由用户在 IDE 中补充缺失信息，最后 AI 校验完整性后继续流程。

**三阶段流程**：

```
阶段1（AI Init）：AI 读取已知输入，预填模板输出到 .cospowers/init/
    → 标记"待用户补充"字段
    → 输出提示："请补充 X、Y、Z 信息"

阶段2（User Complete）：用户在 IDE 中打开 init 文件补全内容
    → 调用 continue 指令或重新发起确认

阶段3（AI Validate）：AI 重新读取 init 文件
    → 逐字段校验完整性
    → 通过则进入正式生成流程
    → 不通过则再次提示补充
```

**涉及的技能**：`overall-design-spec`（Step 6）、`module-design-spec`、`module-design-brief` 均使用此模式。

**解决的问题**：
- v0.1.7 要求用户一次性提供所有信息，否则流程无法启动
- 用户不知道 AI 已经知道什么、还需要什么，沟通成本高
- 大量等待时间浪费在来回确认信息上

### 2.5 Design Master 视角（Design Quality Framework）

**原理**：将资深架构师的设计思维方式编码为可执行的规则集，嵌入到设计评审流程中。

**5 种心智模型**：

| 心智模型 | 核心思想 | 适用场景 |
|---------|---------|---------|
| 风险驱动设计 | 优先处理最高风险的决策 | 技术选型、架构决策 |
| 金字塔分解 | 自上而下逐层分解 | 模块划分、职责分配 |
| 三视图建模 | 结构/行为/部署三视角 | 复杂系统设计 |
| 变量/不变量分离 | 识别稳定部分和变化部分 | 扩展性设计 |
| 边界纪律 | 明确模块边界和契约 | 接口设计、模块间通信 |

**11 条决策启发**：用于指导设计决策的选择，例如"如果两个方案差异 < 20%，选更简单的"等。

**7 个反模式**：常见的设计错误模式检测，如"过度抽象"、"万能模块"、"循环依赖"等。

**7 维质量评估矩阵**：功能性、可靠性、可用性、效率、可维护性、可移植性、安全性。

**解决的问题**：
- v0.1.7 的设计评审依赖个人经验，标准不统一
- 新人架构师缺乏决策方法论支撑
- 设计质量问题在评审阶段才暴露，返工成本高

### 2.6 质量门评估器体系（Quality Gate Evaluators）

**原理**：每个关键产出物（需求文档、系统设计、模块设计等）在完成后自动调用评估器进行评分，得分 ≥ B（80 分）才能进入下一阶段。

**6 个评估器**：

| 评估器 | 检查对象 | 规则数 | 红线条数 | 阈值 |
|--------|---------|--------|---------|------|
| `aireq-evaluator` | AI 需求文档（Epic/Feature/Story） | 33 条 | 4 条 | ≥ 80 |
| `sysreq-evaluator` | 系统需求文档（REQ-XXX） | 75 条 | 3 条 | ≥ 80 |
| `overall-design-evaluator` | 总体设计文档 | 设计评审清单 + 12 内置检查 | 3 条 | ≥ 80 |
| `module-design-evaluator` | 模块设计文档 | 评审清单 + 9 内置 + FMEA | 3 条 | ≥ 80 |
| `doc-quality-evaluator` | 跨文档一致性 | 需求追溯/技术对齐/API 一致 | 无 | pass/fail |
| `plan-evaluator` | 实施计划 | 完整性/可行性/风险 | 无 | A/B/C/D/F |

**红线条（Red Lines）**：一票否决制。只要触发任意红线条，评分直接为 F，必须修复后才能继续。

**解决的问题**：
- v0.1.7 的文档质量完全依赖人工评审，标准不一致
- 评审意见无法量化，无法作为质量门禁
- 文档一致性问题（需求→设计→实现）缺乏自动化检查手段

### 2.7 FMEA 失效分析

**原理**：基于 6 个规则文件（字段定义、S 评分、O 评分、D 评分、AP 优先级、自检清单），将 Excel 模板中的评价体系转换为 AI 可检索的规则。

**评分体系**：

| 维度 | 评分范围 | 评价依据 |
|------|---------|---------|
| S（严重度） | 1-10 | 客户业务影响程度 |
| O（发生概率） | 1-10 | 失效原因发生概率 |
| D（检测度） | 1-10 | 现有机制检测失效原因的能力 |

**AP 优先级查表**：AP 不允许主观填写，必须根据 S/O/D 的范围查表得出：

```
S=9~10 + O/M/H + D/M/H → AP=H（高优先级，必须改进）
S=5~8  + O=H   + D=H  → AP=H
S=5~8  + O=M/L + D=M/L → AP=M（中优先级，应当改进）
S=2~4  + ...           → AP=L（低优先级，可以改进）
S=1                    → AP=L
```

**解决的问题**：
- v0.1.7 没有系统化的失效分析手段，DFX 设计流于形式
- 评分标准模糊，不同人评出不同结果
- AP 优先级的判定依赖 RPN（S×O×D）乘积排序，缺乏理论依据

### 2.8 契约驱动下游（Contract-Driven Downstream）

**原理**：下游任务在开始执行前，必须读取上游任务的 manifest.json，检查 `contract_status` 字段。如果状态不是 `STABLE`，则必须先派发 Reviewer/Fixer 修复上游契约，然后才能开始本任务的工作。

**解决的问题**：
- v0.1.7 中并行执行时，下游任务可能依赖不稳定的上游输出
- 上游变更后下游未感知，导致集成时发现不兼容

### 2.9 时间统计（Time-Statistics Logging）

**原理**：执行器在任务开始时写入 `T_EXEC_START` 时间戳，在第一个完成节点（通常是合约或测试）写入 `T_FIRST_COMPLETE`。提交流程（spec-commit）读取该日志，在 commit message 中添加 `[TIME-STATS]` 块。

**解决的问题**：
- v0.1.7 没有执行时间数据，无法度量研发效能
- 人工记录时间成本高、不准确

### 2.10 Daedalus 知识体系

**原理**：三层知识架构（项目级 → 模块级 → 领域级），支持远程 API 和本地文件双模式。

**知识搜索流程**：

```
用户提问 → 项目级 KB（.cospowers/kb/project）→ 模块级 KB → 领域级 KB（Daedalus API）
    ├─ 找到 → 返回结果
    └─ 未找到 → 本地文件 fallback（doc/kb/）→ 返回结果或"未找到"
```

**Gene/Capsule 演化机制**：
- **Gene**（基因）：原始知识片段，由 AI 在流程中自动贡献
- **Capsule**（胶囊）：经过人工审核和结构化的知识单元
- 演化路径：Gene → 人工审核 → Capsule → 归档

**解决的问题**：
- v0.1.7 的 `evo-knowledge-wheel` 只有本地文件模式，知识无法跨团队共享
- 知识贡献需要手动操作，参与度低
- 知识搜索范围受限，只能搜索本地内容

---

## 3. 新增特性及解决的核心问题

### 3.1 特性-问题对照表

| 编号 | 新增特性 | v0.1.7 的痛点 | 解决的核心问题 |
|------|---------|--------------|---------------|
| 1 | **路由层模式**（DESIGN_MODE） | 只有一条固定流程，小需求被迫走完整设计流程 | 按项目复杂度灵活切换 detail/brief 模式 |
| 2 | **DAG 任务编排** | 顺序执行无法利用并行能力 | 多模块/多任务并行执行，缩短交付周期 |
| 3 | **Sub Agent 主从模式** | 主 Agent 上下文膨胀 + 子任务信息过载 | 职责分离，主 Agent 只调度不编码 |
| 4 | **Init 模板模式** | 需要用户一次性提供全部信息才能启动 | 迭代式输入，AI 预填 + 用户补充 + AI 校验 |
| 5 | **轻量模式（brief）** | 小需求走完整设计流程 = 过度设计 | 按需选择设计深度，减少不必要的产出 |
| 6 | **质量门评估器（6 个）** | 人工评审标准不一，结果不可量化 | 自动化评分 + 红线条一票否决 |
| 7 | **Design Master 视角** | 设计决策缺乏方法论支撑 | 将架构师经验编码为可执行的规则集 |
| 8 | **FMEA 分析** | DFX 设计缺乏系统化的失效分析 | 基于规则文件的 S/O/D 评分 + AP 查表 |
| 9 | **Daedalus 知识体系** | 知识散落无法跨团队共享复用 | 三层知识架构 + API 远程搜索 + Gene/Capsule 演化 |
| 10 | **IPD 同步** | 设计与 IPD 系统割裂 | 双向同步 Epic/Feature/Story + 交付物上传下载 |
| 11 | **契约驱动下游** | 并行任务间依赖断裂 | manifest.json + contract_status 校验 |
| 12 | **时间统计** | 无研发效能数据 | 自动采集执行时间，commit 自动附带统计 |
| 13 | **无占位符规则** | 文档中出现大量 TBD/TODO 未完成项 | HARD GATE：plan-evaluator 前所有占位符必须清除 |

### 3.2 特性间的依赖关系

```
路由层模式 ──→ 触发 Detail/Brief 分支
                    │
                    ├─ Detail: 完整质量门评估器体系（6 个评估器全流程）
                    │           ├─ Design Master 嵌入到 overall-design-evaluator / module-design-evaluator
                    │           ├─ FMEA 嵌入到 module-design-spec
                    │           └─ Init 模板嵌入到 overall-design-spec / module-design-spec
                    │
                    └─ Brief: DAG 编排 + Sub Agent 主从模式
                                ├─ 契约驱动下游确保 DAG 可靠性
                                └─ 时间统计自动采集效能数据

质量门评估器 ←── Daedalus 知识体系（评估标准来源于知识库）

IPD 同步 ──→ 与外部系统交互，不依赖内部特性

所有执行路径最终 → spec-commit（含时间统计输出）
```

---

## 4. 技能变更对照表

### 4.1 新增技能（13 个）

| 技能名称 | 技能标识 | 所属类别 | 功能说明 |
|---------|---------|---------|---------|
| IPD 同步 | `ipd-sync` | 核心 | IPD 需求/交付物双向同步 |
| Daedalus 知识 | `daedalus-knowledge` | 核心 | 三层知识搜索与贡献（替代 evo-knowledge-wheel） |
| 模块设计路由 | `module-design` | 核心 | 路由层，根据 DESIGN_MODE 分发到 detail/brief |
| 模块设计轻量 | `module-design-brief` | 核心 | 轻量模块设计流程 |
| 编写计划-轻量 | `writing-plans-brief` | 核心 | DAG 式轻量规划 |
| 编写计划-详细 | `writing-plans-detail` | 核心 | 完整详细规划（从原 writing-plans 拆出） |
| 执行计划-轻量 | `executing-plans-brief` | 核心 | DAG 编排执行（新主推路径） |
| Sub Agent 驱动开发 | `subagent-driven-development` | 核心 | 并行 Sub Agent 编排（新主推路径之一） |
| Design Master 视角 | `design-master-perspective` | 核心 | 设计质量方法论框架 |
| FMEA 分析 | `fmea-analysis` | 核心 | 失效模式与影响分析（tool skill） |
| cospowers 配置 | `cospowers-configure` | 工具 | 配置管理工具 |
| 环境冲突检查 | `env-conflict-checker` | 工具 | 环境/依赖冲突检测 |
| 生成 IPD Story | `generate-ipd-story` | 工具 | IPD Story 自动生成 |

### 4.2 重命名技能（3 个）

| v0.1.7 名称 | v2.0.0 名称 | 变更类型 |
|------------|------------|---------|
| `design-spec` | `overall-design-spec` | 重命名 + 功能大幅扩展 |
| `subsystem-design-spec` | `module-design-spec` | 重命名 + 功能大幅扩展 |
| `evo-knowledge-wheel` | `daedalus-knowledge` | 完全重写（本地 → API + 本地双模式） |

### 4.3 职能变更技能（2 个）

| 技能 | v0.1.7 角色 | v2.0.0 角色 | 变更影响 |
|------|------------|------------|---------|
| `writing-plans` | 直接生成实施计划 | 路由层，分发到 detail/brief | 不再直接输出计划，须配合子 skill 使用 |
| `executing-plans` | 主要执行器 | 后备执行路径 | 主推 `executing-plans-brief` 和 `subagent-driven-development`，仅 ≤3 任务或无 Sub Agent 环境的平台回退到本模式 |

### 4.4 评估器变更（6 个）

| 评估器 | v0.1.7 名称 | v2.0.0 名称 | 变更说明 |
|--------|------------|------------|---------|
| AI 需求评估 | `aireq-evaluator` | `aireq-evaluator` | 规则从 20+ 扩展到 33 条，新增 4 条红线条 |
| 系统需求评估 | `sysreq-evaluator` | `sysreq-evaluator` | 规则扩展到 75 条 |
| 总体设计评估 | `sysdesign-evaluator` | `overall-design-evaluator` | 重命名 + 新增 DFX/API 检查 |
| 模块设计评估 | `subsystem-evaluator` | `module-design-evaluator` | 重命名 + 新增 FMEA 检查 |
| 文档质量评估 | 无 | `doc-quality-evaluator` | 新增，检查跨文档一致性 |
| 计划评估 | 无 | `plan-evaluator` | 新增，检查计划完整性/可行性 |

### 4.5 技能全景图（40 个）

```
Core Skills (23):
  using-spec-developer    session-context         brainstorming
  requirement-analysis    system-requirement-analysis
  overall-design-spec     module-design           module-design-spec
  module-design-brief     writing-plans           writing-plans-detail
  writing-plans-brief     executing-plans         executing-plans-brief
  subagent-driven-development
  design-master-perspective  fmea-analysis
  systematic-debugging    test-driven-development
  test-code-generator     code-compliance-check
  requesting-code-review  verification-before-completion
  spec-commit             finishing-a-development-branch
  using-git-worktrees     daedalus-knowledge
  mcp-builder             ipd-sync
  generate-ipd-story      cospowers-configure
  env-conflict-checker    writing-skills

Evaluator Skills (6):
  aireq-evaluator         sysreq-evaluator
  overall-design-evaluator  module-design-evaluator
  doc-quality-evaluator   plan-evaluator
```

---

## 5. 模板与规则变更

### 5.1 模板结构变更

**v0.1.7（扁平结构）**：

```
templates/
  ├─ user-requirement-template.md
  ├─ system-requirement-template.md
  ├─ overall-design-template.md           (当时名 design-template)
  ├─ module-design-template.md            (当时名 subsystem-design-template)
  ├─ micro-design-template.md
  ├─ openapi-template.yaml
  └─ ...
```

**v2.0.0（分层结构）**：

```
templates/
  ├─ ai-requirement-template.md
  ├─ system-requirement-template.md
  ├─ overall-design-template.md
  ├─ module-design-template.md
  ├─ micro-design-template.md
  ├─ openapi-template.yaml
  ├─ ipd-story-template.md
  │
  ├─ init-* 系列（新增，Init 模板模式用）
  │   ├─ init-aireq-template.md
  │   ├─ init-overall-design-template.md
  │   ├─ init-module-design-template.md
  │   ├─ init-module-design-brief-template.md
  │   └─ init-sysreq-template.md
  │
  └─ design/（新增，章节级模板）
      ├─ overall-design/（新增，总体设计各章节）
      │   ├─ ch02-业务分析.md
      │   ├─ ch03-技术方案.md
      │   ├─ ch04-模块划分.md
      │   ├─ ch05-DFX特性设计.md
      │   ├─ ch06-数据设计.md
      │   ├─ ch07-接口设计.md
      │   ├─ ch08-部署方案.md
      │   ├─ ch09-测试策略.md
      │   ├─ ch10-灰度与回滚.md
      │   ├─ ch11-风险评估.md
      │   └── technical-requirements-design/（新增）
      │
      └─ module-design/（新增，模块设计各章节）
          ├─ ch02-需求分析.md
          ├─ ch03-技术方案.md
          ├─ ch04-内部设计.md
          ├─ ch05-DFX特性设计.md
          ├─ ch06-数据设计.md
          ├─ ch07-接口设计.md
          ├─ ch08-测试策略.md
          ├─ ch09-灰度与回滚.md
          ├─ ch10-风险评估.md
          ├─ 数据库设计模板.md
          └─ 模块方案选型.md
```

### 5.2 规则目录变更

**v0.1.7（4 个目录）**：

```
rules/
  ├─ design-review/
  ├─ coding-standards/
  ├─ dfx/
  └─ requirement-checklists/
```

**v2.0.0（9 个目录）**：

```
rules/
  ├─ design-review/        (保留，内容扩展)
  ├─ coding-standards/     (保留，内容扩展)
  ├─ dfx/                  (保留，内容扩展)
  ├─ requirement-checklists/ (保留，内容扩展)
  ├─ business/             (新增)
  ├─ design-methods/       (新增，含 Design Master 规则)
  ├─ process/              (新增，流程规则)
  ├─ testing-standards/    (新增，测试标准)
  └─ fmea/                 (新增，FMEA 规则文件)
```

### 5.3 配置项变更

| 配置项 | v0.1.7 | v2.0.0 | 迁移注意 |
|--------|--------|--------|---------|
| `env.DESIGN_MODE` | 不存在 | `""` / `"detail"` / `"brief"` | 新字段，需要主动设置 |
| `templates.system-design` | 存在 | 改名为 `templates.overall-design` | 配置引用路径需更新 |
| `templates.subsystem-design` | 存在 | 改名为 `templates.module-design` | 配置引用路径需更新 |
| `templates.ai-requirement` | 存在 | 保留 | 无变化 |
| `templates.system-requirement` | 存在 | 保留 | 无变化 |
| `templates.openapi` | 存在 | 保留 | 无变化 |
| `evaluators.sysdesign` | 存在 | 改名为 `evaluators.overall-design` | 评估器名称更新 |
| `evaluators.subsystem` | 存在 | 改名为 `evaluators.module-design` | 评估器名称更新 |
| `evaluators.plan` | 不存在 | 新增 | 新评估器 |
| `evaluators.doc-quality` | 不存在 | 新增 | 新评估器 |
| `kb.skill` | 不存在 | `"kb-query"` | 新增，优先通过 skill 查询 KB |
| `kb.localPath` | 不存在 | `"doc/kb/"` | 新增，本地知识库 fallback |

---

## 6. 配置与升级迁移注意事项

### 6.1 升级后必须检查的配置项

升级脚本已自动合并 `cospowers.config.json`，但以下字段需要您根据项目情况确认或设置：

#### 必须确认

```json
{
  "env": {
    "DESIGN_MODE": ""   // ← 必须设置： "detail" 或 "brief"
  }
}
```

**DESIGN_MODE 空白的影响**：每次进入 planning 阶段，AI 都会询问您选择哪种模式。建议在项目层面统一设置以提升效率。

#### 建议确认

```json
{
  "env": {
    "DAEDALUS_API_KEY": "sk-daedalus-agent-rules-scc"  // 确认 key 是否仍然有效
  }
}
```

#### 自动迁移（无需操作）

以下配置已在升级时自动迁移：

| 旧配置路径 | 新配置路径 | 迁移状态 |
|-----------|-----------|---------|
| `templates.system-design` | `templates.overall-design` | 已自动更新 |
| `templates.subsystem-design` | `templates.module-design` | 已自动更新 |
| `evaluators.sysdesign` | `evaluators.overall-design` | 已自动更新 |
| `evaluators.subsystem` | `evaluators.module-design` | 已自动更新 |

### 6.2 已知行为变化

| 变化点 | v0.1.7 行为 | v2.0.0 行为 | 影响 |
|--------|-----------|-----------|------|
| `writing-plans` 调用 | 直接生成计划 | 变成路由层，需要再调 `writing-plans-detail` / `writing-plans-brief` | 如果 workflow 中直接引用 `writing-plans`，需要在路由后等待子 skill 产出 |
| `executing-plans` 调用 | 直接执行计划 | 降级为后备路径，主推 DAG 编排 | 需要在 `executing-plans-brief` 和 `executing-plans` 之间选择 |
| 设计文档章节结构 | 自由格式 | 强制按模板章节（ch02-ch11） | 已有设计文档与新模板不兼容，需要迁移 |
| 质量门 | 无 | 所有关键产出评估 ≥ 80 分 | 首次使用时可能因为标准提高而多次迭代 |
| Init 模板 | 一次性输入 | 分阶段（AI Init → User Complete → AI Validate） | 流程需要用户介入补全 |

### 6.3 建议的迁移步骤

如果您是从 v0.1.7 升级上来的项目，建议按以下步骤完成过渡：

1. **设置 DESIGN_MODE**：在 `cospowers.config.json` 中设置 `env.DESIGN_MODE` 为 `"detail"`（复杂项目）或 `"brief"`（简单项目）
2. **理解路由层**：了解 `module-design` 和 `writing-plans` 现在是路由层，不是执行层
3. **熟悉评估器标准**：先运行一次完整流程，了解评估器的评分标准和红线条要求
4. **体验 Init 模板**：在下一个设计任务中体验 Init 模板模式的三阶段流程
5. **试用 DAG 编排**：在多模块项目中试用 `executing-plans-brief` 的 DAG 并行执行

### 6.4 使用建议

| 场景 | 推荐配置 | 原因 |
|------|---------|------|
| 全新复杂项目（多模块、多系统） | `DESIGN_MODE=detail` + `executing-plans-brief` | 需要完整设计评审和质量门 |
| 小需求 / 快速迭代 | `DESIGN_MODE=brief` + `executing-plans-brief` | 简化设计流程，DAG 快速执行 |
| 单模块简单功能 | `DESIGN_MODE=brief` + `executing-plans`（后备） | 轻量规划 + 直接执行 |
| 多团队并行开发 | `DESIGN_MODE=detail` + `subagent-driven-development` | 多 Sub Agent 并行执行 |
| 维护已有系统 | `DESIGN_MODE=detail`（仅设计阶段） | 建议走完整设计评审确保质量 |
| 紧急修复 | `systematic-debugging` 路径 | 不走完整设计流程，直接定位修复 |

---

## 7. 应用场景与决策建议

### 7.1 场景一：增量项目 A（无需求文档）

**适用条件**：用户只有原始想法或口头需求，没有结构化文档。

**推荐流程**：

```
brainstorming
  → requirement-analysis（生成 Epic/Feature/Story + AI 需求评估）
  → system-requirement-analysis（生成 REQ-XXX + 系统需求评估）
  → overall-design-spec（总体设计 + OpenAPI + 总体设计评估）
  → module-design（路由到 module-design-spec 或 module-design-brief）
  → writing-plans（路由到 detail 或 brief）
  → executing-plans-brief（DAG 编排执行）
  → test-driven-development → test-code-generator
  → code-compliance-check → requesting-code-review
  → verification-before-completion → spec-commit
```

**典型工时分布**：
- 需求分析：20%
- 设计：30%
- 编码执行：35%
- 测试/评审/验证：15%

### 7.2 场景二：增量项目 B（已有需求文档）

**适用条件**：产品团队已产出结构化需求文档（用户故事、验收条件等）。

**推荐流程**：

```
brainstorming
  → system-requirement-analysis（从已有需求直接生成系统需求，跳过 requirement-analysis）
  → overall-design-spec → module-design → writing-plans → 执行...
```

**主要变化**：跳过 `requirement-analysis` 阶段，直接从系统需求分析开始。如果已有需求质量较高，可节省约 20% 的时间。

### 7.3 场景三：排障（Bug 修复）

**适用条件**：Bug 报告、测试失败、线上事故。

**推荐流程**：

```
brainstorming → systematic-debugging
  → test-driven-development（先写失败测试）
  → verification-before-completion（验证修复）
  → spec-commit
```

**特点**：不走完整设计流程，聚焦于证据驱动的根本原因分析和定向修复。

### 7.4 场景四：多模块并行开发

**适用条件**：项目包含多个相对独立的模块，可以由不同的 Sub Agent 并行开发。

**推荐配置**：

```
DESIGN_MODE=detail
执行路径：subagent-driven-development 或 executing-plans-brief
```

**关键机制**：
- DAG 定义模块间依赖关系
- 无依赖的模块可以同时执行
- 契约驱动下游确保依赖正确传递
- 每个模块独立产生 manifest.json

### 7.5 场景选择决策树

```
用户输入
│
├─ Bug 报告/测试失败 → 排障路径
│
├─ 原始想法/口头需求
│   ├─ 复杂度高（多模块/多系统） → 增量 A + detail
│   ├─ 复杂度中（单模块/核心功能）→ 增量 A + brief
│   └─ 复杂度低（单功能/简单修改）→ 增量 A + brief + 后备执行
│
└─ 已有需求文档
    ├─ 需求质量高（结构化文档） → 增量 B + detail
    ├─ 需求质量中（非标准文档） → 增量 B + brief
    └─ 紧急修复 → 排障路径
```

---

## 附录 A：v0.1.7 → v2.0.0 文件变更清单

| 操作 | 文件/目录 | 说明 |
|------|----------|------|
| 新增 | `skills/ipd-sync/SKILL.md` | IPD 同步技能 |
| 新增 | `skills/daedalus-knowledge/SKILL.md` | 知识管理技能 |
| 新增 | `skills/module-design/SKILL.md` | 模块设计路由层 |
| 新增 | `skills/module-design-brief/SKILL.md` | 模块设计轻量模式 |
| 新增 | `skills/writing-plans-brief/SKILL.md` | 轻量规划 |
| 新增 | `skills/writing-plans-detail/SKILL.md` | 详细规划 |
| 新增 | `skills/executing-plans-brief/SKILL.md` | DAG 编排执行 |
| 新增 | `skills/subagent-driven-development/SKILL.md` | Sub Agent 编排 |
| 新增 | `skills/design-master-perspective/SKILL.md` | 设计方法论 |
| 新增 | `skills/fmea-analysis/SKILL.md` | 失效分析 |
| 新增 | `skills/cospowers-configure/SKILL.md` | 配置管理 |
| 新增 | `skills/env-conflict-checker/SKILL.md` | 环境冲突检查 |
| 新增 | `skills/generate-ipd-story/SKILL.md` | IPD Story 生成 |
| 新增 | `skills/writing-skills/SKILL.md` | 技能编写 |
| 新增 | `templates/design/` 整个目录 | 章节级模板 |
| 新增 | `templates/init-*` 5 个模板 | 初始化模板 |
| 新增 | `templates/ipd-story-template.md` | IPD Story 模板 |
| 新增 | `rules/business/` | 业务规则 |
| 新增 | `rules/design-methods/` | 设计方法规则 |
| 新增 | `rules/process/` | 流程规则 |
| 新增 | `rules/testing-standards/` | 测试标准 |
| 新增 | `rules/fmea/` | FMEA 规则 |
| 新增 | `agents/code-reviewer.md` | 代码审查子 Agent |
| 新增 | `scripts/bump-version.sh` | 版本升级脚本 |
| 新增 | `scripts/setup-deps.sh` | 依赖安装脚本 |
| 新增 | `scripts/sync-to-codex-plugin.sh` | Codex 同步脚本 |
| 重命名 | `skills/design-spec/` → `skills/overall-design-spec/` | 总体设计技能 |
| 重命名 | `skills/subsystem-design-spec/` → `skills/module-design-spec/` | 模块设计技能 |
| 重命名 | `skills/evo-knowledge-wheel/` → `skills/daedalus-knowledge/` | 知识管理技能 |
| 重写 | `skills/writing-plans/SKILL.md` | 从执行者改为路由层 |
| 重写 | `skills/executing-plans/SKILL.md` | 改为后备路径 |
| 重写 | `skills/system-requirement-analysis/SKILL.md` | 新增 5 场景类型 |
| 重写 | `skills/brainstorming/SKILL.md` | 新增设计流程 |

---

## 附录 B：v2.0.0 核心规则文件索引

| 规则文件 | 路径 | 用途 |
|---------|------|------|
| FMEA 字段定义 | `rules/fmea/fmea_fields.md` | FMEA 表字段与填写规则 |
| S 评分规则 | `rules/fmea/s_scoring.md` | 严重度评分标准 |
| O 评分规则 | `rules/fmea/o_scoring.md` | 发生概率评分标准 |
| D 评分规则 | `rules/fmea/d_scoring.md` | 检测度评分标准 |
| AP 优先级 | `rules/fmea/ap_priority.md` | S/O/D → AP 查表 |
| FMEA 自检 | `templates/review_checklist.md` | FMEA 输出自检清单 |
| 设计评审 M1 | `rules/design-review/m1-architecture.md` | 架构评审清单 |
| 设计评审 M3 | `rules/design-review/m3-detail.md` | 详细设计评审清单 |
| 设计评审 M4 | `rules/design-review/m4-dfma.md` | DFMA 评审清单 |
| 设计评审 M5 | `rules/design-review/m5-software.md` | 软件设计评审清单 |
| 设计评审 M6 | `rules/design-review/m6-dfx.md` | DFX 评审清单 |

---

*报告生成时间：2026-07-02*  
*升级工具：cospowers marketplace auto-upgrade*
