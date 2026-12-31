# 个人数字中心（Digital Center）实现方案书

> 定版日期：2026-12-02 ｜ 决策人：Boss ｜ 规划：小群（Hermes Agent）
> 状态：方案已批复（四项决策全确认），待实现
> 交付对象：Claude Code（本文件为实现工作的完整输入）

---

## 0. 一句话目标

在 NAS 上从 0 打造一个 Web 门户「个人数字中心」，以**宿主正在运行的 Hermes Agent 为唯一大脑**，通过 AI Agent 驱动整合既有全部业务（OKR/资产财务/记账/知识库/今日安排/服务监控），门户仅是薄壳，**API 层零业务逻辑**。

## 1. 已批复的四项决策（不可更改）

| # | 决策 |
|---|---|
| 1 | 架构 = 宿主 Hermes（飞书侧同一实例）为唯一大脑 + 从 0 新建门户；不基于旧 projects-console 重构，代码零继承 |
| 2 | Hermes Studio（ekkoye8888/hermes-web-ui 容器，已停止）**保留不动**（stopped 备用）；其 8648 端口、frpc `[hermes-studio]` 隧道、hermes.ygxpro.online 域名全部**原状保留，数字中心不占用** |
| 3 | 首期业务七板块已认可，后续再议新增业务 |
| 4 | 外网入口复用 `https://cc.ygxpro.online` + frpc `[hermes-mobile]` 隧道（NAS:3346）。数字中心**监听 NAS:3346**（顶替已停的 hermes-mobile 服务位置），frpc 与 ECS nginx 均**零改动**（cc.conf 现役路由 `/`→3346 已就绪），服务启动即通。**必须有用户名密码鉴权** |

## 2. 环境现状（已实测取证，实现时直接引用）

### 2.1 宿主 Hermes Agent（大脑，勿动）

- 版本 v0.19.0，`/usr/local/bin/hermes`，pip 安装于 `/volume1/hermes-data/hermes-agent-v0.19.0`
- gateway systemd 服务 `hermes-gateway.service` 7×24 运行（飞书在线）——**实现过程不得重启/干扰 gateway**
- MCP 已接：notion（官方托管端点，77 工具）、firecrawl（本地容器 fc-api :3002）、movieclaw（:31200）
- 记忆/skill/cron 全部现成且生产验证中
- **headless 调用接口（已验证 CLI 帮助）**：
  ```bash
  hermes -z "一句话任务"            # 单轮无界面执行
  hermes -z "..." --resume <SESSION_ID>   # 会话续接（多轮对话核心）
  hermes -z "..." --pass-session-id       # 回显 session id 供前端保存
  hermes -z "..." --yolo                  # 跳过确认（服务端调用必须）
  # 探索项：hermes serve / hermes portal / hermes acp 可能有更优的常驻接口，实现阶段0评估
  ```
- 注意：`hermes agent` 子命令不存在，勿照抄其他项目文档

### 2.2 端口与隧道

| 端口 | 占用 | 说明 |
|---|---|---|
| **3346** | 空（hermes-mobile 服务已停，free） | **数字中心监听此端口**。frpc `[hermes-mobile]` 隧道（NAS:3346↔ECS:3346）现成，ECS cc.conf 路由 `/`→3346 现役，服务启动即通 |
| 8648 | 空（Studio 已停，free） | **保留给 Studio 备用体系**（hermes.ygxpro.online + frpc [hermes-studio]），数字中心不占用 |
| 3200/3300 | projects-console（旧） | 不动，阶段3出退役清单 |
| 3012/3011 | Vaultwarden | 鉴权凭据存储 |
| 31200 | MovieClaw MCP | 业务板块数据源 |

### 2.3 关键数据源

| 数据 | 位置 |
|---|---|
| OKR 全体系（目标→KR→月/周计划栈） | Notion（经 notion MCP 读写；Agent 直接调即可，API 层不需要自己连 Notion） |
| 资产配置/财务快照 | Notion 库 data_source=`3be7772a-4011-8340-b88a-871956675c49`；快照 JSON 归档在 `knowledge/life/finance/reports/YYYY-MM/` |
| bill-to-notion 记账管线 | skill `bill-to-notion`（CSV/XLSX→Notion 收支库，支持 dry-run），脚本在 projects/bill-to-notion/ 与 skills 内 |
| PDCA 看板 | Notion 页面 `6743c007-47f6-4930-b02e-8855d2de5305`，内嵌六组库：每日待办 b21575f6 / 每日习惯 6389cee2 / 日计划·复盘 2bd7772a / 周计划·复盘 61dd4e50 / 月计划·复盘 50b8a676 / 季度·复盘 baa50023 / 年度·复盘 c678a4c3（**前置于实现：Boss 须将 PDCA 页 share 给 Hermes Integration，否则数据库 query 400**） |
| 知识库看板 | Notion 页面 `4653faab2c6a45a493d5ad218be84a7c`，内嵌五库：知识主题 ca709c27 / 图书馆 e32f276d / 资料搜集 0af77104 / 灵感&文档 ce098b00 / 宝藏库 a0879c55（同上须 share Integration） |
| 今日安排/每日待办 | Notion 日计划库（PDCA 内嵌）+ `~/.hermes/memory/daily/`（富文本多段结构，只读展示勿改写） |
| 知识库 | `/volume1/hermes-data/knowledge/`（Markdown 树）+ Calibre-Web :6800 电子书 |
| NAS 服务健康 | procfs（CPU/内存/磁盘/网络）+ docker ps + systemctl 核心服务清单：frpc/hermes-gateway/docker/smbd/sshd/nginx（只读） |
| 独立服务 | Vaultwarden :3012 / MovieClaw :31200 / qBittorrent :31210 / new-api :3000(经172.17.0.1) / sing-box :1080 —— L1 状态卡+外链 |

## 3. 总体架构

```
浏览器（cc.ygxpro.online，HTTPS）
   │
ECS nginx cc.conf（现役不改：TLS 通配证书 + 路由 `/`→ECS:3346）
   │
frpc 隧道 [hermes-mobile]（现成不改：NAS:3346 ↔ ECS:3346）
   │
NAS :3346 ──▶ digital-center 服务（单体：前端静态 + 薄 API，同源同端口）
                │ ① POST /api/auth/login      用户名密码 → session token
                │ ② POST /api/agent/chat      spawn `hermes -z ... --resume`（SSE 流式回显）
                │ ③ GET  /api/pdca/*          PDCA 六组库只读代理（Notion API 直查，缓存60s）
                │ ④ GET  /api/kb/*            Notion 知识库五库只读代理 + 本地 FTS5 检索
                │ ⑤ GET  /api/finance/*       财务快照 JSON / 月报目录索引 / HTML 月报静态服务
                │ ⑥ GET  /api/library/*       Calibre-Web 书架只读代理（OPDS）
                │ ⑦ GET  /api/system/health   procfs + docker ps + systemctl 状态（只读）
                │ ⑧ POST /api/upload          账单/电子书上传（落临时目录，限大小）
                │ （所有 Notion 写操作与深查一律经②走 Agent；③-⑥ 只读，
                │   预置快捷指令按钮即预填 prompt，保证写路径单一驱动）
                ▼
         宿主 Hermes Agent（--yolo headless，继承记忆/skill/MCP/cron）
                ▼
   Notion MCP │ knowledge/ │ bill-to-notion │ MovieClaw │ 系统
```

**核心设计原则**：
1. **Agent 是唯一业务执行路径**。OKR/资产/记账页面不做自研 Notion 直连，页面上的数据按钮=预填 prompt 发给 Agent；API 层只做 ①鉴权 ②Agent 进程管理（spawn/流式/超时/会话存储）③③④两个纯技术只读接口。这保证「网页里的我 = 飞书里的我」且无逻辑分叉。
2. **单体部署**：一个 Node（或 Python）服务同时出静态前端与 API，单容器/host 进程，不引入数据库服务（会话/凭据用 SQLite 文件）。
3. **无包袱**：不 import projects-console 与 Studio 任何代码；UI/UX 全新设计。

## 4. 首期业务板块（12-02 二次批复定版：七板块 v2）

| 板块 | 内容与呈现 | 数据源/实现 |
|---|---|---|
| **对话**（首页） | Agent 聊天窗：流式回复、工具调用轨迹展示、历史会话列表/切换 | /api/agent/chat + SQLite 会话表（存 hermes session id） |
| **PDCA** | ①今日卡：今日安排（富文本多段渲染）+ 每日待办 + 习惯打卡 ②周期计划栈：周/月/季/年「计划↔复盘」配对卡片，当前周期置顶，含进度与复盘状态灯 ③复盘时间线。**OKR 不在门户呈现，管理回归 Notion** | Notion PDCA 看板（页面 id 6743c007...，六组计划/复盘内嵌库）只读直查 + 「深查」快捷 prompt 走 Agent |
| **财务中心**（原资产+记账合并） | 五环闭环流程条（顶部可视化，点环进详情）：**记账导入**（上传→bill-to-notion 预览→dry-run→落库）→ **财务分析**（月检六板块指标）→ **财务复盘**（复盘候选/待批项）→ **资产盘点**（配置库 60/20/12/8 + 净资产快照四指标）→ **账单月报**（reports/YYYY-MM/ 归档列表 + HTML 月报查看） | Notion 财务库/配置库（3be7772a）+ knowledge/life/finance/reports/ 快照 JSON + bill-to-notion skill（经 Agent） |
| **知识库** | 主视图 = Notion 五库看板卡片流（知识主题/图书馆/资料搜集/灵感&文档/宝藏库）；第二标签 = 本地 knowledge/ FTS5 检索 | Notion 知识库看板（页面 id 4653faab...，五内嵌库）只读 + /api/kb/search |
| **图书馆** | 承接 Calibre-Web：书架浏览、阅读（跳转其内置 reader，不重造阅读器）、上传导入、读书笔记（经 Agent 写 Notion「图书馆」库，与知识库板块联动形成 书→读→笔记→知识库 闭环） | Calibre-Web :6800（OPDS/接口）+ Notion 图书馆库（写路径经 Agent MCP） |
| **服务** | 系统监控：CPU/内存/磁盘/网络实时图（procfs 采集）+ Docker 容器列表（状态/端口）+ 核心 systemctl 服务健康灯（frpc/hermes-gateway/docker/smbd/sshd/nginx） | /api/system/health（只读） |
| **服务入口** | 独立服务融合分三档：**L1** 状态卡+外链（Vaultwarden/MovieClaw/qBittorrent/new-api/sing-box，状态灯+跳转）；**L2** Agent 驱动（有 MCP 的服务可对话操作，如 MovieClaw 查片下载）；**L3** 敏感管理不做（密码/渠道配置等留原界面——安全边界：门户只做状态可见，不做变更操作） | 状态探测（端口/容器健康）+ 外链 URL + L2 走 Agent MCP |

## 5. 鉴权体系（决策4 要求）

- 用户名+密码登录页 → 服务端校验（bcrypt）→ 签发 HttpOnly session cookie/token
- 凭据初始值：实现时生成随机强密码，**写入 Vaultwarden 新条目**（登目名 digital-center），并把初始凭据安全交接给 Boss（首登后强制改密）
- 所有 /api/* 除 login 外鉴权中间件强制
- 全站经 HTTPS（`cc.ygxpro.online` 走 ECS 现有 Let's Encrypt 通配证书；实测 TLS 正常，当前 502 根因 = NAS 侧 3346 上游服务已停，数字中心顶位后即修复）
- frpc/ECS 全链路**零配置变更**：不新建隧道、不改 frpc.toml、不重启 frpc、不改 ECS nginx。历史依据（2026-09-22 定版）：ECS `/etc/nginx/conf.d/cc.conf` 路由 `/`→3346(hermes-mobile)、`/api/`+`/socket.io/`→8648(Studio 遗留，对数字中心无害)
- 阶段3 可选清理项（列清单待 Boss 批）：cc.conf 中 `/api/`+`/socket.io/`→8648 旧路由移除（Studio 退役时一并处理）

## 6. 分阶段执行计划（每阶段完成需汇报验收）

### 前置条件（实现开始前 Boss 操作，一次性）
- 在 Notion 中把 **PDCA 看板页** 与 **知识库看板页** 两个页面的「连接」添加 Hermes Integration（页面级共享即可，子库随之可查）。未共享则 /api/pdca、/api/kb 的数据库 query 返回 400

### 阶段0 · 验证门（半天，最先做，gate）
1. 实测 `hermes -z "..." --pass-session-id --yolo`：冷启动耗时、stdout 格式、session 续接正确性、超时/中断行为、并发两条会话是否安全
2. 评估 `hermes serve / portal / acp` 是否提供更好的常驻接口；若无，封装 `agent_runner` 模块（spawn+流式解析+超时杀进程+会话映射）
3. **产出**：验证报告 + agent_runner 可用 demo。若 headless 路线不达标 → 停下向 Boss 报备换路线，不得自行绕过

### 阶段1 · 骨架（2天）
- 新项目 `/volume1/hermes-data/projects/digital-center/`（git init，含 docker-compose/部署脚本）
- 后端：Express/FastAPI 单体，实现 /api/auth、/api/agent/chat（SSE）、会话 SQLite
- 前端：Vue3+Vite 全新 UI（对话首页 + 侧边导航七板块骨架）
- 部署：监听 :3346，验收 = 浏览器（内网 IP:3346）登录后与 Agent 多轮对话，Agent 能真实调 Notion 查到资产数据

### 阶段2 · 业务板块（3-4天）
- 按第4节七板块逐个实现；每板块验收 = 页面展示真实数据（非 mock）
- PDCA 板块：六组库只读代理 + 今日卡富文本渲染 + 周期计划栈配对卡片
- 财务中心：五环流程条 + 导入/分析/复盘/盘点/月报五视图
- 知识库：Notion 五库卡片流 + FTS5 索引（启动刷新或 cron 增量）
- 图书馆：Calibre-Web 书架代理 + 上传导入 + 读书笔记经 Agent 写 Notion
- 服务板块：procfs 采集 + 容器/服务健康 + L1 状态卡五张
- 服务入口 L2：MovieClaw 等 MCP 服务对话操作联调

### 阶段3 · 收口（1-2天）
- 鉴权安全审查（会话过期、爆破限制、路径穿越防护——静态文件服务必须 root 限定在 knowledge/ 与 dist/）
- 外网验证：hermes.ygxpro.online 经隧道全流程可用（Studio 体系回归确认，不受影响）
- 外网验证：cc.ygxpro.online 全流程（服务起后即通，验证 TLS/鉴权/对话）
- git 提交 + 部署文档写入 `knowledge/tech/digital-center/`
- 产出旧 console / Studio 退役清理建议清单（只列清单不执行，Boss 批复后处理）

## 7. 红线与避坑（来自生产事故教训，必须遵守）

1. **禁止重启/干扰 hermes-gateway 服务**（飞书在线生产）；Agent 调用全部走 CLI 子进程
2. **脱敏占位符永不回写**：任何从页面/输出读到的 `***`/REDACTED 类值不得写回任何存储（历史事故：MovieClaw 密码被掩码污染）
3. 对 Notion 的写操作一律由 Agent 经 MCP 完成；API 层不得直写 Notion
4. daily/plan 富文本文件只读展示，禁止前端触发改写
5. 静态文件服务防路径穿越；上传文件落独立临时目录并限大小
6. NAS 资源有限：单容器内存预算 ≤512MB，不引入新数据库/消息队列
7. 实现中任何「承诺失效」（性能远超预期、路线不可行）必须停下汇报，不得静默换方案
8. 凭据（登录密码、token）不进 git，走 .env（600 权限）+ Vaultwarden 登记

## 8. 验收总标准

- [ ] cc.ygxpro.online 打开登录页（TLS 正常、走 3346 隧道），用户名密码可登录
- [ ] 对话页多轮会话，Agent 查询 OKR/资产返回真实 Notion 数据（与飞书侧一致的记忆口径）
- [ ] PDCA 页：今日安排富文本渲染正确（多段/红色优先级样式）+ 周/月计划栈卡片显示当前周期真实数据
- [ ] 财务中心：上传样例账单 dry-run 成功；资产盘点卡显示最新快照四指标；月报 HTML 可打开
- [ ] 知识库：Notion 五库卡片流有真实条目；本地检索命中并可跳转
- [ ] 图书馆：书架显示 Calibre-Web 真实书目；上传一本样例书成功；读书笔记经 Agent 写入 Notion 图书馆库
- [ ] 服务：CPU/内存/磁盘实时数据与 top/df 实测一致；五个 L1 状态卡状态正确
- [ ] 记账上传一份样例账单 dry-run 成功
- [ ] 知识库检索命中真实文档并可跳转阅读
- [ ] 七板块页面无 mock 数据
- [ ] gateway 全程未受影响（验收时 `systemctl status hermes-gateway` 正常且无重启记录）
- [ ] git 全程留痕，部署手册归档
