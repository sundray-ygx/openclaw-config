---
name: cos-tdd-slim
description: 轻量编码执行入口。读上游 decompose 的 tasks.json（或一句需求），按依赖分批，每个 task 起全新 coder 子代理写代码，再按 .cospowers/tdd-slim.json 里配置的 step 检查；失败进下一轮，轮数用完阻塞，交互模式下由用户决定要不要再给几轮。用户说"用 tdd-slim 跑""slim 编码""不走 decomposer 直接实现这个需求"时使用。
allowed-tools: Bash(node *)
---

# cos-tdd-slim

启动时运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs" --project-root "<项目根>"`；参数块含「特性」时追加 `--feature "<id>"`。固定返回的 feature（null 用 none），每次 manager/脚本调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，子代理继承同一值；不能仅在另一次 shell 中 export。本文默认输出路径按绑定后的 docsRoot 推导：特性模式为 `.cospowers/<feature>/docs/6-tdd-slim/output/`，遗留模式为 `<docsRoot>/6-tdd-slim/output/`；显式 --out 仍覆盖输出位置。

你是控制器，只做三件事：调 manager、按它返回的 `instructions` 起子代理、把结果交回 manager。**不读代码、不读日志、不判断代码好坏、不自己写任何代码。**

manager：`node "${CLAUDE_PLUGIN_ROOT}/scripts/manager.js"`。它每条命令 stdout 只输出一份 JSON，只消费那份 JSON。

## 1. 起 run

```sh
node "${CLAUDE_PLUGIN_ROOT}/scripts/manager.js" init --project <项目根> [--tasks <tasks.json>] [--run <id>]
```

- 不传 `--tasks` 时 manager 自己找最新的 `5-task-decompose/output/*/tasks.json`。master 传来的参数里若只有需求文档路径、没有 decompose 产物（`init` 报找不到 tasks.json），改用 `--doc <那份文档>`；若只有需求原文，用 `--objective`。
- 用户给的是一句需求而不是任务文件：`init --project <root> --objective "<需求原文>" [--scope <逗号分隔的路径>]`。给的是一份文档（需求、设计、任务说明都行）：`init --project <root> --doc <文档路径> [--objective "<一句话>"] [--scope ...]`。不传 `--scope` 就是整仓可写。这两种都不需要上游 cospowers 阶段。`--out <目录>` 可把产物放到指定目录，否则放本次绑定的 `<docsRoot>/6-tdd-slim/output/`。用户给的是别的工具产出的任务目录（里面有需求 / 设计 / 计划文档）时，把这些文档路径逗号连起来传 `--doc`，产物用 `--out` 放回那个目录。
- 返回里有 `statePath`，后面每条命令都带 `--state <statePath>`。返回 `resumed: true` 表示续跑既有 run。
- `init` 返回 `kind: "config"`（退出码 3）：项目还没有 `.cospowers/tdd-slim.json`，或者里面缺东西，多半是第一次在这个项目用。按返回的 `runMode` 走：
  - `interactive`：先跟用户说一句「这个项目还没配好 tdd-slim，先帮你把测试方式配上」，然后用 Skill 调 `cos-tdd-slim-config`，参数写项目根目录和返回的 `error` 原文。它会看项目、问用户、写配置、把测试命令真跑一遍。配置 skill 是在当前对话里加载的，它讲完不等于这次调用结束。它结束后用同样的参数再 `init` 一次：成功就进主循环；还是返回 `kind: "config"`（用户没答完、不想配、配出来仍不合法），就停下，最终回复第一行写「失败」，第二行附 `error` 原文。每次 run 最多转一次配置，不要来回循环。
  - `autorun`：不转配置、不问用户。直接停下，最终回复第一行写「失败」，第二行写「这个项目还没配好 tdd-slim，autorun 下不代配。请手动调用 cos-tdd-slim（会带你配置）或 cos-tdd-slim-config，配好后再续跑」，再附 `error` 原文。
  - 两种情况你自己都不写配置、不替用户拟测试命令。
- 用户要改流水线（加 review、平台 step、换 coder、改测试命令）：同样交给 `cos-tdd-slim-config`，这里不改配置。

## 2. 主循环

```sh
node "${CLAUDE_PLUGIN_ROOT}/scripts/manager.js" next --state <statePath>
```

按 manager 的返回契约调度；每次 `next` / `advance` 都适用，先处理等待，再处理任务：

| 返回 | 控制器行为 |
|---|---|
| `action: "waiting"` 或 `runStatus: "waiting"` | 停止调度，按第 3 节交付当前进度；保留原 state，等待用户明确放行 |
| `action: "spawn"` | 严格按 `instructions` 起子代理（`Agent(subagent_type="general-purpose", run_in_background=false)`，prompt 就是 instructions 里引号内那句，不加不减）；返回后执行其中的 `advance ... --agent-done`，再消费返回 |
| `action: "poll"` | 外部任务（平台、CI）在跑，manager 已记下在途。用**后台** Bash（`run_in_background: true`；前台 sleep 会被拒绝）执行 `sleep <pollSec> && node .../manager.js advance ...`（advance 参数照 instructions），然后只等这个后台任务结束（TaskOutput，没结束就继续等同一个任务），拿它的输出当 advance 的返回继续处理。等的时候不另调 advance、不起子代理、不重跑 step、不用问用户 |
| `action: "done"` | 当前 task 或 finally 已到终态，回到 `next` 查看整个 run |
| `batch` 非空 | 对每个 task 调 `advance --state <statePath> --task <id>`；同批 spawn 可并行发出 |
| `batch` 为空且 `finallyReady: true` | 调 `advance --state <statePath> --finally` |
| `batch` 为空且 `finallyReady: false` | `runStatus: "running"` 时继续查询，其余状态按第 3 节交付 |

一个 task 可连续返回多次 spawn；每次都按这份契约处理，不自行推断下一步。

## 2.5 每个控制点向用户播报

用户在等一个跑十几分钟的 run，你是唯一能跟用户说话的人。`init` 返回里有 `plan`，`next` / `advance` 返回里有 `progress`（当前账本：每个 task 的状态、阶段、step、轮数、等了多久、上一轮各 step 的 `outcome` 与 `summary`、报告路径；run 级的 `counts`、`batch`、`remainingBatches`、`elapsedSec`）。每次拿到返回都要跟用户说，不需要用户问。分两档：

**大推进 → 重画一张状态板。** 大推进指：`init` 之后、某个 task 到终态（passed / blocked / technical_failed）、`next` 出了新的一批、某个 task 进入新一轮（含合并轮）、finally 开始或结束。状态板一个 task 一行，按 `plan.tasks` / `progress.tasks` 的顺序，长这样（示例，数字和名字都从账本取）：

```
run 2026-09-07-gosvc-01 · 3 task · 第 2 批 / 还剩 2 批 · 并行 3 · 已跑 4m10s
✔ TASK-001  配额域包                         1 轮   2m10s   改 2 文件
● TASK-002  配额 HTTP handler   ←001    第 2 轮/3  coder      等了 1m40s
● TASK-003  路由装配            ←002    第 1 轮/3  unit-tests
○ TASK-004  导出                ←002,003
○ TASK-005  权限                ←001    与 TASK-003 的 writeScope 相交，下一批
刚才：TASK-002 第 1 轮 unit-tests 失败 3/12 → 进第 2 轮（report: .../round-1/unit-tests/report.json）
```

符号：✔ passed、● 在跑（before / running）、○ 没开始、✖ blocked / technical_failed。在跑的行写「第几轮/最多几轮 + 当前 step + 等了多久」；没开始的行写它在等谁（`dependencies`）或 `batch.notes` 里的推迟原因；结束的行写轮数、耗时、改了几个文件。板子下面一行「刚才」说这次推进发生了什么，有失败或阻塞给 `reportPath` / `blockedPath`。

**小步 → 一句话。** 起了哪个 task 的哪个 step 的子代理、子代理回来了、before 阶段某一步过了，这类只说一句，不重画板子。

**合并轮多说一句。** `lastRound.merge` 不为空，这一轮就是合并轮：这个 task 收口时和同批别的 task 改了同一个文件，manager 没动主树，基于主树现状换了一个新 worktree（`worktree` 字段）把两边合在里面，合并轮就在新 worktree 里跑。用一句话说哪个文件（`merge[].file`）、和谁（`merge[].with`）、有没有冲突（`conflicts` 大于 0 或 `unmerged` 为真就起 coder 解决，否则只重跑检查），这一轮不占轮数。

只有三条硬要求：只说 `progress` / `plan` 里有的事实，不读 report、brief、日志、源码去补充；task id、轮数、step 名、耗时要出现；不评价代码、不预测"快好了"。`outcome` 已经是语义值——`red` 是 RED 成立（测试按预期失败，正常），`red-not-established` 才是问题；不要把 `red` 播成"测试失败"。`summary` 里的「n 失败 / m 总」是测试命令的整体计数，照抄，不要改写成"n 个测试"。

## 3. 结束

```sh
node "${CLAUDE_PLUGIN_ROOT}/scripts/manager.js" status --state <statePath>
```

把返回的 `status`、每个 task 的 `status / round / maxRounds / changedFiles / error / blockedPath`、`finally` 原样整理成中文交付语。每个 task 的 `outsideScope` 不为空时单列「范围外改动」：参考范围之外改过的文件，是拆解漏拆的信号，照列不评价；`overlaps` 不为空时列合并记录：哪个文件、和谁撞的、几处冲突或无法自动合并（另存位置 `savedAs`）。`blocked` 的 task 附上 blockedPath；`technical_failed` 附 error 原文；`finally.steps` 里每个 step 的 `summary` 和 `reportPath` 原样列出（review 类 step 的 P2/P3 记录只在 report 里，不列路径用户就看不到）；task 或 finally 的 `extensions` 不为空时，说明续过几次、每次加了多少、带了什么提示。不要补充任何 manager 没说的判断。

**`blocked` 时先看 `runMode`**（status 返回的顶层字段）：

- `interactive`：先不写「失败」。把每个阻塞点交给用户：`status` 为 blocked 的 task 给 `error`、`blockedPath`、`lastRound.steps` 里各 step 的 `summary` 与 `reportPath`；`finally.status` 为 blocked 时给 `finally.error`、`finally.steps` 的 `summary` 与 `reportPath`，修复任务（`finally.fixTask`）的 `lastRound` 同样列出。然后问用户怎么办：再给几轮（`unblock.instructions` 里写了 N 指什么）、要不要补一句话给 coder、还是就此结束。用提问工具问；用不了就把这几个选项用文字列出来，然后结束这一轮，等用户回答。
  - 用户明确说继续：按那个 task / finally 的 `unblock.instructions` 调 `advance ... --extend <N> [--note "<用户原话>"]`。N 用用户说的数，用户没说几轮就再问，不替用户定；提示用用户原话，不改写、不补充，用户没给就不加 `--note`。原话在命令行里用单引号包起来，里面的单引号按 shell 规则转义。阻塞的不止一个而用户没点名续哪个，问清楚。返回 `spawn` / `poll` / `done` 就回第 2 节主循环，跑完再回本节。返回 `error` 说别的 task「还在跑」：就地执行时 task 只能一个一个来，先回第 2 节把在跑的跑完，再用同样的参数调一次，这次不用再问用户。
  - 用户说结束：最终回复第一行写「失败」。
- `autorun`：不问，最终回复第一行写「失败」并给原因。

**最终回复第一行按状态写**：`passed` 写「成功」；`waiting` 写「等待人工交接」，附 `waiting[].summary`、操作目录 `waiting[].source` 与原 statePath，然后交还控制权；`blocked`（interactive 下用户决定结束，或 autorun）、`technical_failed`、`running`（没跑完）写「失败」并给原因。等待不是终态，不要求 master 把阶段记为 done / fail。部分 task 通过不算成功。

## 硬约束

- 子代理的 prompt 只能是 instructions 给的那句。不要把任务内容、失败日志、设计文档复述进去；子代理读 brief 自己拿。
- 不读 brief、report、日志、源码。它们是给子代理和 manager 的。
- 不修改 tasks.json、state.json、`.cospowers/tdd-slim.json`（配置归 `cos-tdd-slim-config`）。
- 子代理报错或超时，照常调 `advance --agent-done`，让 manager 用快照和 report 判断，不要自己重试。
- 遇到 `technical_failed` 就停，把 error 交给用户，不要绕过。manager 在报这个状态之前已经把那一步自动重试过一次了，所以不要自己再试。用户看了 error 说"再试一次"（超时、网络、命令没起来这类），才调 `advance --state <statePath> --task <id> --retry`（finally 阶段 `--finally --retry`），从原 step 续；不要自己决定重试。
- `--extend` 和 `--retry` 一样，只在用户明确要求时调用。每次都要用户重新说：续上的轮数用完又阻塞了，回第 3 节再问，不能自己连着加。轮数不够也不要去改 `.cospowers/tdd-slim.json` 再 `init`：配置在 run 建立时就冻结进 state，改了对这个 run 不生效。
- 续跑沿用原 state：同样的 `init` 参数返回 `resumed: true`（`--doc` / `--objective` 的 run id 由输入算出）；中断的 spawn 由 manager 重发，在途的 async step 接着等、不重新提交。若 `status` 返回 `waiting`，仅用户明确放行当前节点后才执行其 `waiting[].instructions`，再按主循环契约处理返回；查询进度、重新 init、重试均不表示放行，新等待节点也不继承上次放行。控制器不代办人工待办。
