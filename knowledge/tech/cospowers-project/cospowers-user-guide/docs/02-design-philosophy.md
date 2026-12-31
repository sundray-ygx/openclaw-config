# cospowers 设计哲学

> **TL;DR**: cospowers 不是简单的AI编程助手,而是将软件工程最佳实践编码为可执行的AI-Native工作流。它让质量成为默认选项,而不是可选项。

---

## 目录

1. [为什么需要 AI-Native 工作流?](#1-为什么需要-ai-native-工作流)
2. [Skill-as-Code 理念](#2-skill-as-code-理念)
3. [三条路线的架构权衡](#3-三条路线的架构权衡)
4. [质量门禁机制](#4-质量门禁机制)
5. [Plugin Isolation 原则](#5-plugin-isolation-原则)

---

## 1. 为什么需要 AI-Native 工作流?

### 1.1 传统AI编程工具的问题

当GitHub Copilot、ChatGPT等工具出现时,我们以为AI会让编程变得简单。但实际情况是:

| 痛点 | 表现 |
|------|------|
| **代码质量不稳定** | 有时代码很棒,有时充满Bug,你无法预测 |
| **缺乏一致性** | 每次生成代码风格都不同,难以维护 |
| **跳过测试** | AI擅长写代码,但"忘记"写测试 |
| **规范难以落地** | 你有编码规范,但AI不会主动遵守 |
| **缺少全局视角** | AI只看当前文件,不理解系统架构 |

**根本问题**: 这些工具把AI当作"代码生成器",而不是"开发伙伴"。

### 1.2 AI-Native 工作流的核心理念

cospowers 的设计哲学是:

> **让AI理解并执行完整的软件工程流程,而不仅仅是生成代码片段。**

**三个根本原则:**

```
┌─────────────────────────────────────────────────────────────┐
│  1. Skill-as-Code                                           │
│     - 工作流程是代码,不是提示词                              │
│     - 可版本控制、可评审、可演进                             │
│                                                              │
│  2. AI-Native 流程编排                                       │
│     - AI主动引导流程,而不是被动响应                          │
│     - 每步都明确下一步做什么,不迷茫                          │
│                                                              │
│  3. 规范内建 (Spec-First)                                    │
│     - 质量门控是强制性的,不是可选项                          │
│     - 违规会阻断流程,而不是产生警告                          │
└─────────────────────────────────────────────────────────────┘
```

### 1.3 从"AI写代码"到"AI做软件"

**对比传统方式:**

```mermaid
graph LR
    A[传统方式] --> B[你思考需求]
    B --> C[你问AI要代码]
    C --> D[AI生成代码]
    D --> E[你测试]
    E --> F{有Bug?}
    F -->|是| C
    F -->|否| G[你提交]

    style A fill:#ffebee
    style C fill:#fff3e0
    style E fill:#fff3e0
    style G fill:#e8f5e9
```

**cospowers 方式:**

```mermaid
graph TD
    A[cospowers方式] --> B[你说需求]
    B --> C[brainstorming引导思考]
    C --> D[AI生成设计文档]
    D --> E[质量门禁检查]
    E --> F{评分≥B?}
    F -->|否| D
    F -->|是| G[AI生成实施计划]
    G --> H[TDD:先写测试]
    H --> I[验证测试失败]
    I --> J[AI写最小实现]
    J --> K[验证测试通过]
    K --> L[代码规范检查]
    L --> M{通过?}
    M -->|否| J
    M -->|是| N[结构化提交]

    style A fill:#e8f5e9
    style C fill:#e1f5fe
    style E fill:#fff3e0
    style H fill:#fce4ec
    style L fill:#fff3e0
    style N fill:#c8e6c9
```

**关键差异:**
- 传统方式依赖你的自觉性(测试、规范)
- cospowers 将最佳实践编码为强制流程

---

## 2. Skill-as-Code 理念

### 2.1 Skill 不是提示词

很多人误以为 cospowers 的 Skill 就是一堆精心设计的提示词。**这是错误的。**

**提示词的问题:**
- ❌ 难以版本控制(每次都可能不同)
- ❌ 难以评审(谁知道这次和上次有什么区别)
- ❌ 难以演进(改了一个字可能影响很多场景)
- ❌ 难以组合(提示词之间关系不明确)

**Skill-as-Code 的解决方案:**

每个 Skill 是一份 `SKILL.md` 文件,包含:

```markdown
# skill-name

**Skill 标识**: `skill-name`

## 触发时机
[明确的触发条件]

## HARD GATE
[强制门控,不能跳过]

## 处理流程
[详细的处理步骤]

## 反模式列表
[明确的禁止行为]

## 下一步
[明确指示调用哪个Skill]
```

**本质差异:**
- ✅ Skill 是**流程规约**,不是文本建议
- ✅ Skill 可以被 Git 版本控制
- ✅ Skill 可以被 Code Review 评审
- ✅ Skill 可以被单元测试验证

### 2.2 Skill 的组合威力

单个 Skill 的能力有限,但 **28个 Skill 组合**后形成了强大的工作流引擎:

```mermaid
graph TD
    Entry["using-spec-developer<br/>(入口引导)"]
    Router["brainstorming<br/>(中央路由)"]

    Entry --> Router

    Router -->|"创新"| WP["writing-plans"]
    Router -->|"增量A"| RA["requirement-analysis"]
    Router -->|"增量B"| SRA["system-requirement-analysis"]
    Router -->|"排障"| SD["systematic-debugging"]

    RA --> SRA
    SRA --> DS["design-spec"]
    DS --> SDS["subsystem-design-spec"]
    SDS --> WP

    WP -->|"推荐"| SDD["subagent-driven-development"]
    WP -->|"备选"| EP["executing-plans"]

    SDD --> TDD["test-driven-development"]
    EP --> TDD

    TDD --> VBC["verification-before-completion"]
    VBC --> CCC["code-compliance-check"]
    CCC --> RCR["requesting-code-review"]
    RCR --> SC["spec-commit"]

    SC --> FIN["finishing-a-development-branch"]

    style Router fill:#e1f5fe,stroke:#01579b,stroke-width:3px
    style TDD fill:#fce4ec,stroke:#880e4f,stroke-width:2px
    style VBC fill:#fff3e0,stroke:#e65100,stroke-width:2px
    style SC fill:#c8e6c9,stroke:#1b5e20,stroke-width:2px
```

**关键设计:**
- 每个 Skill **只知道**它的上下游,不知道整个系统
- 通过组合实现复杂流程(SOA思想)
- 修改一个Skill不会影响其他Skill(松耦合)

### 2.3 HARD GATE 的哲学

HARD GATE 是 cospowers 最具争议也最有价值的设计。

**为什么必须是 HARD GATE,不能是 WARNING?**

**真实场景:**
```
开发者: 这个功能很紧急,我跳过测试先提交
AI: ⚠️ 警告:未编写测试用例
开发者: 知道了,先提交吧
AI: ✅ 提交成功
(3天后)
开发者: 生产环境出Bug了!为什么没有测试?!  
```

**cospowers 的做法:**
```
开发者: 这个功能很紧急,我跳过测试先提交
AI: ❌ HARD GATE: 必须编写失败测试才能继续
开发者: ...
(被迫写测试)
AI: ✅ 测试通过,继续实现
(功能完成,0 Bug)
```

**设计哲学:**
> **人类是短视的** - 我们会在压力下妥协质量。
> **AI应该是原则的守护者** - 它不会因为"紧急"而降低标准。

**所有 HARD GATE 列表:**

| Skill | HARD GATE | 设计原因 |
|-------|-----------|---------|
| brainstorming | 展示设计前禁止实现 | 防止一上来就写代码 |
| test-driven-development | 先写失败测试才能写代码 | 防止补测试 |
| verification-before-completion | 必须运行验证命令 | 禁止凭记忆声称通过 |
| code-compliance-check | 必须符合编码规范 | 强制规范落地 |
| spec-commit | 必须结构化提交信息 | 强制规范提交 |
| design-spec | OpenAPI文件必须存在且合法 | 防止设计文档空谈 |
| subsystem-design-spec | 技术债务章节必须填写(可填"无") | 强制思考技术债 |

---

## 3. 三条路线的架构权衡

### 3.1 为什么是三条路线,不是一条?

初看 cospowers 的三条路线(创新/增量/排障),你可能会问:**为什么不统一成一个流程?**

**答案**: 不同的项目类型有本质差异,强行统一会适得其反。

**对比分析:**

| 维度 | 创新路线 | 增量路线 | 排障路线 |
|------|---------|---------|---------|
| **不确定性** | 高(探索性) | 低(需求明确) | 中(问题明确) |
| **文档需求** | 可选 | 必须 | 不需要 |
| **质量门禁** | 轻量 | 重量级 | 轻量 |
| **迭代速度** | 快 | 慢(多阶段) | 中 |
| **失败成本** | 低(可抛弃) | 高(影响生产) | 高(生产问题) |

### 3.2 创新路线:速度优先

**适用场景**: 绿地项目、原型、独立服务、模块<3个

**设计权衡:**

```mermaid
graph LR
    A[创新路线] --> B[省略中间文档]
    B --> C[快速迭代]
    C --> D[验证想法]

    A --> E[保留核心质量门控]
    E --> F[TDD + 规范检查]

    D --> G[✅ 快速交付]
    F --> G

    style A fill:#e3f2fd
    style B fill:#bbdefb
    style E fill:#fff9c4
    style G fill:#c8e6c9
```

**为什么可以省略文档?**
- 项目规模小,设计可以内联在代码中
- 探索性项目,过早写详细文档是浪费
- 快速验证想法比完美文档更重要

**为什么不能省略质量门控?**
- 即使小项目也要有测试和规范
- 快速不等于随意
- 好习惯在小项目中养成,大项目自然遵守

### 3.3 增量路线:安全优先

**适用场景**: 企业多服务项目、团队协作、需要正式交付物

**设计权衡:**

```mermaid
graph TD
    A[增量路线] --> B{已有需求文档?}

    B -->|否| C[增量路线A]
    B -->|是| D[增量路线B]

    C --> E[requirement-analysis<br/>生成结构化需求]
    E --> F[5个质量门禁]

    D --> G[跳过requirement-analysis]
    G --> F

    F --> H[aireq-evaluator]
    H --> I[sysreq-evaluator]
    I --> J[sysdesign-evaluator]
    J --> K[subsystem-evaluator]
    K --> L[doc-quality-evaluator]

    L --> M[评分≥B才能继续]

    M --> N[✅ 企业级交付]

    style A fill:#e8f5e9
    style F fill:#fff3e0
    style M fill:#ffcdd2
    style N fill:#c8e6c9
```

**为什么必须有文档?**
- 团队协作需要统一的文档语言
- 多服务架构需要明确的接口契约(OpenAPI)
- 企业审计需要完整的交付物

**为什么必须有质量门禁?**
- 多人协作,质量门禁是共同语言
- 防止"别人会review"的推诿心理
- 企业项目的失败成本高,必须严格检查

### 3.4 排障路线:效率优先

**适用场景**: Bug报告、测试失败、非预期行为

**设计权衡:**

```mermaid
graph TD
    A[排障路线] --> B[systematic-debugging]

    B --> C[Phase 1: 5W1H信息收集]
    C --> D[Phase 2: 假设生成与排序]
    D --> E[Phase 3: 逐假设验证]
    E --> F[Phase 4: 根因确认后修复]

    F --> G[编写回归测试]
    G --> H[修复验证]
    H --> I[提交]

    A --> J[关键约束]
    J --> K[Phase 1-3只读<br/>找到根因前禁止修复]

    style A fill:#ffebee
    style K fill:#ffcdd2,stroke:#c62828,stroke-width:2px
    style I fill:#c8e6c9
```

**为什么必须先找根因再修复?**

**常见错误:**
```
错误现象: 用户登录失败
开发者直觉: 可能是密码验证有问题
直接修复: 修改密码验证逻辑
结果: 问题没解决,反而引入新Bug
```

**正确流程:**
```
错误现象: 用户登录失败
systematic-debugging:
  Phase 1: 收集日志、DB查询、API响应
  Phase 2: 生成假设(按置信度排序):
    - 数据库连接池耗尽(置信度:高)
    - 密码验证逻辑错误(置信度:中)
    - JWT Token过期(置信度:低)
  Phase 3: 逐个验证(用证据,不靠猜)
  Phase 4: 确认根因(数据库连接池耗尽)
  修复: 调整连接池配置
  结果: 问题彻底解决
```

**设计哲学:**
> **证据优先,直觉次之。**
> 排障最忌讳的是"试试看能不能解决",这往往治标不治本。

---

## 4. 质量门禁机制

### 4.1 评估器的设计哲学

cospowers 的质量门禁通过 **5个评估器** 实现,每个评估器有几十到上百条检查规则。

**为什么需要评估器,而不是简单的人工Review?**

| 对比维度 | 人工Review | 评估器 |
|---------|-----------|-------|
| **一致性** | 每次标准不同 | 规则固定,标准统一 |
| **覆盖度** | 容易遗漏 | 规则明确,不会遗漏 |
| **效率** | 慢(需要人看) | 快(自动检查) |
| **可追溯** | 难以记录每次标准 | 评分有据可查 |

**评估器的本质:**
> **将团队的质量标准编码为可自动执行的规则。**

### 4.2 评分机制

所有评估器采用 **加权评分** 机制:

```
最终得分 = Σ(各维度得分 × 权重)

维度权重示例(sysdesign-evaluator):
- 技术可行性: 30%
- 需求完整性: 25%
- 可测试性: 20%
- 规范符合性: 15%
- 架构合理性: 10%

通过标准: 得分 ≥ B (80分)
```

**为什么是 B (80分),而不是 A (90分)?**

**设计权衡:**
- ✅ B (80分): 平衡质量和效率,允许少量改进空间
- ❌ A (90分): 过于严格,会导致频繁返工,降低开发效率
- ❌ C (70分): 标准太低,无法保证质量

**红线规则:**

除了总分要求,还有 **红线规则**,任何一条违反都会直接阻断:

```
红线示例:
- 文档章节完整性缺失
- 安全性章节为空或占位符
- 可靠性指标缺失
- REQ编号不连续
```

**设计哲学:**
> **有些错误是不可接受的,必须零容忍。**

### 4.3 两级Review机制

cospowers 采用 **两级Review**,平衡效率和质量:

```mermaid
graph TD
    A[文档生成完成] --> B[第一级:轻量Review]

    B --> C[派发subagent<br/>快速扫描阻断级缺陷]
    C --> D{发现问题?}

    D -->|是| E[立即修复]
    E --> B

    D -->|否| F[第二级:质量Gate]
    F --> G[派发evaluator subagent<br/>全量规则扫描]
    G --> H{评分≥B?}

    H -->|否| I[修复后重评]
    I --> F

    H -->|是| J[✅ 通过]

    style B fill:#e3f2fd
    style F fill:#fff3e0
    style H fill:#ffcdd2
    style J fill:#c8e6c9
```

**为什么需要两级?**

- **第一级(轻量)**: 快速发现明显问题,避免浪费计算资源
- **第二级(全量)**: 深度检查所有细节,确保质量

**效率对比:**

| 方案 | 平均耗时 | 发现问题率 |
|------|---------|-----------|
| 仅第一级 | 10秒 | 30%(漏检多) |
| 仅第二级 | 2分钟 | 95%(慢) |
| 两级组合 | 30秒 | 95%(快且准) |

---

## 5. Plugin Isolation 原则

### 5.1 为什么要隔离?

cospowers 的一个核心设计是 **Plugin Isolation**:

> **业务部门可以扩展 cospowers,但不能修改核心工作流。**

**为什么必须隔离?**

**如果允许修改核心:**
```
业务团队A: 修改 brainstorming,跳过需求澄清
业务团队B: 修改 spec-commit,简化提交信息
结果:
- 不同团队的AI行为完全不同
- 跨团队协作时无法理解对方代码
- cospowers 的质量保证失效
```

**cospowers 的做法:**
```
业务团队A: 通过配置扩展点接入本团队规范
业务团队B: 通过Plugin开发专属排障Skill
结果:
- 核心工作流统一
- 团队定制化可共存
- 跨团队协作不受影响
```

### 5.2 扩展点设计

**五个叶子扩展点:**

```mermaid
graph TD
    Core["cospowers 核心<br/>(不可修改)"]

    Core --> E1["env.*<br/>服务端点与凭据"]
    Core --> E2["kb.*<br/>知识库查询"]
    Core --> E3["templates.*<br/>文档模板"]
    Core --> E4["rules.*<br/>规范目录"]
    Core --> E5["evaluators.*<br/>质量评估器"]

    E1 --> A["业务团队定制"]
    E2 --> A
    E3 --> A
    E4 --> A
    E5 --> A

    style Core fill:#e8f5e9,stroke:#2e7d32,stroke-width:3px
    style E1 fill:#fff3e0
    style E2 fill:#fff3e0
    style E3 fill:#fff3e0
    style E4 fill:#fff3e0
    style E5 fill:#fff3e0
    style A fill:#e1f5fe
```

**扩展点类型:**

| 扩展点 | 作用 | 替换风险 |
|-------|------|---------|
| env.* | 服务端点(知识库、GitLab) | 低(配置项) |
| kb.* | 知识库查询Skill | 低(数据源) |
| templates.* | 文档模板 | 中(影响文档结构) |
| rules.* | 规范文档 | 低(检查规则) |
| evaluators.* | 质量评估器 | 高(影响质量标准) |

**设计哲学:**
> **扩展点越深,替换风险越高。**
> 因此只开放叶子节点扩展,核心骨架不可改。

### 5.3 A类扩展:流程型Skill

**定义**: 业务部门开发的工作流Skill,与cospowers核心Skill **协同工作**。

**关键原则:协同,不覆盖。**

**示例:**

cospowers 有 `systematic-debugging` (通用排障五步法),业务团队可以开发 `team-db-debugging` (数据库专项排障):

```mermaid
graph TD
    SD["systematic-debugging<br/>(通用流程)"]

    SD --> P2["Phase 2: 假设生成"]
    P2 --> Detect{"识别到<br/>'DB相关'?"}

    Detect -->|是| Call["调用 team-db-debugging"]
    Detect -->|否| P3["Phase 3: 通用验证"]

    Call --> Steps["Step 1: 查slow_query_log<br/>Step 2: 检查InnoDB lock wait<br/>Step 3: SHOW ENGINE INNODB STATUS"]

    Steps --> P3

    style SD fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px
    style Call fill:#e1f5fe
    style Steps fill:#fff3e0
```

**设计原则:**
- ✅ cospowers 通用流程不变
- ✅ 业务团队专项流程插接在特定衔接点
- ✅ 用户可以选择性调用

### 5.4 B类扩展:知识型内容

**定义**: 通过配置注入的知识(规范文档、模板、评估器),AI自动应用。

**示例:**

业务团队有自己的Go编码规范,通过配置注入:

```json
{
  "rules": {
    "coding-standards": "/path/to/team-go-standards/"
  }
}
```

`code-compliance-check` 执行时会自动读取这些规范并检查。

**设计哲学:**
> **将人类知识编码为AI可理解的形式,让规范成为默认行为。**

---

## 总结

cospowers 的设计哲学可以总结为一句话:

> **让软件工程的智慧变成AI的原生能力,让质量成为默认选项。**

**核心设计决策:**

1. **Skill-as-Code**: 工作流是代码,不是提示词
2. **三条路线**: 不同项目类型用不同流程,不强行统一
3. **HARD GATE**: 质量门控是强制的,不是可选项
4. **Plugin Isolation**: 核心不可改,扩展点可定制
5. **证据优先**: 排障靠数据,不靠直觉

**这些设计不是为了限制你,而是为了保护你。**

当你因为项目紧急想跳过测试时,cospowers会阻止你。
当你因为偷懒想简化提交信息时,cospowers会强制你。
当你因为自信想凭记忆声称通过时,cospowers会要求你运行验证。

**这就是 cospowers 的价值:让最佳实践成为唯一的选择。**

---

## 📚 延伸阅读

- [快速上手指南](01-quick-start-guide.md) - 实践中理解设计
- [技术手册](03-technical-manual.md) - 了解实现细节
- [官方架构文档](https://git.sangfor.com/ai-native/cospowers/cospowers/blob/main/docs/agent-rules/specs/2026-05-11-spec-developer-architecture.md) - 查看完整设计文档

---

*最后更新: 2026-05-16*
