# qBittorrent 配置优化与使用指南（2026-11-26）

> 部署：lscr.io/linuxserver/qbittorrent:v5.3.1，容器 77c402feec60
> WebUI：外网 https://sure.ygxpro.online（frps 隧道+nginx TLS）｜内网 http://172.17.0.1:31210
> 存储：/media → /volume2/个人资料/Vedio（1.8T，已用 87%，剩 239G）

## 一、配置优化建议（待决策）

### O1. 做种自动淘汰 ⭐推荐
- 现状：做种无上限（ratio=-1），磁盘 87%。
- 建议：`max_ratio_enabled=true, max_ratio=2.0`（分享率达 2 停种）+ `max_seeding_time_enabled=true, max_seeding_time=20160`（14 天兜底，二选一触发）。
- 影响：腾盘空间；接 PT 后按站点保种规则单独调。
- 执行：API setPreferences，即改即生效。

### O2. 临时文件隔离 ⭐推荐
- 现状：temp_path_enabled=False，半成品混在 downloads。
- 建议：`temp_path_enabled=true, temp_path=/media/downloads/incomplete, incomplete_files_ext=true`。
- 好处：movieclaw 监听不会误识别半成品；目录已预建（775）。
- 执行：API setPreferences，即改即生效。

### O3. WebUI 安全加固 ⭐推荐
- 建议：`web_ui_secure_cookie=true`（经 nginx HTTPS 访问）、`web_ui_session_timeout=1800`。
- 保持：bypass_local_auth=true（内网 movieclaw 免登录依赖它）。

### O4. DHT/PEX/LSD——接 PT 后必关 🔶条件执行
- 现状：全开。公网磁力场景正确；**PT 场景是封号红线**（DHT 泄漏 tracker hash）。
- 决策：现阶段磁力保留；拿到 M-Team/Sunny 账号后：`dht=false, pex=false, lsd=false` + `anonymous_mode` 按站点要求。
- 此项现在不执行，写入 PT 接入 checklist。

### O5. 不动项（评估后否决/观察）
- BT 端口 6881 公网暴露：不动（家用 NAS 被动模式可接受，追求速度另议）。
- 限速/调度器：默认，宽带独享无需限。
- 磁盘 87%：O1 执行后缓解；trash 17.4GB 12-03 purge 再释放。

## 二、使用指南

### 应用场景
1. **追剧/电影自动下载**：movieclaw 订阅 → 搜索种子 → qB 下载 → 监听导入自动入库（已闭环）。
2. **手动磁力下载**：外网 WebUI 粘贴磁力/种子文件 → 落 /media/downloads → 自动入库。
3. **资源收藏**：老资源（NBA 集锦等）通过磁力补档。

### 基础操作（外网 WebUI）
- 登录：https://sure.ygxpro.online（admin / 您的密码）
- 加种子：顶部 ➕ 图标 → 粘贴磁力链接或上传 .torrent → 确认（保存路径默认 /media/downloads 勿改）
- 查看进度：Transfers 页，速度/peer/做种状态一目了然
- 手机端：qB 用 Web UI 即可（浏览器访问）；或第三方 App（如 qBitController）填外网地址+账号

### RSS 订阅（追更神器）
1. WebUI 左栏 RSS 图标 → Add feed → 填资源站 RSS 地址（如 M-Team 的 movie/tv RSS）→ 保存
2. 自动下载规则：RSS Downloader → 新建规则 → 匹配关键词（如 `Stranger Things S05.*1080p`）→ 勾选该 feed → 保存
3. 之后新集发布自动匹配下载，无需人守。刷新间隔默认 30 分钟（rss_refresh_interval=30）。
4. 技巧：规则里用正则精准匹配；同一 feed 多规则按优先级；配合"自动 TMM"按类别分流保存路径。

### 使用技巧
- **分类（Categories）**：右键左侧分类栏新建（如 movie/tv/xxx），保存路径可按类分流；movieclaw 监听按内容识别，分类主要用于 qB 侧管理。
- **限速**：底部状态栏 🐢 图标切换备用限速（当前 alt=10MB/s）——白天限速晚上放开可用调度器（Tools→Options→Speed）。
- **分享率查看**：Transters 列右键勾选 Ratio 列，>=2.0 可停种（配合 O1 自动）。
- **磁盘保护**：下载前看一眼剩余空间（现在 239G）；大种子（>100G）先清盘再下。
- **导入 PT 站种子**：站点下载 .torrent 或复制种子页链接，WebUI ➕ 上传；接 PT 后记得 O4 关 DHT。
- **WebUI 换密码**：Tools→Options→WebUI；改完告诉我同步 movieclaw downloader。

### 与 movieclaw 的联动（已闭环链路）
```
订阅/RSS(moviewclaw) 或 手动磁力(qB)
        ↓ qB 下载到 /media/downloads
        ↓ movieclaw 实时监听(realtime_watch)
        ↓ 识别(TMDB) → 规范命名 → 入库库1(/media)
        ↓ 飞书每日 9:00 推送(b档cron)
```

## 三、执行清单（待批）
| 项 | 动作 | 风险 |
|---|---|---|
| O1 | setPreferences 做种上限 ratio=2.0 / 14天 | 无（即改即生效） |
| O2 | setPreferences 临时目录+后缀 | 无 |
| O3 | setPreferences secure_cookie + timeout 1800 | 无 |
| O4 | 暂不执行，写入 PT 接入 checklist | — |
