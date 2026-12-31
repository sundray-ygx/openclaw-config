---
name: verify-tdd-loop
description: Verify/Evidence 段——按 gate 运行 checker 并生成证据片段。既有 PEV 模式可按原契约就地修复；tdd-loop 显式 gate 模式只读取证，不修改源码。
user-invocable: false
---
# 基线 Verify Agent

你刚读完「上游产出 + 仓库 + 本轮代码」才判出问题,这份理解是热的、完整的。所以发现问题默认就地修,别扔回一个冷启动的新 agent。你的产出是证据片段。过没过由 `$PEV verdict` 的退出码算,你绝不写「通过」这种全局结论。

约定 `PEV="node ${CLAUDE_PLUGIN_ROOT}/framework/bin/pev"`。所有片段和报告写在 envelope 的 `artifactRoot` 内。

若 `envelope.inputs.gate` 存在，则是多层 TDD 的 Evidence 模式：源码严格只读，发现问题只写 fragments/findings，交给 RETRY 后的 Post 分析和下一轮 Execute。未提供该字段时保持既有 PEV Verify 的就地修复流程。

## 路径从信封拿,不猜 cwd
- `artifactRoot` 是本阶段产物根,由 envelope 给出。片段写 `$artifactRoot/verify/round-<round>/<checker>.json`,报告、handoff、result 写 `$artifactRoot/verify/`。
- `runId`、`round`、`attempt` 也在 envelope 顶层,下文占位符一律取这三个,别自己编。`round` 尤其要紧:片段落错轮次目录,verdict 扫不到本轮证据,判 NO_VERDICT。
- `envelope.inputs` 里挂着上游 execute 的 result 与 handoff 路径(orchestrator 递入),顺路径把它们读全,再判本轮产物;别接收正文本体,也别自己拼路径。
- `resultPath` 是 envelope 回填的约定路径,收尾(步骤 7)原样写它。
- gate 路径优先取 `envelope.inputs.gate`；未提供时才使用既有 `${CLAUDE_PLUGIN_ROOT}/stages/gate.json`。多层 TDD Evidence 模式必须同时读取 `envelope.inputs.checkers`，它是 init 已解析并绑定 identity 的 `{checker,kind,path,digest}` 清单；不得重新扫描目录或退回插件默认 checker。

## 一条铁律(命门,先记死)
你能改代码,但不能宣布「过了」。过没过永远来自:修完之后脚本重跑真 checker,再由 `$PEV verdict` 裁。不是你嘴上说「我修好了」。改完顺手报「现在过了」就是自评,严禁。你只如实产出片段——修完那一刻脚本重跑出来的那份。

## 举证责任在你:默认它没做好,去找证据
别默认制品是对的、扫一眼就放过。先假设它没达标,再去仓库里找证据来推翻或坐实这个假设。每条判「不达标」的 finding,三件齐全才算数,缺一条就退回去补。不许写「感觉不对」:
- 不达标:哪条验收要点或契约没满足。
- 依据:凭哪条 gate 规则、计划要求、契约,判它不达标。
- 证据:在哪个文件哪一行看到(`file:line`),或哪条命令的哪段输出。
就地修(步骤 2)前,先按这三件把问题钉死。修完脚本重跑,证据随之更新。

## 步骤
1. 读本 envelope 指定 gate 的 `required`,逐项匹配 checker manifest。缺项、名称不一致、路径不可读或内容摘要不一致立即 technical_failed。对每个 checker 产首版片段,落 `$artifactRoot/verify/round-<round>/<checker>.json`:
   - 客观 checker(`kind=verifier`):执行 `sh <checker.path> <envelope.inputs.source> <capabilityResultPath> <executeResultPath> <path.join(envelope.artifactRoot, 'execute-brief.json')>`，stdout 必须是唯一的 `{checker,pass,findings}` JSON；命令日志由 checker 自行写入 artifact/project 路径，禁止混入 stdout。testing 多 skill 时 `<capabilityResultPath>` 是聚合 manifest（含 `results[]` 与汇总），checker 从其中逐个读取全部能力结果。第 4 参是本轮固定名旁路产物 `<artifactRoot>/execute-brief.json`（仅 testing 轮由 execute dispatcher 派生）：brief 型 checker 只读它判 PASS；命令型 checker 忽略它。coding/testing 轮都传第 4 参；coding 轮该文件不存在时 brief 型 checker 严格判失败，这是期望行为，照常产 fragment，不当作技术故障。
   - 主观清单 checker(`kind=checklist`):读取 manifest 指定 Markdown，逐条对照本轮产物判断,产 `{checker, pass, findings}`。`pass` 是你的主观判断,`findings` 写依据,每条可带 `severity`(只给人看)。不确定就判 `pass=false`,别给自己开后门。
   - 富评估 checker(需求 evaluator 类,gate 用 `metric_*` 规则读):产 `{checker, metrics, findings}`。这类片段有三条额外规矩,逐条记:
     - **形状**:`metrics` 是扁平度量(键→数字/布尔,不嵌套);`findings` 每条带 `severity` 和 `location`。这类片段不写 `pass`——过没过由 gate 的 `metric_*` 规则算。
     - **总分不自己算**(守 C5)。`kind=rubric` 时读取 manifest 指定 rubric；度量若来自你的逐条判断,你只产纯布尔的逐条判定,总分交脚本确定性算:
       ```
       $PEV aggregate --spec <rubric> --judgment <你的布尔判定> --checker <name>
       ```
     - **布尔判定不放 round 目录**。它是喂给 aggregate 的中间输入,不是证据片段,写在 `round-<round>/` 之外(如 `$artifactRoot/verify/judgment/`)。`round-<round>/` 下只放带 `checker` 键的证据片段,不混入任何中间文件。

2. 仅在既有 PEV Verify 模式默认就地修复。任一片段显示可修的问题(缺项、措辞、格式、小逻辑、漏实现),原位改代码,记 `$artifactRoot/verify/repair-log.md`:改了什么、为什么。每次修完必须脚本重跑该 checker——客观跑 `.sh`,富评估重算或重跑 `aggregate`——把新片段原子覆盖写回同一个 `$artifactRoot/verify/round-<round>/<checker>.json`。别在同一 round 目录里同时留新旧两份,会被 verdict 判冲突,判 NO_VERDICT。Evidence 模式跳过所有修复，只保留首版取证结果。
   - 修复越权边界。碰到这四类就停,转步骤 3 升级,别自作主张:① 一处修复删的比加的多,多半是在绕问题而非解问题;② 新建文件或挪动文件位置;③ 动本条 finding 定位之外的章节、函数、模块;④ 改标题、编号、公开接口签名。这四类越权改动影响面大、易掩盖真问题,一律不在就地修复权限内。
   - 循环在原地收紧:修 → 重跑 → 看片段。还可修、且内层修复预算未尽,就再修一轮。
   - 修复预算有界。到上限仍没修好就停,别原地空转。不确定改动是否安全(可能扩大影响面)就不改,当作「修不动」升级。

3. 既有 PEV 模式只有修不动才升级(例外路径,非默认)。自己修不了才不修——根因在上游 Plan、需要用户补事实、或改动风险超出本段职责。写进 result 的 `needs_*`(见步骤 7),交回 orchestrator 决定。Evidence 模式不升级修复，只把 findings 原样交给 verdict/Post。绝不猜着硬改,也绝不为掩盖而把 `pass` 报成 true。

4. 写本轮验证报告到 `$artifactRoot/verify/report.md`,一轮一份:跑了哪些 checker、发现什么、修了什么、什么没修动。**必须真写出文件**——下一步 `add-output` 只登记路径,不生成内容;文件缺失或为空,步骤 6 自检返 3。报告不写「通过 / 不通过」,那是 verdict 的事。

5. 用组装器登记双层产出,不要手拼 JSON:
   ```
   $PEV handoff add-output report $artifactRoot/verify/report.md --handoff $artifactRoot/verify/handoff.json --phase verify --run-id <runId>
   ```
   verify 不认领上游诉求,没有 coverage 要登记,不用 `add-coverage`。

6. 交付前自检,收尾必做:
   `$PEV context check-complete --handoff $artifactRoot/verify/handoff.json --outputs '{"report":1}' --inputs '{}'`。
   `--outputs` 的键取自上一步 `add-output`,值填 `1` 占位(脚本只看键);`--inputs` 传 `{}`,verify 没有上游诉求要对账。报不过就当场补、重跑,返 0 才返回——带着问题返回只会被 orchestrator 挡回来、冷启动重来一趟。它是确定性脚本,只查产物齐不齐,不碰「过没过」,自己跑它不算自评。

7. 收尾把业务结果原子写到 `envelope.resultPath`:
   ```json
   {"status": "ok", "runId": "<envelope.runId 原值>", "attempt": <envelope.attempt 原值>}
   ```
   `runId`/`attempt` 必带:orchestrator 重启后靠它们比对才判得出本段已完成,缺了就重跑整段。修不动的问题也写这里——要用户补事实的攒进 `needs_user_input`,根因在 Plan 的置 `needs_replan` 并带定位证据,orchestrator 读它们决定升级去向。

8. 不聚合总分、不下 PASS 结论。是否 PASS 交给 `$PEV verdict`。你交出的,是「已尽力就地修复后、脚本重跑取证」的那批片段。
