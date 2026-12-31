---
name: cos-code-review
description: CoSpowers 代码审查与收敛编排器。默认只审查当前修改的代码，也支持显式全量扫描；调用独立 lint/SDL 检查与修复能力，最终把固定报告覆盖写入项目级目录。
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# cos-code-review

只负责代码审查编排，不在 controller 内直接扫描、修复或运行覆盖率。无论由哪个 Level 的 Finally 调用，扫描规则和用户产物完全相同，不生成 Level 或 round 专属报告。

## 扫描模式

从 action 的 `inputs.source` 或手动指定的项目根取得 `sourceRoot`，运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/tdd_paths.js" --project-root "<sourceRoot>"`，绑定返回的 `stageRoot`、`docsRoot` 和 `codeReviewRoot`。退出码非零时返回 `technical_failed`。固定用户报告写入 `codeReviewRoot`。

- `incremental`：默认模式。只审查 Git 工作区中 staged、unstaged 和 untracked 的源码、测试、依赖清单及构建/部署配置；忽略 `.git`、`.cospowers`、依赖、构建、coverage 和 scanner 缓存目录。
- `full`：仅当用户明确要求全量扫描时使用，审查整个仓库及一等源码模块。

先运行：

```sh
node <skill-root>/scripts/review_scope.js --project <sourceRoot> --mode <incremental|full>
```

`review_scope.js` 退出码非零时返回 `technical_failed`，不得改用全量或空范围继续。

增量模式可接受调用方显式提供的 `--include <project-relative-path>`。非 Git 项目且没有显式路径时不得静默扩大为全量扫描，应返回 `technical_failed` 并提示改用 `full` 或提供范围。扫描开始后冻结 scope；修复产生的新文件只允许加入该 scope，不得借机扩展到无关代码。

完整保留并下发脚本返回的 `excludedRoots`。增量和全量检查、修复及覆盖率任务均排除这些绝对目录及其子文件；即使产物已被 Git 跟踪也排除。不按目录名前缀扩大排除范围。检查命令无法排除产物且会将其纳入源码时，改用支持限定源码范围的命令；无法做到时记录限制，不把产物 findings 当作源码缺陷。

## 调用模式

### Finally 模式

只接收 `cos-tdd-development` 派发的 action envelope 绝对路径。校验 `action=invoke_extension`、`skill=cospowers-tdd-loop:cos-code-review`、`hook=finally-L1|finally-L2`、run/round/actionId，以及 action envelope、`inputs.tasks`、`inputs.passFragments`、`inputs.verdictProof`、`artifactRoot`、`resultPath`、`inputs.source` 和 `inputs.sourceIdentity`。`artifactRoot` 与 `resultPath` 都必须位于 `<stageRoot>/output/`。

Finally 默认使用 `incremental`。Level 只用于填写最终 `finally-result.json` 的身份字段，不影响扫描范围、输出目录或文件名。不得修改 action envelope、冻结 tasks、PASS fragments、verdict proof 或其他上游证据，也不得撤销已完成的 Level promotion。

### 手动模式

接受项目根、可选 source identity、扫描模式和显式 include 路径。未指定模式时使用 `incremental`；用户明确说“全量扫描/全仓扫描”时使用 `full`。手动模式不写 `finally-result.json`。

## 固定产物

用户只需要关注以下两个固定文件，每次调用都以临时文件加原子重命名覆盖旧内容：

```text
<stageRoot>/output/code-review/report.md
<stageRoot>/output/code-review/coverage.md
```

`report.md` 必须包含扫描模式、实际范围、lint/SDL findings、修复文件、剩余问题和 limitations；`coverage.md` 包含本次 scope 对应模块的覆盖率，未执行或不可用时也要覆盖写入明确原因，禁止保留上一次结果造成误读。

内部中间文件使用固定名称：Finally 写到 `<artifactRoot>/code-review-work/`，手动模式写到 `<stageRoot>/output/code-review/.work/`。只允许：

```text
review-state.json
lint-check.json
sdl-check.json
lint-fix.json
sdl-fix.json
coverage.json
```

重查和后续修复原子覆盖同名文件，不写 `*-round-N.json`。`completed` 后删除 `.work`/`code-review-work`；`waiting_user` 或 `technical_failed` 时可保留以支持同一 actionId 恢复，但不得把它们登记为用户产物。

## 幂等与源码身份

1. `review-state.json` 记录 actionId、scanMode、冻结 scope、源码 identity、阶段和中间文件摘要。相同 actionId 恢复时核对当前源码与已有证据，禁止重复非幂等修复。
2. 运行 `node <skill-root>/scripts/source_identity.js <sourceRoot>` 记录基线。源码变化后重新计算；`.git`、`.cospowers`、依赖、构建、coverage 与 scanner 缓存不参与 identity。
3. 不回滚调用前改动。每个 subagent 只接收项目根、identity、冻结 scope、输入/输出路径和必要标量，只返回结果路径。

## 编排流程

最多同时运行两个子 agent；所有会修改源码的 agent 必须串行。

本 Skill 的所有子 agent（检查、修复、复查、覆盖率）均使用 `Agent(subagent_type="general-purpose", run_in_background=false)`；`run_in_background=false` 为必填参数，不得省略。同批只读检查可并行发出，必须收齐全部结果后再校验和推进；串行修复必须阻塞等待完成后再进入下一步。

1. 并行 spawn 两个全新只读 agent，分别加载 skill:`code-lint-check` 和 skill:`code-sdl-check`，传入同一冻结 scope，覆盖写 `lint-check.json` 与 `sdl-check.json`。
2. 校验 kind、status、sourceRoot、sourceIdentity、scope、findings 和 limitations。畸形或 `technical_failed` 立即收口。
3. 有 lint findings 时 spawn skill:`code-lint-fix`，消费 `lint-check.json` 并覆盖写 `lint-fix.json`；没有 findings 时跳过。
4. 源码改变后先用 skill:`code-sdl-check` 覆盖刷新 `sdl-check.json`。有 SDL findings 时 spawn skill:`code-sdl-fix` 并覆盖写 `sdl-fix.json`；没有 findings 时跳过。
5. 修复结束后并行重新运行两个只读检查，按原 scope 覆盖原检查文件。最多三个修复轮次，但文件名不变；修复引发的新问题也由本 Skill 在同一次 Finally 内继续修复，finding 集合与 identity 都无进展时停止，不得把残留问题带到下一 Level。
6. 最终 lint/SDL 均完成且 findings 为空后，spawn 独立 agent 并加载 prompt 文件 `agents/coverage-runner.md`，传入 scope，临时写 `coverage.json`，固定覆盖写用户的 `coverage.md`。
7. 固定覆盖写 `report.md`。仅在报告和 coverage 均已形成后清理中间目录。

## 覆盖率规则

- 增量模式只运行受影响模块的已有 coverage 命令；全量模式运行全仓模块。只使用已安装工具，不自动安装、生成配置或更新 lockfile。
- 覆盖率低、没有阈值或测试失败只记录，不触发补测试或代码修复，也不改变 lint/SDL 结论。
- 工具不可用写 `unavailable` 与原因。无法形成可信报告时收口为 `technical_failed`。

## Finally 收口

严格按 `schemas/finally-result.schema.json` 原子写 action 指定的 `resultPath`，不得增加报告字段。只有最终 lint/SDL findings 为空且两个固定 Markdown 文件已覆盖写入时，返回 `outcome=completed, checksPassed=true`；这时 Manager 才允许进入下一 Level。

安全语义、凭据轮换、重大升级或额外授权阻塞时返回 `waiting_user`；scanner、subagent、验证或报告基础设施故障时返回 `technical_failed`。所有结果携带当前真实 source identity，由 Manager 记录 identity transition。只由 controller 原子写 action 指定的 `resultPath`。
