# MovieClaw 四档优化——收官报告（2026-11-26）

## 一、已完成（本次会话闭环）
| 档 | 内容 | 结果 |
|---|---|---|
| a1 | qB 容器部署 | 6cefaa79fb16，WebUI 8085，bind /volume2/个人资料/Vedio→/media ✅ |
| a2 | 下载器接入 | downloader id=1 默认 ✅（凭证修复见下） |
| b | 飞书推送 cron | job 92e06e11950f，`0 9 * * *` forever ✅ |
| c | 重复文件清理 | 44 文件/17.4GB 进 .movieclaw-trash，purge 2026-12-03，复扫归零 ✅ |
| a3A | 订阅→下载→入库链路 | save_path=/media/downloads 生效；copytest 全链验证通过 ✅ |
| d3 | NO_PROXY 持久化 | compose 与运行时逐字一致，闭环 ✅ |
| d1 | CLI 重配对 | 误诊，取消 ✅ |

## 二、事故与修复（凭证纪律案例）
dl update 误把 `[REDACTED]` 占位串当真值回写 → qB 下载器登录失败。qB 侧以哈希替换法修复可登录，但 movieclaw DB `downloader_client.password` 列被写入 105 字符 PBKDF2 哈希（脏数据）。今日 dl verify 终态：**status=FAILED，last_error=「qBittorrent 拒绝访问」**，四次带内登录 401 实证。已固化 skill `credential-update-discipline`。

## 三、待 Boss 介入事项
### a3：PT 资源站点接入（必须 Boss 操作）
现状：Boss 无任何资源站账号，主流站均为邀请制。方案（定版）：
1. **过渡方案（无需凭证，已可用）**：qB 手动加磁力/种子 → movieclaw 监听 `/media/downloads` 自动识别入库（realtime_watch=true 已开）。手动流程：
   - 浏览器开 `http://NAS内网IP:8085`（admin / [密码问Boss自留真值]）粘贴磁力；
   - 下载完成后自动出现在库 1。
2. **主攻方案**：
   - M-Team / SunnyPT：蹲「开放注册窗口」（M-Team 定期开放，SunnyPT 不定期）；或朋友邀请保底。
   - hdwing / ubits：cookie 接入，需先有账号。
   - 拿到账号后发我凭证，我走 MCP `site add` 配置（api_key 类型=M-Team/Sunny，cookie 类型=hdwing/ubits）。
3. **Boss 需做的事**：① 决定先蹲哪些站的注册窗口 ② 有朋友资源就约邀请 ③ 拿到凭证发我，其余全自动。

### d：低优先项（需 Boss 凭证清单）
- CLI 设备重配对：已澄清为误诊，取消。
- 剩余项：**M-Team/Sunny/hdwing/ubits 等站点凭证**（归入 a3）；NO_PROXY 已闭环。d 档实际仅剩「等凭证」，与 a3 合并。
- ignored=184 条复核：多为 2012-2013 老散文件（NBA 集锦等），建议维持忽略；若要清理请明确指示（删除须确认）。

### a3a-opt：qB DefaultSavePath 改 /media/downloads（待 Boss 给密码真值）
- 方案已批准方向：改 `/config/qBittorrent/qBittorrent.conf` 的 `Session\DefaultSavePath=/media/downloads`（需容器重启，届时请批）。
- **阻塞**：downloader id=1 密码列为脏哈希。**请 Boss 提供 qB WebUI 密码真值**，我执行 `dl update` 写入 → 带内登录验证 → 改路径 → 重启（approval）→ verify 全绿。
- 若 Boss 不想发密码到对话：可自行在 qB WebUI 改密码后告知，我重配 downloader。

## 四、风险提示
- qB 多次登录失败可能触发 IP 封禁（verify 已提示），拿到真值后一次成功即可解除。
- trash 17.4GB 将于 12-03 自动 purge，确认无误即可放行。

## 五、终态更新（2026-11-28 补记，重发时以本节为准）
- **qB 端口迁移**：8085 → **31210**（新容器 77c402feec60）；外网经 frpc [sure] 隧道 `https://sure.ygxpro.online` 可达（200 验证）。上节「手动加磁力」中的 8085 地址作废。
- **凭证修复闭环**：Boss 已提供密码真值，哈希重置 + dl update 全量参数修复，downloader id=1 终态 **ACTIVE / usable=true / paths_healthy=true**（上节 FAILED 与「待 Boss 给密码」均已解决）。
- **a3a-opt 完成**：DefaultSavePath=/media/downloads + TempPath=/media/downloads/incomplete 已生效（conf 落盘 + 运行时读回复验）。
- **O1/O2/O3 完成（Boss 批复后已写入并读回复验）**：做种限制 ratio=2、做种时长 20160min（14 天）、临时目录 /media/downloads/incomplete + .!qB 后缀、会话超时 1800s（web_ui_secure_cookie v5.3 API 不再暴露，跳过）。
- 优化指南另见：`knowledge/tech/movieclaw/2026-11-26-qbittorrent-optimization-and-guide.md`。
- 剩余：a3/d 站点接入等 Boss 凭证；trash purge 12-03 放行确认。
