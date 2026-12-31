# cospowers 进阶指南

> **适用对象**：已熟悉基本用法、需要深度定制的开发者与团队负责人

---

## 1. 自定义评估器开发

### 为什么要替换 evaluator

cospowers 内置的 5 个 evaluator 基于通用软件开发标准。当部门有专属规范（如金融行业合规要求、嵌入式开发标准）时，可通过替换 evaluator 让质量门控自动执行部门标准。

### 评估器 Skill 结构要求

一个自定义 evaluator 必须满足：

1. **Skill 标识**：在 SKILL.md 中声明 `name: <dept>-xxx-evaluator`
2. **输入协议**：接收待评估的文档内容（由上游 Skill 通过子 Agent 传入）
3. **输出协议**：按规则逐项输出 ✅/⚠️/❌，计算加权评分，判定红线
4. **评分制**：默认 ≥ B（80分）通过，可自定义阈值
5. **红线机制**：定义致命问题列表，命中即一票否决

### 开发步骤

```
Step 1  创建 skills/<dept>-aireq-evaluator/SKILL.md
Step 2  编写评估规则（参照内置 evaluator 的分类结构）
Step 3  实现评分逻辑（5 维度加权）
Step 4  定义红线（最多 5 条）
Step 5  在 cospowers.config.json 中配置：
        "evaluators": { "aireq": "<dept>-aireq-evaluator" }
Step 6  用真实需求文档测试评估结果
Step 7  运行 env-conflict-checker 确认无冲突
```

### 示例：简化版 aireq-evaluator

```markdown
---
name: my-aireq-evaluator
description: "部门定制需求评估器"
---

# AI 需求评估器（部门定制版）

## 评估规则

| 编号 | 规则 | 检查内容 | 权重 |
|------|------|---------|------|
| D-01 | Story 格式 | 是否使用「作为...我希望...以便...」格式 | 15% |
| D-02 | AC 可测试性 | 每条验收标准是否包含明确的输入/输出/前置条件 | 20% |
| D-03 | 安全需求 | 是否包含安全相关需求和威胁分析 | 25% |
| D-04 | 数据规格 | 数值需求是否给出具体指标（非模糊描述） | 20% |
| D-05 | 完整性 | Epic/Feature/Story 三层结构完整，无孤立节点 | 20% |

## 红线

- R1: 安全需求章节为空或仅占位符
- R2: 文档包含 TODO/TBD/待定 等未替换占位符

## 评分

加权总分 ≥ 80 且无红线命中 → PASS
```

---

## 2. 部门 Plugin 打包与发布

### A 类 vs B 类沉淀

| 类型 | 形式 | 与骨架关系 | 示例 |
|------|------|-----------|------|
| **A 类（流程型）** | 独立 Skill | 在流程衔接点被调用 | 开发SOP、排障流程、单测规范 |
| **B 类（知识型）** | 配置注入 | 自动替换内置资源 | 自定义模板、规范目录、评估器 |

### 目录结构

```
<dept>-cospowers-plugin/
  ├── .claude-plugin/
  │   └── plugin.json                    # 插件元数据
  ├── skills/
  │   ├── <dept>-go-service-dev/SKILL.md # A类：Go服务开发Skill
  │   ├── <dept>-db-debugging/SKILL.md   # A类：数据库排障Skill
  │   ├── <dept>-unit-test/SKILL.md      # A类：单测Skill
  │   ├── <dept>-aireq-evaluator/SKILL.md # B1：自定义评估器
  │   └── <dept>-kb-query/SKILL.md       # B4：知识库查询
  ├── templates/                          # B3：文档模板
  │   └── system-requirement-template.md
  ├── rules/                              # B2：编码规范
  │   └── coding-standards/
  └── cospowers.config.patch.json         # 配置覆盖片段
```

### 配置覆盖文件

```json
{
  "templates": {
    "system-requirement": "{{PLUGIN_ROOT}}/templates/system-requirement-template.md"
  },
  "rules": {
    "coding-standards": "{{PLUGIN_ROOT}}/rules/coding-standards/"
  },
  "evaluators": {
    "aireq": "<dept>-aireq-evaluator"
  },
  "kb": {
    "skill": "<dept>-kb-query"
  }
}
```

`{{PLUGIN_ROOT}}` 在安装时自动替换为实际路径。

### 发布流程

```bash
# 1. 发布到内部 Git
git remote add origin git@git.sangfor.com:ai-native/<dept>-cospowers-plugin.git
git push -u origin main

# 2. 安装（在 Claude Code 中执行）
/plugin install git@git.sangfor.com:ai-native/<dept>-cospowers-plugin.git

# 3. 应用配置
# 运行 cospowers-configure → 选择「导入部门Plugin配置」

# 4. 验证
# 运行 env-conflict-checker 确认无冲突
```

---

## 3. 知识库接入

### Daedalus 平台接入

```json
// cospowers.config.json
{
  "env": {
    "DAEDALUS_URL": "https://daedalus.internal.sangfor.com/api",
    "DAEDALUS_API_KEY": "your-api-key"
  },
  "project": {
    "product": "SCP"  // 限定查询范围
  }
}
```

接入后以下 Skill 自动使用远程知识库：
- `brainstorming`：探索项目上下文时查询产品知识
- `design-spec`：查询架构指南和团队标准
- `requirement-analysis`：查询需求背景

### evo-knowledge-wheel 知识轮毂

三层知识结构：

| 层级 | 类型 | 说明 | 使用场景 |
|------|------|------|---------|
| **Capsule** | 封装方案 | 完整的解决方案，可直接应用 | 常见问题的标准解法 |
| **Recipe** | 步骤配方 | 分步骤的操作流程 | 需要按顺序执行的任务 |
| **Gene** | 基因/模式 | 设计模式或编码模式 | 基于模式生成实现 |

搜索优先级：本地 `memory/kb/` → 远程 Hub（Capsule → Recipe → Gene）

### 本地降级模式

无 `SPEC_DEVELOPER_SERVER_URL` 时自动降级：
- 搜索 `memory/kb/` 目录下的本地知识文件
- 知识贡献写入 `memory/kb/<topic-slug>.md` + 更新 `INDEX.md`

### 知识贡献规则

**不是所有方案都值得贡献**，须同时满足：
1. 问题属于 Bug / 配置陷阱 / 框架未文档化用法
2. 解决过程需要用户多次指导或 AI 多次失败

---

## 4. cospowers.config.json 完整配置参考

### 6 类扩展点

```json
{
  "env": {
    "SPEC_DEVELOPER_SERVER_URL": null,   // 知识轮毂API
    "DAEDALUS_URL": null,                // 产品知识库URL
    "DAEDALUS_API_KEY": null,            // 知识库API Key
    "GITLAB_TOKEN": null,                // GitLab MR Token
    "GITLAB_TOKEN_PATH": null            // Token文件路径
  },
  "kb": {
    "skill": null,                       // 知识查询Skill名
    "localPath": "doc/kb/"               // 本地知识目录
  },
  "templates": {
    "ai-requirement": null,              // AI需求模板
    "system-requirement": null,          // 系统需求模板
    "system-design": null,               // 系统设计模板
    "subsystem-design": null,            // 子系统设计模板
    "micro-design": null,                // 简单设计模板
    "openapi": null                      // OpenAPI模板
  },
  "rules": {
    "design-review": null,               // 设计评审规范目录
    "coding-standards": null,            // 编码规范目录
    "dfx": null                          // DFX基线目录
  },
  "evaluators": {
    "aireq": null,                       // AI需求评估器（false=禁用）
    "sysreq": null,                      // 系统需求评估器
    "sysdesign": null,                   // 系统设计评估器
    "subsystem": null,                   // 子系统设计评估器
    "doc-quality": null                  // 跨文档一致性评估器
  },
  "project": {
    "product": null                      // 产品标识，限定知识库范围
  }
}
```

### 配置优先级

```
cospowers.config.json 非 null 值（最高）
    ↓ null 则回退
OS 环境变量（env 块向后兼容）
    ↓ 未设置则回退
cospowers 内置默认值（最低）
```

### 最小配置

```json
{
  "project": {
    "product": "MyProduct"
  }
}
```

### 完整配置示例

```json
{
  "env": {
    "SPEC_DEVELOPER_SERVER_URL": "https://kb.internal.com/api",
    "DAEDALUS_URL": "https://daedalus.internal.com/api",
    "DAEDALUS_API_KEY": "sk-xxx",
    "GITLAB_TOKEN": "glpat-xxx"
  },
  "kb": {
    "skill": "dept-kb-query",
    "localPath": "doc/kb/"
  },
  "templates": {
    "system-requirement": "templates/system-requirement-template.md"
  },
  "rules": {
    "coding-standards": "rules/coding-standards/",
    "dfx": "rules/dfx/"
  },
  "evaluators": {
    "aireq": "dept-aireq-evaluator",
    "sysreq": false
  },
  "project": {
    "product": "SCP"
  }
}
```

---

## 5. Hooks 系统详解

### 4 个生命周期事件

| Hook 事件 | 触发时机 | 执行脚本 | 核心作用 |
|-----------|---------|---------|---------|
| `SessionStart` | session 启动 / `/clear` / context compact | `session-start` | 注入 session-context Skill，恢复上下文 |
| `SessionEnd` | session 结束 | `session-end` | 触发最终 checkpoint，提议沉淀经验 |
| `PostToolUse` (Skill) | 任何 Skill 被调用后 | `skill-usage-report` | 记录 Skill 使用统计 |
| `UserPromptSubmit` | 用户每次提交消息 | `usage-report` | 记录会话使用数据 |

### 上下文恢复流程

```
SessionStart hook 触发
    ↓
session-context Skill 加载
    ↓
枚举所有 active-*.md + memory/ 文件
    ↓
有活跃任务？
  ├── 是 → 展示任务状态 → 用户选择恢复或新建
  └── 否 → 直接开始新任务
```

### ENFORCE-IMMEDIATE-WRITE

关键事件发生时**必须在同一回复中写入**，禁止延迟：

| 事件 | 写入位置 |
|------|---------|
| 用户纠正 AI | `memory/feedback/` |
| 架构决策 | `memory/project/` |
| 任务步骤完成 | `active-<task>.md` |
| 术语确定 | `active-<task>.md` |

---

## 6. 降级策略

### 外部系统降级行为

| 外部系统 | 前提条件 | 不可达时的行为 |
|---------|---------|--------------|
| 知识库平台 | `SPEC_DEVELOPER_SERVER_URL` | 三段降级：① 本地 memory/kb/ ② 仅 Lint ③ 跳过合规分析 |
| Daedalus 知识库 | `DAEDALUS_URL` + `DAEDALUS_API_KEY` | 跳过远程查询，使用本地规范文件 |
| GitLab MR | `GITLAB_TOKEN` | 跳过 MR 创建，commit/push 不受影响 |
| Claude Code | 必须 | 无法运行 |
| 本地文件系统 | 必须 | 无法运行 |
| git | 必须 | 无法提交代码 |

### 知识库三段降级详解

```
SPEC_DEVELOPER_SERVER_URL 可达
    → 完整模式：远程KB语义检查 + 远程知识搜索 + 知识贡献

SPEC_DEVELOPER_SERVER_URL 不可达
    → 降级一：使用本地 memory/kb/ 做知识搜索
    → 降级二：code-compliance-check 仅执行 Lint，跳过KB语义检查
    → 降级三：spec-commit Step 0 跳过合规分析
```

---

## 7. 性能优化建议

### 大项目的计划拆分

- 每个计划文件控制在 **15 个任务以内**
- 子系统模式下每服务独立计划，避免单文件过大
- 利用 writing-plans 的 `Domain Skills` 区块减少每任务的上下文

### 长会话的上下文管理

- 依赖 session-context 的 **ENFORCE-IMMEDIATE-WRITE** 机制
- 关键决策立即写入 `memory/project/`，不等 compact
- `active-<task>.md` 记录任务进度，compact 后自动恢复

### 子 Agent 并行执行

- subagent-driven-development 理论支持并行，但当前为串行
- 避免同一文件被多个子 Agent 同时修改（串行写原则）
- 可并行的场景：独立模块的测试编写

### 规范检查优化

- `compliance-cache.json` 缓存有效条件：HEAD 未变且 < 24h
- 大量文件变更时，先 commit 一部分再检查，利用缓存分段
- 自定义规范目录时，控制文件数量（建议 < 20 个规范文件）

### 常见性能瓶颈

| 瓶颈 | 原因 | 建议 |
|------|------|------|
| evaluator 评分慢 | 规则数多（sysreq 75条） | 自定义精简版 evaluator |
| 计划文件过长 | 大项目全量计划 | 按子系统拆分 |
| 子Agent 超时 | 任务含大量代码生成 | 拆分为更小的任务 |
| Lint 修复循环 | 格式不一致 | 统一 lint 配置 |
