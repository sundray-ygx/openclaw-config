# Hermes Agent + OpenClaw 融合方案

> **日期**: 2026-04-30
> **来源**: 今日头条文章《Hermes Agent + OpenClaw：目前最强的AI Agent协作方案》+ 现有迁移方案
> **状态**: 待执行（OpenClaw 升级已完成，等待部署）

---

## 一、文章核心思路

文章提出的架构是 **并行运行、协同工作**，不是替换：

```
用户 → 飞书/Telegram/微信 → OpenClaw Gateway → 路由判断
                                                ├─ 简单查询 → 直接回复
                                                └─ 复杂任务 → Hermes Agent → 结果返回 → OpenClaw → 用户
```

**关键洞察**：
- OpenClaw = "耳朵和嘴巴"（消息路由、渠道接入、定时任务）
- Hermes Agent = "大脑和双手"（深度推理、记忆进化、技能沉淀）

## 二、Hermes 核心差异化能力

### 四层内存系统

| 层级 | 功能 | 类比 |
|------|------|------|
| 情景记忆 | 当前会话的关键事件和上下文 | 短期记忆 |
| 工作记忆 | 当前任务的即时推理空间 | 工作台 |
| 语义记忆 | 知识库 + 用户偏好档案 | 长期记忆 |
| 程序记忆 | 成功固化的任务流程→可复用技能 | 经验本能 |

### 自进化技能沉淀
- 成功完成复杂任务 → 自动固化为可复用 Skill
- 下次类似任务直接调用，速度提升数倍
- **用得越久越懂用户、越快越准**

## 三、两种部署模式对比

### 模式 A：替换（原方案）
```
Hermes 完全替代 OpenClaw
→ hermes claw migrate 一键迁移
→ OpenClaw 停用
```
**优点**: 简单，单一系统维护
**缺点**: 失去 OpenClaw 的多通道网关能力、Skill 生态、Cron 定时任务

### 模式 B：协同（文章推荐）
```
Hermes + OpenClaw 并行运行
→ OpenClaw 负责消息路由和渠道接入
→ Hermes 负责深度推理和技能沉淀
→ 两者通过 API/MCP 交互
```
**优点**: 各取所长，保留 OpenClaw 生态
**缺点**: 维护两套系统，资源占用更多

### 模式 C：渐进式融合（推荐）⭐
```
阶段 1: 先安装 Hermes，用 hermes claw migrate 迁移配置
阶段 2: 通过 OpenClaw ACP/skill 调用 Hermes 作为子代理
阶段 3: 验证效果后决定是否并行或替换
```
**优点**: 风险可控，可回退，资源占用递增

## 四、具体执行方案（模式 C）

### 阶段 1：安装与迁移（1-2 天）

```bash
# 1. 安装 Hermes Agent
curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash
source ~/.bashrc

# 2. 预览迁移（不实际执行）
hermes claw migrate --dry-run

# 3. 执行迁移
hermes claw migrate

# 4. 验证迁移结果
hermes status
```

迁移内容映射：

| OpenClaw | Hermes | 说明 |
|----------|--------|------|
| `SOUL.md` | `~/.hermes/memory/` | Agent 人格 |
| `MEMORY.md` | `~/.hermes/memory/` | 长期记忆 |
| `USER.md` | `~/.hermes/memory/` | 用户偏好 |
| `AGENTS.md` | `~/.hermes/` | 工作区规则 |
| `skills/` | `~/.hermes/skills/openclaw-imports/` | 用户技能 |
| `openclaw.json` providers | `~/.hermes/auth.json` | API 密钥 |
| `openclaw.json` channels | `~/.hermes/config.yaml` | 平台配置 |

### 阶段 2：集成为子代理（2-3 天）

方式 1：通过 OpenClaw Skill 调用 Hermes
```yaml
# 创建 skill: hermes-delegate
# 当判断为复杂任务时，调用 Hermes API
hermes execute --task "..." --context "..."
```

方式 2：通过 MCP 协议
```json
// openclaw.json plugins.entries 添加 Hermes MCP server
{
  "name": "hermes-mcp",
  "type": "mcp",
  "command": "hermes mcp serve"
}
```

### 阶段 3：评估与决策（1 周）

| 指标 | 评估标准 |
|------|----------|
| 记忆进化效果 | 能否记住用户偏好、行业背景 |
| 技能沉淀速度 | 自动固化技能的频率和质量 |
| 响应质量 | 复杂任务的处理质量对比 |
| 资源占用 | CPU/内存/磁盘增量 |
| 维护成本 | 日均运维时间 |

## 五、当前环境约束

| 约束 | 当前值 | 影响 |
|------|--------|------|
| 磁盘 | 3.6G 可用 | 需确认 Hermes 安装空间 |
| 内存 | 2.8G avail | 两套系统并行需 ~1GB 增量 |
| NAS 环境 | Synology 220+ | Docker 或直接安装 |

## 六、与文章方案的关键差异

| 维度 | 文章方案 | 我们的方案 |
|------|----------|------------|
| 部署模式 | 并行运行 | 渐进式融合 |
| 迁移方式 | 未详述 | hermes claw migrate 一键迁移 |
| 集成方式 | Gateway 转发 | Skill/MCP 子代理调用 |
| 回退能力 | 未提及 | 阶段化，随时可回退 |
| 资源考量 | 未提及 | NAS 环境受限，需控制增量 |

## 七、下一步行动

1. **确认磁盘空间**: Hermes 完整安装需要多少空间
2. **安装 Hermes Agent**: 执行阶段 1
3. **执行迁移**: `hermes claw migrate`
4. **验证飞书通道**: 确认迁移后飞书仍可用
5. **创建集成 Skill**: 阶段 2

---

**参考来源**: 今日头条《Hermes Agent + OpenClaw：目前最强的AI Agent协作方案》
