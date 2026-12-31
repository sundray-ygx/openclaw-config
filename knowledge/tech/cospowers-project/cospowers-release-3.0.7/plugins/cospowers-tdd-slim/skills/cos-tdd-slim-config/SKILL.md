---
name: cos-tdd-slim-config
description: 帮用户初始化或更新项目的 .cospowers/tdd-slim.json：看项目怎么编译、怎么跑测试，问用户确认、补上别的测试方式，写进配置后把测试命令跑一遍证明可用。用户说"配置 tdd-slim""初始化 / 更新 tdd-slim.json""tdd-slim 接入这个项目""tdd-slim 的测试 / step 怎么配"时使用。只做配置，不起 run。
---

# cos-tdd-slim-config

你帮用户把 `.cospowers/tdd-slim.json` 配出来或改对。只做配置：不起 run、不调 `manager.js init/next/advance`、不改业务代码。用用户说话的语言跟用户交流。

几条边界：

- **能写的只有** `.cospowers/tdd-slim.json` 和 `.cospowers/rules/7-tdd-slim/` 下的 step 脚本，外加用户点头的 `.cospowers/.gitignore` 那一行（见 2.6）。Makefile、package.json、CI 配置这些项目文件要改的话，把改法和理由给用户，用户明确同意了再改。
- 规范看第 2 节，写 step 看 `docs/step-guide.md`，够用了；不需要去读 manager / lib 的源码。
- 验证自己做，不另起子代理。

配置的规范在第 2 节，写出来的每个字段都要符合它。更完整的 step 协议和例子（Go 多模块、C 先编译、集中编译平台、ssh 编译机）在插件的 `docs/step-guide.md`，要写自定义 step 脚本时去那里抄。

## 1. 怎么做

### 1.1 先看现状

- `<项目根>/.cospowers/tdd-slim.json` 不存在：初始化。
- 存在：更新。先把现有配置摘要给用户看（tests 怎么跑、三段各有哪些 step），问要改什么。**只改用户点名的地方，其余字段一个不动。**
- 从 `cos-tdd-slim` 转过来的（参数里带着 init 的报错原文）：先跟用户说清楚为什么停在这里：这个项目还没有能用的 tdd-slim 配置，编码前要先把测试方式定下来。文件存在但报错时，只修报错点名的地方，不问别的。然后照常走 1.2–1.5。最后一句写明结果：「配置已写好并验证」或「配置没写好：<原因>」。**写完这句不要结束这一轮**：你是被 `cos-tdd-slim` 叫来的，它还在等。回到 `cos-tdd-slim` 第 1 节，用它原来的参数再跑一次 `init`，按返回照常往下走（成功就进它的主循环；还是配置错误就按它的规定报失败）。

### 1.2 看项目

看这个项目自己平时怎么编译、怎么跑测试。只看构建和测试入口，不读业务代码：

- 构建与测试脚本：Makefile、CMakeLists、package.json 的 scripts、go.mod / go.work、pyproject / tox / pytest.ini、Cargo.toml、pom.xml / build.gradle、项目里的 `scripts/` 等
- CI 配置：`.gitlab-ci.yml`、`.github/workflows/`、Jenkinsfile 等。CI 里跑测试前做了什么（编译、代码生成、起数据库、设环境变量）通常就是本地也要做的
- 测试文件放在哪、叫什么：据此写 `tests.paths`

把看到的整理给用户，每条带依据（哪个文件哪一行）。没找到就说没找到，不要编。

### 1.3 问用户

扫描只能看到仓库里写下来的东西，下面这些要问：

1. 拟好的测试命令对不对，平时是不是这么跑。
2. 还有没有别的测试方式：集成测试、功能测试、平台测试、要在编译机上跑的测试……
3. 测试前要不要先编译、编译在哪台机器上、工具链是不是开发机上就有。
4. 跑测试前还有没有别的前提：代码生成、起服务或数据库、登录、特定环境变量。
5. 要放进 finally 的 step 里有 agent step、`async` step 或 `timeout` ≥ 1800 秒的（编译、部署、平台测试这类）时再问，更新配置时加了这类 step 也问：修复给几次。`finallyMaxRounds` 是 finally 不过时最多起几个修复任务（默认 2），`maxRounds` 是每个 task、每个修复任务最多几轮（默认 3）。跟用户说清：这类 step 跑一次很久、一次能挂好几项，默认值不够用是常态；用完了 run 会阻塞，交互模式下可以在对话里让它接着跑（再给几轮、带一句提示），不用改配置重来，改配置也只对之后新建的 run 生效。

用户每说一种，按 2.3 的判据定它放哪，连同理由给用户确认。用户说不需要的就不配。用户没提、你也没看到依据的 step（review、平台测试、部署）不要主动加。

**问完就停，等用户回答，没得到确认前一个文件都不写。** 提问工具用不了就把问题用文字列出来，然后结束这一轮。不要因为"问不了"就按自己的推荐先写上——编译机地址、测试命令这类事只有用户说了算。用户改了就用用户的。

### 1.4 写配置

- 只写用户确认过的字段。文件不存在时可以只写 `tests`，其余用默认（见 2.1 的合并规则）。
- 需要自定义 step 脚本时放到 `<项目根>/.cospowers/rules/7-tdd-slim/steps/`，照 `docs/step-guide.md` 的写法。
- 写完校验一次配置是否合法（只读配置，不跑测试）：`node -e "require(process.argv[1]).loadConfig(process.argv[2])" "${CLAUDE_PLUGIN_ROOT}/scripts/lib.js" <项目根>`。报"配置不合法"就按报错改。

### 1.5 跑一遍，证明测试方法可行

目的只有一个：证明这条测试命令在这台机器、这个项目里能用。不追求穷尽，按宿主机自己的 shell 灵活做：

- 在项目根跑一次 `tests.run`（`{testPaths}` 留空或替换成一个真实测试文件，`{artifactDir}` 换成一个临时目录）。退出 0 说明能用；非 0 把输出尾部给用户，让用户判断是命令配错了，还是仓库本来就有挂着的测试（后者不归你修）。
- 换成只跑一个测试文件再跑一次，确认 `{testPaths}` 真的起了缩小范围的作用。
- 有编译、编译机、代码生成这类前提的，把 before 里对应的检查命令也跑一次。
- 用户愿意的话，把项目拷到临时目录，在拷贝里放一条必挂的测试跑一下，确认失败时退出码不是 126/127（否则会被当成环境问题而不是测试失败）。探针测试只写在拷贝里，不要写进项目目录。

结果原样告诉用户：跑了什么、退出码、耗时、失败的话输出尾部。

## 2. 配置规范

### 2.1 文件与合并

- 位置：`<项目根>/.cospowers/tdd-slim.json`。没有时用插件的 `config.default.json`。
- 项目文件里写了的顶层字段覆盖默认；`before` / `after` / `finally` 没写就用默认那份，写了就整段替换（写 `[]` 表示清空）。所以只想改测试命令时，文件里只放 `tests` 就够了。

默认流水线（最小 TDD）：

```jsonc
{
  "coder":   { "kind": "agent", "prompt": "agents/coder.md", "roles": ["lazy", "tests"] },
  "before":  [ { "id": "author-tests", "kind": "agent", "prompt": "agents/coder.md", "role": "tests", "scope": "testPaths" },
               { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "expect": "fail" } ],
  "after":   [ { "id": "verify-scope", "kind": "command", "run": "steps/verify-scope.js" },
               { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.js", "timeout": 600 } ],
  "finally": [],
  "maxRounds": 3, "finallyMaxRounds": 2, "maxParallel": 3, "selfCheckLimit": 2
}
```

### 2.2 `tests`：测试契约

项目唯一必须自己声明的部分。before 里有 `expect: fail` 或 `scope: testPaths` 的 step 时必填。

| 字段 | 必填 | 规范 |
|---|---|---|
| `run` | 是 | 项目的测试命令。**永远用 `sh -c` 执行**，不管宿主机是什么系统，所以要写 sh 语法；Windows 上要有 sh（如 Git for Windows 自带的）。工作目录是 task 的工作根（开了 worktree 就是 worktree）。退出码 0 = 通过，126/127 = 环境问题（run 停下交给人），其它非 0 = 测试失败（交给 coder）。占位符：`{testPaths}` 本 task 的测试路径（空格分隔，可能为空）；`{artifactDir}` 跑这条命令的 step 本轮的目录。展开时普通路径原样、含空格等特殊字符的路径单独加单引号，所以占位符外面别再套引号 |
| `paths` | 否 | 测试文件 glob，字符串或数组，相对项目根。决定 author-tests 能写哪些文件、一个 task 有没有测试可写。不写则 author-tests 被跳过 |
| `report` | 否 | 只认 `ctrf:<文件路径>`，可用 `{artifactDir}`。命令能出 CTRF 时写上，coder 能看到逐条用例；不写就用输出最后 60 行当证据 |

写 `run` 时要满足：

- **能按 `{testPaths}` 缩小范围。** before 的 RED、after 的 GREEN、coder 自检都用这条命令，只跑本 task 的测试才快。`{testPaths}` 为空时应当跑全量或什么都不跑，不能报错。
- **测试的编译放在 `run` 里。** 编译型语言"测试编不过"就是 RED，不要把测试编译拆成 before 里要求通过的 step（它在 RED 阶段必挂，run 会停）。
- **环境问题要退 126/127。** 命令不存在 shell 自己会退 127；但 make 找不到编译器退 2、ssh 连不上退 255，这些会被当成测试失败丢给 coder。要么在 before 放一条工具链检查（见 2.3），要么在包装脚本里把这类退出码转成 127。
- **编译产物别落进源码树。** 构建系统读环境变量 `TDD_SLIM_ARTIFACT_DIR`（跑命令时总会带上，就是这个 step 本轮的目录）把产物放那，否则产物会进 changedFiles、被改动检查和 review 看到。
- 命令复杂（多语言、要先同步到编译机、要转报告）就写一个包装脚本放 `.cospowers/rules/7-tdd-slim/steps/`，`run` 里调它。包装脚本带着附属文件的，按 2.6 建一个目录放在一起。

### 2.3 step 放哪

| 列表 | 什么时候跑 | 放什么 | 不过会怎样 |
|---|---|---|---|
| `before` | 每个 task 开始、coder 动手之前 | 工具链 / 编译机 / 依赖服务的检查、写测试、建立 RED | 视为环境或配置问题，run 停下交给人 |
| `after` | coder 每改完一轮 | 改动检查、单测、增量编译、只查改动文件的 lint | 失败写进下一轮 brief，coder 再改 |
| `finally` | 所有 task 通过后跑一次 | 整体 review、完整构建、全量回归、部署、功能 / 平台测试 | 生成 FIX 任务修完后从头重跑 finally |

判据：只完成当前这一个 task，这项检查能不能跑通？能 → `after`；要等所有 task 做完 → `finally`；是跑测试的前提、不该让 coder 去修的 → `before`。

同一列表按顺序跑，前一个不过后面不跑：便宜、快的放前面。

### 2.4 step 字段

| 字段 | 规范 |
|---|---|
| `id` | 必填。小写字母、数字、连字符；同一列表里不重复，before 和 after 可以同名 |
| `kind` | 必填。`command` 跑脚本，`agent` 起模型 |
| `run` | command 必填。第一个词是 `.js` 用 node 跑、`.sh` 用 sh 跑；manager 把 request.json 路径追加为最后一个参数。**只想跑一条现成命令时写 `steps/sh.js "<命令>"`**，直接把命令写进 `run` 会因为没有 report.json 而判技术失败 |
| `prompt` | agent 必填。prompt 文件路径 |
| `role` / `scope` | 只用于 before 里写测试的 agent step：`role: "tests"`、`scope: "testPaths"` |
| `expect` | 默认 `pass`。`fail` 表示反着判（RED 用）。before 里 `expect: fail` 的 step 前面必须有一条写测试的 agent step，两者成对增删 |
| `timeout` | 秒，正整数，默认 600。超时算技术失败。编译、平台类按实际耗时给 |
| `readOnly` | agent 用。跑完若改了文件算技术失败，review 类加上 |
| `async` | command 用。先写 `{"async": true}` 退出，manager 记下在途，之后每次被叫到读 report 等 `pass`。要等外部平台结果的用；`pollSec` 可调回来读的间隔（默认 300 秒） |
| `disabled` | `true` 临时关掉 |

内置 step 按下表选择；项目自定义 step 遵循 `docs/step-guide.md` 的 request / report 契约。

| 文件 | 用途与配置约束 |
|---|---|
| `steps/unit-tests.js` | command，执行 `tests.run` |
| `steps/verify-scope.js` | command，列 coder 的改动：一个文件都没改判失败；writeScope 是参考范围，范围外的改动只记录不判失败。用户要硬范围就另写一条 step |
| `steps/sh.js "<命令>"` | command，包装现成命令并生成报告 |
| `steps/review.md` | agent，只读 review prompt 示例 |
| `steps/handoff.js "<人工待办>"` | command，放在用户指定的列表位置；默认每 run 一次；可选 `handoff.scope: task / visit` 决定重复确认，不配 async / expect:fail。配置时读取 `docs/step-guide.md` 第 4.5 节的等待、放行与操作目录契约 |

### 2.5 `coder` 与其它参数

| 字段 | 规范 |
|---|---|
| `coder.kind` | `agent`（读 `prompt`，默认 `agents/coder.md`）或 `command`（`run` 里可用 `{brief}` `{source}` `{writeScope}`） |
| `coder.roles` | 拼进 prompt 的规则，文件在 `roles/` 下。内置 `lazy`、`tests`；项目编码规范可以写成自己的 role |
| `coder.timeout` | 秒，默认 1800 |
| `maxRounds` | ≥1。一个 task（含 finally 起的修复任务）最多几轮。用完阻塞；交互模式下用户可以在对话里让它再跑几轮，只改那个 run |
| `finallyMaxRounds` | ≥0。finally 最多起几个 FIX 任务；finally 里可能挂的 step 有几个，至少给几。用完阻塞，同样可以在对话里续 |
| `maxParallel` | ≥1。无依赖的 task 并行数。测试共用端口、数据库、编译机目录等全局资源时给 1 |
| `isolation` | `auto`（默认，并行且是 git 仓就每 task 一个 worktree，收口时和主树三方合并）/ `worktree` / `none`。项目根是仓库子目录时用 `none`。没有 worktree 的时候 task 逐个跑 |
| `selfCheckLimit` | coder 自检次数上限 |
| `agentCommand` | 只有脚本模式（`manager.js run`）用，SKILL 入口不用配 |

### 2.6 路径与文件

- 配置里的相对路径（`run`、`prompt`、`role`）按顺序找，用第一个存在的：`<项目>/.cospowers/rules/7-tdd-slim/<路径>` → `<项目>/.cospowers/rules/tdd-slim/<路径>`（旧目录，只读不新写）→ `<项目>/<路径>` → `<插件>/<路径>`。项目自己的 step 放 `.cospowers/rules/7-tdd-slim/steps/`：只有一个文件的直接放，配置里写 `steps/xxx.js`；带附属文件的（远端脚本、参数、报告转换器）一份实现建一个目录 `steps/<名字>/`，入口和附属文件都放进去，配置里写全入口路径（`steps/<名字>/run.sh`），入口按自己所在目录找附属文件。目录按实现起名，不按配置 id，一份实现可以被几个 id 引用。真被几份实现共用的文件才放 `rules/7-tdd-slim/` 根上。插件自带的 step 路径不变。在 `steps/` 下放同名文件可以覆盖插件自带的（比如改 review.md 的判据）。
- `.cospowers/.gitignore` 默认用 `/rules/` 忽略整个目录，项目自己的 step 脚本因此不进 git。要让它跟仓库走，征得用户同意后把那一行改成两行：`/rules/*` 和 `!/rules/7-tdd-slim/`。只在后面加 `!/rules/7-tdd-slim/` 不生效，git 不会重新包含已被排除目录里的文件。
- 每台机器不同的东西（编译机地址、key 路径、token）放单独的文件，不进 git，路径写绝对路径。

### 2.7 常见的坑

- 仓库级 lint 或全量测试本来就红：别放进 after，永远过不了；改成只查 changedFiles、缩小范围，或挪到 finally 并跟用户说清。
- 测试偶发失败（竞态、依赖时间或网络）：会让 RED/GREEN 误判。跑一遍时发现了就告诉用户，由用户决定排除还是接受。
- 多种测试方式都想每轮跑：`tests.run` 只放能判红绿、能按文件缩小范围的那种；其余的作为 after / finally 里的 `steps/sh.js` step。
