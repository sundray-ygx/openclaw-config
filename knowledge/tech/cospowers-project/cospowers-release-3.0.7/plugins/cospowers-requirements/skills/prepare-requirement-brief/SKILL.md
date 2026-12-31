---
name: prepare-requirement-brief
description: Use when cos-user-requirement has collected raw inputs and a project context map and needs the first deterministic requirement-brief.md prefill
user-invocable: false
---

# 预填需求简报

## 目标

从原始材料和非权威项目地图创建结构完整、可继续澄清的 `internal/requirement-brief.md`。以候选需求为主体，把材料位置和作用映射到 RQ；材料本身不自动成为目标权威。

## 创建并预填 Brief

1. **绑定并检查输入** —— 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs" --feature none`，将返回的共享 `stageRoot` 绑定为阶段根（固定共享目录，不随特性切换），完整读取 `input/`、`internal/project-context.md`，以及插件配置 `templates.requirement-brief` 和 `rules.briefDfxBaseline` 指定的 Brief 模板与 DFX 基线。任一输入不可读或目标文件不可写时返回 `blocked`；信息不完整不是阻塞。
2. **创建 Brief** —— 从模板首次创建 `internal/requirement-brief.md`，立即写入包含全部章节、表头、状态枚举和 `review_status: pending` 的文件骨架；再依次编辑 §1 与 §2.1、§2.2、§3 与 §5。每段完成后立即落盘。本 Skill 写入后退出，此后主流程是 Brief 的唯一写者。
3. **预填需求概览** —— 按原始材料填写问题、用户、场景、痛点、结果、范围和成功判定；不能由原文确定的字段保留已有线索并设置相应状态。
4. **拆分候选 RQ** —— 把每条能够独立确认、修改、排除或验收的候选需求拆为稳定 `RQ-NNNN`。行为、约束、边界、异常、兼容、数据、DFX、删除或变更意图分别承接，不用宽泛 RQ 吞并具体约束。原始输入明确指定的约束即使包含技术名称，也按原意拆为 RQ，不得因涉及技术而跳过或泛化。
5. **绑定来源位置** —— 为每个 RQ 反向绑定材料中的精确位置，并标明该位置是目标诉求、事实背景、参考线索还是待澄清信息。只有主流程 grilling 后 confirmed 的 RQ 才定义本次目标。
6. **预填 DFX** —— 原始材料明确提出的 DFX 按原意写入 §2.2.1。每个固定维度只能出现一次：能被 §2.1 已有候选 RQ 完整承接时，留空 DFX RQ ID 并只在“覆盖关联 RQ”列引用已有 RQ，不得重新定义或新建语义重复的 RQ；只有能独立确认和验收的 DFX 目标才分配新的 `RQ-NNNN`。从 DFX 基线提取全部 L0 Rule ID，逐条写入 §2.2.2，并预填要求摘要、适用性建议和依据；每个字段只写一句，不复制基线细则。能初步判断时标记 `decision_required`，不能判断时标记 `no_information`。L1/L2 只在原始材料明确要求时形成候选，基线或模板示例不得直接成为目标。
7. **填写参考候选** —— “参考”“深度参考”“沿用”或“保持一致”等内容绑定相关 RQ 并写入 §3.2。项目地图中的模块、入口和 KB 内容只能写为候选线索或 `explore_required`，不得写成已验证事实；§3.1 只收录原始材料自身提供且具有稳定证据的事实。
8. **记录外部过程证据** —— 按实际输入写为 `已提供`、`[待确认：尚未提供]`、`[待确认：尚未开展]` 或 `不适用：原因`。此处 `[待确认]` 只表示外部过程尚未完成，不是需求语义缺口，也不阻塞 PEV；不得伪造现实状态。
9. **核对预填结果** —— 确认每个候选 RQ 都绑定精确材料位置及作用，全部 L0 Rule ID 各出现一次且保留基线路径；未生成 SD 或 E/F/S，也未把 KB、项目地图、参考实现、当前代码或 DFX 基线直接写成本次目标。无法可靠映射的候选全部纳入回传摘要。

不得先在推理中拼装完整 Markdown；完成一个分段即编辑并落盘。不得深挖本次需求、委派 Explore、询问用户、生成 `SD-NNN` 或形成 E/F/S。信息缺口留给主流程 grilling，不得猜测或返回 `needs_user_decision`。

## 返回

- 完成时只返回 `completed`、Brief 路径、RQ 数、未关闭状态摘要，以及全部未映射候选及其材料位置。未映射候选只回传主流程，不另建来源台账或阶段文件。
- 输入、模板、路径或权限不可用时返回 `blocked`，列出准确位置和解除条件。

只返回 `completed` 或 `blocked`。不要判断初稿是否充分，也不要启动下一动作。
