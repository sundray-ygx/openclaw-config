# new-api 网关部署方案与实施记录

- **日期**: 2026-09-08
- **状态**: Phase 1 部署完成并验证通过，灰度切换待执行
- **标签**: #gateway #new-api #llm #infrastructure

## 1. 背景与目标

统一管理三家算力采购渠道（GLM Coding Plan、火山引擎 Coding Plan、DeepSeek 按量），
通过 `https://api.ygxpro.online` 提供 OpenAI / Anthropic 双协议兼容入口，
供 OpenClaw、Hermes Agent、Claude Code 等 AI Agent 统一配置使用。

## 2. 选型结论

**new-api**（calciumion/new-api，Go 单二进制，v1.0.0-rc.35）
- 内存 ~150M，适配 2C/1.8G ECS
- 支持 OpenAI + Anthropic 双协议（/v1/messages 可转 OpenAI 上游）
- 渠道管理/令牌分账/故障转移/用量统计
- 对比淘汰：one-api（更新放缓、Anthropic 弱）、LiteLLM（Python 400M+ 内存吃不消）

## 3. 架构（实际部署）

```
Agent → https://api.ygxpro.online (nginx TLS, SSE 透传)
        → new-api 容器 127.0.0.1:3000 (SQLite, --memory=300m, restart=always)
            ├─ GLM-Coding    → http://172.17.0.1:8081/zai/v1/* → api.z.ai/api/coding/paas/v4/*
            ├─ Volc-Coding   → http://172.17.0.1:8081/volc/v1/* → ark.cn-beijing.volces.com/api/coding/v3/*
            └─ DeepSeek-Paygo → api.deepseek.com/v1/*（直连）
```

**关键设计决策**：
- new-api type=1（OpenAI 兼容）渠道固定拼接 `/v1/chat/completions`，
  而 z.ai 真实路径是 `/api/coding/paas/v4/chat/completions`、火山是 `/api/coding/v3/chat/completions`
- **解法**：nginx 监听 docker0 (172.17.0.1:8081)，路径重写桥接（`/zai/v1/ → api.z.ai/.../v4/`），
  仅容器可达，不对公网暴露
- 上游 key 从现有配置迁移：deepseek/volc 取自 openclaw.json env，zai 取自 auth_profile_store (SQLite)

## 4. 部署清单（已完成）

| 项 | 内容 |
|---|---|
| 容器 | `docker run -d --name new-api --restart=always --memory=300m -p 127.0.0.1:3000:3000 -v /opt/new-api/data:/data -e TZ=Asia/Shanghai calciumion/new-api:latest` |
| nginx | `/etc/nginx/conf.d/newapi.conf`（443 TLS 反代+SSE）、`/etc/nginx/conf.d/newapi-upstream.conf`（8081 上游桥接） |
| 证书 | 复用 `/etc/letsencrypt/live/ygxpro.online/` 泛域名证书 |
| 管理入口 | https://api.ygxpro.online （root，密码在 `/opt/new-api/admin-credentials.txt`，0600） |
| 渠道 | GLM-Coding(p30) / Volc-Coding(p20) / DeepSeek-Paygo(p10)，均 type=1 |
| 令牌 | openclaw / hermes / claude-code 三枚，无限额度（值存 /opt/new-api/data/one-api.db tokens 表） |

## 5. 验证结果（2026-09-08）

- ✅ OpenAI 格式 chat/completions：glm-4.7-flash、glm-5.3、doubao-seed-2-1-turbo、deepseek-v4-flash 全通
- ✅ Anthropic /v1/messages：glm-4.7、doubao 正常返回（含 thinking 内容块）
- ⚠️ z.ai 偶发 429：上游 Coding Plan 限流，非网关问题
- 注：GLM 5.3/5.1 系列为强制 thinking 模型，小 max_tokens 会导致 content 为空（thinking 吃掉预算）

## 6. 灰度切换步骤（手动执行）

### Step 1 — Claude Code（先切）
```bash
export ANTHROPIC_BASE_URL=https://api.ygxpro.online
export ANTHROPIC_AUTH_TOKEN=<claude-code 令牌>
# 验证：跑一个编码任务；控制台 https://api.ygxpro.online 看"日志"页有请求记录
```
观察 1-2 天。

### Step 2 — Hermes Agent
- provider baseUrl → https://api.ygxpro.online，key → <hermes 令牌>
- 验证对话 + 工具调用各一轮

### Step 3 — OpenClaw（最后切）
- 备份 `cp /root/.openclaw/openclaw.json openclaw.json.bak-20260908`
- providers 各家 baseUrl → https://api.ygxpro.online，apiKey → <openclaw 令牌>
- 重启 gateway，验证对话/定时任务
- 回滚：恢复备份重启

### 回滚预案
每个 agent 独立配置，任一异常恢复原 env/json 即回滚，互不影响。

## 7. 运维（待办）

- [ ] /opt/new-api/data 纳入 02:00 NAS 备份
- [ ] 巡检脚本加 new-api 容器存活检查
- [ ] 切换稳定后观察 SQLite 日志增长

## 8. 踩坑记录

1. new-api rc.35 首次启动需 /api/setup 初始化 root（非默认 root/123456）
2. 管理 API 需 `Authorization: Bearer <access_token>` + `New-API-User: 1` 双头
3. token 列表 API 返回脱敏 key，完整值只能从 SQLite 或控制台取
4. 渠道创建 API 需 `{"mode":"single","channel":{...}}` 包装
5. type=1 固定拼 /v1/*，非标准路径上游必须用 nginx 重写桥接（见 newapi-upstream.conf）
6. Python 3.6 无海象运算符/位置参数 mode，写脚本注意
