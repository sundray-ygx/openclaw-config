# 修订已发布产物合同

由 `cos-master -revise feature-design <改动要求>` 重入本阶段时，主控参数区首行会是「修订要求：…（对已发布产物的修订，按入口 Skill 修订流程处理，不新建 run）」；SKILL 在那一刻读取本合同并只按本合同执行。没有这一行就是正常流程，不读本合同。

本合同替代前面全部步骤：不启动 Discovery、不建或改 Brief、不委派 Plan / Execute / Verify，不新建 run，不改权威文件、账本与评估记录，不动其它阶段的产物。

1. **定位 run。** 调用方给了 runId 就用它；没给时 `stageRoot/output/` 下只有一个 run 就用它，多个用 `AskUserQuestion` 让用户选，不猜、不取最新。正式产物是 `stageRoot/output/<runId>/` 下的 `方案选型.md`、`index.md`、`ch02-对外接口.md`、`ch03-结构设计.md`、`ch04-流程设计.md`、`ch05-DFX特性设计.md`、`openapi.yaml`。找不到已发布产物时告诉用户「这个阶段没有可修订的正式产物」并返回阶段失败，不改任何东西。
2. **只澄清本次改动。** 最多一问，选项里带上你数出来的位置（哪几个文件、几处）；能唯一确定时不问。`autorun=true` 时不提问：不唯一就返回阶段失败并说明歧义，不猜。
3. **直接编辑正式产物。** 只改用户点名的内容，不顺手改别处、不重排结构、不更新日期或版本字段。
4. **校验。** 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/check-design.mjs" output --run "<runId>" --project "<projectRoot>"`（与 Execute 收尾用的同一条命令，查 output 六个文件的结构与交叉引用）；不过就把问题原样给用户，不自行扩大改动范围。
5. **记录。** 在 `stageRoot/internal/amendments.md` 追加一段（文件不存在先写一行 `# 修订记录`）：

   ```markdown
   ## 修订 N · <ISO 时间> · by user
   - 要求：<改动要求原文>
   - 方式：direct（未重新评审，评估结论仍对应修订前的内容）
   - 变更文件：<文件（几处）、…>
   - 发起：cos-master -revise feature-design
   ```

   N 是本文件里已有段数 + 1。
6. **回到确认。** 展示改了哪些文件几处、amendments 第几条，并说明本次没有重新评审。`autorun=false` 回到本阶段原有的产物确认题（确认 / 还要改）；用户还要改就从第 2 步再来一轮，追加新一段记录；确认后按原有收尾返回阶段成功。`autorun=true` 直接返回阶段成功。
