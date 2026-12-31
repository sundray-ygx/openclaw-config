# Stop-and-Ask 协议详情

## 五类 Stop-and-Ask 触发条件

**STOP all operations and ask the user when**（出现以下任一情况立即停下询问用户）：

本文件是全 SOP（4 个 stage）的 Stop-and-Ask 权威清单，归为 5 类。触发点按 stage 分布：

| 类别 | 主要触发 stage |
|------|---------------|
| 类 1. 缺失真实数据 | bug-triage / bug-investigate |
| 类 2. 置信度不足 | bug-investigate / bug-fix |
| 类 3. 即将越界修改 | bug-fix |
| 类 4. 5W1H 关键维度缺失 | bug-triage / bug-investigate |
| 类 5. 崩溃实证缺失（Crash 类型无可用崩溃转储/调试环境） | bug-investigate |

### 1. 缺失真实数据

- 需要真实数据（logs、screenshots、reproduction steps）但当前没有
- 故障类型为 Integration/E2E 或 Stability，但缺少环境拓扑或系统状态快照
- TD 拉取失败且 5W1H 关键维度仍缺失（What/Where/How 任一）
- 故障间歇性发生，无法复现

### 2. 置信度不足

- Confidence < 50% 且无可继续调查的路径
- 已尝试 3 次修复仍失败（fix_attempt_count >= 3，可能是架构问题，按 Round 升级机制处理——联合排查或停工报告，禁止第 4 次修复）

### 3. 即将越界修改

- 即将修改超出已识别根因范围的代码
- 遇到无上下文的组件（不知道职责、不知道调用方）
- 分析环境与故障环境不匹配（环境差异可能影响根因结论）

### 4. 5W1H 关键维度缺失

- What（错误现象）缺失
- Where（涉及模块）缺失
- How（复现步骤）缺失

### 5. 崩溃实证缺失（Crash 类型）

- **Crash 类型 + 有崩溃转储但本机无可用调试/符号工具链**
  - 显式声明环境缺口与缺失依赖，请用户补齐工具链或提供已解析的崩溃栈；用户坚持无实证继续时，置信度上限 ≤ Medium 并在产物中标注证据等级
- **Crash 类型 + 无崩溃转储**
  - 先收集进程退出码、系统日志、监控告警、资源趋势；若这些仍不足以支撑 Crash 根因（需实证而只有推断），停下询问用户能否提供崩溃转储
- 具体调试器/符号工具由项目自行提供，插件不内置也不假定额外工具

## Do NOT 行为清单

- ❌ Guess at data you should be reading from logs or responses（猜测本应从日志/响应读取的数据）
- ❌ Propose fixes at Low confidence (< 50%)（低置信度下提修复方案）
- ❌ Skip the human confirmation gate（跳过变更确认门）
- ❌ Auto-run `git commit`/`git push` without human approval（无人工批准自动 commit/push）
- ❌ Expand fix scope beyond the root cause（修复范围超出根因）
- ❌ Continue fixing after 3 failures without user discussion（3 次失败后未与用户讨论继续修复）
- ❌ 提出与已排除假设无实质差异的"换皮重提"

## Human Partner Signals（人伙伴纠正信号）

人伙伴在排障过程中说以下话时，意味着你已偏离正确路径——立即 STOP，回到根因调查重新定位，不要继续推进：

| 人伙伴的话 | 真实含义 | 应做动作 |
|-----------|---------|---------|
| "Is that not happening?" | 你假设了但没验证 | 回到根因调查，先复现/收集证据再继续 |
| "Will it show us...?" | 你应该加诊断日志收集证据，而不是直接猜 | 回到根因调查的 Evidence Collection，加 instrumentation |
| "Stop guessing" | 你在没理解根因的情况下提修复方案 | 回到根因调查，完成 5W1H + 5-Why |
| "Ultrathink this" | 你只看表象，没质疑根本前提 | 回到根因调查，质疑基本假设，问"为什么这是这样设计的" |
| "We're stuck?"（带挫败感）| 你的方法不奏效，需要换路径 | 回到根因调查，按 Round 升级机制执行强制动作（Round 2 补信息 / Round 3 联合排查 / Round 4 停工报告）|

**这些是人伙伴的纠正信号，不是攻击——听见后立即反思当前路径，回到根因调查重新评估，不要继续在错误路径上加码。**
