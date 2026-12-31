---
name: cos-tdd-init
description: 初始化或重新配置 CoSpowers TDD 项目。首次在工作空间启用 cospowers-tdd-loop 时交互式确认 Level 与测试技能并生成项目级 gate/checker/config；再次执行时直接复用本地配置与 rules，不重复询问。stage-config.json 的 autorun=true 时按协议代理 run 绑定、Level 与 apply 确认，不向用户提问，确认留痕于 receipt 的 confirmation。
allowed-tools: Bash(node *) AskUserQuestion
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# cos-tdd-init

生成项目级 TDD 配置与确定性 Checker。插件根始终只读；冻结工作流配置写入用户项目的 `.cospowers/tdd-loop-config.json`，gate/Checker 规则写入 `.cospowers/rules/6-tdd-loop/`，其余 TDD 运行时输出写入 `<stageRoot>/`。`.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 是测试连接输入，不属于运行产物。

```!
node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs"
```

## 运行模式与授权边界

运行模式结果由上方注入块在 Skill 加载时产生。上方已有 `<RUN_MODE>` 与 `<RUN_MODE_ROOT>` 时直接采用，不再查找、不再重跑该脚本。只有上方仍是原始 `!` 代码块、没有任何输出或含未展开的 `${...}` 时才算缺失，此时唯一的补救是执行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs" <绝对项目根>`（脚本与 `level_manager.js` 等同在插件根 `scripts/` 下，不得猜测其它路径）；文件不存在或执行失败即 `run-mode-unavailable`。输出 `autorun 配置阻塞`、执行失败或 `<RUN_MODE_ROOT>` 与项目根不一致时，返回 `blocked` 与恢复条件；不得默认按 interactive 执行。

`interactive` 执行下文各步的 interactive 分支。`autorun` 执行 autorun 分支。所有"请用户填写""用户显式指定""用户确认后"的要求只约束 interactive 分支；autorun 下由本 Skill 指定的脚本输出和 `planDigest` 完成相应选择与确认，这是协议规定的数据解析，不是自行猜测。

autorun 不替代宿主权限，不允许伪造 tasks、测试结果、凭据或 PASS，不改变 doctor、validate_tasks 和 level_manager 的质量门。它不授权 `--force`，不授权自动 resume/abort，不允许绕过 `waiting_user`、`technical_failed`、`stop`。遇到这些状态保留现场、返回状态与恢复条件，不循环请求用户、不自行推进；只有收到用户明确恢复指令才按原恢复合同执行。

注入命令不得含 `${CLAUDE_PLUGIN_ROOT}` 以外的 `${}` 展开（宿主会拒绝），项目根由脚本从 `CLAUDE_PROJECT_DIR` 或 cwd 取得，因此必须核对 `<RUN_MODE_ROOT>`：比对对象是 `resolve_workflow_run.js` 输出的 `projectRoot`（任何 intent、忽略退出码，它恒为 realpath），不一致时 `blocked` 的 code 为 `run-mode-root-mismatch`；拿不到合法运行模式输出时 code 为 `run-mode-unavailable`。

`<OVERRIDE>` 规则 3 的模拟决定与规则 6 的替代路径不适用于 `workflowRunId`、`upstreamTasks`、Level、技能名、framework、凭据：这些只能来自 resolver 输出、调用方显式输入或协议缺省；resolver 输出的 `recovery` 是给用户看的恢复条件，不是本 Skill 可执行的替代路径。

## 路径约定

从当前 Skill 文件定位插件根，不猜运行时 cwd。Claude Code 可使用 `CLAUDE_PLUGIN_ROOT`；Codex 或其他宿主使用当前已加载 Skill 所在插件的绝对路径。

初始化脚本：`<plugin-root>/skills/cos-tdd-init/scripts/init_project.js`。
运行解析：`<plugin-root>/scripts/resolve_workflow_run.js`（只读；stdout 恒为单个 JSON，退出码 0 成功 / 2 参数错误（`blocked.code=usage`，含 `--intent` 缺失）/ 3 读取或合同错误（`unreadable`）/ 4 业务阻塞）。
项目预检：`<plugin-root>/scripts/doctor.js`。

取得项目根与 `workflowRunId` 后运行 `node "<plugin-root>/scripts/tdd_paths.js" --project-root "<projectRoot>" --workflow-run-id "<workflowRunId>"`。绑定返回的 `projectRoot`、`docsRoot`、`stageRoot`、`initReceiptPath` 和 `tasksPath`；退出码非零时停止并报告错误。后文路径以该布局为准，不自行编码 runId 或拼接默认目录。

- 规则资产（gate/Checker）位于 `<projectRoot>/.cospowers/rules/6-tdd-loop/{gates,checkers}`。
- 冻结任务、运行产物和代码评审报告位于 `<stageRoot>/`；测试连接配置固定为返回的 `autoTestConfigPath`，位于项目 `.cospowers/rules/6-tdd-loop/auto-test/`。

## 首次执行

仅当本运行的 `output/<encoded-workflowRunId>/init-result.json` 尚不存在时走首次执行（即使项目已有 `.cospowers/tdd-loop-config.json`，也走完整 plan/apply 为本次运行冻结 tasks；config 会按字段级合并保留用户自定义）。再次执行见下文「再次执行」。

1. 固定输入与本运行绑定（对应参数 `--project` / `--workflow-run-id` / `--tasks`，run id 命名 `input/<encoded-workflowRunId>/` 与 `output/<encoded-workflowRunId>/` 目录，二者一一对应）：

   项目根必须确定。调用方已显式给出的 `workflowRunId`、`upstreamTasks` 优先：验证后固定，不以扫描结果替换。

   interactive：缺 runId 时直接请用户填写，不得自行生成、猜测或复用其它运行的 id；首次冻结时 tasks 必须由用户显式指定，不得扫描或猜测路径。同一运行从 plan/apply 到 resume 必须保持相同；新需求/新特征要开新运行就用新 run id（例如 `2026-09-01-quota-calc-02`）。

   autorun：只在输入缺失时运行 `node ${CLAUDE_PLUGIN_ROOT}/scripts/resolve_workflow_run.js --project <projectRoot> --intent new`，采用其成功输出的 `recommended.runId` 与 `recommended.tasks`。退出码非 0 或 `blocked` 非空时，原样返回 `blocked.code` 与 `recovery`，不回退到其它运行、不改用其它路径。本轮选定的 projectRoot / runId / tasks 固定传给 plan、apply，之后不重新扫描改选。 `workflowRunId` 与 `upstreamTasks` 必须成对。调用方只给其一时：若该 runId 已有合法 receipt，走「再次执行」；否则运行 resolver，其 `recommended.runId` 必须等于调用方 runId（只给 tasks 时则 `recommended.tasks` 的 realpath 必须等于调用方 tasks），否则返回 `blocked`（`explicit-run-mismatch`，恢复：同时显式传 runId 与 tasks），不得把显式的一半与 resolver 的另一半拼在一起。

   该固定 runId 已有合法 receipt 且无显式变更时，直接走「再次执行」，读取其冻结 tasks，不要求上游原文件仍存在；receipt 存在但不合法则停止，不自动覆盖。无 receipt 时先 `validate_tasks` 校验上游 tasks，再运行 plan。

2. Level 与技能：

   interactive 保持原询问流程。autorun：优先当前明确决定（调用方显式给的 `--levels` / `--*-Lx`），其次继承有效的 `.cospowers/tdd-loop-config.json`（不加任何覆盖参数，含其 L2 配置），两者都没有时采用协议缺省 `--levels L1`。不得发明技能名、框架或凭据；既有配置不合法（JSON 不合法、`levels` 非法）时返回 `blocked`，不丢弃自定义重建。记录本次 Level 来源（`explicit` / `inherited` / `default`）。

   既有配置是否有效以 `resolve_workflow_run.js` 输出的 `config.valid` 为准（`config.valid === false` → `blocked`，code `config-corrupt`；文件不存在时 `valid` 为 `null`，不阻塞）；本轮因输入齐全未运行 resolver 时，为此只读运行一次 `--intent new`，只读 stdout JSON 的 `config` 字段，忽略该次调用的退出码、`recommended` 与 `blocked`。

   interactive 询问流程：

   - 若项目已有 `.cospowers/tdd-loop-config.json`（其它运行初始化过），**不再重复询问** Level 与技能：本次新运行继承现有配置的 `levels` 与 `extensions`，plan 会按字段级合并保留用户自定义，只需确认即可。用户明确要改变配置时才按下方询问并传对应显式参数。
   - 仅当项目尚无 `.cospowers/tdd-loop-config.json`（真正首次）时询问：默认只跑单元测试（L1）。询问是否需要功能测试（L2，覆盖组件/子系统/系统测试）。需要 L2 时再确认是否与 L1 同跑：缺省同时跑（`levels=["L1","L2"]`，L1 作为独立 level 先做单元 TDD）；仅当用户明确只要功能验证（源码已实现，跳过单元 TDD，仅在 L2 失败时自动修复）才配置 `levels=["L2"]`。
   - 选中 L2 后，`pre-L2`（环境部署）与 `post-L2`（测试失败分析）为**可选**配置——仍逐个询问用户，但允许留空（留空写入 `null`，运行时该阶段跳过）；填写时多个 skill 用逗号分隔（如 `my-a,my-b`）。`test-L1` 隐藏且不接受配置。
   - `test-L2`（功能测试执行）**必填**，给二选一，均必选：
     - **auto-test（兼容 2.0）**：测试执行交给 `cospowers-tdd-loop:auto-test`。随后再询问 `framework`，三选一：`mcp`（千流 TP）、`rf`（Robot Framework）、`claw`（testclaw pytest）。init 将写入 `levelInputs.L2.execute.framework=<framework>` 与 `testConfig`（指向 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml`），并生成**空字段**的 `config.yaml` 模板于该路径；apply 后由 doctor 列出待补的引擎连接/TP 参数与 token。`framework` 不得为 `auto`（TDD 执行期禁止自动探测）。
     - **自定义**：直接填写自定义测试执行 skill（可逗号分隔多个）。此分支不生成 `framework`/`testConfig`/`config.yaml`。
   **不得自行调研、探测或推荐候选 skill**，也不要为收集它们执行工具或读仓库。autorun 不覆盖本条。

   L1 测试命令（仅 interactive 且 Level 含 L1；autorun 不问，按探测或调用方显式 `--checker-command`）：

   - 先用已收集的参数加 `--refresh-checkers` 只读跑一次第 3 步的 `plan`（不带 `--checker-command`），取 `checkerCommands.L1.command`；`testScopes.tasks` 里有 `scoped` 时，默认命令的跑法是「每个 task 只跑自己改动的包/测试文件」，否则是「每个 task 跑整条命令」。
   - 用 AskUserQuestion 问一个单选题（Codex 等没有该工具的宿主用文字提问并等回答）。题干说明：自定义命令时每个 task 都跑整条命令，不再按包跑。只给两个选项：「默认（自动探测）」，description 写命令原文和跑法；「自定义命令」，description 写「在 Other 里填命令原文」。不要自己编命令放进选项，也不要加「保留现有脚本」之类的选项，已有的 `unit-tests.sh` 一律按用户这次的选择重写。
   - 选默认：之后的 plan/apply 都带 `--refresh-checkers`。在 Other 里填了命令：都带 `--checker-command 'L1=<用户原文>'`，`L1=` 加原文作为一个 shell 参数传入，原文里有单引号要转义（如 `'L1=pytest -k '\''not slow'\'''`），不改命令内容。选了「自定义命令」却没给命令原文时，再用文字问一次要跑的命令。
   - 预检 plan 报错（探测不到命令，或 task 推不出测试路径）时，题干写清报错原因，选项换成两个：「自定义命令」（在 Other 里填命令原文）和「先修上游 tasks.json 再重跑」。同样不要自己编命令放进选项。

3. 用收集到的参数运行只读规划（autorun 不覆盖本条）：

   ```sh
   node <plugin-root>/skills/cos-tdd-init/scripts/init_project.js plan \
     --project <projectRoot> \
     --workflow-run-id <workflowRunId> \
     --tasks <upstream-tasks.json> \
     --levels <L1[,L2]> \
     [--pre-Lx <skill>] [--test-Lx <skill>] [--post-Lx <skill>] \
     [--checker-command 'Lx=<command>'] [--refresh-checkers]
   ```

   必填参数：`--project`、`--workflow-run-id`、`--tasks`。可选参数：

   - `--levels` 默认 `L1`，值可为 `L1`、`L2` 或 `L1,L2`，独立选择、不再自动补 L1。`L2`（仅功能测试）要求基线源码已实现：跳过单元 TDD，调用方自担无单测门；完整 TDD 流程传 `L1,L2`。任何含 L2 的组合都必须提供非空 `--test-L2`；`--pre-L2`/`--post-L2` 可选（未提供则写入 `null`，运行时该阶段跳过）；`--test-L1` 不支持。
   - `--pre-Lx` / `--test-Lx` / `--post-Lx` 值为 Skill 名；多个 skill 用逗号分隔（`a,b`），也可重复传参（多值数组），写入 `extensions`。
   - `--framework <mcp|rf|claw>`：仅在 `--test-L2 cospowers-tdd-loop:auto-test`（auto-test 分支）时合法且必填；init 据此写入 `levelInputs.L2.execute.framework` 与 `testConfig`，并生成 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 空模板（apply 后按 doctor 补齐）。自定义 `--test-L2` 时不允许带 `--framework`；`auto` 不被接受。
   - `--refresh-checkers`：用户在测试命令问询里选了默认时传，已有的命令型 checker 脚本（如 `unit-tests.sh`）按本次 plan 重写，gate 的 `required` 跟着对齐（plan 的 `gateUpdates`，确认项 `gate-update-Lx`）。进 `planDigest`，apply 必须同样带上。
   - `--checker-command 'Lx=<command>'` 或 `--checker-command 'Lx:<name>=<command>'`，可重复。不带 `:<name>` 时就是该 Level 的默认 checker（L1 `unit-tests`、L2 `functional-tests`）；带名字可在**同一 Level 声明多个 checker**（C++ + Go 混合工程：`--checker-command 'L1:unit-tests-go=go test ./...' --checker-command 'L1:unit-tests-cpp=ctest --test-dir build'`），每个生成自己的 `<name>.sh`、产出自己的 fragment，`gate.required` 列全、全部通过才过该 Level；名字只能用字母数字 `_-`，同一 Level 不能重名。该参数表示该 Level 走**命令型 gate**（每次重跑本地命令取证）：L1 的 `unit-tests.sh` 恒为命令型（缺省用探测命令、可用此显式覆盖）；L2 的 `functional-tests.sh` **默认 brief 型**（PASS 由 execute 阶段派生的 `<artifactRoot>/execute-brief.json` 的 `executionStatus` 决定，不再重跑本地命令，因此 L2 无需探测命令）——仅当你想要“独立重跑”的命令型 L2 gate 时才显式传 `--checker-command 'L2=<cmd>'`（opt-in 兼容旧行为）。

   选中 L1 时，`plan` 还会派生并冻结每个 task 的单测门 `testScopes`：按 L1 runner（沿用命令探测顺序：`package.json` → pytest → `go.mod` → `Cargo.toml` → `pom.xml` → gradle；显式 `--checker-command 'L1…'` 时为 `custom`）与各 task 的 `writeScope` 判档——`scoped`（go / `node --test` / jest / vitest / pytest，且 writeScope 里有测试路径，生成 `argv`）、`project`（maven / gradle / cargo / 其它 node 脚本 / custom，运行期跑 `unit-tests.sh` 且由 manager 独占批）、`none`（无 `testRequirements` 也无测试路径）。派生结果进 `planDigest`，apply 时写到冻结副本 `tasks.json` 顶层。task 有 `testRequirements` 却推不出测试路径时 plan 直接报错 `TASK-xxx declares testRequirements but writeScope has no test path for runner <r>`，要在上游 tasks.json 给该 task 的 `writeScope` 补测试路径后重新 plan；`custom` / 其它 node 脚本不判定路径，不报错。只选 `L2` 不生成 `testScopes`。autorun 下该报错就是 plan 失败，返回 `blocked`（`plan-failed`，附报错原文与该 task id），不得改 `writeScope`、换 Level 或加 `--checker-command` 绕过。runner 支持表与测试路径规则见 README「L1 如何消费冻结任务」。

4. 确认与 apply：

   interactive 展示 plan 的 `confirmations` 并等待用户明确确认。autorun 不请求人工确认：先验证 plan 成功、选定输入一致、无越权覆盖（`existingOutputs` 只允许配置合并，不允许 `--force`）与未满足的必需条件，再以该 `planDigest` 执行 apply，并追加 `--confirmed-by autorun --autorun-source <本次固定的上游 tasks 绝对路径> --levels-from <来源> --resolve-reason <resolver 的 reason>`。其它规划参数与 plan 完全相同。digest 不匹配时停止本次 apply，保留绑定重新 plan；不得重新选 run 绕过错误。apply 后照常运行 doctor，非 0 不宣称可运行（autorun 下返回 `blocked`，`doctor-failed`）。仅当继承的既有配置含 `framework=mcp` 时，apply 会幂等 ensure `~/.claude/.claude.json` 的 `mcpServers.qianliu-ci`（`mcp-qianliu-ci` 确认项由本规则代理），交付语列出 `receipt.mcp`；新项目 autorun 不会触发。

   `<resolver 的 reason>` 取本轮或调用方（`cos-tdd-development`）解析时 resolver 输出的 `recommended.reason`；三元组由调用方显式给出且未经 resolver 时写 `caller-explicit`。

   interactive 下把规划 JSON 的 `confirmations` 原样转成一份简明确认清单，必须提醒用户确认：

   - 本次运行的 `workflowRunId`（它命名 `input/<encoded-workflowRunId>/` 与 `output/<encoded-workflowRunId>/`，二者一一对应）；
   - 选中的 Level；
   - 每个 Checker 的命令或语义（同一 Level 多个 checker 时逐个列出，确认项 id 形如 `checker-L1:unit-tests-go`）：命令型（L1 恒命令型、L2 仅在 `--checker-command` 时）列出真实测试命令，尤其是 `confidence=low` 的回退命令；L2 brief 型则确认“`functional-tests.sh` 默认读取 execute brief 判 PASS”；
   - testing 级别的技能分配（`skills-<Lx>` 确认项）；
   - auto-test 分支的 `test-framework` 确认项：`test-L2=auto-test` 使用的 `framework`、写入的 `levelInputs.L2.execute.framework`/`testConfig` 与将生成的 `config.yaml` 模板路径；
   - 用户显式指定的 tasks.json 输入路径，以及冻结副本 `<stageRoot>/input/<encoded-workflowRunId>/tasks.json`（选中 L1 时含派生的 `testScopes`）；
   - 每个 Level 的 `checker-reminder-<Lx>`：命令型脚本列出将写入的测试命令；L2 brief 型无测试命令，提示“已生成 brief 型 `functional-tests.sh`”。脚本已存在且本次不重写时该确认项变为 `checker-preserve-<Lx>`，提示保留不覆盖；若保留的是旧命令型 `functional-tests.sh`，启用 brief 语义需删除它后重跑该 run 的 apply（`--force` 会直接覆盖）；
   - 是否覆盖 `existingOutputs`。检测到已有 `.cospowers/tdd-loop-config.json` 时，默认按「保留用户字段 + 重新生成机器字段」合并更新（`merge-config` 确认项，列出将保留的 `extensions` / `maxTotalRounds` / `stagnationLimit`）；仅当用户明确要求完全重建并丢弃自定义时才使用 `--force`（`overwrite` 确认项）。`.cospowers/rules/6-tdd-loop/` 中已存在的规则文件（`gate.json`、`unit-tests.sh`、`functional-tests.sh`）在 apply 时保留不覆盖，只补写缺失文件；例外是该 Level 带 `--checker-command` 或带 `--refresh-checkers` 时，命令型 checker 脚本按本次 plan 重写；`--force` 才重新生成全部规则文件。

   interactive：不得把自动探测当作用户确认，不得在用户明确确认前执行 `apply`。autorun：不得在 plan 成功且 `planDigest` 校验通过前执行 `apply`；`--confirm` 之外的确认来源只有本 Skill 规定的代理规则。

5. 用户要求调整时，用对应显式参数重新运行 `plan`，展示新的确认清单和 `planDigest`。不要手改规划 JSON。`--workflow-run-id` 是必填且必须保持不变的显式参数：调整同一运行的配置/技能/Checker 时沿用上一版 run id；用户明确要开新需求/新运行时才改用新的 run id。autorun 下没有调整环节；autorun 不覆盖本条。

6. 按第 4 步取得确认（interactive 为用户明确确认，autorun 为代理确认）后，用完全相同的规划参数执行：

   ```sh
   # Repeat every optional plan argument exactly as used by plan.
   node <plugin-root>/skills/cos-tdd-init/scripts/init_project.js apply \
     --project <projectRoot> \
     --workflow-run-id <workflowRunId> \
     --tasks <upstream-tasks.json> \
     --confirm <planDigest>
   # autorun 分支追加（plan 不接受这四个参数）：
   #   --confirmed-by autorun --autorun-source <upstream-tasks.json 绝对路径> \
   #   --levels-from <explicit|inherited|default> --resolve-reason <reason>
   ```

   `--levels`、每个 `--pre/test/post-Lx`、每个 `--checker-command` 和 `--refresh-checkers` 必须与 `plan` 完全一致；未在 `plan` 中使用的可选参数不要添加。已存在配置时，不带 `--force` 的 apply 按字段级合并写入：保留用户自定义的 `extensions`、`maxTotalRounds`、`stagnationLimit`、`resourceLimits` 并重新生成机器字段与 tasks 资产；`.cospowers/rules/6-tdd-loop/{gates,checkers}` 中已存在的规则文件（`gate.json`、`unit-tests.sh`、`functional-tests.sh`）保留不覆盖，只补写缺失的 gate/Checker（带 `--checker-command` 的 Level 或带 `--refresh-checkers` 时，命令型 checker 脚本按本次 plan 重写，gate 的 `required` 跟着对齐）；显式传了技能覆盖时 `extensions` 按钩子合并（既有钩子保留、新技能生效）。只有用户同时明确确认丢弃这些自定义时才增加 `--force` 完全重建（含重新生成全部规则文件）。`--force` 必须在 plan 与 apply 中一致使用；autorun 不授权 `--force`。

   确认摘要不匹配时停止并重新规划。

7. apply 后告诉用户本次写入的测试命令；L2 默认生成的 brief 型 `functional-tests.sh` 无需测试命令（运行时读 execute brief 判 PASS）。要换测试命令就重新运行本 Skill 并在问询里选择，不要手改生成的 checker 脚本；启用 brief 语义则需删除旧命令型 `functional-tests.sh` 后重跑该 run 的 apply。autorun 不覆盖本条（提醒照常写入交付语）。

8. 运行 doctor（见「再次执行」），doctor 非 0 时不得宣称项目已可运行。autorun 不覆盖本条。

## 再次执行

检测到本运行的 `output/<encoded-workflowRunId>/init-result.json` 已存在时（autorun 下即第 1 步固定的 runId 已有合法 receipt 且无显式变更），直接复用本地配置与 rules，不再询问 Level 或技能，只运行 doctor 校验；不调用 apply，不改原 receipt 的 `confirmation`、字节与 mtime。receipt 存在但不合法（status 错、路径不符、不可解析）时停止并返回 `blocked`（`invalid-receipt`），不自动覆盖。

```sh
node <plugin-root>/scripts/doctor.js \
  --project <projectRoot> \
  --workflow-run-id <workflowRunId> \
  --config <init-result.config> \
  --tasks <init-result.tasks>
```

- doctor 非 0 时按 fail 项补齐（缺失参数、Token、测试环境或权限）后重跑；已有 receipt 的项目无需重新 apply。autorun 下不向用户索取补齐项，返回 `blocked`（`doctor-failed`）并附 doctor 的 fail 项与恢复条件。
- interactive 下用户要换 L1 测试命令：按第 2 步「L1 测试命令」问询，`--tasks` 用该 receipt 的 `tasksSource`，再走第 3–8 步 plan/apply。autorun 不覆盖本条。
- 任何变更意图（改 Level、改技能、改 Checker 命令、重冻结 tasks、完全重建）都必须显式传 `--levels` / 任一 `--pre|test|post-Lx` / `--checker-command` / `--refresh-checkers` / `--force` 之一后重新 plan/apply；无变更且该 run id 的 `output/<encoded-workflowRunId>/init-result.json` 已存在时，plan 返回 `reuse` 计划（单一确认项），apply 为幂等 no-op。即使 `reuse` 也必须提供 `--workflow-run-id`（定位是哪个运行）；该运行 receipt 不存在时不会走 `reuse`，而是完整 plan（要求显式 `--tasks`）为本次运行冻结 tasks。autorun 不覆盖本条。

- `reuse` 还要求：`levels` 含 L1 时该运行的冻结副本 `tasks.json` 顶层已有 `testScopes`。缺了（3.3.4 及更早版本冻结的）不走 `reuse`，走完整 plan（要求显式 `--tasks`）重新派生并冻结。 autorun 不覆盖本条。
- 从 3.3.4 及更早迁移：旧冻结副本没有 `testScopes`，运行到 L1 时 `l1_task_manager.js init` 会拒绝并提示 `frozen tasks lack a valid testScopes block; rerun cos-tdd-init (plugin >= 3.3.5), then resume or start a new workflowRunId`。处理：带 `--tasks` 重跑本 Skill 的 plan/apply（同一 workflowRunId 即可）；已有 level-manager state 的运行按既有 resume 流程继续（`waiting_user` / `technical_failed` + environment proof），或开新 workflowRunId 重来。不再需要手工调低 `resourceLimits.maxParallelTasks`。
## 生成边界

- tasks 的合法来源只有：interactive 模式由用户指定；autorun 模式由本协议 resolver 解析或调用方显式传入的固定路径。两者都必须通过相同合同校验并原样冻结。已有 receipt 的只读复用不改其原 `confirmation`，不重新冻结 tasks，也不重新选 run。
- 通过校验的 tasks.json 冻结复制到 `<stageRoot>/input/<encoded-workflowRunId>/tasks.json`（task 数组原样；选中 L1 时顶层追加 init 派生的 `testScopes`，上游文件不动。`resolve_workflow_run.js` 比对绑定 digest 时剥掉该键，只看上游合同内容）；后续流程只使用该运行级副本，不同运行互不覆盖。
- `init-result.json`（写于 `<stageRoot>/output/<encoded-workflowRunId>/init-result.json`）登记项目级 `config`（指向 `.cospowers/tdd-loop-config.json`）与本运行的冻结 `tasks`（`input/<encoded-workflowRunId>/tasks.json`）；`testConfig` 仅当选中 L2 且 `test-L2=auto-test` 并给出 `framework` 时指向 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml`，否则为 `null`。真正 apply 时同时写 `confirmation`（`by=user|autorun`、`at`；autorun 另有 `source`、`reason`、`levelsFrom`），它不进入 `planDigest`。每个运行一个 `input/<encoded-workflowRunId>/`（冻结任务）与 `output/<encoded-workflowRunId>/`（init locator + 运行产物）目录一一对应。
- 每个 Level 一个 gate，`required` 列出该 Level 的全部 Checker（默认一个；`--checker-command 'Lx:<name>=…'` 可声明多个），写入 `.cospowers/rules/6-tdd-loop/{gates,checkers}`；apply 只写入不存在的 gate/Checker 文件，已存在的规则文件保留（该 Level 带 `--checker-command` 或带 `--refresh-checkers` 时命令型 checker 脚本按本次 plan 重写，gate 的 `required` 也跟着对齐：补上本次的 checker，移出以前 init 生成、这次不用的，用户自加的和 `max_rounds` 保留；`--force` 才重新生成全部）。L1 `unit-tests.sh` 为命令型（跑用户确认的命令、命令退出码决定 fragment 的 `pass`）；L2 `functional-tests.sh` 默认 **brief 型**：不执行本地命令，只读 execute dispatcher 派生的 `<artifactRoot>/execute-brief.json`，`executionStatus=succeeded` 才 `pass=true`，缺文件/畸形严格判失败。gate 信任 execute 阶段自报 summary 而不独立重跑命令，是本流程有意接受的语义变化；需要独立重跑取证/合规审计时用 `--checker-command 'L2=<cmd>'` 生成命令型。
- 对 Go 项目，L1/L2 自动探测到的默认命令 `go test ./...` 会按冻结 tasks.json 的 `writeScope` 中位于子目录的 `.go` 文件聚合为包命令（如 `go test ./internal/quota/... ./internal/handler/...`），避免每轮全量测试；所有 task 的 `writeScope` 均为空或没有可用的子目录 `.go` 包路径时，若存在根目录 `.go` 文件则收敛为 `go test ./`，否则保持 `go test ./...`，用户显式 `--checker-command` 覆盖优先。
- 生成的 config 写入 `resourceLimits`：`maxParallelTasks`（默认 3）约束 L1 同层 task 并发分批上限（`testScopes` 里 `kind=project` 的 task 由 manager 强制单独成批，不受该上限影响、也不需要用户调低它）；Go 项目同时写入 `go.concurrency` 与注入 `go.env`。init 时检查 `GOFLAGS`/`GOMAXPROCS`：若用户已设置（GOFLAGS 含 `-p=` 或 GOMAXPROCS 为数字）则采用用户取值且不注入；否则以默认并发上限 2 生成等效 `GOFLAGS=-p=<n>` 与 `GOMAXPROCS=<n>` 注入 config 与各 Level Checker 的 go test 环境，并在确认摘要中说明。
- 不执行生成出的 Checker，不触发测试、构建、部署或远程测试任务；初始化只生成配置并执行依赖、凭据和只读连通性预检。autorun 不覆盖本条。
- 不把密码、令牌或私钥写入命令、确认摘要或生成的 Checker。测试配置需要凭据时，只生成空字段并提醒用户使用项目认可的秘密管理方式补齐。autorun 不覆盖本条。
- L1 的 `levelInputs.<Lx>.execute` 固定为本地 coding，不写入 `framework/testConfig`；L2 的 `initialTaskType=testing`，执行 skill 由 `extensions.test-L2` 决定（选中 L2 时由用户显式配置）。仅当 `test-L2=cospowers-tdd-loop:auto-test` 且给出 `framework` 时，才向 `levelInputs.L2.execute` 写入 `framework`（mcp/rf/claw）与 `testConfig`（`.cospowers/rules/6-tdd-loop/auto-test/config.yaml`），并生成空字段 config.yaml 模板（已存在且非 `--force` 时保留）；自定义测试 skill 不写入任何框架绑定。
- framework=mcp（test-L2=auto-test 的 mcp 分支）的 apply 会幂等确保 `~/.claude/.claude.json` 的 `mcpServers.qianliu-ci` 存在（缺失自动追加、保留其余字段；写入/解析异常非致命并记录到 receipt.mcp），与 `auto-test-mcp` 第 0 步依赖检查同源；doctor 保持只读。目标路径可被 `COSPOWERS_CLAUDE_HOME` 覆盖（测试/CI 用）。
- Finally 默认使用 `cospowers-tdd-loop:cos-code-review`；选中 L2 时 `finally-L1` 为空（代码评审收口到 `finally-L2`），仅 L1 时 `finally-L1` 保持默认；它们都复用项目级固定覆盖式报告目录，Pre/Post 默认保持为空。
- 检测到已有 `.cospowers/tdd-loop-config.json` 时，不带 `--force` 的 apply 按字段级合并写入：保留用户自定义的 `extensions`、`maxTotalRounds`、`stagnationLimit`、`resourceLimits`（更新场景不覆盖本地 resourceLimits），重新生成 `levels`、`checkerRoots`、`levelInputs` 与 tasks 资产；`.cospowers/rules/6-tdd-loop/{gates,checkers}` 中已存在的规则文件（`gate.json`、`unit-tests.sh`、`functional-tests.sh`）保留不覆盖，只补写缺失文件（命令型 checker 脚本的重写例外同上）；显式传了技能覆盖时 `extensions` 改为钩子级合并（既有钩子保留、被覆盖钩子用新值、新加 Level 钩子兜底生成默认值）。`--force` 才会丢弃用户自定义完全重建并重新按环境检测 resourceLimits、重新生成全部规则文件。合并结果与现有内容一致时跳过写入（幂等 no-op）。
- Pre/Post 自定义 Skill 不应修改源码；需要身份转换的清理或修复放在 Finally。

## 交付

返回项目配置、tasks、Checker 根目录（`.cospowers/rules/6-tdd-loop/checkers`）和 doctor 结果路径/摘要。交付语必须写明本次是「新 apply（confirmation.by=autorun）」还是「autorun 复用既有 receipt，未产生新的 apply 确认」（interactive 同样写明是新 apply（confirmation.by=user）还是复用），并附本次固定的 runId、tasks 路径与 Level 来源。下一步只推荐用户以该项目配置调用 `cos-tdd-development`，不要改用内部 Skill。
