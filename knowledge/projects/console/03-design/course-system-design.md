# Console 课程学习系统设计文档

> **版本**: v1.0 | **日期**: 2026-06-05 | **状态**: 已确认，待实施

## 1. 概述

### 1.1 目标

从 Notion"资料搜集"数据库中提取个人收藏的学习资料，由 AI 按主题聚类生成结构化课程（从入门到精通），集成到 Console 个人数字中心作为独立版块，提供快速阅读和学习管理。

### 1.2 核心决策摘要

| 决策项 | 选择 |
|--------|------|
| 课程形式 | 混合模式（学习路径 + 自由浏览 + 复习仪表盘） |
| 内容生成 | 分步迭代：先 AI 生成大纲+资料映射，后深度内容 |
| 难度分类 | 双维度标签：L1/L2/L3 × 概念/实操/案例/工具 |
| 集成方式 | 新增独立路由 `/learn`，侧边栏加"学习"入口 |
| 数据存储 | 本地文件驱动（NAS 上 JSON/MD），Notion 只做原始资料源 |
| 课程粒度 | AI 根据标签和内容语义灵活重组主题课程 |
| 进度跟踪 | 学习仪表盘（阅读状态+进度条+周统计+复习提醒） |
| UI 布局 | Obsidian 式（左侧课程目录树 + 右侧内容区） |

### 1.3 数据源现状

Notion"资料搜集"数据库（ID: `5680a87f-6a9f-4148-8f17-7e88c361e4c1`）：

- **总量**: 100+ 条
- **大分类**: 98% "🏄🏻 成长"
- **子类别（13个）**: 效率工具(30)、技术-代码能力(21)、技术-洞察与规划(12)、技术-预研(8)、技术-积累(7)、产品-商业策略(7)、技术-架构(5)、思维认知(3)、产品-产品设计(3)、管理(3)、经济理财(1)、职业发展(1)
- **数据质量**: 98% 有 URL，84% 有概要内容
- **标签**: 170+ 个（AI Agent、Claude Code、MCP、Hermes 等）

---

## 2. 架构设计

### 2.1 系统数据流

```
┌──────────┐     ┌───────────────┐     ┌─────────────┐     ┌──────────┐
│  Notion   │     │   AI 课程      │     │  NAS 本地    │     │  Console  │
│  资料搜集  │────▶│   生成引擎     │────▶│  课程文件库   │────▶│  /learn   │
│  (原料源)  │     │  (Hermes任务)  │     │  (JSON+MD)  │     │  (Vue页)  │
└──────────┘     └───────────────┘     └─────────────┘     └──────────┘
```

**三步数据流**:

1. **采集**: 从 Notion API 拉取全部资料，缓存到 `courses/raw/materials.json`
2. **生成**: AI 读全部资料，按标签聚类 + 语义分析，生成主题课程文件
3. **呈现**: Console 后端读取本地课程 JSON，前端 `/learn` 渲染

### 2.2 文件存储结构

```
~/.hermes/courses/
├── catalog.json              # 全部课程索引
├── ai-agent-dev/             # 课程1: AI Agent 开发
│   ├── meta.json             # 课程元信息
│   ├── outline.md            # 课程大纲（人可读）
│   ├── chapters/
│   │   ├── 01-fundamentals.json
│   │   ├── 02-mcp-ecosystem.json
│   │   └── 03-multi-agent.json
│   └── progress.json         # 学习进度（前端写入）
├── network-tech/             # 课程2: 网络技术
│   └── ...
└── raw/
    └── materials.json        # Notion 资料缓存
```

---

## 3. 数据结构定义

### 3.1 catalog.json（课程索引）

```json
{
  "version": "1.0",
  "last_updated": "2026-06-05",
  "total_courses": 5,
  "total_materials": 100,
  "courses": [
    {
      "id": "ai-agent-dev",
      "title": "AI Agent 开发实战",
      "description": "从 Prompt 工程到多 Agent 协作的完整路径",
      "cover_emoji": "🤖",
      "tags": ["AI Agent", "MCP", "Claude Code"],
      "material_count": 23,
      "chapter_count": 4,
      "difficulty_range": "L1-L3",
      "estimated_hours": 15
    }
  ]
}
```

### 3.2 meta.json（课程元信息）

```json
{
  "id": "ai-agent-dev",
  "title": "AI Agent 开发实战",
  "description": "...",
  "tags": ["AI Agent", "MCP", "Claude Code"],
  "notion_category": ["技术--代码能力", "效率工具"],
  "created_at": "2026-06-05",
  "chapters": [
    { "id": "01-fundamentals", "title": "Agent 基础认知", "level": "L1" },
    { "id": "02-mcp-ecosystem", "title": "MCP 生态", "level": "L2" }
  ]
}
```

### 3.3 章节 JSON（chapters/XX-xxx.json）

```json
{
  "chapter_id": "01-fundamentals",
  "title": "第一章：Agent 基础认知",
  "level": "L1",
  "objectives": ["理解什么是AI Agent", "掌握Prompt基本范式"],
  "lessons": [
    {
      "lesson_id": "0101",
      "title": "什么是 AI Agent",
      "type": "概念",
      "level": "L1",
      "summary": "AI Agent 是能感知环境、自主决策、执行行动的智能体...",
      "materials": [
        {
          "notion_id": "abc123",
          "title": "刚刚，老黄重新发明PC！...",
          "url": "https://...",
          "relation": "延伸阅读",
          "key_points": ["Agent原生PC概念", "九大行业影响"]
        }
      ],
      "key_notes": "本节核心：Agent = 感知 + 决策 + 执行 + 反馈循环"
    }
  ]
}
```

### 3.4 progress.json（学习进度）

```json
{
  "course_id": "ai-agent-dev",
  "lessons": {
    "0101": { "status": "read",     "last_read": "2026-06-05", "read_count": 2 },
    "0102": { "status": "reading",  "last_read": "2026-06-05" },
    "0103": { "status": "review",   "last_read": "2026-06-03", "review_due": "2026-06-08" },
    "0104": { "status": "favorite", "last_read": "2026-06-04" }
  },
  "last_position": { "chapter": "01", "lesson": "0102" },
  "started_at": "2026-06-05"
}
```

**状态枚举**: `unread` | `reading` | `read` | `review` | `favorite`

---

## 4. AI 课程生成逻辑

### 4.1 输入

Notion 全部资料，每条包含：
- `title`: 标题
- `summary`: 概要内容
- `tags`: 标签列表
- `url`: 原文链接
- `notion_category`: Notion 类别
- `notion_id`: Notion 页面 ID

### 4.2 处理步骤

**第一步 — 聚类**：
- 分析标签共现关系 + 标题/概要语义
- 将资料分成 N 个主题簇
- 约束：最小簇 5 篇，最大簇 30 篇，标签重叠率 >40% 优先聚到一起

**第二步 — 排序**：
- 每个簇内按"难度×类型"双维度排序
- 先 L1概念 → L1实操 → L2概念 → L2实操 → L3案例 → L3工具
- 同级别内按"先基础后应用、先理论后实践"

**第三步 — 大纲生成**：
- AI 为每个簇生成章节结构
- 每章 3-5 个知识点
- 每篇资料映射到最相关的知识点
- 每个知识点有 AI 生成的摘要和关键要点

### 4.3 生成脚本

位于 `~/.hermes/scripts/generate-courses.py`，通过 `hermes` CLI 或手动执行。

---

## 5. API 设计

### 5.1 新增端点

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/courses/catalog` | 返回 catalog.json（课程列表+进度概览） |
| GET | `/api/courses/:id` | 返回课程完整结构（含所有章节） |
| GET | `/api/courses/:id/chapter/:cid` | 返回单章节详情 |
| GET | `/api/courses/:id/progress` | 返回学习进度 |
| POST | `/api/courses/:id/progress` | 更新进度（标记已读/收藏/待复习） |
| GET | `/api/courses/dashboard` | 学习仪表盘数据 |

### 5.2 进度更新 Body

```json
{
  "lesson_id": "0101",
  "status": "read"
}
```

---

## 6. 前端设计

### 6.1 路由

```typescript
{
  path: '/learn',
  name: 'learn',
  component: () => import('@/views/LearnView.vue')
}
// URL 参数: ?course=xxx&chapter=xx&lesson=xxxx
```

### 6.2 页面布局（Obsidian 式三栏）

```
┌────────────────────────────────────────────────────────────┐
│  Console 侧边栏  │            /learn 页面                    │
│                  │                                          │
│  📊 仪表盘        │  ┌────────────┐ ┌─────────────────────┐ │
│  📅 今日          │  │ 课程目录树   │ │    内容区            │ │
│  🎯 OKR          │  │            │ │                     │ │
│  📋 PDCA         │  │ 🤖 AI...   │ │  📖 第一章           │ │
│  📚 知识          │  │  ├ 1.基础   │ │  Agent基础认知       │ │
│  📁 文件          │  │  ├ 2.MCP    │ │                     │ │
│  ⚡ 服务          │  │  └ 3.多A..  │ │  ◇ 1.1 什么是Agent  │ │
│  🎓 学习 ←NEW    │  │            │ │    [L1·概念] ✓已读   │ │
│  ⚙️ 设置          │  │ 🌐 网络..   │ │    摘要 + 关键要点    │ │
│                  │  │  └ ...      │ │    📎 参考资料(2篇)  │ │
│                  │  │             │ │    🔗 打开原文 ↗    │ │
│                  │  │ 📊 进度      │ │                     │ │
│                  │  │ 40% ●●●○○  │ │  📈 本章进度 2/5     │ │
│                  │  └────────────┘ └─────────────────────┘ │
└────────────────────────────────────────────────────────────┘
```

### 6.3 核心组件

| 组件 | 说明 |
|------|------|
| `LearnView.vue` | 主容器，三栏布局，管理整体状态 |
| `CourseTree.vue` | 左侧课程目录树（280px），展开/折叠，进度环，搜索 |
| `LessonDetail.vue` | 右侧知识点详情：标签+摘要+要点+资料卡片 |
| `MaterialCard.vue` | 参考资料卡片：标题+来源+打开原文按钮 |
| `ProgressRing.vue` | SVG 圆形进度环 |
| `LearnDashboard.vue` | 仪表盘组件：周统计+复习列表+总进度 |

### 6.4 设计风格

与 Console 现有 Linear 深色主题统一：
- 背景: `#08090a` / 面板: `#0f1011` / 表面: `#191a1b`
- 强调色: `#7170ff`
- 字体: Inter + JetBrains Mono
- 难度标签颜色: L1绿色 `#4ade80` / L2黄色 `#fbbf24` / L3红色 `#f87171`
- 类型标签: 概念蓝 / 实操橙 / 案例紫 / 工具灰

---

## 7. 实施计划

### Phase 1：AI 课程生成引擎（1-2天）

| # | 任务 | 预估 |
|---|------|------|
| 1.1 | 从 Notion 拉取全部资料 + 本地缓存 | 1h |
| 1.2 | AI 聚类 + 章节生成 | 2h |
| 1.3 | 人工审核 + 微调 | 1h |
| 1.4 | 质量校验 | 30min |

### Phase 2：后端 API（4-6h）

| # | 任务 |
|---|------|
| 2.1 | 课程文件读取服务 |
| 2.2 | API 路由（6个端点） |
| 2.3 | 进度读写逻辑 |
| 2.4 | 仪表盘数据聚合 |

### Phase 3：前端 UI（1-2天）

| # | 任务 |
|---|------|
| 3.1 | `LearnView.vue` 三栏布局 + 路由 |
| 3.2 | `CourseTree.vue` 目录树 |
| 3.3 | `LessonDetail.vue` 知识点详情 |
| 3.4 | `MaterialCard.vue` + `ProgressRing.vue` |
| 3.5 | `LearnDashboard.vue` 仪表盘 |
| 3.6 | 深色主题适配 |

### Phase 4：集成与测试（2-3h）

| # | 任务 |
|---|------|
| 4.1 | 前后端联调 |
| 4.2 | 侧边栏添加入口 |
| 4.3 | 端到端测试 |

### Phase 5（远期）

- AI 为知识点生成精讲 + 代码示例 + 练习题
- 间隔重复算法
- 手机端适配
- 新增资料自动归入课程

---

## 8. 技术约束

- NAS Python 3.8（生成脚本兼容）
- 后端 Node.js Fastify（与 Console API 一致）
- 前端 Vue 3 + TypeScript（与 Console 一致）
- 课程文件格式 JSON（结构化数据）+ MD（人可读大纲）
- Notion API 限速 ~3 req/s，批量拉取加 sleep

---

_设计确认日期: 2026-06-05_
_确认人: Boss_
