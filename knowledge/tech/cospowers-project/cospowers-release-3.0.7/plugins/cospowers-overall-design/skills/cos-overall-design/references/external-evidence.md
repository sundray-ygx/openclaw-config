# External evidence 闭环合同

Reviewer 以 `blocking: true, owner: main` 报告缺少阶段外部材料的问题。主流程不能据此直接修改设计；外部材料必须先复制到本阶段 `input/`，再登记为窄作用域的 `EX-NNN`。它不是设计权威，不进入 Evidence Registry，也不能自行改变 TRD 语义。

## 登记

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/scripts/manage-external-evidence.mjs" record \
  --finding-ids F-001,F-002 \
  --check-id SYS-PERFTEST-01 \
  --rule-id SYS-PERFTEST-01 \
  --closure-type provided_evidence \
  --source input/performance-report.pdf \
  --normalized-text input/performance-report.txt \
  --rationale "报告给出了本次评审所需的基准数据" \
  --affected-reqs REQ-001 \
  --changes-design-semantics false
```

- `closure-type` 只能是 `provided_evidence | not_applicable | allowed_alternative`。
- `provided_evidence` 必须给出 `input/` 内的真实来源；Markdown、纯文本、JSON、YAML、CSV 和日志可直接作为规范化文本，其他格式还必须给出 `--normalized-text`，其内容必须是该来源的可评审提取文本。
- 另两种 closure 不接收来源文件，但必须在 `rationale` 中给出已有权威或规则允许这样关闭的理由；Reviewer 仍可拒绝。
- `changes-design-semantics=true` 表示材料要求改变已确认设计，必须回设计决策门并重走 Plan/Execute；`false` 只允许补证或在已确认语义内同步正式产物。
- 一个 EX 只能绑定一个 check/rule，但可批量关闭同一根因的一组 finding。脚本先用最新不可变 `round-N/evaluation-report.json` 核对这些 finding 都是 open、`owner=main` 的阻塞项且 check/rule 一致，再记录 finding 摘要哈希、来源哈希、作用域和理由，并写入 `internal/external-evidence/EX-NNN/manifest.json`；同一 finding 不得重复绑定。

## 复评

机械预检只把 EX 清单、规范化文本的精确路径和摘要写入其绑定的检查输入索引；Reviewer 在处理该检查项时直接读取。其他分区既不读取，也不因它改变 `inputHash`。来源或规范化文本被修改、路径越出 `input/`、finding/check/rule 绑定不完整时，登记视为无效，Reviewer 继续返回同一 `owner: main` 问题。

若材料不改变设计语义，主流程在正式产物确有变化时把明确 finding 交统一 Repair 同步，随后递增 evaluation round；没有正式产物变化时省略 Repair。若改变语义，先回设计决策门写回 TRD，再重走 Plan/Execute。前三轮后的 external evidence 可使用仅保留给证据闭环的第 4 轮；第 4 轮仍未关闭时停止自动循环并报告用户。
