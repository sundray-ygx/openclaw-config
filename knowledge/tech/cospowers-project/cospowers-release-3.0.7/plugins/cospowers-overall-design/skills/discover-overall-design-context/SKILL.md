---
name: discover-overall-design-context
description: Collect project-wide product and repository context before TRD authoring. Use the configured knowledge base first and use Explore only for missing required information.
user-invocable: false
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# 收集总体设计上下文

## 目标

收集独立于本次 TR2 的产品和仓库概览，并写入非权威参考文件 `internal/project-context.md`。必须覆盖以下内容：

- 整体结构
- 主要模块及职责
- 模块依赖或上下游
- 主要技术栈
- 关键代码或文档入口

优先使用 KB。只对上述五项中的缺失信息调用 Explore。KB 中已有的共享组件、API、数据模型和故障排查信息也写入文件，供后续查询。

Discovery 不写 `internal/evidence-registry.json`，不创建 `EV-NNN`。TRD 只核实并登记正式设计中实际引用的当前行为。Plan 只使用 TRD 已引用的 fresh Evidence，不核实或新增 Evidence。Plan 发现事实不足时，按 PEV 修订合同返回 `revision_required + owner: main`，由主流程处理。设计未引用的信息只保留在 `internal/project-context.md`。

Discovery 不读取或调查本次 TR2、REQ、参考要求、候选方案或未来实现链路。后续阶段按以下边界工作：

- TRD 核实设计实际引用的当前行为。
- Plan 只报告阻碍写作的事实问题，由主流程核实。
- Evaluator 只按检查需要，由对应 Evidence Owner 独立复核。
- Execute 只执行 Plan 中已关闭的事实与设计任务。

每次调用内置 Explore 时，必须显式传入 `run_in_background: false`。需要多个 Explore 时，在同一模型回合批量调用，等待所有调用返回完整结果后再合并。异步启动状态不是探索结果。

## 执行步骤

1. **确定项目根、产物根和阶段目录**
   - 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"`，取得 `projectRoot`、`docsRoot` 和 `stageRoot`。
   - 命令非零退出时返回 `blocked`，不自行向上查找项目根或改拼路径。

2. **选择知识来源**
   - 读取 `<projectRoot>/.cospowers/cospowers.config.json`。
   - 按以下顺序选择一个 KB 来源：
     1. 如果已配置且可以加载 `kb.skill`，直接查询该 Skill。
     2. 否则，如果 `kb.localPath` 可读，读取该路径。相对路径以 `projectRoot` 为基准。
     3. 如果两者都不可用，使用 Explore 收集仓库概览。
   - 如果选定的 KB 可以查询但结果不完整或没有命中，不切换到另一个 KB 来源。使用 Explore 补充缺失信息。

3. **整理信息**
   - 对纳入广度地图的主要模块记录：规范名称、别名、业务域、职责、模块类型、主要技术栈、代码根、主要上下游、架构入口和 API 入口。
   - 检查五项必需内容是否都有稳定来源。
   - 如果 KB 提供共享组件、API 概览、数据模型入口、已知故障模式或排障信息，也记录这些内容。缺少这些附加内容不算缺失，不为此调用 Explore。
   - KB 信息可作为现有系统事实使用。
   - KB 与代码冲突时，以代码为准，并记录冲突和双方来源。
   - 无法确认的字段写 `未验证`。

4. **补充缺失信息**
   - 如果 KB 已覆盖五项必需内容，不调用 Explore。
   - 如果 KB 只覆盖部分内容，只使用 `subagent_type="Explore"` 调查缺失项。
   - 如果没有可用 KB，按互不重叠的产品域或代码仓库拆分为 1 至 5 个 `subagent_type="Explore"` 调用。
   - 每个 Explore 简报只包含：缺失项、允许搜索的范围或起始线索、停止条件、返回格式。不要包含本次 TR2、REQ 或需求相关的调查方向。
   - Explore 只返回：搜索范围、稳定来源、项目级事实、未找到某项信息的搜索记录、未验证项。
   - Explore 不得写文件、读取阶段输入、追踪详细实现、选择目标、评分、询问用户或调用其他 Agent。

5. **合并结果**
   - 等待本批所有 Explore 返回完整结果后再合并。
   - 合并重复模块。保留稳定代码根、代表性入口、主要上下游和未命中范围。
   - 如果 Explore 返回空结果或截断结果，将对应项标为 `未验证`。不重新委派同一任务，也不由 Discovery 串行重做。
   - Discovery 只能直接读取 KB 和 Explore 已明确定位的稳定入口，不得自行进行开放式代码搜索。

6. **确定状态**
   - `sufficient`：五项必需内容都有稳定来源。
   - `partial`：仍有未验证项，但现有信息可供后续阶段使用。
   - `blocked`：找不到项目根、必要来源不可读或目标文件不可写。
   - 没有找到对象时，记录实际搜索范围，不要断言对象不存在。

7. **写入文件**
   - 只有本 Skill 可以写 `stageRoot/internal/project-context.md`。
   - 使用下方固定结构完整覆写该文件。
   - 文件默认不超过 200 行和 20 KB。超过限制时，合并同类模块、缩短描述，只保留稳定入口。
   - 该文件只供主流程和 Plan 了解项目结构及现有名称。它不是正式需求或设计的权威来源，也不是 Evidence Registry 或 Execute 输入。
   - 文件中不得出现 `EV-NNN`。

## 返回要求

只有 `internal/project-context.md` 已成功写入且可读时，才能返回 `sufficient` 或 `partial`。同时返回文件路径和覆盖摘要。仅启动或完成 Explore 不能返回成功状态。

返回 `blocked` 时，列出准确路径、已检查的范围和解除条件。

```markdown
# 项目上下文

## 来源与覆盖
| 来源 | 入口或路径 | 状态 | 未覆盖维度 |
|---|---|---|---|

| 广度维度 | KB 覆盖 | Explore 补充 | 稳定入口 |
|---|---|---|---|
| 产品或仓库整体结构 |  |  |  |
| 主要模块及职责 |  |  |  |
| 模块依赖或上下游 |  |  |  |
| 主要技术栈 |  |  |  |
| 关键代码或文档入口 |  |  |  |

## 项目概况
- 项目定位：
- 仓库组成：
- 架构形态：
- 构建、启动和测试入口：

## 模块地图
| 规范模块名 | 别名 | 业务域 | 核心职责 | 模块类型 | 主要技术栈 | 代码根 | 主要上下游 | 架构入口 | API 入口 | 来源与状态 |
|---|---|---|---|---|---|---|---|---|---|---|

## 关键入口
| 类别 | 路径或符号 | 用途 |
|---|---|---|

## KB 附加架构知识
| 模块或共享组件 | 现有 API 概览 | 数据模型入口 | 已知故障模式或排障知识 | 来源与状态 |
|---|---|---|---|---|

## 未验证范围
| 缺口 | 已搜索范围 |
|---|---|

## 探索状态
- 状态：sufficient / partial / blocked
- 依据：<覆盖与缺口摘要>
```

不要读取 TR2、TRD、Design Brief、Plan、阶段 `input/` 或聊天中的本次设计方向。不要修改这些文件或正式设计。不得向用户提问。返回结果后结束。
