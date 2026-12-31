# Firecrawl Local 自托管部署与应用指南（2026-11-24）

> 本机 local 编译+部署全记录。前半为认知篇（是什么/解决什么/应用场景/如何应用），后半为部署实录与坑单。示例命令均为当日实测真值。

## 导读

**一句话**：Firecrawl Local 是把「网页 → LLM 友好数据」的转换引擎搬到自己 NAS 上跑，通过 MCP 协议暴露为 Hermes 会话内可直接调用的 31 个工具，抓取全程不出本机、不花云端点数。

**三层结构**：

```
Hermes Agent
  └─ MCP 协议层：firecrawl-mcp 3.41.0（宿主 node 直跑，31 工具）
      └─ 本地引擎：firecrawl-local serve（fc-api 常驻容器 :3002）
          └─ FIRECRAWL_CLOUD=off，全部请求本机完成（0 credits）
```

---

## 一、是什么

### 1.1 Firecrawl 本体

Firecrawl 是一个网页抓取/转换引擎，核心能力四件套：

| 能力 | 做什么 | 典型输入→输出 |
|---|---|---|
| scrape | 抓单页 | URL → 干净 Markdown（去广告/导航/脚本噪音） |
| crawl | 站点级多页抓取 | URL + 范围规则 → 一批页面内容 |
| map | 只枚举 URL 不抓正文 | 域名 → URL 清单（找页面用） |
| parse | 本地文件解析 | PDF/HTML/Word → Markdown |

它有两条形态：**Firecrawl 托管云**（SaaS，按 credits 计费）和 **Firecrawl Local**（同一套 API 协议的本地实现，Rust 写的 `firecrawl-local`，crates.io 开源，本项目编译的就是它 0.1.1）。两者 API 形状一致，MCP 层（firecrawl-mcp）可以指向任意一端——本项目把 API 指到本地、关掉云端兜底（`FIRECRAWL_CLOUD=off`），因此数据流是纯本机的。

### 1.2 本项目落成的东西

- **本地引擎二进制**：`firecrawl-local`（23M，Rust 编译产物，源码 firecrawl-main/apps/local），以容器方式常驻运行（宿主 glibc 过老直跑不了，见坑单#1）
- **MCP 协议层**：firecrawl-mcp 3.41.0（npm），宿主 node 直跑，`FIRECRAWL_API_URL=http://127.0.0.1:3002` 指向本地引擎
- **Hermes 工具面**：31 个工具（firecrawl_scrape / firecrawl_crawl / firecrawl_map / firecrawl_parse / firecrawl_interact / firecrawl_search 等），任何新 Hermes 会话自动可用

### 1.3 与 Firecrawl 托管云的关系

- 同一套协议、同一套 MCP 工具名；云端只是「抓取执行」的另一个后端
- 本部署 **cloud=off**：`firecrawl_scrape` 等抓取类工具走本地引擎；`firecrawl_search`（云搜索索引）不可用，搜索走 Hermes 自带 web 搜索
- 实弹证据：抓 example.com 返回 `engine: local-fetch, source: local`，HTTP 200，0 credits

---

## 二、解决什么问题

### 2.1 四个核心问题

1. **数据主权**：抓取的网页内容不经过第三方云。对合同、内部系统页面、含个人信息的页面尤其重要。部署日志实锤：`Every request stays on this machine`。
2. **零边际成本**：本地抓取不消耗 credits、不需要 Firecrawl 账号。托管版 free 层有限额，爬站任务很容易撞墙。
3. **标准化工具面**：此前 NAS 上的网页提取是脚本级拼装（web-extract-toolkit：ddgs 搜索 + Tavily/Jina extract 兜底），每次要临时拼 curl。本套件给的是 MCP 标准工具——Hermes 会话内自然语言即可调用，不用写胶水代码。
4. **协议兼容可切换**：API 形状与云一致。哪天想要云端兜底（搜索、JS 重渲染），删掉 wrapper 里一行 env 即可切回，工具名和调用方式零变化。

### 2.2 它不解决什么（诚实边界）

- **搜索**：`firecrawl_search` 走云端索引，本部署已关闭。搜索需求用 Hermes 自带 web_search 或 cn-web-research 技能。
- **JS 重度站点**：本地引擎的抓取引擎是 `local-fetch`（HTTP 级），对需要浏览器渲染的 SPA 页面能力有限。需要浏览器级抓取时用 playwright-skill。
- ⚠️ 以上两条中 JS 渲染边界为**推断未实测**；2G 内存帽下 crawl 深度抓站的实际吞吐也未实测。用前先小规模验证。

---

## 三、应用场景（结合 NAS 现有体系）

| 场景 | 怎么用 | 替代/ complement 了什么 |
|---|---|---|
| **报告取料** | 生成技术报告前用 firecrawl_scrape 抓原文存证 → knowledge-archive 落库 | 手动复制粘贴或 curl 拼 |
| **开源项目调研** | oss-project-deep-research / github-repo-research 的前置取数：map 找文档页 → scrape 批量抓 README/文档 | 现有 web_extract 逐条抓 |
| **长文转知识库** | 长网页/在线文档 → Markdown → 投喂知识加工（treasure-distill-workflow、llm-wiki） | Tavily extract（有额度限制） |
| **文件解析** | firecrawl_parse 本地 PDF/Word → Markdown（office-doc-parsing 的云端备选） | 本地 python 工具链 |
| **站点盘点** | firecrawl_map 枚举某站 URL，找哪些页面值得抓 | 手动翻站点 |
| **价格监控取数** | product-price-monitor 的数据源备选（页面结构化抓取） | 专用监控脚本 |
| **页面变更取证** | 结合 cron 定期 scrape 同一 URL，比对内容变化 | Firecrawl 官方 monitor（云端） |

**用法原则**：抓取类需求（已知 URL 要正文/要结构化）优先 firecrawl_scrape/parse；搜索类需求走 web_search；需要登录/交互的页面走 playwright-skill。

---

## 四、应该如何应用

### 4.1 会话内直接用（最常用）

对 Hermes 说自然语言即可，例如：

```
用 firecrawl_scrape 抓取 https://example.com ，给我页面的 Markdown
用 firecrawl_map 看看 docs.example.com 下有哪些页面
把 /tmp/report.pdf 用 firecrawl_parse 转成 Markdown
```

常用工具速查（全部 31 个见 `hermes mcp test firecrawl` 输出）：

| 工具 | 用途 | 备注 |
|---|---|---|
| firecrawl_scrape | 抓单页 → Markdown/HTML/截图等 | 主力，本地引擎执行 |
| firecrawl_map | 域名 URL 盘点 | 先 map 后 scrape 是爬站标准姿势 |
| firecrawl_parse | 本地文档解析 | 需 FIRECRAWL_API_URL（已配） |
| firecrawl_interact | 浏览器会话/表单交互 | 依赖云端浏览器，本部署基本不可用 |
| firecrawl_search | 云端搜索索引 | **已关闭（cloud=off）**，勿用 |
| firecrawl_credit_usage | 查团队点数 | 本地模式无意义，忽略 |

### 4.2 日常运维三条命令

```bash
# 1) 容器状态（应显示 Up + restart 策略 unless-stopped）
docker ps --filter name=fc-api --format '{{.Names}} {{.Status}}'

# 2) API 健康检查（应返回 HTTP=200）
curl -s --noproxy '*' -o /dev/null -w 'HTTP=%{http_code}\n' \
  -X POST http://127.0.0.1:3002/v2/scrape \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com","formats":["markdown"]}'

# 3) MCP 链路验证（应显示 ✓ Connected）
hermes mcp test firecrawl
```

NAS 重启后 fc-api 由 `--restart unless-stopped` 自动拉起，无需人工干预；MCP wrapper 是按需进程（Hermes 调用时启动，0.65s 冷启动），无需守护。

### 4.3 排障决策树（三层逐层验）

```
Hermes 调 firecrawl 工具失败
├─ ① hermes mcp test firecrawl 失败？
│    └─ 查 wrapper：/volume1/hermes-data/bin/firecrawl-mcp-wrapper.sh
│       手跑 initialize 握手（见部署实录 §5），0.65s 应答为正常
├─ ② wrapper 通但抓取报连接拒绝？
│    └─ 查容器：docker ps | grep fc-api；不在则 docker start fc-api
│       再跑上面 §4.2 健康检查 curl
├─ ③ 容器在但 API 不响应？
│    └─ docker logs --tail 50 fc-api 看引擎日志
│       端口被占？ss -tlnp | grep 3002
└─ ④ 抓取返回错误/空内容？
     └─ 大概率是 JS 重度站点（local-fetch 边界）→ 换 playwright-skill
```

### 4.4 拆除路径（可完整回滚）

```bash
hermes mcp remove firecrawl          # 1. 注销 MCP
docker rm -f fc-api                  # 2. 停常驻容器
# 3. 文件清理（可选，均为卷上文件不占 rootfs）：
#    /volume1/hermes-data/bin/firecrawl-mcp-wrapper.sh
#    /volume1/hermes-data/node_modules/firecrawl-mcp/（及同级依赖）
#    /volume1/docker/firecrawl-build/（编译现场 ~2G，保留可增量重编）
```

### 4.5 想开云端兜底时

wrapper 里删掉 `FIRECRAWL_CLOUD=off` 一行 + 配置 `FIRECRAWL_API_KEY`，firecrawl_search 等云端工具即恢复，抓取类仍可经 API_URL 优先走本地。改动后新会话生效。

---

## 五、部署实录（2026-11-24，运维存档）

### 终态架构

```
Hermes Agent
  └─ mcp: firecrawl (stdio, 31 tools)
      └─ /volume1/hermes-data/bin/firecrawl-mcp-wrapper.sh   ← 宿主 node 直跑 firecrawl-mcp
          └─ FIRECRAWL_API_URL=http://127.0.0.1:3002
              └─ fc-api 容器 (rust:1 + 编译产物 firecrawl-local serve, --restart unless-stopped)
                  └─ FIRECRAWL_CLOUD=off，全部请求本机完成（0 credits）
```

### 关键事实

| 项 | 值 |
|---|---|
| 源码 | firecrawl-main/apps/local（codeload tarball，无预编译产物/release=0） |
| 编译 | docker rust:1，2G 内存帽 + memory-swap=3g，-j 1，**47m31s**，BUILD-EXIT=0 |
| 产物 | target/release/firecrawl-local，23M |
| 宿主直跑 | ❌ GLIBC_2.38/2.39 缺失（rust:1 是新 Debian，NAS glibc 过老）→ 只能容器化运行 |
| MCP 包 | firecrawl-mcp@3.41.0，npm 装在 /volume1/hermes-data/node_modules/（锚点=hermes-data/package.json） |
| MCP 冷启动 | v1 容器内npx 90s → v2 挂缓存 43s → **v3 宿主node直连 0.65s** |
| 验证 | hermes mcp test ✓ Connected 1063ms / 31 tools；Agent 实弹 scrape example.com → engine=local-fetch, source=local |

### 踩坑清单（复盘）

1. **CARGO_HOME 挂载覆盖 cargo 二进制**：挂 `/usr/local/cargo` 会把镜像自带的 cargo 顶掉 → 只挂 `registry` 子路径。
2. **slim 镜像缺 gcc**：Cargo.toml 里 mimalloc 需要 C 编译器、nodesig 是 git 依赖需要 git → 必须用完整版 rust:1（buildpack-deps 底座）。
3. **DSM 老内核（4.4）不支持 `--cpus`**（CFS quota 未实现）→ 去掉 CPU 限制，内存 cgroup 独立可用，保留 2G 帽。
4. **bind mount 宿主目录必须预建**（MovieClaw 同款坑）：target 目录不存在直接报错。
5. **容器内 npx ≠ 宿主 npm 缓存**：容器 HOME 隔离，挂 /root/.npm 后仍要查 registry（43s）→ 根治法是把 MCP 层拉出容器，宿主 node 直跑，容器只跑 API。
6. **npm 安装位置漂移**：目录里没有 package.json 时 npm 向上找到 `/volume1/hermes-data/package.json`，包装到同级 node_modules —— 这个锚点文件勿删。

### 运维要点

- **常驻容器**：`fc-api`，restart=unless-stopped（NAS 重启自动拉起，未动系统 crontab）。资源：--network host（:3002 仅回环）、--memory=1g。
- **重建/升级**：源码在 `/volume1/docker/firecrawl-build/firecrawl-main/`，cargo 缓存已落卷（/volume1/docker/firecrawl-build/cargo），增量编译远快于首编。
- **全本地开关**：FIRECRAWL_CLOUD=off 时 firecrawl_search 类云端工具会报错（Hermes 自带 web 搜索兜底）；要云端兜底就删掉该 env。
- **编译期资源实测**：容器内存峰值 1.47G/2G 帽；宿主 swap 只涨 778M；生产容器零感知。
