# 宿主 hermes 任务无响应 - 根因修正报告 (2026-09-23 00:05)

> 修正前序诊断：certifi 路径问题只属于 v0.21.0，与当前 v0.19 运行无关

## 修正后的事实链

### 时间线（2026-09-22，本地时间）
| 时间 | 版本 | 事件 |
|------|------|------|
| 09:09 | - | 飞书消息正常处理 ✅（当天最后一条 inbound）|
| 17:16 | - | **new-api 上游开始间歇 502**（agent.log 首条）|
| 17:15~17:28 | v0.19 | systemd 重启 ×2 |
| 21:07 | v0.19 | SIGTERM；shutdown 通知发失败（ConnectionReset）|
| 21:09~21:23 | v0.21.0 | Boss 切 v0.21：certifi 坏路径 → 发送全挂 |
| 21:24 | v0.19 | hermes-rollback restore 回 v0.19 ✅ |
| 22:00 | v0.19 | daily-reflection cron：502×3 重试 → **FAILED** |
| 22:30 | v0.19 | 日安排滚动修正 cron：502×3 → **FAILED** |
| 23:26~23:45 | v0.19 | systemd 重启 ×2（当前进程健康）|
| 23:57 | - | 最后一条 502 |
| 00:04 | - | 实测恢复：内网/公网、stream/非stream 全部 200 ✅ |

### 根因：new-api 网关上游渠道间歇性 502（17:16~23:57）

证据：
1. 失败的两个 cron（daily-reflection、日安排滚动修正）均配置
   `provider=custom:new-api, model=glm-5.3-flash`
2. base_url = `http://172.17.0.1:3000/v1`（NAS 本机 new-api 容器）
3. agent.log 该时段 182 条 `Error code: 502`，全部 provider=custom
4. 同期容器会话走 provider=zai（智谱直连）全部成功 → 排除 LLM 厂商故障
5. 00:04 复测：同 key、同地址、stream/非stream 均 200 → 间歇性，已恢复
6. 影响面：任务重试 3 次全 502 → FAILED → Boss 没收到日反思卡和明日安排卡

### 已排除
- ✗ v0.19 本身故障：当前进程 feishu connected、cron 心跳每 5 分钟正常 completed
- ✗ certifi 路径：只属于 v0.21.0 的 venv，v0.19 的 venv 自带证书完好
- ✗ hermes-rollback 操作：正确且及时 ✅
- ✗ 磁盘空间：md0 正常

### 遗留疑点（如 Boss 晚间发过飞书消息）
gateway ws 显示 connected 但 09:09 后零 inbound。
可能性：飞书事件投递给了其他连接（僵尸进程/多端登录）。
验证：宿主机 `ps aux | grep -c "[h]ermes.*gateway"` 应为 1。

## 建议（供决策）

| # | 建议 | 优先级 |
|---|------|--------|
| 1 | 无需动 hermes 版本，v0.19 运行正常 | - |
| 2 | 今晚 22:00/22:30 失败的两个任务已自愈，明晚正常触发；或手动补跑日安排修正 | 高 |
| 3 | new-api 渠道排查：登录 new-api 后台看 17:16~23:57 渠道错误日志，确认是哪个上游渠道 502 | 高 |
| 4 | cron 失败告警补强：任务 FAILED 时只有日志无推送（因推送也走同一故障网关）→ 考虑 cron 失败走 zai 直连兜底推送 | 中 |
| 5 | v0.21.0 的 certifi 软链修复（下次切换前必须修）：`ln -sfn /volume1/hermes-data/hermes-agent-v0.21.0/venv /usr/local/lib/hermes-agent/venv` | 中 |
| 6 | 排查 systemd 今晚 7 次 SIGTERM 重启的来源 | 中 |
