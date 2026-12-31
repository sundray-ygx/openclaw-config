# cospowers 扩展机制详解

> **版本：** 2026-05-18 | 来源：cospowers v0.1.7 通用化设计文档

---

## 核心原则：Plugin Isolation

cospowers 的工作流骨架**通用不可改**，业务部门通过 `cospowers.config.json` 的叶子扩展点叠加本部门的 AI-Native 能力。

```
                     cospowers 核心骨架（通用，不可改）
                                │
            ┌───────────────────┼──────────────────┐
            │                   │                  │
      ┌─────▼──────┐     ┌──────▼──────┐    ┌──────▼──────┐
      │   部门 A   │     │   部门 B    │    │   部门 C    │
      │ B类（知识）│     │ B类（知识） │    │ B类（知识） │
      │ A类（流程）│     │ A类（流程） │    │ A类（流程） │
      └────────────┘     └─────────────┘    └─────────────┘
```

---

## 6 类扩展点

### 1. `env` — 服务端点与凭据

| 字段 | 使用的 Skill | 作用 |
|------|------------|------|
| `SPEC_DEVELOPER_SERVER_URL` | evo-knowledge-wheel、code-compliance-check、spec-commit | 知识轮毂 API |
| `DAEDALUS_URL` | requirement-analysis、system-requirement-analysis、design-spec | 产品知识库 |
| `DAEDALUS_API_KEY` | 同上 | API 鉴权 |
| `GITLAB_TOKEN` / `GITLAB_TOKEN_PATH` | spec-commit Step 8 | GitLab MR |

**优先级**：`cospowers.config.json` 非 null 值 > OS 环境变量 > 内置默认值

### 2. `kb` — 知识库 Skill 与本地路径

```json
"kb": {
  "skill": "kb-query",        // 可替换为部门知识查询 Skill
  "localPath": "doc/kb/"      // 降级时的本地知识目录
}
```

### 3. `templates` — 文档模板（6 种）

| 模板键 | 使用的 Skill |
|--------|------------|
| `ai-requirement` | requirement-analysis |
| `system-requirement` | system-requirement-analysis |
| `system-design` | design-spec |
| `subsystem-design` | subsystem-design-spec |
| `micro-design` | 未来扩展 |
| `openapi` | design-spec |

### 4. `rules` — 规范目录（3 类）

| 规范键 | 使用的 Skill |
|--------|------------|
| `design-review` | sysdesign-evaluator、subsystem-evaluator |
| `coding-standards` | code-compliance-check |
| `dfx` | design-spec、subsystem-design-spec |

### 5. `evaluators` — 质量门控（5 个）

| 评估器键 | 触发位置 | 可替换 | 可禁用 |
|---------|---------|--------|--------|
| `aireq` | requirement-analysis | ✅ | ✅（设为 false） |
| `sysreq` | system-requirement-analysis | ✅ | ✅ |
| `sysdesign` | design-spec | ✅ | ✅ |
| `subsystem` | subsystem-design-spec | ✅ | ✅ |
| `doc-quality` | 最后子系统后 | ✅ | ✅ |

### 6. `project` — 项目标识

```json
"project": {
  "product": "SCP"  // 限定知识库查询范围
}
```

---

## 两类部门沉淀

### A 类：流程型（Skill 形式，协同调用）

不替换骨架 Skill，在流程的特定衔接点被触发：

| Skill 类型 | 与骨架 Skill 的关系 | 触发时机 |
|-----------|-------------------|---------|
| **开发 Skill** | 在 writing-plans 后、执行前 | 框架/中间件的开发 SOP |
| **排障 Skill** | 在 systematic-debugging Phase 2/3 中 | 特定系统/链路的专项排查 |
| **单测 Skill** | 在 TDD RED 阶段前 | 测试框架约定、mock 边界 |
| **测试方法 Skill** | 在 writing-plans 规划测试策略时 | e2e/性能/合约测试策略 |
| **领域建模 Skill** | 在 brainstorming 阶段 | DDD/数据建模指导 |

### B 类：知识型（配置注入，自动应用）

| 子类型 | 注入方式 | 何时生效 |
|--------|---------|---------|
| **B1 自定义评估器** | evaluators.* | 质量门控时自动触发 |
| **B2 自定义规范目录** | rules.* | 代码检查/设计评审时自动读取 |
| **B3 自定义模板** | templates.* | 生成文档时自动使用 |
| **B4 知识库查询 Skill** | kb.skill | 需求分析时自动调用 |

---

## 部门 Plugin 打包规范

### 目录结构

```
<dept>-cospowers-plugin/
  ├── .claude-plugin/
  │   └── plugin.json
  ├── skills/
  │   ├── <dept>-go-service-dev/SKILL.md    # A类：开发Skill
  │   ├── <dept>-db-debugging/SKILL.md      # A类：排障Skill
  │   ├── <dept>-unit-test/SKILL.md         # A类：单测Skill
  │   ├── <dept>-aireq-evaluator/SKILL.md   # B1：评估器
  │   └── <dept>-kb-query/SKILL.md          # B4：知识库
  ├── templates/                             # B3：模板
  ├── rules/                                 # B2：规范
  └── cospowers.config.patch.json            # 配置覆盖片段
```

### 配置覆盖文件

```json
{
  "templates": {
    "system-requirement": "{{PLUGIN_ROOT}}/templates/..."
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

`{{PLUGIN_ROOT}}` 运行时替换为实际安装路径。

### 安装流程

```
1. 发布到 Git: git@git.sangfor.com:ai-native/<dept>-cospowers-plugin.git
2. 安装: /plugin install git@...
3. 应用配置: 运行 cospowers-configure 选择"导入部门Plugin配置"
4. 验证: 运行 env-conflict-checker 确认无冲突
```

---

## 边界规则

### ✅ 可以做的

- 构建部门专属 Skill（A 类）
- 替换文档模板（追加部门章节，不删除原有）
- 替换编码规范目录
- 替换/禁用质量评估器
- 接入部门知识库

### ❌ 不能做的

| 操作 | 原因 |
|------|------|
| 替换 brainstorming 等骨架 Skill | 破坏跨团队工作流一致性 |
| 向 Skill 文件中直接添加内容 | 与版本升级冲突 |
| 在 CLAUDE.md 中覆盖流程指令 | 可能绕过 HARD GATE |
| 注入 Hook 拦截 Skill 执行 | 破坏状态机 |

---

## 快速接入检查清单

```
□ Step 1  确认 cospowers >= 0.1.3 已安装
□ Step 2  运行 env-conflict-checker
□ Step 3  整理编码规范 → rules/coding-standards/
□ Step 4  整理 DFX 基线数字 → rules/dfx/（含具体数值）
□ Step 5  基于内置模板扩展文档模板
□ Step 6  编写部门评估器（至少 sysreq + sysdesign）
□ Step 7  运行 cospowers-configure 配置扩展点
□ Step 8  梳理开发 SOP → 开发 Skill
□ Step 9  梳理高频排障场景 → 排障 Skill
□ Step 10 编写单测 Skill
□ Step 11 用真实小项目验证完整流程
□ Step 12 打包为 Plugin 发布
```
