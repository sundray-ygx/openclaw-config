# cospowers-tdd-slim

轻量编码执行。和 `cospowers-tdd-loop` 并列，各走各的 SOP；tdd-loop 一行不动。

一句话：**coder 是一个 step，其余全是 step，流水线是一张按顺序排的表，表可以是空的。**

```
brief.md → coder 改文件 → 快照比对收改动 → after steps 依次跑 → 每个 step 一份 report.json
   ▲                                                                   │
   └──────────── 有 step 没过就把失败揉进下一轮 brief，round+1 ◀──────────┘
```

设计与取舍见 [docs/design.md](docs/design.md)。想自己写 step 看 [docs/step-guide.md](docs/step-guide.md)，接千流 / 灵测这类平台看 [docs/platform-guide.md](docs/platform-guide.md)。

## 用法

### 交互式（SKILL 入口，模型当控制器）

在 csc / Claude Code 里调用 `cos-tdd-slim`。走 master 时选 SOP `micro-slim`（微型设计 → 计划 → 轻量编码，stage-config 里自带）；要在别的 SOP 里用，把该 SOP 的编码阶段换成 `tdd-slim` 这个 stage（entrySkill `cos-tdd-slim`）即可，master 不用改。

### 脚本（CI / 产线，纯 node 控制器）

```sh
M="plugins/cospowers-tdd-slim/scripts/manager.js"
node $M init --project <root>                          # 自动找最新 decompose 的 tasks.json
node $M init --project <root> --objective "加个接口" --scope src/api    # 跳过上游，一句需求
node $M init --project <root> --doc docs/spec.md --scope src        # 跳过上游，一份普通文档（需求 / 设计都行）
node $M init --project <root> --doc a.md,b.md --out <任意目录>           # 产物不放 .cospowers/
node $M run  --state <root>/.cospowers/docs/6-tdd-slim/output/<run>/state.json
node $M advance --state <state.json> --task TASK-002 --extend 2 --note "先看 X"   # 阻塞后从当前轮起再给 2 轮，带一句用户原话进之后每轮 brief
node $M advance --state <state.json> --finally --extend 1        # finally 阻塞：给卡住的修复任务再加轮，或再允许起修复任务（不重跑 finally step）
node $M fix  --state <state.json> --task TASK-002 --report r.json [--extend 2]   # 产线在外面测完，修一轮；到轮数上限加 --extend（--reset-rounds 等同 --extend <maxRounds>，不再清零轮号）
node $M fix  --project <root> --report r.json --scope src/x             # 没有 run 也能修
node $M status --state <state.json>                  # 当前账本：每个 task 的阶段 / step / 轮数 / 耗时 / 上一轮各 step 的 outcome；next / advance 的返回也带同一份（progress）
node $M tests  --project <root>                        # 首次接入：把 tests 契约真跑一次，看 glob 匹配到什么、命令退出码多少
```

脚本模式要求 coder 是 `kind: command`（例如用 `csc -p` 包一层）；流水线里其它 agent 类 step（写测试、review）由 `agentCommand` 模板执行，占位 `{prompt} {input}`。退出码：0 正常（包括等待，须读 status）/ 1 after 未过 / 2 阻塞 / 3 配置或用法 / 10 技术失败。

人工交接用官方 command step `steps/handoff.js`，在 before / after / finally 中直接配置。正常返回 `waiting`，用户明确继续后从原 run 放行；FIX 回环不重复停。配置与协议见 [step-guide 4.5](docs/step-guide.md#45-人工交接stepshandoffjs)。经 master 调度时，pilot 也需识别「等待人工交接」并保留阶段 running，不能仍按只有成功/失败的旧规则收口。

## 首次接入 / 改配置

用 `cos-tdd-slim-config` skill：模型看项目的构建和测试入口（Makefile / package.json / go.mod / CI 配置……），问用户确认测试命令、有没有别的测试方式、要不要先编译，按 step 规范写进 `.cospowers/tdd-slim.json`，再把测试命令跑一遍证明可用。它只做配置，不起 run。`cos-tdd-slim` 的 `init` 发现项目还没配置或配置不合法时，会先转到它带用户配好，再接着跑；stage-config 开了 autorun 时不代配，直接失败，请用户手动调用 `cos-tdd-slim` 或本 skill 配好后再续跑。

脚本模式下也可以手写配置，再用 `manager.js tests --project <root>` 真跑一次测试契约：返回每个 glob 匹配到几个文件、命令退出码、输出尾部。

## 配置 `.cospowers/tdd-slim.json`

默认（`config.default.json`）加上项目自己声明的 `tests`：

```jsonc
{
  "tests":   { "run": "go test -count=1 ./...", "paths": ["**/*_test.go"] },
  "coder":   { "kind": "agent", "prompt": "agents/coder.md", "roles": ["lazy", "tests"] },
  "before":  [ { "id": "author-tests", "kind": "agent", "prompt": "agents/coder.md", "role": "tests", "scope": "testPaths" },
               { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "expect": "fail" } ],
  "after":   [ { "id": "verify-scope", "kind": "command", "run": "steps/verify-scope.js" },
               { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "timeout": 600 } ],
  "finally": [],
  "maxRounds": 3, "finallyMaxRounds": 2, "maxParallel": 3
}
```

| 字段 | 含义 |
|---|---|
| `tests` | 项目的测试契约，框架不探测语言。`run` 必填：测试命令，`sh -c` 执行，占位 `{testPaths}` `{artifactDir}`；`paths` 选填：测试文件 glob（相对项目根），决定写测试那步的参考范围与"这个 task 有没有测试可写"，缺省整个 writeScope。writeScope 里的目录只要"可能有匹配 glob 的文件落在它下面"就算测试路径（`**/` 开头对任何目录成立）；`report` 选填：`ctrf:<文件>`，产线想给 coder 逐条用例才写，缺省用输出尾部当证据。配置里有 `expect: fail` 或 `scope: testPaths` 的 step 就必须声明 |
| `coder` | 改代码的槽位。`kind: agent` 起子代理读 prompt；`kind: command` 跑一条命令，可用 `{brief} {prompt} {source} {writeScope}` 占位。换开发 agent 只改这一行 |
| `before` | 每个 task 一次，coder 动手前。默认：写测试、跑出 RED |
| `after` | 每轮 coder 之后按顺序跑，全过才算通过。任一 step 不过就进下一轮。默认第一条是 `verify-scope`：coder 一个文件都没改判失败，参考范围外的改动只记录 |
| `finally` | 所有 task 通过后跑一次。放需要整个功能都在才能跑的：部署、功能测试、平台测试、review。失败起临时修复任务，修完重跑 |
| `expect: "fail"` | 这一步 report 报失败才算成功，只给 RED 用。前面必须有一条写测试的 agent step |
| `exclusive` | 全仓级命令标上，同批 task 逐个跑它 |
| `async` | step 先写 `{"async": true}`，manager 记下在途、被叫到时读结果；续跑接着等，不重新提交 |
| `readOnly` | 显式设 true 时 manager 用快照强制该 agent step 不改文件，改了算技术失败。默认不强制，靠 prompt 约束 |
| `maxRounds` | 一个 task（含 finally 起的修复任务）最多几轮，用完阻塞。阻塞后可以 `advance --extend <N>` 续跑：轮号接着编、旧轮产物不动，只改这个 run 的 state。配置在 init 时冻结进 state，改 tdd-slim.json 对在途 run 不生效 |
| `finallyMaxRounds` | finally 不过时最多起几个修复任务，用完阻塞。同样可以 `advance --finally --extend <N>` 续：卡在修复任务的轮数上就给它加轮，卡在个数上就直接拿上次的失败再起修复任务，不重跑那个 finally step |
| `agentCommand` | 脚本模式下 agent 类 step 的执行模板，占位 `{prompt} {input}` |
| `isolation` | `auto`（默认）：`maxParallel > 1` 且仓库是 git 仓时，每个 task 在自己的 git worktree 里干活，终态时改动放回主树（见下面「并行与收口」）；`worktree` 强制；`none` 就地。并行 coder 互不污染靠这个。仓库里有已初始化的子仓（submodule）时 git worktree 检不出子仓代码，改为就地执行；改动清单会进子仓按具体文件算。没有 worktree 隔离（`none`、非 git 仓、仓库还没有提交、仓库里有子仓）时 task 逐个跑，`next` 的 notes 里写原因 |
| `worktreeRoot` | worktree 放哪，默认 `~/.cospowers/tdd-slim-wt/<run>-<项目指纹>/<task>`（指纹是项目根路径的哈希，不同项目 run id 相同也不会互删 worktree）；放项目外，免得测试 runner 爬进去；不放 tmp，被清就丢活 |

`run` 里想直接跑一条命令（typecheck / lint / 构建）用 `steps/sh.js "<命令>"`，退出码定 pass；裸命令写进 `run` 不会产 report，manager 判技术失败。

判断一个测试放 `after` 还是 `finally`：只做完这一个 task 它能跑通吗。能 → after；不能 → finally。

插件自带但默认不启用的 step：`steps/review.md`（只读 review，`kind: agent`，起子代理）。产线要接别的评审工具（codex、SonarQube、自家平台）就自己写一条 `kind: command` 的 step，吐 CTRF 即可。

`exclusive` 目前只是契约字段：step 本来就由 manager 串行执行（SKILL 模式下 advance 逐个调、脚本模式下逐个跑），并行的只有 coder，所以它不影响调度。留着是为了产线配置里能读出"这条是全仓级命令"。

tasks.json 里的 `repository`（`.` / 项目内相对路径 / 绝对路径）决定 task 的工作根，writeScope 相对它；子仓路径同属一个 git 仓时快照按子目录重定基。

### writeScope 是参考范围

writeScope 是拆解时（还没看代码）预计要改的文件。coder 优先在里面改，任务确实需要改别的文件就改。`verify-scope` 不再因此判失败：范围外的文件在报告里标 `scope-outside`，manager 记进 task 的 `outsideScope`（进度、status、run-result 都有），这是拆解漏了文件的信号。一个文件都没改仍然判失败。调度时还是按声明的范围把相交的 task 错开到不同批。写测试那一步、readOnly step 的约束不变。

task 在 worktree 里时，brief 开头有「工作目录」一节，参考范围、测试路径、相邻文件都写成 worktree 下的绝对路径：子代理启动时的当前目录是主项目，照相对路径写会写进主树。

### 并行与收口

worktree 建好、同步完主树的未提交改动后，在里面做一次基点提交（detached HEAD，不进任何分支）。终态时把这个 task 相对基点改过的文件逐个和主树比，比的是 git 存的样子（mode + blob id，和 `git status` 同一口径，Windows 默认配置下的 CRLF、没有执行位不算改动）：主树上没人动过就直接放回（执行位、链接照带）。

同批别的 task 先收口改过同一个文件，就是撞上了。task 是通过的就不碰主树，换底重来：基于主树现状在旁边新建一个 worktree（`<task>~1`、`~2`…，同样做基点提交），把本任务的改动三方放进去——两边都改的文本用 `git merge-file` 合，有冲突就把带冲突标记的结果放进新 worktree；一方删了、二进制、符号链接合不了，新 worktree 保持主树的样子，本任务的版本另存在 `tasks/<id>/merge/` 下。然后在新 worktree 里开一轮合并轮（不占轮数）：合得干净只重跑 after；有冲突或合不了就起 coder 解决（brief 里有「合并」和「工作目录」两节），再跑 after。通过后照常收口；这期间主树上同一个文件又被别的 task 改了，就再换底一次。这样并行时主树上只有一种写入——收口，在一次 manager 调用里做完；合并轮的 coder 和检查都在自己的 worktree 里，两个合并 coder 不会互相覆盖，别人的收口也不会混进只读 step 的改动清单。

阻塞 / 技术失败的 task 不开合并轮：合得干净的写进主树；有冲突的不往主树写冲突标记，主树保持原样、本任务的版本另存。合并轮的 coder 没清掉冲突标记（阻塞了，或者检查没覆盖到那个文件）的文件也不往主树拷、另存，原本通过的 task 改判阻塞。这些都记进 task 的 `overlaps`，续跑时 brief 带上；技术失败的 task `--retry` 时，有本任务版本只在另存文件里的，先起合并 coder 补回来（不占轮数）再跑检查。换底时新 worktree 建不出来按技术失败停，旧 worktree 和里面的改动原样留着，只有 `--retry` 回到收口再换底。收口做完才记 passed，先落盘再删 worktree：进程死在收口中途（按了 Esc、关了终端），下次推进会重新收口，改动不会留在 worktree 里没人收。

并行时 worktree 建不出来（`git worktree add` 或基点提交失败）不退回就地执行，按技术失败停（自动重试一次），修好后 `--retry`；`maxParallel` 为 1 时照旧退回就地。就地执行时 task 一个一个来：别的 task 还在跑时，`--extend`、`--retry`、`fix --extend` 都会被拒绝，等它结束再续。

升级前建的 worktree 没有基点，分不清主树上的改动是谁的：声明范围内、别的 task 没写过的文件照旧拷回，其余不往主树覆盖、另存，task 判阻塞；`--extend` 续跑时建有基点的新 worktree，brief 指向另存的版本。

### 检查用的文件不许改

tdd-slim 的配置和 step、角色决定检查结果。coder、写测试的子代理、agent step 回来后，manager 比对项目根和工作根下的 `.cospowers/tdd-slim.json`、`.cospowers/rules/7-tdd-slim/**` 以及建 run 时读的那份配置（产物目录、run 目录除外），改了就技术失败，不自动重试；这一步的改动照常记下。人工核对恢复后 `advance --retry` 从下一步接着跑。`.cospowers/` 里别的文件不在比对范围：它们不影响这里的检查，而且脚本模式下 `agentCommand` 在 worktree 里起 csc 时，模板同步 hook 会往 worktree 的 `.cospowers/` 补文件。

## step 协议

step 是任何可执行文件（`kind: command`，收到 request.json 路径作为唯一参数）或一份 prompt 文件（`kind: agent`）。

```jsonc
// request.json（manager 写）
{ "protocol": "tdd-slim/1", "run": "…", "task": "TASK-002", "round": 2, "phase": "after", "step": "unit-tests",
  "source": "<项目根>", "writeScope": [...], "testPaths": [...], "tests": { "run": "<占位符已展开>", "paths": [...], "report": null }, "changedFiles": [...],
  "artifactDir": "<这个 step 本轮的目录>", "reportPath": "<要写的 report>", "briefPath": "<本轮 brief>",
  "reports": { "<前面的 step id>": "<它的 report>" } }

// report.json（step 写）：外壳 + CTRF
{ "step": "unit-tests", "pass": false, "async": false, "durationMs": 41000,
  "ctrf": { "results": { "tool": { "name": "go test" }, "summary": { ... },
    "tests": [ { "name": "TestX", "status": "failed", "duration": 12, "filePath": "a_test.go", "line": 42,
                 "message": "want 1.6 got 0", "trace": "…", "extra": { "kind": "assert|env|timeout|scope|review" } } ] } } }
```

`artifactDir` 是这个 step 本轮自己的目录，request、report、日志都在里面，step 的临时文件也写这里，同一轮别的 step 碰不到。要读前面 step 留下的文件，去 `reports[<id>]` 所在的目录找。

CTRF 是开源测试报告标准（https://ctrf.io），go / pytest / jest / junit 都有现成 reporter 或转换器。自带的 `unit-tests` step 不解析任何工具的输出：退出码定 pass，输出尾部当证据；`expect: fail` 的 RED 只排除 env（命令不存在），编译失败照算 RED。

## roles

`agents/coder.md` 的「怎么写」一节由 roles 填。默认 `roles/lazy.md`（ponytail 摘要：先复用、最短可行、不加没要求的抽象）和 `roles/tests.md`。项目在 `.cospowers/rules/7-tdd-slim/roles/<name>.md` 放同名文件即覆盖，IPD 可下发。roles 总量上限 12000 字符（约 3K token），超了 manager 拒绝启动。

只放"两种写法选哪种"的规则；流程在 coder.md，命令在配置。每条规则要能说出是为哪次事故加的。

## 目录

```
<项目>/.cospowers/tdd-slim.json                       产线配置
<项目>/.cospowers/rules/7-tdd-slim/roles/             roles（IPD 下发 / 项目覆盖）
<项目>/.cospowers/rules/7-tdd-slim/steps/<名字>/      产线自己的 step，一份实现一个目录，入口和附属文件都在里面
<项目>/.cospowers/rules/7-tdd-slim/steps/<名字>.js    只有一个文件的 step 可以不建目录
<项目>/.cospowers/docs/6-tdd-slim/output/<run>/
    state.json  run-result.json
    tasks/<id>/before/
        brief.md                                      写测试那步的输入
        <step>/{prompt.md,snapshot-pre.json,request.json,report.json,stdout.log,…}
    tasks/<id>/round-N/
        brief.md  blocked.md                          coder 的输入与它写的阻塞说明（合并轮只重跑 after 时没有 brief 和 coder/）
        coder/{prompt.md,snapshot-pre.json,local.log}
        <step>/{request.json,report.json,stdout.log,…}   async 重提交是 request-2.json、report-2.json
    tasks/<id>/merge/                                 收口三方合并的三份临时文件（<文件>.main / .base / .<task>），合不了时本 task 的版本也存在这
<worktreeRoot>/<run>-<项目指纹>/<task>[~n]/            task 的 worktree；收口撞上要换底时在旁边建 <task>~1、~2…
    finally/round-N/{brief.md,<step>/…}  finally/FIX-001/round-N/…（同 task 的轮目录）
```

每个 step 一个子目录，装它的 request、report、日志、prompt、快照和它自己写的临时文件。多文件的项目 step 在配置里写全入口路径（`steps/remote-test/run.sh`），目录按实现起名，不按配置里的 id；被几份实现共用的文件才放 `rules/7-tdd-slim/` 根上。插件自带的 step 还是 `steps/` 下的单文件，路径不变。升级前建的 run 照样能续跑，在途的 step 按旧路径收结果。

`rules/` 对本插件只读，不往里生成任何东西。

旧目录 `rules/tdd-slim/` 照样认：查找时排在 `rules/7-tdd-slim/` 后面，同名文件用新目录的；带进 worktree、检查文件比对也都算它。新写的放 `7-tdd-slim`。

## 不做的

任务摘要与冻结、PEV proof、内置模型 verifier（要就加一条 `kind: agent` 的 step）、执行摘要与验收映射、语言级符号提取、跨任务自由文本笔记、硬范围开关（要硬围栏就自己写一条 step）、**任何语言的探测或输出解析**（测试怎么跑、结果怎么读由项目在 `tests` 里声明，语言支持是一份配置不是代码）。

## 测试

```sh
cd plugins/cospowers-tdd-slim && npm test
```

全部离线，用假 coder 和假 step 驱动状态机。
