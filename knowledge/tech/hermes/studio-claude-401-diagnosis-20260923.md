# Studio 容器 Claude 401 Invalid token - 根因诊断报告

> 诊断时间：2026-09-23 11:10
> 症状：容器内 Claude 执行任务报 `Failed to authenticate. API Error: 401 Invalid token (request id: 20260923...)`

---

## 一、调用链与故障点定位

```
Claude(容器) → Studio proxy(8648) → new-api(172.17.0.1:3000) → 上游 GLM
                    │                        ↑
                    │                        └── 401 Invalid token 在这里产生
                    └── proxy 认证通过（hwui_ run token 正常）
```

排除过程（全部实测）：
| 测试 | 结果 | 结论 |
|------|------|------|
| .env 当前 key (sk-YvDLmkC...FsonB6) 直打 new-api | **200** ✅ | new-api 服务正常 |
| 该 key 打 /v1/models、/chat/completions、stream | 全 200 | key 有效 |
| 复现完整链路（run 的 token → proxy → new-api） | **401 复现** ✅ | 故障在 proxy→new-api 段 |
| hwui_ token 直打 new-api | 401 同格式 | proxy 若透传 hwui_ 必 401 |
| new-api request id 指纹（268d9d6）比对 | 与直连一致 | 同一 new-api 实例，请求确实到达 |

## 二、根因：key_env 引用链断裂

**config.yaml 三个 provider（glm/volcengine/new-api）均配置 `key_env=NEWAPI_API_KEY`，不含内联 key。该变量的来源应为进程环境变量：**

| 进程 | 环境变量来源 | NEWAPI_API_KEY | 状态 |
|------|------------|----------------|------|
| 宿主 gateway | systemd EnvironmentFile=/root/.hermes/.env | 有 | ✅ 正常 |
| 容器 Studio (PID 1) | docker-compose env（未注入该变量） | **无** | ❌ 断裂 |
| 容器内 CLI 进程 | 继承 + .env 加载（部分场景） | 视加载方式 | 不稳定 |

**为什么以前能用：** provider_audit_events 显示曾有 `api_key_replaced` 编辑操作，auth.json 的 credential_pool 曾存有 `custom:glm` 凭据（现已不存在）。凭据池失效后，proxy 转发时既拿不到环境变量、也没有池内凭据 → 转发无效 key → new-api 401。

**佐证时间线：**
- 9-20 07:26 Studio 启动（此后未重启）
- 9-20 19:29 auth.json 最后修改（credential_pool 变更点）
- 9-23 10:47 起 Claude 会话连续 401（每次重试均失败）

---

## 三、修复方案（三选一）

### 方案 A：docker-compose 注入环境变量（推荐，治本）
在宿主机的 Studio compose 文件中为容器添加：
```yaml
environment:
  - NEWAPI_API_KEY=${NEWAPI_API_KEY}   # 从宿主 .env 或直接写死
```
然后 `docker compose up -d --force-recreate` 重建容器。
- 优点：与宿主 gateway 同源（.env 单一事实源），所有 key_env 引用一次性修复
- 缺点：需要一次容器重建（会话中断几分钟）

### 方案 B：Studio 界面给 new-api provider 配置内联 key
Studio → Settings → Providers → custom:new-api → 直接填入 API Key
（写入 provider editor，即 audit 里 api_key_replaced 的机制）
- 优点：不动容器，立即生效
- 缺点：key 存在 Studio 配置层，与 .env 形成两份，下次轮换 key 要改两处

### 方案 C：切通道绕过（临时规避）
Studio 的 Claude 会话切换到 custom:zai 或 custom:volcengine 通道。
- 注意：zai/volcengine 同样是 key_env=NEWAPI_API_KEY → **同样会 401**
- 除非通道上游不是 new-api（如 zai 直连 bigmodel），才可绕开
- 仅作为应急，不解决问题

## 四、建议

- **短期**：方案 B（立即恢复）→ **长期**：方案 A（重建容器统一凭据源）
- 修复后验证：`claude` 里跑一条简单任务，确认无 401；`bridge.log` 无新增 Invalid token
- 附带发现：9-22 17:14 在 .env 加入的 HTTP_PROXY=127.0.0.1:1080（sing-box）未把 172.17.0.0/16 加入 NO_PROXY，若未来有进程继承该 proxy 设置访问 new-api 内网地址会连接失败（本次 401 与它无关，但属于同区域的隐患），建议 NO_PROXY 增加 `172.16.0.0/12,172.17.0.1`


---

## 五、修复执行记录（2026-09-23 11:30）

**诊断修正说明**：深入验证后发现根因更精确的表述——
- 容器 Claude 实际使用的 key（sk-0Ie7...erEx2j）在 new-api 后台处于失效状态
- 11:20 测试时曾返回一次 200（new-api token 缓存残留），11:22 起持续 401
- 对照组 NEWAPI key（sk-YvDLmkC...FsonB6）全程稳定 200

**已执行修复（方案 B）**：
1. 容器 `/home/agent/.claude/.env` — ANTHROPIC_API_KEY 替换为稳定的 NEWAPI key ✅
2. 容器 `/root/.claude/.env` — 同步替换 ✅
3. 原内容备份为 `.env.bak-20260923`
4. 端到端验证：`claude -p "Reply with exactly: AUTH-OK"` → 返回 `AUTH-OK` ✅

**⚠️ 遗留事项（需 Boss 宿主机操作）**：
- 宿主 `/root/.claude/.env`（seed 源，只读挂载进容器）仍持失效 key，
  **容器重启后 A3 同步会把旧 key 复制回来，问题复发**
- 宿主机执行：
  ```bash
  # 替换 seed 源的 key
  sed -i 's/^ANTHROPIC_API_KEY=.*/ANTHROPIC_API_KEY=<NEWAPI_KEY>/' /root/.claude/.env
  ```
- 同时建议 new-api 后台检查 sk-0Ie7 token 状态（禁用/过期/额度），
  以及把 `172.16.0.0/12` 加入 .env 的 NO_PROXY（sing-box 隐患）
