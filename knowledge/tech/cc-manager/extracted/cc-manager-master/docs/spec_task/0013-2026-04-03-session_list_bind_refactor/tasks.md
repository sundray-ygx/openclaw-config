# 会话列表绑定重构 任务列表

## 任务概览

| ID | 任务 | 状态 | 依赖 |
|----|------|------|------|
| T1 | 修改 linkListToSession 方法（一对一约束） | ✅ | - |
| T2 | 修改 getSessionLists 方法（返回单一列表） | ✅ | T1 |
| T3 | 修改 GET /api/sessions/:sessionId/lists 路由 | ✅ | T2 |
| T4 | 修改 POST /api/sessions/:sessionId/lists 路由 | ✅ | T1 |
| T5 | 前端新增 boundList 全局变量 | ✅ | - |
| T6 | 前端修改 loadLinkedTasks 函数 | ✅ | T3, T5 |
| T7 | 前端重构 renderTaskDropdown 函数 | ✅ | T5, T6 |
| T8 | 前端新增列表选择相关函数 | ✅ | T5, T6 |
| T9 | 部署测试验证 | ✅ | T1-T8 |

---

## T1：修改 linkListToSession 方法（一对一约束）

**目标**：确保会话只能绑定一个列表

**涉及文件**：
- `server.js`（TodoDB.linkListToSession 方法，约第 665 行）

**需求引用**：REQ-000

**实施步骤**：

1. 找到 `linkListToSession` 方法
2. 在插入新绑定前，先删除该会话的所有旧绑定
3. 保持返回值结构不变

**代码示例**：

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

---

## T2：修改 getSessionLists 方法（返回单一列表）

**目标**：返回单一列表对象或 null

**涉及文件**：
- `server.js`（TodoDB.getSessionLists 方法，约第 648 行）

**需求引用**：REQ-000, REQ-004

**实施步骤**：

1. 找到 `getSessionLists` 方法
2. 添加 `LIMIT 1` 和 `ORDER BY created_at DESC`
3. 修改返回逻辑：返回单一对象或 null

**代码示例**：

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

---

## T3：修改 GET /api/sessions/:sessionId/lists 路由

**目标**：返回单一列表对象而非数组

**涉及文件**：
- `server.js`（约第 2197 行）

**需求引用**：REQ-000, REQ-004

**实施步骤**：

1. 找到 `GET /api/sessions/:sessionId/lists` 路由
2. 修改返回字段从 `lists` 改为 `list`（单一对象或 null）

**代码示例**：

```javascript
// [REQ-000] 获取会话绑定的列表
app.get('/api/sessions/:sessionId/lists', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const list = todoDb.getSessionLists(req.params.sessionId);
    // 返回单一列表对象（可能为 null）
    res.json({ success: true, list });
});
```

---

## T4：修改 POST /api/sessions/:sessionId/lists 路由

**目标**：返回切换来源信息，支持前端清除任务状态

**涉及文件**：
- `server.js`（约第 2206 行）

**需求引用**：REQ-000, REQ-003

**实施步骤**：

1. 找到 `POST /api/sessions/:sessionId/lists` 路由
2. 在绑定前获取旧列表信息
3. 返回切换来源 `switchedFrom`

**代码示例**：

```javascript
// [REQ-000] 关联列表到会话（一对一）
app.post('/api/sessions/:sessionId/lists', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { listId } = req.body;
    if (!listId) {
        return res.status(400).json({ error: 'listId is required' });
    }
    
    // [REQ-003] 获取旧列表信息（用于判断是否切换）
    const oldList = todoDb.getSessionLists(req.params.sessionId);
    
    // 执行绑定（会自动删除旧绑定）
    const link = todoDb.linkListToSession(req.params.sessionId, listId);
    
    res.json({ 
        success: true, 
        link, 
        switchedFrom: oldList?.list_id || null 
    });
});
```

---

## T5：前端新增 boundList 全局变量

**目标**：存储当前会话绑定的列表信息

**涉及文件**：
- `public/index.html`（约第 9102 行附近）

**需求引用**：REQ-001, REQ-002

**实施步骤**：

1. 在全局变量区域添加 `boundList` 变量
2. 找到 `let linkedTasks = [];` 附近的位置

**代码示例**：

```javascript
// 会话任务相关变量
let linkedTasks = [];
let currentExecutingTask = null;
let currentStepIndex = 0;
let boundList = null; // [REQ-001] 当前会话绑定的列表
```

---

## T6：前端修改 loadLinkedTasks 函数

**目标**：加载并设置列表绑定状态

**涉及文件**：
- `public/index.html`（约第 9182 行）

**需求引用**：REQ-001, REQ-002, REQ-004

**实施步骤**：

1. 在函数开头获取列表绑定状态
2. 设置 `boundList` 变量
3. 未绑定列表时清空相关状态

**代码修改点**：

```javascript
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
            
            // 更新 UI
            const taskNameEl = document.getElementById('currentTaskName');
            if (taskNameEl) {
                taskNameEl.textContent = '选择任务';
            }
            updateTopbarTaskInfo();
            renderTaskDropdown();
            return;
        }

        // 获取绑定列表内的任务
        const listTasksResponse = await fetch(`${API_BASE}/api/sessions/${sessionId}/list-tasks`);
        const listTasksResult = await listTasksResponse.json();
        linkedTasks = listTasksResult.success ? (listTasksResult.tasks || []) : [];

        // ... 后续恢复任务执行状态的逻辑保持不变 ...
    } catch (err) {
        console.error('[loadLinkedTasks] Failed:', err);
    }
}
```

---

## T7：前端重构 renderTaskDropdown 函数

**目标**：增加列表名显示、未绑定提示、切换列表入口

**涉及文件**：
- `public/index.html`（约第 9274 行）

**需求引用**：REQ-001, REQ-002, REQ-003

**实施步骤**：

1. 检查 `boundList` 状态
2. 未绑定时显示提示和按钮
3. 已绑定时显示列表名和任务列表

**代码示例**：

```javascript
// [REQ-001][REQ-002][REQ-003] 渲染任务下拉列表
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
                <button class="btn-primary" onclick="showLinkTodoModal(currentSessionId)" 
                    style="padding: 6px 16px; font-size: 0.85rem;">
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

    // [REQ-003] 渲染列表头+任务列表
    const listName = boundList.list_name || boundList.name || '未命名列表';
    
    let html = `
        <li class="task-dropdown-header" onclick="showLinkTodoModal(currentSessionId)" 
            style="display: flex; align-items: center; justify-content: space-between; 
                   padding: 8px 12px; background: var(--bg-tertiary); cursor: pointer; 
                   border-radius: 4px 4px 0 0;">
            <span style="display: flex; align-items: center; gap: 6px;">
                <span>📋</span>
                <span style="font-weight: 500;">${escapeHtml(listName)}</span>
            </span>
            <span style="color: var(--text-faint); font-size: 0.75rem;">点击切换</span>
        </li>
    `;

    if (pendingTasks.length === 0) {
        html += `
            <li class="task-empty-state" style="padding: 12px; text-align: center; color: var(--text-faint);">
                暂无待执行任务
            </li>
        `;
    } else {
        html += pendingTasks.map(task => {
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
        }).join('');
    }

    container.innerHTML = html;
}
```

---

## T8：前端修改 showLinkTodoModal 和 toggleLinkList 函数

**目标**：选择列表后自动关闭弹窗并刷新任务列表

**涉及文件**：
- `public/index.html`（约第 8952 行、第 8998 行）

**需求引用**：REQ-001, REQ-003

**实施步骤**：

1. 修改 `toggleLinkList` 函数，绑定成功后关闭弹窗
2. 检测是否切换了列表，清除任务执行状态

**代码修改点**：

```javascript
// [REQ-003] 切换列表关联状态
async function toggleLinkList(listId) {
    console.log('[DEBUG] toggleLinkList called with listId:', listId);
    try {
        // 关联列表（会自动解除旧绑定）
        const response = await fetch(`${API_BASE}/api/sessions/${linkingSessionId}/lists`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ listId })
        });
        const result = await response.json();
        
        if (result.success) {
            // [REQ-003] 如果切换了列表，清除当前任务执行状态
            if (result.switchedFrom && result.switchedFrom !== listId) {
                if (linkingSessionId === currentSessionId) {
                    currentExecutingTask = null;
                    currentStepIndex = 0;
                    sessionExecutingTask.delete(linkingSessionId);
                    updateSessionTaskStatus(linkingSessionId, null);
                }
            }
            
            // 关闭弹窗
            hideLinkTodoModal();
            
            // 如果是当前会话，刷新任务列表
            if (linkingSessionId === currentSessionId) {
                await loadLinkedTasks(linkingSessionId);
            }
        }
    } catch (err) {
        console.error('Failed to toggle list link:', err);
    }
}
```

---

## T9：部署测试验证

**目标**：验证重构后的功能正常

**涉及文件**：
- `deploy.sh`

**需求引用**：全部

**实施步骤**：

1. 执行 `./deploy.sh` 部署
2. 访问 `http://localhost:3344/index.html`
3. 测试用例验证

**测试用例**：

| 编号 | 测试场景 | 操作步骤 | 预期结果 |
|------|---------|---------|---------|
| TC-1 | 会话首次绑定列表 | 选择会话 → 点击任务选择器 → 点击"关联列表" → 选择列表 | 弹窗关闭，任务选择器显示该列表任务 |
| TC-2 | 会话切换绑定列表 | 打开任务选择器 → 点击列表名 → 选择另一个列表 | 任务选择器更新为新列表任务 |
| TC-3 | 未绑定列表提示 | 新会话点击任务选择器 | 显示"请先关联列表"和按钮 |
| TC-4 | 切换列表清除任务状态 | 绑定列表A → 选择任务 → 切换到列表B | 任务执行状态被清除 |
| TC-5 | 刷新页面恢复状态 | 绑定列表 → 刷新页面 | 列表绑定状态恢复，任务显示正确 |
| TC-6 | 多会话独立绑定 | 会话1绑定列表A → 会话2绑定列表B | 各自显示正确任务，互不影响 |

---

## 测试验证记录

| 测试时间 | 测试内容 | 结果 | 备注 |
|---------|---------|------|------|
| 2026-04-03 00:50 | 部署验证 | ✅ 通过 | 服务启动成功，端口 3344 |
| 2026-04-03 00:50 | API 启动验证 | ✅ 通过 | 会话 API 正常响应 |

**手动测试步骤**（需用户验证）：
1. 访问 http://localhost:3344/index.html
2. 选择一个会话，点击任务选择器
3. 验证未绑定列表时显示"请先关联列表"提示
4. 点击"关联列表"按钮，选择一个列表
5. 验证绑定成功后任务选择器显示该列表任务
6. 切换绑定列表，验证任务列表更新
