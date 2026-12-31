---
name: discover-user-requirement-context
description: Use when cos-user-requirement enters the stage and needs a compact product and repository breadth map before requirement-specific analysis begins
user-invocable: false
---

# 建立项目广度地图

## 目标

建立与本次需求无关的项目广度地图，覆盖仓库或产品整体结构、主要模块及职责、模块依赖或上下游、主要技术栈、关键代码或文档入口。

并发批次收齐全部结果后再归并。

## 建立地图

1. **绑定项目与阶段目录** —— 从当前工作区向上选择最近的、包含 `.cospowers/` 的目录作为项目根，运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs" --feature none`，将返回的共享 `stageRoot` 绑定为阶段根（固定共享目录，不随特性切换）。不能定位项目根时返回 `blocked`。
2. **发现知识库** —— 读取项目根 `.cospowers/cospowers.config.json`，按 `kb.skill`、环境中的 `cosknow:kb-search`、`kb.localPath`、项目根 `.cosknow/repos/`、`doc/kb/` 的顺序查找可用 KB，记录实际入口和稳定引用。当kb.localPath为空，则代表知识库路径内联在查询skill中，无需检查知识库路径。
3. **判断广度覆盖** —— 检查 KB 是否覆盖五个维度：整体结构、主要模块及职责、模块依赖或上下游、主要技术栈、关键代码或文档入口。
4. **补齐广度缺口** —— KB 五项完整时直接形成地图；部分完整时，只针对缺失维度调用 Explore；KB 不可用时，按互不重叠的产品域或代码仓库拆分 1～5 个 Explore。调用参数固定为 `subagent_type="Explore"`。每个任务简报写明待核实问题、允许搜索范围或起始线索和停止条件，并要求返回已搜索范围、事实与稳定证据、反向证据和未验证项；不得让 Explore 读取本次需求、询问用户、决定需求语义或追踪详细调用链与数据结构。需要多个 Explore 时，在同一模型回合内一次性发出全部 Agent 调用。不得逐个启动和等待，也不得把结果回收交给主流程。
5. **独立查漏** —— 取得全部 Explore 结果后，以 `subagent_type="cospowers-requirements:challenger"` 调用命名叶子 agent，独立检查五项广度覆盖、稳定证据和未命中范围；直接取得返回后再归并结果。
6. **归并发现** —— 合并重复模块，保留稳定代码根、入口、代表性文档和测试位置。仍无法确认的维度记录已搜索范围和未命中原因，不推断能力不存在。
7. **写入项目地图** —— 本 Skill 是 `internal/project-context.md` 的唯一写者。按下述结构写入，默认不超过 200 行和 20 KB；超过时合并同类模块、缩短描述并只保留稳定入口。

除读取 KB 和 Explore 已定位的稳定入口外，所有用于补齐广度缺口的仓库探索必须调用 Explore。Discovery 只拆分探索任务、检查覆盖并归并结果，不直接执行开放式代码探索。

```markdown
# 项目上下文

## 1. 来源与覆盖

- status: completed
- projectRoot:
- KB 状态: complete | partial | unavailable
- KB 路径或入口:
- Explore 补充范围:

| 广度维度 | KB 覆盖 | Explore 补充 | 证据入口 |
|---|---|---|---|
| 仓库或产品整体结构 |  |  |  |
| 主要模块及职责 |  |  |  |
| 模块依赖与上下游 |  |  |  |
| 主要技术栈 |  |  |  |
| 关键代码或文档入口 |  |  |  |

## 2. 项目概况

- 项目定位：
- 仓库组成：
- 架构形态：
- 主要技术栈：
- 构建、启动和测试入口：

## 3. 模块地图

| 模块或领域 | 核心职责 | 代码根 | 主要上下游 |
|---|---|---|---|

## 4. 关键入口

| 类别 | 路径或符号 | 用途 |
|---|---|---|

## 5. 未覆盖信息

| 缺口 | 已搜索范围 |
|---|---|
```

不要读取 `stageRoot/input/`、`requirement-brief.md`、聊天中的本次需求或已有 TR1。不要复制完整目录树、API 清单、数据结构、调用链、业务流程或大段 KB 内容；不得生成 RQ、SD 或 E/F/S，不得判断本期目标、提出设计方案或把 KB 描述声明为已经由当前代码验证。

## 返回

- 只有 `internal/project-context.md` 已成功写入且可读时，才能返回 `completed` 和文件路径；仅启动或完成 Explore 不构成正常返回。单项未命中不阻塞。
- 项目根、必要项目信息或目标文件不可读写时返回 `blocked`，列出准确路径、已尝试范围和解除条件。
