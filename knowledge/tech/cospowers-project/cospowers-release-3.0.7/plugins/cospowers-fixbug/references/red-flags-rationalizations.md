# Red Flags 与 Common Rationalizations（红旗与借口对照）

> **阶段约定**：本插件的四个阶段各司其职——`cos-bug-investigate`（根因调查 / 模式分析 / 假设与置信度）、`cos-bug-fix`（变更确认 / 实施与验证）、`cos-bug-closure`（闭环四项）。本文件是跨阶段总览，"回到根因调查"统一指回到 `cos-bug-investigate` 的根因调查步骤。

## Red Flags — 看到以下信号立即 STOP 并回到流程

出现以下想法或行为时，意味着你已偏离系统化排障路径——立即停止当前动作，回到根因调查重新定位：

| Red Flag | 真实含义 | 应做动作 |
|----------|---------|---------|
| "Quick fix for now, investigate later" | 用临时补丁掩盖问题，根因未消除 | 回到根因调查，完成 5W1H + 5-Why 找根因 |
| "Just try changing X and see if it works" | 试错式修复，没有假设和验证 | 回到假设与置信度，先 Form Single Hypothesis |
| 提出修复方案前未 trace 数据流 | 没理解数据如何流动就改代码 | 回到模式分析，先找同类正常代码 + 对比差异 |
| **"One more fix attempt"（已尝试 2+ 次仍失败）** | 3+ 次失败通常是架构问题 | 触发 Round 3 升级，与用户联合排查 |
| Paraphrasing log output 而非原样引用 | 改写日志会丢失关键细节 | 原样引用 log 文本，加引号 |
| 无真实数据就形成结论 | 凭经验猜测 | 回到根因调查的 Evidence Collection，收集真实数据 |
| 跳过 5W1H 直接看代码 | 缺少故障画面就深入代码 | 回到根因调查的 5W1H，6 维度齐全再深入 |
| 修表象而根因未知 | 头痛医头脚痛医脚 | 回到根因调查的 5-Why 找真根因 |
| **"Let me just read the code"（故障类型为 Integration/Stability/Performance）** | 静态代码分析解决不了非代码问题 | 回到根因调查收集环境数据 + 系统状态快照 |
| **"User gave TD number, let me ask them what's wrong"** | 跳过 Step 0 auto-fetch 浪费往返 | 先跑 Step 0 拉取 TD 数据预填 5W1H |
| **"Skipping confirmation, the fix is obvious"** | 跳过人工确认门违反 Iron Law | 变更确认门是必经门 |
| **"I'll commit this now and move on"** | 自动 commit 违反 Iron Law 第三条 | 等待人工确认后再 commit |
| **"Same hypothesis, just rephrased"** | 换皮重提，未增加新证据 | 回到根因调查，禁止以换皮方式绕过质量门槛 |
| **"Skipping KB routing because 'I know where the code is'"** | 跳过 KB 路由靠假设定位 | KB 路由秒级完成，比假设快且准 |
| **"Skipping KB module routing because 'I can grep the code'"** | 知识库提供模块边界与上下游调用链，比盲目 grep 更快定位 | 先跑 KB 模块路由，不可用时再降级 Grep + Glob |
| **"Let me `cat ~/.qianliu/config.json` to check the token"** | 该文件含其他服务明文 token | 用 `node -e` 输出 boolean 检查字段存在性 |
| **"闭环四项生成了，我顺手调 `td_api.js` 的 `updateDefect`/`changeStatus`/`addComment` 写回 TD"** | 禁止 agent 自动写回 TD | 闭环四项输出仅供用户人工复制到 TD |
| **"既有 bug-analysis.md 已经做完根因调查，置信度 ≥ 90%，直接进模式分析"**（Crash 且有崩溃转储）| 借先前会话产物跳过崩溃实证 | 独立用项目调试工具解析崩溃栈拿实证，再与既有产物交叉印证 |
| **"代码侧证据链已经完整（commit message + diff + 配置），不必解析崩溃栈"**（Crash 类型）| 代码侧证据是推断，崩溃栈是实证 | Crash 必须以崩溃实证为主、代码侧证据为辅 |
| **"用户在变更确认时选择了 cherry-pick 修复，等于授权跳过崩溃实证"** | 变更确认的选择不能反向授权跳过根因调查 | 崩溃实证是根因调查义务，在变更确认之前完成 |
| **"调试环境可能没就绪，先用日志推断吧"** | 未实际检查就预设未就绪 | 先实际检查环境与工具可用性，能补齐就补齐 |

**ALL of these mean: STOP. 回到根因调查。**

## Common Rationalizations — 借口对照表

| 借口 | 现实 |
|------|------|
| "Issue is simple, don't need process" | Simple issues have root causes too. |
| "Emergency, no time for process" | Systematic debugging is FASTER than guess-and-check. |
| "I see the problem, let me fix it" | Seeing symptoms != understanding root cause. |
| "One more fix attempt"（已失败 2+ 次）| 3+ failures = architectural problem. Trigger Round 3 escalation. |
| "The log probably says X" | Read the actual log. Probably != definitely. |
| "Based on my experience, it's likely Y" | Experience is the weakest evidence. Get data. |
| "Let me fix this while I'm here" | Scope creep during debugging creates new bugs. |
| "I can't reproduce it, but I know the fix" | No reproduction = no verification = no confidence. |
| "User gave TD number, I'll just ask them what's wrong" | Step 0 auto-fetches TD data. Less back-and-forth, more accurate signals. |
| "Human confirmation wastes time" | Wrong-file fixes waste more time than a 30-second review. |
| "Auto-commit is fine, the fix is verified" | Iron Law: NO COMMITS WITHOUT HUMAN APPROVAL. Verified != approved. |
| "This hypothesis is basically the same as before" | Then it IS the same. 回到根因调查, don't 换皮重提. |
| "I know where that module is" | KB routing is faster and more accurate than assumption. KB 模块路由用秒级，假设错了要花分钟级纠正。 |
| "KB is too slow, I'll grep" | KB lookup takes seconds; grep in wrong directory takes minutes. 先 KB 路由定位模块，再 grep 模块内代码。 |
| "Skipping KB module routing, I can grep the code" | 知识库提供模块边界、API、上下游依赖，是代码搜索的精度增强器。模式分析先跑 KB 模块路由；不可用或未命中时才降级到 Grep + Glob，并把降级记录写入产物。 |
| "既有 bug-analysis.md 已完成根因调查，置信度 ≥ 90%，直接进模式分析" | Crash 类型 + 有崩溃转储时，既有产物是推断不是实证。必须独立用项目调试工具解析崩溃栈，再与既有产物交叉印证。借先前会话产物跳过崩溃实证是根因调查义务的违反。 |
| "代码侧证据链完整（commit + diff + 配置），不必解析崩溃栈" | 代码侧证据是"推断为什么可能崩溃"，崩溃栈是"实证实际崩溃在哪里"，层级不同。Crash 类型必须以崩溃实证为主、代码侧证据为辅，不能用推断替代实证。 |
| "用户在变更确认时选了 cherry-pick，等于授权跳过崩溃实证" | 变更确认的用户选择只影响其后的行为。崩溃实证是根因调查义务，应在变更确认之前完成。用户选择不能反向授权跳过已应完成的根因调查步骤。 |
| "调试环境可能没就绪，先退到日志推断吧" | 未实际检查环境就预设未就绪，是规避崩溃实证的常见借口。先实际检查工具可用性，能补齐的依赖直接补齐，确实不可用才声明缺口并标注证据等级。 |

**所有借口都意味着：STOP，回到根因调查重新评估。**
