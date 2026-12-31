# tdd-slim step 编写指南

本文面向第一次给 tdd-slim 写 step 的人。读完你应该会知道：tdd-slim 是怎么跑的、配置文件里每个字段是什么意思、一个 step 收到什么又要交出什么、常见的几类 step 应该怎么写。

文中的示例来自四类场景：Go 服务（costrict-web）、需要先编译的 C 项目、代码要送到集中编译平台的项目、开发机与编译机分开的 C 项目（ssh 到编译机跑 cmocka）。

## 1. tdd-slim 是怎么跑的

tdd-slim 把一次编码任务拆成三段，每段是一个 step 列表（并且每一个step都是可删改的，我们鼓励自己编写自己的step workflow），下面是我们提供的标准tdd流程，后面会根据需求、产品的不同，在这篇文章做不同的改动：

```
对于每个 task：
  before   写测试 → 跑测试，要求失败（RED）
  coder    改代码
  after    改动检查 → 跑测试，要求通过（GREEN）→ 其它检查
           任一 step 不过：把失败交给 coder，再来一轮
           轮数用完还不过：task 标记 blocked

在所有 task 都通过之后：
  finally  整体 review、构建、部署、功能测试、平台测试
           任一 step 不过：生成修复任务 FIX-n，coder 修完后 finally 从头重跑
           修复次数用完还不过：run 标记 blocked
```

几个名词需要先解释一下：

| 名词 | 含义 |
|---|---|
| run | 一次完整执行。产物目录是 `.cospowers/docs/6-tdd-slim/output/<run>/`，里面有 `state.json` 和 `run-result.json` |
| task | 一个可独立验证的改动单元，来自上游 decompose 的 tasks.json，或者由一句需求 / 一份文档生成 |
| round | coder 的一轮尝试。每轮之后跑一遍 after |
| step | 一个可执行文件或一份 prompt。收到 `request.json`，写出 `report.json` |
| coder | 改代码的那个 step。它是唯一允许改源码的角色 |
| writeScope | task 的参考范围：拆解时预计要改的路径。coder 优先在里面改，任务需要时可以改范围外的，会被记下来 |
| brief | 每轮交给 coder 的说明文件，包含目标、参考范围、上一轮的失败项 |

还有一个总控，manager，它不理解任何语言，不解析任何测试输出，只做几件事：按顺序起 step，读 step 写的 `report.json`，根据 `pass` 决定下一步。
run、task、round等概念在cospower2.0及3.0就有，是Decompose之后的任务，而step、coder这个虽然是新的概念但是也不是很难理解，tdd-slim要做的一件事情就是可解释性，不会设置过多的门槛

## 2. 配置文件

配置在项目的 `.cospowers/tdd-slim.json`。没有这个文件时使用插件自带的 `config.default.json`。

### 2.1 一份示例的完整配置

下面是我在开发项目的时候的配置。我的仓库是一个 Go 多模块仓（go.work），单元测试用 `go test`，finally 阶段做两次 review（csc会做一次，codex会做一次，多模型并行review有时候效果挺好的）

```jsonc
{
  "tests": {
    "run": "sh .cospowers/rules/7-tdd-slim/steps/go-work-test.sh {testPaths}",
    "paths": ["server/**/*_test.go"]
  },
  "coder": { "kind": "agent", "prompt": "agents/coder.md", "roles": ["lazy"] },
  "before": [
    { "id": "author-tests", "kind": "agent",   "prompt": "agents/coder.md", "role": "tests", "scope": "testPaths" },
    { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "expect": "fail", "timeout": 900 }
  ],
  "after": [
    { "id": "verify-scope", "kind": "command", "run": "steps/verify-scope.js" },
    { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "timeout": 900 }
  ],
  "finally": [
    { "id": "review",       "kind": "agent",   "prompt": "steps/review.md", "readOnly": true },
    { "id": "codex-review", "kind": "command", "run": "steps/codex-review.js", "timeout": 1200 }   // 项目自己写的 step，不是插件自带
  ],
  "maxRounds": 3,
  "finallyMaxRounds": 2,
  "maxParallel": 3,
  "selfCheckLimit": 2
}
```

### 2.2 `tests`：测试契约

这是配置里唯一需要项目自己声明的部分。它告诉 manager 两件事：测试怎么跑，测试文件长什么样。

| 字段 | 必填 | 含义 |
|---|---|---|
| `run` | 是 | 测试命令。用 `sh -c` 执行，工作目录是 task 的工作根，退出码 0 表示通过。支持两个占位符：`{testPaths}`（writeScope 里的测试路径，空格分隔）、`{artifactDir}`（跑这条命令的 step 本轮的目录，比如 `round-1/unit-tests/`） |
| `paths` | 否 | 测试文件的 glob，可以是数组。它决定 `author-tests` 能写哪些文件，也决定这个 task 是否有测试可写 |
| `report` | 否 | `ctrf:<文件路径>`。测试命令如果能输出 CTRF 格式的报告，写在这里，coder 就能看到逐条用例。不写时用命令输出的最后 60 行作为证据 |

插件自带的 `steps/unit-tests.js` 负责执行 `tests.run`。它在 `before` 里出现一次（要求失败），在 `after` 里出现一次（要求通过）。两处用的是同一条命令，所以命令只写一遍。

`paths` 相对项目根。writeScope 是目录时，manager 拿 glob 的字面前缀（第一个通配符之前，`server/**/*_test.go` 就是 `server/`）跟目录比，互为上下级就算这个 task 有测试可写：`server`、`server/internal/handlers` 都算，`web` 不算。`**/*_test.go` 前缀为空，任何目录都算。writeScope 是文件时，要文件本身匹配 glob。测试只放在某个目录下的项目，写带前缀的 glob 更准，别的目录的 task 不会被要求写测试。

### 2.3 `coder`：编码环节

| 字段 | 含义 |
|---|---|
| `kind` | `agent`：起一个子代理，读 `prompt` 指定的文件。`command`：执行一条命令，支持占位符 `{brief}` `{source}` `{writeScope}`。你会注意到这里 我们连coder都可以支持使用command替代，这块的设计其实是可以考虑完全把tdd当成编排，连coding也外包出去，不过目前来看只是小众玩法 |
| `prompt` | prompt 文件路径，默认 `agents/coder.md` |
| `roles` | 附加规则，拼进 prompt。文件在 `roles/` 下。`lazy` 是ponytail的提取，`tests` 是写测试专用的规则，我们目前只内置了这两个role，你可以通过这个prompt去指定自己的编码规范 |
| `timeout` | 秒，默认 1800 |

### 2.4 `before` / `after` / `finally`

| 列表 | 执行时机 | 适合放什么 | 失败后的处理 |
|---|---|---|---|
| `before` | 每个 task 开始时，coder 动手之前 | 写测试、建立 RED、检查工具链 | 视为环境或配置问题，run 停下来 |
| `after` | coder 每改完一轮 | 改动检查、单元测试、编译、lint | 失败项写进下一轮 brief，coder 再改 |
| `finally` | 所有 task 通过后，只跑一次 | 整体 review、完整构建、部署、功能测试、平台测试 | 生成 FIX 任务，修完后 finally 从第一条重跑 |

一个 step 在哪里取决于只完成当前这一个 task，项目能否跑通，能就放 `after`，需要所有 task 都完成才能跑就放 `finally`。

同一列表里的 step 按顺序执行，前一个不通过，后面的不跑。所以最佳实践是把比较轻的测试放在前面

### 2.5 step 本身有哪些字段

上面配置里每一行 step 就这么几个字段，大部分你用不上：

| 字段 | 含义 |
|---|---|
| `id` | 名字，小写字母数字和连字符。before 和 after 里可以有同名的 step（unit-tests 就是） |
| `kind` | `command` 跑脚本，`agent` 起模型 |
| `run` | command 用。写命令行，第一个词是 `.js` 就用 node 跑，`.sh` 就用 sh 跑。manager 会把 request.json 的路径塞在最后一个参数 |
| `prompt` | agent 用。prompt 文件路径 |
| `role` / `scope` | 只有 before 里写测试那种 step 用。role 是拼进 prompt 的角色，scope 是它能写哪些文件（`testPaths` 就是 tests.paths 匹配到的那些） |
| `expect` | 默认 pass。写 fail 就是反着判，report 里 pass=false 才算过，RED 就是靠它 |
| `timeout` | 秒，默认 600。超时算技术失败，不算测试失败 |
| `readOnly` | agent 用。跑完对比快照，改了文件就算技术失败。review 类的建议加上 |
| `async` | command 用。step 先写个 `{"async": true}` 退出，manager 记下"在等"，之后每次被叫到读一次 report，等到 pass 出现。平台类的用，见 4.4 |
| `pollSec` | async 用。SKILL 模式下控制器隔多少秒回来读一次结果，默认 300 |
| `disabled` | 临时关闭 |

### 2.6 其它参数

| 字段 | 含义 |
|---|---|
| `maxRounds` | 一个 task 最多给 coder 几轮，用完就 blocked。blocked 后用户可以让它接着跑（`advance --extend <N>`），只改这个 run |
| `finallyMaxRounds` | finally 不过的时候最多起几个 FIX 任务，用完同样可以续（`advance --finally --extend <N>`） |
| `maxParallel` | 没有依赖的 task 几个一起跑 |
| `selfCheckLimit` | coder 自己跑自检命令的次数上限，写进 prompt 的 |
| `isolation` | 默认 auto，并行且是 git 仓就每个 task 开一个 worktree，收口时和主树三方合并；写 none 就直接在项目目录里改。没有 worktree 的时候 task 一个一个跑 |
| `agentCommand` | 脚本模式（直接跑 manager.js run）才用，告诉 manager 怎么起模型。走 SKILL 入口不用管 |

### 2.7 文件放哪

配置里所有的相对路径（run、prompt、role）都按这个顺序找，找到第一个存在的就用：

1. `<项目>/.cospowers/rules/7-tdd-slim/<路径>`
2. `<项目>/.cospowers/rules/tdd-slim/<路径>`（旧目录，照样认）
3. `<项目>/<路径>`
4. `<插件目录>/<路径>`

所以你自己写的 step 放在项目的 `.cospowers/rules/7-tdd-slim/steps/` 下。这个目录跟着仓库走，IPD 下发也是发这个目录。别放到自己 home 目录下，换台机器就找不到了。

一个 step 不止一个文件的（入口脚本、传到远端的脚本、参数文件、报告转换器），一份实现建一个目录，东西都放进去：

```
.cospowers/rules/7-tdd-slim/steps/
  remote-test/      run.sh  cmocka-ctrf.js  buildhost.env     5.4 的例子
  platform/         run.js  poll.js  params.yaml
  codex-review.js   只有一个文件的，不用建目录
```

配置里写全入口路径：`"run": "steps/platform/run.js"`、`"prompt": "steps/build/prompt.md"`。manager 不会替你在目录里找入口。

- 目录按实现起名，不按配置里的 id。一份实现可以被好几个 id 引用（before 里探活、after 里跑单测、finally 里跑全量），它们用同一个目录
- 入口找附属文件要按自己所在的目录找（sh 用 `$(dirname "$0")`，node 用 `__dirname`），别按工作目录拼。step 的工作目录是 task 的工作根，不是 step 目录
- 真被几份实现共用的文件才放 `rules/7-tdd-slim/` 根上，没有就不建

插件自带的 step：

| step | 干什么 |
|---|---|
| `steps/unit-tests.js` | 跑 tests.run，退出码定 pass |
| `steps/verify-scope.js` | 列 coder 改了哪些文件：一个都没改判失败；writeScope 之外的照样通过，标成 `scope-outside` 记下来 |
| `steps/sh.js` | 跑配置里写的一条命令，退出码定 pass |
| `steps/review.md` | 只读 review 的 prompt，一个示例 |
| `steps/handoff.js` | 汇报并等待用户明确继续；默认每 run 一次；handoff.scope 可选 task / visit |

这四个就是最小的 TDD。lint、构建、codex review、平台测试这些都是项目自己写的。插件自带的都是 `steps/` 下的单文件，路径不变，配置里照写 `steps/unit-tests.js`。想改 review.md 的判据也不用动插件，在 `.cospowers/rules/7-tdd-slim/steps/` 放一份同名的就把它盖掉了。

## 3. step 收到什么，要交出什么

这是写 step 唯一需要记住的协议：收一份 request.json，写一份 report.json。

### 3.1 怎么被调用

- 工作目录是 `request.source`（task 的工作根，开了 worktree 就是 worktree）
- 唯一的参数是 request.json 的绝对路径，环境变量 `TDD_SLIM_REQUEST` 也是它
- 你打印的 stdout / stderr 会存到 `artifactDir/stdout.log`，但 coder 看不到

想让 coder 看到的东西必须写进 report.json，这是唯一的通道。

### 3.2 request.json

我把一份真实的贴出来，路径缩短了：

```jsonc
{
  "protocol": "tdd-slim/1",
  "run": "slim-server-r5",
  "task": "TASK-001",            // finally 阶段是 "FINALLY"，修复任务是 "FIX-001"
  "round": 1,                    // before 阶段是 0
  "phase": "after",              // before | after | finally
  "step": "unit-tests",          // 配置里的 id
  "source": "/abs/task-work-root",        // 在这跑
  "projectRoot": "/abs/project",          // 项目根，设计文档和 .cospowers 在这
  "writeScope": ["server"],               // task 的参考范围（拆解时预计要改的）
  "testPaths": ["server"],                // writeScope 里匹配 tests.paths 的
  "tests": { "run": "sh .cospowers/rules/7-tdd-slim/steps/go-work-test.sh server", "paths": ["server/**/*_test.go"], "report": null },
  "changedFiles": [                       // 这个 task 到现在改过的文件，finally 阶段是所有 task 的并集
    "server/internal/handlers/capability_item.go",
    "server/internal/handlers/capability_item_test.go"
  ],
  "artifactDir": "/abs/.../tasks/TASK-001/round-1/unit-tests",               // 这个 step 本轮的目录，临时文件放这
  "reportPath":  "/abs/.../tasks/TASK-001/round-1/unit-tests/report.json",   // report 写这
  "briefPath":   "/abs/.../tasks/TASK-001/round-1/brief.md",                 // coder 这轮的 brief，想知道验收标准就读它；finally 阶段是需求索引
  "reports": { "verify-scope": "/abs/.../round-1/verify-scope/report.json" } // 本阶段前面 step 的 report
}
```

每个 step 每轮一个目录：这份 request 就在 `round-1/unit-tests/request.json`，旁边是 report.json、stdout.log 和你写的临时文件。同一轮别的 step 有自己的目录，同名文件不会互相覆盖。brief.md 和 coder 写的 blocked.md 在上一层的轮目录里。

一般就用四个：`source`（在哪跑）、`changedFiles`（查哪些文件）、`reportPath`（写哪）、`artifactDir`（垃圾放哪）。

step 之间没有别的通信方式。要前一个 step 的结果就读 `reports` 里的路径；要给后面的 step 留东西，写在自己的 `artifactDir` 里，后面的 step 到 `reports[<你的 id>]` 所在的目录找。

### 3.3 report.json

```jsonc
{
  "step": "unit-tests",
  "pass": false,                          // 唯一的裁决，必须是布尔
  "summary": "make test → 退出码 2",       // 一句话
  "ctrf": { "results": {
    "tool": { "name": "make" },
    "summary": { "tests": 3, "passed": 2, "failed": 1, "pending": 0, "skipped": 0, "other": 0, "start": 0, "stop": 0 },
    "tests": [
      { "name": "test_peek_returns_head", "status": "failed", "duration": 12,
        "filePath": "tests/test_ringbuf_ops.c", "line": 12,
        "message": "Expected 10 Was 0",
        "extra": { "kind": "assert" } },
      { "name": "test_count_empty_is_zero", "status": "passed", "duration": 1 }
    ]
  } }
}
```

ctrf 是一个开源的测试报告格式（https://ctrf.io），jest、pytest、junit 都有现成的转换器，我们没有自己发明格式。

必填的只有 `pass`，还有 `tests[]` 里每条的 `name` 和 `status`。其它都可选，但 `filePath`、`line`、`message` 是 coder 修 bug 的依据，能给就给。写 report 的标准就一条：coder 只看这一条失败项，能不能动手改。只写个"测试失败"等于没写。

`extra.kind` 是个标签，随便起（assert、build、lint、review 都行），只有 `env` 有特殊含义：表示环境问题，工具没装、平台连不上、token 过期这种。失败项全是 env 的时候 manager 会停下来交给人，不会让 coder 去修环境。

### 3.4 manager 怎么判

- 只看 report.json，不看你的退出码。report 没写、不是 JSON、pass 不是布尔，都算技术失败
- 超时算技术失败
- 技术失败自动重试一次，再挂就停
- expect: fail 的反着判
- before 里的 step 没过，整个 run 停

## 4. 五种写法

### 4.1 只跑一条命令：steps/sh.js

typecheck、lint、构建这种退出码就能判的，不用写脚本：

```jsonc
{ "id": "typecheck", "kind": "command", "run": "steps/sh.js \"pnpm typecheck\"", "timeout": 300 }
```

sh -c 跑引号里的命令，退出码 0 就过，输出最后 60 行当证据。

注意命令不能直接写进 run。`"run": "pnpm typecheck && pnpm lint"` 会被按空格切开，`&&` 和后面的东西全变成 `pnpm typecheck` 的参数，而且它也不会写 report（我第一次就这么挂了）。

### 4.2 自己写脚本

退出码表达不了判定逻辑的时候才写。骨架就这些：

```js
#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const request = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const started = Date.now();

// 1. 干活。用 request.source、request.changedFiles，临时文件写 request.artifactDir
const findings = check(request);   // [{ name, status, filePath, line, message, extra }]

// 2. 写 report
const failed = findings.filter((t) => t.status === 'failed').length;
fs.mkdirSync(path.dirname(request.reportPath), { recursive: true });
fs.writeFileSync(request.reportPath, JSON.stringify({
  step: request.step,
  pass: failed === 0,
  durationMs: Date.now() - started,
  summary: `${failed} 失败 / ${findings.length} 总`,
  ctrf: { results: {
    tool: { name: request.step },
    summary: { tests: findings.length, passed: findings.length - failed, failed, pending: 0, skipped: 0, other: 0, start: started, stop: Date.now() },
    tests: findings.map((t) => ({ duration: 0, ...t })),
  } },
}, null, 2));
```

三条规矩：

- 临时文件只写 artifactDir。写进项目目录会被当成 coder 的改动
- step 不改源码。发现问题写 report，让下一轮 coder 改
- 依赖外部服务的，服务挂了标 `extra.kind: "env"`。如果这个检查不是非做不可（人可以事后补），可以 pass 给 true 再留一条 env 记录，不阻塞

### 4.3 要模型的：agent step

```jsonc
{ "id": "review", "kind": "agent", "prompt": "steps/review.md", "readOnly": true }
```

prompt 是一份 markdown，manager 渲染到 artifactDir 交给子代理，子代理的唯一输入是 request.json 的路径。prompt 里写清楚读 request 的哪些字段、判据是什么、report 写到 reportPath、格式照 3.3。插件自带的 `steps/review.md` 就是个完整例子，抄过去改判据就行。review 类的记得加 readOnly。

### 4.4 要等外面结果的：async

推平台、跑 CI 这种要等几十分钟的，不要在 step 里干等：

1. 提交任务，写 `{"step": "xxx", "async": true}` 到 reportPath，退出
2. 起一个 detached 的后台进程去轮询，日志写 artifactDir
3. 拿到结果后后台进程覆盖写最终 report

配置里加 `"async": true`。manager 看到 `{"async": true}` 就把这一步记进 state（在途），返回 `action: poll`，自己不在进程里干等；之后每次被叫到读一次 report，等到布尔 pass 出现或者超过 `timeout`。SKILL 模式下控制器按 `pollSec`（默认 300 秒）回来叫，脚本模式 `run` 每 10 秒叫一次。会话断了、进程被杀，续跑时看到在途就接着等，不会重新执行 step、不会再提交一次。

async report 里可以带任务标识（`taskDir` 或 `token`）。带了的话，最终 report（包括后台轮询自己超时写的 env 失败）也要带同一个值，没带或对不上 manager 都不收、接着等。超时自动重试或 `--retry` 会重新执行 step，这时每次提交用自己的 request/report 文件（都在这个 step 的目录里，第二次起是 `request-2.json`、`report-2.json`，以此类推），旧提交还活着的后台轮询写不到新提交的文件里；step 脚本照旧从 request 里取 `reportPath`，不用改。轮询时读到写了一半的 report 不算失败，到 `timeout` 才算。`timeout` 从开始执行 step 算，含提交耗时。5.3 有完整例子。

### 4.5 人工交接：steps/handoff.js

在需要交接的位置加一条普通 command step：

```json
{ "id": "handoff", "kind": "command", "run": "steps/handoff.js \"检查当前改动，人工操作完成后说继续\"" }
```

可放 before、after 或 finally，不配 async、expect:fail。整批实现后的人工修缮放 finally 第一条。默认同一 run 内，同一列表同一 id 只停一次：放行后后续 task / FIX 再经过直接通过，不重新执行交接脚本。同一列表内 id 不重复。需要重复确认时增加 `"handoff": { "scope": "task" }`（每 task 一次，FIX 算新 task）或 `"handoff": { "scope": "visit" }`（每次流程重新走到节点）。默认 `run`。

`visit` 在 before 按 task、after 按 task 的编码轮次、finally 按验收轮次识别；查询、重启、技术重试仍是同一次。finally 没有独立 task，不使用 `task` 范围。节点可插在任何两个 step 之间，不中断正在运行的脚本或 coder。

脚本写 `{ "step": "handoff", "waiting": true, "summary": "人工待办" }`，不带 pass。manager 保存 cursor、等待原因和快照，返回 `action: waiting` / `status: waiting`，不自动重试、不消耗修复轮数、不轮询、不产生完成结果。step 的 timeout 只限制脚本执行，不限制人等待多久。等待时 CLI 退出码为 0，自动化调用必须读取 status，不能只看退出码判断完成。

交互入口会汇报账本中的任务、改动、blockedPath 与待办，首行是「等待人工交接」。用户明确继续后，控制器按 `waiting[].instructions` 调用 `advance --resume <waiting.key>`，从下一条 step 接着跑。普通 init、run、next、--retry 都不会放行；重复使用同一放行指令也不会额外推进或放行新一轮。控制器照用返回的 instructions，无需自行拼 key；旧 run 范围仍兼容 step id。

人操作 `waiting.source` 指向的目录；task 隔离时它可能是 worktree。放行会记录这段时间的改动、超出原 writeScope 的路径和前后快照（git 仓即使人工提交也能识别）。不扩 coder 的 writeScope；超出 writeScope 的人工改动会单独汇报。request.changedFiles 包含相关人工改动；coderChangedFiles / humanChangedFiles 分开列出，verify-scope 只裁决 coderChangedFiles。finally 汇总原 task、FIX 和人工改动。

自定义交接 command 可以写同样的 waiting report，但这代表一次人工放行就完成该 step，不适合“恢复后还要执行脚本”的机器任务。用例校准、编译是否通过等业务判断放后续 step；handoff 不猜是否该停，也不导入人工旧报告。

## 5. 四个例子

### 5.1 Go 多模块仓（就是 2.1 那份配置）

两个地方说一下。

**测试范围自己算。** 我的仓是 go.work 多模块，在根目录跑 `go test ./...` 直接报错。所以 tests.run 指向一个脚本，按三级决定跑哪些包：参数里的 testPaths → request 里 changedFiles 涉及的目录 → go.work 全部模块：

```sh
#!/bin/sh
# .cospowers/rules/7-tdd-slim/steps/go-work-test.sh
set -e
pkgs=""
if [ $# -gt 0 ]; then
  pkgs=$(for f in "$@"; do if [ -d "$f" ]; then echo "$f/..."; else dirname "$f"; fi; done | sort -u)
elif [ -n "$TDD_SLIM_REQUEST" ]; then
  pkgs=$(node -e 'const r=require(process.env.TDD_SLIM_REQUEST);const p=require("path");
    process.stdout.write([...new Set((r.changedFiles||[]).filter(f=>f.endsWith(".go")).map(f=>p.dirname(f)))].join("\n"))')
fi
case "$pkgs" in .|./...|"") pkgs="";; esac
if [ -n "$pkgs" ]; then
  targets=$(printf '%s\n' "$pkgs" | sed 's|^|./|' | tr '\n' ' ')
  go vet $targets && go test -race -count=1 $targets
else
  for m in $(go list -m -f '{{.Dir}}'); do (cd "$m" && go vet ./... && go test -race -count=1 ./...); done
fi
```

这就是"测试范围要按 task 算"的通用做法：逻辑放项目自己的脚本里，manager 不用懂 Go。

**finally 两级 review。** `review` 是插件自带的，读 finally 的 brief（需求索引）和本次 run 全部改动的 diff，按 P0–P3 定级，只有 P0/P1 标 failed 触发修复，P2/P3 写进 report 留给人看。`codex-review` 是我自己写的，放在项目的 `.cospowers/rules/7-tdd-slim/steps/` 下，调本机 codex 只读评审，P0/P1 标 failed，P2/P3 标 passed 带说明。两个串行，review 便宜放前面。

真跑的一次：review 抓到同一个业务条件在四处各写一遍，起了 FIX-001；修完 codex-review 抓到三个 P0/P1（校验顺序导致数据回滚不了、漏了一项需求校验、校验读的是旧状态），起了 FIX-002；再修一轮两个都过。

### 5.2 C 项目：先编译再测试

C 的单测要先编译。对 tdd-slim 来说没什么特殊的，manager 只看退出码，编译失败退出码非 0，跟断言失败一样算失败。

配置：

```jsonc
{
  "tests": { "run": "make test", "paths": ["tests/test_*.c"] },
  "coder": { "kind": "agent", "prompt": "agents/coder.md", "roles": ["lazy"] },
  "before": [
    { "id": "toolchain",    "kind": "command", "run": "steps/sh.js \"cc --version && make --version\"" },
    { "id": "author-tests", "kind": "agent",   "prompt": "agents/coder.md", "role": "tests", "scope": "testPaths" },
    { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "expect": "fail", "timeout": 300 }
  ],
  "after": [
    { "id": "verify-scope", "kind": "command", "run": "steps/verify-scope.js" },
    { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "timeout": 300 }
  ],
  "finally": [],
  "maxRounds": 3, "finallyMaxRounds": 0, "maxParallel": 1
}
```

Makefile 让 `make test` 编产物、编每个 `tests/test_*.c`、逐个跑：

```make
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Werror
BUILD ?= $(if $(TDD_SLIM_ARTIFACT_DIR),$(TDD_SLIM_ARTIFACT_DIR)/build,build)
SRC := $(wildcard src/*.c)
TESTS := $(wildcard tests/test_*.c)
TEST_BINS := $(patsubst tests/%.c,$(BUILD)/%,$(TESTS))

$(BUILD)/test_%: tests/test_%.c $(SRC) src/*.h tests/harness.h
	@mkdir -p $(BUILD) && $(CC) $(CFLAGS) -Isrc $< $(SRC) -o $@

test: $(TEST_BINS)
	@status=0; for t in $(TEST_BINS); do echo "== $$t"; ./$$t || status=1; done; exit $$status
```

几个点：

- **RED 长什么样。** author-tests 写完测试跑 `make test`，两种情况：写测试的角色默认会先给被测函数落签名和空实现，测试能编译，在断言处失败；如果没落桩，测试引用了不存在的函数，直接编译失败，RED 的证据就是编译器报的 `error: call to undeclared function 'rb_peek'`。两种 coder 都能处理，编译错误里有文件和行号。这两条路都实测过，各一轮就过
- **toolchain 那步为什么放 before。** cc 不存在的时候 make 退出码是 2 不是 127，会被当成代码问题丢给 coder。前面放一条 `cc --version`，命令不存在退出码是 127，归 env，run 停下来交给人
- **产物目录。** Makefile 里 BUILD 优先读环境变量 `TDD_SLIM_ARTIFACT_DIR`，unit-tests.js 和 sh.js 跑命令的时候会带上它，值是这个 step 本轮的目录。这样编译产物落在产物目录里，不会进 changedFiles，也不会被后面的 review 当成源码
- **产物编译慢的话**，可以拆一个 build step 放 after，测试编译还留在 tests.run 里：

```jsonc
"after": [
  { "id": "verify-scope", "kind": "command", "run": "steps/verify-scope.js" },
  { "id": "build",        "kind": "command", "run": "steps/sh.js \"make -j8 lib\"", "timeout": 900 },
  { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "timeout": 300 }
]
```

build 挂了 unit-tests 就不跑。两个 step 的 `TDD_SLIM_ARTIFACT_DIR` 不是同一个目录，unit-tests 的 `make test` 会在自己的目录里再编一遍，拆出来图的是 build 错误早停、单独报。但测试的编译不能拆出去，before 阶段就是靠"测试编不过"建 RED 的，你要在 before 里放一个 expect pass 的编译 step，它必挂，run 就停了。

### 5.3 集中编译平台

有的团队编译环境不在开发机上，工具链只装在编译服务器，或者产物必须在指定平台上出。这时候 step 的活变成：提交、等、取结果。

**单测还是要同步拿到结果。** RED 和 GREEN 要 tests.run 给退出码，所以 tests.run 指向一个会等平台返回的脚本，等的时间算在 unit-tests 的 timeout 里，按平台实际耗时给：

```jsonc
{
  "tests": { "run": "node .cospowers/rules/7-tdd-slim/steps/platform-test.js {artifactDir}", "paths": ["tests/**/*_test.c"] },
  "before": [
    { "id": "author-tests", "kind": "agent",   "prompt": "agents/coder.md", "role": "tests", "scope": "testPaths" },
    { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "expect": "fail", "timeout": 1800 }
  ],
  "after": [
    { "id": "verify-scope", "kind": "command", "run": "steps/verify-scope.js" },
    { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "timeout": 1800 }
  ],
  "finally": [
    { "id": "release-build", "kind": "command", "run": "steps/platform-build.js", "async": true, "timeout": 7200 }
  ],
  "maxRounds": 3, "finallyMaxRounds": 1, "maxParallel": 1
}
```

`platform-test.js` 做的事：把工作树打包上传，提交一个"编译并跑单测"的任务，轮询到结束，把平台日志尾部打到 stdout（unit-tests.js 会拿它当证据），用平台结果决定退出码。它就是个普通的同步脚本（平台 API 是示意，接真平台换掉请求部分就行）：

```js
#!/usr/bin/env node
// .cospowers/rules/7-tdd-slim/steps/platform-test.js <artifactDir>
// 退出码 0 = 平台上测试全过；1 = 编译或测试失败；2 = 平台不可用
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const artifactDir = process.argv[2];
const base = process.env.BUILD_PLATFORM_URL;
const token = process.env.BUILD_PLATFORM_TOKEN;
if (!base || !token) { console.error('缺少 BUILD_PLATFORM_URL / BUILD_PLATFORM_TOKEN'); process.exit(2); }

async function main() {
  // 1. 打包（排除产物目录）
  const tarball = path.join(artifactDir, 'source.tgz');
  execSync(`tar czf ${tarball} --exclude=.cospowers --exclude=build .`);

  // 2. 提交
  const submit = await fetch(`${base}/jobs`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream', 'x-job-type': 'unit-test' },
    body: fs.readFileSync(tarball),
  });
  if (!submit.ok) { console.error(`提交失败：HTTP ${submit.status}`); process.exit(2); }
  const { id } = await submit.json();

  // 3. 轮询
  let job;
  do {
    await new Promise((r) => setTimeout(r, 15000));
    job = await (await fetch(`${base}/jobs/${id}`, { headers: { authorization: `Bearer ${token}` } })).json();
  } while (job.status === 'queued' || job.status === 'running');

  // 4. 日志尾部打到 stdout，完整日志留在 artifactDir
  const log = await (await fetch(`${base}/jobs/${id}/log`, { headers: { authorization: `Bearer ${token}` } })).text();
  fs.writeFileSync(path.join(artifactDir, 'platform-job.log'), log);
  process.stdout.write(log.split('\n').slice(-80).join('\n') + '\n');

  process.exit(job.status === 'succeeded' ? 0 : 1);
}

main().catch((e) => { console.error(`平台异常：${e.message}`); process.exit(2); });
```

退出码 2 会被 unit-tests.js 当成普通失败（只有 126、127 自动归 env）。想让平台挂了就停下来，在 before 最前面加一个探活：`steps/sh.js "curl -fsS $BUILD_PLATFORM_URL/health"`。

**发布构建放 finally，异步等。** 发布级构建一般几十分钟，用 4.4 的方式。`platform-build.js` 提交完就退出，后台进程轮询、写最终 report：

```js
#!/usr/bin/env node
// .cospowers/rules/7-tdd-slim/steps/platform-build.js <request.json>
const fs = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');

const request = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const base = process.env.BUILD_PLATFORM_URL;
const token = process.env.BUILD_PLATFORM_TOKEN;

function writeReport(pass, summary, tests) {
  const failed = tests.filter((t) => t.status === 'failed').length;
  fs.mkdirSync(path.dirname(request.reportPath), { recursive: true });
  fs.writeFileSync(request.reportPath, JSON.stringify({
    step: request.step, pass, summary,
    ctrf: { results: { tool: { name: 'build-platform' },
      summary: { tests: tests.length, passed: tests.length - failed, failed, pending: 0, skipped: 0, other: tests.filter((t) => t.status === 'other').length, start: 0, stop: 0 },
      tests } },
  }, null, 2));
}

if (process.argv[3] === '--poll') {
  // 后台轮询
  const id = process.argv[4];
  (async () => {
    let job;
    do {
      await new Promise((r) => setTimeout(r, 30000));
      job = await (await fetch(`${base}/jobs/${id}`, { headers: { authorization: `Bearer ${token}` } })).json();
    } while (job.status === 'queued' || job.status === 'running');
    const log = await (await fetch(`${base}/jobs/${id}/log`, { headers: { authorization: `Bearer ${token}` } })).text();
    fs.writeFileSync(path.join(request.artifactDir, 'release-build.log'), log);
    if (job.status === 'succeeded') return writeReport(true, `发布构建通过：${id}`, [{ name: `release build ${id}`, status: 'passed', duration: 0 }]);
    // 编译错误切成逐条失败项，coder 能直接定位
    const errors = [...log.matchAll(/^(\S+?):(\d+):\d+: error: (.+)$/gm)]
      .map((m) => ({ name: `${m[1]}:${m[2]} ${m[3]}`, status: 'failed', duration: 0, filePath: m[1], line: Number(m[2]), message: m[3], extra: { kind: 'build' } }));
    writeReport(false, `发布构建失败：${id}`, errors.length ? errors : [{ name: `release build ${id}`, status: 'failed', duration: 0, message: log.split('\n').slice(-40).join('\n'), extra: { kind: 'build' } }]);
  })().catch((e) => writeReport(true, `平台异常，未阻塞：${e.message}`, [{ name: '平台可用性', status: 'other', duration: 0, message: e.message, extra: { kind: 'env' } }]));
} else {
  // 前台：打包、提交、写 async report、起后台、退出
  (async () => {
    const tarball = path.join(request.artifactDir, 'source.tgz');
    execSync(`tar czf ${tarball} --exclude=.cospowers --exclude=build .`, { cwd: request.source });
    const res = await fetch(`${base}/jobs`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream', 'x-job-type': 'release' },
      body: fs.readFileSync(tarball),
    });
    if (!res.ok) return writeReport(true, `提交失败，未阻塞：HTTP ${res.status}`, [{ name: '平台可用性', status: 'other', duration: 0, message: `HTTP ${res.status}`, extra: { kind: 'env' } }]);
    const { id } = await res.json();
    fs.writeFileSync(request.reportPath, JSON.stringify({ step: request.step, async: true, summary: `已提交 ${id}` }));
    const child = spawn(process.execPath, [__filename, process.argv[2], '--poll', id], {
      detached: true, stdio: ['ignore', fs.openSync(path.join(request.artifactDir, 'release-build.poll.log'), 'a'), 'inherit'],
    });
    child.unref();
  })();
}
```

几个要点：

- 前台只提交，写 `{"async": true}` 就退出，manager 不会卡在这
- 后台进程 `detached: true` 加 `unref()` 脱离父进程，日志写 artifactDir
- 最终 report 覆盖写到同一个 reportPath，manager 看到布尔 pass 就往下走
- 平台挂了 pass 给 true 加一条 env 记录，不阻塞。平台故障不该让 coder 去修，也不该让整个 run 失败，人终审的时候补跑
- 编译错误切成带 filePath、line 的失败项，FIX 任务的 brief 里就有精确位置

平台本身能出 CTRF 或 JUnit 报告的话，直接下载转一下放进 `ctrf.results.tests`，比解析日志靠谱。

### 5.4 开发机与编译机分开：ssh 到编译机上编、跑 cmocka

很多 C 产线是这样：开发机上只有源码，编译工具链、依赖库、单测框架都在一台专门的编译机上，登录方式是 ssh。开发机上 `make test` 根本跑不起来。

这种情况跟 5.3 不一样的地方：编译机不是平台，没有任务 API，就是一台能 ssh 的机器。所以不需要提交、轮询、async，`tests.run` 指向一个脚本，脚本同步地做完"传代码 → 远程编译运行 → 取回报告"，退出码照旧定红绿。before 的 RED、after 的 GREEN、coder 的自检，走的都是同一条命令。

下面这套完整跑通过（编译机是一个带 sshd + gcc + cmocka 的容器）。开发机是 macOS，没装 cmocka，链接器也不支持 `-Wl,--wrap`，本地 `make test` 必挂，单测只能在编译机上跑。

配置：

```jsonc
{
  "tests": {
    "run": "sh .cospowers/rules/7-tdd-slim/steps/remote-test/run.sh {testPaths}",
    "paths": ["tests/test_*.c"],
    "report": "ctrf:{artifactDir}/ctrf.json"
  },
  "coder": { "kind": "agent", "prompt": "agents/coder.md", "roles": ["lazy"] },
  "before": [
    { "id": "buildhost",    "kind": "command", "run": "steps/sh.js \"sh .cospowers/rules/7-tdd-slim/steps/remote-test/run.sh --probe\"", "timeout": 60 },
    { "id": "author-tests", "kind": "agent",   "prompt": "agents/coder.md", "role": "tests", "scope": "testPaths" },
    { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "expect": "fail", "timeout": 600 }
  ],
  "after": [
    { "id": "verify-scope", "kind": "command", "run": "steps/verify-scope.js" },
    { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "timeout": 600 }
  ],
  "finally": [
    { "id": "unit-all", "kind": "command", "run": "steps/sh.js \"sh .cospowers/rules/7-tdd-slim/steps/remote-test/run.sh\"", "timeout": 900 }
  ],
  "maxRounds": 3, "finallyMaxRounds": 1
}
```

- `{testPaths}` 让 after 只编、只跑本 task 的测试文件。编译机慢的时候这一条省得最多。finally 的 `unit-all` 不带参数，全量跑一次兜回归
- `report` 指到 `{artifactDir}/ctrf.json`，脚本把 cmocka 的 XML 转成 CTRF 写在那，coder 在 brief 里看到的是逐条用例，不是一坨日志。同一轮里还有别的 step 也调这个脚本的话，产物目录各是各的，ctrf.json 不会互相覆盖
- `buildhost` 放 before 最前面：编译机连不上就别让模型写测试了

项目里要有的东西：

```
.cospowers/rules/7-tdd-slim/steps/remote-test/
  run.sh             同步、远程编译运行、取回报告（下面全文）
  cmocka-ctrf.js     cmocka 的 JUnit XML → CTRF（下面全文）
  buildhost.env      编译机连接参数，每台开发机自己写，不进 git
```

三个文件是一份实现，放一个目录（2.7）。`run.sh` 按自己所在的目录找另外两个，配置里只写入口路径。

`buildhost.env`：

```sh
BUILD_HOST=10.x.x.x
BUILD_PORT=22
BUILD_USER=sangfor
BUILD_ROOT=/home/sangfor/tdd-slim     # 编译机上放代码的目录，要事先存在
BUILD_KEY=$HOME/.ssh/id_buildhost     # 选填，不填走 ~/.ssh 的默认
BUILD_KNOWN_HOSTS=                     # 选填
```

免密登录要事先配好（`ssh-copy-id`）。脚本里 ssh 带 `BatchMode=yes`，要密码就直接失败，不会卡在那等输入。key 路径写绝对路径：SKILL 模式下命令是在 csc 里跑的，有的环境 HOME 不是你的 HOME，`~/.ssh` 找不到。

#### Makefile 要配合的两件事

```make
# 只编、只跑指定的测试：make test TESTS="tests/test_sla_pick.c"；不传就全跑
TESTS ?= $(wildcard tests/test_*.c)
TEST_BINS := $(patsubst tests/%.c,$(BUILD)/%,$(TESTS))

$(BUILD)/test_%: tests/test_%.c $(SRC) $(MOCKS) $(wildcard src/*.h tests/*.h)
	@mkdir -p $(BUILD) && $(CC) $(CFLAGS) -Isrc -Itests $< $(SRC) $(MOCKS) -Wl,--wrap=probe_get -lcmocka -o $@

# 每个测试二进制把 JUnit XML 写到 $(REPORT)/<二进制名>.xml；有一个失败整体退出 1
test: $(TEST_BINS)
	@mkdir -p $(REPORT); status=0; for t in $(TEST_BINS); do n=$$(basename $$t); echo "== $$n"; \
	  CMOCKA_MESSAGE_OUTPUT=XML CMOCKA_XML_FILE=$(REPORT)/$$n.xml ./$$t || status=1; done; exit $$status
```

1. `TESTS ?=`：能从命令行指定测试文件。原来写死 `:=` 的改一下
2. 每个二进制单独设 `CMOCKA_XML_FILE`。别用 cmocka 的 `%g`（按 group 名命名），两个测试文件的 group 数组都叫 `tests` 的时候会撞名

`-Wl,--wrap=probe_get` 是 cmocka 常见的 mock 方式：测试链接时把对 `probe_get` 的调用换成 `__wrap_probe_get`，测试里用 `will_return` / `expect_value` 排返回值。项目里已有的 mock 放在 `tests/probe_mock.{h,c}`，brief 会把它列进"可以读的文件"，写测试的 coder 会照着用。

#### remote-test/run.sh

```sh
#!/bin/sh
# 用法：remote-test/run.sh [测试文件或目录...]   不给就全跑
#       remote-test/run.sh --probe              只检查编译机连得上、工具链齐（给 before 用）
# 退出码：0 全过；1 编译或测试失败（交给 coder）；
#         127 编译机连不上 / 同步失败 / 缺工具链（unit-tests.js 归 env，run 停下交给人）
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
ENV_FILE=${BUILDHOST_ENV:-$HERE/buildhost.env}
[ -f "$ENV_FILE" ] || { echo "缺少编译机配置 $ENV_FILE"; exit 127; }
. "$ENV_FILE"
: "${BUILD_HOST:?}" "${BUILD_USER:?}" "${BUILD_ROOT:?}"

SSH="ssh -p ${BUILD_PORT:-22} -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new"
[ -n "${BUILD_KEY:-}" ] && SSH="$SSH -i $BUILD_KEY"
[ -n "${BUILD_KNOWN_HOSTS:-}" ] && SSH="$SSH -o UserKnownHostsFile=$BUILD_KNOWN_HOSTS"
TARGET="$BUILD_USER@$BUILD_HOST"
# 远程目录按本地工作根的路径派生：并行 task 各在自己的 worktree 里，到编译机上也各占一个目录
REMOTE="$BUILD_ROOT/$(basename "$PWD")-$(pwd | cksum | cut -d' ' -f1)"

if [ "${1:-}" = "--probe" ]; then
  if $SSH "$TARGET" 'command -v make >/dev/null && printf "#include <stdarg.h>\n#include <stddef.h>\n#include <stdint.h>\n#include <setjmp.h>\n#include <cmocka.h>\n" | cc -E -x c - >/dev/null'; then
    echo "编译机 $TARGET 就绪（make、cc、cmocka 都在）"; exit 0
  fi
  echo "编译机 $TARGET 连不上，或缺 make / cc / cmocka"; exit 127
fi

ART=${TDD_SLIM_ARTIFACT_DIR:-${TMPDIR:-/tmp}/remote-test-$$}
mkdir -p "$ART"
LOG="$ART/remote-test.log"
rm -rf "$ART/remote-report" "$ART/ctrf.json"    # 不能让上一次的报告冒充这一次
mkdir -p "$ART/remote-report"

# 目录展开成里面的 test_*.c，不存在的文件丢掉；一个都不剩就全跑
TESTS=""
for p in "$@"; do
  if [ -d "$p" ]; then for f in "$p"/test_*.c; do [ -f "$f" ] && TESTS="$TESTS $f"; done
  elif [ -f "$p" ]; then TESTS="$TESTS $p"; fi
done
TESTS=$(echo $TESTS)
MAKE_ARGS=""
[ -n "$TESTS" ] && MAKE_ARGS="TESTS='$TESTS'"

# 1. 同步源码。不用 -a/-t，理由见下面"坑"第一条
if ! rsync -rlz --checksum --delete --exclude .git --exclude .cospowers --exclude build -e "$SSH" ./ "$TARGET:$REMOTE/" > "$LOG" 2>&1; then
  cat "$LOG"; echo "同步到 $TARGET:$REMOTE 失败"; exit 127
fi

# 2. 远程编译 + 运行。ssh 自己出错退 255；make 失败退 2，原样带回来
echo "[remote-test] $TARGET:$REMOTE make test ${TESTS:-(全部)}" >> "$LOG"
$SSH "$TARGET" "cd '$REMOTE' && rm -rf build/report && make test $MAKE_ARGS" >> "$LOG" 2>&1
rc=$?
if [ "$rc" -eq 255 ]; then tail -n 20 "$LOG"; echo "编译机 $TARGET 连接中断"; exit 127; fi

# 3. 取回 XML 报告（编译失败时没有，正常）
$SSH "$TARGET" "cd '$REMOTE' && if [ -d build/report ]; then tar cf - -C build/report .; fi" 2>/dev/null | tar xf - -C "$ART/remote-report" 2>/dev/null

# 4. 转 CTRF；打印日志尾部和逐条失败，没有 CTRF 时 unit-tests.js 拿它当证据
tail -n 40 "$LOG"
node "$HERE/cmocka-ctrf.js" "$ART/remote-report" "$ART/ctrf.json" "$REMOTE" "$LOG" "$rc"
[ "$rc" -eq 0 ] && exit 0 || exit 1
```

#### remote-test/cmocka-ctrf.js

```js
#!/usr/bin/env node
'use strict';
// 用法：cmocka-ctrf.js <XML 目录> <输出 ctrf.json> <编译机上的项目目录> <远程日志> <make 退出码>
const fs = require('fs');
const path = require('path');
const [xmlDir, out, remoteDir, logPath, rcArg] = process.argv.slice(2);
const rc = Number(rcArg);

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`)); return m ? unxml(m[1]) : ''; };
const body = (s) => unxml(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim();
const localize = (s) => s.split(`${remoteDir}/`).join('');   // 编译机绝对路径 → 项目内相对路径

const tests = [];
const files = fs.existsSync(xmlDir) ? fs.readdirSync(xmlDir).filter((f) => f.endsWith('.xml')).sort() : [];
for (const file of files) {
  const xml = fs.readFileSync(path.join(xmlDir, file), 'utf8');
  const binary = file.replace(/\.xml$/, '');
  for (const m of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const head = m[1]; const inner = m[3] || '';
    const t = { name: `${binary}::${attr(head, 'name')}`, status: 'passed', duration: Math.round(Number(attr(head, 'time') || 0) * 1000) };
    const fail = inner.match(/<(failure|error)\b[^>]*?(?:\/>|>([\s\S]*?)<\/\1>)/);
    if (fail) {
      const msg = localize(body(fail[2] || attr(fail[0], 'message') || '断言失败'));
      const loc = msg.match(/([^\s:]+\.[ch]):(\d+):/);
      Object.assign(t, { status: 'failed', message: msg, extra: { kind: 'assert' } });
      if (loc) { t.filePath = loc[1]; t.line = Number(loc[2]); }
    } else if (/<skipped\b/.test(inner)) t.status = 'skipped';
    tests.push(t);
  }
}

// make 失败但一条失败用例都没有：编译或链接错了，补一条带编译器报错的失败项
const log = fs.existsSync(logPath) ? localize(fs.readFileSync(logPath, 'utf8')) : '';
if (rc !== 0 && !tests.some((t) => t.status === 'failed')) {
  const firstError = log.match(/^([^\s:]+\.[ch]):(\d+):\d+: (?:fatal )?error: (.+)$/m);
  tests.push({
    name: firstError ? `编译失败 ${firstError[1]}:${firstError[2]}` : `make test 失败（退出码 ${rc}）`,
    status: 'failed', duration: 0,
    message: firstError ? firstError[3] : '没有测试报告，多半是编译或链接失败，看 trace',
    trace: log.trim().split('\n').slice(-40).join('\n'),
    ...(firstError ? { filePath: firstError[1], line: Number(firstError[2]) } : {}),
    extra: { kind: 'build' },
  });
}

// 一条都没解析到就不写：unit-tests.js 会退回用命令输出尾部当证据
if (!tests.length) { console.log('[cmocka-ctrf] 没有解析到任何用例，不写 ctrf.json'); process.exit(0); }
const count = (s) => tests.filter((t) => t.status === s).length;
fs.writeFileSync(out, JSON.stringify({ results: {
  tool: { name: 'cmocka' },
  summary: { tests: tests.length, passed: count('passed'), failed: count('failed'), pending: 0, skipped: count('skipped'), other: 0, start: 0, stop: 0 },
  tests,
} }, null, 2));
console.log(`[cmocka-ctrf] ${tests.length} 条：${count('passed')} 过 / ${count('failed')} 失败`);
for (const t of tests.filter((x) => x.status === 'failed')) console.log(`FAIL ${t.name}: ${(t.message || '').split('\n')[0]}`);
```

coder 看到的失败项长这样（断言失败 / 编译失败各一条，都是真跑出来的）：

```jsonc
{ "name": "test_sla_link_ok::test_boundary_is_inclusive", "status": "failed",
  "message": "sla_link_ok(2, &policy)\ntests/test_sla_link_ok.c:20: error: Failure!",
  "filePath": "tests/test_sla_link_ok.c", "line": 20, "extra": { "kind": "assert" } }

{ "name": "编译失败 src/sla.c:7", "status": "failed",
  "message": "'probe_stats_t' has no member named 'latency_mss'; did you mean 'latency_ms'?",
  "filePath": "src/sla.c", "line": 7, "trace": "<编译器输出尾部>", "extra": { "kind": "build" } }
```

路径都是项目内相对路径。cmocka 和 gcc 报的是编译机上的绝对路径，coder 拿着那个路径在开发机上找不到文件，所以转换时要换回来。

#### 坑（都是实测踩到的）

- **rsync 别用 `-a`。** `-a` 带 `-t`，会把开发机上的 mtime 原样带过去，而且只精确到秒。开发机时钟比编译机慢一点，或者改文件和上一次编译落在同一秒，同步过去的源码就比编译机上的 `.o` 旧，make 判断不用重编，跑的是上一次的二进制。我在验证时就撞上了：源码已经改出编译错误，报告却是上一轮的断言失败。改成 `-rlz --checksum`：按内容比，改过的文件落地时用编译机自己的当前时间，一定比旧产物新；没改的不动，增量编译照常
- **连不上编译机要退 127。** ssh 自己出错退 255，unit-tests.js 只把 126/127 当环境问题，255 会被当成代码问题交给 coder，coder 会去"修"一个网络故障。脚本里把 ssh 255 和 rsync 失败都转成 127，run 停下来交给人
- **每次先删旧报告。** 编译失败时编译机上不会生成新的 XML，要是本地还留着上一次的 `ctrf.json`，unit-tests.js 会把旧结果装进 report。脚本开头 `rm -rf` 掉，编译失败时由转换脚本补一条带编译器报错的失败项
- **并行 task 在编译机上要分目录。** `maxParallel > 1` 时每个 task 在自己的 git worktree 里，远程目录按本地路径算哈希，各占一个，互不覆盖（两份副本并发跑验过，一个过一个挂，互不影响）。代价是编译机上的目录会越积越多，要定期清 `BUILD_ROOT`
- **`.cospowers/rules/` 默认被 git 忽略。** cospowers 生成的 `.cospowers/.gitignore` 忽略整个 `rules/`，因为那里平时是 IPD 同步下来的。项目自己写的 step 想跟仓库走，把那个 .gitignore 里的 `/rules/` 改成 `/rules/*` 加 `!/rules/7-tdd-slim/` 两行（只加 `!/rules/7-tdd-slim/` 不生效：git 不会重新包含已被排除目录里的文件），或者让 IPD 下发。`buildhost.env` 无论如何都不要进 git，里面是每台开发机自己的主机和 key 路径

#### 这个案例跑出来的结果

一个 task（加 `sla_pick`，writeScope 是 `src/sla.h`、`src/sla.c`、`tests/test_sla_pick.c`），脚本模式，coder 是 csc 跑 deepseek-v4-flash，跑了 1 次：

| 阶段 | 耗时 | 结果 |
|---|---|---|
| buildhost 探活 | 0.2 秒 | 通过 |
| author-tests | 约 77 秒 | 写了 10 条 cmocka 用例，照着 `probe_mock.h` 排 mock；先给 `sla_pick` 落了一个返回 0 的桩 |
| RED | 0.3 秒 | 10 条全在断言处失败，每条带 `tests/test_sla_pick.c` 的行号 |
| coder 第 1 轮 | 约 23 秒 | 改 `sla.h`、`sla.c` 共 24 行 |
| GREEN | 0.3 秒 | 10 条全过 |
| finally 全量 | 0.4 秒 | 原有 4 条加新写 10 条，14 条全过 |

全程约 1 分 40 秒。远程那几步快是因为编译机就是本机的容器，换成真编译机按它编一次的实际时间给 timeout。
事后在编译机上独立重跑全量也是 14 条全过；开发机上 `make test` 仍然退 2，说明红绿全是编译机给的。

## 6. 常见问题

**notes 里有"跳过 author-tests"。** writeScope 里没有一条配得上 tests.paths：文件条目本身不匹配 glob，或者目录条目跟 glob 的字面前缀不在一条线上（比如 glob 是 `tests/test_*.c`，writeScope 只有 `src`）。给 writeScope 补上测试文件或测试目录。

**step 报"report.json 不存在"。** 多半是命令直接写进 run 了。用 `steps/sh.js "<命令>"`，或者自己写个会出 report 的脚本。

**编译产物出现在 changedFiles 里。** 产物写进源码树了。让构建系统读 `TDD_SLIM_ARTIFACT_DIR`。

**before 里的 step 挂了 run 就停。** 这是设计如此，before 是建立前提的，不过就是环境或配置问题，不会丢给 coder。要 coder 修的检查放 after。

**finally 修了两轮还不过，run 变 blocked。** finallyMaxRounds 是 FIX 任务上限，finally 里有几个可能挂的 step 就至少给几。已经阻塞的 run 不用改配置重来：交互模式下控制器会问要不要再给几次，脚本里用 `advance --finally --extend <N>`，直接拿上次的失败起修复任务，不重跑那个 finally step。

**仓库本身 lint 就一堆错。** 别把仓库级 lint 放 after，永远过不了。改成只查 changedFiles，或者不放进来。

**每次 run 的 coder 都犯一样的错。** 每个 run 的 coder 都是新起的，不记得上次。反复出现的要求写进需求文档的约束里，或者写进 `roles/lazy.md`。

## 7. 写一个 step 的步骤

1. 手写一份 request.json（照 3.2 填），直接 `node steps/xxx.js /tmp/request.json`，看 report 对不对。这步不需要 manager
2. 用一句假需求跑一遍 manager，before 留空，after 只放你这一条，coder 用一条什么都不改的命令顶着：

   ```sh
   node manager.js init --project <项目> --objective "试跑" --scope src --run try
   node manager.js run --state <项目>/.cospowers/docs/6-tdd-slim/output/try/state.json
   ```

   配置里 `"coder": { "kind": "command", "run": "true" }`
3. 脚本放进 `<项目>/.cospowers/rules/7-tdd-slim/steps/`，配置里写 `steps/xxx.js`
4. 给 timeout，编译和平台类按实际耗时给
5. 找一次真失败的 report 看看：coder 只看这份能不能修。不能就补 filePath、line、message

交付前过一遍：report 是合法 JSON 且 pass 是布尔；失败项有 name、status、message；环境问题标 env；临时文件只写 artifactDir；脚本在 `.cospowers/rules/7-tdd-slim/steps/` 下；有 timeout；等外部结果的标了 async；跑完 notes 里没有"跳过 author-tests"。
