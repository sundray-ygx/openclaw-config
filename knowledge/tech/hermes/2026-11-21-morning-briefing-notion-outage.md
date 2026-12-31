# 早报未推送诊断与修复（2026-11-21）

> 事故定性：2026-11-21 08:00 早间简报执行失败未推送。直接死因是 Notion 直连链路劣化撞上脚本超时预算缺陷；同时发现并修复了 11-20 批复上线的 Notion MCP 自动续期 cron「上线即残废」问题。

## 一、时间线与证据

| 时间 | 事件 | 证据 |
|---|---|---|
| 11-20 08:00 | 早报缺席（gateway fd 泄漏事故，另案已修） | executions.db: status=unknown "Scheduler restarted, owner exited" |
| 11-20 12:29 | 手动续期成功（当日唯一一次成功续期） | notion_mcp_refresh.log |
| 11-20 12:55 | 刷新脚本加 flock 锁，**漏 `import fcntl`**，未实跑验证 | 脚本 mtime；此后 7 次调度 NameError 全崩 |
| 11-20 20:29 | 12:29 续期的 token 过期（8h），此后无自动续期 | expires_in=28800 推算 |
| 11-21 02:30 | Notion 镜像备份管线启动，07:49 后挂死（无超时保护） | pipeline_20261121.log 停在 pages 500/15716 |
| 11-21 08:02 | 早报 cron 执行：notion_daily_fetch.py 子进程 120s 超时被杀，脚本 exit 1 | cron output/2026-11-21_08-02-16.md |
| 11-21 07:57/08:02 | gateway journal: MCP 'notion' 重连 5 次失败被 parking（token 过期症状） | journalctl |

## 二、根因链（四层）

1. **直接死因**：morning_briefing.py 给 Notion 拉数子进程 120s 超时，`subprocess.TimeoutExpired` 无捕获直接炸穿 main（returncode≠0 有降级路径、超时没有）。
2. **预算错配**：notion_lib.py 单请求 curl 30s × 失败退避重试 5 次（1+2+4+8+16s 间隔），briefing 流程约 7 个串行请求，内层最坏 ~180s > 外层 120s——链路一慢必死。
3. **触发条件（实弹实测 09:00）**：api.notion.com 直连劣化——DNS 解析 5.16s（对照组 baidu 0.11s），单请求完整握手 6.3s。resolv.conf 首选 8.8.8.8 国内直连不稳是长期背景因素；11-12~11-19 能过是因为链路快。
4. **并发独立故障**：续期 cron 上线以来 0 次自动成功（fcntl NameError），token 昨晚 20:29 已死 → gateway MCP Notion 通道 parking（影响 mcp_notion_* 工具，不影响走 NOTION_API_KEY 的脚本管线，两条认证链独立）。

## 三、修复清单（Boss 批复「按推荐建议执行」，09:00-09:05 完成）

| 项 | 动作 | 验证 |
|---|---|---|
| A1 | 实弹补发 2026-11-21 早报 | `[SILENT]` + EXIT=0，卡片已达 |
| A2 | fetch 超时 120→300s；`except subprocess.TimeoutExpired` 降级兜底（Notion 全挂也发卡，分区显示失败文案） | py_compile 双运行时 OK；--dry-run 45s 全数据跑通 |
| B1 | 续期脚本补 `import fcntl`（/root/.hermes/scripts 为软链，单文件） | py_compile py3.8 OK |
| B2 | 手动跑续期 --no-restart | 日志：`refresh+落盘 ok: AT/RT 轮换 expires_in=28800` + `cycle ok: mcp_test=pass`，EXIT=0 |
| B3 | 不手动重启；10:10 cron 自动走 restart-only 分支（.env 新 token + gateway 旧 token 已过期 → kill -9 + Restart=always） | 待观察 |
| C1 | kill 挂死 6h 的镜像管线（pid 22280/22284，TERM 退出） | ps 残留为空 |

## 四、遗留观察项

- 10:10 gateway 自动重启（约 1-2 分钟中断），验证新 token 生效：journal 无 401/parking。
- 今晚 02:30 镜像管线自然重跑；**长跑管线无超时保护**是已知隐患，挂账待改。
- 慢 DNS 若持续（早报 fetch 长期贴 300s 上限），后续考虑 resolv.conf 调序或 notion_lib curl 加 `--resolve`/IP 直连缓存。
- notion_daily_fetch 无独立告警面：本次靠 Boss 人工发现断推。可考虑「早报失败 → 飞书红卡」通知链（挂账）。

## 五、教训

1. **改完必须实跑一次才算交付**——flock 一行 import 漏掉，静默后台脚本崩 7 次无人知（已写入 skill mcp/notion-mcp-oauth 坑清单）。
2. **外层超时必须覆盖内层最坏预算**（120 < 180 错配），且超时路径要有降级兜底，不能只兜 returncode。
3. 诊断期实弹探测用无密钥 GET（401 即证明链路通）+ 对照组，可定性网络层而不碰凭据。

## 关联

- 11-20 fd 泄漏事故：memory「gateway 故障三源」、会话 20261120_091054_2e08dc6d
- skill: mcp/notion-mcp-oauth（续期手册+本次教训）、hermes-gateway-troubleshooting、reporting-triage
