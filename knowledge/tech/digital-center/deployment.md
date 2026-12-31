# 数字中心门户（digital-center）部署手册（NAS 小群整理 2026-12-03）

个人数字中心门户：Node24 + Express 单体（宿主 systemd，:3346），前端 Vue3/Vite 构建静态件；读 = 只读代理 + 60s 内存缓存，写/深查 = 聊天栏预填经宿主 Hermes Agent CLI 子进程。设计文档见 repo `docs/superpowers/specs/2026-12-02-digital-center-design.md`（下称 spec），实现计划见 repo `docs/superpowers/plans/2026-12-02-digital-center.md`。

## 一、总体架构（spec §3，实现期微更新）

```
浏览器 dc.ygxpro.online（HTTPS；ECS nginx，/api/ → 3346）
   │  frpc [hermes-mobile]：远端 3346 → NAS 127.0.0.1:3346
NAS:3346 ── digital-center（宿主 systemd，Node24 + Express 单体：静态 dist/ + API）
   ├─ 鉴权：/api/auth/*（bcrypt + HttpOnly cookie，首登强制改密）
   ├─ 对话：/api/agent/chat（SSE）── spawn `hermes -z ... --resume <sid> --yolo`
   ├─ 只读代理（内存缓存 60s）：/api/pdca/* /api/kb/notion/* /api/library/*（OPDS）
   ├─ 本地数据：/api/kb/search（FTS5 索引 knowledge/）/api/finance/*（快照 JSON + 月报目录）
   ├─ 系统：/api/system/health（procfs + docker ps + systemctl 只读）
   └─ 上传：/api/upload（账单/电子书 → 临时目录）
                │ 写/深查（唯一路径）
                ▼
        宿主 Hermes Agent CLI 子进程（--yolo，继承记忆/skills/MCP/cron；hermes-gateway 不受干扰）
                ▼
        Notion MCP ｜ knowledge/ ｜ bill-to-notion ｜ MovieClaw MCP ｜ 系统
```

两条铁律：① 读 = 只读代理 + 60s 内存缓存；② 写/深查 = 聊天栏预填 prompt 经 Agent。API 层零业务逻辑、零 Notion 写调用。

与 spec §4 的差异（实现期拍板，Boss 确认）：监控不再独立成页（无 /monitor 路由），全部逻辑并入概览页「📡 系统状态卡」（四读数 + 摘要行 + 展开细节折叠区）。直链 /monitor 或旧 /assets/Monitor-*.js 会命中 SPA fallback 返回 index.html（200 空壳，属优雅降级非故障）。

## 二、systemd 单元（含与 spec §10 的字面差异，勿「修回」）

单元文件 `/etc/systemd/system/digital-center.service`，实配与 spec §10 字面有三处出入，**均为有意偏差**（单元文件内有注释说明）：

| 项 | spec §10 字面 | 实配 | 缘由 |
|---|---|---|---|
| ExecStart | `node app/server/dist/index.js` | `node src/index.js` | 服务端无构建步骤，入口即 src/index.js；`dist/` 是前端 Vite 产物目录，不存在 dist/index.js，勿当 bug 修 |
| WorkingDirectory | `.../digital-center/app` | `.../digital-center/app/server` | 同上，随入口落位 |
| 内存上限 | MemoryMax=512M | MemoryMax=512M + MemoryLimit=512M 双行 | DSM systemd 219 不支持 MemoryMax（需 ≥236），MemoryLimit 为同值旧语法；升级 systemd 后 MemoryMax 自动接管 |

其余实配：`Type=simple`、`After=network.target`、`Environment=NODE_ENV=production`、`Restart=on-failure` / `RestartSec=3`、`UMask=0077`（app.db 含密码哈希/聊天记录，防 644 落盘被同机其他用户读）。

## 三、与 spec §8 的有意偏差：上传文件不即席清理

spec §8 写「上传：……处理完清理」。实现为**不即席清理**：上传文件留存于独立临时目录，供 Agent 后续处理/导入（记账 dry-run 与电子书导入都以文件路径为工作对象，即删会破坏重试与排障）。可后补「30 天保留期」定时清理，尚未排期（记入遗留，待 Boss 排期）。类型白名单 + ≤10MB + 随机文件名照 spec 执行。

## 四、前置条件

1. **Notion share 两页面**（Boss 一次性操作，缺一则对应代理 400）：PDCA 看板页（6743c007…）与知识库看板页（4653faab…）须「连接」Hermes Integration。
2. **五库 env**：知识库页五库看板依赖 `.env` 的 NOTION_DB_KB_TOPIC / KB_LIB / KB_COLLECT / KB_IDEA / KB_TREASURE 五键（已配）。
3. **Calibre-Web**：OPDS 地址（默认 `http://127.0.0.1:6800`）+ Basic Auth 凭据。**CALIBRE_USER / CALIBRE_PASS 由 Boss 经 SSH 手写入 `.env`，不经对话、不进任何文档**。凭据缺失时代理退化为裸 fetch（服务端带不上凭据时路由层 502「数据源暂时不可用」）。
4. **外网拓扑**：ECS nginx dc.ygxpro.online → frpc [hermes-mobile] → NAS 127.0.0.1:3346；`/api/` 与 `/` 均指 3346（原 `/api/` 指向 8648 Studio，见退役清单）。机器侧验证全绿（HTTP/2 200、/api/healthz ok、未登录 401、SPA fallback 与内网一致）。外网另有两个与本门户无关的域名：cc.ygxpro.online 为历史遗留未配置域名（DNS 从未配置，解析 NXDOMAIN）——Boss 12-03 拍板由 cc 变更为 dc；hermes.ygxpro.online 属 Studio 体系（已停机 502）。
5. Hermes CLI 在宿主可用（`HERMES_BIN` 指向其可执行文件），并具备 Notion MCP / skills / 记忆——门户只 spawn 子进程，不配置 Agent 本体。

## 五、`.env` 变量表（`app/server/.env`，600 权限）

只列变量名与用途；**值一律不落文档**（红线 8）。改动后需 `systemctl restart digital-center` 生效。

| 变量 | 用途 |
|---|---|
| PORT | 服务监听端口（默认 3346） |
| SESSION_SECRET | 会话 token 哈希密钥 |
| NOTION_API | Notion API base（默认官方地址） |
| NOTION_TOKEN | Notion integration token（只读直查用） |
| NOTION_VERSION | Notion API 版本头（默认 2022-06-28） |
| NOTION_DB_DAY / WEEK / MONTH / QUARTER / YEAR / TODO / HABIT | PDCA 七库 ID（今日安排/周/月/季/年计划、待办、习惯） |
| NOTION_DB_FIN_SUMMARY / FIN_ASSET | 财务：账单汇总库 / 资产库 |
| NOTION_DB_FIN_TX_INCOME / FIN_TX_EXPENSE | 财务：收入 / 支出流水库 |
| NOTION_DB_FIN_REVIEW_MONTH / QUARTER / YEAR | 财务：月 / 季 / 年复盘库 |
| NOTION_DB_KB_TOPIC / KB_LIB / KB_COLLECT / KB_IDEA / KB_TREASURE | 知识库页五库 ID（知识主题/图书馆/资料搜集/灵感&文档/宝藏库） |
| CALIBRE_BASE | Calibre-Web OPDS 地址（默认 127.0.0.1:6800） |
| CALIBRE_USER / CALIBRE_PASS | OPDS Basic Auth（Boss 经 SSH 手写，不经对话/文档） |
| CALIBRE_WEB_URL | Calibre-Web 浏览器端 UI 地址（「继续阅读/原界面」外链） |
| HERMES_BIN | Hermes CLI 可执行路径（Agent 子进程入口；默认 /usr/local/bin/hermes） |
| DB_PATH_OVERRIDE | 测试/演练用临时库路径覆写（生产不用） |

代码侧常量（非 env）：`KNOWLEDGE_DIR=/volume1/hermes-data/knowledge`（FTS 索引与 /kb-files 静态根）、`FINANCE_DIR=KNOWLEDGE_DIR/life/finance`（快照/月报）。服务端其余可调项在 `app/server/src/config.js`（缓存 TTL、并发上限、SSE 超时等）。

## 六、日常运维命令

```
systemctl start digital-center        # 启动
systemctl stop digital-center         # 停止
systemctl restart digital-center      # 重启（改 .env / 更新代码后）
systemctl status digital-center       # 状态（主 PID / 内存 / 最近日志行）
journalctl -u digital-center -n 100 --no-pager   # 最近 100 行日志
journalctl -u digital-center -f       # 跟随日志
```

启动日志关键行：`digital-center listening :3346`（监听就绪）、`[fts] 知识库索引就绪：N 篇`（后台索引完成）、`[acp pool] 预热成功`（Agent 常驻进程入池）。日志里只会出现一次的 bootstrap 初始密码行仅在空库首启打印——见到即登记 Vaultwarden 并首登改密。

**更新流程**：repo 内 `git pull` → 前端改动需在 `app/web` 重新 `npm run build`（产物 dist/ 由服务端静态直读，无需重启即生效，重启亦可）→ 服务端改动 `systemctl restart digital-center`。服务端零构建步骤。

## 七、备份要点

1. `app/server/data/app.db`（SQLite：用户/会话哈希/聊天记录/上传台账/kv/FTS 账本 kb_files）——连同 `app.db-wal` / `app.db-shm` 一起备（WAL 模式）；严谨做法先 `systemctl stop` 再拷，恢复后 `start`。
2. `app/server/.env`（600）——全部凭据与库 ID 唯一落盘点；丢了只能逐项重配。
3. 其余（dist/、node_modules/、knowledge/）皆可再生：前端重新 build，knowledge/ 本身另有知识库备份体系。
4. 密码哈希不可逆：`users` 表丢了 = 重置密码走删库重建（bootstrap 流程会重新生成初始密码）。

## 八、实现期实测事实（手册新增，spec 未载）

1. **FTS 索引架构**（Task 14）：`node:sqlite` FTS5 虚表 `kb_fts` + 账本表 `kb_files`（path/mtime/size）。启动时后台**增量**同步（比对账本，只补新增/变更/已删除，扫描 statSync-only 不读内容，逐批 40 篇事务化写入、批间让出事件循环——服务保持响应）；每日 04:00 **全量**重建（清表重灌防漂移）。中断重启只补增量。**手册写完的新文档无需手动触发：04:00 全量或下次重启增量时自动收编。**
2. **监控并入概览**：无 /monitor 页与路由；SPA 对未知路径回 index.html（200 空壳）属优雅降级。系统状态能力在概览页（含网络读数=主接口相邻两拍差分实时速率）。
3. **Calibre OPDS 代理**：书架/封面经服务端带 Basic Auth 代理（浏览器 `<img>` 带不了凭据，封面走 `/api/library/cover/:num`）；在读标记存门户本地 kv（`library.reading`），非 Calibre 写路径；OPDS 只读红线，Calibre 侧零写操作。
4. **L1_SERVICES url 外网域名映射**（Boss 指令）：服务页「打开原界面」外链映射 `app/server/src/config.js` 内 L1 表——vaultwarden→vw.ygxpro.online、movieclaw→movieclaw.ygxpro.online、qbittorrent→sure.ygxpro.online、new-api→api.ygxpro.online；sing-box 无外网页面不渲染按钮。健康探测仍打本机端口（host/port 解耦）。

## 九、故障排查

| 症状 | 判断 | 处置 |
|---|---|---|
| 对话不流式（一次性吐全文） | 中间层缓冲 SSE：ECS nginx 或 frpc 对 `text/event-stream` 开了 proxy_buffering | ECS nginx 对应 location 加 `proxy_buffering off`（基建侧操作，Boss 处理）；先 `curl -N` 直打 NAS:3346 排除本机因素 |
| 代理接口 400 | Notion 页面未「连接」Hermes Integration，或库 ID 配错 | 核对 §四.1 两页面 share 与 §五 各 NOTION_DB_* 键 |
| 对话报 429 | Agent 并发超上限（3 个在途请求） | 等在途请求结束；上限在 config（agent_runner 资源护栏），个人使用无需调 |
| 知识库检索刚重启后结果偏少 | 冷库全量建索引期间为部分结果（后台分批进行，服务不阻断） | 等日志出现 `[fts] 知识库索引就绪`；生产已有索引时重启为增量，秒级完成 |
| 知识库五库看板某库卡片带「!」徽标 | 单库查询失败（该库 error 字段原地展示，其余四库不受影响） | 看该库 error 文案定位（token 失效/库 ID 错/网络） |
| 图书馆页「数据源暂时不可用」 | Calibre-Web 未起或 OPDS 凭据失效 | 核 Calibre-Web 存活与 CALIBRE_* 三键；真错看 journal `[library]` 行 |
| 服务 502/启动失败 | 看 journal | `journalctl -u digital-center -n 200`；配置类错误在启动即抛，修 .env 后 restart |
| 登录一直「用户名或密码错误」 | 空库首启后的 bootstrap 初始密码未改或遗忘 | 初始密码只在空库首启日志打印一次；均不可得则删 app.db 重建（连带聊天记录，先备份权衡） |

## 十、红线提示（运维同样适用）

不重启/不干扰 hermes-gateway（门户只用 CLI 子进程）；Notion 写操作只经 Agent MCP，API 层零写调用；`.env` 与 app.db 不进 git、不贴对话；静态服务根限定 dist/ 与 knowledge/（防穿越已有 realpath 闸口，勿在 nginx 侧另开目录别名绕过）。
