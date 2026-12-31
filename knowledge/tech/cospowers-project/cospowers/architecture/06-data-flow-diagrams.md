# cospowers 关键数据流图

> **版本：** 2026-05-18 | 来源：cospowers v0.1.7

---

## 1. 全局工作流数据流

```mermaid
flowchart TD
    USER(["👤 用户意图"])

    subgraph ENTRY["入口组"]
        USD["using-spec-developer<br/>行为指南"]
        SC["session-context<br/>上下文管理"]
        BS["brainstorming<br/>中央路由器"]
    end

    subgraph REQ["需求组"]
        RA["requirement-analysis<br/>口头需求 → Epic/Feature/Story"]
        SRA["system-requirement-analysis<br/>需求 → REQ-XXX + Given-When-Then"]
    end

    subgraph DESIGN["设计组"]
        DS["design-spec<br/>系统设计 + OpenAPI"]
        SDS["subsystem-design-spec<br/>子系统设计"]
    end

    subgraph PLAN["规划执行组"]
        WP["writing-plans<br/>实施计划"]
        SDD["subagent-driven-development"]
        EP["executing-plans"]
    end

    subgraph QUALITY["质量守卫层"]
        TDD["test-driven-development"]
        VBC["verification-before-completion"]
        CCC["code-compliance-check"]
        RCR["requesting-code-review"]
    end

    subgraph COMMIT["提交组"]
        SPC["spec-commit<br/>14段 Message"]
        FIN["finishing-a-development-branch"]
    end

    subgraph GATE["质量门控"]
        AE["aireq-evaluator"]
        SE["sysreq-evaluator"]
        DE["sysdesign-evaluator"]
        SUBE["subsystem-evaluator"]
        DQE["doc-quality-evaluator"]
    end

    USER --> ENTRY --> BS

    BS -->|"🔵创新"| WP
    BS -->|"🟢增量A"| RA
    BS -->|"🟡增量B"| SRA
    BS -->|"🔴排障"| DBG["systematic-debugging"]

    RA -->|"docs/1-ai-requirements/"| AE --> SRA
    SRA -->|"docs/2-system-requirements/"| SE --> DS
    DS -->|"docs/3-system-design/ + openapi.yaml"| DE --> SDS
    SDS -->|"docs/4-subsystem-design/"| SUBE --> DQE --> WP

    WP --> SDD
    WP --> EP
    SDD --> QUALITY
    EP --> QUALITY

    TDD --> VBC --> CCC --> RCR --> SPC --> FIN
    DBG --> TDD --> VBC --> SPC
```

---

## 2. 会话上下文生命周期

```mermaid
stateDiagram-v2
    [*] --> SessionStart: Hook触发
    SessionStart --> Inventory: 加载session-context
    Inventory --> Resume: 有active-*.md且相关
    Inventory --> NewTask: 无活跃任务
    Resume --> Active: 恢复上下文
    NewTask --> Active: 创建新active-<task>.md

    Active --> ImmediateWrite: 关键事件\n(纠正/决策/步骤完成)
    ImmediateWrite --> Active: 写入memory/或active-*.md

    Active --> Compact: 上下文窗口缩小
    Compact --> SessionStart: SessionStart hook重新触发

    Active --> SessionEnd: 任务完成/session结束
    SessionEnd --> Archive: 有价值经验→memory/
    SessionEnd --> Cleanup: 删除active-*.md
    Archive --> [*]
    Cleanup --> [*]
```

---

## 3. 知识合规缓存链

```mermaid
sequenceDiagram
    participant EP as executing-plans
    participant CCC as code-compliance-check
    participant Cache as compliance-cache.json
    participant SPC as spec-commit

    EP->>CCC: 每任务完成后调用

    CCC->>CCC: KB语义检查（逐文档子Agent）
    CCC->>CCC: Lint自动修复
    CCC->>Cache: 写入检查结果

    Note over Cache: {timestamp, head_commit,<br/>checked_files, results}

    EP->>SPC: 任务完成后提交

    SPC->>Cache: 读取缓存
    alt 缓存有效（HEAD未变 && <24h）
        Cache-->>SPC: 返回缓存结果
        SPC->>SPC: 跳过已检查文档
    else 缓存无效（新commit/过期）
        Cache-->>SPC: 缓存过期
        SPC->>SPC: 全量重新检查
    end

    SPC->>SPC: 知识合规报告写入commit message
```

---

## 4. 时间打点传递链

```mermaid
sequenceDiagram
    participant WP as writing-plans
    participant TS as time-stats.log
    participant EP as executing-plans/SDD
    participant SPC as spec-commit

    WP->>TS: T_TASK_START（计划生成完成）

    EP->>TS: T_EXEC_START（开始第一个任务前）

    loop 每个任务
        EP->>EP: 执行任务 + 质量守卫
    end

    EP->>TS: T_FIRST_COMPLETE（所有任务完成）

    SPC->>TS: 读取全部打点
    SPC->>SPC: 计算[TIME-STATS]块写入commit message
```

---

## 5. 质量门控流水线（增量路线）

```mermaid
flowchart LR
    subgraph STEP1["requirement-analysis"]
        A1["文档产出"]
        A2["aireq-evaluator<br/>33条 + 4红线"]
        A1 --> A2
    end

    subgraph STEP2["system-requirement-analysis"]
        B1["文档产出"]
        B2["子Agent轻审"]
        B3["sysreq-evaluator<br/>75条 + 3红线"]
        B1 --> B2 --> B3
    end

    subgraph STEP3["design-spec"]
        C1["系统设计产出"]
        C2["子Agent轻审"]
        C3["sysdesign-evaluator<br/>M1-M6+12SYS + 3红线"]
        C4["OpenAPI产出"]
        C1 --> C2 --> C3 --> C4
    end

    subgraph STEP4["subsystem-design-spec"]
        D1["子系统1设计"]
        D2["subsystem-evaluator"]
        D3["子系统2设计"]
        D4["subsystem-evaluator"]
        D5["..."]
        D6["最后子系统设计"]
        D7["subsystem-evaluator"]
        D8["doc-quality-evaluator<br/>（仅一次）"]
        D1 --> D2
        D3 --> D4
        D6 --> D7 --> D8
    end

    A2 -->|"≥B"| STEP2
    B3 -->|"≥B"| STEP3
    C3 -->|"≥B"| STEP4
    D8 -->|"pass"| WP["writing-plans"]

    A2 -.->|"<B 返工"| A1
    B3 -.->|"<B 返工"| B1
    C3 -.->|"<B 返工"| C1
    D7 -.->|"<B 返工"| D6
    D8 -.->|"fail 返工"| D6
```

---

## 6. 配置加载与降级决策树

```mermaid
flowchart TD
    START["Skill 启动"] --> READ["读取 cospowers.config.json"]

    READ --> CHECK{字段非null?}

    CHECK -->|"是"| USE_CONFIG["使用 config 值"]
    CHECK -->|"否"| CHECK_ENV{OS环境变量存在?}

    CHECK_ENV -->|"是"| USE_ENV["使用环境变量"]
    CHECK_ENV -->|"否"| USE_DEFAULT["使用内置默认值"]

    USE_CONFIG --> RUN["Skill 执行"]
    USE_ENV --> RUN
    USE_DEFAULT --> RUN

    RUN --> ACCESS{需要外部系统?}

    ACCESS -->|"否"| NORMAL["正常执行"]
    ACCESS -->|"是"| REACHABLE{系统可达?}

    REACHABLE -->|"是"| NORMAL
    REACHABLE -->|"否"| DEGRADE["降级执行"]

    DEGRADE --> D1["evo-knowledge-wheel<br/>→ 本地 memory/kb/"]
    DEGRADE --> D2["code-compliance-check<br/>→ 仅 Lint"]
    DEGRADE --> D3["spec-commit Step 0<br/>→ 跳过合规分析"]
    DEGRADE --> D4["GitLab MR<br/>→ 跳过 MR 创建"]

    D1 --> NOTE["commit message 中注明降级原因"]
    D2 --> NOTE
    D3 --> NOTE
    D4 --> COMPLETE["commit/push 正常完成"]
    NOTE --> COMPLETE
```
