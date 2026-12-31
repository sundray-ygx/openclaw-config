# AI 网关切换统一指南（gateway-switch）

> 目的：一处文档说清所有 new-api 网关切换场景。配套 skill：`gateway-switch`（Hermes 内说"切换网关/切直连/切域名/ECS兜底"即可触发）。
> 最后更新：2026-10-14（v3 + 晚间口径反转：remote=日常主用）

## 一、链路拓扑

```
[场景A-direct 热备路径]
NAS 宿主 hermes/CC + hermes-studio容器CC
    └→ http://172.17.0.1:3000 (NAS new-api docker)
         ├→ 渠道1 GLM-Coding(pri30): bridge(8081) → api.z.ai   ← glm-5.3/5.3-flash/4.6v
         ├→ 渠道2 Volc-Coding(pri20): bridge(8081) → ark       ← doubao系/deepseek-v4-ga/glm-5.3-flash兜底(映射glm-5-3-flash-260828)
         └→ 渠道3 DeepSeek-Paygo: api.deepseek.com

[场景A-remote 日常主路径]  api.ygxpro.online
    └→ ECS nginx(443) → frps:3100 → frpc → NAS 172.17.0.1:3000（同一 new-api）

[场景B-ECS 兜底]  api.ygxpro.online
    └→ ECS nginx(443) → 127.0.0.1:3000（ECS 本地 new-api 实例）
    本质：nginx upstream 端口 3100 → 3000
```

## 二、场景与操作

### 场景 A：NAS 客户端 直连⇄域名（宿主 + 容器四端同步）

```bash
/root/.hermes/scripts/gateway-switch.sh status   # 查看当前模式与四端一致性
/root/.hermes/scripts/gateway-switch.sh direct   # 切直连（热备/回退；域名故障时 probe 自动切到这里）
/root/.hermes/scripts/gateway-switch.sh remote   # 切域名（日常主用）
```

脚本自动覆盖 4 处配置：
1. 宿主 `/root/.hermes/config.yaml`（hermes providers base_url，3 处）
2. 宿主 `/root/.claude/settings.json`（ANTHROPIC_BASE_URL）
3. **容器 hermes-studio** `/home/agent/.claude/settings.json`（v2 新增，容器内独立文件非挂载，易漏；容器未运行=警告跳过不阻塞）
4. 自动备份 + chmod 600（防安全审计告警：sed 重命名落盘会丢权限位）

v3 行为（2026-10-14）：
- **输出明细化**：切换前打印现态，逐文件打印改动前后值（FROM → TO），sed 失败单列并整体回滚
- **两级健康检查**：L1 网关 `/api/status` 探活——不通则**自动从备份还原全部配置**（绝不留在不通状态）；L2 模型可用性——用 DB 内 token 发 glm-5.3-flash 最小对话，失败仅黄告警（网关通但渠道异常，回滚无意义）
- **status/health 附实时探活**：当前指向 L1 探活 + L2 模型探测一并列出
- token 读取：`sqlite3 -readonly .../one-api.db`（规避 database is locked）

切换后校验：`status` 输出宿主CC/容器CC 应一致。

### 场景 B：api.ygxpro.online 指向 ECS 本地 new-api（ECS 侧兜底）

```bash
# 在 ECS 上执行
/root/scripts/utils/failover-to-ecs.sh        # nginx 3100→3000，域名指向 ECS 本地网关
```

- 使用前提：ECS 本地有可用的 new-api 实例（端口 3000）
- 回滚：把 nginx 中 3000 改回 3100 并 reload（frp 路径恢复）
- 注意：NAS 无法直接操作 ECS，需 Boss 在 ECS 执行，或生成 .md 指令喂 ECS 的 OpenClaw

### 故障决策树

```
客户端 502/503？
├─ 仅部分请求失败 → 上游渠道问题，new-api 已有 RetryTimes=3 + Volc glm-5.3-flash 兜底，观察即可
├─ 全部失败且 NAS new-api 探活不通(172.17.0.1:3000/api/status) → 查 NAS docker new-api
├─ NAS new-api 正常但域名不通 → probe 连续2次失败后会自动切 direct+红卡；排查 frp 隧道/ECS nginx
└─ NAS new-api 本身故障 → ECS 执行 failover-to-ecs.sh，客户端无需改动（走域名的话）
```

## 三、相关脚本位置

| 脚本 | 位置 | 用途 |
|---|---|---|
| gateway-switch.sh | NAS `/root/.hermes/scripts/` | 场景A 四端切换 |
| failover-to-ecs.sh | ECS `/root/scripts/utils/` | 场景B 域名指向 ECS 网关 |
| frpc.toml | NAS `/volume1/Frp/` | frp 隧道（newapi: 172.17.0.1:3000→3100） |

## 四、变更历史

- 2026-10-14 晚：口径反转（Boss 定版）：remote=api.ygxpro.online 为日常主用，direct=NAS 本地热备。probe 脚本 v2 重写：探主链路域名，remote 连续2败→自动切 direct+红卡（切换失败仅告警一次）；direct+域名恢复→绿卡提醒切回仅一次（状态标志，回 remote 重置），修复 v1 每5分钟重复推送。探活改 python3 直连（curl 受 NO_PROXY+getaddrinfo 解析超时影响在 NAS 上不可用）
- 2026-10-14：脚本升级 v3（输出明细化 FROM→TO + L1/L2 两级健康检查 + L1 失败自动备份还原回滚 + status/health 实时探活）；口径定版：direct=127.0.0.1→NAS 本地 new-api（日常），remote=切至 api.ygxpro.online（原则上指向 ECS 网关，实际当前 nginx 经 frp 回 NAS 同一实例）
- 2026-09-23：脚本升级 v2（补容器 CC 同步缺口）；新建本指南与 skill；new-api 开启 RetryTimes=3 + 渠道2 glm-5.3-flash 兜底映射
- 2026-09-18：chmod 600 修复权限退化告警
