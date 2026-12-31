# cospowers-tdd-loop

面向 Claude Code 与 Codex 的多层 TDD 工作流。`cos-tdd-development` 启动时先检查项目是否已有 `cos-tdd-init` 的 canonical receipt；缺失时会先进入 `plan -> 确认 -> apply -> doctor` 初始化流程，再按冻结任务运行 L1（单元测试）与可选的 L2（功能测试）。所有晋级只消费结构化证据、PEV proof 和退出码。

## 用户入口

向用户开放以下 Skill：

| Skill | 用途 |
|---|---|
| `cos-tdd-init` | 首次初始化或更新项目级 TDD 配置；写入前必须展示确认清单 |
| `cos-tdd-development` | 唯一完整 TDD 执行入口；缺少初始化 receipt 时先执行 `cos-tdd-init` |
| `cos-code-review` | 代码规范与 SDL 检查、自动修复及覆盖率报告；默认增量扫描，可显式要求全量扫描，也是 L1/L2 默认 Finally |
| `cos-merge-branch` | 拉取当前分支并处理分支集成冲突 |
| `qianliu-tp` | 千流 TP 测试平台：按 ID / case_code 查用例、搜索用例、修改用例字段并写回 TP、查修改历史与执行进度（与 2.x 对话式用法一致，不进入自动流程） |

插件只向用户暴露以上五个 Skill。`code-lint-check`、`code-sdl-check`、`code-lint-fix`、`code-sdl-fix` 仅由 `cos-code-review` 编排；`auto-test` 仅由 TDD Execute dispatcher 调用；其他未列出的 controller、dispatcher、测试引擎及工具也都是内部 Skill。Claude Code 通过 `user-invocable: false` 隐藏内部 Skill；Codex 通过 `agents/openai.yaml` 的 `allow_implicit_invocation: false` 阻止隐式暴露，只允许上层 Skill 明确调用。

## 安装

### Claude Code

将本仓库根目录作为本地 marketplace 添加，安装 `cospowers-tdd-loop@cospowers`，然后新开会话确认只能看到上表中的五个公共 Skill。Claude 清单位于 `.claude-plugin/plugin.json`。

### Codex

仓库提供 `.agents/plugins/marketplace.json` 和插件内 `.codex-plugin/plugin.json`。使用绝对仓库路径添加本地 marketplace：

```sh
codex plugin marketplace add /absolute/path/to/cospowers-v3.0
codex plugin add cospowers-tdd-loop@cospowers-local
```

安装或更新后新开会话，使 Skill 元数据重新加载。

### 运行前提

- Node.js 与 POSIX shell 可用；
- 被开发项目目录可读写；
- 项目已有可执行的真实测试命令；
- 远程测试、部署、生产环境操作已经由调用方单独授权；
- 已有符合下述冻结任务合同的上游 `tasks.json`。

## 五分钟上手

### 1. 准备冻结任务

下面的完整示例假定项目内存在标题为“金额计算”的 `docs/order-design.md`：

```json
{
  "protocolVersion": "3.0",
  "immutable": true,
  "tasks": [
    {
      "id": "TASK-001",
      "objective": "实现订单金额计算",
      "outputs": [
        "src/order/calculate.ts",
        "tests/order/calculate.test.ts"
      ],
      "dependencies": [],
      "acceptance": ["正常、边界与异常输入均得到约定结果"],
      "testRequirements": ["先留下失败测试，再实现至测试通过"],
      "designRefs": ["docs/order-design.md#金额计算"],
      "writeScope": ["src/order", "tests/order"]
    }
  ]
}
```

冻结合同规则：

- 顶层必须是 `protocolVersion: "3.0"`、`immutable: true` 和非空 `tasks`。
- 每个任务必填 `id`、`objective`、非空 `outputs` 与 `dependencies`；`id` 必须严格匹配 `TASK-NNN`。
- `outputs` 和 `writeScope` 只能写不含绝对路径、反斜杠、`.`/`..` 段、通配符或模板表达式的具体项目相对路径。每个 output 精确路径只能由一个任务拥有；存在 `writeScope` 时必须覆盖该任务的全部 outputs。
- `dependencies` 必须引用已存在的任务，不能自依赖、成环或同时声明可由另一直接依赖传递得到的冗余依赖；同一拓扑层可以并行，不同层按依赖顺序执行。
- `acceptance`、`testRequirements`、`writeScope` 是可选字段，但一旦出现就必须是非空、无重复的字符串数组；`designRefs` 允许省略或显式为空数组 `[]`（request-driven 任务固定为 `[]`），提供非空项时同样必须是无重复字符串。`designRefs` 接受项目相对的 `.md`、`.yaml` 或 `.yml` 文件路径，可带非空 fragment；初始化只检查目标是存在且非空的普通文件，不读取或校验文档内容。

初始化、doctor、工作流启动及活动 action/finally 消费结果时都会重新校验同一冻结副本。任务文件内容变化会使 `planDigest` 或运行期 `tasksDigest` 失效，不会被静默接受。

### 2. 初始化项目

在项目工作空间调用：

```text
请使用 cospowers-tdd-loop:cos-tdd-init 初始化当前项目。

tasks: /absolute/path/to/tasks.json
```

Skill 使用 `plan → 明确确认 → apply` 两阶段流程：`plan` 只检测、不写文件；必须通过 `--tasks` 显式指定上游冻结任务文件，不扫描或猜测路径。规划参数或输入任务发生变化时，旧的 `planDigest` 会失效，必须重新规划。选中 L1 时，`plan` 还会按项目的 L1 runner 与每个 task 的 `writeScope` 派生逐 task 单测命令（`testScopes`，见「L1 如何消费冻结任务」），随冻结副本一起写入；派生结果变化同样让 `planDigest` 失效。不传 `--levels` 时默认选择 `L1`（单元测试）；`L2`（功能测试，覆盖组件/子系统/系统测试）可与 `L1` 独立选择：`--levels L1,L2` 为完整 TDD 流程，`--levels L2` 仅跑功能测试（要求基线源码已实现，跳过单元 TDD）。首次执行时先询问是否需要功能测试；选中 L2 后 `test-L2`（功能测试执行）**必填**（auto-test 或自定义），`pre-L2`（环境部署）/`post-L2`（失败分析）**可选**（询问但可留空，留空则运行时跳过），多个 skill 用逗号分隔（如 `my-a,my-b`）；不要自行调研或推荐候选 skill。选中 L1 时还会问 L1 测试命令：用自动探测的默认命令，或者自己填（如 `go test -gcflags "all=-N -l" -timeout 300s ./internal/core/...`）。选默认时带 `--refresh-checkers`，自己填时带 `--checker-command 'L1=<命令>'`，两者都会让已有的 `unit-tests.sh` 按本次命令重写，gate 的 `required` 也跟着对齐（以前 init 生成、这次不用的 checker 移出，你自加的保留）；不带时已有脚本和 gate 保留。同一 run 再次执行（该 run 已有 `init-result.json`）直接复用本地配置与 `.cospowers/rules/6-tdd-loop/`，不再询问；要换测试命令就跟 Skill 说，它会重新问。它必须请你确认：

- 运行哪些 Level；
- 每个 Level 的 Checker 实际执行什么测试命令；
- 自动检测结果是否可信，特别是标记为 `confidence=low` 的回退命令；
- testing 级别的技能分配（`skills-<Lx>`）；
- 冻结 tasks.json 的路径；
- 将写入 Checker 脚本的测试命令（`checker-reminder-<Lx>`，位于 `.cospowers/rules/6-tdd-loop/checkers/verifiers/<checker>.sh`；要换命令请重新 init，不要手改脚本）；
- 是否覆盖已有项目配置。

需要直接排查初始化时，可运行底层规划命令；正常使用仍建议从 `cos-tdd-init` 入口调用：

```sh
node <plugin-root>/skills/cos-tdd-init/scripts/init_project.js plan \
  --project /absolute/path/to/project \
  --workflow-run-id order-feature-20260808-01 \
  --levels L1,L2 \
  --tasks /absolute/path/to/tasks.json \
  --pre-L2 my-plugin:deploy-functional-env \
  --test-L2 my-plugin:run-functional-tests \
  --post-L2 my-plugin:analyze-functional-gap \
  --checker-command 'L1=npm run test:unit' \
  --checker-command 'L2=npm run test:functional'
```

同一 Level 可以声明多个 checker（C++ + Go 混合工程各跑各的，失败结果分开）：`--checker-command 'L1:unit-tests-go=go test ./...' --checker-command 'L1:unit-tests-cpp=ctest --test-dir build'`。每个 checker 生成自己的 `<name>.sh` 与 fragment，`gate.required` 列全、全部通过才过该 Level。

只有确认同一份规划后才可使用 `apply --confirm <planDigest>`，并且必须重复传入与 `plan` 完全相同的规划参数；检测到 `existingOutputs` 时，还需要用户明确同意覆盖并增加 `--force`。不要手改规划 JSON 绕过摘要校验。

确认后才会生成运行配置与产物。`stageRoot` 由 `node <plugin-root>/scripts/tdd_paths.js --project-root <projectRoot>` 返回，等于 `<docsRoot>/6-tdd-loop`。`docsRoot` 基座默认 `.cospowers`（可配 `paths.docsRoot`），`stageRoot` 由解析器返回，默认 `<docsRoot基座>/<feature?>/docs/6-tdd-loop`。规则和连接配置不随产物根移动：

```text
<projectRoot>/.cospowers/
├── tdd-loop-config.json               # 冻结工作流配置
└── rules/6-tdd-loop/                  # 冻结规则资产
    ├── gates/<Lx>/gate.json
    ├── checkers/verifiers/<checker>.sh
    └── auto-test/config.yaml          # 用户提供的测试连接配置（需要时）

<stageRoot>/                          # TDD Loop 运行时文件根
    ├── input/                         # 每运行一个子目录，与 output/ 一一对应
    │   └── <encoded-workflowRunId>/
    │       └── tasks.json             # 本运行冻结任务（每次 init 独立，不互相覆盖）
    ├── auto-test/tasks/<task_dir>/    # 独立测试证据；PEV 证据写本轮 artifactRoot
    └── output/
        ├── checker-logs/<checker>.log
        ├── code-review/{report,coverage}.md
        └── <encoded-workflowRunId>/   # 单次 workflow 全部运行产物
            └── init-result.json       # 本运行 init locator 登记
```

生成的 Checker 只执行用户确认过的命令。测试 stdout/stderr 写到项目级 checker 日志；命令退出码决定 fragment 的 `pass`。初始化过程本身不执行测试、构建、部署或远程操作。

插件 `stages/verifiers/` 中随附的 `*-example.sh` 仅用于说明 Checker 合同；实际项目必须按项目测试命令和验收标准自行修改或替换，并不要把示例实现当作真实质量结论。

初始化会在写入项目前校验 tasks.json；路径未显式提供或任务合同不合法时直接失败，不生成新的初始化产物。L1 固定本地 coding，不接受 framework/testConfig；L2 默认派发 testing，其执行 skill 由 `extensions.test-L2` 决定（选中 L2 时由用户显式配置），init 不生成 `testConfig`、不要求 TP Token。`apply` 还会确认任务源文件仍存在、内容摘要未变化，然后原样冻结复制到项目 `<stageRoot>/input/<encoded-workflowRunId>/`。

选中 L2 时，若用户自定义的测试 skill 需要框架/凭据（如 `auto-test`），由用户按该 skill 要求自行补齐，init 不代为生成或询问。预检覆盖本地 Checker 可用性与权限，不创建测试任务、不运行用例、不拉取仓库。L1 仅预检本地 Checker。

### 3. 一次性预检

```sh
node <plugin-root>/scripts/doctor.js --project /absolute/path/to/project
```

在插件开发目录中也可使用 `npm run doctor -- --project /absolute/path/to/project`。

doctor 只读取 `<stageRoot>/output/<encoded-workflowRunId>/init-result.json` 登记的 `config`、冻结 `tasks` 和 `testConfig`；不接受插件默认配置或任意替代路径。校验时通过 `--workflow-run-id <id>` 指定要检查的运行；缺省时跳过 receipt/tasks 绑定，仅检查配置契约与 Checker。

doctor 一次检查：

- Claude Code/Codex 插件清单和公共入口是否存在；
- 项目读写权限；
- tasks 冻结、完整字段/路径合同、设计引用、产物所有权与依赖拓扑；
- 工作流配置；
- 每层 gate 与 `max_rounds`；
- required Checker 是否能从 `checkerRoots` 唯一解析、可读且 shell 语法正确；
- testing Level 的 test-Lx 可用性（未配置时提示回退 auto-test）与存在时的 framework 合法性；
- sourceIdentity 是否需要覆盖 dirty/untracked 内容。

退出码 0 且 JSON 中 `ok=true` 才表示可以开始工作流。doctor 不运行 Checker，因此不会意外触发测试或远程动作。

### 4. 执行 TDD

为当前源码快照生成能覆盖真实内容的 `sourceIdentity`，不要只使用分支名。然后调用：

```text
请使用 cospowers-tdd-loop:cos-tdd-development 执行 TDD 开发流程。

projectRoot: /absolute/path/to/project
workflowRunId: order-feature-20260808-01
sourceIdentity: sha256:<content-or-tree-digest>
upstreamTasks: /absolute/path/to/tasks.json  # 仅在项目尚未初始化时提供
```

入口首先检查 canonical `init-result.json`。若不存在，入口会要求显式的上游 `tasks.json` 路径并先执行 `cos-tdd-init` 的 `plan → 一次确认 → apply → 缺失参数补齐 → doctor`；缺少任务路径时不会扫描或猜测。初始化未确认、`apply` 失败或 doctor 非 0 时不会创建 workflow state。已有 receipt 的每次 workflow 启动也会先运行 doctor，再定位项目级配置、tasks 和 testConfig。运行产物全部写入 `<stageRoot>/output/<encoded-workflowRunId>/`；其中 `init-result.json`（canonical locator）、`state.json`、`environment-proof.json`、`final-result.json`、`final-report.md` 及 Manager 派发的 action envelope/result 都使用该根下的 canonical 路径，不接受调用方替换。

最终以该目录的 `final-result.json` 为准。Manager 使用百分号编码把 workflowRunId 映射为无歧义的单个目录名，普通字母、数字和连字符保持不变。只有 `status=completed` 且所有选中 Level 都有有效 promotion/proof 才算成功。

## 无人值守（autorun）

`cos-tdd-init` 与 `cos-tdd-development` 都在加载时执行插件根 `scripts/read-autorun-override.mjs`（3.3.6 起只此一份，与 `level_manager.js` 等同目录），读取项目 `.cospowers/stage-config.json` 的 `autorun` 字段决定运行模式：字段缺失或 `false` 为 `interactive`（行为与之前完全一致）；`true` 为 `autorun`，原本要问用户的点改由脚本输出代理；配置不是合法 JSON、根不是对象、`autorun` 不是布尔值时 Skill 返回 `blocked`，不默认 interactive。脚本每个分支都输出 `<RUN_MODE_ROOT>`（realpath），Skill 用它与项目根比对，不一致同样 `blocked`。注入结果已存在时 Skill 不重跑脚本；只有宿主没有注出结果时才按 SKILL 写死的插件根路径显式跑一次，找不到文件即 `run-mode-unavailable`，不猜别的路径。

### 运行绑定的代理规则

autorun 下没有显式 `workflowRunId` / `upstreamTasks` 时，由只读脚本 `scripts/resolve_workflow_run.js` 从磁盘确定性解析，优先级固定为 **显式输入 > 绑定键一致的在途运行 > 最新已发布上游 > blocked**：

```sh
node <plugin-root>/scripts/resolve_workflow_run.js --project /absolute/path/to/project --intent new            # cos-tdd-init
node <plugin-root>/scripts/resolve_workflow_run.js --project /absolute/path/to/project --intent resume-or-new  # cos-tdd-development
```

- 调用方给的 runId / tasks 只验证，不被扫描结果替换；二者必须成对，只给其一且与 resolver 结果不一致 → `explicit-run-mismatch`；解析出的 (projectRoot, runId, upstreamTasks) 一次解析、固定传递，`cos-tdd-development` 传给 `cos-tdd-init` 后 init 不重新选。
- 在途运行 = `<stageRoot>/output/*/state.json` 顶层 `status=running`。`resume-or-new` 下恰好一个且其绑定键（receipt 的 `tasksSource` realpath 或冻结 tasks 的 digest）与最新有效上游一致 → 恢复它（`bound-inflight`）；上游已归档 → `bound-inflight-no-upstream`；不一致 → `inflight-upstream-mismatch`；多于一个 → `ambiguous-inflight`。终态（`waiting_user` / `technical_failed` / `aborted` / `completed`）不参与自动选择。
- 最新上游 = `docs/5-task-decompose/output/<runId>/tasks.json` 中能通过 `validate_tasks` 的候选（`5-task-decompose` 是 task-decompose 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.task-decompose.outdir` 配了 outdir，取配置值；未配则用默认 `5-task-decompose`），按 mtime 降序、平局按 runId codepoint 字典序降序（两位补零命名下等于数值序，`NN ≥ 100` 不再等价）。比可用候选更新的损坏候选 → `newer-candidate-corrupt`（在途运行已与最新有效候选绑定时不阻塞，只记 warning `newer-candidate-corrupt-ignored`）；`tasks.json` 经 realpath 落在项目根之外 → 视为无效并记 `upstream-outside-project`；零候选 → `no-upstream-tasks`。新建时 `workflowRunId` 取该 decompose runId（`upstream-latest`）；它已按绑定键初始化过则复用该 receipt 的 runId（`upstream-latest-initialized`），目录同名但绑定键不符 → `receipt-binding-mismatch`；路径绑定命中但上游内容已变 → `receipt-upstream-drift`（仅内容变化而绑定仍成立时记 warning `upstream-content-drift`）；命中的 receipt 其 run 已是终态 → `bound-run-terminal`。
- stdout 恒为单个 JSON（`config`、`upstream[]`、`inflight[]`、`terminal[]`、`initialized[]`、`recommended|null`、`blocked|null`、`warnings[]`）；退出码 0 成功 / 2 参数错误 / 3 读取或合同错误 / 4 业务阻塞。`config.valid=false`（`tdd-loop-config.json` 损坏）时 Skill 返回 `blocked`（`config-corrupt`），不丢弃自定义重建。
- `sourceIdentity` 缺失时用 `skills/cos-code-review/scripts/source_identity.js <root>` 的输出。

### Level 与确认

- Level 来源：显式 `--levels` / `--*-Lx` > 继承有效的 `.cospowers/tdd-loop-config.json`（含 L2 配置，不加覆盖参数）> 协议缺省 `L1`。**新项目 autorun 只到 L1**：不为新项目发明 L2 技能名、框架或凭据；需要 L2 的项目先交互式 init 一次，之后 autorun 继承。
- 真正 apply 时 receipt 写 `confirmation: { by: "autorun", at, source, reason, levelsFrom }`（`source` 为本次冻结的上游 tasks realpath，`reason` 为 resolver 的 reason，调用方显式给出三元组且未经 resolver 时为 `caller-explicit`；`levelsFrom` ∈ `explicit|inherited|default`）；交互式 apply 写 `{ by: "user", at }`。`confirmation` 不进入 `planDigest`。apply 命令在 `--confirm <planDigest>` 之外追加 `--confirmed-by autorun --autorun-source <tasks> --levels-from <来源> --resolve-reason <reason>`。
- 复用不留痕：固定 runId 已有合法 receipt 且无显式变更时只跑 doctor，不调 apply，原 receipt 的字节、mtime 与 `confirmation` 不变；receipt 存在但不合法 → `blocked`（`invalid-receipt`），不覆盖。交付语必须写明本次是「新 apply（confirmation.by=autorun）」还是「autorun 复用既有 receipt，未产生新的 apply 确认」。

### 授权边界

autorun 只代理用户交互：不替代宿主权限，不放松 doctor / validate_tasks / level_manager 的质量门，不授权 `--force`，不授权自动 resume / abort，不允许绕过 `waiting_user`、`technical_failed`、`stop`。这些状态下保留现场、返回状态与恢复条件，等用户明确指令。

## 项目配置

项目级 `.cospowers/tdd-loop-config.json` 的核心形状：

```json
{
  "protocolVersion": "3.0",
  "levels": ["L1", "L2"],
  "maxTotalRounds": 6,
  "stagnationLimit": 2,
  "checkerRoots": [
    ".cospowers/rules/6-tdd-loop/checkers"
  ],
  "extensions": {
    "pre-L1": null,
    "post-L1": null,
    "finally-L1": null,
    "pre-L2": "my-plugin:deploy-functional-env",
    "test-L2": "my-plugin:run-functional-tests",
    "post-L2": "my-plugin:analyze-functional-gap",
    "finally-L2": "cospowers-tdd-loop:cos-code-review"
  },
  "levelInputs": {
    "L1": {
      "gate": ".cospowers/rules/6-tdd-loop/gates/L1/gate.json",
      "execute": {
        "initialTaskType": "coding",
        "retryTaskType": "coding"
      }
    },
    "L2": {
      "gate": ".cospowers/rules/6-tdd-loop/gates/L2/gate.json",
      "execute": {
        "initialTaskType": "testing",
        "retryTaskType": "coding"
      }
    }
  }
}
```

规则：

- `checkerRoots` 必须是非空路径数组。项目资产使用 `.cospowers/` 开头的项目相对路径（也接受绝对路径）；解析不到任一 required Checker 时，Level Manager 在 init 阶段立即拒绝启动。
- `gate.required` 必须非空，`gate.max_rounds` 必须为正整数。
- `initialTaskType` 和 `retryTaskType` 只能是 `coding` 或 `testing`。
- L1 固定本地 coding，不声明 `framework` 和 `testConfig`；L2 默认可派发 testing，其执行 skill 由 `extensions.test-L2` 决定（未配置回退 `auto-test`），`framework`/`testConfig` 为可选、存在时才写入 Execute context，不依赖 cwd 猜测。
- 工作流只读取 canonical `init-result.json` 登记的 `config`、`tasks` 和 `testConfig`（可为 null）；`config` 固定为 `<projectRoot>/.cospowers/tdd-loop-config.json`，冻结 `tasks` 位于 `<stageRoot>/input/<encoded-workflowRunId>/tasks.json`、`init-result.json` 位于 `<stageRoot>/output/<encoded-workflowRunId>/init-result.json`（每运行各一个子目录，`input` 与 `output` 一一对应），gate/Checker 位于 `.cospowers/rules/6-tdd-loop/`；测试连接配置（如 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml`）仅当测试 skill 需要时存在，不得改用插件模板或任意替代文件。
- 配置和 Checker 会参与 identity 摘要；运行中修改会 fail-closed，resume 时会触发 stale 计算。
- 再次执行（已存在 `.cospowers/tdd-loop-config.json`）时，无参数直接复用本地配置与 `.cospowers/rules/6-tdd-loop/`（plan 返回 `reuse`，apply 为幂等 no-op），不询问配置；任何变更需显式传 `--levels` / 技能 / `--checker-command` / `--refresh-checkers` / `--force`。L1 冻结副本缺 `testScopes`（3.3.3 及更早生成）时不走 `reuse`，要带 `--tasks` 重新 plan/apply。显式重新初始化时，不带 `--force` 采用字段级合并：保留用户自定义的 `extensions`、`maxTotalRounds`、`stagnationLimit`、`resourceLimits`，重新生成 `levels`、`checkerRoots`、`levelInputs` 等机器字段；传了技能覆盖时 `extensions` 按钩子合并（既有钩子保留、新技能生效、新加 Level 钩子兜底默认值）。`--force` 才丢弃自定义完全重建。

插件自带 `config/tdd-development.json` 仅用于契约测试和模板参考，不能作为真实工作流输入。真实项目必须使用 `cos-tdd-init` 生成并登记的项目级配置。

## 自定义扩展 Skill

支持 `pre/post/finally × L1` 与 `pre/test/post/finally × L2` 共 7 个挂载点，每处绑定一个或多个 canonical Skill 名称（`test-L1` 隐藏且不可配置）：

```json
{
  "extensions": {
    "pre-L2": "my-plugin:prepare-component-env",
    "post-L2": "my-plugin:analyze-component-gap",
    "finally-L2": "my-plugin:cleanup-component-env"
  }
}
```

- Skill 名只允许小写字母、数字、冒号和连字符；不要使用大写、下划线或斜杠。
- Pre 每轮执行，只准备环境，不修改源码。
- Post 仅在 RETRY 后执行；按 `schemas/post-result.schema.json` 返回 analysis（**只做失败分析**），不再返回/依赖下一轮 `coding/testing`——下一轮类型由该 Level 的 executePolicy 推导，不修改源码。
- Finally 仅在 Level PASS 后执行；允许清理或修复，但必须按 `schemas/finally-result.schema.json` 返回 sourceIdentity 转换。
- `cos-tdd-init` 默认把 Finally 设为公共 Skill `cospowers-tdd-loop:cos-code-review`；选中 L2 时 `finally-L1` 为空，代码评审收口到 `finally-L2`，仅 L1 时 `finally-L1` 保持默认。它默认只扫描当前工作区修改的源码、测试和相关配置，用户明确要求时才全仓扫描。所有 Finally 都覆盖写同一项目级目录 `<stageRoot>/output/code-review/`，用户只需查看 `report.md` 和 `coverage.md`；若修改源码，必须在 receipt 中返回新的 `sourceIdentity`。
- Post/Finally 失败或需要用户时使用结构化 `waiting_user`/`technical_failed` 结果；Pre 当前只在成功后调用完成命令，失败时必须停止并报告 active action，不得伪造成功继续。

## 执行架构

```text
cos-tdd-init -> project config/gates/checkers -> doctor
                                                |
frozen tasks.json -> cos-tdd-development --------+
                    ├─ Level Manager
                    ├─ Execute(coding)  -> cos-tdd-coding
                    ├─ Execute(testing) -> test-Lx skills (默认 auto-test -> one engine, one run)
                    ├─ Evidence         -> frozen project Checker manifest
                    ├─ PEV verdict      -> promotion / retry / interruption
                    └─ Finally(PASS)    -> cos-code-review -> identity transition
```

每个 Level round 固定执行 `Pre-Lx → Execute → Evidence → verdict`。只有 RETRY 才执行 Post；PASS 后可执行一次 Finally。默认 Finally 可能修复代码，但不会撤销已经取得的 promotion；它未完成时会阻止下一 Level。

L2 的 round 是 **gate 单元**：每个 attempt 第一轮恒为纯 testing 首测（validateConfig 强制 `initialTaskType=testing`）；首测红 → RETRY 后每个轮次都是 coding+testing 修复轮（round 只 +1，coding 修复与 terminal testing 合在同一 round，`execute.plan=[{type:'coding'}]`），PASS 只来自绿 testing 步的 execute-brief（默认 brief 型 `functional-tests.sh`，不再有独立 coding round / 交替收敛；默认 `gate.max_rounds=3` ⇒ 首测 + 至多 2 次自动修复，`retryTaskType=testing` 表示只重测不改码）。兄弟 passed Level 的 source 差异走 **gate-first 惰性仲裁**：level-manager 在收口边界先跑其自己的冻结聚合 gate（`run_sibling_gate.js`，L1→`unit-tests.sh`），通过则保留其 promotion、只刷 accepted source、不重跑；失败 / 无可运行 gate / 技术失败才 reset stale 重跑（fail-closed）。测试失败是一次有效的 Execute 结果，不等于技术失败，也不直接决定 Level PASS。

### L1 如何消费冻结任务

L1 action 固定携带 canonical tasks/source 路径、全局 `tasksDigest` 和当前 `taskDigest`，下游不得从 cwd 猜测源码或替换任务定义。每个 task 的 Execute 按 `testRequirements` 形成 RED 证据，以 `acceptance` 判断目标行为，以 `designRefs` 为设计依据，并把修改限制在已声明的 `writeScope` 内、生成全部 `outputs`；字段缺失时不会自行臆造约束。

每个 task 的单测命令由 `cos-tdd-init` 冻结成数据，Execute / Verify 只消费，不再从提示词里现场推导。init 按项目的 L1 runner 与每个 task 的 `writeScope` 派生 `testScopes`，追加到冻结副本 `input/<encoded-workflowRunId>/tasks.json` 顶层（上游 tasks.json 不动；派生结果进 `planDigest`，冻结后随 `tasksDigest` 链一起防漂移）。`l1_task_manager.js init` 校验这块数据后，把每个 task 的 `testScope` 放进 task envelope。三档语义：

- `scoped`：runner 支持按路径选测试，且 `writeScope` 里有测试路径。init 生成 `argv`（如 `["go","test","./internal/quota/..."]`），Execute 的 RED/GREEN 与 Verify 都逐项 spawn 这条命令（不经 shell），退出码非 0 为红、0 为绿，与现行 Go 判据一致。RED 的失败必须来自本 task 按 `testRequirements` 新写、位于 `testScope.testPaths` 内的测试。
- `project`：runner 没有可靠的「路径 → 精确选择」映射（maven / gradle / cargo / 其它 node 脚本 / 用户 `--checker-command` 覆盖）。RED/GREEN 与 Verify 都执行 envelope `checkers` 里冻结的 `unit-tests.sh`（项目级全量命令；同 Level 声明了多个 checker 时逐个执行，RED 看任一单测 checker 红、GREEN 要全绿），判据是 stdout JSON 的 `pass`；manager 的 `next` 让这类 task **单独成批**，不与任何 task 并行，fragment 明写 `scope=project: … not attributable to a single task`。它只保证独占批，不保证可归属。
- `none`：没有 `testRequirements` 也没有测试路径。不跑命令，RED/GREEN 与 Verify 都写声明式证据并原文引用 `testScope.reason`。现行 decompose 合同要求 `testRequirements` 必填，正常产物没有这档，只服务手工或旧 tasks。

`noRun:true` 优先于三档，照旧只写声明式证据。对 `testScope.checker` 这一个 fragment，声明式 `pass:true` 只允许来自冻结的 `noRun` 或冻结的 `kind=none`。

独立 Verify 对 `testScope.checker` 按上面三档独立取证（`gate.required` 里其它 checker 按各自 kind 照旧），同时确认 outputs 已产生、changed-files 未越过已存在的 `writeScope`，并核对报告逐项覆盖 acceptance 与 testRequirements，任一不满足 fragment 必须 `pass:false`。所有 task PASS 后，`result` 再执行一次冻结的 L1 verifier 作为聚合 gate，通过后才合成 L1 级 PASS proof；`result` 摘要按档位计数（`per-task gates: scoped=N project=M none=K; aggregate gate: executed-pass | skipped-noRun`）。

#### runner 支持表

runner 沿用 init 的 L1 命令探测顺序（`package.json` → pytest → `go.mod` → `Cargo.toml` → `pom.xml` → gradle，先命中的算；混合仓库与现行 L1 命令探测同一归类），显式 `--checker-command 'L1=…'` 覆盖时为 `custom`。测试路径按 `writeScope` 条目的路径段判定，不看文件是否存在：

| runner | 判定 | 档位 | `writeScope` 里算测试路径的条目 | scoped `argv` |
|---|---|---|---|---|
| go | `go.mod` | scoped | `.go` 文件 → 所在目录 | `go test ./<dir>/...`（去重去嵌套；仅根目录时 `go test ./`） |
| node-test | `package.json` 脚本首 token 为 `node --test` | scoped | 文件名含 `.test.`；目录任一路径段为 `test` / `tests` | `node --test <paths>` |
| jest | 脚本首 token 为 `jest` | scoped | 文件名含 `.test.` / `.spec.` | `<pm run script> -- --runTestsByPath <files>` |
| vitest | 脚本首 token 为 `vitest` | scoped | 同 jest；目录任一路径段为 `__tests__` / `test` / `tests` | `<pm run script> -- run <paths>`（脚本本身已是 `vitest run` 时不再追加 `run`；yarn 不加 `--`） |
| pytest | `pyproject.toml` / `pytest.ini` / `tests/` | scoped | `test_*.py` / `*_test.py`；目录任一路径段为 `tests` / `test` | `python -m pytest <paths>` |
| node-other | `package.json` 其它脚本（如 mocha） | project | 不判定 | 无 |
| maven / gradle | `pom.xml` / `build.gradle(.kts)` | project | 路径含 `src/test/` | 无 |
| cargo | `Cargo.toml` | project | `.rs` 文件 | 无 |
| custom | `--checker-command 'L1=…'` / `'L1:<name>=…'` | project | 不判定 | 无 |

`<pm run script>` 是按 lockfile 选出的 `npm run` / `pnpm run` / `yarn` / `bun run` 加脚本名（yarn 不加 `--`）。绝对路径归一到项目相对路径，越界条目忽略并给 warning。

#### init 报错条件

task 有 `testRequirements` 却推不出测试路径（go / node-test / jest / vitest / pytest / maven / gradle / cargo 项目里，`writeScope` 没有一条命中上表），plan 直接报错：`TASK-xxx declares testRequirements but writeScope has no test path for runner <r>`。修法是在上游 tasks.json 给该 task 的 `writeScope` 补上测试路径后重新 plan。`custom` / `node-other` 项目不判定路径，有 `testRequirements` 直接归 `project`，不报错。init 认不出的项目（如 Makefile/CMake 的 C 工程）必须显式传 `--checker-command 'L1=<命令>'`，归 `custom` → `project`。只选 `L2` 时不生成 `testScopes`。

#### 从 3.3.4 及更早迁移

3.3.4 及更早冻结的 `tasks.json` 没有 `testScopes`（3.3.4 只加了 autorun 代理规则，冻结格式与 3.3.3 相同），`l1_task_manager.js init` 会拒绝：`frozen tasks lack a valid testScopes block; rerun cos-tdd-init (plugin >= 3.3.5), then resume or start a new workflowRunId`。处理：带 `--tasks` 重跑 `cos-tdd-init`（同一 workflowRunId 时 reuse 判定会发现 L1 冻结副本缺 `testScopes`，走完整 plan/apply 重新冻结）；已有 level-manager state 的运行按既有 resume 流程继续（`waiting_user` / `technical_failed` + environment proof），或直接开新 workflowRunId。project 档的独占批由 manager 强制，不再要求用户手工调低 `resourceLimits.maxParallelTasks`。

#### 已知边界

- `go test` 对没有测试文件的包也退出 0；scoped 档判据是退出码，「退出 0 但零测试」不会被机器识别为失败。RED 必须来自本 task 新写的测试这一条靠 executor 摘要与 verifier 核对，不解析测试计数。
- `apply` 到 `l1_task_manager.js init` 之间冻结副本可被改动，这是现有信任边界；init 之后的漂移由 `tasksDigest` 链拦截。
- scoped 档 task 同批并行时，若多个 task 的测试落在同一个包 / 目录，测试结果可能互相影响（Go 现状，本次只加 project 档独占批）。
- project 档只保证独占批，不保证可归属：全量命令跑的是整个工作树，预存失败或前序 task 留下的失败会算到当前 task 头上。
- mocha / maven / gradle / cargo 没有 scoped 档，一律归 project。
- runner 沿用 `detectCommands` 的探测顺序（package.json 优先于 go.mod），没有 `--l1-runner` 之类的覆盖：一个带 `package.json` 的 Go 仓会按 package 脚本归类（多半是 node-other → 全部 project 档）。要走 Go 的 scoped 档，先让项目根没有 `package.json`，或用 `--checker-command L1=` 明确接受 custom → project。
- scoped 档的 argv 只带 runner 的基本命令与测试路径，不继承 package 脚本里的额外 flag（如 `node --test --experimental-strip-types` 会丢掉后者）；需要这些 flag 的项目目前只能走 project 档。
- verifier 技术失败（命令不可运行、fragment 缺失）仍按 3.3.3 语义走 RETRY，不在本次范围。
- 上游 decompose 不提供 `testCommand` 字段，测试命令全部由 init 派生；decompose 侧显式声明另开任务。
- `gate.json.required` 被手改成别的名字时，manager init 报 `testScopes.checker "..." is not in gate.required`，重跑 init 不会改变这个结果（init 恒写同一个 checker 名），要么改回 gate.json，要么 `--force` 重新生成。

## 中断与恢复

任一 Level exhausted、停滞、证据不可裁或工具故障都会停止后续 Level。修复后先重跑 doctor，并生成：

```json
{
  "ok": true,
  "digest": "sha256:<environment-proof>"
}
```

把 environment proof 写到 `<stageRoot>/output/<encoded-workflowRunId>/environment-proof.json`。用户明确要求 resume 后，保持原 workflowRunId，传入新的 sourceIdentity 与该 canonical proof 路径。Level LOOP 从最早 stale Level 创建新 attempt；Finally 中断则保留已通过 Level，从相同 actionId 继续。明确终止使用 abort，状态不会伪装成 completed。

## 维护者验证

```sh
cd plugins/cospowers-tdd-loop
npm test
npm run validate

python3 ~/.codex/skills/.system/skill-creator/scripts/quick_validate.py \
  skills/cos-tdd-init
python3 ~/.codex/skills/.system/plugin-creator/scripts/validate_plugin.py .
```

更完整的状态机与证据说明见 [用户手册](docs/tdd-loop-user-manual.html) 和 [PEV 契约](framework/docs/CONTRACTS.md)。
