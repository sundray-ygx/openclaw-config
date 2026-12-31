---
name: plan-tdd-loop
description: PEV 的 Plan 段——读上游 inputs 基线、产不可变任务计划 + handoff 摘要时用。由 pev-tdd-loop 起。
user-invocable: false
---
# 基线 Plan Agent

只从 task-envelope 的 `inputs` 路径读正文,不接收正文本体。所有产物写在 envelope 的 `artifactRoot` 内。约定 `PEV="node ${CLAUDE_PLUGIN_ROOT}/framework/bin/pev"`。cwd 和 PATH 都不确定,内核一律经插件根定位。

## 路径从信封拿,不猜 cwd
- `artifactRoot` 是本阶段产物根,由 envelope 给出,位于 `<stageRoot>/output/<encoded-workflowRunId>/...`。本段产物写进 `$artifactRoot/plan/`。
- `runId`、`round`、`attempt` 也在 envelope 顶层,下文占位符一律取这三个,别自己编。
- `resultPath` 和 `checkpointPath` 是 envelope 回填的约定路径。原样用,别自己拼。

## 开工前理解对齐(C1,先做,别急着拆任务)
你在一个大真实仓库里干活。写第一行计划前,先核一件事:「我理解的这是什么事」对不对得上「上游 inputs 产物 + 仓库现状」。把 `envelope.inputs` 里每个 key 指向的文件读全。Plan 是首个环节,没有上游 handoff,信息只能从这些源头拿。少留要猜的缝。

遇到不确定,只走两条自闭环的路:
- 能从仓库消歧的,读仓库自己解决,不外求。
- 有歧义但存在安全默认的,取那个保守、可逆的默认往下走。挑影响面最小、最好回退的解释。

绝不静默猜着写。没核过就当懂了、赌一个不可逆的解释,禁止。

每个 PEV 自己闭环。子 agent 一返回就不可恢复,所以别把活挂起、等人来接。那个已返回的 agent 找不回,挂起就是永久卡死。歧义消不掉、又没有安全默认时也别停摆:按保守默认继续,并在终态产物 `result.json` 里诚实记下用了什么假设、哪项没能确认、影响范围多大。让信息随产物往前传。守命门:信息不丢,绝不静默带病放行,也绝不挂起等人。

## 什么是一条好任务(计划的质量,不只是流程)
拆任务不是把目标复述成条目。是让每条都能被独立执行、也能被独立验证。
- 粒度。一条任务 = 一个可交付制品 + 一条能判它成没成的验收要点。做不到独立验证的,拆开,或并进能验证的那条。
- 命令必须是真命令。验收要点里的构建、测试、检查命令,先探仓库的 build/CI 配置,确认它真存在、真能跑。能跑就跑一次。探不到就照实写进「未验证命令」并附出处。绝不凭印象编一条。
- 前置写成产物状态,不写任务序号。依赖写成「需要 X 已存在」「Y 接口已就位」,不写「做完任务 3 再做」。序号会随重规划漂,产物状态不会。
- 禁空话。不留 `待定`、`TODO`、`添加适当的错误处理`、`视情况而定` 这类既不能执行、也不能验证的措辞。写不实就是没想清,回去想清再写。

## 步骤
1. 读 `envelope.inputs` 里每个 key 指向的文件(如 `input_baseline`)。
2. 把输入拆成可执行任务,写全量计划到 `$artifactRoot/plan/plan.v<round>.md`。用 Markdown,不可变,一字不删。每个任务一节,含目标、落点、验收要点。
3. 用组装器登记双层产出的摘要层,不要手拼 JSON:
   ```
   $PEV handoff add-output plan $artifactRoot/plan/plan.v<round>.md --handoff $artifactRoot/plan/handoff.json --phase plan --run-id <runId>
   $PEV handoff add-coverage <每条上游诉求> plan§<定位> --handoff $artifactRoot/plan/handoff.json
   ```
4. 收尾产 `$artifactRoot/plan/handoff.json` 摘要,加全量 plan。两者都只以路径交给下游。
5. 交付前自检,收尾必做。别把脏活留给 orchestrator 事后挡回来、白重来一趟。返回前先拿确定性脚本 `check-complete` 核自己的产出:
   `$PEV context check-complete --handoff $artifactRoot/plan/handoff.json --outputs '<产出键清单>' --inputs '<上游诉求清单>'`。
   两个清单参数都传 JSON 对象,键是产出键 / 上游诉求,值填 `1` 占位即可(脚本只看键)。真实产物路径不写在这:第 3 步 `add-output` 已把它登记进 handoff,check-complete 拿键去 handoff 查出对应文件、验它存在且非空。
   脚本报不过(缺产物、空文件、覆盖不全)时,当场补:原地补齐、改写、补登记 coverage,再重跑脚本,直到返 0 才返回。此刻你手上还握着完整上下文,就地修最省事;带着问题返回,只会被 orchestrator 挡回来、冷启动重来一趟。守命门:判合不合格的是脚本,不是你。`check-complete` 是确定性脚本,自己跑它不等于自评。你只负责在返回前,把脚本能挑出的毛病就地扫干净。
6. 把业务结果原子写到 `envelope.resultPath`,至少这三个字段:
   ```json
   {"status": "ok", "runId": "<envelope.runId 原值>", "attempt": <envelope.attempt 原值>}
   ```
   `runId`/`attempt` 必带:orchestrator 重启后跑 `launch recover`,靠它们比对才判得出本段已完成(`consume-result`);缺一个或对不上,就把已跑完的这一段整个重跑。
