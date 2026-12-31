---
name: pev-tdd-loop
description: 跑「编码 / TDD」阶段时用(入口):读上游任务计划、按 TDD 出代码与测试,走 Plan→Execute→Verify 单阶段主循环,按 pev verdict 退出码收口。
user-invocable: false
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。

# PEV 阶段 Orchestrator

## 你的角色:编排器,只调度不代做(先记牢)
你是 controller。Plan、Execute、Verify 三个环节的活,默认你都**不亲自做**——每个环节都用 Agent 工具 spawn 一个独立子 agent 去做,你只负责按顺序调度、跑内核命令、按退出码收口。唯一例外:纯脚本的 verify 阶段(编码等)没有 verify skill,由 orchestrator 亲自跑校验脚本,见第 5 步第二分支。
- **每个环节固定起法**:spawn 一个独立 `general-purpose` agent 并加载对应 Skill(plan→skill:`plan-tdd-loop`、execute→skill:`execute-tdd-loop`、verify→skill:`verify-tdd-loop`),**只把该环节的 envelope 路径递给它**。别把你的对话历史或上游正文塞进它的 prompt——它需要的一切都在 envelope 里,自己顺路径去读。
- **为什么不能自己做**:你一旦顶包做了某个环节的活,环节隔离就塌了——verify 的 gate 要在独立上下文里裁决才作数;而且环节正文会占满你留给调度的上下文。图省事自己上手,换来的是跳过 gate、带病放行。下文的「起 Plan / 起 Execute / 起 Verify」一律指「按这里的固定起法 spawn 对应子 agent」,不是你自己做。

## 两个根,分得死死的(路径命门,先记牢)
- **只读插件根 `${CLAUDE_PLUGIN_ROOT}`**,定位内核与血肉,永不写入。
  - `PEV="node ${CLAUDE_PLUGIN_ROOT}/framework/bin/pev"`,下文一律写 `$PEV`。
  - `STAGE_DEF="${CLAUDE_PLUGIN_ROOT}/stages"`。本插件唯一阶段的血肉扁平铺在这:gate.json、STAGE.md、verifiers、prompts、checklists 都从这读。
- **可写产物根**,一切中间产物、台账、证据、输出写这:
  以调用方的项目根和 workflowRunId 运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/tdd_paths.js" --project-root "<PROJECT_ROOT>" --workflow-run-id "<workflowRunId>"`，使用返回的绝对 `runRoot`；命令失败时停止。
  ```
  PROJECT_ROOT = 上层传入的绝对项目根
  FEATURE_ROOT = tdd_paths.js --project-root <PROJECT_ROOT> --workflow-run-id <workflowRunId> 返回的 runRoot
  STAGE_ROOT   = $FEATURE_ROOT/<stage>
  ```
  `<feature>` 由上层给定(如 `blog-comments`)。`<stage>` 取 `stages/STAGE.md` 的 `stage:` 字段(如 `user-requirements`),**不是插件名**。血肉扁平铺在 `stages/` 下,不再嵌子目录。

  **铁律**:凡 `$PEV` 的 `--path` / `--state` / `--handoff` / `--context` / `--fragments-dir` / `--proof-out` / `--envelope-out`,以及一切产物写盘,必须落在 `$STAGE_ROOT/...`。跨阶段总线 `context.json` 落 `$FEATURE_ROOT/context.json`。绝不落在 `${CLAUDE_PLUGIN_ROOT}` 下。

## 每次启动(首次 = 重启,同一条路)
0. **环境预检**,纯 shell,必须跑在任何 `node` 调用之前。
   内核和 verdict 都是 node 脚本。node 缺席时连 `$PEV doctor` 自己都跑不起来:会被 shell 判 `command not found`,退码 127,而不是命门约定的 10。所以先用不依赖 node 的纯 shell 探一道,探不到就以码 10 fail-closed 交人:
   ```sh
   command -v node >/dev/null 2>&1 || { echo "FATAL: 缺 node(≥14)——PEV 内核无法运行,交人处理" >&2; exit 10; }
   ```
   过了这道再 `$PEV doctor`。它校验三件:node≥14、有 POSIX shell、cwd(= `$PROJECT_ROOT`)可写。任一不满足就硬失败退出,码 10。绝不让 AI 自己判。

   建目录:`mkdir -p $STAGE_ROOT`,已存在也安全。

   **定 `runId`,跨重启必须稳定,别每次新生成。** `state.json` 已存在,就从中读回它的 `runId` 原样用。不存在,才新铸一个稳定值 `runId="<feature>-<stage>"`——同一 feature 加 stage 的这一趟固定不变。runId 一旦漂移,两处会坏:`launch recover` 的 `consume-result` 比对 `result.json.runId`,失配就误重跑本段;F1 凭证的 run 绑定也跟着失真。

   读 `$STAGE_DEF/gate.json` 取 `max_rounds`(缺省 1),这是**唯一的轮次上限来源**。据此 init 台账:
   ```
   $PEV state init --path $STAGE_ROOT/state.json --stage <stage> --run-id <runId> --max-rounds <gate.max_rounds>
   ```
   已存在则不覆盖,重跑安全。`--stage` 和 `--run-id` 必带:缺了台账的 `stage`/`runId` 会落成 `null`,既违反 state.schema,又让 F1 互锁的 run/stage 绑定退化成 `null==null` 恒真、形同虚设。轮次上限只此一处,verdict 也读同一份 `gate.json`,不另设第二处。

   读 `$STAGE_ROOT/state.json`(没有则如上 init),按 `currentPhase` 回断点:`$PEV launch recover --phase-dir $STAGE_ROOT/<phase> ...`。
   recover 打出 `technical-failure`(码 10)时,先 `$PEV state set-status --path $STAGE_ROOT/state.json --status technical-failed` 再退出。别把死 run 当 running 反复重跑。

1. **(仅 stage_kind=interactive)载入澄清话术,多轮澄清,冻结基线。** autonomous 跳过整步。
   载入 `$STAGE_DEF/prompts/clarify.md` 作为话术模板——骨架不硬编码话术,换阶段零改动。按它多轮澄清,蒸馏《阶段输入基线》写到 `$STAGE_ROOT/baseline/`,请用户冻结。
   **冷重启硬化**:每问完一批,就把答案追加写进 `$STAGE_ROOT/baseline/clarify-log.jsonl`——只追加,不覆写。进程若中途死掉,重启后先重载 clarify-log 里已答的项,只补没问完的,绝不重问用户。基线冻结前崩掉,就从日志恢复,不重来一遍。

2. **每轮开头把台账推到本轮**:`$PEV state arm-round --path $STAGE_ROOT/state.json --target <round>`(重算同一轮安全,不会重复推进)。
   **`<round>` 怎么定**,三种情况:
   - 首轮 = 1。
   - 因第 6 步 RETRY 回到本步 = 上一轮 +1。必须真的 +1:新一轮证据要落新的 `round-<N>/`;`max_rounds` 终止判定和 C7 收敛守卫都靠轮次前进才生效。停在同一轮,verdict 就永远判 `rnd < maxRounds` = RETRY,死循环;C7 也拿不到上一轮,无从比对。
   - 崩溃重启回到本步 = 用 `state.json` 里的当前 `round`。arm-round 重算同轮、不推进。

3. `$PEV state set-phase --path $STAGE_ROOT/state.json --phase plan`。
   ```
   $PEV launch prepare --stage <stage> --phase plan --run-id <runId> --round <round> --artifact-root $STAGE_ROOT --inputs '<inputs JSON,只挂路径>' --phase-dir $STAGE_ROOT/plan --envelope-out $STAGE_ROOT/plan/envelope.json
   ```
   起 Plan:按开篇起法 spawn 独立 agent 并加载 skill:`plan-tdd-loop`,只把上一行刚 prepare 出的 envelope(`$STAGE_ROOT/plan/envelope.json`)递给它。Plan 收尾必须自己跑 check-complete 到返 0 才返回(见 plan-tdd-loop 步骤 5)。它返回后,orchestrator 再跑一次:
   ```
   $PEV context check-complete --handoff $STAGE_ROOT/plan/handoff.json --outputs '<plan 登记的产出键>' --inputs '<plan 认领的上游诉求键>'
   ```
   两清单传 JSON 对象,键取自 plan 的 handoff(outputs 键 + coverage 键),值填 `1` 占位。非 0 直接挡下,不进 Execute。

4. `$PEV state set-phase --path $STAGE_ROOT/state.json --phase execute`。
   ```
   $PEV launch prepare --stage <stage> --phase execute --run-id <runId> --round <round> --artifact-root $STAGE_ROOT --inputs "{\"plan\":\"$STAGE_ROOT/plan/plan.v<round>.md\",\"plan_handoff\":\"$STAGE_ROOT/plan/handoff.json\"}" --phase-dir $STAGE_ROOT/execute --envelope-out $STAGE_ROOT/execute/envelope.json
   ```
   起 Execute:按开篇起法 spawn 独立 agent 并加载 skill:`execute-tdd-loop`,只把上一行刚 prepare 出的 envelope(`$STAGE_ROOT/execute/envelope.json`)递给它。上面 prepare 的 `--inputs` 必须用双引号,让 shell 展开 `$STAGE_ROOT`;单引号会把字面量塞进信封。Execute 收尾必须自己跑 check-complete 到返 0(见 execute-tdd-loop 步骤 6)。它返回后,orchestrator 再跑一次:
   ```
   $PEV context check-complete --handoff $STAGE_ROOT/execute/handoff.json --outputs '<execute 登记的产出键>' --inputs '<execute 认领的计划任务键>'
   ```
   键取自 execute 的 handoff(outputs 键 + coverage 键),值填 `1` 占位。非 0 直接挡下,不进 Verify。

5. `$PEV state set-phase --path $STAGE_ROOT/state.json --phase verify`,起 Verify,**默认就地修复**。分两种阶段:
   - 配了 verify skill 的阶段(gate 靠 agent 判断、非纯脚本):先 prepare 信封,再起 verify agent。
     ```
     $PEV launch prepare --stage <stage> --phase verify --run-id <runId> --round <round> --artifact-root $STAGE_ROOT --inputs "{\"execute_result\":\"$STAGE_ROOT/execute/result.json\",\"execute_handoff\":\"$STAGE_ROOT/execute/handoff.json\"}" --phase-dir $STAGE_ROOT/verify --envelope-out $STAGE_ROOT/verify/envelope.json
     ```
     这一步和 plan/execute 对称:prepare 回填 resultPath/checkpointPath,把上游 execute 的 result 和 handoff 经 inputs 挂给 verify。然后按开篇起法 spawn 独立 agent 并加载 skill:`verify-tdd-loop`,只把上一行刚 prepare 出的 envelope(`$STAGE_ROOT/verify/envelope.json`)递给它。它的证据片段写 `$STAGE_ROOT/verify/round-<round>/`。verify 发现问题优先原位修,脚本重跑真 checker,原子覆盖片段。不为每个问题弹回 execute——缩短链路,保住它刚建立的仓库理解。
   - 没配 verify skill 的阶段(gate 全是脚本 checker,如编码阶段):**orchestrator 亲自**遍历 `$STAGE_DEF/gate.json` 的 `required`,不起 agent。
     ```
     sh $STAGE_DEF/verifiers/<checker>.sh <产物> > $STAGE_ROOT/verify/round-<round>/<checker>.json
     ```
     `<产物>` 不是占位口号,是确定的路径:取 `$STAGE_DEF/STAGE.md` frontmatter `outputs:` 里该 checker 要验的那个 key 的值(相对路径),解析成 `$STAGE_ROOT/<该相对路径>`。校验器把它当 `$1` 读(见 verifiers 骨架 `target="$1"`)。片段必须落 `round-<round>/` 子目录,与 state 当前 round 对齐;否则第 6 步 verdict 扫不到本轮证据,判 NO_VERDICT。
5.5 Verify 收尾再跑一次:
   ```
   $PEV context check-complete --handoff $STAGE_ROOT/verify/handoff.json --outputs '{"report":1}' --inputs '{}'
   ```
   verify 不认领上游诉求,`--inputs` 传空对象 `{}`;`--outputs` 传它 add-output 的产出键(默认 `report`)。非 0 直接挡下,不进裁决。

6. **裁决**,读退出码照办:
   ```
   $PEV verdict --gate $STAGE_DEF/gate.json --fragments-dir $STAGE_ROOT/verify --state $STAGE_ROOT/state.json --proof-out $STAGE_ROOT/verify/verdict-pass.json --prev-fragments-dir $STAGE_ROOT/verify
   ```
   几个参数各司其职:`--fragments-dir` 指 `verify/`,内核只扫其下 `round-<N>/*.json`,与同级的 handoff/result/verdict-pass 互不干扰;`--proof-out` 产 F1 通过凭证,供第 7 步用;`--prev-fragments-dir` 启 C7 收敛守卫,修 A 坏 B 的非单调回归直接交人。
   退出码分支:
   - **0** → 第 7 步。
   - **1(RETRY)** → 例外路径:verify 已就地修仍不过。读 Verify result(`$STAGE_ROOT/verify/result.json`)的 `outcome` / `needs_*`,分三路(骨架只认这三态,别自造第四种):
     - `needs_replan`(根因在上游 Plan):回第 2 步带 findings 重跑 execute,重跑范围读 `needs_*` 字段缩小面。
     - `needs_user_input`(缺客户事实、subagent 问不了人):这是 Verify 侧向客户提问的注入点,对称于第 1 步 Plan 前澄清,仅 stage_kind=interactive 才走。`$PEV state set-status ... --status waiting-user`,载入 `$STAGE_DEF/prompts/clarify.md` 按 result 列出的待问项多轮问客户,答案只追加写 `$STAGE_ROOT/verify/clarify-log.jsonl`(重启先重载已答、只补没问完、绝不重问)。把答案并入下一轮 inputs,`$PEV state arm-round --path $STAGE_ROOT/state.json --target <round+1>`,**fork 全新 verify**(子 agent 不可唤醒复活,故新起而非恢复死 run,与第 2 步 fork 全新 execute 同理),回第 5 步。autonomous 阶段无客户可问,按下面第 2 码那样交人。
     - 其余(未标 outcome、或就地修可继续):回第 2 步带 findings 重跑 execute。
   - **2** → `$PEV state set-status ... --status waiting-user`,记未收敛,退出交人。
   - **3** → 报错,绝不放行。

7. `$PEV state mark-complete --path $STAGE_ROOT/state.json --proof $STAGE_ROOT/verify/verdict-pass.json --gate $STAGE_DEF/gate.json`(重复调用安全)。**F1 互锁**:必须带第 6 步 verdict 产的通过凭证 + 当时那道门,缺任一就码 10 拒绝置 completed。`human_review≠off` 时摆 handoff 给人看,默认放行。

8. 把阶段产出挂上**跨阶段总线**,再退出。下一阶段由人、外部、或元编排器触发。
   阶段的真实交付物(需求文档、trace 等)登记在 **execute** 的 handoff 里,所以从它上总线;verify 的 handoff 只有 `report`,一并挂上即可。`write-outputs` 是合并写,两条按顺序跑会累积、不冲掉:
   ```
   $PEV context write-outputs --handoff $STAGE_ROOT/execute/handoff.json --context $FEATURE_ROOT/context.json
   $PEV context write-outputs --handoff $STAGE_ROOT/verify/handoff.json  --context $FEATURE_ROOT/context.json
   ```
