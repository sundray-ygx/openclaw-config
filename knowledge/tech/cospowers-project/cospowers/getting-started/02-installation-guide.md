# 安装指南

## 前置条件

| 依赖 | 最低版本 | 检查命令 |
|------|---------|---------|
| Claude Code | 最新稳定版 | `claude --version` |
| Git | 2.30+ | `git --version` |
| Node.js | 18+ | `node --version` |

> ⚠️ cospowers 是 Claude Code 插件，**必须先安装 Claude Code**。Claude Code 是 Anthropic 提供的命令行 AI 编程工具。

---

## 安装方式

### 方式一：Claude Code Plugin（推荐）

在 Claude Code 会话中执行：

```bash
/plugin install git@git.sangfor.com:ai-native/cospowers-marketplace.git
```

安装完成后，重启 Claude Code 会话（或执行 `/clear`），插件自动生效。

### 方式二：Cursor

cospowers 提供 Cursor 兼容层：

```bash
/plugin install git@git.sangfor.com:ai-native/cospowers-marketplace.git
```

Cursor 会自动识别 `.cursor-plugin/` 目录下的配置。

### 方式三：手动安装

```bash
# 1. 克隆仓库
git clone git@git.sangfor.com:ai-native/cospowers-marketplace.git

# 2. 复制到 Claude Code 插件目录
cp -r cospowers-marketplace ~/.claude/plugins/cospowers

# 3. 验证文件完整性
ls ~/.claude/plugins/cospowers/CLAUDE.md
ls ~/.claude/plugins/cospowers/cospowers.config.json
```

---

## 配置向导

安装后，在 Claude Code 中运行配置 Skill：

```
/cospowers-configure
```

配置向导会引导你设置 `cospowers.config.json` 中的扩展点。以下是 6 类扩展点的概览：

### cospowers.config.json 扩展点

| 类别 | 配置键 | 说明 | 是否必填 |
|------|--------|------|---------|
| **服务端点** | `env.SPEC_DEVELOPER_SERVER_URL` | 知识轮毂 API 地址 | 可选（不填则降级为本地模式） |
| | `env.DAEDALUS_URL` | 产品知识库地址 | 可选 |
| | `env.DAEDALUS_API_KEY` | 产品知识库密钥 | 可选 |
| | `env.GITLAB_TOKEN` | GitLab MR 凭据 | 可选（不填则跳过 MR 创建） |
| **知识库** | `kb.skill` | 知识库查询 Skill 名称 | 可选（默认使用内置） |
| | `kb.localPath` | 降级时的本地知识目录 | 可选 |
| **文档模板** | `templates.*`（6 种） | 需求/设计文档模板路径 | 可选（默认使用内置 11 套模板） |
| **编码规范** | `rules.*`（3 类） | 设计评审/编码/DFX 规范目录 | 可选（默认使用内置 35 条规范） |
| **质量门控** | `evaluators.*`（5 个） | 5 道评估器，可替换或设 `false` 禁用 | 可选（默认全部启用） |
| **项目标识** | `project.product` | 限定知识库查询范围 | 可选 |

### 最小配置示例

大多数情况下，默认配置就能工作。以下是最小配置：

```json
{
  "project": {
    "product": "YOUR_PRODUCT_NAME"
  }
}
```

### 完整配置示例

```json
{
  "env": {
    "SPEC_DEVELOPER_SERVER_URL": "https://knowledge-hub.internal/api",
    "DAEDALUS_URL": "https://daedalus.internal/api",
    "DAEDALUS_API_KEY": "your-api-key",
    "GITLAB_TOKEN": "your-gitlab-token"
  },
  "kb": {
    "skill": "kb-query",
    "localPath": "doc/kb/"
  },
  "templates": {
    "ai-requirement": null,
    "system-requirement": null,
    "system-design": null,
    "subsystem-design": null,
    "micro-design": null,
    "openapi": null
  },
  "rules": {
    "design-review": null,
    "coding-standards": null,
    "dfx": null
  },
  "evaluators": {
    "aireq": null,
    "sysreq": null,
    "sysdesign": null,
    "subsystem": null,
    "doc-quality": null
  },
  "project": {
    "product": "SCP"
  }
}
```

> 💡 `null` 表示使用内置默认值。只有需要覆盖时才填写。

### 配置优先级

每个字段独立判断：

```
cospowers.config.json 中的非 null 值
    ↓ （null 则回退）
OS 环境变量
    ↓ （未设置则回退）
cospowers 内置默认值
```

---

## 安装验证

### 1. 检查插件加载

在 Claude Code 中执行：

```
/env-conflict-checker
```

该 Skill 会检查环境配置是否正确，无冲突则通过。

### 2. 检查配置

```
/cospowers-configure
```

查看当前配置是否正确加载。

### 3. 试运行

在 Claude Code 中描述一个简单的开发任务，观察是否触发 brainstorming Skill 的路由流程。

### 成功标志

- ✅ 会话启动时自动触发 `session-context` Skill（`SessionStart` hook）
- ✅ 输入开发需求后，AI 进入 brainstorming 路由流程
- ✅ `/env-conflict-checker` 报告无冲突
- ✅ `/cospowers-configure` 能正常读写配置

---

## 常见问题 FAQ

### Q1：安装后没有生效？

**A**：尝试以下步骤：
1. 执行 `/clear` 重置会话，或重启 Claude Code
2. 检查插件目录是否存在 `CLAUDE.md` 文件
3. 确认 Claude Code 版本是否支持 Plugin 功能

### Q2：提示"知识轮毂不可达"？

**A**：cospowers 会自动降级：
- `SPEC_DEVELOPER_SERVER_URL` 未配置或不可达 → 降级为本地 `memory/kb/` 目录
- 不影响核心工作流，仅知识检索和合规检查使用本地数据

### Q3：GitLab MR 创建失败？

**A**：`GITLAB_TOKEN` 未配置或已过期。cospowers 会跳过 MR 创建步骤，commit 和 push 不受影响。你可以在 GitLab 网页端手动创建 MR。

### Q4：如何禁用某道质量门控？

**A**：在 `cospowers.config.json` 中将对应评估器设为 `false`：

```json
{
  "evaluators": {
    "aireq": false
  }
}
```

### Q5：如何替换内置模板？

**A**：在 `cospowers.config.json` 的 `templates` 字段中指定自定义模板路径：

```json
{
  "templates": {
    "system-design": "/path/to/your/template.md"
  }
}
```

### Q6：公司内网无法访问外部服务？

**A**：cospowers 设计了完整的降级策略：
- 知识库不可达 → 使用本地规范文件
- GitLab 不可达 → 跳过 MR，仅 commit/push
- 所有外部服务都不可达 → 核心工作流仍可正常运行

### Q7：Cursor 中安装后行为异常？

**A**：确认 Cursor 版本是否支持 Claude Code Plugin 兼容。部分功能（如 Hooks）在 Cursor 中可能有限制。

### Q8：多个部门插件如何共存？

**A**：每个部门发布独立的 Plugin 包，安装后通过 `cospowers-configure` 导入部门配置。cospowers 保证核心骨架不被覆盖，部门扩展只叠加不冲突。安装后运行 `/env-conflict-checker` 检查冲突。

---

## 卸载与回滚

### 卸载

```bash
# 在 Claude Code 中执行
/plugin uninstall cospowers
```

或手动删除插件目录：

```bash
rm -rf ~/.claude/plugins/cospowers
```

### 回滚到指定版本

```bash
# 克隆指定版本
git clone --branch v0.1.6 git@git.sangfor.com:ai-native/cospowers-marketplace.git
cp -r cospowers-marketplace ~/.claude/plugins/cospowers
```

### 清理配置

卸载不会自动删除 `cospowers.config.json`。如需清理：

```bash
# 删除配置文件（位于项目根目录）
rm cospowers.config.json

# 清理会话持久化文件
rm docs/agent-rules/cospowers/output/active-*.md
```

> ⚠️ 卸载前建议备份 `memory/` 目录和 `docs/agent-rules/plans/` 下的计划文件。
