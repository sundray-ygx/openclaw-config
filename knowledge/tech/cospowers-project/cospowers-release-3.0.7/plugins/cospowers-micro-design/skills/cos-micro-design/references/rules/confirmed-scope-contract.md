# 微设账本契约

账本文件：`stageRoot/internal/confirmed-micro-scope.md`。主流程是唯一写者，Discovery、Plan、Execute、Evaluator 全部只读。

## frontmatter

```yaml
---
change_type: patch          # patch | feature | mixed
scale_verdict: eligible     # eligible | rejected
review_status: pending      # pending | confirmed
design_authority_ref: internal/micro-design-brief.md
content_revision: 0
validation_status: stale    # stale | verified
evaluation_revision: null
---
```

| 字段 | 含义 |
|---|---|
| `change_type` | 决定正式说明书 §3 的填写路径：`patch` → §3.1；`feature` → §3.2；`mixed` → 两者 |
| `scale_verdict` | 规模判定结论，见 [规模边界](scale-boundary.md)。`rejected` 时不得进入 PEV |
| `review_status` | Brief 是否已取得用户确认。非 `confirmed` 时不得委派 Plan |
| `design_authority_ref` | 本阶段的需求语义权威文件路径，固定指向微设简报；当原始输入来自已发布的 TR1/TR2（micro 变体 SOP）时，把绑定到的上游产物路径登记为追溯依据（上游 runId 与 Brief 来源说明，原位只读、不复制进 `input/`），本字段仍指向微设简报 |
| `content_revision` | 正式说明书正文的修订轮次，**不是文件指纹**。Execute 首次写入或任何正文修改后由主流程递增 |
| `validation_status` | 最新质量结论是否仍然有效 |
| `evaluation_revision` | 通过的 Evaluator 报告所对应的 `content_revision` |

## 锚点

本阶段自铸 `MD-NNN`（三位数字，从 `MD-001` 起顺序递增，不复用、不跳号）。

铸号规则是"阶段铸自己的锚点，当且仅当上游 `output` 没有可枚举的逐条标识"。micro 变体 SOP 的上游可为用户原始输入或已发布的 TR1/TR2（主控内置 `micro-sysreq` 消费 TR2、`micro` 直入微设无上游；`micro-fullreq` / `micro-usereq` 为预留变体，未内置，需用户在 `stage-config` 自定义对应 SOP 后生效，分别消费 TR2 / TR1）：TR1/TR2 的逐条编号粒度与设计改动不一致，仅作来源追溯，**仍由本阶段自铸** `MD-NNN`，其确认结论经微设 Brief 收敛后方可进入设计。下游计划阶段直接引用印在正式说明书 §1.4 的 `MD-NNN`，**因此锚点编号必须完整印进正式说明书 §1.4 正文**，这是下游可枚举性的保障点。

正文中不得出现 `MD-NNN` 以外的自造需求编号。测试用例编号 `TC-NNN`、`RT-NNN`、`ET-NNN` 是用例标识，不是需求锚点，不受此限。

## disposition × status

| disposition | status 链 | 说明 |
|---|---|---|
| `target` | `unmapped` → `brief_confirmed` → `implemented` → `verified` | 本期目标逐步完成 Brief 确认、正文落实与质量验证 |
| `excluded` | `excluded_confirmed` | 用户明确决定不纳入本次，须绑定原因 |
| `deferred` | `deferred_confirmed` | 用户明确决定延期，须绑定原因和预期时点 |

推进时机：

- 用户确认 Brief 整体结构后，主流程把全部 `target` 条目置为 `brief_confirmed`，并将 `review_status` 置为 `confirmed`。
- Execute 返回 `completed` 后，主流程递增 `content_revision`、将 `validation_status` 置为 `stale`、清空 `evaluation_revision`、回填正文落点并将 `target` 条目置为 `implemented`。
- Evaluator 返回 `passed` 且报告 `contentRevision` 等于账本当前值时，主流程将 `validation_status` 置为 `verified`、记录 `evaluation_revision`，并将 `target` 条目置为 `verified`。修订号不一致时废弃该报告。

## 失效规则

Verify 与修复期间，任何正式说明书正文修改都必须：递增 `content_revision`、将 `validation_status` 置为 `stale`、清空 `evaluation_revision`，并使受影响的 `target` 条目回退到 `implemented`。这会使旧 Evaluator 结论失效。

Verify 与修复期间，纯表达性修改也必须递增 `content_revision`。修改改动范围、接口、数据归属、DFX 结论、验收含义或锚点集合时，先增量补充并再次确认 Brief，再更新账本映射并重新进入 PEV。进入最终评审后，本节失效规则不再适用。
