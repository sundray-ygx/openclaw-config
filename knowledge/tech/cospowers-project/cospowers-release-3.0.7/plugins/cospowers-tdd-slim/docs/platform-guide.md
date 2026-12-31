# 怎么把千流、灵测这类测试平台接进 tdd-slim

一句话：平台就是 `finally` 里的一条 async step，前面加一条部署 step。平台怎么跑用例、用什么模型，tdd-slim 不关心；它只要最后拿到一份"哪些用例过了、哪些没过、为什么"的 report。

先读 [step-guide.md](step-guide.md)，这里只讲平台特有的部分。

## 1. 这类平台长什么样

千流 TP、灵测这一类的共同点：

- 用例在平台上写，配好执行环境。用例是给平台里的模型看的提示词：调 xx IP 的 xx 端口拿 xxx 看是不是 xxx；进 xx 页面点 xx 按钮看有没有三个标签。
- 平台不拉我们的代码。它要的是一个**可访问的服务地址**，用例往那个地址上打。
- 我们这边只做两件事：把服务部署起来，然后启动平台上的测试任务。任务怎么跑是黑盒。
- 任务跑完，平台给结果：每条用例通过与否，失败的有描述、截图、日志。

对 tdd-slim 来说这决定了三件事：

1. 用例不是 coder 写的，所以**没有 RED 那一段**，也不放 `after`。平台测的是整个功能部署起来的样子，天然是 `finally`。
2. 部署是平台 step 的前置。没有服务地址，平台无从测起。
3. 平台慢，分钟到小时级，必须 `async`。

## 2. 流水线长什么样

```jsonc
{
  "tests": { "run": "go test -count=1 ./...", "paths": ["**/*_test.go"] },
  "before": [ ...默认的写测试 + RED... ],
  "after":  [ ...默认的改动检查 + 单测... ],
  "finally": [
    { "id": "build",   "kind": "command", "run": "steps/build.sh",       "timeout": 600 },
    { "id": "deploy",  "kind": "command", "run": "steps/deploy.sh",      "timeout": 900 },
    { "id": "lingce",  "kind": "command", "run": "steps/lingce-run.js",  "async": true, "timeout": 3600 }
  ],
  "finallyMaxRounds": 2
}
```

三条 step 按顺序跑，前一条没过后面不跑。任何一条 `pass: false`，manager 造一个修复任务 `FIX-001`（writeScope 是所有 task 的并集），把失败项放进它的 brief，coder 修完再从 `build` 开始重跑。跑 `finallyMaxRounds` 次还不过就阻塞，交给人。

## 3. 部署 step 要给平台留什么

平台 step 需要知道服务在哪。两种做法：

- **固定环境**：测试环境地址是定死的，平台上的用例已经写了那个 IP。部署 step 只管把新版本推上去，平台 step 什么都不用传。最简单，多数产线是这样。
- **动态环境**：部署 step 起完服务，把地址写到自己的 `artifactDir/deploy.json`（`{"baseUrl": "http://10.x.x.x:8080"}`），平台 step 到 request 里 `reports.deploy` 所在的目录读它，启动任务时当参数传给平台（如果平台的任务 API 接受环境参数）。

部署 step 的 report 写清楚部署到哪、什么版本。部署失败标 `env`：环境的事，不是代码的事，别让 coder 去修。

## 4. 平台 step 怎么写

骨架四段：

```
提交任务 → 写 {async:true} 退出 → 后台轮询 → 终态后把平台结果转成 CTRF 覆盖写 report
```

**提交**：调平台的启动接口（HTTP API、CLI、现成脚本都行），拿到任务 id。把 id、时间、环境写到 `artifactDir/<step>.submit.json`，方便事后追。提交失败标 `env`。

**轮询**：detached 后台进程，间隔按平台的节奏来（20 到 60 秒），日志写 `artifactDir/<step>.poll.log`。设一个自己的上限，超了写一条 `env` 失败退出，别让 manager 那边干等到 timeout。

**转 CTRF**：这是全部工作里最值钱的一段。平台的结果要变成 coder 能改代码的信息：

| CTRF 字段 | 从平台拿什么 |
|---|---|
| `name` | 用例标题，带平台用例 id：`TC-1042 创建配额后列表能看到` |
| `status` | 平台状态映射成 `passed` / `failed` / `skipped`；平台自己出错（环境挂了、超时没跑）映射成 `other` 并标 `extra.kind: "env"` |
| `message` | **用例步骤原文 + 期望 + 实际**。平台不知道代码位置，coder 只能靠这段话反推该改哪。写"断言失败"没用，写"POST /api/quota 返回 500，期望 201，响应体 {...}" 有用 |
| `trace` | 平台给的失败详情、日志摘录 |
| `extra` | 截图路径、平台报告链接、用例链接。把截图下载到 `artifactDir` 再填本地路径 |

`pass` = 没有 failed 也没有 other。`summary` 一句话：平台任务 id、通过数、报告链接。

**不要**在 step 里做失败分类、重试、修用例。失败就是失败，进 brief 让 coder 看。

## 5. 千流 TP 的具体接法

tdd-loop 里已经有能直接用的两个脚本，在 `plugins/cospowers-tdd-loop/skills/qianliu-aitest/scripts/`：

- `run_tp_testplan.js --create`：按 `task_config.yaml`（project_id / version_id / ai_testcase_task_id，token 在 `~/.qianliu/config.json`）在 TP 上起任务，输出任务目录。
- `run_tp_testplan.js --poll --task-dir <目录>`：轮询到完成，写 `case_status.json`，`status === 3` 是失败。
- `get_tp_report.js`：拉失败用例详情。

平台 step 就是把这三步串起来，`case_status.json` 按上面的表转成 CTRF。参数文件放 `.cospowers/rules/7-tdd-slim/steps/qianliu.yaml`，step 自己读。部署用 `qianliu-ci/scripts/ci_api.js` 触发流水线，同样 async。

复用的是脚本，不是 `auto-test-mcp` 那条 skill 链：中间不需要模型轮询，也没有 Checker / PEV。

## 6. 灵测的接法

我们还没连过灵测，下面是按它的形态推的，接的时候按实际 API 改：

1. 平台上先建好测试任务，用例写好、执行环境配好，拿到任务 id。
2. 部署 step 把服务推到用例里写的那个地址。
3. 平台 step：调灵测的"启动任务"接口 → 拿 run id → 后台轮询"查询结果"接口 → 拿每条用例的结果和失败描述 → 转 CTRF。
4. 灵测的用例是提示词，失败描述也会是模型写的自然语言。`message` 里把用例提示词原文和它的失败描述都放进去，coder 才知道平台在测什么。

要先问灵测那边的四件事：启动任务的接口和鉴权；查询结果的接口和字段（有没有逐条用例、有没有失败原因）；一次任务大约多久；截图和日志能不能下载。拿到这四样，step 一天能写完。

## 7. 两种回环，选哪种

**tdd-slim 自动回环**：平台 step 放 `finally`，失败自动造 FIX-n，修完自动重跑。适合平台快（十分钟以内）、用例稳定、产线希望无人值守的。

**产线自己驱动**：`finally` 不放平台。产线在外面部署、跑平台、拿报告，只在需要修的时候调：

```sh
node manager.js fix --project <根> --report <平台结果转成的 report.json> --scope src/api
```

tdd-slim 修一轮、跑 `after` 就退出，产线自己决定要不要再跑平台。适合平台慢、要人看一眼结果、或者平台任务是别的系统在调度的。09-19 的实测两种都通了：自动回环 20/22 → FIX-001 → 22/22 六分钟；产线驱动 22/23 → `fix` 四行改动 → 23/23。

两种形态里 step 协议、report 形状、coder 完全一样，差别只在谁按启动键。

## 8. 已验证和没验证的

已验证（09-18、09-19，DeepSeek 真跑）：`async` 和 `exclusive` 机制、finally 三条 step 顺序执行、失败造 FIX 任务重跑、外部 `fix --report`、推到 CI 等结果拉回 CTRF。

没验证：千流 TP、灵测本身。没连过，token 和测试计划都没有，内网也没试。上面第 5、6 节是按脚本接口和你描述的形态写的。真接的时候预留一天联调。

## 9. 会碰到的问题

- **平台用例本身写错了。** coder 改不出来，会写 `blocked.md`，跑满轮数后阻塞。这时候看 brief 里那条用例的原文，改平台上的用例，再接着跑：平台 step 在 finally 里的用 `advance --finally --extend <N>`，产线驱动的再 `fix`（到轮数上限加 `--extend <N>`）。tdd-slim 不会去改用例。
- **平台报告没有代码位置。** 正常，靠 `message` 里的接口路径、页面元素、期望实际值。写测试的人如果在用例标题里带上接口名，coder 会好过很多。
- **平台环境挂了。** step 标 `env`，manager 停下来交给人。不要把环境问题伪装成用例失败，否则 coder 会去改代码"修"一个不存在的 bug。
- **一次平台任务太长。** `timeout` 按实际给，一小时就写 3600。后台轮询进程要有自己的上限。
- **多个 task 并行时谁部署。** 平台 step 在 `finally`，那时所有 task 都过了，只跑一次，没有并发问题。别把平台 step 放 `after`。
