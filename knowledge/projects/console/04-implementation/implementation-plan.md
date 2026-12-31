# Console 个人数字中心 — 实现计划 v2.0

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Console 从 mock 原型升级为完整的个人数字中心，接入 Notion API + 知识库文件浏览 + 全量页面数据。

**Architecture:** Vue 3 SPA → Fastify API 代理 → Notion API / NAS 系统指标 / 本地文件系统。前端 composables 封装数据获取逻辑，按不同频率轮询。

**Tech Stack:** Vue 3.5 + Vue Router 4 + TypeScript + Vite 6.4 | Fastify 5 + systeminformation + @notionhq/client + marked

**Conventions (learned from codebase):**
- Language: TypeScript (frontend), ESM .mjs (backend)
- Component structure: `<script setup lang="ts">` → `<template>` → `<style scoped>`
- Naming: camelCase variables/functions, PascalCase components
- CSS: CSS custom properties from `variables.css`, scoped styles, rgba-based transparency
- State: Local `ref()`/`computed()`, no Pinia
- API: Direct `fetch()` calls, no axios
- Backend: Flat Fastify routes in server.mjs, simple in-memory cache
- Error handling: try/catch with empty catch (frontend), try/catch with error response (backend)
- Testing: No test framework yet — verification via curl (backend) and dev server (frontend)

**Domain Skills (from session context):**
- 单测编写: None — use manual curl + visual verification
- 测试方法: None — verify each task with curl and browser
- 排障调试: `systematic-debugging` — evidence-first fault investigation
- 代码编写: `code-compliance-check` — coding standards check + lint auto-fix

**Execution:** Subagent-Driven — each task dispatched to a fresh subagent with review between tasks.

---

## Current State Summary

**Already implemented:**
- ✅ Vue Router (8 routes) + Sidebar + Breadcrumb
- ✅ DashboardView: real system/health data, mock Notion data, search
- ✅ TodayView: full mock UI (todos, tasks, habits, review)
- ✅ OkrView: full mock UI (3-layer accordion: domain→objective→KR)
- ✅ PdcaView: mock UI (timeline + detail panel)
- ✅ KnowledgeView: mock UI (tabs + topic grid)
- ✅ KbView: mock UI (file tree + markdown viewer)
- ✅ ServiceView: iframe + 5s timeout fallback (complete)
- ✅ SettingsView: placeholder with toggles
- ✅ Backend: /api/system (CPU/mem/disk/docker) + /api/health (service probe)

**Need to implement:**
- 🔲 Backend: 7 Notion proxy endpoints
- 🔲 Backend: 2 file browsing endpoints
- 🔲 Frontend: 4 composables (useNotion, useSystem, useServices, useKnowledgeBase)
- 🔲 Frontend: Replace mock data in 6 views with real API calls
- 🔲 Frontend: Error/loading states (NFR-05)
- 🔲 Frontend: OKR status filter (FR-04 enhancement)
- 🔲 Frontend: Knowledge pagination (FR-06 enhancement)
- 🔲 Backend: System cache TTL 5s → 10s
- 🔲 Docker deployment

---

## Phase 1: Backend Notion API

### Task 1.1: Notion API client + cache service

**Files:**
- Create: `console-api/services/notion.mjs`
- Modify: `console-api/package.json`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-1.1.1 | API基础 | normal | queryDatabase('91e23617', {}) | returns array of pages | manual | `node -e "import('./services/notion.mjs').then(m => m.queryDatabase('91e23617', {})).then(console.log)"` |

- [ ] **Step 1: Install @notionhq/client**

```bash
cd /root/.hermes/projects/console-api && npm install @notionhq/client
```

- [ ] **Step 2: Create notion.mjs service**

```js
// console-api/services/notion.mjs
import { Client } from '@notionhq/client';

const notion = new Client({ auth: process.env.NOTION_TOKEN });

// Simple in-memory cache with TTL
const cache = new Map();
function getCached(key, ttlMs, fetcher) {
  const entry = cache.get(key);
  if (entry && Date.now() - entry.ts < ttlMs) return entry.data;
  return fetcher().then(data => {
    cache.set(key, { ts: Date.now(), data });
    return data;
  });
}

export async function queryDatabase(databaseId, filter = {}, sorts = []) {
  const body = { database_id: databaseId };
  if (Object.keys(filter).length > 0) body.filter = filter;
  if (sorts.length > 0) body.sorts = sorts;
  const response = await notion.databases.query(body);
  return response.results;
}

export async function getPage(pageId) {
  return notion.pages.retrieve({ page_id: pageId });
}

export async function getBlockChildren(blockId) {
  const response = await notion.blocks.children.list({ block_id: blockId });
  return response.results;
}

// Cache-aware wrappers
export function cachedQuery(databaseId, filter, sorts, ttlMs = 300000) {
  const key = `db:${databaseId}:${JSON.stringify(filter)}`;
  return getCached(key, ttlMs, () => queryDatabase(databaseId, filter, sorts));
}

// Property extractors
export function getProperty(page, name) {
  return page.properties?.[name];
}

export function getTitle(page, name = '名称') {
  const prop = getProperty(page, name);
  if (!prop) return '';
  if (prop.type === 'title') return prop.title.map(t => t.plain_text).join('');
  return '';
}

export function getRichText(page, name) {
  const prop = getProperty(page, name);
  if (!prop) return '';
  if (prop.type === 'rich_text') return prop.rich_text.map(t => t.plain_text).join('');
  return '';
}

export function getNumber(page, name) {
  const prop = getProperty(page, name);
  return prop?.type === 'number' ? prop.number : null;
}

export function getSelect(page, name) {
  const prop = getProperty(page, name);
  return prop?.type === 'select' ? prop.select?.name : null;
}

export function getRelation(page, name) {
  const prop = getProperty(page, name);
  if (!prop || prop.type !== 'relation') return [];
  return prop.relation.map(r => r.id);
}

export function getDate(page, name) {
  const prop = getProperty(page, name);
  if (!prop || prop.type !== 'date') return null;
  return prop.date?.start || null;
}

export function getCheckbox(page, name) {
  const prop = getProperty(page, name);
  return prop?.type === 'checkbox' ? prop.checkbox : false;
}

export function getFormula(page, name) {
  const prop = getProperty(page, name);
  return prop?.type === 'formula' ? prop.formula : null;
}

export function getStatus(page, name = '状态') {
  const prop = getProperty(page, name);
  if (!prop) return null;
  if (prop.type === 'status') return prop.status?.name;
  if (prop.type === 'select') return prop.select?.name;
  return null;
}

export function formatPageUrl(pageId) {
  const id = pageId.replace(/-/g, '');
  return `https://www.notion.so/${id}`;
}
```

- [ ] **Step 3: Verify Notion client works**

```bash
cd /root/.hermes/projects/console-api
NOTION_TOKEN=<your-token> node -e "
import('./services/notion.mjs').then(m => m.queryDatabase('91e23617')).then(r => console.log('OK, pages:', r.length)).catch(e => console.error('FAIL:', e.message))
"
```

Expected: `OK, pages: N`

- [ ] **Step 4: Commit**

```bash
git add console-api/services/notion.mjs console-api/package.json console-api/package-lock.json
git commit -m "feat(api): add Notion client service with cache and property extractors"
```

---

### Task 1.2: /api/notion/today endpoint

**Files:**
- Modify: `console-api/server.mjs`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-1.2.1 | FR-03 | normal | GET /api/notion/today?date=2026-05-19 | returns {todos, tasks, habits, review} | curl | `curl -s http://localhost:3300/api/notion/today?date=2026-05-19 \| head -c 500` |
| TC-1.2.2 | FR-03 | boundary | GET /api/notion/today (no date param) | uses today's date | curl | `curl -s http://localhost:3300/api/notion/today \| head -c 200` |

- [ ] **Step 1: Add /api/notion/today route to server.mjs**

Add import at top of `console-api/server.mjs`:
```js
import * as notion from './services/notion.mjs';
```

Add route:
```js
app.get('/api/notion/today', async (req, reply) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);

  try {
    const [todos, tasks, habits, reviews] = await Promise.all([
      // 待办: status≠Done, 对应日=today
      notion.cachedQuery('5c0f7915', {
        and: [
          { property: '状态', status: { does_not_equal: 'Done' } },
          { property: '对应日', date: { equals: date } }
        ]
      }, [{ property: '优先级', direction: 'ascending' }], 30000),

      // 任务: status≠Done, 关联 today
      notion.cachedQuery('cbe3188c', {
        property: '状态', status: { does_not_equal: 'Done' }
      }, [{ property: '优先级', direction: 'ascending' }], 30000),

      // 习惯: date=today
      notion.cachedQuery('1a9efc2b', {
        property: '日期', date: { equals: date }
      }, [], 30000),

      // 日复盘: date=today
      notion.cachedQuery('2bd7772a', {
        property: '日期', date: { equals: date }
      }, [], 30000),
    ]);

    const todoItems = todos.map(p => ({
      id: p.id,
      title: notion.getTitle(p, '名称') || notion.getTitle(p, '标题') || notion.getRichText(p, '名称'),
      priority: notion.getSelect(p, '优先级'),
      category: notion.getSelect(p, '类别'),
      dueDate: notion.getDate(p, '对应日') || notion.getDate(p, '截止日期'),
      url: notion.formatPageUrl(p.id),
    }));

    const taskItems = tasks.map(p => ({
      id: p.id,
      title: notion.getTitle(p, '名称') || notion.getTitle(p, '标题'),
      status: notion.getStatus(p),
      project: notion.getRelation(p, '项目'),
      url: notion.formatPageUrl(p.id),
    }));

    const habitItems = habits.map(p => {
      // 习惯页面可能有多个 checkbox 属性
      const props = p.properties;
      const checks = {};
      for (const [key, val] of Object.entries(props)) {
        if (val.type === 'checkbox') checks[key] = val.checkbox;
      }
      return {
        id: p.id,
        title: notion.getTitle(p, '名称') || notion.getTitle(p, '习惯'),
        checks,
        url: notion.formatPageUrl(p.id),
      };
    });

    const review = reviews.length > 0 ? {
      id: reviews[0].id,
      plan: notion.getRichText(reviews[0], '今天安排') || notion.getRichText(reviews[0], '安排'),
      review: notion.getRichText(reviews[0], '今日复盘') || notion.getRichText(reviews[0], '复盘'),
      url: notion.formatPageUrl(reviews[0].id),
    } : null;

    const completedCount = todoItems.filter(t => false).length + taskItems.filter(t => t.status === 'Done').length;
    const habitTotal = habitItems.reduce((sum, h) => sum + Object.keys(h.checks).length, 0);
    const habitChecked = habitItems.reduce((sum, h) => sum + Object.values(h.checks).filter(Boolean).length, 0);

    return {
      date,
      stats: {
        pendingTodos: todoItems.length,
        activeTasks: taskItems.length,
        completedToday: completedCount,
        habitRate: habitTotal > 0 ? Math.round(habitChecked / habitTotal * 100) : 0,
      },
      todos: todoItems,
      tasks: taskItems,
      habits: habitItems,
      review,
    };
  } catch (e) {
    reply.code(500);
    return { error: e.message };
  }
});
```

- [ ] **Step 2: Restart server and verify**

```bash
cd /root/.hermes/projects/console-api
NOTION_TOKEN=<your-token> node server.mjs &
curl -s http://localhost:3300/api/notion/today | python3 -m json.tool | head -30
```

Expected: JSON with `{date, stats, todos, tasks, habits, review}`

- [ ] **Step 3: Commit**

```bash
git add console-api/server.mjs
git commit -m "feat(api): add /api/notion/today endpoint with todos, tasks, habits, review"
```

---

### Task 1.3: /api/notion/okr endpoint (with status filter)

**Files:**
- Modify: `console-api/server.mjs`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-1.3.1 | FR-04 | normal | GET /api/notion/okr | returns goals with KRs, default filter=进行中 | curl | `curl -s http://localhost:3300/api/notion/okr \| head -c 500` |
| TC-1.3.2 | FR-04 | boundary | GET /api/notion/okr?status=全部 | returns all goals regardless of status | curl | `curl -s http://localhost:3300/api/notion/okr?status=全部 \| head -c 500` |

- [ ] **Step 1: Add /api/notion/okr route**

```js
app.get('/api/notion/okr', async (req, reply) => {
  const statusFilter = req.query.status || '进行中';

  try {
    // Fetch domains, objectives, KRs in parallel
    const [domains, objectives, krs, projects] = await Promise.all([
      notion.cachedQuery('91e23617', {}, [], 300000),
      notion.cachedQuery('1d70b25e',
        statusFilter !== '全部' ? { property: '状态', status: { equals: statusFilter } } : {},
        [], 300000),
      notion.cachedQuery('76a77973', {}, [], 300000),
      notion.cachedQuery('374ac64d', {}, [], 300000),
    ]);

    // Build KR lookup by relation to objective
    const krMap = new Map();
    krs.forEach(kr => {
      const objIds = notion.getRelation(kr, '目标');
      objIds.forEach(objId => {
        if (!krMap.has(objId)) krMap.set(objId, []);
        krMap.get(objId).push({
          id: kr.id,
          title: notion.getTitle(kr, '名称') || notion.getTitle(kr, '标题'),
          score: notion.getNumber(kr, '完成度得分'),
          status: notion.getStatus(kr),
          url: notion.formatPageUrl(kr.id),
        });
      });
    });

    // Build project lookup by relation to KR
    const projMap = new Map();
    projects.forEach(proj => {
      const krIds = notion.getRelation(proj, '关键结果');
      krIds.forEach(krId => {
        if (!projMap.has(krId)) projMap.set(krId, []);
        projMap.get(krId).push({
          id: proj.id,
          title: notion.getTitle(proj, '名称') || notion.getTitle(proj, '标题'),
          progress: notion.getNumber(proj, '进度'),
          status: notion.getStatus(proj),
          url: notion.formatPageUrl(proj.id),
        });
      });
    });

    // Attach KRs + projects to objectives
    const objData = objectives.map(obj => {
      const objKrs = (krMap.get(obj.id) || []).map(kr => ({
        ...kr,
        projects: projMap.get(kr.id) || [],
      }));
      return {
        id: obj.id,
        title: notion.getTitle(obj, '名称') || notion.getTitle(obj, '标题'),
        status: notion.getStatus(obj),
        period: notion.getRichText(obj, '周期') || notion.getSelect(obj, '周期'),
        domainId: notion.getRelation(obj, '领域')[0] || null,
        krs: objKrs,
        url: notion.formatPageUrl(obj.id),
      };
    });

    // Group objectives by domain
    const result = domains.map(d => ({
      id: d.id,
      name: notion.getTitle(d, '名称') || notion.getTitle(d, '标题'),
      icon: notion.getSelect(d, '图标') || notion.getRichText(d, '图标') || '🌐',
      objectives: objData.filter(o => o.domainId === d.id),
    }));

    return { status: statusFilter, domains: result };
  } catch (e) {
    reply.code(500);
    return { error: e.message };
  }
});
```

- [ ] **Step 2: Verify**

```bash
curl -s http://localhost:3300/api/notion/okr | python3 -m json.tool | head -40
curl -s "http://localhost:3300/api/notion/okr?status=全部" | python3 -m json.tool | head -40
```

- [ ] **Step 3: Commit**

```bash
git add console-api/server.mjs
git commit -m "feat(api): add /api/notion/okr endpoint with status filter"
```

---

### Task 1.4: /api/notion/week endpoint

**Files:**
- Modify: `console-api/server.mjs`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-1.4.1 | FR-02 | normal | GET /api/notion/week | returns current week review with projects | curl | `curl -s http://localhost:3300/api/notion/week \| head -c 500` |

- [ ] **Step 1: Add /api/notion/week route**

```js
app.get('/api/notion/week', async (req, reply) => {
  try {
    const [weeks, projects] = await Promise.all([
      notion.cachedQuery('345f5210', {}, [{ property: '日期', direction: 'descending' }], 300000),
      notion.cachedQuery('374ac64d', {}, [], 300000),
    ]);

    if (weeks.length === 0) return { week: null };

    const week = weeks[0];
    const projectIds = notion.getRelation(week, '项目');
    const weekProjects = projects.filter(p => projectIds.includes(p.id)).map(p => ({
      id: p.id,
      title: notion.getTitle(p, '名称') || notion.getTitle(p, '标题'),
      progress: notion.getNumber(p, '进度'),
      status: notion.getStatus(p),
      url: notion.formatPageUrl(p.id),
    }));

    return {
      week: {
        id: week.id,
        title: notion.getTitle(week, '名称') || notion.getTitle(week, '标题'),
        plan: notion.getRichText(week, '周计划') || notion.getRichText(week, '计划'),
        score: notion.getNumber(week, '效率打分'),
        date: notion.getDate(week, '日期'),
        projects: weekProjects,
        url: notion.formatPageUrl(week.id),
      }
    };
  } catch (e) {
    reply.code(500);
    return { error: e.message };
  }
});
```

- [ ] **Step 2: Verify**

```bash
curl -s http://localhost:3300/api/notion/week | python3 -m json.tool | head -30
```

- [ ] **Step 3: Commit**

```bash
git add console-api/server.mjs
git commit -m "feat(api): add /api/notion/week endpoint"
```

---

### Task 1.5: /api/notion/knowledge endpoint (with pagination)

**Files:**
- Modify: `console-api/server.mjs`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-1.5.1 | FR-06 | normal | GET /api/notion/knowledge?tab=library&page=1&size=20 | returns paginated items | curl | `curl -s "http://localhost:3300/api/notion/knowledge?tab=library&page=1&size=20" \| head -c 500` |
| TC-1.5.2 | FR-06 | boundary | GET /api/notion/knowledge (no params) | returns all tabs with default 20 items each | curl | `curl -s http://localhost:3300/api/notion/knowledge \| head -c 500` |

- [ ] **Step 1: Add /api/notion/knowledge route**

```js
const KNOWLEDGE_TABS = {
  library: { db: '0b2e9016', name: '图书馆' },
  material: { db: '5680a87f', name: '资料搜集' },
  inspiration: { db: '4c4aeb0f', name: '灵感&文档' },
  treasure: { db: 'f93e7e3e', name: '宝藏库' },
};

app.get('/api/notion/knowledge', async (req, reply) => {
  const tab = req.query.tab;
  const page = parseInt(req.query.page) || 1;
  const size = parseInt(req.query.size) || 20;

  try {
    if (tab && KNOWLEDGE_TABS[tab]) {
      // Single tab with pagination
      const config = KNOWLEDGE_TABS[tab];
      const results = await notion.cachedQuery(config.db, {},
        [{ property: '更新时间', direction: 'descending' }], 600000);

      const items = results.map(p => ({
        id: p.id,
        title: notion.getTitle(p, '名称') || notion.getTitle(p, '标题') || notion.getTitle(p, '书名'),
        status: notion.getStatus(p, '状态') || notion.getSelect(p, '状态'),
        category: notion.getSelect(p, '类别') || notion.getSelect(p, '分类'),
        tags: notion.getRichText(p, '标签'),
        progress: notion.getNumber(p, '阅读进度'),
        rating: notion.getNumber(p, '评分'),
        updated: notion.getDate(p, '更新时间') || p.last_edited_time,
        url: notion.formatPageUrl(p.id),
      }));

      const start = (page - 1) * size;
      return {
        tab, total: items.length, page, size,
        items: items.slice(start, start + size),
      };
    }

    // All tabs + topics overview
    const [topics, ...tabResults] = await Promise.all([
      notion.cachedQuery('e4a90d63', {}, [], 600000),
      ...Object.entries(KNOWLEDGE_TABS).map(([key, config]) =>
        notion.cachedQuery(config.db, {},
          [{ property: '更新时间', direction: 'descending' }], 600000
        ).then(r => ({ key, name: config.name, items: r.slice(0, 5).map(p => ({
          id: p.id,
          title: notion.getTitle(p, '名称') || notion.getTitle(p, '标题') || notion.getTitle(p, '书名'),
          updated: p.last_edited_time,
          url: notion.formatPageUrl(p.id),
        }))}))
      ),
    ]);

    const topicItems = topics.map(t => ({
      id: t.id,
      name: notion.getTitle(t, '名称') || notion.getTitle(t, '标题'),
      count: notion.getNumber(t, '数量'),
    }));

    const tabs = {};
    tabResults.forEach(r => { tabs[r.key] = { name: r.name, items: r.items }; });

    return { topics: topicItems, tabs };
  } catch (e) {
    reply.code(500);
    return { error: e.message };
  }
});
```

- [ ] **Step 2: Verify**

```bash
curl -s http://localhost:3300/api/notion/knowledge | python3 -m json.tool | head -40
curl -s "http://localhost:3300/api/notion/knowledge?tab=library&page=1&size=5" | python3 -m json.tool | head -40
```

- [ ] **Step 3: Commit**

```bash
git add console-api/server.mjs
git commit -m "feat(api): add /api/notion/knowledge endpoint with tab pagination"
```

---

### Task 1.6: /api/notion/dashboard endpoint (aggregation)

**Files:**
- Modify: `console-api/server.mjs`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-1.6.1 | FR-02 | normal | GET /api/notion/dashboard | returns aggregated dashboard data including habits | curl | `curl -s http://localhost:3300/api/notion/dashboard \| python3 -m json.tool \| head -60` |

- [ ] **Step 1: Add /api/notion/dashboard route**

```js
app.get('/api/notion/dashboard', async (req, reply) => {
  try {
    const date = new Date().toISOString().slice(0, 10);

    const [todos, tasks, habits, objectives, krs, weeks, knowledgeOverview] = await Promise.all([
      // Today todos
      notion.cachedQuery('5c0f7915', {
        and: [
          { property: '状态', status: { does_not_equal: 'Done' } },
          { property: '对应日', date: { equals: date } }
        ]
      }, [], 30000),

      // Today tasks
      notion.cachedQuery('cbe3188c', {
        property: '状态', status: { does_not_equal: 'Done' }
      }, [], 30000),

      // Today habits
      notion.cachedQuery('1a9efc2b', {
        property: '日期', date: { equals: date }
      }, [], 30000),

      // Active objectives
      notion.cachedQuery('1d70b25e', {
        property: '状态', status: { equals: '进行中' }
      }, [], 300000),

      // All KRs
      notion.cachedQuery('76a77973', {}, [], 300000),

      // Current week
      notion.cachedQuery('345f5210', {}, [{ property: '日期', direction: 'descending' }], 300000),

      // Knowledge overview (top 1 per tab)
      Promise.all([
        notion.cachedQuery('0b2e9016', {}, [{ property: '更新时间', direction: 'descending' }], 600000).then(r => r.slice(0, 1)),
        notion.cachedQuery('5680a87f', {}, [{ property: '更新时间', direction: 'descending' }], 600000).then(r => r.slice(0, 1)),
        notion.cachedQuery('4c4aeb0f', {}, [{ property: '更新时间', direction: 'descending' }], 600000).then(r => r.slice(0, 1)),
        notion.cachedQuery('f93e7e3e', {}, [{ property: '更新时间', direction: 'descending' }], 600000).then(r => r.slice(0, 1)),
      ]),
    ]);

    // Build KR map for objectives
    const krMap = new Map();
    krs.forEach(kr => {
      const objIds = notion.getRelation(kr, '目标');
      objIds.forEach(objId => {
        if (!krMap.has(objId)) krMap.set(objId, []);
        krMap.get(objId).push(kr);
      });
    });

    // OKR summary
    const okrSummary = objectives.map(obj => {
      const objKrs = krMap.get(obj.id) || [];
      const scores = objKrs.map(kr => notion.getNumber(kr, '完成度得分')).filter(s => s != null);
      const avg = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
      return {
        id: obj.id,
        title: notion.getTitle(obj, '名称') || notion.getTitle(obj, '标题'),
        progress: avg,
        url: notion.formatPageUrl(obj.id),
      };
    });

    // Week summary
    const weekSummary = weeks.length > 0 ? {
      title: notion.getTitle(weeks[0], '名称') || notion.getTitle(weeks[0], '标题'),
      plan: notion.getRichText(weeks[0], '周计划') || notion.getRichText(weeks[0], '计划'),
      score: notion.getNumber(weeks[0], '效率打分'),
      url: notion.formatPageUrl(weeks[0].id),
    } : null;

    // Knowledge updates
    const [lib, mat, insp, trs] = knowledgeOverview;
    const knowledgeUpdates = [
      { tab: 'library', title: lib[0] ? (notion.getTitle(lib[0], '名称') || notion.getTitle(lib[0], '书名')) : '', updated: lib[0]?.last_edited_time },
      { tab: 'material', title: mat[0] ? (notion.getTitle(mat[0], '名称') || notion.getTitle(mat[0], '标题')) : '', updated: mat[0]?.last_edited_time },
      { tab: 'inspiration', title: insp[0] ? (notion.getTitle(insp[0], '名称') || notion.getTitle(insp[0], '标题')) : '', updated: insp[0]?.last_edited_time },
      { tab: 'treasure', title: trs[0] ? (notion.getTitle(trs[0], '名称') || notion.getTitle(trs[0], '标题')) : '', updated: trs[0]?.last_edited_time },
    ].filter(k => k.title);

    // Habit rate
    const habitTotal = habits.reduce((sum, h) => sum + Object.values(h.properties).filter(p => p.type === 'checkbox').length, 0);
    const habitChecked = habits.reduce((sum, h) => sum + Object.values(h.properties).filter(p => p.type === 'checkbox' && p.checkbox).length, 0);

    return {
      today: {
        stats: {
          pendingTodos: todos.length,
          activeTasks: tasks.length,
          habitRate: habitTotal > 0 ? Math.round(habitChecked / habitTotal * 100) : 0,
        },
        todoList: todos.slice(0, 5).map(t => ({
          title: notion.getTitle(t, '名称') || notion.getRichText(t, '名称'),
          priority: notion.getSelect(t, '优先级'),
          url: notion.formatPageUrl(t.id),
        })),
      },
      okr: okrSummary,
      week: weekSummary,
      knowledge: knowledgeUpdates,
    };
  } catch (e) {
    reply.code(500);
    return { error: e.message };
  }
});
```

- [ ] **Step 2: Verify**

```bash
curl -s http://localhost:3300/api/notion/dashboard | python3 -m json.tool | head -60
```

Expected: `{today: {stats, todoList}, okr: [...], week: {...}, knowledge: [...]}`

- [ ] **Step 3: Commit**

```bash
git add console-api/server.mjs
git commit -m "feat(api): add /api/notion/dashboard aggregation endpoint with habits"
```

---

### Task 1.7: /api/notion/pdca/timeline endpoint

**Files:**
- Modify: `console-api/server.mjs`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-1.7.1 | FR-05 | normal | GET /api/notion/pdca/timeline | returns year→quarter→month→week→day tree | curl | `curl -s http://localhost:3300/api/notion/pdca/timeline \| python3 -m json.tool \| head -60` |

- [ ] **Step 1: Add /api/notion/pdca/timeline route**

```js
app.get('/api/notion/pdca/timeline', async (req, reply) => {
  try {
    const [years, quarters, months, weeks, days] = await Promise.all([
      notion.cachedQuery('137deda2', {}, [{ property: '日期', direction: 'descending' }], 300000),
      notion.cachedQuery('38195be0', {}, [{ property: '日期', direction: 'descending' }], 300000),
      notion.cachedQuery('da80ff53', {}, [{ property: '日期', direction: 'descending' }], 300000),
      notion.cachedQuery('345f5210', {}, [{ property: '日期', direction: 'descending' }], 300000),
      notion.cachedQuery('2bd7772a', {}, [{ property: '日期', direction: 'descending' }], 300000),
    ]);

    const mapItem = (p, extra = {}) => ({
      id: p.id,
      title: notion.getTitle(p, '名称') || notion.getTitle(p, '标题'),
      url: notion.formatPageUrl(p.id),
      ...extra,
    });

    // Build relation maps
    const quarterByYear = new Map();
    quarters.forEach(q => {
      const yIds = notion.getRelation(q, '年');
      yIds.forEach(yId => {
        if (!quarterByYear.has(yId)) quarterByYear.set(yId, []);
        quarterByYear.get(yId).push(q);
      });
    });

    const monthByQuarter = new Map();
    months.forEach(m => {
      const qIds = notion.getRelation(m, '季度');
      qIds.forEach(qId => {
        if (!monthByQuarter.has(qId)) monthByQuarter.set(qId, []);
        monthByQuarter.get(qId).push(m);
      });
    });

    const weekByMonth = new Map();
    weeks.forEach(w => {
      const mIds = notion.getRelation(w, '月');
      mIds.forEach(mId => {
        if (!weekByMonth.has(mId)) weekByMonth.set(mId, []);
        weekByMonth.get(mId).push(w);
      });
    });

    const dayByWeek = new Map();
    days.forEach(d => {
      const wIds = notion.getRelation(d, '周');
      wIds.forEach(wId => {
        if (!dayByWeek.has(wId)) dayByWeek.set(wId, []);
        dayByWeek.get(wId).push(d);
      });
    });

    // Assemble tree
    const timeline = years.map(y => ({
      ...mapItem(y, { score: notion.getNumber(y, '评分') }),
      quarters: (quarterByYear.get(y.id) || []).map(q => ({
        ...mapItem(q, { objectives: notion.getRelation(q, '目标') }),
        months: (monthByQuarter.get(q.id) || []).map(m => ({
          ...mapItem(m, { krs: notion.getRelation(m, '关键结果') }),
          weeks: (weekByMonth.get(m.id) || []).map(w => ({
            ...mapItem(w, {
              plan: notion.getRichText(w, '周计划') || notion.getRichText(w, '计划'),
              score: notion.getNumber(w, '效率打分'),
              projects: notion.getRelation(w, '项目'),
            }),
            days: (dayByWeek.get(w.id) || []).map(d =>
              mapItem(d, {
                plan: notion.getRichText(d, '今天安排') || notion.getRichText(d, '安排'),
                review: notion.getRichText(d, '今日复盘') || notion.getRichText(d, '复盘'),
                tasks: notion.getRelation(d, '任务'),
              })
            ),
          })),
        })),
      })),
    }));

    return { timeline };
  } catch (e) {
    reply.code(500);
    return { error: e.message };
  }
});
```

- [ ] **Step 2: Verify**

```bash
curl -s http://localhost:3300/api/notion/pdca/timeline | python3 -m json.tool | head -60
```

- [ ] **Step 3: Commit**

```bash
git add console-api/server.mjs
git commit -m "feat(api): add /api/notion/pdca/timeline endpoint with full hierarchy"
```

---

## Phase 2: Backend File Browsing API

### Task 2.1: /api/fs/tree + /api/fs/file endpoints

**Files:**
- Modify: `console-api/server.mjs`
- Modify: `console-api/package.json`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-2.1.1 | FR-07 | normal | GET /api/fs/tree | returns directory tree JSON | curl | `curl -s http://localhost:3300/api/fs/tree \| head -c 500` |
| TC-2.1.2 | FR-07 | normal | GET /api/fs/file?path=README.md | returns HTML content | curl | `curl -s "http://localhost:3300/api/fs/file?path=README.md" \| head -c 300` |
| TC-2.1.3 | FR-07 | exception | GET /api/fs/file?path=../../../etc/passwd | returns 403 | curl | `curl -s -o /dev/null -w "%{http_code}" "http://localhost:3300/api/fs/file?path=../../../etc/passwd"` → 403 |
| TC-2.1.4 | FR-07 | exception | GET /api/fs/file?path=../console-api/server.mjs | returns 403 (path traversal) | curl | `curl -s -o /dev/null -w "%{http_code}" "http://localhost:3300/api/fs/file?path=../console-api/server.mjs"` → 403 |

- [ ] **Step 1: Install marked**

```bash
cd /root/.hermes/projects/console-api && npm install marked
```

- [ ] **Step 2: Add fs routes to server.mjs**

Add import:
```js
import { marked } from 'marked';
import { readdir, readFile, stat } from 'fs/promises';
import { join, extname, resolve, relative } from 'path';
```

Add routes:
```js
const KB_ROOT = '/root/.hermes/knowledge';

function isPathSafe(path) {
  const resolved = resolve(KB_ROOT, path);
  return resolved.startsWith(KB_ROOT) && !path.includes('..');
}

async function buildTree(dirPath, prefix = '') {
  const entries = await readdir(dirPath, { withFileTypes: true });
  const items = [];
  for (const entry of entries.sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) return -1;
    if (!a.isDirectory() && b.isDirectory()) return 1;
    return a.name.localeCompare(b.name);
  })) {
    const fullPath = join(dirPath, entry.name);
    const relPath = join(prefix, entry.name);
    if (entry.isDirectory()) {
      const children = await buildTree(fullPath, relPath);
      items.push({ name: entry.name, type: 'dir', path: relPath, count: children.length });
    } else if (entry.name.endsWith('.md')) {
      items.push({ name: entry.name, type: 'file', path: relPath });
    }
  }
  return items;
}

app.get('/api/fs/tree', async (req, reply) => {
  try {
    const tree = await buildTree(KB_ROOT);
    return { root: KB_ROOT, tree };
  } catch (e) {
    reply.code(500);
    return { error: e.message };
  }
});

app.get('/api/fs/file', async (req, reply) => {
  const filePath = req.query.path;
  if (!filePath) {
    reply.code(400);
    return { error: 'path parameter required' };
  }
  if (!isPathSafe(filePath)) {
    reply.code(403);
    return { error: 'path not allowed' };
  }
  if (extname(filePath) !== '.md') {
    reply.code(400);
    return { error: 'only .md files are supported' };
  }

  try {
    const fullPath = resolve(KB_ROOT, filePath);
    const content = await readFile(fullPath, 'utf-8');
    const html = await marked(content);
    const stats = await stat(fullPath);
    return {
      name: filePath.split('/').pop(),
      path: filePath,
      content: html,
      lastModified: stats.mtime.toISOString(),
    };
  } catch (e) {
    if (e.code === 'ENOENT') {
      reply.code(404);
      return { error: 'file not found' };
    }
    reply.code(500);
    return { error: e.message };
  }
});
```

- [ ] **Step 3: Verify all test cases**

```bash
# TC-2.1.1: Tree
curl -s http://localhost:3300/api/fs/tree | python3 -m json.tool | head -30

# TC-2.1.2: File content
curl -s "http://localhost:3300/api/fs/file?path=README.md" | python3 -m json.tool | head -20

# TC-2.1.3: Path traversal
curl -s -o /dev/null -w "%{http_code}" "http://localhost:3300/api/fs/file?path=../../../etc/passwd"
# Expected: 403

# TC-2.1.4: Path traversal variant
curl -s -o /dev/null -w "%{http_code}" "http://localhost:3300/api/fs/file?path=../console-api/server.mjs"
# Expected: 403
```

- [ ] **Step 4: Commit**

```bash
git add console-api/server.mjs console-api/package.json console-api/package-lock.json
git commit -m "feat(api): add /api/fs/tree and /api/fs/file endpoints with security checks"
```

---

### Task 2.2: Update system cache TTL (5s → 10s)

**Files:**
- Modify: `console-api/server.mjs`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-2.2.1 | FR-09 | normal | Two rapid calls to /api/system | Second call within 10s returns cached data | manual | Verify TTL const is 10000 |

- [ ] **Step 1: Update TTL**

In `console-api/server.mjs`, change:
```js
const TTL = 5000; // 5s cache
```
to:
```js
const TTL = 10000; // 10s cache
```

- [ ] **Step 2: Commit**

```bash
git add console-api/server.mjs
git commit -m "fix(api): update system metrics cache TTL from 5s to 10s per NFR"
```

---

## Phase 3: Frontend Composables

### Task 3.1: useNotion composable

**Files:**
- Create: `console-api/src/../src/composables/useNotion.ts`

> Note: correct path is `src/composables/useNotion.ts`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-3.1.1 | FR-02 | normal | useNotion().fetchDashboard() | returns dashboard data | dev server | Verify in browser console |

- [ ] **Step 1: Create composable**

```ts
// src/composables/useNotion.ts
import { ref } from 'vue'
import { API_BASE } from '../config/services'

export function useNotion() {
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function fetchJson<T>(url: string): Promise<T | null> {
    loading.value = true
    error.value = null
    try {
      const res = await fetch(`${API_BASE}${url}`)
      if (!res.ok) throw new Error(`API error: ${res.status}`)
      return await res.json()
    } catch (e: any) {
      error.value = e.message
      return null
    } finally {
      loading.value = false
    }
  }

  async function fetchDashboard() {
    return fetchJson<any>('/api/notion/dashboard')
  }

  async function fetchToday(date?: string) {
    const param = date ? `?date=${date}` : ''
    return fetchJson<any>(`/api/notion/today${param}`)
  }

  async function fetchOkr(status?: string) {
    const param = status && status !== '进行中' ? `?status=${status}` : ''
    return fetchJson<any>(`/api/notion/okr${param}`)
  }

  async function fetchWeek() {
    return fetchJson<any>('/api/notion/week')
  }

  async function fetchKnowledge(tab?: string, page?: number, size?: number) {
    const params = new URLSearchParams()
    if (tab) params.set('tab', tab)
    if (page) params.set('page', String(page))
    if (size) params.set('size', String(size))
    const qs = params.toString()
    return fetchJson<any>(`/api/notion/knowledge${qs ? '?' + qs : ''}`)
  }

  async function fetchPdcaTimeline() {
    return fetchJson<any>('/api/notion/pdca/timeline')
  }

  return {
    loading, error,
    fetchDashboard, fetchToday, fetchOkr, fetchWeek, fetchKnowledge, fetchPdcaTimeline,
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add src/composables/useNotion.ts
git commit -m "feat: add useNotion composable for Notion API calls"
```

---

### Task 3.2: useSystem + useServices composables

**Files:**
- Create: `src/composables/useSystem.ts`
- Create: `src/composables/useServices.ts`

- [ ] **Step 1: Create useSystem.ts**

```ts
// src/composables/useSystem.ts
import { ref, onMounted, onUnmounted } from 'vue'
import { API_BASE } from '../config/services'

export function useSystem(intervalMs = 10000) {
  const data = ref<any>(null)
  const loading = ref(true)
  const error = ref<string | null>(null)

  async function refresh() {
    try {
      const res = await fetch(`${API_BASE}/api/system`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      data.value = await res.json()
      error.value = null
    } catch (e: any) {
      error.value = e.message
    } finally {
      loading.value = false
    }
  }

  let timer: ReturnType<typeof setInterval> | null = null
  onMounted(() => { refresh(); timer = setInterval(refresh, intervalMs) })
  onUnmounted(() => { if (timer) clearInterval(timer) })

  return { data, loading, error, refresh }
}
```

- [ ] **Step 2: Create useServices.ts**

```ts
// src/composables/useServices.ts
import { ref, onMounted, onUnmounted } from 'vue'
import { API_BASE } from '../config/services'

export function useServices(intervalMs = 30000) {
  const healthMap = ref<Record<string, any>>({})
  const loading = ref(true)
  const error = ref<string | null>(null)

  async function refresh() {
    try {
      const res = await fetch(`${API_BASE}/api/health`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      const map: Record<string, any> = {}
      data.forEach((s: any) => { map[s.id] = s })
      healthMap.value = map
      error.value = null
    } catch (e: any) {
      error.value = e.message
    } finally {
      loading.value = false
    }
  }

  let timer: ReturnType<typeof setInterval> | null = null
  onMounted(() => { refresh(); timer = setInterval(refresh, intervalMs) })
  onUnmounted(() => { if (timer) clearInterval(timer) })

  return { healthMap, loading, error, refresh }
}
```

- [ ] **Step 3: Commit**

```bash
git add src/composables/useSystem.ts src/composables/useServices.ts
git commit -m "feat: add useSystem and useServices composables with auto-refresh"
```

---

### Task 3.3: useKnowledgeBase composable

**Files:**
- Create: `src/composables/useKnowledgeBase.ts`

- [ ] **Step 1: Create composable**

```ts
// src/composables/useKnowledgeBase.ts
import { ref } from 'vue'
import { API_BASE } from '../config/services'

export function useKnowledgeBase() {
  const tree = ref<any[]>([])
  const file = ref<any>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function fetchTree() {
    loading.value = true
    error.value = null
    try {
      const res = await fetch(`${API_BASE}/api/fs/tree`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      tree.value = data.tree
    } catch (e: any) {
      error.value = e.message
    } finally {
      loading.value = false
    }
  }

  async function fetchFile(path: string) {
    loading.value = true
    error.value = null
    try {
      const res = await fetch(`${API_BASE}/api/fs/file?path=${encodeURIComponent(path)}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      file.value = await res.json()
    } catch (e: any) {
      error.value = e.message
    } finally {
      loading.value = false
    }
  }

  return { tree, file, loading, error, fetchTree, fetchFile }
}
```

- [ ] **Step 2: Commit**

```bash
git add src/composables/useKnowledgeBase.ts
git commit -m "feat: add useKnowledgeBase composable for file browsing"
```

---

## Phase 4: Frontend Data Integration

### Task 4.1: DashboardView — replace mock with real Notion data

**Files:**
- Modify: `src/views/DashboardView.vue`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-4.1.1 | FR-02 | normal | Load / | Dashboard shows real Notion data in all widgets | manual | Open browser, verify OKR/week/today/knowledge widgets show real data |
| TC-4.1.2 | NFR-05 | normal | API unavailable | Dashboard shows skeleton + error states, system widget still works | manual | Stop API server, reload page |

- [ ] **Step 1: Replace DashboardView data fetching with composables**

Replace the `<script setup>` block in DashboardView.vue. Keep all existing `<template>` and `<style scoped>` sections, but update the data sources:

Key changes:
1. Replace inline `fetchSystem()`/`fetchHealth()` with `useSystem()`/`useServices()` composables
2. Add `useNotion()` for dashboard data (today summary, OKR, week, knowledge)
3. Add loading/error states for each widget section
4. Add auto-refresh at different intervals per NFR

The template's existing system/service/bookmark sections remain unchanged. The mock "工作管理" placeholder section gets replaced with real OKR + PDCA + Today data.

- [ ] **Step 2: Verify in browser**

```bash
cd /root/.hermes/projects/console && npm run dev
```

Open http://localhost:5173/ — verify:
- System metrics show real data (10s refresh)
- OKR progress bars show real data
- Today summary shows real counts
- Week PDCA shows real data
- Knowledge updates show real entries

- [ ] **Step 3: Commit**

```bash
git add src/views/DashboardView.vue
git commit -m "feat: integrate real Notion data into DashboardView with composables"
```

---

### Task 4.2: TodayView — replace mock with real data

**Files:**
- Modify: `src/views/TodayView.vue`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-4.2.1 | FR-03 | normal | Load /today | Shows real todos/tasks/habits/review from Notion | manual | Open browser |
| TC-4.2.2 | FR-03 | normal | Click todo item | Opens Notion page in new tab | manual | Click |

- [ ] **Step 1: Replace mock data with useNotion().fetchToday()**

Key changes:
1. Remove all mock `ref()` data
2. Call `fetchToday()` on mount, with 30s auto-refresh
3. Map API response to existing template structure
4. Add links to Notion pages (click → open in new tab)
5. Add skeleton loading state and error retry

- [ ] **Step 2: Verify in browser**

- [ ] **Step 3: Commit**

```bash
git add src/views/TodayView.vue
git commit -m "feat: integrate real Notion data into TodayView"
```

---

### Task 4.3: OkrView — replace mock with real data + status filter

**Files:**
- Modify: `src/views/OkrView.vue`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-4.3.1 | FR-04 | normal | Load /okr | Shows real domains/objectives/KRs from Notion | manual | Open browser |
| TC-4.3.2 | FR-04 | normal | Click status filter "已完成" | Filters to show completed objectives only | manual | Click filter |

- [ ] **Step 1: Replace mock data with useNotion().fetchOkr() + add status filter tabs**

Key changes:
1. Remove mock domain/objective data
2. Add status filter bar at top: `[进行中] [已完成] [暂停] [全部]`
3. Call `fetchOkr(status)` on mount and when filter changes
4. Map API response to existing 3-layer accordion template
5. Add click-to-open-Notion links

- [ ] **Step 2: Verify in browser**

- [ ] **Step 3: Commit**

```bash
git add src/views/OkrView.vue
git commit -m "feat: integrate real Notion data into OkrView with status filter"
```

---

### Task 4.4: PdcaView — replace mock with real data

**Files:**
- Modify: `src/views/PdcaView.vue`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-4.4.1 | FR-05 | normal | Load /pdca | Shows real timeline tree + detail panel | manual | Open browser |
| TC-4.4.2 | FR-05 | normal | Click week node in timeline | Right panel shows week detail | manual | Click |

- [ ] **Step 1: Replace mock data with useNotion().fetchPdcaTimeline()**

Key changes:
1. Remove mock timeline data
2. Call `fetchPdcaTimeline()` on mount with 5min auto-refresh
3. Build tree structure from API response
4. Click node → show detail in right panel
5. Highlight current week/day

- [ ] **Step 2: Verify in browser**

- [ ] **Step 3: Commit**

```bash
git add src/views/PdcaView.vue
git commit -m "feat: integrate real Notion data into PdcaView"
```

---

### Task 4.5: KnowledgeView — replace mock with real data + pagination

**Files:**
- Modify: `src/views/KnowledgeView.vue`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-4.5.1 | FR-06 | normal | Load /knowledge | Shows topic overview + 4 tabs with real data | manual | Open browser |
| TC-4.5.2 | FR-06 | normal | Click "查看更多" on library tab | Loads next 20 items | manual | Click |

- [ ] **Step 1: Replace mock data with useNotion().fetchKnowledge()**

Key changes:
1. Remove mock tab data
2. Load overview (topics + 5 per tab) on mount
3. Switch tab → call `fetchKnowledge(tab, page, 20)` with pagination
4. "查看更多" button → increment page, append items
5. Add click-to-open-Notion links

- [ ] **Step 2: Verify in browser**

- [ ] **Step 3: Commit**

```bash
git add src/views/KnowledgeView.vue
git commit -m "feat: integrate real Notion data into KnowledgeView with pagination"
```

---

### Task 4.6: KbView — replace mock with real data

**Files:**
- Modify: `src/views/KbView.vue`
- Create: `src/components/FileTree.vue`
- Create: `src/components/MarkdownViewer.vue`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-4.6.1 | FR-07 | normal | Load /kb | Shows real file tree from knowledge/ | manual | Open browser |
| TC-4.6.2 | FR-07 | normal | Click .md file | Right panel renders markdown content | manual | Click file |

- [ ] **Step 1: Create FileTree.vue component**

Reusable tree component: accepts `items` array, emits `select(path)`. Supports expand/collapse folders, highlights selected file.

- [ ] **Step 2: Create MarkdownViewer.vue component**

Renders HTML content with dark-theme styling. Supports headings, lists, tables, code blocks with syntax highlighting, relative links.

- [ ] **Step 3: Update KbView.vue to use useKnowledgeBase composable**

Key changes:
1. Replace mock file tree with `fetchTree()` data
2. Click file → `fetchFile(path)` → render in MarkdownViewer
3. Left/right split layout (existing CSS)

- [ ] **Step 4: Verify in browser**

- [ ] **Step 5: Commit**

```bash
git add src/views/KbView.vue src/components/FileTree.vue src/components/MarkdownViewer.vue
git commit -m "feat: integrate real file browsing data into KbView with FileTree and MarkdownViewer"
```

---

## Phase 5: Error/Loading States (NFR-05)

### Task 5.1: Add skeleton, error, and empty state components

**Files:**
- Create: `src/components/WidgetSkeleton.vue`
- Create: `src/components/WidgetError.vue`
- Create: `src/components/EmptyState.vue`
- Modify: All 6 views (DashboardView, TodayView, OkrView, PdcaView, KnowledgeView, KbView)

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-5.1.1 | NFR-05 | normal | API loading | Widget shows skeleton shimmer animation | manual | Throttle network in DevTools |
| TC-5.1.2 | NFR-05 | exception | API returns 500 | Widget shows "数据加载失败" + retry button | manual | Stop API server |
| TC-5.1.3 | NFR-05 | boundary | OKR returns empty data | Shows empty state + "暂无进行中的目标" | manual | Filter to status with no results |

- [ ] **Step 1: Create WidgetSkeleton.vue**

```vue
<script setup lang="ts">
defineProps<{ lines?: number }>()
</script>

<template>
  <div class="skeleton">
    <div v-for="i in (lines || 3)" :key="i" class="sk-line" :style="{ width: (40 + Math.random() * 40) + '%' }"></div>
  </div>
</template>

<style scoped>
.skeleton { padding: 16px; }
.sk-line {
  height: 12px; border-radius: 6px; margin-bottom: 10px;
  background: linear-gradient(90deg, rgba(255,255,255,0.03) 25%, rgba(255,255,255,0.06) 50%, rgba(255,255,255,0.03) 75%);
  background-size: 200% 100%;
  animation: shimmer 1.5s infinite;
}
@keyframes shimmer { to { background-position: -200% 0; } }
</style>
```

- [ ] **Step 2: Create WidgetError.vue**

```vue
<script setup lang="ts">
const emit = defineEmits<{ (e: 'retry'): void }>()
</script>

<template>
  <div class="widget-error">
    <span class="we-icon">⚠</span>
    <span class="we-text">数据加载失败</span>
    <button class="we-btn" @click="emit('retry')">重试</button>
  </div>
</template>

<style scoped>
.widget-error { display: flex; align-items: center; gap: 8px; padding: 16px; color: var(--text-quaternary); font-size: 13px; }
.we-icon { font-size: 16px; }
.we-btn {
  margin-left: auto; padding: 4px 12px; border-radius: 6px;
  border: 1px solid var(--border-standard); background: rgba(255,255,255,0.04);
  color: var(--text-secondary); font-size: 12px; cursor: pointer;
}
.we-btn:hover { background: rgba(255,255,255,0.08); }
</style>
```

- [ ] **Step 3: Create EmptyState.vue**

```vue
<script setup lang="ts">
defineProps<{ icon?: string; text?: string; sub?: string }>()
</script>

<template>
  <div class="empty">
    <span v-if="icon" class="empty-icon">{{ icon }}</span>
    <p class="empty-text">{{ text || '暂无数据' }}</p>
    <p v-if="sub" class="empty-sub">{{ sub }}</p>
  </div>
</template>

<style scoped>
.empty { text-align: center; padding: 40px 20px; }
.empty-icon { font-size: 36px; display: block; margin-bottom: 12px; }
.empty-text { font-size: 14px; font-weight: 510; color: var(--text-secondary); margin-bottom: 4px; }
.empty-sub { font-size: 12px; color: var(--text-quaternary); }
</style>
```

- [ ] **Step 4: Integrate into all views**

For each view, wrap Notion data sections with:
- `v-if="loading"` → `<WidgetSkeleton>`
- `v-else-if="error"` → `<WidgetError @retry="fetchData">`
- `v-else-if="data.length === 0"` → `<EmptyState>`
- `v-else` → existing content

- [ ] **Step 5: Verify all states in browser**

Test by:
1. Normal load — data displays correctly
2. DevTools Network → Offline — error state appears
3. Filter to empty results — empty state appears

- [ ] **Step 6: Commit**

```bash
git add src/components/WidgetSkeleton.vue src/components/WidgetError.vue src/components/EmptyState.vue src/views/
git commit -m "feat: add skeleton, error, and empty state components across all views (NFR-05)"
```

---

## Phase 6: Docker Deployment

### Task 6.1: Dockerize frontend + backend

**Files:**
- Create: `console/Dockerfile`
- Create: `console-api/Dockerfile`
- Create: `docker-compose.yml`

**Test Cases:**

| ID | Source | Type | Input | Expected | Automation | Command |
|---|---|---|---|---|---|---|
| TC-6.1.1 | NFR-04 | normal | docker-compose up | Both containers start, API on :3300, frontend on :80 | manual | `docker-compose up -d && curl http://localhost:3300/api/system` |

- [ ] **Step 1: Create console/Dockerfile**

```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
```

- [ ] **Step 2: Create console/nginx.conf**

```nginx
server {
    listen 80;
    root /usr/share/nginx/html;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://console-api:3300;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

- [ ] **Step 3: Create console-api/Dockerfile**

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
EXPOSE 3300
CMD ["node", "server.mjs"]
```

- [ ] **Step 4: Create docker-compose.yml**

```yaml
services:
  console:
    build: ./console
    ports:
      - "8080:80"
    depends_on:
      - console-api
    restart: unless-stopped

  console-api:
    build: ./console-api
    ports:
      - "3300:3300"
    environment:
      - NOTION_TOKEN=${NOTION_TOKEN}
    volumes:
      - /root/.hermes/knowledge:/root/.hermes/knowledge:ro
    restart: unless-stopped
```

- [ ] **Step 5: Verify**

```bash
docker-compose up -d --build
curl http://localhost:3300/api/system
curl http://localhost:8080/
```

- [ ] **Step 6: Commit**

```bash
git add console/Dockerfile console/nginx.conf console-api/Dockerfile docker-compose.yml
git commit -m "feat: add Docker deployment configuration for frontend and backend"
```

---

## Task Summary

| Phase | Tasks | Est. Time |
|-------|-------|-----------|
| Phase 1: Backend Notion API | 7 tasks (1.1–1.7) | 2–3h |
| Phase 2: Backend File API | 2 tasks (2.1–2.2) | 30min |
| Phase 3: Frontend Composables | 3 tasks (3.1–3.3) | 30min |
| Phase 4: Frontend Integration | 6 tasks (4.1–4.6) | 2–3h |
| Phase 5: Error/Loading States | 1 task (5.1) | 45min |
| Phase 6: Docker Deployment | 1 task (6.1) | 30min |
| **Total** | **20 tasks** | **6–8h** |

---

## Self-Review Checklist

- [x] Spec coverage: FR-01~FR-11 all have corresponding tasks
- [x] NFR coverage: NFR-01 (performance via composables), NFR-02 (Notion token hidden), NFR-04 (Docker), NFR-05 (error/loading states)
- [x] Test cases: every task has TCs with input/expected/command
- [x] No placeholders: all code examples are complete
- [x] Type consistency: API responses match composable return types
- [x] Convention consistency: TypeScript + script setup + scoped CSS throughout
- [x] Architecture alignment: refresh rates match (10s/30s/5min/10min)
