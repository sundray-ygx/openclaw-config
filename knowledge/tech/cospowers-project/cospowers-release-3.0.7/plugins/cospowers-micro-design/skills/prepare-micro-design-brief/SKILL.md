---
name: prepare-micro-design-brief
description: Use when cos-micro-design has collected raw inputs and a project context map and needs the first deterministic micro-design-brief.md prefill with candidate MD anchors and scale evidence
user-invocable: false
---

# 预填微设简报

## 目标

从原始输入和项目地图生成 `internal/micro-design-brief.md` 的首次预填，铸造候选 `MD-NNN`，并把规模判定所需的事实就位。预填只搬运有来源的事实，不做规模判定，不代用户做取舍。

## 预填简报

1. **绑定阶段目录与模板** —— 接收调度方传入的 `projectRoot` 与 `stageRoot`；`stageRoot` 按原值使用，不重新拼接，也不自行向上查找项目根。从插件配置 `templates.micro-design-brief` 读取 Brief 模板路径。模板不可读时返回 `blocked`，不写部分 Brief。
2. **读取预填输入** —— 完整读取 `input/` 下的全部原始材料和 `internal/project-context.md`；主流程传入的上游来源（`upstreamSource`，无上游时为 `none`）指向已发布 TR1/TR2 产物，**原位只读、不复制**。`input/` 为空且 `upstreamSource` 为 `none`、或项目地图缺失时返回 `blocked`。上游产物与用户原始材料同等处理：按其内容拆分需求候选和预填规模判定事实，并在来源处注明上游 runId（如 `TR2: <runId>`）；不得把上游编号改写成 `MD-NNN`，不得因上游已确认而把候选直接判定为已确认目标。
3. **拆分需求候选** —— 把原始材料拆成可独立确认、修改、排除或延期的最小需求单元。一句话表达多个可独立取舍的诉求时拆开；同一诉求的重复表述合并为一条。拆分只依据原文语义，不引入原文没有的需求。
4. **铸造候选锚点** —— 按 `.cospowers/rules/5-micro-design/rules/confirmed-scope-contract.md`（项目根）的铸号规则，为每个需求候选铸造 `MD-NNN`，从 `MD-001` 起顺序递增，不复用、不跳号。全部候选先写入 §4.1 目标项并置 `status: unmapped`；原文明确表示不做或延后的，写入 §4.2 或 §4.3 并如实记录原文依据。原文没有表态的候选一律留在 §4.1，由主流程 grilling 处置，不得代用户排除。
5. **预填改动位置线索** —— 原始材料或项目地图已给出模块、文件、函数、接口或表名时，填入对应锚点的改动位置列并注明来源；没有来源的留空，不推测。
6. **预填规模判定事实** —— 按项目地图的模块归属证据，填写 §2 三条判据的**证据列**：候选触及哪些模块、这些模块分属哪些服务或仓库、是否存在跨模块接口。**结论列一律留空**，由主流程判定。
7. **预填其余章节** —— §1 改动一句话按原文归纳；§3 改动类型结论留空，只记录判定线索；§5 涉及模块与文件范围按已知事实填写；§6 全局强约束搬运原文中的硬约束；§7 DFX 七维保留全部七行，结论列留空；§8 验收口径搬运原文中可执行的验收表述；§9 外部过程证据按原文如实标记，原文未提及的写 `[待确认：尚未提供]`。
8. **写入 Brief** —— 本 Skill 是 `internal/micro-design-brief.md` 的首写者，写入后不再修改该文件。frontmatter 的 `review_status` 置为 `pending`。已存在 Brief 时不覆盖，返回 `blocked` 并说明已有文件路径。

已精确定位的路径或符号可以直接读取以确认事实；未知位置、能力存在性或跨文件流程委派只读 Explore，独立任务一次性并发，单批不超过 5 个。Explore 只补证，不定义目标语义。

不得铸造 `MD-NNN` 以外的编号，不得判定 `scale_verdict` 或 `change_type`，不得填写 DFX 结论，不得询问用户，不得编写任何设计正文，不得写入账本。

## 返回

- 写入完成后返回 `completed`、Brief 路径、候选锚点摘要（锚点数、已有改动位置的锚点数、原文明确排除或延期的锚点数）和规模判定线索摘要（触及的模块清单及其服务归属）。
- 模板、原始输入、项目地图、路径或权限不可用，或 Brief 已存在时返回 `blocked`，列出准确路径和解除条件。

`completed` 只表示预填完成，不表示 Brief 已充分。不要判定规模、不要澄清需求、不要编写说明书、不要启动 PEV。
