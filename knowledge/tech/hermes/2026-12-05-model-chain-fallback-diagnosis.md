# 模型自动掉到 deepseek-v4-flash — 根因取证与链路修复方案

- 日期：2026-12-05 11:35
- 触发：Boss 反馈「为什么模型会自动切换至 deepseek-v4-flash，请将默认模型切换至 glm-5.3-flash」
- 性质：只读取证 + 方案（未改任何配置）

## 一、事实链（全部有日志/实弹证据）

### 1. 今天 11:09 有一次未记录的配置改动

| 项 | 11-23 定版（bak-20261205） | 现状（config.yaml, mtime 11:10） |
|---|---|---|
| 主模型 | doubao-seed-2-1-turbo-260628 | **glm-5.3** |
| F1 | glm-5.3 | doubao-seed-2-0-pro-260215 |
| F2 | deepseek-v4-pro-ga-260813 | glm-5.3-flash |
| F3 | deepseek-v4-flash-ga-260731 | deepseek-v4-flash |
| F4 | — | deepseek-v4-pro |

备份 `config.yaml.bak-20261205`（11:09）= 改动前的 11-23 版本。

### 2. 本次会话（2026-12-05 11:31:44，errors.log 实证）逐跳失败

```
主 glm-5.3                → HTTP 503 model_not_found
                            "No available channel for model glm-5.3 under group default (distributor)"
                            （重试 2 次，耗时 ~4s）
F1 doubao-seed-2-0-pro-260215 → HTTP 429 AccountQuotaExceeded（5 小时配额）
F2 glm-5.3-flash          → HTTP 429 同配额
F3 deepseek-v4-flash      → HTTP 200 ✓  ← 会话停在这里
```

配额原文：`You have exceeded the 5-hour usage quota. It will reset at 2026-12-05 15:21:09 +0800 CST.`

### 3. 实弹探测（11:33，max_tokens=64）

| 模型 | 结果 |
|---|---|
| glm-5.3 | 503 无可用渠道（浮名已下线） |
| glm-5.3-flash | 429 配额（重置 15:21:09） |
| glm-5-3-flash-260828 | 429 配额 |
| doubao-seed-2-1-turbo-260628 | 429 配额 |
| doubao-seed-2-0-pro-260215 | 429 配额 |
| deepseek-v4-flash-ga-260731 | 429 配额 |
| deepseek-v4-pro-ga-260813 | 429 配额 |
| **deepseek-v4-flash**（浮动名） | **200**，0.60s |
| **deepseek-v4-pro**（浮动名） | **200**，1.02s |
| doubao-seed-2-0-code-preview-260215 | 404 不支持 coding plan |

### 4. 结论：两套额度池

- **coding-plan 订阅池**：豆包 2.1/2.0、GLM 5.3 全系（含 -ga/-260828 快照名）→ 5 小时窗口配额，**已耗尽，15:21:09 重置**。该池会周期性耗尽（每 5 小时一窗）。
- **deepseek 浮动名**（`deepseek-v4-flash` / `deepseek-v4-pro`）：走另一渠道，当前可用、低延迟。
- `glm-5.3` 浮名已**彻底无渠道**（不是配额问题，是渠道下线）；日期快照 `glm-5-3-flash-260828` 仍存在，但归 coding-plan 池。

## 二、与 Boss 指令的差异（必须报告）

指令「默认切到 glm-5.3-flash」→ **15:21:09 前不可行**：切过去每轮请求都先撞 429，再掉到兜底模型，净效果是每轮多 ~0.8-1s 且模型实际仍是 deepseek。15:21 后才会真正生效。

另外两个顺带问题：
1. 现配置主模型 `glm-5.3` 是**死链**，每次 API 调用白烧 2 次重试 ≈ 4s。无论怎么选都该摘掉。
2. `scheduler` profile（cron/推送）仍是 11-23 旧链：主 doubao-2-1-turbo（429）+ F1 glm-5.3（503）→ 每次运行先白撞 5s 才落到 deepseek-v4-flash-ga……而该名字也 429，实际落到 F3。**cron 任务目前全靠链尾活命，且链本身设计已失效。**

## 三、方案（待 Boss 决策）

### 方案 A：严格照指令，立即切主 glm-5.3-flash
```
主: glm-5.3-flash
F1: deepseek-v4-flash
F2: deepseek-v4-pro
（删除死链 glm-5.3、删除同池豆包）
```
- 优点：15:21 后自动以 glm-5.3-flash 为主，无需二次操作（hermes 每轮从主模型重试）
- 代价：15:21 前每轮多 ~1s（一次 429）

### 方案 B：先稳后切（推荐）
```
现在 → 主: deepseek-v4-flash / F1: deepseek-v4-pro
15:22 一次性任务自动切回 主: glm-5.3-flash / F1: deepseek-v4-flash / F2: deepseek-v4-pro
```
- 优点：15:21 前零额外损耗；到期自动兑现 Boss 指令
- 代价：需要一条一次性定时任务（我可建，跑完自删）

### 方案 C：只修死链，主模型暂不动
```
主: deepseek-v4-flash / F1: deepseek-v4-pro
```
- 优点：最小改动，立刻消除每轮 4s 空转
- 代价：不满足「以 glm-5.3-flash 为主」的诉求

### 共同项（D2）：scheduler profile 同步
建议与 default 同链（cron 推送任务不应靠链尾活命）。

## 四、附带发现

- 11:14、11:17 出现 `glm-5.3-flash → HTTP 401 Invalid token`，与 429 交替出现 → 该模型在网关侧有**渠道级坏凭据**，多渠道路由下概率性 401。配额恢复后需再实测确认稳定性，否则不宜当主模型。
- 5 小时配额池是**周期性**限制，主力长期押在 coding-plan 池意味着每 5 小时可能断一次；deepseek 浮动名（另一池）更适合当稳定兜底。

## 五、待执行清单（批准后）

1. `cp -p config.yaml config.yaml.bak-20261205b`（default + scheduler 各一份）
2. Python 定段替换 model.default + fallback_providers（禁 CLI 传 JSON）
3. `yaml.safe_load` 断言链序 + `hermes config get model.default` 回读
4. 实弹：`timeout 120 hermes chat -q '1+1=? 只回数字'` + state.db session_model_usage 核验
5. 若选 B：建 15:22 一次性任务

---

## 六、执行记录（Boss 批准方案 B，2026-12-05 11:34-11:36）

| 时间 | 动作 | 结果 |
|---|---|---|
| 11:34:31 | 备份 `config.yaml.bak-20261205-113431`（default + scheduler 各一） | ✅ |
| 11:34:31 | `hermes_chain_apply.py` 改链：主 deepseek-v4-flash / F1 deepseek-v4-pro / F2 glm-5.3-flash / F3 doubao-2-1-turbo | ✅ yaml 断言 + 逐字回读 OK |
| 11:34:37 | 端到端实弹 `hermes chat -q` | ✅ 4s，state.db 记录 deepseek-v4-flash，errors.log 零 fallback 告警 |
| 11:35:07 | 切换脚本自测（TEST_MODE，幂等目标=当前链） | ✅ 探活→apply→校验→实弹 7s 全通 |
| 11:35:20 | 飞书 token 实测 | ✅ code=0，expire=7200 |
| 11:36 | 建一次性 cron `8b851e6f4e5e`（15:22:00，no_agent） | ✅ scheduled |
| 11:36 | `hermes doctor` | ✅ 无模型/fallback 报错（仅有无关的 zai provider 旧 key 警告） |

### 15:22 自动任务行为

1. 探活 `glm-5.3-flash`，最多 6 次 ×30s（覆盖配额重置瞬时抖动）
2. HTTP 200 → 切 default + scheduler 主模型为 glm-5.3-flash，链 = deepseek-v4-flash → deepseek-v4-pro → doubao-2-1-turbo
3. 回读校验 + 端到端实弹
4. 飞书卡片回报（绿=已切；橙=仍 429 未切，配置不动）

脚本：`/root/scripts/utils/switch_chain_1522_glm53flash.sh`（`~/.hermes/scripts/` 下有一行 exec 包装器，cronjob 只接受裸文件名）

### 遗留风险

- `glm-5.3-flash` 11:14/11:17 曾出现概率性 `401 Invalid token`（渠道级坏凭据），15:22 切换后需观察数轮；若 401 频繁则不宜长期当主力。
- 全局 `context_length: 1048576` 沿用未动。deepseek-v4-flash 实标窗口未知（网关不暴露），超长会话撞 400 时 fallback 不接 → 若 15:22 前出现 400 需临时降 ctx。
- coding-plan 池每 5 小时一窗，长期主力押在该池会在每窗耗尽时自动落 deepseek-v4-flash（设计内行为，非故障）。

## 七、终版（11:40，Boss 指令「现在就切」）

- glm-5.3-flash 实弹确认可用（直连 200 ×2，本会话 state.db + agent.log 双证据）后，Boss 指令提前切换，**15:22 一次性任务提前执行完毕并删除**（job 8b851e6f4e5e removed）。
- 终态：default + scheduler 主模型 = **glm-5.3-flash**；链 = deepseek-v4-flash → deepseek-v4-pro → doubao-seed-2-1-turbo-260628。
- 端到端实弹：会话 20261205_114026_bdc8dc 由 glm-5.3-flash 服务（8s 含进程启动）。
- 绿色飞书卡片已推（alert 走已验证的 cli_a93c6b1e → ou_d8ae71cd 通道）。
- 回滚点：`config.yaml.bak-20261205-113431`（default/scheduler 各一）→ 主 deepseek-v4-flash 链。
