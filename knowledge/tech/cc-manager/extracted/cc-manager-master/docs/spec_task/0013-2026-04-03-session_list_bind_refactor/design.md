# 会话列表绑定重构 设计文档

## 设计目标

将"会话-列表"关系从多对多重构为一对一，简化任务选择器逻辑，确保会话只能绑定一个列表，任务选择器只显示绑定列表内的任务。

---

## 数据模型设计

### 现有模型问题

```sql
-- 当前 session_lists 表支持多对多关系
CREATE TABLE session_lists (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    list_id TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

**问题**：允许同一 session_id 存在多条记录，导致任务选择器需要跨多个列表查询，逻辑复杂。

### 改进方案

保持表结构不变，通过业务逻辑强制约束：
- `linkListToSession` 方法在绑定新列表前先删除该会话的所有旧绑定
- `getSessionLists` 方法返回单一列表对象（非数组）或 null

```javascript
// 修改后的 linkListToSession 方法
linkListToSession(sessionId, listId) {
    // 先删除该会话的所有旧绑定（确保一对一）
    this.db.run("DELETE FROM session_lists WHERE session_id = ?", [sessionId]);
    // 再插入新绑定
    const id = uuidv4();
    const now = new Date().toISOString();
    this.db.run("INSERT INTO session_lists (id, session_id, list_id, created_at) VALUES (?, ?, ?, ?)",
        [id, sessionId, listId, now]);
    this.save();
    return { id, session_id: sessionId, list_id: listId, created_at: now };
}
```

---

## 前端交互设计

### 任务选择器状态机

```
┌─────────────────────────────────────────────────────────────┐
│                    任务选择器状态                            │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌─────────────┐     绑定列表      ┌─────────────────┐     │
│  │ 未绑定列表   │ ───────────────▶ │ 已绑定列表      │     │
│  │             │                   │                 │     │
│  │ 显示：      │                   │ 显示：          │     │
│  │ "请先关联   │                   │ 列表名+任务列表 │     │
│  │  列表"      │ ◀───────────────  │                 │     │
│  └─────────────┘    解绑/切换列表   └─────────────────┘     │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### UI 组件结构

```
┌─────────────────────────────────────────┐
│ 任务选择器下拉菜单                        │
├─────────────────────────────────────────┤
│ ┌─────────────────────────────────────┐ │
│ │ 📋 [当前列表名]  ▼ (可点击切换)      │ │
│ └─────────────────────────────────────┘ │
├─────────────────────────────────────────┤
│ ┌─────────────────────────────────────┐ │
│ │ ○ 任务1 (0/3)                       │ │
│ ├─────────────────────────────────────┤ │
│ │ ○ 任务2 (1/2)                       │ │
│ ├─────────────────────────────────────┤ │
│ │ ○ 任务3 (2/5)                       │ │
│ └─────────────────────────────────────┘ │
├─────────────────────────────────────────┤
│ [+ 新建任务]                            │
└─────────────────────────────────────────┘
```

### 未绑定列表状态

```
┌─────────────────────────────────────────┐
│ 任务选择器下拉菜单                        │
├─────────────────────────────────────────┤
│ ┌─────────────────────────────────────┐ │
│ │     ⚠️ 请先关联列表                  │ │
│ │                                     │ │
│ │     [关联列表] 按钮                  │ │
│ └─────────────────────────────────────┘ │
└─────────────────────────────────────────┘
```

---

## 模块修改清单

### 后端修改（server.js）

| 方法/路由 | 修改内容 |
|----------|---------|
| `linkListToSession()` | 绑定前先删除该会话的所有旧绑定 |
| `getSessionLists()` | 返回单一列表对象或 null（兼容旧调用返回数组） |
| `GET /api/sessions/:sessionId/lists` | 返回 `{ success: true, list: {...} }` 或 `{ success: true, list: null }` |
| `POST /api/sessions/:sessionId/lists` | 增加 `isSwitch` 参数，切换列表时清除任务执行状态 |

### 前端修改（public/index.html）

| 函数 | 修改内容 |
|------|---------|
| `renderTaskDropdown()` | 增加列表名显示区域、未绑定列表提示、切换列表入口 |
| `loadLinkedTasks()` | 检查列表绑定状态，未绑定时设置标志 |
| `toggleTaskDropdown()` | 根据绑定状态显示不同内容 |
| `showLinkTodoModal()` | 改为单选模式，选择后自动关闭 |
| 新增 `switchBoundList()` | 切换绑定列表的交互函数 |
| 新增 `showListSelector()` | 显示列表选择弹窗（复用现有组件） |

---

## 详细设计

### D1：后端 linkListToSession 方法修改

**位置**：`server.js` 约 665-677 行

**修改内容**：

```javascript
// [REQ-000] 关联列表到会话（一对一约束）
linkListToSession(sessionId, listId) {
    // 先删除该会话的所有旧绑定，确保一对一关系
    this.db.run("DELETE FROM session_lists WHERE session_id = ?", [sessionId]);
    
    // 再插入新绑定
    const id = uuidv4();
    const now = new Date().toISOString();
    this.db.run("INSERT INTO session_lists (id, session_id, list_id, created_at) VALUES (?, ?, ?, ?)",
        [id, sessionId, listId, now]);
    this.save();
    
    return { id, session_id: sessionId, list_id: listId, created_at: now };
}
```

### D2：后端 getSessionLists 方法修改

**位置**：`server.js` 约 648-663 行

**修改内容**：

```javascript
// [REQ-000] 获取会话绑定的列表（返回单一列表或 null）
getSessionLists(sessionId) {
    const result = this.db.exec(`
        SELECT sl.*, l.name as list_name
        FROM session_lists sl
        JOIN todo_lists l ON sl.list_id = l.id
        WHERE sl.session_id = ?
        ORDER BY sl.created_at DESC
        LIMIT 1
    `, [sessionId]);
    
    if (result.length === 0 || result[0].values.length === 0) return null;
    
    const columns = result[0].columns;
    const row = result[0].values[0];
    const obj = {};
    columns.forEach((col, i) => obj[col] = row[i]);
    return obj;
}
```

### D3：后端 GET /api/sessions/:sessionId/lists 路由修改

**位置**：`server.js` 约 2197-2203 行

**修改内容**：

```javascript
// [REQ-000] 获取会话绑定的列表
app.get('/api/sessions/:sessionId/lists', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const list = todoDb.getSessionLists(req.params.sessionId);
    // 兼容：返回 list 对象（可能为 null）
    res.json({ success: true, list });
});
```

### D4：后端 POST /api/sessions/:sessionId/lists 路由修改

**位置**：`server.js` 约 2206-2219 行

**修改内容**：

```javascript
// [REQ-000] 关联列表到会话（一对一）
app.post('/api/sessions/:sessionId/lists', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { listId, clearTask } = req.body;
    if (!listId) {
        return res.status(400).json({ error: 'listId is required' });
    }
    
    // [REQ-003] 如果切换列表，需要清除当前任务的执行状态
    const oldList = todoDb.getSessionLists(req.params.sessionId);
    
    const link = todoDb.linkListToSession(req.params.sessionId, listId);
    
    // 返回绑定结果
    res.json({ success: true, link, switchedFrom: oldList?.list_id || null });
});
```

### D5：前端 renderTaskDropdown 函数重构

**位置**：`public/index.html` 约 9274-9319 行

**修改内容**：

```javascript
// [REQ-001][REQ-002] 渲染任务下拉列表
function renderTaskDropdown() {
    const container = document.getElementById('taskDropdownList');
    if (!container) {
        console.error('[TD-ERROR] taskDropdownList element not found');
        return;
    }

    // [REQ-001] 检查是否绑定了列表
    if (!boundList) {
        container.innerHTML = `
            <li class="task-empty-state" style="padding: 20px; text-align: center;">
                <div style="color: var(--text-faint); margin-bottom: 12px;">请先关联列表</div>
                <button class="btn-primary" onclick="showListSelectorForDropdown()" style="padding: 6px 16px;">
                    关联列表
                </button>
            </li>
        `;
        return;
    }

    // [REQ-002] 过滤任务：只显示绑定列表内的任务
    const pendingTasks = (linkedTasks || []).filter(task => {
        const steps = task.steps || [];
        const completedSteps = steps.filter(s => s.completed).length;
        const isCompleted = task.completed || (steps.length > 0 && completedSteps === steps.length);
        const isCurrentTask = currentExecutingTask?.id === task.id;
        const isBoundToOther = task.bound_to_other_session;
        return !isCompleted && !isCurrentTask && !isBoundToOther;
    });

    // 渲染列表头+任务列表
    container.innerHTML = `
        <li class="task-dropdown-header" onclick="showListSelectorForDropdown()">
            <span class="list-icon">📋</span>
            <span class="list-name">${escapeHtml(boundList.list_name || boundList.name || '未命名列表')}</span>
            <span class="switch-hint">点击切换</span>
        </li>
        <li class="task-dropdown-divider"></li>
        ${pendingTasks.length === 0 ? `
            <li class="task-empty-state" style="padding: 12px; text-align: center; color: var(--text-faint);">
                暂无待执行任务
            </li>
        ` : pendingTasks.map(task => {
            const steps = task.steps || [];
            const completedSteps = steps.filter(s => s.completed).length;
            const isActive = currentExecutingTask?.id === task.id;
            const statusClass = isActive ? 'active' : '';
            const stepInfo = steps.length > 0 ? `${completedSteps}/${steps.length}` : '0/0';

            return `
                <li class="task-card ${statusClass}" onclick="selectTask('${task.id}')">
                    <span class="task-title">${escapeHtml(task.title)}(${stepInfo})</span>
                </li>
            `;
        }).join('')}
    `;
}
```

### D6：前端 loadLinkedTasks 函数修改

**位置**：`public/index.html` 约 9182-9270 行

**修改内容**：

```javascript
// [REQ-004] 加载会话绑定的任务
async function loadLinkedTasks(sessionId) {
    console.log('[loadLinkedTasks] called with sessionId:', sessionId);
    if (!sessionId) return;

    try {
        // [REQ-004] 获取绑定的列表
        const listResponse = await fetch(`${API_BASE}/api/sessions/${sessionId}/lists`);
        const listResult = await listResponse.json();
        
        // [REQ-001] 设置绑定列表状态
        boundList = listResult.success ? listResult.list : null;
        
        // [REQ-002] 如果未绑定列表，清空任务列表
        if (!boundList) {
            linkedTasks = [];
            currentExecutingTask = null;
            currentStepIndex = 0;
            sessionExecutingTask.delete(sessionId);
            updateSessionTaskStatus(sessionId, null);
        } else {
            // 获取绑定列表内的任务
            const tasksResponse = await fetch(`${API_BASE}/api/sessions/${sessionId}/list-tasks`);
            const tasksResult = await tasksResponse.json();
            linkedTasks = tasksResult.success ? (tasksResult.tasks || []) : [];

            // 获取绑定的任务（用于恢复执行状态）
            const boundResponse = await fetch(`${API_BASE}/api/sessions/${sessionId}/bound-task`);
            const boundResult = await boundResponse.json();

            // 恢复任务执行状态...
            if (boundResult.success && boundResult.task) {
                // ... 现有恢复逻辑
            }
        }

        // 更新 UI
        updateTaskUI();
        renderTaskDropdown();
    } catch (err) {
        console.error('[loadLinkedTasks] Failed:', err);
    }
}
```

### D7：新增前端变量和函数

**新增全局变量**（约 9102 行附近）：

```javascript
let boundList = null; // 当前会话绑定的列表
```

**新增函数**：

```javascript
// [REQ-003] 显示列表选择器（用于任务选择器中切换列表）
async function showListSelectorForDropdown() {
    await refreshTodoLists();
    
    // 使用简化版列表选择弹窗
    const popup = document.getElementById('listSelectorPopup');
    const listContainer = document.getElementById('listSelectorList');
    
    if (!popup || !listContainer) {
        // 如果元素不存在，使用现有的 showLinkTodoModal
        showLinkTodoModal(currentSessionId);
        return;
    }
    
    // 渲染列表选项
    listContainer.innerHTML = todoLists.map(list => `
        <li class="list-selector-item ${boundList?.list_id === list.id ? 'active' : ''}" 
            onclick="selectListForDropdown('${list.id}')">
            <span class="list-name">${escapeHtml(list.name)}</span>
            ${boundList?.list_id === list.id ? '<span class="current-badge">当前</span>' : ''}
        </li>
    `).join('');
    
    popup.classList.add('visible');
}

// [REQ-003] 选择列表并绑定
async function selectListForDropdown(listId) {
    try {
        const response = await fetch(`${API_BASE}/api/sessions/${currentSessionId}/lists`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ listId })
        });
        
        const result = await response.json();
        if (result.success) {
            // [REQ-003] 如果切换了列表，清除当前任务执行状态
            if (result.switchedFrom && result.switchedFrom !== listId) {
                currentExecutingTask = null;
                currentStepIndex = 0;
                sessionExecutingTask.delete(currentSessionId);
                updateSessionTaskStatus(currentSessionId, null);
            }
            
            // 关闭弹窗并刷新
            document.getElementById('listSelectorPopup')?.classList.remove('visible');
            await loadLinkedTasks(currentSessionId);
        }
    } catch (err) {
        console.error('[selectListForDropdown] Failed:', err);
    }
}
```

---

## 测试验证

### 测试用例

| 编号 | 测试场景 | 预期结果 |
|------|---------|---------|
| TC-1 | 会话首次绑定列表 | 绑定成功，任务选择器显示该列表任务 |
| TC-2 | 会话切换绑定列表 | 旧绑定自动解除，新绑定生效 |
| TC-3 | 会话未绑定列表时打开任务选择器 | 显示"请先关联列表"提示 |
| TC-4 | 切换列表后原有任务执行状态 | 被清除，任务选择器显示新列表任务 |
| TC-5 | 刷新页面后列表绑定状态 | 自动恢复，任务选择器正确显示 |
| TC-6 | 多会话各自绑定不同列表 | 互不影响，各自显示正确任务 |

### 验证步骤

1. 部署后打开 `http://localhost:3344/index.html`
2. 选择一个会话，右键选择"关联待办"
3. 选择一个列表，验证任务选择器显示正确
4. 再次选择另一个列表，验证切换效果
5. 刷新页面，验证绑定状态恢复
6. 测试未绑定列表的任务选择器提示
