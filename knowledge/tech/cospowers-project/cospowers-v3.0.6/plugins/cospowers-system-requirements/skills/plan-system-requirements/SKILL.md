---
name: plan-system-requirements
description: Use when a system-requirements context is ready and one lightweight Markdown plan must assign the files derived from its current template to parallel Writers
user-invocable: false
---

# 规划系统需求写作

## 任务

把已经确定的系统需求上下文转换为一个可执行的 Markdown 写作计划。只规划真实写作分工，不编写 TR2、不规划固定 Verify、不启动其他任务，也不向用户提问或等待。

## 输入

调度方传入绝对 `projectRoot`、`stageRoot`、`runId`、`requirementInput`、`templatePath`、`contextPath`、`writersRoot`、`candidateRoot` 和唯一 `planPath`。这些路径已经由入口冻结，不重新拼接、改写或迁移，也不自行向上查找项目根。完整读取：

- 本 run 的 `requirements-context.md`；
- `templatePath` 指向的系统需求模板；
- [系统需求编写规则](../cos-system-requirement/references/authoring-rules.md)；
- `<projectRoot>/.cospowers/rules/2-system-requirements/` 下的 `mechanical-checks.md` 和 `quality-rules.json`；任一文件不可用时返回 `blocked`，不搜索其他副本；
- 调度方明确传入的补充规则；未传入时不自行搜索同名规则。

先使用 Context 中的需求材料内容地图、已确认目标、已关闭决定和 Evidence 规划任务。只打开 `requirementInput` 中与任务划分、覆盖检查或冲突核实直接相关的锚点；现有信息不足以保证目标进入 Writer 任务时再扩大读取范围，不默认重新通读整份材料。Context 与原文冲突时停止，不自行选择目标。

读取 Context 和模板时，核对适用 DFX 是否已有可验证的目标或合理的不适用结论；量化指标同时核对目标值、单位和适用条件。即使 Context 标为 `passed`，目标仍未确定时也返回 `needs_user_decision` 和具体缺口，不把缺失目标安排成 Writer 的技术未知。

上下文的可写作结论不是 `passed`、目标仍有分叉或必需输入不可读时，不写部分 Plan，返回 `needs_user_decision` 或 `blocked`。

## Writer DAG

先理解当前模板的内容边界，再生成本轮候选文件集。不要为了适配检查器改写模板结构：

- `index.md` 承载文档标题、前置说明和全局摘要；只描述模板自身的 frontmatter 不写入 TR2，模板明确要求保留到输出的 frontmatter 则按其要求填充；
- 模板使用清晰的一级章节时，每个一级章节对应一个内容文件；模板采用其他稳定层级时，按其最外层逻辑内容单元拆分，并在 Plan 中写清每个文件对应的模板范围；
- 章节文件使用 `chNN-<章节标题>.md`，其中 `NN` 按模板顺序从 `01` 递增；
- `<章节标题>` 直接取自模板对应标题，只去掉原有编号、空白、路径分隔符、逗号、分号、竖线、反引号和其他不适合文件名的字符；保留原始语言与用词，不翻译或改写；
- 文件集只由当前模板推导，不沿用历史章节数量、名称或文件清单。

根据待写条目数量、每条所需内容和跨文件关联安排 1～4 个 Writer，不按文件数量平均分配。存在多个可独立写作的内容组时使用至少 2 个并保持并行；只有文件集无法合理拆分时才使用 1 个。每个候选文件必须各有且仅有一个 Owner。

在 `plan.md` 中使用一张 Writer 任务表作为文件所有权和依赖关系的唯一来源，列名固定为：

```markdown
| Task ID | 负责文件 | 依赖 Task | 写作目标 | Context/Evidence | 完成条件 | 跨章交接 |
|---|---|---|---|---|---|---|
```

- `Task ID` 使用唯一的 `W1`～`W4`；
- `负责文件` 从本轮模板推导出的文件集中填写精确文件名，多个文件用逗号分隔；
- `依赖 Task` 只写表内 Task ID，多个依赖用逗号分隔；没有依赖写 `-`；
- 上述两列只使用逗号分隔多个值；其余列可使用分号或顿号组织内容。所有单元格都不使用竖线；
- `写作目标` 写明本任务要完成的内容。
- `Context/Evidence` 列出所需的 Context 小节、EVD ID、需求材料锚点和对应模板章节。材料锚点使用 `requirementInput` 标题、需求 ID 或直接关联段落，使 Writer 能定位所需内容而不通读无关输入。跨章节目标要列入每个受影响 Writer。
- `完成条件` 写明可判断的验收要求，并列出该 Writer 文件适用的 PRE、Critical/Error 规则 ID 及简短要求，不复制整份 Checklist。
- `跨章交接` 写明需要交给 Integrator 统一的术语、编号、指标或引用。

一个文件包含较多重复内容单元时，优先把它单独分配给一个 Writer，并在任务表后增加该文件的紧凑条目清单，列出稳定的编号、名称和范围，按业务关联划分自然写作批次。对应任务行只引用该清单，不复制全部内容。该清单只确定本轮需要写哪些内容，不代替正文；其他 Writer 需要引用这些内容时使用同一清单，避免各自重新推导编号和数量。

其余文件按关联性分组，例如 DFX 与设计输入、测试点与需求跟踪。某个 Writer 已独占明显较大的文件时，优先把其他重任务交给可独立执行的 Writer；确实无法拆开时保留原分组。

Writer 默认无依赖并在同一波启动。把强关联章节交给同一个 Writer；术语、编号、计数和跨章引用交 Integrator，不要为这些整合事项增加 Writer 依赖。只有某 Writer 缺少另一个 Writer 的实际产物就无法开始写作时才声明依赖。Integrator 固定等待全部 Writer，Verify 固定等待 Integrator 和结构检查，不写入 Writer 任务表。

## 产出

把 `plan.md` 写入指定的绝对 `planPath`，开头使用独立行记录 `Run ID:` 和绝对 `Candidate Root:`，随后包含本轮目标、Writer 任务表、统一编号与术语约定、Integration 检查重点。共享术语和编号在约定中统一；多个 Writer 会引用的指标直接指向 Context 中已确认的值、单位和适用条件，不重新决定。文件内适用的硬规则由各 Writer 的 `完成条件` 覆盖；跨章规则统一放入 Integration 检查重点，至少包含 PRE-04～PRE-07 及适用的全文 Critical/Error 规则。Plan 是运行期任务单，不是需求权威；执行波次由任务表依赖推导，Verify 按固定协议执行。

文件集、Owner 和依赖确定后，及时将计划写入 `planPath`，不在聊天回复中展开全文。计划较长时，按小节或少量完整任务行分次写入，每次立即保存；补充内容时只追加或局部修改，不反复重写全文。全部内容落盘并自检通过后，再返回 `completed`。

写完后自行核对；不要自行调用检查器：

- `index.md` 和当前模板的每个最外层逻辑内容单元都有唯一 Owner，文件集完整覆盖模板且没有重复；章节文件名保留对应模板标题的原始语言与用词；
- 每个依赖都指向表内其他任务，不存在自依赖或循环依赖；
- Writer 可仅凭指定上下文开始写作；
- 每个目标、规则和验收项都进入至少一个 Writer 的精确输入闭包，不能因减少读取而遗漏；
- 文件内适用的 Critical/Error 和 PRE 已进入对应 Writer 完成条件，跨章硬规则已进入 Integration 检查重点；
- Plan 没有新增或改变系统需求目标。

成功后只返回 `completed`、Plan 路径和 Writer 数量；波次和文件 Owner 由 `check-plan.mjs` 的已校验结果提供。目标分叉返回 `needs_user_decision`；输入或写入条件不可用返回 `blocked`。
