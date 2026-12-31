---
name: discover-draft-solution-context
description: Use when the 0-draft-solution stage needs a project breadth map and focused evidence for early solution choices from user-provided raw requirements
allowed-tools: Read Grep Glob Write Skill Agent(Explore)
---

# 探索方案初稿上下文

## 输入与边界

调度方传入绝对 `projectRoot` 和 `stageRoot`；所有路径按原值使用，不重新拼接或迁移，也不自行向上查找项目根。完整读取 `stageRoot/input/` 中本次用户原始材料。只探索当前项目的代码、配置和文档；它们只证明现状，不定义用户目标。不得修改原始输入、Solution Brief 或正式 Draft，不询问用户、不选择方案。

## 执行

1. 从原始材料提取方案初稿需要回答的问题：系统边界、相关模块、当前流程、可复用机制、参考实现、关键 DFX、外部依赖和高风险假设。
2. **发现知识库** —— 读取 `<projectRoot>/.cospowers/cospowers.config.json`，按 `kb.skill`、环境中的 `cosknow:kb-search`、`kb.localPath`、`<projectRoot>/.cosknow/repos/`、`<projectRoot>/doc/kb/` 的顺序查找可用 KB，记录实际入口和稳定引用。当kb.localPath为空，则代表知识库路径内联在查询skill中，无需检查知识库路径。知识库查询遵循 [知识库查询契约](../cos-draft-solution/references/knowledge-base-discovery.md)。从用户原文提取产品、模块、服务、业务术语原名作为关键词，查询产品架构、模块职责、已有能力与 API、主要技术栈与平台限制、DFX 基线和参考实现候选；不查询也不生成目标实现方案或最终选型。知识库不可用、不可读或本期未命中时停止降级，不阻塞阶段。
3. 先建立仓库广度地图，优先采用 KB 命中作为 `KB 线索`；只定位整体结构、主要模块及职责、上下游、技术栈和关键入口，不逐文件通读。KB 五项完整时直接形成地图，不委派 Explore。
4. 对会影响早期方案方向且广度地图（含 KB 线索）不能回答的问题，按互不重叠范围调用只读 Explore；每个任务写明问题、起始线索、允许范围、停止条件和返回字段。同批最多 5 个，显式使用 `run_in_background: false`，收齐后归并。
5. 对用户要求参考、复用或保持一致的对象，核实其入口、核心流程、数据或状态生命周期、异常与 DFX，只返回可复用机制、差异和风险，不设计目标实现。
6. 以独立 Challenger 视角检查遗漏、反例、隐藏依赖和更简单路径；没有稳定证据的内容保留为未验证。

## 输出

覆盖写入 `internal/solution-context.md`：

```markdown
# 方案初稿上下文

## 用户输入范围
- <文件与位置>

## 知识库来源
- KB 状态：complete / partial / unavailable
- KB 入口或路径：<实际入口>
- KB 未命中：<内容或无>

## 项目广度地图
| 维度 | KB 线索或代码事实 | 稳定来源 | 与本期范围的关系 | 未验证项 |
|---|---|---|---|---|

## 方案决策证据
| QID | 待决定问题 | 已核实事实 | 稳定来源 | 冲突或缺口 |
|---|---|---|---|---|

## 参考实现
| 对象 | 可复用机制 | 关键差异 | 风险 | 稳定来源 |
|---|---|---|---|---|

## DFX 基线
| 维度 | 当前基线 | 稳定来源 | 与本期关系 |
|---|---|---|---|

## Challenger 查漏
- <遗漏、反例或无>

## 充分性
- 状态：completed / partial / blocked
- 依据：<摘要>
```

文件成功写入后只返回状态、路径和未验证项计数。只有无法绑定项目、原始输入或写入路径时返回 `blocked`。
