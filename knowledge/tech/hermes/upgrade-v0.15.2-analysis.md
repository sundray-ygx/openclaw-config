# Hermes v0.13 → v0.15.2 升级分析

> 归档日期: 2026-05-31
> 升级执行: v0.13.0 (2026.5.7) → v0.15.2 (v2026.5.29.2)
> 跨越版本: v0.14.0 + v0.15.0 + v0.15.1 + v0.15.2

## 升级记录

| 项目 | 详情 |
|------|------|
| 安装方式 | Tarball 并行安装 + symlink 切换 (Strategy B) |
| 安装路径 | `/usr/local/lib/hermes-agent-0.15/` |
| 旧版路径 | `/usr/local/lib/hermes-agent-0.13/` (保留24h) |
| 配置迁移 | v23 → v24 自动完成 |
| 备份位置 | `/volume1/hermes-upgrade-backup/` |
| 停机时间 | ~3 分钟 (含 lazy install) |
| 回滚方案 | symlink 切回 + systemd 重启 (<1 分钟) |

## 验证结果

- ✅ Gateway 运行正常 (飞书 WebSocket 已连接)
- ✅ 12 个 Cron 任务全部加载
- ✅ Provider 连通: DeepSeek 200, Volcengine 200, ZAI 429 (频率限制非故障)
- ✅ 飞书消息推送成功
- ✅ Secret redaction 默认开启

---

## 新特性全景 × 业务结合分析

### A 档: 高价值结合点

#### 1. Kanban 多代理协作平台 (v0.15, 104 PRs)

**能力:** 自动任务分解、Swarm 拓扑编排、per-task 模型/Worktree、心跳/僵尸回收/重试

**业务场景:**
- 研究报告生成 (多 agent 并行搜索+分析+写作)
- 知识库批量整理 (多 worker 并行处理不同目录)
- 代码项目并行开发 (Console 前后端同时推进)

**命令参考:**
```bash
hermes kanban init --name "project-name"
hermes kanban create "task description"
hermes kanban decompose <task-id>
hermes kanban swarm --workers 3 --model deepseek-chat
hermes kanban tail
```

#### 2. `hermes proxy` — 本地 OpenAI 兼容代理 (v0.14)

**能力:** 将 Hermes 的任意 Provider 转为 OpenAI API 格式，供其他工具使用

**业务场景:**
- OpenClaw 融合桥梁 — OC 直接使用 Hermes Provider
- 替代自建 ModelProxy (proxy.mjs)
- Claude Code / Codex / Aider 等编码工具直接接入

**命令参考:**
```bash
hermes proxy --port 8642 --host 127.0.0.1
# 使用方: OPENAI_BASE_URL=http://127.0.0.1:8642/v1
```

**待评估:** vs 现有 proxy.mjs 的功能对比

#### 3. `session_search` 4500x 加速 + 免费 (v0.15)

**能力:** FTS5 全文索引替代 LLM 摘要，20ms vs 90s，零 token 成本

**业务场景:** Cron 任务上下文回忆、日常对话引用历史、跨会话连续性

**状态:** 已自动生效 ✅

#### 4. Skill Bundles (v0.15)

**能力:** 一个 slash 命令同时加载多个 skill

**业务场景:** 日报 Pipeline 打包、NAS 管理打包、代码开发打包

**使用方式:** SKILL.md frontmatter 中定义 bundle 列表

#### 5. Secret Redaction 默认开启 (v0.13→v0.15)

**状态:** 已自动生效 ✅

### B 档: 中等价值

#### 6. Bitwarden Secrets Manager 集成 (v0.15)
- 一个 Bootstrap Token 替代所有 Provider API Key
- 可配合自托管 Vaultwarden
- 需额外配置

#### 7. `/handoff` 实时会话转交 (v0.14)
- 活跃会话中切换模型/人格，不丢失上下文

#### 8. LSP 语义诊断 (v0.14)
- write_file/patch 后自动校验语法错误

#### 9. xAI Grok OAuth + 1M 上下文 (v0.14)
- 需 SuperGrok 订阅

#### 10. x_search 工具 (v0.14)
- 内置 X/Twitter 搜索，可集成到资讯 cron

### C 档: 了解即可

| 特性 | 说明 |
|------|------|
| Dashboard 前端重构 | 目前未使用 Dashboard |
| MCP Catalog | 目前未使用 MCP |
| ntfy 平台 | 已有飞书 |
| 冷启动加速 ~20s | 自动生效 ✅ |
| 全 skills.sh 目录 19932 条 | 自动生效 ✅ |
| `/model` 统一 + 缓存 | 自动生效 ✅ |

---

## 推荐行动计划

| 优先级 | 行动 | 状态 |
|--------|------|------|
| P0 | session_search 加速验证 | ✅ 已生效 |
| P1 | 评估 hermes proxy vs ModelProxy | 待评估 |
| P1 | Kanban 多代理场景试用 | 待评估 |
| P2 | Skill Bundles 工作流打包 | 待评估 |
| P3 | Bitwarden Secrets Manager | 待细化 |

---

## Changelog 参考

- v0.14.0: https://github.com/NousResearch/hermes-agent/releases/tag/v2026.5.16
- v0.15.0: https://github.com/NousResearch/hermes-agent/releases/tag/v2026.5.28
- v0.15.1: https://github.com/NousResearch/hermes-agent/releases/tag/v2026.5.29
- v0.15.2: https://github.com/NousResearch/hermes-agent/releases/tag/v2026.5.29.2
