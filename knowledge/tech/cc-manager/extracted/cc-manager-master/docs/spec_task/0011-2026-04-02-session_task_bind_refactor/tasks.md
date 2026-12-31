# 会话任务绑定重构 任务列表

## 任务概览

| ID | 任务 | 状态 | 依赖 |
|----|------|------|------|
| T1 | 数据库表结构修改 | ✅ | - |
| T2 | 删除 session_todos 相关数据库方法 | ✅ | T1 |
| T3 | 新增绑定相关数据库方法 | ✅ | T1 |
| T4 | 修改 getSessionListTasks 方法 | ✅ | T1 |
| T5 | 删除旧 API 路由 | ✅ | T2 |
| T6 | 新增绑定/解绑 API 路由 | ✅ | T3 |
| T7 | 修改步骤更新 API | ✅ | T1 |
| T8 | 前端：修改 loadLinkedTasks | ✅ | T6 |
| T9 | 前端：修改 selectTask | ✅ | T6 |
| T10 | 前端：修改 unbindCurrentTask | ✅ | T6 |
| T11 | 前端：修改 loadAllSessionTaskStatus | ✅ | T6 |
| T12 | 部署测试 | ✅ | T8-T11 |

---

## T1：数据库表结构修改

**目标**：修改 todo_tasks 表结构，添加绑定字段

**涉及文件**：
- `server.js`（数据库初始化部分）

**需求引用**：REQ-000

**实施步骤**：

1. 找到 `todo_tasks` 表的 CREATE TABLE 语句（约第 160 行）
2. 在表定义中添加 `bound_session_id TEXT DEFAULT NULL` 字段
3. 删除 `session_todos` 表的 CREATE TABLE 语句（约第 207-217 行）
4. 删除 `session_todos` 的 ALTER TABLE 语句（约第 219-224 行）

**代码示例**：

```javascript
// 修改后的 todo_tasks 表定义
db.run(`
    CREATE TABLE IF NOT EXISTS todo_tasks (
        id TEXT PRIMARY KEY,
        list_id TEXT NOT NULL,
        title TEXT NOT NULL,
        type TEXT DEFAULT 'default',
        type_params TEXT,
        note TEXT,
        is_simple INTEGER DEFAULT 1,
        template_id TEXT,
        current_step INTEGER DEFAULT 0,
        completed INTEGER DEFAULT 0,
        'order' INTEGER DEFAULT 0,
        bound_session_id TEXT DEFAULT NULL,  -- [REQ-000] 新增：绑定的会话ID
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (list_id) REFERENCES todo_lists(id) ON DELETE CASCADE
    )
`);

// 删除以下代码
// db.run(`CREATE TABLE IF NOT EXISTS session_todos ...`);
// db.run("ALTER TABLE session_todos ADD COLUMN current_step ...");
```

---

## T2：删除 session_todos 相关数据库方法

**目标**：移除所有操作 session_todos 表的函数

**涉及文件**：
- `server.js`（TodoDB 对象方法）

**需求引用**：REQ-005

**实施步骤**：

1. 定位并删除 `getSessionTodos` 方法（约第 560 行）
2. 定位并删除 `linkTaskToSession` 方法（约第 578 行）
3. 定位并删除 `unlinkTaskFromSession` 方法（约第 603 行）

**删除代码位置**：
```javascript
// 删除以下方法
getSessionTodos(sessionId) { ... }      // ~第 560-575 行
linkTaskToSession(sessionId, taskId, listId) { ... }  // ~第 578-600 行
unlinkTaskFromSession(sessionId, taskId) { ... }  // ~第 603-606 行
```

---

## T3：新增绑定相关数据库方法

**目标**：添加新的绑定管理方法

**涉及文件**：
- `server.js`（TodoDB 对象方法）

**需求引用**：REQ-002, REQ-003

**实施步骤**：

1. 在 TodoDB 对象中添加 `getBoundTask` 方法
2. 添加 `bindTask` 方法
3. 添加 `unbindTask` 方法

**代码示例**：

```javascript
// [REQ-002] 获取会话绑定的任务
getBoundTask(sessionId) {
    const result = this.db.exec(`
        SELECT t.*, l.name as list_name
        FROM todo_tasks t
        LEFT JOIN todo_lists l ON t.list_id = l.id
        WHERE t.bound_session_id = ?
        LIMIT 1
    `, [sessionId]);

    if (result.length === 0 || result[0].values.length === 0) return null;

    const columns = result[0].columns;
    const row = result[0].values[0];
    const task = {};
    columns.forEach((col, i) => task[col] = row[i]);

    // 添加步骤信息
    task.steps = this.getSteps(task.id);

    return task;
},

// [REQ-003] 绑定任务到会话
bindTask(sessionId, taskId) {
    // 检查任务是否已被其他会话绑定
    const existing = this.db.exec(
        "SELECT bound_session_id FROM todo_tasks WHERE id = ?",
        [taskId]
    );

    if (existing.length > 0 && existing[0].values.length > 0) {
        const boundSessionId = existing[0].values[0][0];
        if (boundSessionId && boundSessionId !== sessionId) {
            return { error: 'task_already_bound', boundSessionId };
        }
    }

    // 更新绑定关系
    this.db.run(
        "UPDATE todo_tasks SET bound_session_id = ? WHERE id = ?",
        [sessionId, taskId]
    );
    this.save();

    return { success: true };
},

// [REQ-003] 解绑任务
unbindTask(sessionId, taskId) {
    // 验证任务确实绑定到该会话
    const existing = this.db.exec(
        "SELECT bound_session_id FROM todo_tasks WHERE id = ?",
        [taskId]
    );

    if (existing.length > 0 && existing[0].values.length > 0) {
        const boundSessionId = existing[0].values[0][0];
        if (boundSessionId === sessionId) {
            this.db.run(
                "UPDATE todo_tasks SET bound_session_id = NULL WHERE id = ?",
                [taskId]
            );
            this.save();
        }
    }

    return { success: true };
},
```

---

## T4：修改 getSessionListTasks 方法

**目标**：简化查询逻辑，使用 bound_session_id 字段

**涉及文件**：
- `server.js`（TodoDB.getSessionListTasks 方法，约第 647 行）

**需求引用**：REQ-006

**实施步骤**：

1. 找到 `getSessionListTasks` 方法
2. 重写 SQL 查询，移除 session_todos JOIN
3. 使用 `bound_session_id` 字段判断绑定状态

**代码示例**：

```javascript
// [REQ-006] 获取会话关联列表下的所有任务
getSessionListTasks(sessionId) {
    const result = this.db.exec(`
        SELECT t.*, l.name as list_name,
            CASE WHEN t.bound_session_id = ? THEN 1 ELSE 0 END as is_bound_to_me,
            CASE WHEN t.bound_session_id IS NOT NULL AND t.bound_session_id != ? THEN 1 ELSE 0 END as bound_to_other_session,
            t.bound_session_id
        FROM todo_tasks t
        JOIN session_lists sl ON t.list_id = sl.list_id
        JOIN todo_lists l ON t.list_id = l.id
        WHERE sl.session_id = ?
        ORDER BY t.completed, t.'order', t.created_at
    `, [sessionId, sessionId, sessionId]);

    if (result.length === 0) return [];

    const columns = result[0].columns;
    return result[0].values.map(row => {
        const obj = {};
        columns.forEach((col, i) => obj[col] = row[i]);
        return obj;
    });
},
```

---

## T5：删除旧 API 路由

**目标**：删除操作 session_todos 的 API 路由

**涉及文件**：
- `server.js`（API 路由部分）

**需求引用**：REQ-005

**实施步骤**：

1. 找到并删除 `GET /api/sessions/:sessionId/todos` 路由（约第 2075-2085 行）
2. 找到并删除 `POST /api/sessions/:sessionId/todos` 路由（约第 2088-2107 行）
3. 找到并删除 `DELETE /api/sessions/:sessionId/todos/:taskId` 路由（约第 2110-2116 行）

---

## T6：新增绑定/解绑 API 路由

**目标**：添加新的 API 路由

**涉及文件**：
- `server.js`（API 路由部分）

**需求引用**：REQ-002, REQ-003

**实施步骤**：

1. 添加 `GET /api/sessions/:sessionId/bound-task` 路由
2. 添加 `POST /api/sessions/:sessionId/bind-task` 路由
3. 添加 `DELETE /api/sessions/:sessionId/unbind-task` 路由

**代码示例**：

```javascript
// [REQ-002] 获取会话绑定的任务
app.get('/api/sessions/:sessionId/bound-task', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const task = todoDb.getBoundTask(req.params.sessionId);
    res.json({ success: true, task });
});

// [REQ-003] 绑定任务到会话
app.post('/api/sessions/:sessionId/bind-task', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { taskId } = req.body;
    if (!taskId) {
        return res.status(400).json({ error: 'taskId is required' });
    }

    const result = todoDb.bindTask(req.params.sessionId, taskId);
    if (result.error === 'task_already_bound') {
        return res.status(409).json({
            success: false,
            error: 'task_already_bound',
            message: '该任务已被其他会话绑定'
        });
    }
    res.json({ success: true });
});

// [REQ-003] 解绑任务
app.delete('/api/sessions/:sessionId/unbind-task', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { taskId } = req.body;
    if (!taskId) {
        return res.status(400).json({ error: 'taskId is required' });
    }
    todoDb.unbindTask(req.params.sessionId, taskId);
    res.json({ success: true });
});
```

---

## T7：修改步骤更新 API

**目标**：简化步骤更新逻辑，移除 session_todos 操作

**涉及文件**：
- `server.js`（PUT /api/todo/tasks/:id/step 路由，约第 1844 行）

**需求引用**：REQ-001

**实施步骤**：

1. 找到 `PUT /api/todo/tasks/:id/step` 路由
2. 移除 session_todos 相关的更新逻辑
3. 只保留 todo_tasks 的更新

**代码示例**：

```javascript
// [REQ-001] 更新任务当前步骤（简化版）
app.put('/api/todo/tasks/:id/step', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { currentStep } = req.body;
    if (typeof currentStep !== 'number') {
        return res.status(400).json({ error: 'currentStep must be a number' });
    }

    // 直接更新 todo_tasks.current_step
    todoDb.db.run(
        "UPDATE todo_tasks SET current_step = ? WHERE id = ?",
        [currentStep, req.params.id]
    );
    todoDb.save();

    res.json({ success: true });
});
```

---

## T8：前端修改 loadLinkedTasks

**目标**：修改任务加载逻辑，使用新的 API

**涉及文件**：
- `public/index.html`（loadLinkedTasks 函数，约第 8785 行）

**需求引用**：REQ-004

**实施步骤**：

1. 找到 `loadLinkedTasks` 函数
2. 修改为调用 `/api/sessions/:sessionId/bound-task` 获取绑定任务
3. 保留 `/api/sessions/:sessionId/list-tasks` 获取任务列表

**代码示例**：

```javascript
// [REQ-004] 加载会话绑定的任务
async function loadLinkedTasks(sessionId) {
    console.log('[loadLinkedTasks] called with sessionId:', sessionId);
    if (!sessionId) return;

    try {
        // [REQ-004] 获取绑定的任务
        const boundResponse = await fetch(`${API_BASE}/api/sessions/${sessionId}/bound-task`);
        const boundResult = await boundResponse.json();

        // 获取任务列表（用于任务选择器）
        const listResponse = await fetch(`${API_BASE}/api/sessions/${sessionId}/list-tasks`);
        const listResult = await listResponse.json();
        linkedTasks = listResult.success ? (listResult.tasks || []) : [];

        // 恢复任务执行状态
        if (boundResult.success && boundResult.task) {
            const task = boundResult.task;
            const steps = task.steps || [];
            const currentStep = task.current_step || 0;
            const isCompleted = task.completed || (steps.length > 0 && steps.every(s => s.completed));

            if (currentStep > 0 && !isCompleted && steps.length > 0) {
                currentExecutingTask = task;
                currentStepIndex = currentStep - 1;
                sessionExecutingTask.set(sessionId, {
                    task: task,
                    stepIndex: currentStepIndex
                });
                updateSessionTaskStatus(sessionId, {
                    taskId: task.id,
                    title: task.title,
                    current: currentStepIndex + 1,
                    total: steps.length
                });
            } else {
                currentExecutingTask = null;
                currentStepIndex = 0;
            }
        } else {
            currentExecutingTask = null;
            currentStepIndex = 0;
            sessionExecutingTask.delete(sessionId);
        }

        // 更新 UI
        const taskNameEl = document.getElementById('currentTaskName');
        if (taskNameEl) {
            taskNameEl.textContent = currentExecutingTask ? currentExecutingTask.title : '选择任务';
        }

        updateTopbarTaskInfo();
        renderTaskDropdown();
    } catch (err) {
        console.error('[loadLinkedTasks] Failed:', err);
    }
}
```

---

## T9：前端修改 selectTask

**目标**：修改任务绑定逻辑

**涉及文件**：
- `public/index.html`（selectTask 函数，约第 9128 行）

**需求引用**：REQ-003

**实施步骤**：

1. 找到 `selectTask` 函数
2. 修改绑定 API 调用为 `POST /api/sessions/:sessionId/bind-task`

**代码修改点**：

```javascript
// 修改绑定 API 调用
// 原代码：
// const response = await fetch(`${API_BASE}/api/sessions/${currentSessionId}/todos`, {

// 新代码：
const response = await fetch(`${API_BASE}/api/sessions/${currentSessionId}/bind-task`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ taskId: task.id })
});
```

---

## T10：前端修改 unbindCurrentTask

**目标**：修改任务解绑逻辑

**涉及文件**：
- `public/index.html`（unbindCurrentTask 函数，约第 8394 行）

**需求引用**：REQ-003

**实施步骤**：

1. 找到 `unbindCurrentTask` 函数
2. 修改解绑 API 调用为 `DELETE /api/sessions/:sessionId/unbind-task`

**代码修改点**：

```javascript
// 修改解绑 API 调用
// 原代码：
// const response = await fetch(`${API_BASE}/api/sessions/${currentSessionId}/todos/${taskId}`, {

// 新代码：
const response = await fetch(`${API_BASE}/api/sessions/${currentSessionId}/unbind-task`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ taskId })
});
```

---

## T11：前端修改 loadAllSessionTaskStatus

**目标**：修改会话任务状态加载逻辑

**涉及文件**：
- `public/index.html`（loadAllSessionTaskStatus 函数，约第 5937 行）

**需求引用**：REQ-004

**实施步骤**：

1. 找到 `loadAllSessionTaskStatus` 函数
2. 修改为使用新的 `bound-task` API

**代码示例**：

```javascript
// [REQ-004] 加载所有会话的任务状态
async function loadAllSessionTaskStatus() {
    const sessionsToLoad = allSessions || [];

    const promises = sessionsToLoad.map(async (session) => {
        try {
            const response = await fetch(`${API_BASE}/api/sessions/${session.id}/bound-task`);
            const result = await response.json();

            if (result.success && result.task) {
                const task = result.task;
                const steps = task.steps || [];
                const currentStep = task.current_step || 0;
                const isCompleted = task.completed || (steps.length > 0 && steps.every(s => s.completed));

                if (currentStep > 0 && !isCompleted && steps.length > 0) {
                    sessionTaskStatus.set(session.id, {
                        taskId: task.id,
                        title: task.title,
                        current: currentStep,
                        total: steps.length
                    });
                }
            }
        } catch (err) {
            console.error('[loadAllSessionTaskStatus] Failed for session:', session.id, err);
        }
    });

    await Promise.all(promises);
}
```

---

## T12：部署测试

**目标**：验证重构后的功能正常

**涉及文件**：
- `deploy.sh`

**需求引用**：全部

**实施步骤**：

1. 执行 `./deploy.sh` 部署
2. 访问 `http://localhost:3344/index.html`
3. 测试任务绑定功能
4. 测试任务解绑功能
5. 测试刷新页面后状态恢复
6. 测试多会话场景下的绑定互斥

---

## 测试用例

| 测试场景 | 预期结果 |
|----------|----------|
| 创建任务并绑定 | bound_session_id 正确写入 |
| 同一任务被另一会话绑定 | 返回 409 错误 |
| 解绑任务 | bound_session_id 置为 NULL |
| 刷新页面 | 任务执行状态正确恢复 |
| 切换会话 | 显示正确的绑定任务 |
