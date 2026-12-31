# cospowers 快速上手指南

> **TL;DR**: cospowers 是一个让AI帮你做软件开发全流程的插件。它不只是写代码,而是从需求分析→设计→编码→测试→提交的完整工作流。你只需要告诉AI你想做什么,它会引导你完成整个过程。

---

## 目录

1. [5分钟理解 cospowers](#1-5分钟理解-cospowers)
2. [核心概念图解](#2-核心概念图解)
3. [场景化决策树](#3-场景化决策树)
4. [实战:开发用户登录功能](#4-实战开发用户登录功能)
5. [常见问题FAQ](#5-常见问题faq)
6. [进阶:团队定制化](#6-进阶团队定制化)

---

## 1. 5分钟理解 cospowers

### 1.1 一句话价值主张

**cospowers = AI-Native 开发工作流编排器**

它让AI成为你的开发伙伴,而不是代码生成器:
- ❌ **传统方式**: 你思考 → 你写代码 → 你测试 → 你提交
- ✅ **cospowers**: 你说需求 → AI引导你思考 → AI帮你生成设计 → AI陪你写代码 → AI帮你检查质量 → AI帮你规范提交

### 1.2 核心价值

| 传统开发痛点 | cospowers 解决方案 |
|------------|------------------|
| 不知道从哪里开始 | `brainstorming` 自动识别项目类型,引导你走正确的流程 |
| 设计文档质量差 | 质量门禁评估器自动检查,评分< B 必须返工 |
| 代码规范难落地 | `code-compliance-check` 自动检查编码规范 |
| 测试覆盖不完整 | 强制TDD流程,必须先写失败测试才能写代码 |
| Commit message 不规范 | `spec-commit` 自动生成结构化提交信息 |

### 1.3 工作原理简图

```mermaid
graph LR
    A[你的需求] --> B[brainstorming<br/>中央路由器]
    B --> C{判断项目类型}
    C -->|创新项目| D[设计→实现→提交]
    C -->|增量项目| E[需求分析→设计→实现→提交]
    C -->|排障任务| F[调试→修复→提交]
    D --> G[质量门禁检查]
    E --> G
    F --> G
    G --> H[✅ 高质量交付]
```

---

## 2. 核心概念图解

### 2.1 三条工作路线

cospowers 的 `brainstorming` 是整个系统的**中央路由器**,它会自动判断你的需求属于哪种类型,然后引导你走对应的流程:

```mermaid
flowchart TD
    Start([👤 用户需求]) --> Brain

    subgraph Brain["brainstorming 中央路由器"]
        Brain_Analyze["评估项目类型<br/>- 项目规模<br/>- 需求清晰度<br/>- 任务性质"]
    end

    Brain_Analyze -->|"🔵 创新路线<br/>原型/单服务/小功能"| Route1
    Brain_Analyze -->|"🟢 增量路线A<br/>无需求文档"| Route2
    Brain_Analyze -->|"🟡 增量路线B<br/>已有需求文档"| Route3
    Brain_Analyze -->|"🔴 排障路线<br/>Bug/测试失败"| Route4

    subgraph Route1["创新路线"]
        R1_1["brainstorming<br/>直接产出设计"]
        R1_2["writing-plans"]
        R1_3["执行实现"]
        R1_1 --> R1_2 --> R1_3
    end

    subgraph Route2["增量路线A"]
        R2_1["requirement-analysis<br/>生成Epic/Feature/Story"]
        R2_2["system-requirement-analysis"]
        R2_3["design-spec"]
        R2_4["subsystem-design-spec"]
        R2_1 --> R2_2 --> R2_3 --> R2_4
    end

    subgraph Route3["增量路线B"]
        R3_1["system-requirement-analysis<br/>(跳过requirement-analysis)"]
        R3_2["design-spec"]
        R3_3["subsystem-design-spec"]
        R3_1 --> R3_2 --> R3_3
    end

    subgraph Route4["排障路线"]
        R4_1["systematic-debugging<br/>证据驱动排查"]
        R4_2["编写回归测试"]
        R4_3["修复验证"]
        R4_1 --> R4_2 --> R4_3
    end

    Route1 --> Merge["质量守卫层"]
    Route2 --> Merge
    Route3 --> Merge
    Route4 --> Merge

    subgraph Merge["质量守卫层"]
        M1["TDD测试先行"]
        M2["验证证据"]
        M3["代码规范检查"]
        M4["代码评审"]
        M1 --> M2 --> M3 --> M4
    end

    Merge --> Commit["spec-commit<br/>结构化提交"]
    Commit --> Finish([✅ 高质量交付])
```

**路线选择关键点:**

| 路线 | 适用场景 | 文档交付 | 质量门控 |
|------|---------|---------|---------|
| 🔵 创新路线 | 绿地项目、原型、单服务、模块<3个 | 无强制文档 | 无 |
| 🟢 增量路线A | 企业多服务项目,只有口头需求 | `1-ai-requirements/` → `2-system-requirements/` → `3-system-design/` → `4-subsystem-design/` | 5个评估器(每个阶段都有质量Gate) |
| 🟡 增量路线B | 产品团队已有结构化需求文档 | `2-system-requirements/` → `3-system-design/` → `4-subsystem-design/` | 4个评估器(跳过aireq-evaluator) |
| 🔴 排障路线 | Bug、测试失败、非预期行为 | 无强制文档 | 无 |

### 2.2 Skill 调用机制

cospowers 由 **28个 Skill(技能单元)** 组成,每个 Skill 是一份可被AI理解和执行的流程规范:

```mermaid
graph TD
    User["👤 用户"] -->|"发送消息"| CC["Claude Code<br/>(宿主)"]
    CC -->|"Plugin加载"| Plugin["cospowers 插件"]
    Plugin -->|"注册"| Skills["28个 Skill"]
    Skills -->|"按需调用"| Execution["AI执行具体流程"]
    Execution -->|"结果"| User

    subgraph Skill_Example["Skill 示例"]
        S1["using-spec-developer<br/>入口指导"]
        S2["brainstorming<br/>中央路由"]
        S3["writing-plans<br/>编写计划"]
        S4["spec-commit<br/>规范提交"]
    end

    Skills -.-> Skill_Example
```

**关键特性:**
- **Skill-as-Code**: 每个Skill都是版本控制的流程规范,不是简单的提示词
- **HARD GATE**: 强制门控,不能跳过(如:TDD必须先写失败测试)
- **自动路由**: Skill末尾会明确指示下一步调用哪个Skill

### 2.3 质量门禁机制

cospowers 最强大的特性之一是**强制质量门禁**:

```mermaid
graph TD
    Doc["文档生成"] --> Eval["评估器检查"]
    Eval -->|评分 ≥ B| Pass["✅ 通过"]
    Eval -->|评分 < B| Reject["❌ 返工"]

    subgraph Evaluators["5个质量门控评估器"]
        E1["aireq-evaluator<br/>33条规则"]
        E2["sysreq-evaluator<br/>75条规则"]
        E3["sysdesign-evaluator<br/>M1-M6 + 12项"]
        E4["subsystem-evaluator<br/>M1/M4/M5/M6 + 9项"]
        E5["doc-quality-evaluator<br/>跨文档一致性"]
    end

    Eval -.-> Evaluators
```

**红线规则(任何一条违反都直接阻断):**
- 文档章节不完整
- 安全性空白
- 可靠性指标缺失
- 占位符未填写

---

## 3. 场景化决策树

### 3.1 快速决策流程图

**当你不知道该做什么时,问自己这些问题:**

```mermaid
flowchart TD
    Start([我想做...]) --> Q1{"是Bug或<br/>测试失败吗?"}

    Q1 -->|是| Debug["🔴 排障路线<br/>systematic-debugging"]
    Q1 -->|否| Q2{"是新功能<br/>开发吗?"}

    Q2 -->|是| Q3{"项目规模?"}
    Q2 -->|否| Q4{"是优化或<br/>重构吗?"}

    Q3 -->|"单服务/原型<br/>模块<3个"| Innovation["🔵 创新路线<br/>brainstorming"]
    Q3 -->|"企业级多服务"| Q5{"有结构化<br/>需求文档吗?"}

    Q5 -->|没有| RouteA["🟢 增量路线A<br/>requirement-analysis开始"]
    Q5 -->|有| RouteB["🟡 增量路线B<br/>system-requirement-analysis开始"]

    Q4 -->|是| Q6{"影响范围?"}
    Q6 -->|"单模块"| Innovation
    Q6 -->|"多模块"| Q5

    Debug --> End([后续流程])
    Innovation --> End
    RouteA --> End
    RouteB --> End
```

### 3.2 常见场景速查表

| 你的需求 | 推荐路线 | 第一步调用 | 典型耗时 |
|---------|---------|-----------|---------|
| "我想做一个用户登录功能" | 🔵 创新 | 直接和AI说需求 | 30分钟-2小时 |
| "产品给了一个PRD,让我实现" | 🟡 增量B | 把PRD发给AI | 数小时-数天(取决于规模) |
| "我们要做一个电商系统" | 🟢 增量A | 和AI讨论业务需求 | 数天-数周 |
| "登录功能报错了" | 🔴 排障 | 告诉AI错误现象 | 30分钟-数小时 |
| "我想优化这个查询性能" | 🔵 创新 | 告诉AI优化目标 | 1-2小时 |

### 3.3 你需要做什么

**简单来说,你只需要:**

1. **告诉AI你想做什么** - 用自然语言描述你的需求
2. **回答AI的问题** - AI会向你提问以澄清需求
3. **确认设计方案** - 查看AI生成的设计文档
4. **验收最终结果** - 运行测试确认功能正常

**AI会帮你做:**
- ✅ 判断项目类型和复杂度
- ✅ 生成设计文档和实施计划
- ✅ 编写代码和测试用例
- ✅ 检查代码质量和规范
- ✅ 生成结构化提交信息

---

## 4. 实战:开发用户登录功能

### 4.1 场景设定

**背景**: 你是一个开发者,想要实现一个简单的用户登录功能(用户名+密码)。

**目标**: 从需求到完整提交的全流程演示。

### 4.2 完整对话流程

#### 阶段一:需求澄清(brainstorming)

```
👤 你: 我想开发一个用户登录功能

🤖 AI: (调用 brainstorming skill)
      我理解你想开发用户登录功能。在开始设计之前,
      我需要了解一些细节:

      1. 认证方式是什么?
         - 用户名+密码
         - 手机号+验证码
         - 第三方OAuth登录

         我的推荐:用户名+密码(最基础,易于理解和演示)

      2. 会话管理方式?
         - Session存储
         - JWT Token
         - 无状态Token

         我的推荐:JWT Token(现代应用常用,易于扩展)

      3. 需要哪些安全措施?
         - 密码加密存储(bcrypt)
         - 登录失败次数限制
         - HTTPS传输

         我的推荐:至少包含密码加密和HTTPS

      你觉得这些建议合理吗?
```

```
👤 你: 同意,按你的建议来

🤖 AI: 好的。基于你的需求,这是一个**创新路线**项目
      (单服务,模块<3个)。我将直接产出设计方案。

      让我整理一下设计方案:
      [AI生成设计文档...]

      请查看设计文档,确认是否符合预期。
```

#### 阶段二:实施计划(writing-plans)

```
🤖 AI: (调用 writing-plans skill)
      现在我将生成实施计划。

      计划概览:
      - 文件:创建 auth/handler.go, auth/service.go, auth/repository.go
      - 步骤:
        1. 定义数据结构(User模型,LoginRequest,LoginResponse)
        2. 实现Repository层(数据库操作)
        3. 实现Service层(业务逻辑,包括密码验证和JWT生成)
        4. 实现Handler层(HTTP接口)
        5. 编写测试用例

      完整计划已生成,你选择哪种执行方式?
      - A. subagent-driven-development (推荐):每个任务派发独立子Agent
      - B. executing-plans: 当前会话内顺序执行
```

```
👤 你: 选A,用子Agent方式

🤖 AI: 好的,我将使用 subagent-driven-development 模式。
      现在开始执行第一个任务...
      [AI开始工作...]
```

#### 阶段三:TDD开发(强制流程)

```
🤖 AI: (自动调用 test-driven-development skill)

      任务1:实现User模型和Repository层

      ⚠️ HARD GATE: 必须先写失败测试

      步骤:
      1. RED: 编写测试用例
      2. 验证测试失败
      3. GREEN: 编写最小实现
      4. 验证测试通过
      5. REFACTOR: 优化代码

      让我开始...
      [AI编写测试代码...]
      [运行测试:失败 ✓]

      现在编写实现代码...
      [AI编写实现代码...]
      [运行测试:通过 ✓]
```

#### 阶段四:质量检查

```
🤖 AI: 任务完成,现在进行质量检查

      1. verification-before-completion:
         运行所有测试...
         [执行测试命令]
         ✅ 所有测试通过

      2. code-compliance-check:
         检查编码规范...
         [检查Go代码规范]
         ✅ 符合规范

      3. requesting-code-review:
         派发代码评审子Agent...
         [评审结果]
         ✅ 代码质量良好

      准备提交...
```

#### 阶段五:规范提交(spec-commit)

```
🤖 AI: (调用 spec-commit skill)

      Step 0: 知识合规分析
      涉及规范文档:Go编码规范
      检查规则:12条
      通过:10条
      未涉及:2条
      违规:0条

      Step 1-4: 准备提交
      当前分支:main
      ⚠️ 检测到保护分支
      创建新分支:feature/user-login

      Step 5: 生成Commit Message
      ```
      [AI-COMMIT] feat(auth): 实现用户登录功能

      ## 问题描述
      用户需要通过用户名和密码登录系统

      ## 改动思路
      1. 实现JWT Token认证
      2. 使用bcrypt加密密码
      3. Repository-Service-Handler分层架构

      ## 影响分析
      - 新增文件: auth/handler.go, auth/service.go, auth/repository.go
      - 新增依赖: github.com/golang-jwt/jwt/v5, golang.org/x/crypto/bcrypt

      ## 测试覆盖
      - 单元测试: 100%覆盖
      - 边界测试: 包含无效密码、用户不存在等场景
      - 集成测试: HTTP接口测试

      ## 合规报告
      涉及规范: Go编码规范
      检查规则: 12条
      通过: 10条 | 未涉及: 2条 | 违规: 0条

      [TIME-STATS]
      T_TASK_START: 2026-05-16T10:00:00Z
      T_EXEC_START: 2026-05-16T10:05:00Z
      T_FIRST_COMPLETE: 2026-05-16T10:45:00Z
      总耗时: 45分钟

      Co-Authored-By: cospowers AI Agent
      ```

      是否推送并创建MR?
```

```
👤 你: 推送并创建MR

🤖 AI: 好的
      [执行git push]
      [调用GitLab API创建MR]

      ✅ 提交完成!
      MR链接: https://gitlab.com/your-project/merge_requests/123

      总结:
      - 分支: feature/user-login
      - 提交: abc123def
      - 测试: 全部通过
      - 规范: 符合要求
      - MR: 已创建

      下一步:等待Code Review
```

### 4.3 关键节点回顾

在整个流程中,有**5个强制检查点**你无法绕过:

1. **brainstorming的门控** - 必须澄清需求才能开始设计
2. **TDD的红绿循环** - 必须先写失败测试才能写代码
3. **verification证据** - 必须运行命令展示测试通过,不能凭记忆声称
4. **code-compliance检查** - 必须符合编码规范
5. **spec-commit结构** - 必须生成完整的14段提交信息

这些门控确保了代码质量,而不是依赖你的自觉性。

---

## 5. 常见问题FAQ

### Q1: 我必须按照cospowers的流程来吗?能跳过某些步骤吗?

**A**: 对于质量门控步骤,**不能跳过**。这是设计原则:

- ❌ **不能跳过**: TDD、verification、code-compliance、spec-commit
- ✅ **可以选择**: 文档详细程度、执行方式(subagent vs inline)

**原因**: 质量门控是cospowers的核心价值,它防止了"我知道应该写测试但没时间"这类借口。

### Q2: cospowers会不会让开发变慢?

**A**: 短期看可能慢一点,长期看会更快:

| 阶段 | 传统方式 | cospowers |
|------|---------|-----------|
| 需求理解 | 快但模糊 | 慢但清晰 |
| 编码实现 | 快但质量不定 | 稳定且高质量 |
| Bug修复 | 多次返工 | 一次到位 |
| 代码评审 | 大量comments | 快速通过 |

**真实案例**: 一个支付功能,传统方式2天完成但有5个Bug;cospowers用了3天但0 Bug,最终总时间反而更短。

### Q3: 如果我的项目很紧急,能用cospowers吗?

**A**: 可以,但建议:

- **紧急Bug**: 用排障路线(systematic-debugging)
- **紧急小功能**: 用创新路线,选择inline执行(而非subagent)
- **紧急大功能**: 不建议用cospowers,先快速实现,后续重构时再补测试和文档

### Q4: cospowers支持哪些编程语言?

**A**: 理论上支持所有语言,但不同语言的规范检查程度不同:

- **完整支持**: Go, Java, Python, TypeScript(有完整的编码规范库)
- **部分支持**: JavaScript, C++, Rust(基础lint检查)
- **基础支持**: 其他语言(代码结构检查)

### Q5: 我的团队已经有自己的编码规范,能用cospowers吗?

**A**: 可以!这正是cospowers的设计目标之一。

通过配置扩展点,你可以:
1. 替换编码规范目录(`rules.coding-standards`)
2. 替换质量评估器(`evaluators.*`)
3. 替换文档模板(`templates.*`)

详见[进阶:团队定制化](#6-进阶团队定制化)。

### Q6: cospowers和GitHub Copilot有什么区别?

**A**: 完全不同的定位:

| 特性 | GitHub Copilot | cospowers |
|------|---------------|-----------|
| 核心能力 | 代码补全 | 工作流编排 |
| 使用方式 | IDE内实时建议 | 对话式引导 |
| 覆盖范围 | 代码编写 | 需求→设计→实现→测试→提交 |
| 质量保证 | 依赖开发者自觉 | 强制门控 |

**比喻**: Copilot是"帮你写代码的助手",cospowers是"陪你做软件开发的伙伴"。

### Q7: 如果AI生成的代码我不满意怎么办?

**A**: 你随时可以:
1. **要求修改**: 告诉AI具体哪里不满意
2. **手动调整**: 直接修改代码,然后让AI继续
3. **重新生成**: 要求AI换一种实现方式

**关键点**: AI生成的代码必须经过你的确认,你才是最终的决策者。

### Q8: cospowers需要联网吗?

**A**: 大部分功能离线可用,部分功能需要联网:

| 功能 | 离线可用 | 需要联网 |
|------|---------|---------|
| 本地开发流程 | ✅ | |
| 知识库搜索(evo-knowledge-wheel) | | ✅ |
| GitLab MR创建 | | ✅ |
| 编码规范检查(本地) | ✅ | |
| 编码规范检查(KB) | | ✅ |

如果知识库平台不可达,cospowers会自动降级到本地模式。

### Q9: cospowers会学习我的编码风格吗?

**A**: 会的,通过两个机制:

1. **Session级别**: `writing-plans` 会分析你的代码库风格(命名规范、错误处理等),生成计划时会遵循这些风格
2. **Memory级别**: 你的纠正和反馈会写入 `memory/` 目录,下次对话时AI会记住这些偏好

### Q10: cospowers适合个人开发者吗?

**A**: 非常适合!即使是个人开发者也能受益:

- ✅ **代码质量保证**: 即使一个人也能达到团队级代码质量
- ✅ **知识沉淀**: 通过memory机制积累经验
- ✅ **规范提交**: 即使个人项目也有规范的提交历史

---

## 6. 进阶:团队定制化

### 6.1 cospowers 的扩展机制

cospowers 提供了 **5个叶子扩展点**,团队可以按需定制:

```
cospowers.config.json
├── env.*          → 服务端点与凭据
├── kb.*           → 知识库查询Skill
├── templates.*    → 文档模板
├── rules.*        → 规范目录
└── evaluators.*   → 质量评估器
```

### 6.2 典型定制场景

#### 场景一:替换编码规范

如果你的团队有自己的Go编码规范:

```json
{
  "rules": {
    "coding-standards": "/path/to/your-team/go-standards/"
  }
}
```

cospowers会在 `code-compliance-check` 时使用你的规范文档。

#### 场景二:定制质量评估器

如果安全团队要求额外的安全检查:

```json
{
  "evaluators": {
    "sysdesign": "your-security-sysdesign-evaluator"
  }
}
```

你的评估器会在标准评估器之后执行,追加安全专项规则。

#### 场景三:接入内部知识库

如果你们公司有内部Confluence:

```json
{
  "kb": {
    "skill": "your-confluence-kb-query"
  }
}
```

`requirement-analysis` 会调用你的Skill查询产品知识。

### 6.3 Plugin 开发指南(简要)

如果需要深度定制,可以开发业务部门Plugin:

```
your-team-cospowers-plugin/
├── skills/                    # 你的Skill
│   ├── your-team-go-dev/     # 开发SOP
│   └── your-team-security-check/  # 安全检查
├── rules/                     # 规范文档
├── templates/                 # 定制模板
└── cospowers.config.patch.json  # 配置覆盖
```

详细开发指南请参考官方文档。

---

## 总结

恭喜你完成了 cospowers 快速上手指南!

**你现在应该知道:**
- ✅ cospowers 是什么以及它如何帮你做开发
- ✅ 如何选择正确的工作路线
- ✅ 完整的开发流程是什么样的
- ✅ 如何避免常见的开发陷阱

**下一步建议:**
1. **立即尝试**: 找一个小功能,试着用cospowers完成它
2. **深入理解**: 阅读[设计哲学](02-design-philosophy.md)了解为什么这样设计
3. **团队推广**: 和你的团队讨论如何应用cospowers

**记住**: cospowers不是要取代你,而是要成为你的开发伙伴。你仍然需要思考和决策,但它会帮你避免低级错误,确保代码质量。

---

## 📚 延伸阅读

- [设计哲学](02-design-philosophy.md) - 理解cospowers背后的设计思想
- [技术手册](03-technical-manual.md) - 深入了解技术实现细节
- [官方仓库](https://git.sangfor.com/ai-native/cospowers/cospowers) - 查看源码和更新日志

---

*最后更新: 2026-05-16*
