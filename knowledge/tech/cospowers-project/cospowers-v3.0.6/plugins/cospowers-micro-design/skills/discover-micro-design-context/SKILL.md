---
name: discover-micro-design-context
description: Use when cos-micro-design enters the stage and needs a compact repository breadth map plus module ownership evidence before scale gating and requirement clarification begin
user-invocable: false
---

# 建立项目广度地图

## 目标

建立与本次改动无关的项目广度地图，覆盖仓库或产品整体结构、主要模块及职责、模块依赖或上下游、主要技术栈、关键代码或文档入口。本阶段额外要求补充**模块归属证据**，供主流程做规模判定时判断"单模块"与"跨模块交互"，但本 Skill 只提供事实，不做规模判定。

## 建立地图

1. **绑定项目与阶段目录** —— 接收调度方传入的 `projectRoot` 与 `stageRoot` 两个绝对路径；`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。任一缺失或不是绝对目录时返回 `blocked`。
2. **发现知识库** —— 读取项目根 `.cospowers/cospowers.config.json`，按 `kb.skill`、环境中的 `cosknow:kb-search`、`kb.localPath`、项目根 `.cosknow/repos/`、`doc/kb/` 的顺序查找可用 KB，记录实际入口和稳定引用。当kb.localPath为空，则代表知识库路径内联在查询skill中，无需检查知识库路径。
3. **判断广度覆盖** —— 检查 KB 是否覆盖五个维度：整体结构、主要模块及职责、模块依赖或上下游、主要技术栈、关键代码或文档入口。
4. **补齐广度缺口** —— KB 五项完整时直接形成地图；部分完整时，只针对缺失维度委派只读 Explore；KB 不可用时，按互不重叠的产品域或代码仓库一次性并发委派 1～5 个只读 Explore。Explore 不读取本次改动内容，不追踪详细调用链或数据结构。
5. **补充模块归属证据** —— 对地图中的每个模块记录部署与所有权归属：所属服务或仓库、是否可独立部署、对外暴露的接口入口位置。这些事实用于下游判断模块边界；本 Skill 不判断本次改动跨了几个模块。
6. **归并发现** —— 合并重复模块，保留稳定代码根、入口、代表性文档和测试位置。仍无法确认的维度记录已搜索范围和未命中原因，不推断能力不存在。
7. **写入项目地图** —— 本 Skill 是 `internal/project-context.md` 的唯一写者。按下述结构写入，默认不超过 200 行和 20 KB；超过时合并同类模块、缩短描述并只保留稳定入口。

除读取 KB 和 Explore 已定位的稳定入口外，所有用于补齐广度缺口的仓库探索必须委派只读 Explore。Discovery 只拆分探索任务、检查覆盖并归并结果，不直接执行开放式代码探索。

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

## 4. 模块归属证据

| 模块 | 所属服务或仓库 | 可独立部署 | 对外接口入口 | 证据位置 |
|---|---|---|---|---|

## 5. 关键入口

| 类别 | 路径或符号 | 用途 |
|---|---|---|

## 6. 未覆盖信息

| 缺口 | 已搜索范围 |
|---|---|
```

不要读取 `stageRoot/input/`、`micro-design-brief.md` 或聊天中的本次改动内容。不要复制完整目录树、API 清单、数据结构、调用链或大段 KB 内容；不得铸造 `MD-NNN`、不得判定规模或改动类型、不得提出设计方案，也不得把 KB 描述声明为已经由当前代码验证。

## 返回

- 写入完成后返回 `sufficient` 和 `project-context.md` 路径。
- 五个广度维度中有维度只拿到部分证据，或模块归属证据不全时返回 `partial`，列出未验证项。
- 项目根、必要项目信息或目标文件不可读写时返回 `blocked`，列出准确路径、已尝试范围和解除条件。
