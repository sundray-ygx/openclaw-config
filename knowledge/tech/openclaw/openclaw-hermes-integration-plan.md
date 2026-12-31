# OpenClaw × Hermes 融合方案（归档）

> **状态**: 归档，待定  
> **日期**: 2026-05-30  
> **决策**: Boss 决定暂不执行，待后续需要时再评估

---

## 一、背景

当前 NAS 同时有 OpenClaw（已归档，`/volume1/@openclaw/`）和 Hermes Agent（运行中）。Boss 期望以 OpenClaw 为主、Hermes 为辅做融合，整合两者优势。

## 二、两者定位对比

| 维度 | OpenClaw 🦞 (主) | Hermes 📨 (辅) |
|------|------------------|----------------|
| **Stars** | 375K | 173K |
| **技术栈** | TypeScript/Node.js | Python |
| **消息渠道** | 22+ 平台（含 WeChat/QQ/Synology Chat） | 16 平台 |
| **语音能力** | Voice Wake + Talk Mode + TTS/STT | TTS |
| **移动端** | macOS/iOS/Android 原生 App | 无 |
| **Canvas** | Live Canvas (可视化工作台) | 无 |
| **Skills 生态** | ClawHub 市场 + AgentSkills 兼容 | 本地 Skills |
| **事件驱动** | Hooks 系统（15+ 事件类型） | Webhook |
| **沙箱安全** | Docker/SSH/OpenShell 三种沙箱后端 | 无原生沙箱 |
| **多 Agent 路由** | 原生支持（per-channel/peer 绑定） | delegate_task |
| **Memory 系统** | 会话级（可外接 Honcho/Mem0 等） | 原生持久化 Memory + session_search |
| **定时任务** | 内置 Cron（4 种执行模式） | 内置 Cron |
| **自定义 Provider** | 任意 OpenAI 兼容端点 | 同 |

## 三、OpenClaw 独有优势

1. **消息渠道更全** — 原生支持 WeChat/QQ/Synology Chat
2. **语音交互** — 唤醒词 + 连续对话
3. **移动端 App** — iOS/Android 配套
4. **Live Canvas** — Agent 驱动的可视化工作台（A2UI）
5. **沙箱执行** — 非主会话自动进沙箱，安全性更高
6. **生态规模** — 375K stars，社区插件/技能更丰富

## 四、Hermes 保留价值

1. **持久化 Memory** — 跨会话记忆，已积累大量个人偏好/教训
2. **session_search** — 全历史会话搜索
3. **delegate_task** — 子代理编排，并行任务拆分
4. **现有业务** — cron jobs、知识库、飞书推送等已稳定运行
5. **knowledge/** — 结构化知识库（项目文档、技术笔记、生活数据）

## 五、融合架构

```
┌─────────────────────────────────────────────────────┐
│                    Boss (用户)                        │
│         Telegram / Feishu / WeChat / Voice           │
└──────────────────────┬──────────────────────────────┘
                       │
                       ▼
┌──────────────────────────────────────────────────────┐
│           OpenClaw Gateway (主控面)                    │
│    NAS:18789  ·  多渠道路由 ·  Hooks ·  Cron          │
│                                                      │
│  ┌─────────────┐  ┌─────────────┐  ┌──────────────┐ │
│  │  Channels    │  │   Skills    │  │   Canvas     │ │
│  │  Tg/Fsh/Wx  │  │  ClawHub    │  │   A2UI       │ │
│  └─────────────┘  └─────────────┘  └──────────────┘ │
│                                                      │
│  ┌──────────────────────────────────────────────┐    │
│  │  Hooks (事件桥接)                              │    │
│  │  message:received → 写入 Hermes Memory        │    │
│  │  cron:result → 转发 Hermes session_search     │    │
│  └──────────────────────────────────────────────┘    │
└──────────────────────┬──────────────────────────────┘
                       │ Hook/API 调用
                       ▼
┌──────────────────────────────────────────────────────┐
│           Hermes Agent (辅助后端)                      │
│    NAS:8642  ·  Memory ·  Knowledge ·  Delegate       │
│                                                      │
│  ┌──────────┐  ┌──────────┐  ┌───────────────────┐  │
│  │  Memory   │  │ Knowledge│  │  delegate_task    │  │
│  │  持久记忆  │  │  知识库   │  │  子代理编排       │  │
│  └──────────┘  └──────────┘  └───────────────────┘  │
│                                                      │
│  ┌──────────────────────────────────────────────┐    │
│  │  Cron Jobs (逐步迁移到 OpenClaw)               │    │
│  │  保留: 租金账单 / 安全审计 / 数据同步           │    │
│  └──────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────┘
```

## 六、详细实施步骤

### Phase 1: OpenClaw 安装（不影响 Hermes）

| 步骤 | 内容 | 风险 |
|------|------|------|
| 1.1 | NAS 上 `npm install -g openclaw@latest` | 零风险 |
| 1.2 | `openclaw onboard`，配置 ZAI (glm-5) | 零风险 |
| 1.3 | 添加现有 Provider（ZAI、DeepSeek、Volcengine） | 零风险 |
| 1.4 | 验证对话正常 | 不影响 Hermes |

### Phase 2: 消息渠道迁移

| 步骤 | 内容 | 影响 |
|------|------|------|
| 2.1 | 新建 Telegram Bot Token 并行验证 | 零风险 |
| 2.2 | 新建 Feishu App 并行验证 | 零风险 |
| 2.3 | 停掉 Hermes Gateway 消息监听 | 切换 |
| 2.4 | OpenClaw 接管所有消息收发 | 完成 |

### Phase 3: 融合桥接

| 步骤 | 内容 |
|------|------|
| 3.1 | OpenClaw workspace 指向 `/root/.hermes/` 共享知识库 |
| 3.2 | Hook: `message:sent` → 同步写入 Hermes memory |
| 3.3 | Skill: `hermes-search` → 调用 Hermes session_search |
| 3.4 | Skill: `hermes-delegate` → 调用 Hermes delegate_task |
| 3.5 | Skill: `hermes-memory` → 读写 Hermes 持久记忆 |

### Phase 4: Cron 迁移（渐进）

| 步骤 | 内容 |
|------|------|
| 4.1 | 通知类 cron（早报、日报）→ 迁移到 OpenClaw |
| 4.2 | 复杂业务类（租金账单）→ 评估后决定 |
| 4.3 | 安全审计类 → 暂留 Hermes |
| 4.4 | Hermes 只保留必需后端服务 |

## 七、风险与对策

| 风险 | 等级 | 对策 |
|------|------|------|
| 两 Agent 同时运行内存不足 | 中 | OpenClaw ~200MB + Hermes ~280MB < 1G，可用 3.1G 够 |
| 消息渠道迁移断服 | 中 | 新建 Token 并行验证，零风险切换 |
| Hook 集成不稳定 | 低 | 先简单 Hook 验证，逐步加复杂逻辑 |
| Skills 不兼容 | 中 | 关键 Skill 需重写/适配 |
| 旧数据 `/volume1/@openclaw/` 1.7G | 低 | 建议清除重装 |

## 八、关键决策点

1. **安装方式**: 建议 npm 全局安装（更轻量）
2. **消息渠道**: 建议新建 Token 并行验证（零风险）
3. **旧数据**: 建议清除 `/volume1/@openclaw/` 后全新安装
4. **迁移节奏**: 分阶段，先跑起来不影响 Hermes，再逐步融合

## 九、环境信息快照

- **OS**: Synology DSM Linux x86_64 (4.4.302+)
- **Node**: v22.19.0 ✅
- **Python**: 3.8.15
- **Docker**: 24.0.2
- **内存**: 5.6G（可用 3.1G）
- **系统盘**: 7.9G（已用 61%）
- **数据盘**: 1.8T（已用 39%）
- **Hermes**: v0.13 运行中（PID 21262 gateway）
- **OpenClaw**: 已归档，残留 `/volume1/@openclaw/` 1.7G
