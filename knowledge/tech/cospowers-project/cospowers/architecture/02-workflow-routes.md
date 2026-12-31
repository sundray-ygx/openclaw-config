# cospowers 工作流路线详析

> **版本：** 2026-05-18 | 来源：cospowers v0.1.7 架构设计文档

---

## 路线总览

所有用户请求通过 `brainstorming` 中央路由器进入，按项目类型分发到 4 条路线。所有路线最终汇聚到同一套提交层。

```
                        ┌─ 🔵 创新路线 ─────────────────────────────┐
                        │  brainstorming → writing-plans             │
                        │     → [用户选择]                            │
                        │        ├── subagent-driven-development     │
                        │        └── executing-plans                 │
                        │     → 质量守卫层 → spec-commit             │
                        │                                             │
                        │  🟢 增量路线 A（无用户需求文档）              │
用户意图 ──→ brainstorming ──┤  brainstorming → requirement-analysis  │
                        │  → system-requirement-analysis             │
                        │  → design-spec → subsystem-design-spec     │
                        │  → writing-plans → [执行] → spec-commit    │
                        │                                             │
                        │  🟡 增量路线 B（已有用户需求文档）            │
                        ├─ brainstorming → system-requirement-analysis
                        │  → design-spec → subsystem-design-spec     │
                        │  → writing-plans → [执行] → spec-commit    │
                        │                                             │
                        └─ 🔴 排障路线 ─────────────────────────────┘
                           brainstorming → systematic-debugging
                           → 质量守卫层 → spec-commit
```

---

## 路线 1：🔵 创新路线

### 触发条件

- 绿地项目、原型、独立服务
- 模块 < 3 个，范围清晰
- 不需要正式的需求/设计文档交付

### Skill 调用链

```
brainstorming（11 步完整流程）
    │ Step 1-4: 恢复上下文 → 探索项目 → 高压追问 → 评估复杂度
    │ Step 5: 评估为"创新应用" → 继续步骤 6-11
    │ Step 6: 提案 2-3 种方案（含 DFX 6 维度评估）
    │ Step 7: 分节展示设计
    │ Step 8: 写设计文档到 docs/agent-rules/specs/
    │ Step 9: Spec 自检 + 子Agent 评审
    │ Step 10: 用户评审确认
    │ Step 11: 调用 writing-plans
    ↓
writing-plans
    │ 代码库风格分析 → Skill Discovery → 计划生成
    │ 输出: plans/YYYY-MM-DD-<feature>.md
    ↓
[用户选择执行方式]
    ├── subagent-driven-development（推荐）
    └── executing-plans（内联）
    ↓
质量守卫层（每任务循环一次）
    ├── test-driven-development（RED→GREEN→REFACTOR）
    ├── verification-before-completion（证据验证）
    ├── code-compliance-check（规范检查 + lint）
    └── requesting-code-review（子Agent 评审）
    ↓
spec-commit
    │ 知识合规 → 保护分支检测 → 14段 message → commit → push → 可选 MR
    ↓
finishing-a-development-branch
```

### 数据流（文件级）

| 步骤 | 输出文件 |
|------|---------|
| brainstorming 设计 | `docs/agent-rules/specs/YYYY-MM-DD-<topic>-design.md` |
| writing-plans | `docs/agent-rules/plans/YYYY-MM-DD-<feature>.md` |
| code-compliance-check | `docs/agent-rules/cospowers/output/compliance-cache.json` |
| spec-commit | git commit（14 段 message） |

### 质量门控

此路线**无独立 evaluator 门控**，设计质量由 brainstorming 的子Agent 评审 + 用户确认保证。

---

## 路线 2：🟢 增量路线 A（无需求文档）

### 触发条件

- 企业级、多服务、团队协作项目
- 用户仅有原始想法、会议记录、口头需求或非正式 PRD
- 需要正式的需求/设计文档交付

### Skill 调用链

```
brainstorming
    │ Step 5: 评估为"增量项目"
    │ 询问：是否已有书面需求文档？
    │ 回答：没有 → 路线 A
    ↓
requirement-analysis（14 步）
    │ Step 1-8: 收集背景 → 查询产品知识库 → 探索代码库 → 澄清 → 分级
    │ Step 9: 分解为 Epic → Feature → Story 三层结构
    │ Step 10: 展示分解树 → 用户确认
    │ Step 11: 写需求文档
    │ Step 12: 快速预检（结构完整性）
    │ Step 13: 🚪 aireq-evaluator（33 条规则 + 4 红线，≥ B 才通过）
    │ Step 14: 用户评审确认
    ↓
system-requirement-analysis
    │ 深化为系统需求文档
    │ 每个 REQ-XXX + Given-When-Then（5 种场景类型）
    │ 第一级：system-requirement-reviewer 子Agent（阻断级缺陷）
    │ 第二级：🚪 sysreq-evaluator（75 条规则 + 3 红线，≥ B 才通过）
    ↓
design-spec（两阶段）
    │ 阶段一：系统级设计文档（7 个子文档）
    │   增量对齐检查点：架构 → 数据架构 → DFX → 部署
    │ 阶段二：OpenAPI Spec
    │   HARD GATE：YAML 合法 + 每子系统至少一个端点
    │ 第一级：design-document-reviewer 子Agent
    │ 第二级：🚪 sysdesign-evaluator（M1-M6 + 12 SYS- + 3 红线，≥ B）
    ↓
subsystem-design-spec（每个子系统独立调用一次）
    │ 对每个子系统：读取系统设计 + OpenAPI → 收集实现约束
    │ 产出：职责边界、接口、时序图、SQL DDL、异常矩阵、DFX
    │ 第一级：design-document-reviewer 子Agent
    │ 第二级：🚪 subsystem-evaluator（M1/M4/M5/M6 + 9 SUB- + FMEA + 3 红线）
    │ 🚪 doc-quality-evaluator（仅最后一个子系统触发，跨文档一致性）
    ↓
writing-plans → [执行] → 质量守卫层 → spec-commit
    （后续与创新路线相同）
```

### 数据流（文件级）

```
1-ai-requirements/output/YYYY-MM-DD-<project>-requirements.md
    ↓
2-system-requirements/output/YYYY-MM-DD-<project>/（ch01~ch09）
    ↓
3-system-design/output/YYYY-MM-DD-<project>/（7 子文档 + openapi.yaml）
    ↓
4-subsystem-design/output/YYYY-MM-DD-<project>/<subsystem>/
    ↓
plans/YYYY-MM-DD-<project>/<service>-plan.md
```

### 质量门控

**5 道门控全部触发：**
aireq-evaluator → sysreq-evaluator → sysdesign-evaluator → subsystem-evaluator → doc-quality-evaluator

---

## 路线 3：🟡 增量路线 B（已有需求文档）

### 触发条件

- 产品团队已产出结构化需求文档
- 文档含编号章节、功能分类、验收条件等（至少 2 项）
- 不需要重复分析用户需求

### 与路线 A 的差异

```
路线 A: brainstorming → requirement-analysis → system-requirement-analysis → ...
路线 B: brainstorming → system-requirement-analysis → ...（跳过 requirement-analysis）
```

**brainstorming 的判断逻辑：**
> 询问用户："你已经有书面需求文档了吗？"
> 回答"有" → 告知用户："已有用户需求文档，直接进入系统需求分析" → 调用 system-requirement-analysis

### 质量门控

**4 道门控：**（跳过 aireq-evaluator）
sysreq-evaluator → sysdesign-evaluator → subsystem-evaluator → doc-quality-evaluator

---

## 路线 4：🔴 排障路线

### 触发条件

- Bug 报告
- 测试失败
- 非预期行为
- 用户描述的是"修复"而非"创建"

### Skill 调用链

```
brainstorming
    │ Step 5: 评估为"排障"
    ↓
systematic-debugging（铁律：找到根因前禁止修复）
    │
    │ Step 0: 搜索知识库（evo-knowledge-wheel）
    │   → 已知解直接应用，不再走后续步骤
    │
    │ Phase 1（只读）: 5W1H 信息收集
    │   What/When/Where/Who/Why/How → 建立症状基线
    │
    │ Phase 2（只读）: 假设生成与排序
    │   按置信度排序，证据不足时停止并询问
    │
    │ Phase 3（只读）: 逐假设验证
    │   实证方法：日志/DB查询/API响应，禁止猜测
    │   证据层次：真实数据 > 代码分析 > 文档 > 经验猜测
    │
    │ Phase 4: 根因确认后实施修复
    ↓
test-driven-development
    │ 为 Bug 编写回归测试（先写失败测试 → 实现 → 验证）
    ↓
verification-before-completion
    │ 提供修复实证（必须是当前消息中新运行的验证命令）
    ↓
spec-commit（[FIX] 类型）
    │ commit message 使用 [FIX] 标签
    ↓
（可选）evo-knowledge-wheel
    │ 如果解决方案有复用价值，贡献到知识库
```

### 与其他路线的关键差异

1. **Phase 1-3 严格只读**：在确认根因前禁止修改任何代码
2. **知识库优先**：Step 0 先搜已知解，命中则跳过整个调查流程
3. **无需 evaluator 门控**：Bug 修复不产出需求/设计文档
4. **贡献机制**：修复完成后可选择将解决方案贡献到知识库

### 证据层次（严格遵守）

```
真实数据（日志/API响应/DB查询结果）
    > 代码静态分析
        > 文档描述
            > 经验猜测（最弱，必须标注为猜测）
```

---

## 共享组件

### 质量守卫层（路线 1/4 使用，路线 2/3 的执行阶段也使用）

每完成一个实现任务，循环执行以下检查：

```
① test-driven-development
   RED → 写失败测试
   GREEN → 最小实现使测试通过
   REFACTOR → 清理，保持绿色

② verification-before-completion
   在当前回复中运行验证命令
   C1: 新测试文件通过
   C2: 关联模块的现有测试通过

③ code-compliance-check
   KB 语义规范检查（逐文档子Agent）
   Lint 自动修复
   写 compliance-cache.json

④ requesting-code-review
   派发独立 code-reviewer 子Agent
   检查结构/场景覆盖/DFX
   PASS 或 FAIL
```

### 提交层（所有路线共用）

```
spec-commit（8 步）
    Step 0: 知识合规分析
    Step 1: 收集上下文
    Step 2: 保护分支检测
    Step 3: 创建新分支（必要时）
    Step 4: 逐文件暂存
    Step 5: 组装 14 段 Message
    Step 6: Pre-commit Hook
    Step 7: 执行 Commit
    Step 8: Push + 可选 MR
```

### 执行选择（路线 1/2/3 共用）

| 模式 | Skill | 特点 |
|------|-------|------|
| **子 Agent 驱动（推荐）** | `subagent-driven-development` | 每任务独立 Agent，双重门控，快速迭代 |
| **内联执行** | `executing-plans` | 当前 session 顺序执行，同样有逐任务 Review |

---

## 路线对照速查表

| 维度 | 🔵 创新 | 🟢 增量A | 🟡 增量B | 🔴 排障 |
|------|---------|---------|---------|---------|
| 触发条件 | 绿地/原型/单服务 | 多服务，无需求文档 | 已有结构化需求 | Bug/测试失败 |
| 入口 Skill | brainstorming（全流程） | brainstorming → requirement-analysis | brainstorming → system-requirement-analysis | brainstorming → systematic-debugging |
| 需求分析 | ❌ 跳过 | ✅ requirement-analysis | ❌ 跳过 | ❌ 跳过 |
| 系统需求 | ❌ 跳过 | ✅ system-requirement-analysis | ✅ system-requirement-analysis | ❌ 跳过 |
| 系统设计 | ❌ 跳过（brainstorming内完成） | ✅ design-spec | ✅ design-spec | ❌ 跳过 |
| 子系统设计 | ❌ 跳过 | ✅ subsystem-design-spec | ✅ subsystem-design-spec | ❌ 跳过 |
| evaluator 门控 | 0 道 | 5 道 | 4 道 | 0 道 |
| 设计产出 | micro-design-template | 完整需求+设计链 | 完整需求+设计链 | 无 |
| 知识库搜索 | 可选（探索阶段） | ✅（需求+设计阶段） | ✅（需求+设计阶段） | ✅（Step 0 强制） |
| 知识贡献 | 可选 | 可选 | 可选 | ✅（修复后建议贡献） |
| 提交类型 | [AI-COMMIT] | [AI-COMMIT] | [AI-COMMIT] | [FIX] |
