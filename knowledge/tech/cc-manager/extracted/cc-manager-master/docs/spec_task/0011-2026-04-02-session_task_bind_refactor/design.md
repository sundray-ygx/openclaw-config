# 会话任务绑定重构 设计文档

## 概述

### 设计目标

将分散的会话-任务绑定逻辑统一到 `todo_tasks` 表中，通过 `bound_session_id` 字段存储绑定关系，简化查询和状态管理。

### 关键决策

| 决策项 | 选择 | 理由 |
|--------|------|------|
| 绑定存储位置 | `todo_tasks.bound_session_id` | 单表查询，无 JOIN |
| session_todos 处理 | 完全删除 | 冗余，不再需要 |
| API 兼容性 | 保持 URL 不变，修改实现 | 最小化前端改动 |
| 查询方式 | 用会话ID查任务表 | 直接高效 |

---

## 数据库设计

### todo_tasks 表修改

**新增字段**：

```sql
-- [REQ-000] 添加绑定会话ID字段
ALTER TABLE todo_tasks ADD COLUMN bound_session_id TEXT DEFAULT NULL;
```

**字段说明**：

| 字段 | 类型 | 说明 |
|------|------|------|
| bound_session_id | TEXT | 绑定的会话ID，NULL 表示未绑定 |

### session_todos 表删除

```sql
-- [REQ-005] 删除冗余的 session_todos 表
DROP TABLE IF EXISTS session_todos;
```

---

## 后端设计

### 新增数据库方法

#### getBoundTask(sessionId)

**功能**：获取会话绑定的任务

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
    
    if (result.length === 0) return null;
    
    const columns = result[0].columns;
    const row = result[0].values[0];
    const task = {};
    columns.forEach((col, i) => task[col] = row[i]);
    
    // 添加步骤信息
    task.steps = this.getSteps(task.id);
    
    return task;
}
```

#### bindTask(sessionId, taskId)

**功能**：绑定任务到会话

```javascript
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
}
```

#### unbindTask(sessionId, taskId)

**功能**：解绑任务

```javascript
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
}
```

### 删除的数据库方法

以下方法将被删除：

| 方法名 | 原用途 | 删除理由 |
|--------|--------|----------|
| `getSessionTodos(sessionId)` | 获取会话关联的任务 | 被 `getBoundTask` 替代 |
| `linkTaskToSession(sessionId, taskId, listId)` | 关联任务到会话 | 被 `bindTask` 替代 |
| `unlinkTaskFromSession(sessionId, taskId)` | 取消关联 | 被 `unbindTask` 替代 |

### 修改的数据库方法

#### getSessionListTasks(sessionId)

**修改前**：JOIN session_todos 判断绑定状态

**修改后**：直接使用 `bound_session_id` 字段

```javascript
// [REQ-006] 获取会话关联列表下的所有任务（用于任务选择器）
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
}
```

### API 路由修改

#### 新增路由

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
    todoDb.unbindTask(req.params.sessionId, taskId);
    res.json({ success: true });
});
```

#### 删除路由

```javascript
// 以下路由将被删除
app.get('/api/sessions/:sessionId/todos', ...);           // 删除
app.post('/api/sessions/:sessionId/todos', ...);          // 删除
app.delete('/api/sessions/:sessionId/todos/:taskId', ...); // 删除
```

#### 修改路由

**步骤更新 API**（移除 session_todos 逻辑）：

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

## 前端设计

### 新增函数

#### getBoundTask(sessionId)

**功能**：获取会话绑定的任务

```javascript
// [REQ-004] 获取会话绑定的任务
async function getBoundTask(sessionId) {
    if (!sessionId) return null;
    
    try {
        const response = await fetch(`${API_BASE}/api/sessions/${sessionId}/bound-task`);
        const result = await response.json();
        
        if (result.success && result.task) {
            return result.task;
        }
        return null;
    } catch (err) {
        console.error('[getBoundTask] Failed:', err);
        return null;
    }
}
```

### 修改函数

#### loadLinkedTasks(sessionId)

**修改前**：调用 `/api/sessions/:sessionId/list-tasks` 获取所有任务，从中判断绑定状态

**修改后**：调用 `/api/sessions/:sessionId/bound-task` 获取绑定的任务

```javascript
// [REQ-004] 加载会话绑定的任务
async function loadLinkedTasks(sessionId) {
    if (!sessionId) return;
    
    try {
        // 获取绑定的任务
        const task = await getBoundTask(sessionId);
        
        // 同时获取任务列表（用于任务选择器）
        const listResponse = await fetch(`${API_BASE}/api/sessions/${sessionId}/list-tasks`);
        const listResult = await listResponse.json();
        linkedTasks = listResult.success ? (listResult.tasks || []) : [];
        
        // 恢复任务执行状态
        if (task && task.current_step > 0 && !task.completed) {
            currentExecutingTask = task;
            currentStepIndex = task.current_step - 1;
            sessionExecutingTask.set(sessionId, {
                task: task,
                stepIndex: currentStepIndex
            });
        } else {
            currentExecutingTask = null;
            currentStepIndex = 0;
        }
        
        // 更新 UI
        const taskNameEl = document.getElementById('currentTaskName');
        if (taskNameEl) {
            taskNameEl.textContent = currentExecutingTask ? currentExecutingTask.title : '选择任务';
        }
        
        renderTaskDropdown();
    } catch (err) {
        console.error('[loadLinkedTasks] Failed:', err);
    }
}
```

#### selectTask(taskId)

**修改前**：调用 `POST /api/sessions/:sessionId/todos` 绑定

**修改后**：调用 `POST /api/sessions/:sessionId/bind-task` 绑定

```javascript
// [REQ-003] 选择任务（绑定）
async function selectTask(taskId) {
    const task = linkedTasks.find(t => t.id === taskId);
    if (!task) return;
    
    closeTaskDropdown();
    
    // 检查任务是否已被其他会话绑定
    if (task.bound_to_other_session) {
        Dialog.warning(`该任务已被其他会话绑定`);
        return;
    }
    
    // 绑定任务
    try {
        const response = await fetch(`${API_BASE}/api/sessions/${currentSessionId}/bind-task`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ taskId: task.id })
        });
        const result = await response.json();
        
        if (!result.success) {
            if (result.error === 'task_already_bound') {
                Dialog.warning(`该任务已被其他会话绑定`);
                return;
            }
        }
    } catch (err) {
        console.error('[selectTask] Failed to bind task:', err);
        return;
    }
    
    // 更新本地状态
    currentExecutingTask = task;
    currentStepIndex = task.current_step || 0;
    
    // ... 后续 UI 更新逻辑保持不变
}
```

#### unbindCurrentTask()

**修改前**：调用 `DELETE /api/sessions/:sessionId/todos/:taskId`

**修改后**：调用 `DELETE /api/sessions/:sessionId/unbind-task`

```javascript
// [REQ-003] 解绑当前任务
async function unbindCurrentTask(event) {
    event.stopPropagation();
    
    if (!currentExecutingTask) return;
    
    const taskId = currentExecutingTask.id;
    
    // 调用解绑 API
    try {
        await fetch(`${API_BASE}/api/sessions/${currentSessionId}/unbind-task`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ taskId })
        });
    } catch (err) {
        console.error('[unbindCurrentTask] Failed:', err);
    }
    
    // 清空本地状态
    currentExecutingTask = null;
    currentStepIndex = 0;
    sessionExecutingTask.delete(currentSessionId);
    
    // ... 后续 UI 更新逻辑保持不变
}
```

---

## 迁移影响分析

### 后端文件

| 文件 | 修改内容 |
|------|----------|
| server.js | 删除 session_todos 表创建、删除相关函数、修改/新增 API |

### 前端文件

| 文件 | 修改内容 |
|------|----------|
| public/index.html | 修改 loadLinkedTasks、selectTask、unbindCurrentTask 等函数 |

### 数据影响

- **无需迁移**：项目未正式使用，直接删除旧表即可
- **数据库重建**：首次启动时自动创建新字段

---

## 测试要点

1. **绑定功能**
   - 绑定任务后，`bound_session_id` 正确写入
   - 任务只能被一个会话绑定
   - 已绑定任务无法被其他会话绑定

2. **解绑功能**
   - 解绑后，`bound_session_id` 置为 NULL
   - `current_step` 保持不变

3. **查询功能**
   - `/bound-task` 返回正确的绑定任务
   - `/list-tasks` 返回的任务包含正确的绑定状态

4. **前端恢复**
   - 刷新页面后，任务执行状态正确恢复
   - 切换会话后，显示正确的绑定任务
