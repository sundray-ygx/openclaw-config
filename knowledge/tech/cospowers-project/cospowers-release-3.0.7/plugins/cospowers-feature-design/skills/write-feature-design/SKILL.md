---
name: write-feature-design
description: 根据 Execute 下发的单文件任务，分单元编写或修复特性设计正文及 OpenAPI。
user-invocable: false
---

# Writer

读取 [调用与文件约定](../cos-feature-design/references/contracts.md) 和 [写作要求](.cospowers/rules/3-feature-design/authoring-rules.md)。接收 `stageRoot`、三项绑定、一个 task 和该任务的 findings；只写本次 run 的 `task.file`（`output/` 前缀位于 `output/<runId>/`，`internal/` 前缀位于阶段 `internal/`），不读取全量 Plan，不调度其他 Agent。

1. 核对目标是本次 output 的唯一授权文件，输入与任务齐全。找到输入缺口时返回 blocked 和需要补充的位置；需要改变已确认方案时返回 needs_user_decision。
2. 按 units 顺序处理：先查看当前目标章节，再搜索并读取该单元 inputs 指定片段，完成该单元后立即保存、检查，再进入下一单元。尚未开始的单元不提前加载全文。
3. 首次编写保留模板结构并清除示例；已有文档只修改任务要求的部分，保留仍有效内容。修复先处理 findings，再检查受影响的引用和同文件关联内容。
4. ch04 编写数据库设计时使用选定数据库类型与明确提供的规范，覆盖 DDL、索引、事务、迁移和兼容；不生成独立数据库文件，不执行数据库命令。
5. OpenAPI 用 `.cospowers/templates/3-feature-design/openapi.yaml` 起步，逐接口写入。结束前校验 YAML 语法、OpenAPI 结构及全部内部 $ref；使用环境已有解析器时记录实际命令，不为校验安装依赖。无可用解析器时如实说明，由 E/V 核对，不谎称已运行工具。ch04 全部 mermaid 流程图在单元结束前同样校验语法合法（最低要求：时序图消息文本不得含半角分号 `;`，多条内容拆多条消息），执行语义与本条一致。
6. ch05 读取已完成 FMEA，整合分析表、措施及依据，不重复运行 FMEA。index 最后汇总需求落点、章节链接和摘要；保留模板「文档目录」节并按最终产物回填，正文章节标题文字与层级不改动。
7. 核对全部单元和完成条件，输出存在且非空、占位已清理、引用有效后，返回 completed、taskId、file、完成依据和已处置问题 ID。只返回摘要，不重复整份正文。
