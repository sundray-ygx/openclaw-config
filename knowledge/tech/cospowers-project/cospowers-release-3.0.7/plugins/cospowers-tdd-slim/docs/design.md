# tdd-slim 设计（v0.1，2026-09-18）

最新扩展（2026-10-05）：官方 `steps/handoff.js` 沿用 command step，请求 `waiting:true`；manager 在原 state 保存人工交接，显式放行后从原 cursor 接续。默认同一 run 的 phase + step id 只交接一次；可选 handoff.scope=task/visit 按任务或到访重复确认，普通重启/重试不产生新到访。没有新 stage、profile 或 human 执行器。人工改动单列，finally 汇总时纳入，不扩大 coder 权限。见 step-guide 第 4.5 节。下文的二元成功/失败口径不再适用于正常人工等待。

状态：已实现（scripts/manager.js + 默认 step + coder prompt），后续各节记录实测修正。与 `cospowers-tdd-loop` 并列，各走各的 SOP，tdd-loop 一行不动。

## 1. 为什么做

现有 L1 executor 慢，不是模型写代码慢，是协议让它做了一堆不是任务本身的事。2026-09-07 gosvc 真跑 TASK-002 的执行者：10.8 分钟、33 回合、上下文 75K。

| 阶段 | 占比 | 干了什么 |
|---|---|---|
| digest 重算 | 11% | grep 插件源码找算法、写 node 脚本复现，manager 早已校验 |
| 读输入 | 7% | 读整份 tasks.json、grep 微设标题再切片、读上游 task 摘要反推 API |
| 思考 | 19% | 一次性规划 18 个测试 |
| 写码写测 | 36% | 含 GREEN 后 4 次重复回跑 |
| 写证据 | 27% | 4.8KB 摘要复述设计依据与验收映射，verifier 再读一遍 |

verifier 另起 50K 上下文重读全部输入并重跑测试，每 task 再加约 25%。

现有规程对「代码怎么写」只有「最小实现至 GREEN」五个字，没有复用、没有反过度设计。

另一个动机：各产线的测试方式都不一样（单测、RF、千流平台、L3/L4），cospowers 不该替他们做 L2。

## 2. 三条原则

1. 不过度设计。
2. 整套保持最轻。
3. 插件化：以后有更好的开发 agent 或测试方案，改配置即可接入。

## 3. 一句话

**coder 是一个 step，其余全是 step，pipeline 是一张按顺序排的表，表可以是空的。**

```
brief.md ──▶ coder ──▶ 文件变化（快照比对收）──▶ after steps 顺序跑 ──▶ report.json
   ▲                                                                    │
   └──────────── 有 step 没过就把失败揉进下一轮 brief，round+1 ◀───────────┘

所有 task 通过 ──▶ finally steps 跑一次 ──▶ 失败：造临时任务 FIX-n（writeScope = 并集）──▶ coder ──▶ after ──▶ 重跑 finally
```

三个列表、三个时机：`before` 每 task 一次（写测试、RED）；`after` 每 task 每轮（围栏、单测）；`finally` 整个 run 一次（部署、功能测试、平台、review）。判据一句：只做完这一个 task 它能跑通吗。能 → after，不能 → finally。

## 4. 概念

| 名 | 是什么 | 谁产 |
|---|---|---|
| task | decomposer 出的一条任务，格式沿用 tasks.json，字段不加不减 | 上游 |
| run | 一次对一份 tasks.json 的执行 | manager |
| round | 一个 task 的一次 coder + after steps | manager |
| brief | 本阶段交给 agent 的说明：task 阶段是 coder 唯一读的工单；finally 阶段是需求索引（需求来源、各 task 的 objective / acceptance、需求文档路径），给 review 这类 agent step 读 | manager 脚本 |
| step | 一个可执行文件或一个 agent prompt，吃 request 吐 report | 插件 |
| coder | 固定槽位的 step，职责是「读 brief，在 writeScope 内改文件」 | 内置默认，可换 |
| report | step 的输出，CTRF 外包一层 | step |

## 5. 契约

### 5.1 tasks.json
沿用现有 decomposer 输出：`id / objective / outputs / dependencies / acceptance / testRequirements / designRefs / writeScope`。不加 digest，不冻结。

### 5.2 brief.md（manager 生成，coder 只读它）
- 本 task 字段原文
- designRefs 锚点已解析成正文
- writeScope 及其相邻文件的**路径清单**（不做语言级符号提取，让 coder 自己读）
- 依赖 task 的改动文件清单（来自 git diff，不是谁写的话）
- 上一轮失败 step 的摘要：测试名 + 每条前 30 行日志；通过的 step 一行带过
- 修复任务：触发它的整体验收（finally）失败，每一轮都带，单独成节「整体验收失败」
- 本轮目标：`author-tests` 或 `implement`

### 5.3 request.json（manager → step）
```jsonc
{ "task": "TASK-002", "round": 2, "source": "<项目根>",
  "writeScope": [...], "changedFiles": [...], "artifactDir": "<日志落点>" }
```

### 5.4 report.json（step → manager）
外壳 + CTRF。CTRF 是开源测试报告标准，每条测试只要求 name/status/duration，go/pytest/jest/junit 都有现成 reporter 或转换器。
```jsonc
{ "step": "unit-tests", "pass": false, "async": false, "durationMs": 41000,
  "ctrf": { "results": { "tool": {"name":"go test"}, "summary": {...},
            "tests": [ { "name":"TestXxx", "status":"failed", "duration":12,
                         "filePath":"controller/quota_test.go", "line":42,
                         "message":"want 1.6 got 0", "trace":"..." } ] } } }
```
- 编译失败、环境问题：`status: "other"` + `extra.kind: "build" | "env"`，coder 要能区分。
- `async: true`：step 先写这个，驱动轮询等它写完，平台类一跑二十分钟不影响协议。
- 非测试类 step（围栏、lint、人工确认）也用同一形状，tests 里放检查项。

### 5.5 config（`.cospowers/tdd-slim.json`）
```jsonc
{
  "coder": { "kind": "agent", "prompt": "agents/coder.md", "roles": ["lazy", "tests"] },
  "before": [
    { "id": "author-tests", "kind": "agent", "prompt": "agents/coder.md", "role": "tests", "scope": "testPaths" },
    { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.sh", "expect": "fail" }
  ],
  "after": [
    { "id": "verify-scope", "kind": "command", "run": "steps/verify-scope.js" },
    { "id": "unit-tests",   "kind": "command", "run": "steps/unit-tests.sh", "timeout": 600 }
  ],
  "maxRounds": 3, "maxParallel": 3
}
```
- `kind` 只有两种：`command`（任何可执行文件）和 `agent`（一份 prompt 文件）。
- `before` 每个 task 跑一次，coder 动手前；`after` 每轮 coder 之后。
- `expect: "fail"` 给 RED 用：report pass=false 反而算这步成功。
- `exclusive: true`：全仓级命令独占一批。
- coder 换成 `{ "kind": "command", "run": "codex exec ..." }` 即换开发 agent。
- 配置来源沿用现有方式（IPD 模板同步 + 项目文件），暂不做分层合并，见 §12。

## 6. 几种产线形态

| 形态 | 配置 |
|---|---|
| 默认 TDD | 上面那份：写测试 → RED → coder → 围栏 → GREEN |
| 接自家平台 | `after` 换成自己的 step；或 `after` 留空，外面调 `tdd-slim fix --report r.json` |
| L3/L4 在外面 | 产线流水线跑完自己的测试，写一份 report，调 `fix` 跑一轮 coder |
| vibecoding | `before` `after` 都空，coder 写完即完 |
| 换开发 agent | 改 `coder` 一行 |

## 7. coder 规程与 roles

coder.md 固定核心四节，每节几句：
1. 读什么：brief、writeScope 相邻文件，读完再动手。
2. 怎么写：roles 插在这。
3. 怎么自检：brief 给的命令，跑通后格式化再跑一次，到此为止。
4. 怎么交付：不写摘要。改动由 git diff 收；有做不完的写 `blocked.md`，一行一条。

roles 放 `.cospowers/rules/7-tdd-slim/roles/*.md`，IPD 下发、项目可覆盖（沿用现有模板同步）。默认两份：
- `lazy.md`：ponytail 阶梯摘要。仓里有的就用；标准库能做的不写；不加只有一个实现的 interface、不为一个值加 config；能过 acceptance 的最短写法；不写没要求的注释文档。信任边界校验、防数据丢失的错误处理、安全、无障碍不砍。
- `tests.md`：按 testRequirements 写测试；编译型语言先落签名桩让测试能编译、跑起来断言失败；不引入 spec 没要求的测试框架。

约束：roles 总量给上限（建议 3K token），每条规则要能说出是为哪次事故加的，否则不加。

不引入通用 senior engineer 人设：鼓励抽象和模式，与 lazy 方向相反；TS 味；「通过 memory 协作」与只走文件的协议冲突。

## 8. 拓扑与并行

- manager `next` 按 dependencies 分层、同层按 `maxParallel` 出批，从 l1_task_manager 抄拓扑部分，不带 digest。
- 同批 task 的 writeScope 两两不交，有交集拆到下一批。并行 coder 共用一个工作树，这是唯一安全线。
- `exclusive` step 独占一批。
- 已知洞：编译型语言下 A 改包 X 时 B 编译会看到半成品。先不处理，见 §12。

## 9. 两个入口

| 入口 | 控制器 | 场景 |
|---|---|---|
| `skills/cos-tdd-slim/SKILL.md` | 模型，十来行：`next` → spawn coder → `run-steps` → `record`，循环 | 交互式会话 |
| `tdd-slim run` / `tdd-slim fix` | 纯 node 脚本，coder 为 `kind: command`（如 `csc -p` headless） | 产线、CI |

两个入口调同一批脚本。脚本控制器能成立的前提是 coder 可以是命令；这样并行就是并行起进程，过去控制器类事故（自己动手写 task、上下文触顶、spawn prompt 每次不同）从根上没有。

## 10. 目录

```
plugins/cospowers-tdd-slim/
  skills/cos-tdd-slim/SKILL.md
  agents/coder.md
  roles/lazy.md  roles/tests.md
  steps/verify-scope.js            coder 的改动清单：没改动判失败，writeScope 外的只记录（§24）
  steps/unit-tests.js              sh -c 跑项目声明的 tests.run，退出码定 pass，吐 CTRF
  scripts/manager.js               next / brief / run-steps / record / fix
  schemas/{brief,request,report,config}.schema.json
  config.default.json

<project>/.cospowers/tdd-slim/<run>/<task>/round-N/{brief.md, request.json, reports/<step>.json, blocked.md}
```

## 11. 不做的

PEV、fragment、proof、digest 冻结；LLM verifier（围栏是脚本，产线要 LLM 评审自己加 agent step）；语言级符号提取；每 task worktree；Cordis 式事件总线；工具级拦截（归 csc hooks）；执行摘要、验收映射；notes/progress 类跨 task 自由文本（百万行仓库里会生锈成噪音）。

## 12. 提案（暂不做，留档）

**配置分层按 id 合并。** 四层叠：插件默认 → IPD 下发 → 项目文件 → 命令行 patch。steps 数组按 id 合并，同 id 整条替换，`disabled: true` 删除，roles 按文件名覆盖。配 `tdd-slim config --dump` 打印生效结果。约五十行。现在沿用现有 IPD 同步 + 项目文件整体覆盖，等产线数量上来、改一条要抄整份成为痛点时再上。

**每 task 一个 worktree 作为可选 step。** 堵 §8 的编译半成品洞，代价是每 task 多一次 checkout 加最后合并。看 A/B 数据再定。

## 13. 验证

用 gosvc 场景，同一份 tasks.json，tdd-loop 对 tdd-slim，比：每 task 耗时、终态上下文、diff 行数、测试通过率、A/B 各跑 n 次。

分两步验：先只换 coder 规程和 roles（不动流程）看 diff 行数和复用情况；再换整条 pipeline 看耗时。

## 14. 参考

- DeepSeek Harness：seam = 接口 + 提供方 + 消费方；分层 patch 按 id 替换；`--dump-config`。https://github.com/deepseek-ai/deepseek-harness
- pi：四工具核心，扩展是丢进目录的单文件，自动发现。https://github.com/badlogic/pi-mono/tree/main/packages/coding-agent
- mini-swe-agent / Lita：百行循环，输出截头尾；脚手架收益随模型变强收敛。https://github.com/swe-agent/mini-swe-agent · https://arxiv.org/pdf/2509.25873
- Ralph loop：每 task 全新进程，状态只在文件。https://github.com/snarktank/ralph
- build-verify loop：验证是控制流的门不是 prompt 的一段；重试硬上限，超了老实写 blocker。https://regolo.ai/the-build-verify-loop-stop-your-ai-agent-from-claiming-victory-before-the-tests-pass/
- Harness engineering（OpenAI / Addy Osmani）：生成与评价分开；成功静默失败详述；规则每行可追溯到事故。https://openai.com/index/harness-engineering/ · https://addyosmani.com/blog/agent-harness-engineering/
- CTRF：https://ctrf.io/docs/full-schema
- ponytail：https://github.com/dietrichgebert/ponytail

## 15. 拷问后定稿的修正（2026-09-18）

以下几条覆盖上文对应段落：

- **不要求工作树干净。** manager 在 coder 前后各记一次快照（`git status --porcelain` 路径集合 + writeScope 内文件与已脏文件的 hash），差集即本轮改动。本地原有未提交改动两边一样，不算 coder 的。非 git 仓只能看 writeScope 内的文件，越界检测失效（已知边界）。
- **产物目录沿用阶段约定：`<docsRoot>/6-tdd-slim/output/<run>/`。** 不再用 `.cospowers/tdd-slim/`。`rules/` 对本插件只读，不生成 gate、checker 一类机器产物。
- **finally 列表**（§3 已补）。`finallyMaxRounds` 管修复轮数，与 task 级 `maxRounds` 分开计。
- **回环只回 coder。** after 失败进下一轮时 before（写测试、RED）不重跑；测试文件仍在 writeScope 内，round ≥ 2 的 coder 能改它，只靠 role 一句"不为通过改测试"拦着。更硬的做法（round ≥ 2 测试文件 hash 不得变）待定。
- **RED 不成立即技术失败。** before 里 `expect: fail` 的 step 在实现前就通过，说明新写的测试没测到东西，停下报人，不进 coder。没有可识别测试路径且任务没有 testRequirements 时跳过写测试与 RED（objective 模式走这条）；有 testRequirements 却没测试路径则技术失败并说明。
- **review 是 step 不是 role。** roles 拼进 coder prompt，让 coder 自评没有意义；review 放 `after` 或 `finally`，`kind: agent`、`readOnly: true`，manager 用快照强制只读。
- **没有 L1–L5 的层。** 默认流程对应现 L1；产线往 `after`/`finally` 加 step 对应 L2/L3；再往外的层走 `fix --report`。分工与 CI 触发是配置和流水线的事，不进代码。
- **两种无上游入口。** `init --objective "<需求>" [--scope]` 造单任务 run；`fix --project --report --scope` 没有 run 也能修一轮。
- **脚本入口**（`run`）要求 coder 为 `kind: command`，agent 类 step 需 `agentCommand`；并行 task 在脚本模式下暂按批内顺序执行（SKILL 模式由控制器并行 spawn）。

## 16. 五种形态实测后的修正（2026-09-18）

跑了默认 TDD、接平台、vibecoding、外部 fix、换 agent 五种形态（DeepSeek v4-flash 真跑）之后定下的：

1. **coder 没改任何文件且写了 blocked.md，立即判阻塞。** 再起下一轮只会重复同一份 blocked.md。来自"换 agent"场景：写测试轮把断言写矛盾，实现 coder 三轮不改测试，后两轮空转。
2. **`agentCommand`。** coder 换成命令之后，流水线里其它 agent 类 step（写测试、review）在脚本模式下也要有人起。`coder.run` 管 coder，`agentCommand` 管其余 agent step，占位 `{prompt} {input}`。不配则脚本模式碰到 agent step 报错。
3. **`readOnly` 保持显式打开。** 曾改成 after/finally 的 agent step 默认只读，退回：默认靠 prompt 约束，`readOnly: true` 才由 manager 用快照强制。
4. **RED 的三种结局。** 写完测试跑一次必须失败；全过了叫"RED 不成立"，说明测试没测到东西，技术失败停下报人。两个例外：task 没有 testRequirements 且探测不到测试路径 → 跳过写测试与 RED 直接进 coder（objective 模式走这条）；有 testRequirements 但 writeScope 没有测试路径 → 技术失败并提示补路径。
5. **配置防呆。** `expect: fail` 的 step 前面必须有一条 agent step，否则拒绝启动。
6. **第一轮 brief 带 RED 的失败清单。** 那就是实现 coder 要让通过的测试名单，标签写明"RED，预期失败"。
7. **快照多记已脏文件的 hash。** 本地已 modified 的文件被 coder 再改，git status 看不出区别；快照时把 git status 里已脏的文件一并记 hash，越界才查得到。非 git 仓只看 writeScope 内文件，verify-scope 会在报告里写一条"越界检测不可用"提示，不静默。
8. **run id 沿用 decompose 产物目录名。** 上游在 `5-task-decompose/output/<run>/`，slim 产物就在 `6-tdd-slim/output/<run>/`；无上游时用时间戳。

仍未决：写测试轮把测试写错时谁来修。现状是停下报人（blocked.md 带行号与原因）；备选是配置 `allowTestEdits: "blocked-only"`，第一轮写过 blocked.md 之后允许改测试，并在 verify-scope 报告里单列"改了测试文件"。

## 17. 评审修正（2026-09-19）

一轮独立评审给了 13 条，逐条核过，除"exclusive 未参与调度"属契约字段本来就不需要调度（step 串行执行）外全部成立并修掉：

- **after / finally 里的 agent step 走 `--agent-done` 会崩**（awaiting 一律按 before 取 step）。状态机改成 awaiting 记 phase 与 index，按阶段分派；补了 review 通过 / 不通过两条路径的测试。
- **并行 coder 互相污染快照。** 用 git worktree 隔离：`isolation: auto` 下 `maxParallel > 1` 且是 git 仓时，每个 task 在 `<worktreeRoot>/<run>/<task>` 的 detached worktree 里干活，创建后把主树未提交的改动同步进去，终态把 changedFiles 拷回主树并删 worktree。阻塞 / 技术失败也拷回，让人看得到落地了什么。finally 与 FIX 就地跑。仓库没有提交或不是 git 仓时退回就地并记 note。
- **自定义 docsRoot 时产物被当改动。** 快照的忽略前缀按 task root 相对 docsRoot 与 run 目录计算，不再写死 `.cospowers/`。
- **writeScope 里的 go.mod / Makefile 被拼成包目录。** 有扩展名的非 .go 文件跳过；无扩展名的看磁盘是不是文件。
- **RED 只看 pass=false。** expect fail 的 step 失败原因含 `env` 时归技术失败，不算 RED 成立。（`build` 也归技术失败的规则在 §20 撤销。）
- **锚点只匹配标题原文。** 改成与上游 `validate-plan.mjs` 同一规则：原文相等或 slug 相等（`#32-接口变更` 能命中 `## 3.2 接口变更`），不再做前缀匹配。
- **忽略 `repository`。** task 的工作根 = `resolve(projectRoot, repository)`，快照、step、brief 的源码部分都相对它；设计文档仍相对项目根。子仓同属一个 git 仓时 `git status` 路径按子目录重定基（macOS `/var` 软链先 realpath）。
- **runner 探测把有 tests/ 目录的 Go / Rust 仓判成 pytest。** 当时改了探测顺序；§20 把整张探测表删了，问题不再存在。
- **`git status -z` 按非 -z 格式解析。** rename / copy 的两段路径正确处理。
- **writeScope 为 `.` 时整仓 hash 写进 state.json。** 快照落到本轮目录的 `snapshot-pre-<step>.json`，不进 state；有 git 且范围是 `.` 时不整仓 hash，只对已脏文件记 hash，其余靠 git status 差集。忽略目录补了 vendor / .next / .cache / coverage。
- **`"run": ""` 抛堆栈。** 配置校验要求 run / prompt 非空。
- **SKILL 结束节没按 master 的要求明确"成功 / 失败"。** 最终回复首行固定为「成功」或「失败」；master 只给需求文档时改用 `--doc`。

## 18. 文档输入场景实测（2026-09-19）

同一份需求文档（配额审计日志，`--doc`），三条链路（DeepSeek v4-flash）：

| 链路 | 配置 | 结果 |
|---|---|---|
| A · master → SKILL，整仓可写，after 加只读 review，roles lazy+tests | 无 scope → 跳过写测试与 RED，coder 自己写测试 | 通过，2 轮：review 第一轮指出"需求 5 的测试没写"，第二轮补上后通过。4.5 分钟，5 个子代理 |
| C · 脚本模式 csc -p，显式 scope 含测试文件，roles lazy+tests | 完整 RED 链 | 通过，1 轮 |
| B · 同 C 但 roles 只有 tests（对照） | 完整 RED 链 | 技术失败：第一轮把 handler 写进范围外的新文件 `controller/audit.go` 被围栏拦下，且写测试轮的断言与文档矛盾；第二轮 coder 去 `grep -rl` 整个 home 目录找报错工具的源码，900s 超时 |

ponytail（lazy role）有没有起作用：两条带 lazy 的链路都把 handler 放进既有的 `controller/quota.go`、复用包内 `mu` 锁与 `writeJSON`/`dto`（A 的 review 逐条确认了这一点）；不带 lazy 的那条新建文件、没复用。实现行数 A 100 / C 119 / B 137，新增 struct 2 / 2 / 4。样本各 1 次，只能说方向一致，不能下结论。

由 B 加的规则：coder.md 「怎么交付」多两条——越界就挪进范围或删掉、不争辩；失败按字面处理，不找不读不改 tdd-slim 自己的脚本，不在项目外搜索。

## 19. 测试平台回环实测（2026-09-19，用一个 CI workflow 当平台）

平台 = 一个 CI workflow：构建 gosvc、起服务、跑 22 条 HTTP 用例（逐字断言错误信息），报告作为 artifact。平台 step 做四件事：把工作树推到分支 → 交 `async` 报告 → 后台轮询 CI → 下载 artifact 拉回 CTRF。

**接自家测试平台（finally 回环）**：文档 `docs/feature-audit-filter.md`（审计查询过滤）。coder 1 轮实现，101 条单测过；finally 推平台第一轮 20/22（挂在错误信息逐字、校验顺序两条），manager 造 FIX-001，brief 原样带两条失败，coder 修完推第二轮 22/22，run 通过。全程 6 分钟。

**产线在外面跑测试只调 fix**：产线往平台加一条文档没写的规则（kind 重复出现 → 400），自己推平台拿到 22/23 的报告，调 `fix --project --report --scope`，coder 加 4 行判断和 1 条单测，产线再推平台 23/23。回环由产线驱动，tdd-slim 只是"给报告、修一轮"的函数。

两种形态的差别只在谁驱动回环，step 协议、报告形状、coder 完全相同。

## 20. 去掉语言探测：tests 契约（2026-09-20）

起因：给 C 项目加"支持"（Makefile 探测 + Unity / ctest 输出解析 + `roles/c.md`）被否决。三样都是"遇到 C 解决 C"；而 `unit-tests.js` 里原有的那张探测表（go / node / pytest / maven / gradle / cargo）是同一类东西，只是先到先得。骨架不能偏袒任何语言，也不能靠往表里加行来"支持"下一个语言。

想清楚的一条：**框架不需要读懂测试结果，只需要转交。** coder 是模型，读原始输出比正则读得好。框架要的只是一个布尔值加证据。

契约（`tdd-slim.json` 顶层）：

```jsonc
"tests": { "run": "make test", "paths": ["tests/test_*.c"], "report": "ctrf:{artifactDir}/unit.json" }
```

- `run` 必填：项目自己的测试命令，`sh -c` 执行，cwd 是 task 工作根。占位符只有 `{testPaths}`（writeScope 里匹配 paths 的条目）和 `{artifactDir}`。
- `paths` 选填：测试文件的 glob（自带 20 行匹配器，不依赖 Node 版本）。有它才收窄写测试那步的可写范围、才判"这个 task 没测试可写"；缺省整个 writeScope。
- `report` 选填：只认 `ctrf:<文件>`。产线想给 coder 逐条用例才写，缺省用输出尾部 60 行 + 完整日志路径当证据。JUnit 是第一个候选格式，有产线要再加——加的是标准格式，不是语言。

判定与语言无关：pass = 退出码 0；RED = 退出码非 0，**编译失败也算 RED**（TDD 的第一个红本来就是编不过，coder 拿到编译错误照样推进；原来"build 归技术失败"只对 Go 生效，其它语言靠猜，删）；127 / 126 是 POSIX 定义的命令不存在 / 不可执行，记 env，归技术失败。

校验：配置里有 `expect: fail` 或 `scope: testPaths` 的 step 而没有 `tests.run`，init 直接拒绝并给示例行。

实测（2026-09-23，C 靶子 `c-ringbuf`，`make test` 带 `-Werror`，deepseek-v4-flash）：两条路径都跑通、各 1 轮、全程约 2 分钟。不落桩时 RED 的 trace 是 clang 的 `call to undeclared function`，coder 拿着它一轮写出声明与实现到 GREEN；落桩时 RED 在断言处失败，同样一轮到 GREEN。tdd-loop L1 在 C 上做不到这一步，因为它的 RED/GREEN 命令只取 decompose 的 testScope，拿不到就 kind=none 声明式记录，根本不编译。没有这类 step 的流水线（vibecoding、只 review）不需要声明。

删掉的：`detectRunner`、`TEST_PATH_RULES`、`isTestPath`、`goDirs`、`detectUnitCommand`、`parseGo`、GOFLAGS。语言支持从代码变成一份配置：IPD 给 Go 产线下发默认 tdd-slim.json 时带上 `tests` 那行，产线零感知。

代价：每个项目多一行 `tests`（零配置进项目跑不了单测 step）；Go 原先有逐条用例进 brief、按 task 收窄到包，现在与其它语言一样是输出尾部、默认整模块跑，大仓产线自己在 `run` 里用 `{testPaths}` 收窄；仓里本来有红测试时 RED 白成立，与从前的 maven / cargo 一样，产线在 author-tests 前放一条 `expect: pass` 的基线即可。


## 21. brief 上限、step 间读 report、断点续跑（2026-09-21，0.2.0）

一句话原则：**brief 是索引不是仓库，request 是账本不是管道，state 是断点不是日志。** 三处都是把已有形状贯彻到底，没有新概念。

- **brief 不会随需求或轮数无限长。** 设计节按锚点抽出来超过 200 行只给"第 a–b 行，自行阅读"；失败用例最多列 20 条，其余一行指向完整 report；RED 清单只列用例名不带 trace（失败原因全是"还没实现"）。brief 一直只带最近一轮，另外补上"上一轮改过的文件"和上一轮 coder 的 blocked.md 原文——之前这两样没给，round 2 的 coder 不知道 round 1 干了什么、卡在哪。
- **step 之间不转发，但账本写明。** request.json 多一个 `reports: { stepId: reportPath }`，是本阶段前面已出 report 的 step。要前一步的结果自己读，要给后一步留东西写 artifactDir。两个 agent 要来回商量的，那是一个 agent。
- **续跑三件事。** `advance --retry`：技术失败（超时、命令没起来、report 没写）由人判断能不能再来一次，cursor 本来没动，拨回 running 就从原 step 续，不重跑前面的，不多开一轮。`--doc` / `--objective` 的 run id 改成输入内容的哈希，同参数再 init 就是 `resumed`，不用记 statePath。worktree 默认从 tmp 挪到 `~/.cospowers/tdd-slim-wt`，tmp 被清等于丢活。另外每个 step 转换都落一次 state.json，一次 advance 里连跑多个 command step 中途被杀，下次从被杀那一步起。
- **技术失败自动重试一次（0.2.1）。** 超时、命令没起来、report 没写出来这类，manager 在同一 cursor 位置自动再跑一次，记进 notes；第二次还失败才 `technical_failed` 停下报人，人可 `--retry`。不分类原因（网络抖和真坏了第一次长一样），不做退避，次数写死 1。只读 step 越权改文件不算技术抖动，不重试。
- **明确不做的。** 不估 token、不分块、不做 brief schema；不加 step 间消息通道、不加 step 依赖声明；不分类错误、不做退避、重试次数不开配置。

改动量：lib.js 2 个常量 + 4 处，manager.js 6 处，request schema 多一个可选字段，测试 +4 条（32/32）。

## 22. 目录型 writeScope 的测试路径判定 + `tests` 自检命令（2026-09-24，0.2.3）

**修的 bug。** `testPathsOf` 原来只认"writeScope 条目是 glob 字面前缀的祖先"，于是 `server/**/*_test.go` 配得上 `server` 却配不上 `server/internal/handlers`，`**/*_test.go` 前缀为空更是配不上任何目录。后果是 author-tests 与 RED 静默跳过（09-22 costrict-web 三次 run）。改成：目录条目只要与 glob 字面前缀互为祖先就算——"可能有匹配的文件落在它下面"。目录与文件的区分看磁盘（调用处传 task 工作根），不存在的条目按最后一段有没有扩展名猜。文件仍然只认精确匹配。代价是过宽（`src/{a,b}/*.test.js` 会把 `src/c` 也算上），只影响写测试那步的可写范围，围栏还在。

**加的命令。** `manager.js tests --project <root>`：把 `tests` 契约在项目根真跑一次，走的就是 unit-tests step（同一份 request / report），输出每个 glob 匹配到几个文件、命令退出码、输出尾部；不建 run、不写 state。给首次接入用：SKILL 里放开一个口子，init 报缺契约时模型看 Makefile / package.json / go.mod / CI 拟一行、用户确认后只写 `tests` 字段、再用这条命令验。探测仍然不进代码——读项目的是模型，验证的是机器，与 §20 一致。

**没做的。** 流水线配置向导：流程就是默认那张表，要加 step 的照 step-guide 改 JSON，向导是没人要的实体。init 自动生成配置：那是探测表回魂。

## 23. 进度账本：控制器向用户播报（2026-09-29，0.4.0）

起因：SKILL 模式下主 agent 只在 `next` / `advance` 之间说话，而 `status` 是按终态交付语设计的——跑到一半只知道 "running, round 2"，不知道在哪一步、等了多久、上一轮怎么挂的。用户看着一个十几分钟的 run 什么都看不见。

取舍：**manager 给事实，模型组织语言。** 曾考虑 manager 预渲染一段进度文本让控制器原样转发，否掉——最后一句话本来就是模型说的，让它照抄是流水线思路；我们做的是 agent。边界留一条：模型只读 manager 的账本（`progress` / `plan`），不读 report、brief、日志、源码，那几条硬约束是有事故的（§18 B 链路），不因为要播报而放开。

加的：
- state 记时间：task `startedAt / endedAt`，round `startedAt`，每条 step 记录 `at`，awaiting 记 `since`，finally 同样，run 记 `finishedAt`。
- step 记录加 `outcome`：`passed / failed / red / red-not-established / skipped`。RED 那步 `pass=false` 是好事，布尔组合由 manager 翻译一次，不让模型解释；旧 state 没这个字段时从 `pass / ok / expectFail / skipped` 推回来。
- `next` 出的批记进 `state.batches`（同一批重复问不重复记），`batch.no` 就是第几波调度。
- `summary()` 从终态汇总变成当前账本：每个 task 多 `objective`（首行）、`dependencies`、`writeScope`、`phase / step`、`awaiting {step, kind, since, elapsedSec}`、`elapsedSec`、`before[]` 与 `lastRound {steps[], changedFiles, blockedPath, elapsedSec}`；run 级多 `counts`、`batch`、`remainingBatches`、`plannedBatches`（按现状模拟"每批都通过"往后排）、`elapsedSec`。`next` / `advance` 返回都带 `progress`；`init` 返回带 `plan {tasks[], batches[]}` 供画一次任务关系。
- SKILL §2.5：每个控制点播报，分两档——大推进（init、task 到终态、新一批、新一轮、finally）重画一张状态板（一 task 一行：符号 / id / 目标 / 依赖 / 轮数 / 当前 step / 等了多久 / 耗时 / 改了几个文件，底下一行「刚才」说这次发生了什么），小步一句话。硬要求只有三条——只说账本里的事实、id / 轮数 / step 名 / 耗时要出现、不评价代码不预测。第一版没给格式，deepseek-v4-flash 播出来的是逐条散句、不报耗时，用户说难读；给了示例板子之后（第二次真跑）每个大推进都重画，耗时、改了几个文件、RED 成立都在板上。

第一次用时转配置（同日）：`init` 遇到配置错误时返回 `kind: "config"` 和 `runMode`，口径与 tdd-init 相同：项目 `.cospowers/stage-config.json` 的 `autorun` 为 true 才是 autorun。interactive 下控制器直接用 Skill 调 `cos-tdd-slim-config`，带着报错原文；配完重新 `init`，还不行才报失败，每次 run 只转一次。autorun 下不代配，直接失败并告诉用户手动调用去配：配置 skill 要问用户，而 master 的 autorun 是在子代理里调入口 Skill 的，子代理没有提问工具。实测过一次，子代理转进配置 skill 后找了 4 分钟提问能力，最后什么也没写、报失败。
interactive 第一次真跑时配置 skill 做完（问三题、写配置、跑通测试命令）就结束了这一轮，没回到 tdd-slim 重新 init：Skill 是在同一段对话里加载的，配置 skill 的收尾是模型最后读到的指令。配置 skill 里「从 cos-tdd-slim 转过来」那条补上回程，写完结果那句不结束，回到 tdd-slim 用原参数再 init。

不做的：预渲染文本；实时刷新（子代理是前台 spawn，主 agent 被卡在 Agent 调用里，只能在控制点说话；要真实时另开终端看 `state.json`）；`--brief` 只带变化的 task（task 数上两位数再说）。

## 24. 参考范围、收口合并、检查文件保护（2026-10-16）

起因：AF 打样和 devenv 实测。writeScope 是 decompose 没看代码时的预测，拆解漏了共享文件（AF FIX-003 要改 CLI schema，六个 task 的范围都不含它），coder 按 coder.md 只能写 blocked.md，verify-scope 判越界，轮数一用完就死，人只能 `--add-scope .` 手改 state。范围放开以后，又要补两样东西：同批 task 改到同一个文件时不能互相覆盖；coder 能改到检查用的文件，要拦住。

### 24.1 writeScope 是参考范围

- coder 优先在里面改，任务需要就改范围外的。verify-scope 只记录（`scope-outside`），manager 记进 `outsideScope`；写测试那步在范围外补的签名桩也记（按 task 的 writeScope 算）。硬围栏守不住拆解的漏，只会把漏变成阻塞；记下来反而能数出 decompose 漏拆了多少。调度仍按声明范围错开，只为少撞车。不给硬范围开关，真要的项目自己写一条 step。
- 大小写不敏感的仓库（`core.ignorecase`）里，init 时把 writeScope 逐级 `readdir` 纠正成磁盘上的真实拼写。不纠正的话，快照和 git status 会给同一个文件两个名字，收口在基点里也找不到它。不用 realpath：它会顺带解析符号链接。
- 非 git 仓没有 status 可比，快照看整个工作根（记 `tree: true`），范围外的改动才记得到。

### 24.2 没有 worktree 就逐个跑

- isolation none、非 git 仓、仓库没有提交、有子仓时，task 逐个就地跑：并行同在主树里改，快照分不清谁改了什么，也没有合并点。原因算一次记进 `state.inPlace`。
- 就地执行时，`--extend`、`--retry`、`fix --extend` 和普通 advance 启动 task，碰上别的 task 还在跑就拒绝：它们都能绕过 next 的调度直接起 coder。
- 并行时 worktree 建不出来（`git worktree add` 或基点提交失败）按技术失败停，不退回就地；`maxParallel` 为 1 时才退回。
- task 在 worktree 里时 brief 开头写「工作目录」，路径一律拼成 worktree 下的绝对路径。子代理的当前目录是主项目，照相对路径写就写进了主树（devenv tdd-slim-parallel 实测：写测试的子代理把测试写进主树，worktree 里没有，RED 判不成立）。不做机械拦截：那要在主树另做快照，并行时又分不清归属。

### 24.3 收口：三方比较，撞上了换底

- develop 原来收口逐文件 `copyFileSync`，同批两个 task 改了同一个文件时，后收口的把先收口的整个盖掉，没有任何报错（devenv tdd-slim-scope-overlap 实测，`GroupDiscounts` 丢了）。现在建 worktree、同步完主树未提交的改动后做一次基点提交（detached HEAD，不进任何分支），收口时 base / 主树 / worktree 三方逐文件比：主树没动过就直接放回；动过就是撞上了。
- 三方按 git 存的样子比：`{ mode, blob id }`。磁盘上的文件「git 会存成什么」让 git 自己算：临时 index 上 `read-tree` 基点，`update-index --info-only`（不写对象，路径走 stdin），读 `ls-files -s`，和 `git status` 同一口径（以 CRLF 提交的不转，沿用 index 里的 mode）。不能直接比磁盘字节：Git for Windows 默认 `core.autocrlf=true`、`core.filemode=false`、`core.symlinks=false`，磁盘上是 CRLF、没有执行位、链接是普通文件，主树没动也和基点不一样，每个 task 都会判成撞上。也不用 `hash-object`：它不看 index，以 CRLF 提交的文件会被转成 LF。传给 git 的路径按个数和总长度分批（Windows 命令行 32K 字符上限）。
- task 通过了又撞上：不碰主树，换底重来。基于主树现状新建 worktree（`<task>~n`），把本任务的改动三方放进去，在那里开合并轮，不占轮数（上限 +1）：合得干净只重跑 after，有冲突标记或合不了就起 coder 收尾。合得干净不代表语义对，所以要重跑 after；跨 task 的回归靠 finally 的全量测试兜底。这样并行时主树只有收口一种写入，在一次 manager 调用里做完；合并 coder 和检查都在各自的 worktree 里，不会互相覆盖，别人的收口也不会混进只读 step 的改动清单。
- 没通过的 task 不开合并轮：合得干净的写进主树；有冲突的不往主树写冲突标记，本任务的版本另存在 `merge/<文件>.<task>`，续跑时 brief 的「合并」节带上。合并轮的 coder 没清掉冲突标记的文件也不往主树拷、另存（检查不一定覆盖到每个文件），原本通过的改判阻塞。
- 合并在 git 存的内容上做（`git merge-file`），写回用 `cat-file --filters` 按检出规则转回去（Windows 上转回 CRLF）。mode 按三方取；`core.filemode=false` 时 git 不管执行位，写回也不动它。一方删了、二进制、符号链接、有 `filter`（git-lfs 之类，git 存的是指针）或 `merge` 设成 unset / binary 的，不按文本合，另存。合并的输入一律落成普通文件：同名的另存件可能是链接，跟着链接写会改到别的文件。直拷和另存用磁盘字节：两边是同一台机器、同一份配置检出的，形态一致。
- `state.merges` 记每个 task 往主树写过哪些文件，用来算「和谁撞的」。合出来和主树上现有的一样就不写，也不记。

### 24.4 收口的落盘顺序，出错怎么办

- **收口做完才落盘 passed。** passed 一落盘，next 就不再排这个 task；进程死在收口里（用户按 Esc、关终端），改动会留在 worktree 里没人收，run 照样报 passed。所以收口完成前盘上保持 running、cursor 在 after 末尾，下次推进重新收口；已经写进主树的文件和本任务的版本一样，会被跳过。
- **先落盘，再删 worktree。** 收口不删用完的 worktree，交给调用方：定好状态（passed、改判阻塞、或开合并轮）、落盘之后再删。盘上记的 worktree 要么还在，要么已经换成新的，不会指着一个删掉的目录。进程死在两者之间，只会多留一个目录。进程死在写主树的中途时，已经写进去的文件不进 `state.merges`，只影响「和谁撞的」这条提示，改动本身不丢。
- **收口出错不留 passed。** 不管错是不是 git 报的（git 起不来、对象库或主树上的文件写不进），通过的 task 一律判技术失败、记 `settleRetry`，worktree 原样留着，只有 `--retry` 回到收口再试。换底时新 worktree 建不出来也走这条路。不带 `--retry` 的 advance 不动它：按「没通过」放回主树会删掉旧 worktree，retry 又从 after 末尾直接判通过、跳过合并轮。写到一半出错时，已经写进主树的文件先记进 `state.merges` 再往外抛，不然重试时它们会被跳过，再也补不进账本。
- **技术失败时合并过，retry 先开合并轮。** 技术失败的 task 收口时也合并（pendingMerge），停下那一步之前的检查都是在合并前的代码上跑的。`--retry` 和通过的 task 撞上时一样开合并轮：合得干净从 after 第一步重跑；本任务的版本只在另存文件里的，先起合并 coder 补回来。干净的合并轮一开出来就清掉 pendingMerge，记录留在那一轮的 `merge` 上；不清的话，之后 coder 技术失败再 retry，会又开一次合并轮把 coder 跳过去。

### 24.5 检查用的文件不许改

- 范围放开后，被门禁逼急的 agent 改 step 脚本或 tdd-slim.json 就能「通过」（MR !115 有过造假 RED）。子代理回来后，manager 比对项目根和工作根下的 `tdd-slim.json`、`rules/7-tdd-slim/**`（包括 `node_modules`：真有就是检查脚本的依赖），以及建 run 时读的那份配置，减去产物目录和 run 目录。改了就技术失败，不自动重试：这不是网络抖动，再跑一次只会再改一次。这一步的代码改动照常记下，worktree 收口不丢，人工恢复后 `--retry` 从下一步接着跑。
- `.cospowers/` 里别的文件不管：它们不影响这里的检查；脚本模式在 worktree 里起 csc 时，模板同步 hook 还会往里补文件。
- 产物根在 run 开始时定下，存进 `state.artifactRoots`，同一个 run 前后排除的目录保持一致。
- 脚本模式本地执行失败（非 0、超时、起不来）时，先比对检查文件，改了就按这一步正常返回处理（判篡改、停）。按技术失败自动重试的话，会重新记快照，把改过的检查文件当成新基线放过去。

### 24.6 升级兼容（下个版本删）

插件升级前建好、还在跑的 run 要能续上。这几处分支只为它们存在，下个版本删：

- 没有基点的旧 worktree（`placeWithoutBase`）：分不清主树上的改动是谁的，只拷声明范围内、别的 task 没写过的（旧合同下 writeScope 两两不交），其余另存、task 判阻塞，续跑时建有基点的新 worktree。不拿主树当旧基点，那会把运行期间别人的改动当成基线掩盖掉。
- 旧的非 git 快照没有 `tree` 标记：after 也只列 writeScope，口径一致。
- 旧快照里没有检查文件的 hash：这一步不比对。
- 旧 state 没有 `artifactRoots`：第一次用到时算一次存下。
- 旧布局的人工交接快照（阶段目录下的 `snapshot-post-<step>.json`）：按旧路径收。

## 25. 阻塞后续跑、修复任务每轮带整体验收失败（2026-10-16）

- **阻塞后在对话里续跑。** `advance --task <id> --extend N [--note]`、`advance --finally --extend N`：从当前轮起再给 N 轮（finally 卡在修复任务个数上就再允许起 N 个，直接拿上次的失败起，不重跑那个 step），轮号接续、旧轮产物不动，只改这个 run 的 state；`--note` 是用户原话，进之后每轮 brief 的「用户补充」。之前 blocked 没有回来的路，AF 产线为此手写脚本改 state.json（`--fix-max`、`--add-scope`），devenv 改前实测控制器去读 manager.js 源码、改配置重新 init，仍然 blocked。
- **修复任务每一轮都带「整体验收失败」。** 触发 FIX 的 finally 失败只记在它的 before 里，FIX 的 after 不跑 finally 的 step，第 2 轮起「上一轮结果」只剩 verify-scope、编译这些 after 的结果，coder 不知道要修什么（AF 实跑 FIX-002 / 003 / 005 第 2 轮 brief 只剩「本轮没有改动任何文件」）。它是修复任务的定义，和普通 task 的 objective 同一个地位，所以每一轮单独成节、排在「上一轮结果」前面；「上一轮结果」仍只带最近一轮，§21 的原则不变。FIX 第 1 轮没有上一轮，不再把触发失败重复写成「上一轮结果」。

## 26. 规则目录改名 `rules/7-tdd-slim`（2026-10-20）

- `.cospowers/rules/` 下别的阶段都带编号，tdd-slim 也带上，叫 `7-tdd-slim`，排在 `6-tdd-loop` 后面。编号只管排序，没有代码按它解析。产物目录 `<docsRoot>/6-tdd-slim/output/` 不动：在途 run 的 state 路径、模板同步写的 `.gitignore` 条目都指着它。
- 旧目录 `rules/tdd-slim/` 照样认，不迁移：已经接入的产线（AF）step 放在那里，IPD 也可能还没改模板。查找按文件逐个回退：`rules/7-tdd-slim/` → `rules/tdd-slim/` → 项目根 → 插件根，同名以新目录为准。按目录二选一的话，IPD 一旦下发 `7-tdd-slim/roles/`，产线放在旧目录里的 step 就找不到了。
- 带进 worktree、检查文件比对两处，新旧目录都算：只算新目录，coder 改旧目录里的 step 就查不出来。
