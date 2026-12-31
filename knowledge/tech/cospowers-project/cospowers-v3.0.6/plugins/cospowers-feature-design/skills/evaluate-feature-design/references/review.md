# 评审范围与结果

## 检查项与依据 checklist

语义评审依据 master 统一下发到 `.cospowers/rules/3-feature-design/rules/` 的 checklist：`design-review/` 下六个 design-0N checklist 与 `模块设计规范.md`（源头取自 cospowers-module-design，逐字节一致，由仓库测试守卫），通用规范在 `business/` 与 `dfx/`。检查 ID 与机械校验保持稳定，各检查适用的 checklist 条目见下表，条目到本阶段模板章节的落点见后文映射。

| ID | 检查内容 | 主要输入 | 依据 checklist |
|---|---|---|---|
| FD-PRE | 方案已确认、正式文件齐全、Plan 绑定与所有权有效 | 方案、Plan、正式文件 | 无（机械检查，由 `scripts/check-design.mjs` 判定） |
| FD-REQ | 整份系统需求与验收要求均有设计落点，正文落实已确认方案 | 系统需求、方案、index 及对应章节 | design-02-tech-requirements-design-checklist.md 全部；design-04-high-level-design-checklist.md §01（1.1 需求覆盖、1.3 性能指标）；design-01-doc-writing-standards-checklist.md §03 可追溯性、§04 完整性 |
| FD-STRUCT | 特性边界、模块职责、数据归属、仓库映射和跨模块协作一致 | 方案、结构、流程 | design-04 §02（2.1～2.3 方案选型）、§03（3.1/3.2 结构）、§01 之 1.2 对手分析；design-03-overall-design-checklist.md §03 软件总体架构、§05 模块设计；模块设计规范.md 全部；design-06-never-again-principles-checklist.md 中结构相关条目 |
| FD-API | 契约完整，接口清单与 OpenAPI、流程和数据类型一致 | 接口、OpenAPI、流程 | design-04 §07（7.1～7.3 接口与函数）、§08（8.1/8.2 OpenAPI 规范）；.cospowers/rules/3-feature-design/rules/business/错误码规范.md（错误语义与错误码）；design-01 §02 图表绘制与数据字典 |
| FD-FLOW | 正常/异常流程、状态、事务、并发、数据与配置能支持目标 | 流程、结构、相关方案与事实 | design-04 §04（4.1 流程覆盖、4.6 避免业务中断）、§05 数据结构设计、§06（6.1～6.3）、§09 数据规范；design-03 §04 系统流程；.cospowers/rules/3-feature-design/rules/business/02-MySQL开发规范.md（DDL，仅 MySQL 引擎适用；其它引擎以背景简报列出的项目规范为准）、.cospowers/rules/3-feature-design/rules/business/日志规范.md；design-06 中流程相关条目 |
| FD-DFX | 当前设计所涉及的 DFX 目标和适用规范得到落实 | 需求、方案、DFX、相关流程与规则 | design-03 §06 关键特性设计；design-04 §04 之 4.2 可调试性～4.5 可靠性；.cospowers/rules/3-feature-design/rules/dfx/安全.md、.cospowers/rules/3-feature-design/rules/dfx/安全需求识别检视表.md、.cospowers/rules/3-feature-design/rules/dfx/性能.md；design-05-i18n-design-checklist.md 与 .cospowers/rules/3-feature-design/rules/business/I18N_规范.md（涉及对外文案或多语言时适用）；design-02 §02 设计目标回填核对 |
| FD-FMEA | 适用时分析覆盖关键流程，S/O/D 与 AP 有依据，措施落实到设计 | FMEA、DFX、流程及评分规则 | design-04 §04 之 4.5 可靠性中 FMEA 相关条目；skills/analyze-feature-fmea/references/ 六份 AIAG 评分与审核准则（独立于 design-0N，保持既有分工）。模板示例数值不作为依据，AP 一律以查表为准 |

FD-PRE 由 Evaluator 执行；其余可以按范围分片，一个分片负责一项或多项，不能遗漏或重复归属。每项先检索当前需要的位置，再读取片段、形成结论、写入评审记录，之后才检查下一项。

规范和模板中的示例不是本项目目标。根据当前功能、场景和交付方式判断适用性；不适用写明原因，不生成 finding。尚不能判断时说明缺口，不以猜测扣分；必要检查无法完成则整体 blocked。未做部署、测试或人工审批不能伪装为已完成。

已有事实可以复用。发现事实矛盾或定位不足时，由 Evaluator 指定代码范围委派 Explore 补证，不重跑 Discovery。Reviewer 只报告需补证的问题，不自行扩张探索。

## 公共基线：design-01

design-01-doc-writing-standards-checklist.md（文档写作规范）不单设检查 ID，作为每项语义检查的第一步：各 Reviewer 对所辖文档先核对 design-01 适用条目（编号命名、图例、目录结构、可追溯、示例清理），发现的问题记入对应 FD 检查的 findings，dimension 归 `standards`。

## 模板章节与 checklist 落点映射

checklist 条目沿用「模块级文档」表述，本插件一套特性级文档按下表确定落点；确实不适用必须在 check.details 写明原因，不得静默跳过。

| 产物章节 | checklist 落点 |
|---|---|
| 方案选型.md、ch03 §3.1 方案选型 | design-04 §02；design-02 之 1.5 方案选型 |
| ch03 §3.2 特性整体架构、§3.3 模块划分 | design-03 §03/§05；design-04 §03；模块设计规范.md（独立性、依赖管控、接口最小暴露、单元测试覆盖率、版本兼容逐条核） |
| ch02-对外接口.md、openapi.yaml | design-04 §07/§08；.cospowers/rules/3-feature-design/rules/business/错误码规范.md |
| ch04 §4.1 概要流程 | design-03 §04；design-04 §04 |
| ch04 §4.2 模块设计（核心机制、公共框架、数据结构含 DDL） | design-04 §05/§06/§09；.cospowers/rules/3-feature-design/rules/business/02-MySQL开发规范.md；design-04 §07 的函数粒度条目映射到本节机制与数据结构的描述粒度 |
| ch05-DFX特性设计.md | design-03 §06；design-04 §04 之 4.2～4.5；.cospowers/rules/3-feature-design/rules/dfx/；design-05 |
| index「文档目录」节、§1.5 需求跟踪、§1.6 特性整体目标 | design-01 §1.3（目录节存在、条目与正文标题一致、链接有效）；design-02；design-04 §01 |

design-03 中面向 TRD/总体设计文档的条目（§01 需求分析、§02 设计目标）在特性级以 方案选型.md 与 index §1.5/§1.6 为落点；design-04 的「模块可追溯」（6.3）映射到 ch03 §3.3 与 ch04 §4.2 的对应小节。

## finding 维度归类缺省

- `requirements` ← design-02、design-04 §01
- `feasibility` ← design-04 §03～§06、design-03 §03～§05
- `standards` ← design-01、design-05、design-04 §08/§09、.cospowers/rules/3-feature-design/rules/business/、.cospowers/rules/3-feature-design/rules/dfx/
- `testability` ← design-04 §04 之 4.3、§07 中可测试条目、ch05 §5.3
- `architecture` ← design-03 §03、模块设计规范.md

一个 finding 按主要影响维度单选；Evaluator 负责归类与去重。

## finding 分类

字段沿用 [公共合同](../../cos-feature-design/references/contracts.md)。明确指出文件、位置、观察、违反的需求/方案/规则及修复要求。

- `execute_repair`：在已确认方案内可直接修复正文、契约或遗漏。
- `user_decision`：必须改变目标、边界或已选方案，或存在多个需用户选择的设计方向。route 为 `user_decision` 的 finding，severity 必须至少为 Error；方案级未决问题不得以 Warning/Info 携带通过。

Critical 表示可能造成严重安全、数据损失或核心业务不可用；Error 表示必须修复的设计缺陷；Warning/Info 是非阻塞建议。核心章节缺失、安全或可靠性设计存在 Critical 缺陷时为红线，等级 F。不要因某检查属于安全维度就把其中全部建议升为 Critical。

同一根因只生成一条 finding，relatedFiles 列出共同受影响文件，避免重复扣分。不把格式修复包装为方案选择，不因分数达标忽略 Critical/Error。

## 汇总和计分

沿用概设五维权重：`feasibility` 35%、`testability` 25%、`requirements` 20%、`standards` 15%、`architecture` 5%。每维从 100 分开始，按该维去重后的 Critical -40、Error -20、Warning -8、Info -0，最低 0 分；加权总分四舍五入到两位小数。

完整评估后：存在 Critical 时 grade=F；否则 A 为 95～100、B 为 80～不足95、C 为 65～不足80、D 为不足65。没有 Critical/Error、无失败检查且 score≥80 才 passed；其余 failed。Warning 单独存在且总分达标时可以通过。

技术 blocked 或 FD-PRE 失败而未开展语义评审时，score、grade 为 null，不伪造完整评分。完整报告必须包含上表全部检查；失败检查应有对应 Critical/Error finding。FMEA 不适用可填 not_applicable，但须与方案一致。

Reviewer 不评分、不决定最终 route；Evaluator 核对证据、归类、去重、计算并写入完整报告。报告校验器只检查结构、覆盖、计分一致性和文件归属，不代替语义评审。
