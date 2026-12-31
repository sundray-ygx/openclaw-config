# Console 个人数字中心 — 架构设计文档 v3.1

> 日期: 2026-05-19 | 状态: 待审批 | 变更: 补充 Hermes 知识库浏览器、完整路由表、侧边栏导航

---

## 1. 系统架构

```
┌─────────────────────────────────────────────────────────────┐
│                     浏览器 (SPA)                             │
│  Vue 3 + Vite + Vue Router + TypeScript                      │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐           │
│  │ 首页    │ │ OKR     │ │ PDCA    │ │ 知识库  │ ...        │
│  │ 仪表盘  │ │ 看板    │ │ 看板    │ │ 看板    │           │
│  └─────────┘ └─────────┘ └─────────┘ └─────────┘           │
└─────────────┬───────────────────────────────┬───────────────┘
              │ /api/*                        │ iframe
              ▼                               ▼
┌─────────────────────────┐    ┌──────────────────────────────┐
│  NAS API (Fastify)      │    │  自托管服务                   │
│  :3300                  │    │  Vaultwarden / DSM / ...      │
│  ├─ /api/system         │    │  (iframe 嵌入或新 Tab)        │
│  ├─ /api/health         │    └──────────────────────────────┘
│  └─ /api/notion/*       │
│     (代理 Notion API)   │    ┌──────────────────────────────┐
└──────────┬──────────────┘    │  Notion API                   │
           │                    │  (通过 NAS API 代理访问)       │
           └────────────────────┴──────────────────────────────┘
```

**关键设计决策**：
- 前端 SPA，Vue Router 管理多页面
- 所有 Notion 数据通过 NAS API 代理（隐藏 Token）
- 自托管服务通过 iframe 内嵌，不支持 iframe 的降级为新 Tab

---

## 2. 页面路由

| 路由 | 页面 | 功能 |
|------|------|------|
| `/` | 首页仪表盘 | 各模块概览数据汇总 |
| `/today` | 今日概览 | 待办+任务+习惯，今日执行清单 |
| `/okr` | OKR 看板 | 领域→目标→关键结果，完整层级+进度 |
| `/pdca` | PDCA 看板 | 年→季→月→周→日，复盘计划链 |
| `/knowledge` | Notion 知识库 | 图书馆/资料/灵感/宝藏库，四个子库 |
| `/kb` | Hermes 知识库浏览器 | 本地知识库文件树+Markdown阅读 |
| `/services/:id` | 服务内嵌 | iframe 嵌入外部服务 |
| `/settings` | 设置 | 主题/刷新频率等（远期） |

---

## 3. 侧边栏导航

```
┌──────────────────────┐
│  ⬡ Console           │
│  ygxpro.online       │
├──────────────────────┤
│  🏠 首页             │  → /
│  📋 今日             │  → /today
├──────────────────────┤
│  工作                 │
│  🎯 OKR              │  → /okr
│  🔄 PDCA             │  → /pdca
├──────────────────────┤
│  知识                 │
│  📚 Notion 知识库     │  → /knowledge
│  📖 Hermes 知识库     │  → /kb
├──────────────────────┤
│  服务                 │
│  🔒 Vaultwarden      │  → /services/vaultwarden
│  🖥 DSM              │  → /services/dsm
│  🧾 账单导入          │  → /services/bill
│  ☁ 阿里云盘           │  → /services/aliyunpan
│  📁 WebDAV            │  → /services/webdav
├──────────────────────┤
│  ⚙ 设置              │  → /settings
└──────────────────────┘
```

侧边栏可折叠为图标模式（仅显示 emoji），折叠按钮在侧边栏底部。

---

## 4. 各页面 Widget 设计

### 4.1 首页仪表盘 (`/`)

**定位：概览汇总，一目了然**

| Widget | 数据来源 | 展示内容 |
|--------|---------|---------|
| 问候+时钟 | 本地 | 问候语、日期、时间 |
| 今日概览摘要 | Notion: 待办+任务+习惯 | 待办数(未完成)/任务数/完成数/习惯完成率 |
| OKR 进度 | Notion: 目标+关键结果 | 每个进行中目标的整体进度条 |
| 本周 PDCA | Notion: 周复盘 | 周计划摘要+项目进度 |
| 知识动态 | Notion: 4子库+宝藏库 | 各库最近更新1条 |
| 系统状态 | NAS API | CPU/内存/磁盘/Docker |
| 服务网格 | 静态配置+健康探测 | 服务卡片+在线状态 |
| 常用工具 | 静态配置 | 工具书签快捷入口 |

**布局**：
```
┌──────────────────────────────────────────────────┐
│  下午好，Boss                2026年5月17日 周六    │
├──────────────────────────────────────────────────┤
│  ┌── 今日 ──────────────────────────────────┐   │
│  │ 📋3待办  📝2任务  ✅5完成  🌤晴  💪6/8习惯│   │
│  │ 🔴P1 季度复盘  🔵进行中 技术选型  ...     │   │
│  └──────────────────────────────────────────┘   │
│  ┌── 当季 OKR ──────┐  ┌── 本周 PDCA ──────┐   │
│  │ O1 ████░░ 65%    │  │ 第20周 ⭐⭐⭐⭐     │   │
│  │ O2 ██████ 80%    │  │ 项目: 3进行中      │   │
│  │         查看详情→ │  │          查看详情→ │   │
│  └──────────────────┘  └────────────────────┘   │
│  ┌── 知识动态 ──────────────────────────────┐   │
│  │ 📚深度工作65%  📋用户增长  💡Agent实践     │   │
│  │ 🔎知识体系方法论 · 3h前                   │   │
│  └──────────────────────────────────────────┘   │
│  ┌── 系统 ──────────────────────────────────┐   │
│  │ CPU 23% │ 内存 94% │ 磁盘 52% │ 2/2 容器│   │
│  └──────────────────────────────────────────┘   │
│  [VW] [DSM] [Bill] [云盘] [WebDAV]              │
│  [Notion] [GitHub] [Gemini] [豆包] [元宝] ...   │
└──────────────────────────────────────────────────┘
```

### 4.2 今日概览 (`/today`)

**定位：今日执行清单**

| 区块 | 数据库 ID | 查询 | 展示 |
|------|----------|------|------|
| 统计 | 待办`5c0f7915`+任务`cbe3188c` | 对应日=今天 | 待办数/任务数/已完成数 |
| 待办 | `5c0f7915` | status≠Done, 按优先级排序 | 优先级色点+标题+类别 |
| 任务 | `cbe3188c` | status≠Done, 按优先级排序 | 状态标签+标题+关联项目 |
| 习惯 | `1a9efc2b` | 日期=今天 | 各习惯 checkbox 状态 |
| 日复盘 | `2bd7772a` | 日期=今天 | 今天安排+今日复盘文本 |

### 4.3 OKR 看板 (`/okr`)

**定位：目标全景**

| 区块 | 数据库 | 查询 | 展示 |
|------|--------|------|------|
| 领域列表 | `91e23617` 领域 | 全部 | 领域名称+关联目标数 |
| 目标列表 | `1d70b25e` 目标 | status=进行中 | 目标标题+状态+周期+关联KR进度 |
| KR详情 | `76a77973` KR | 关联目标 | KR标题+完成度得分进度条+状态 |
| 项目关联 | `374ac64d` 项目 | 关联KR | 项目标题+进度+状态 |

**布局**：三层折叠面板
```
🌐 领域A
  ├── 🎯 目标1 (进行中)  周期:1~3月
  │     ├── 💯 KR1: xxx  ██████░░ 65%  进行中
  │     │     └── 📁 项目A  ██████░░ 60%
  │     └── 💯 KR2: xxx  ████████ 85%  进行中
  └── 🎯 目标2 (暂停)  周期:3~6月
🌐 领域B
  └── ...
```

### 4.4 PDCA 看板 (`/pdca`)

**定位：复盘计划链**

| 区块 | 数据库 | 查询 | 展示 |
|------|--------|------|------|
| 时间线 | 年→季→月→周→日 | 按层级+时间排序 | 树形结构 |
| 年复盘 | `137deda2` | 当前年 | 年度计划+评分+关联季度 |
| 季度复盘 | `38195be0` | 当前季 | 季度计划+关联目标+关联月 |
| 月复盘 | `da80ff53` | 当前月 | 月计划+关联KR+关联周 |
| 周复盘 | `345f5210` | 当前周 | 周计划+效率打分+关联项目+关联日 |
| 日复盘 | `2bd7772a` | 今天 | 安排+复盘+关联任务 |

**布局**：左侧时间线 + 右侧详情
```
┌── 时间线 ──────┐  ┌── 详情 ──────────────────────┐
│ 2026           │  │ 📅 第20周 · 5/12-5/18         │
│ ├ Q2           │  │                               │
│ │ ├ 5月        │  │ 周计划:                       │
│ │ │ ├ 第20周 ← │  │ 1.完成技术选型文档             │
│ │ │ │ ├ 5/12   │  │ 2.OKR季度复盘                 │
│ │ │ │ ├ 5/13   │  │ 3.NAS域名统一方案              │
│ │ │ │ ├ 5/15   │  │                               │
│ │ │ │ └ 5/16   │  │ 效率打分: ⭐⭐⭐⭐              │
│ │ │ └ 第21周   │  │                               │
│ │ └ 6月        │  │ 关联项目:                     │
│ └ Q3           │  │ 📁 Console首页 80% 进行中     │
│                │  │ 📁 域名统一 100% 完成          │
└────────────────┘  └──────────────────────────────┘
```

### 4.5 知识库 (`/knowledge`)

**定位：知识资产管理**

| Tab | 数据库 | 展示字段 |
|-----|--------|---------|
| 📚 图书馆 | `0b2e9016` | 书名+状态+阅读进度%+类别+评分 |
| 📋 资料搜集 | `5680a87f` | 标题+类别+标签+分类+更新时间 |
| 💡 灵感&文档 | `4c4aeb0f` | 标题+分类+标签+更新时间 |
| 🔎 宝藏库 | `f93e7e3e` | 标题+分类+类别+标签+更新时间 |

**顶部**：知识主题网格（`e4a90d63`），展示各主题下的资源数量。

**布局**：顶部主题概览 + 下方 Tab 切换四子库列表

### 4.6 Hermes 知识库浏览器 (`/kb`)

**定位**：在线浏览和阅读 Hermes Agent 知识库文件

**数据来源**：NAS API `/api/fs/tree` + `/api/fs/file`

**布局**：左侧目录树 + 右侧 Markdown 渲染阅读区

```
┌── 目录树 ──────────┐  ┌── Markdown 渲染 ────────────────┐
│ 📁 work/           │  │                                  │
│   ├ 📁 AI-Native/  │  │  # Console 架构设计              │
│   ├ 📁 IPD/        │  │                                  │
│   └ 📁 OKR/        │  │  系统架构图...                    │
│ 📁 tech/           │  │                                  │
│   ├ 📁 cospowers/  │  │  ## 路由设计                     │
│   ├ 📁 hermes/     │  │                                  │
│   └ 📁 infra/      │  │  | 路由 | 页面 |               │
│ 📁 security/       │  │  |------|------|               │
│ 📁 productivity/   │  │  | /    | 首页 |               │
│ 📁 reflection/     │  │                                  │
│ 📁 archive/        │  │                                  │
└────────────────────┘  └──────────────────────────────────┘
```

**目录树**：
- 展示 `/root/.hermes/knowledge/` 下的目录和 `.md` 文件
- 文件夹可展开/折叠
- 当前选中文件高亮
- 显示文件数量统计

**Markdown 渲染**：
- 支持标题、列表、表格、代码块、链接等常用语法
- 代码块语法高亮
- 适配深色主题
- 目录内相对链接可点击跳转

**安全**：
- API 层白名单：只允许 `/root/.hermes/knowledge/` 路径
- 路径穿越检测：拒绝包含 `..` 的路径
- 文件类型限制：只返回 `.md` 文件

### 4.7 服务内嵌 (`/services/:id`)

全屏 iframe 嵌入，顶部保留面包屑导航（可隐藏）。
不支持 iframe 的服务，显示卡片 + 「在新标签页打开」按钮。

---

## 5. 后端 API 设计

### 已有接口

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/system` | 系统指标 (CPU/内存/磁盘/Docker) |
| GET | `/api/health` | 服务健康探测 |

### 新增 Notion 代理接口

| 方法 | 路径 | 参数 | 返回 |
|------|------|------|------|
| GET | `/api/notion/today` | date=YYYY-MM-DD | {todos, tasks, habits, review} |
| GET | `/api/notion/okr` | status=进行中\|已完成\|暂停\|全部 | {goals: [{title, status, krs: [{title, score, status}]}]} |
| GET | `/api/notion/week` | - | {week: {title, plan, score, projects}} |
| GET | `/api/notion/knowledge` | tab=library\|material\|inspiration\|treasure, page=1, size=20 | {items[], total, page, size} |
| GET | `/api/notion/dashboard` | - | 聚合首页所有数据（一次请求，含习惯完成率） |
| GET | `/api/notion/pdca/timeline` | - | {years→quarters→months→weeks→days} |

### 新增文件浏览接口（Hermes 知识库）

| 方法 | 路径 | 参数 | 返回 |
|------|------|------|------|
| GET | `/api/fs/tree` | - | {tree: [{name, type, path, children[]}]} |
| GET | `/api/fs/file` | path=相对路径 | {name, path, content(html渲染后), lastModified} |

**安全约束**：
- 根目录限制：`/root/.hermes/knowledge/`
- 路径穿越检测：拒绝包含 `..` 的路径
- 文件类型：只返回 `.md` 文件
- 内容转换：服务端将 Markdown 转为 HTML 后返回（使用 marked.js）

**API 代理架构**：
```
前端 → NAS API (隐藏Token) → Notion API
                            → 系统指标 (systeminformation)
                            → 服务探测 (HTTP)
```

---

## 6. 数据刷新策略

**首页策略**：首次加载调用 `/api/notion/dashboard` 聚合接口（快速首屏渲染），之后各 Widget 通过独立 composables 按各自频率轮询独立 API 端点，保持数据新鲜度。

| 数据 | 服务端缓存TTL | 前端轮询间隔 | API 端点 |
|------|-------------|-------------|---------|
| 系统指标 | 10s | 10s | `/api/system` |
| 服务健康 | 30s | 30s | `/api/health` |
| 今日概览 | 30s | 30s | `/api/notion/today` |
| OKR | 5min | 5min | `/api/notion/okr` |
| PDCA | 5min | 5min | `/api/notion/week` |
| 知识库 | 10min | 10min | `/api/notion/knowledge` |
| Dashboard 聚合 | 30s | 仅首次调用 | `/api/notion/dashboard` |

---

## 7. iframe 嵌入策略

| 服务 | 可 iframe | 降级方案 |
|------|-----------|---------|
| Vaultwarden | ✅ (自托管,可控) | - |
| NAS DSM | ⚠️ (可能有限制) | 新 Tab 打开 |
| Bill Import | ✅ (自托管) | - |
| 阿里云盘 | ❌ (第三方) | 新 Tab 打开 |
| WebDAV | ⚠️ (需测试) | 新 Tab 打开 |

**实现**：iframe 加载超时 5s 后自动降级为「在新标签页打开」提示。

---

## 8. 文件目录结构

```
console/                          # 前端项目
├── src/
│   ├── App.vue                   # 主布局 (侧边栏 + router-view)
│   ├── main.ts                   # 入口
│   ├── router/
│   │   └── index.ts              # Vue Router 路由配置
│   ├── views/                    # 页面组件
│   │   ├── DashboardView.vue     # 首页仪表盘
│   │   ├── TodayView.vue         # 今日概览
│   │   ├── OkrView.vue           # OKR 看板
│   │   ├── PdcaView.vue          # PDCA 看板
│   │   ├── KnowledgeView.vue     # Notion 知识库
│   │   ├── KbView.vue            # Hermes 知识库浏览器
│   │   ├── ServiceView.vue       # 服务 iframe 内嵌
│   │   └── SettingsView.vue      # 设置
│   ├── components/               # 通用组件
│   │   ├── Sidebar.vue           # 侧边栏导航
│   │   ├── Breadcrumb.vue        # 面包屑
│   │   ├── MetricBar.vue         # 系统指标进度条
│   │   ├── ServiceCard.vue       # 服务卡片
│   │   ├── StatusBadge.vue       # 状态标签
│   │   ├── ProgressBar.vue       # 通用进度条
│   │   ├── FileTree.vue          # 文件目录树（知识库浏览器用）
│   │   └── MarkdownViewer.vue    # Markdown 渲染器
│   ├── composables/              # Vue Composables
│   │   ├── useNotion.ts          # Notion API 调用封装
│   │   ├── useSystem.ts          # 系统指标
│   │   └── useServices.ts        # 服务健康
│   ├── config/
│   │   ├── services.ts           # 服务配置
│   │   ├── navigation.ts         # 导航菜单配置
│   │   └── api.ts                # API 基础配置
│   └── styles/
│       ├── variables.css         # Linear 设计 Token
│       └── global.css            # 全局样式
├── index.html
├── vite.config.ts
└── package.json

console-api/                      # 后端 API
├── server.mjs                    # Fastify 入口
├── routes/
│   ├── system.mjs                # /api/system, /api/health
│   └── notion.mjs                # /api/notion/*
├── services/
│   ├── notion.js                 # Notion API 封装
│   └── cache.js                  # 缓存层
├── package.json
└── Dockerfile
```

---

## 9. 设计风格

沿用 Linear 设计系统：
- 背景: `#08090a` (canvas) / `#0f1011` (panel) / `#191a1b` (surface)
- 强调色: `#7170ff` (accent)
- 文字: `#f7f8f8` (primary) / `#8b8d91` (secondary) / `#5c5e63` (quaternary)
- 字体: Inter, 500 weight for titles, 400 for body
- 圆角: 12px (cards), 8px (buttons), 6px (badges)
- 侧边栏宽度: 240px (展开) / 64px (折叠)
- 间距: 12px grid
