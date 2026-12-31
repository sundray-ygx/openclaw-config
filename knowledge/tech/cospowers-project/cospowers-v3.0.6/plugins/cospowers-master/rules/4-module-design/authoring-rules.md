# 模块设计编写规则

## 产物顺序

模块概要设计阶段的唯一根目录是调度方传入的 `stageRoot`，由 `scripts/paths.mjs` 按 `paths.docsRoot` 解析。所有本阶段写入文件都必须落在该目录下：输入在 `input/`，Discovery、Plan、数据库/FMEA JSON、Module/Cross Evaluation 在 `internal/<module>/`，正式产物在 `output/<outputRunId>/<module>/`。`outputRunId = YYYY-MM-DD-<project>`，日期由主流程按任务启动时的 Asia/Shanghai 日期冻结，项目名取 `basename(projectRoot)`。正式产物消费者接收 `projectRoot + stageRoot + module + outputRunId + optional tr3Root`，不得读取系统日期或自行切换目录；Discovery 保持原有不含 `outputRunId` 的内部输出合同。外部 TR3 和来源只读；任何 Skill 都不得创建 `database/`、`fmea/` 或 `evaluation/` 错层子目录。

模块方案必须包含 `design_mode`、`input_mode`、`tr3_design_ref`、`openapi_ref`、`source_refs` 和 `approval` 六项最小绑定信息；这些字段由主流程本次调用显式校验后，才允许 Plan、Execute、Database、FMEA 和 Evaluator 读取。`tr3_design_ref` 或 `openapi_ref` 缺失时填写“不适用”，不得伪造路径。

主流程先完成并取得用户对 `<stageRoot>/output/<outputRunId>/<module>/module-option-selection/模块方案选型.md` 的批准。Detail 的 Execute 只按该方案编写同一模块目录下的 `index.md`、`ch02-模块职责和边界.md`、`ch03-对外接口.md`、`ch04-内部设计.md`、`ch05-DFX特性设计.md`；Brief 也生成这 4 个章节，完整编写 Ch.4，其他章节明确标注不涉及，并合并为 `module-design-brief.md`。不得在正文中新增或改写方案语义。

## 内容标准

- Ch.2 明确职责、边界、排除项、仓库映射和选型结论；
- Ch.3 在 OpenAPI 存在时只引用绑定契约，覆盖外部依赖失败策略，不重复定义或改写接口契约；OpenAPI 不适用时按已批准来源说明接口目标或明确不涉及；
- Ch.4 包含子模块、流程、算法、数据结构和异常截断；流程有 Mermaid 与步骤表；
- Ch.5 将总体设计第 6 章或 evidence 来源中的适用 DFX 目标逐项落实到机制、接口、配置、日志、监控和自测锚点，覆盖 9 个模块 DFX 维度；
- 任何章节不得为空，不适用写明原因；禁止模板示例值；设计流程中禁止放实现代码。

## 数据与 FMEA

持久化模块的 `database-design.md` 包含完整 DDL、ER 图、索引用途、分区/备份恢复和权限。Ch.4.5.1 只摘录 3～5 张关键表且与完整 DDL 一致。

Ch.5.2.5 的 FMEA 必须由 `analyze-module-fmea` 生成，使用 17 列字段、S/O/D 规则和 AP 查表，禁止 RPN 或主观 AP。

完整应用 `<projectRoot>/.cospowers/rules/4-module-design/rules/design-review/`、`<projectRoot>/.cospowers/rules/4-module-design/rules/dfx/` 和 `<projectRoot>/.cospowers/rules/4-module-design/rules/business/`。
