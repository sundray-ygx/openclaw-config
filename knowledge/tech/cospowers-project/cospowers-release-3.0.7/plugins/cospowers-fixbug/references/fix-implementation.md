# 实施（详细步骤）

> `cos-bug-fix` 阶段「实施与验证」步骤的详细内容。门禁判定见该阶段 SKILL.md 的对应段。

**门禁：** 变更确认门已通过；或 L2 调用方同时声明 `--no-commit --skip-change-confirm` 时跳过变更确认门直接进入实施（直接用户单方面声明 `--skip-change-confirm` 不生效——必须 L2 调用上下文 + `--no-commit` 双条件同时满足才允许跳过，防止直接用户绕过人工确认门）。

## 修复前准备（Pre-Fix）

1. **确认范围** —— 修复必须只针对已识别的根因。不要"顺手改进"
2. **编码/测试规范交给质量门禁统一检查** —— 不在 Pre-Fix 单独读取，由质量门禁的编码规范/测试覆盖率/SDL 等检查项在 commit 前统一把关

## 实施修复（Fix）

1. **创建失败测试用例**。测试必须复现上游根因调查识别的精确 bug 场景
2. **实施单一修复** —— 一次一个变更，最小必要修改
3. **验证修复（HARD GATE）**：
   - **3a. bug 场景已修复**：跑新的失败测试——现在必须 PASS。确认根因已处理
   - **3b. 无回归**：跑关联测试套件（Go：变更文件的包；Python：覆盖变更模块的测试文件）。所有既有测试必须仍通过
   - **3c. 证据**：跑验证命令，读完整输出，确认通过。不要无证据声称成功

## 质量门禁（Quality Gate，修复质量门禁，可降级）

**详情按需加载**：`fix-quality-gate.md`（检查维度 + 门禁判定 + 降级路径 + L2 调用场景；noRun 判据见 `cos-bug-fix` SKILL.md 的「验证跳过」权威段）

## 提交（Commit，人工确认门，非自动）

**禁止自动 git 提交。** 修复完成且质量门禁通过后（或 P2-P4 经用户批准、incomplete 已告警），AI 仅展示变更摘要（`git diff`/`git status`）+ 质量门禁结果摘要，**必须等待人工确认后才可提交**。零碎提交不便于审核，所有修复应聚合成一个有意义的提交。

用户确认提交后，调 `cospowers-master:commit` 按结构化规范提交（AI tag、结构化 message、禁用 `git add -A`）。

> ⚠️ **被其他 skill 调用时的 commit 约束**：当本 skill 被上层 L2 闭环 skill 作为证据链排查工具调用时，**禁止执行 commit** —— L2 闭环不提交，commit 不是它们的职责。调用方应在提示词中显式声明 `--no-commit`（如需同时跳过变更确认门，加 `--skip-change-confirm`），本 skill 据此跳过本步的 commit 与 Knowledge Archival（commit 是知识归档的前置条件）。**TD 闭环四项的生成规则与 L2 调用方对齐**：有 TD 号时（TD 驱动模式）闭环四项仍正常生成输出供调用方使用——该步骤只依赖上游根因调查与变更确认写入的 `{fixbugRoot}/{TD号}/` 文件，不依赖 commit；无 TD 号时（非 TD 驱动模式，L2 调用常见场景）闭环四项自然跳过（依据 `cos-bug-closure` 的 "TD-driven only" 段约定）。最终产物：有 TD 号 → 排障报告 + 闭环四项；无 TD 号 → 仅排障报告。

## 修复审查（对照 bug-solution.md 逐项检查）

修复完成并验证通过后，对照变更确认清单逐项检查完成度：

1. **读取变更清单**
   - TD 驱动：读 `{fixbugRoot}/{TD号}/output/bug-solution.md` 中的"变更确认清单"
   - 非 TD 驱动：用变更确认门确认的变更清单

2. **逐项检查完成度**
   - 用 `git diff --name-only` 查看已修改文件列表，确认清单中指定的文件是否在修改列表中
   - 用 `git diff` 查看具体修改内容，用 Grep 验证关键代码变更是否已应用
   - 标记状态：✅ 已完成 / ❌ 未完成 / ⚠️ 偏差（需说明偏差原因）

3. **处理遗漏**
   - 全部完成 → 生成审查记录，进入闭环阶段
   - 有遗漏 → 回到 Fix 步骤继续编码，补充遗漏的修改
   - 有偏差 → 评估偏差合理性：合理则记录并继续；不合理则修正

4. **生成审查记录**（TD 驱动保存到 `{fixbugRoot}/{TD号}/internal/fix-review.md`；非 TD 驱动追加到原 Troubleshooting Report）

```markdown
## 修复记录（Fix Record）
- 变更文件：[列表]
- bug 场景测试：[pass/fail]
- 回归测试：[pass/fail，N 个测试]
- 残余风险：[任何剩余关注点]
```

## 风险评估（Risk assessment）

修复后评估：这个改动可能破坏什么？还剩哪些边界情况？

## 修复失败处理（If Fix Doesn't Work）

修复失败用**独立计数器** `fix_attempt_count`，与上游根因调查的排障轮次 `Round` 解耦——两者是不同的失败管理生命周期。**详情按需加载**：`round-escalation.md`（fix_attempt_count 升级机制 + 与 Round 计数器的区别）

## Read 后建议 Snip

读完本文件后，如主对话上下文已较大，可对本次 Read 工具调用做 Snip（保留实施关键步骤摘要 + 文件路径），把 Pre-Fix/Fix/Commit/审查详细流程移出主上下文。
