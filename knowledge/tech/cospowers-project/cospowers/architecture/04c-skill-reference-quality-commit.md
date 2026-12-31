# cospowers Skill 解剖：质量组 + 提交组 + 辅助组

> **版本：** 2026-05-18 | 本文件覆盖 14 个 Skill

---

## 概览

| Skill | 角色 | 触发时机 |
|-------|------|---------|
| `test-driven-development` | TDD 流程 | 每个实现/bugfix 任务前强制调用 |
| `test-code-generator` | 测试代码生成 | 基于测试用例文档生成代码 |
| `verification-before-completion` | 证据验证 | 声称工作完成前强制调用 |
| `requesting-code-review` | 代码评审 | 实现完成后、合并前 |
| `code-compliance-check` | 编码规范检查 | git commit 之前 |
| `spec-commit` | 提交标准化 | 任何 git commit/push/MR 操作 |
| `systematic-debugging` | 排障流程 | brainstorming 路由到排障路线 |
| `mcp-builder` | MCP 服务器构建 | 用户需要构建 MCP 服务时 |
| `writing-skills` | Skill 编写指南 | 用户/开发者编写新 Skill 时 |
| `aireq-evaluator` | AI 需求评估 | requirement-analysis step 13 |
| `sysreq-evaluator` | 系统需求评估 | system-requirement-analysis step 4.2 |
| `sysdesign-evaluator` | 系统设计评估 | design-spec step 12 |
| `subsystem-evaluator` | 子系统设计评估 | subsystem-design-spec step 6 |
| `doc-quality-evaluator` | 跨文档一致性评估 | 最后一个子系统设计后 |

---

## 1. test-driven-development

### Skill 标识
- **name**: `test-driven-development`
- **description**: TDD——先写测试，再写实现
- **SKILL.md**: 393 行

### 触发时机
实现任何功能或 bugfix 之前强制调用（由 executing-plans / subagent-driven-development 在每个任务中触发）。

### 核心逻辑（严格的 RED-GREEN-REFACTOR 循环）

```
① RED：先写失败的测试
   - 必须覆盖正常/边界/异常场景
   - 测试代码必须完整可运行
        ↓
② 验证失败：运行测试确认它为预期原因失败
   - 不是 import 错误、语法错误等无关失败
        ↓
③ GREEN：写最小实现使测试通过
   - 最小 = 刚好让测试通过，不多不少
        ↓
④ 验证通过：运行测试确认通过，且其他测试仍通过
        ↓
⑤ REFACTOR：清理代码，保持测试绿色
```

### 反模式（明确禁止）

| 反模式 | 为什么禁止 |
|--------|----------|
| 先写代码再补测试 | 违背 TDD 的"测试驱动"核心 |
| 只写快乐路径 | 边界和异常场景是 Bug 的主要来源 |
| Mock 核心业务逻辑 | Mock 应隔离外部依赖，不应替代业务逻辑 |
| 跳过验证失败步骤 | 可能"失败"是因为语法错误而非断言失败 |

### 输入/输出
- **输入**：任务描述 + 计划中的测试要求
- **输出**：测试文件 + 实现文件

### 上游/下游
- **上游**：executing-plans、subagent-driven-development、systematic-debugging（Phase 4）
- **下游**：verification-before-completion

---

## 2. test-code-generator

### Skill 标识
- **name**: `test-code-generator`
- **description**: 从测试用例文档生成测试代码
- **SKILL.md**: 175 行

### 触发时机
基于测试用例文档生成测试代码时（通常在 executing-plans 中）。

### 核心逻辑

1. 读取测试用例文档
2. 构造真实格式的测试数据（真实 UUID、业务名称，**禁止** "test_xxx" 类占位符）
3. 生成符合项目规范的 go test / pytest 测试代码
4. 覆盖多种业务场景

### 模板

提供两种测试模板：
- `templates/grpc_test_template.md` — gRPC 服务测试
- `templates/universal_test_template.md` — 通用测试

### 关键设计决策
**为什么禁止 "test_xxx" 类占位符？** 真实格式的测试数据能更早发现格式验证、字段长度、边界值等 Bug。用 `user_order_20240101_001` 而非 `test_order` 的测试数据，在业务逻辑校验上能发现更多问题。

---

## 3. verification-before-completion

### Skill 标识
- **name**: `verification-before-completion`
- **description**: 完成前验证门禁——必须提供实证
- **SKILL.md**: 128 行

### 触发时机
声称任何工作完成、修复通过、测试通过之前**强制调用**。

### 核心逻辑（铁律）

必须在当前回复中运行验证命令并展示输出，才能声称通过。
- 验证命令不能是"上次运行"的结果——必须是**当前消息中新运行的**

### GATE 函数

| 条件 | 说明 |
|------|------|
| C1 | 新测试文件通过 |
| C2 | 关联模块的现有测试通过 |
| 通过条件 | C1 **且** C2 都满足 |

### 反模式
- "上次运行时测试通过了" ❌（必须重新运行）
- "根据代码逻辑推断应该通过" ❌（必须运行实证）
- "测试在另一个 session 中通过了" ❌（必须在当前回复中）

### 关键设计决策
**为什么如此严格？** AI 容易"自信地声称通过"——它可能在想象中运行了测试。强制要求在当前消息中展示真实输出，杜绝"假装验证"的行为。

---

## 4. requesting-code-review

### Skill 标识
- **name**: `requesting-code-review`
- **description**: 派发独立代码评审子Agent
- **SKILL.md**: 80 行

### 触发时机
完成实现任务后、合并前，由 executing-plans / subagent-driven-development 调用。

### 核心逻辑

派发独立的 `code-reviewer` 子Agent（使用 `agents/code-reviewer.md` prompt），对 `git diff` 范围内的变更进行独立评审。

检查维度：
- 代码结构
- 测试质量
- 场景覆盖
- 容错设计
- DFX 约束

评审结果：**PASS** 或 **FAIL**（含具体问题列表）。

### 关键设计决策
**为什么用独立子Agent而非自审？** 自己审查自己的代码容易"灯下黑"。独立子Agent 没有实现者的上下文和假设，更容易发现盲点。

---

## 5. code-compliance-check

### Skill 标识
- **name**: `code-compliance-check`
- **description**: 编码规范语义检查 + Lint 自动修复
- **SKILL.md**: 266 行

### 触发时机
git commit 之前，由 executing-plans / subagent-driven-development 在每任务末尾调用。

### 核心逻辑（两阶段）

**阶段一：KB 语义检查**
- 从知识库拉取当前语言的规范文档
- 逐文档派发 `kb-compliance-checker` 子Agent 检查 git diff
- 有可修复违规 → 串行修复（避免并发写冲突）
- 有阻断违规 → 人工决策

**阶段二：Lint 自动修复**
- 运行语言对应的格式化工具（gofmt、black、eslint 等）

**写缓存：** 检查通过后写入 `compliance-cache.json`

### 缓存内容
```json
{
  "timestamp": "...",
  "head_commit": "...",
  "checked_files": [...],
  "rules_checked": [...],
  "results": {...}
}
```

### 降级策略
- 无 `SPEC_DEVELOPER_SERVER_URL` → 跳过 KB 语义检查，仅执行 Lint

---

## 6. spec-commit

### Skill 标识
- **name**: `spec-commit`
- **description**: Git 提交 / 推送 / MR 创建全流程标准化
- **SKILL.md**: 1161 行（**最复杂的 Skill**）

### 触发时机
任何 git commit / git push / 创建 MR 操作时。

### 核心逻辑（8 步自动化流程）

```
Step 0: 知识合规分析
    ├── 检查 KNOWLEDGE_URL 可达性
    ├── 读取 compliance-cache.json（缓存有效则跳过）
    ├── 并行检查（多文档同时派发子Agent）
    └── 串行修复（有违规时逐个修复，避免并发冲突）
        ↓
Step 1: 收集上下文
    ├── git status / diff / branch / log
    └── Agent-Rules 版本检测
        ↓
Step 2: 保护分支检测
    └── main/master/develop/release/*/m-feature-* → 禁止直接提交
        ↓
Step 3: 创建新分支（保护分支时强制）
    └── 分支名 ≤ 50 字符
        ↓
Step 4: 逐文件暂存
    ├── 禁止 git add -A
    ├── 排除敏感文件（.env, *.key, *.pem, *.p12, id_rsa*, *.secret）
    └── 排除 agent-rules/ 目录
        ↓
Step 5: 组装 Commit Message（14 段模板）
        ↓
Step 6: Pre-commit Hook 检查
        ↓
Step 7: 执行 Commit（HEREDOC 格式保证格式化）
        ↓
Step 8: 询问推送 → 可选创建 MR
    ├── 动态提取 GitLab 域名
    └── 读 token from config / env / ~/.qianliu/config.json
```

### 14 段 Commit Message 结构

| 段 | 内容 | 必填 |
|----|------|------|
| 1 | AI 标签（`[AI-COMMIT]` 或自定义） | 是 |
| 2 | 标题（≤50 字符） | 是 |
| 3 | 空行 | 是 |
| 4 | 问题描述 | 是 |
| 5 | 改动思路 | 是 |
| 6 | 影响分析 | 是 |
| 7 | 测试内容 | 是 |
| 8 | 知识合规报告 | 条件 |
| 9 | 文件清单 | 是 |
| 10 | 变更类型标签 | 是 |
| 11 | 关联需求/Issue | 否 |
| 12 | 审核状态 | 否 |
| 13 | TIME-STATS | 条件 |
| 14 | 签名 | 否 |

### 保护措施（全部不可绕过）

- 禁止 `git push origin main/master/develop`
- 禁止 `--force` 推送
- 禁止 `git add -A`
- 禁止自动 push（须用户确认）
- 敏感文件自动排除
- agent-rules/ 目录排除

### 知识合规报告格式

commit message 中必须包含：
```
[知识合规]
涉及 N 篇规范文档，检查 M 条规则，通过 X / 未涉及 Y / 违规 Z
降级原因：（如无法访问知识库）
```

### 关键设计决策
**为什么 1161 行？** spec-commit 是整个工作流的最后一道关卡，它需要处理：
- 多种 git 场景（保护分支、普通分支、MR）
- 知识合规缓存读取与失效判断
- 14 段 commit message 的组装逻辑
- 敏感文件检测与排除
- GitLab MR 创建与 token 获取
- 各种边界情况（无变更、已提交、冲突等）

每一个保护措施都是为了防止 AI 的"便利性偏好"——AI 倾向于用最简单的方式完成操作（如 `git add -A`），但这在企业环境中是危险的。

---

## 7. systematic-debugging

### Skill 标识
- **name**: `systematic-debugging`
- **description**: 证据驱动的排障流程
- **SKILL.md**: 310 行

### 触发时机
brainstorming 路由到排障路线后立即调用。

### 核心逻辑（铁律：找到根因前禁止修复）

```
Step 0: 搜索知识库（evo-knowledge-wheel）
    → 已知解直接应用，不再走后续步骤
        ↓
Phase 1（只读）: 5W1H 信息收集
    What / When / Where / Who / Why / How → 建立症状基线
        ↓
Phase 2（只读）: 假设生成与排序
    按置信度排序，证据不足时停止并询问用户
        ↓
Phase 3（只读）: 逐假设验证
    实证方法：日志 / DB查询 / API响应（禁止猜测）
        ↓
Phase 4: 根因确认后实施修复
    → 调用 TDD 为 Bug 写回归测试
```

### 证据层次（严格遵守）

```
真实数据（日志/API响应/DB查询）
    > 代码静态分析
        > 文档描述
            > 经验猜测（最弱，必须标注为猜测）
```

### 参考文件

- `references/root-cause-tracing.md` — 根因追踪方法论
- `references/defense-in-depth.md` — 纵深防御策略
- `references/condition-based-waiting.md` — 条件等待模式
- `find-polluter.sh` — Git bisect 辅助脚本

### 关键设计决策
**为什么 Phase 1-3 严格只读？** AI（和人类）天然倾向于"看到症状就修"，但这会导致治标不治本。强制只读阶段确保在修改任何代码前，先用证据定位根因。知识库优先搜索（Step 0）则避免重复调查已知问题。

---

## 8. mcp-builder

### Skill 标识
- **name**: `mcp-builder`
- **description**: MCP 服务器创建指南
- **SKILL.md**: 328 行

### 触发时机
用户需要构建 MCP（Model Context Protocol）服务器时直接调用。

### 核心逻辑

提供两种实现路径的完整指导：

| 路径 | 技术栈 |
|------|--------|
| Python | FastMCP |
| Node/TypeScript | MCP SDK |

包含：
- 工具设计原则
- 错误处理规范
- 评估方法
- 最佳实践

### 参考文件

- `reference/mcp_best_practices.md`
- `reference/node_mcp_server.md`
- `reference/python_mcp_server.md`
- `reference/evaluation.md`

### 关键设计决策
这是一个**独立工具型 Skill**，不参与主工作流管线。但它的存在说明 cospowers 生态考虑了 MCP 集成——团队可以用 MCP 接入更多外部工具。

---

## 9. writing-skills

### Skill 标识
- **name**: `writing-skills`
- **description**: Skill 编写指南——如何编写高质量的 Skill
- **SKILL.md**: 146 行

### 触发时机
用户或开发者需要编写新 Skill 时直接调用。

### 核心逻辑

提供 Skill 编写的最佳实践：
- SKILL.md 格式规范
- 测试 Skill 的方法（通过子Agent）
- 说服力原则（参考 `references/persuasion-principles.md`）
- Anthropic 最佳实践（参考 `references/anthropic-best-practices.md`）
- Graphviz 图表约定（`references/graphviz-conventions.dot`）

### 关键设计决策
**为什么需要"如何写 Skill"的 Skill？** cospowers 的扩展机制鼓励各部门构建自己的 Skill。writing-skills 降低了 Skill 编写的门槛，确保新 Skill 的质量与核心 Skill 一致。

---

## 10-14. 五个 Evaluator Skill

这 5 个 evaluator 的详细规则和评分体系已在 `03-quality-gate-system.md` 中完整覆盖。此处补充每个 evaluator 的关键解剖维度。

### 10. aireq-evaluator

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `aireq-evaluator` |
| **SKILL.md** | 488 行 |
| **触发位置** | requirement-analysis step 13 |
| **规则来源** | 内置 33 条（REQ-AI-01~33） |
| **子 Agent** | `agents/evaluator-dispatch-prompt.md` |
| **输出格式** | 按规则逐项（✅/⚠️/❌），加权评分，红线判定 |
| **评分维度** | 结构完整性 25% + 用户故事质量 20% + AC 质量 20% + AIN 质量 20% + QS+产品规划 15% |
| **通过条件** | ≥ B (80) 且无红线命中 |
| **红线** | 孤立层级 / 安全空白 / 占位符未替换 / QS一票否决 |

### 11. sysreq-evaluator

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `sysreq-evaluator` |
| **SKILL.md** | 725 行（**最大的 evaluator**） |
| **触发位置** | system-requirement-analysis step 4.2 |
| **规则来源** | 75 条：REQ-01~38 + AIN-01~16 + FN-01~04 + IA-01~05 + SUP-01~09 |
| **子 Agent** | `agents/evaluator-dispatch-prompt.md` |
| **通过条件** | ≥ B (80) 且无红线命中 |
| **红线** | 章节完整性缺失 / 可靠性空白 / 安全性空白 |

### 12. sysdesign-evaluator

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `sysdesign-evaluator` |
| **SKILL.md** | 531 行 |
| **触发位置** | design-spec step 12 |
| **规则来源** | 规范文件动态加载（M1-M6）+ DFX/API标准 + 12 SYS- 内置项 |
| **评分维度** | 技术可行性 30% + 需求完整性 25% + 可测试性 20% + 规范符合性 15% + 架构合理性 10% |
| **通过条件** | ≥ B (80) 且无红线命中 |
| **红线** | 章节完整性 / 可靠性设计空白 / 安全性设计空白 |

### 13. subsystem-evaluator

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `subsystem-evaluator` |
| **SKILL.md** | 614 行 |
| **触发位置** | subsystem-design-spec step 6 |
| **规则来源** | 规范文件动态加载（M1/M4/M5/M6）+ 模块设计规范 + 9 SUB- 内置项 + FMEA |
| **评分维度** | 技术可行性 35% + 可测试性 25% + 需求完整性 20% + 规范符合性 15% + 架构合理性 5% |
| **通过条件** | ≥ B (80) 且无红线命中 |
| **红线** | 章节完整性 / 可靠性设计空白 / 安全性设计空白 |

### 14. doc-quality-evaluator

| 维度 | 内容 |
|------|------|
| **Skill 标识** | `doc-quality-evaluator` |
| **SKILL.md** | 157 行 |
| **触发位置** | subsystem-design-spec step 6（**仅最后一个子系统**，触发一次） |
| **检查类型** | 5 类跨文档一致性（REQ追踪/方案一致/API契约/DFX数字/子系统边界） |
| **通过条件** | pass/fail（非评分制） |
| **子 Agent** | `agents/evaluator-dispatch-prompt.md` |

### 五个 Evaluator 的共同特征

1. **全部使用子 Agent 执行**：evaluator 本身是"调度器"，实际评审逻辑在 `agents/evaluator-dispatch-prompt.md` 中
2. **全部支持替换/禁用**：通过 `cospowers.config.json → evaluators.*` 配置
3. **全部有红线机制**：红线问题不看总分直接一票否决
4. **全部输出结构化报告**：按规则逐项 ✅/⚠️/❌，便于定位问题
