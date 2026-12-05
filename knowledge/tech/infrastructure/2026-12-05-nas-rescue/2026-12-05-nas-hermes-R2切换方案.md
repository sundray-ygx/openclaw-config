# NAS hermes 复活判定与 R2' 执行方案（2026-12-05 15:20，取证回传后定稿）

## 1. 分流门判定（R3' 结论）：✅ 无分流风险

| 实例 | app_id 前缀 | 身份 |
|---|---|---|
| NAS gateway | **cli_a970** | NAS 自有飞书应用（cli_a9700b52） |
| ECS aliyun助手（default） | **cli_a93b** | 对话通道 app |
| ECS 日程管家（scheduler） | **cli_a93c** | 推送通道 app |

**三个 app 三个 ID，互不相同**——NAS gateway 用自己的 app 连 WS，与 ECS 双实例零交集。**0 号陷阱（同 app 双客户端抢事件）不成立**，restart 无分流风险。此判定基于三端 .env 实测前缀，非记忆推断。

## 2. gateway 健康判定：✅ 稳定运行（非崩溃循环）

gateway-starts.log 40 条启动记录（11-25 起）：
- 频率：每天 3-4 次，主节奏 **6 小时一次**（19:10 → 01:10 → 07:10 → 13:10），符合 `RestartSec=5` 之外的**周期性重启模式**——更像 daily cron/定时器或 supervisor 6h 策略，非崩溃循环（崩溃重启间隔应为秒级 RestartSec=5）
- 唯一乱点的一次：12-05 02:27（间隔 1.3h）——与今晚 nas_backup 02:00-02:04 窗口吻合，疑似备份或 DSM 任务触发的一次 restart
- 今天 B 段 journal：**零 error/warn（除已知 movieclaw MCP 提示）**；飞书 WS 无断连记录

## 3. 其余取证结论

- **frpc 活着**：`/volume1/Frp/frpc -c /volume1/Frp/frpc.toml`（02:26 起，进程在）。→ 5005 断**不是 frpc 整体掉线**，而是 frpc.toml 里 webdav 隧道条目的问题（或 NAS WebDAV 服务本身停了）。另注：frpc 跑在 volume1 上——坏盘 ro 但二进制可读执行，无碍。
- **cron 存活**：早报（08:00，昨天跑成 ok）、日反思（22:00，昨天 ok）、日安排滚动修正（22:30）至少 3 个任务 active，Last run 均 ok——**jobs.json 幸存且调度正常**。
- **PID 3002（bill-to-notion）已退出**：D 状态是暂时性 IO 等待，进程已结束，未演变成卡死事故。
- **全系统当前无 D 状态残留**（awk 扫描时只匹配到它自己）。

## 4. R2' 执行方案（六链切 volume2 + restart 门控）

**决策请求**：Boss 批准后执行。脚本 `nas-r2-symlink-cutover.sh` 流程：

```
前置检查（七目录在 volume2 且非空 + gateway running + 记录六链现状）
  → systemctl stop hermes-gateway
  → 六链 ln -sfn 切到 /volume2/RESCUE_FROM_VOL1/data/hermes-data/<dir>
      cron→cron-live, knowledge, memory, projects, scripts, tools
      （tools 卷侧无独立拷贝——见决策点②）
  → ls -la 回读验证（断言六链全部指向 volume2）
  → systemctl start hermes-gateway
  → sleep 90 观察窗
  → 判据：gateway_state.json gateway_state=running + 进程在 + journal 无致命错误
  → 失败即回滚：恢复原软链 + 报告
```

**决策点①**：六链全切 vs 只切四链（cron/knowledge/memory/projects）？
- 建议：**先切四链**。scripts/tools 在 volume1 是只读资源，gateway 读它们没有写风险；且 volume2 副本里 tools 没有对应目录（C-4 没拷 tools，1.4G）——硬切反而造死链。四链切完 gateway 写路径全部安全，风险最小。
- 若选六链，需先补拷 tools+scripts 到 volume2（加 2 分钟）。

**决策点②**：restart 时机——现在就切，还是等你说了算的窗口？gateway restart 离线 ~2 分钟；NAS 飞书 app 是独立通道，restart 不影响 ECS 双实例。

## 5. 遗留项（不阻塞 R2'）

- frpc webdav 隧道修复：查 frpc.toml webdav 段 + NAS WebDAV 服务状态（独立小任务）
- 早报任务 `Deliver: local`——0.19 的 cron 推送可能仍指本地而非飞书，R6 诊断报告里核对
- 今晚 02:00 nas_backup 走 WebDAV 通道，隧道没修好前预计失败推告警（预期内，收到勿慌）

## 6. R2' 执行结果（2026-12-05 15:24，验收 PASS ✅）

- 补拷：tools 1.38G（10,886 文件 rc=0 零新增 UNC）+ scripts 2 目录 0 传输（C-4 已拷，幂等）→ 成功=2 失败=0
- 六链切换：6/6 OK，全部指向 /volume2/RESCUE_FROM_VOL1/data/hermes-data/（ls -la 回读实锤）
- restart 观察窗：脚本 WARN（fatal=2）经复核定性——15:24:05 旧进程 15965 收飞书 WS 1000(OK) 正常关闭时 lark_oapi 抛的 TaskGroup Traceback，**restart 瞬间关闭噪声，非功能错误**
- 复核（r2-verify.sh）：gateway active + state=running pid=5061；**15:24:52 [Lark] connected to wss://msg-frontier.feishu.cn** = 飞书 WS 重连成功（cli_a970 自有 app，无分流）
- MCP movieclaw 连接失败为已知旧问题（容器停摆所致，docker 恢复后自愈），与本次切换无关
- 遗留小坑：`systemctl show -p MainPID` 返回空（DSM forking 型 unit 追踪不到），不影响运行；后续判活用 gateway_state.json 的 state+pid 为准

**结论：NAS hermes 数据写路径已全部脱离坏盘，gateway 健康运行中。R1/R3 免除（venv 活/.env 全），方案乙剩 docker 恢复 + R6 诊断报告。**
