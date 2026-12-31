# CC Remote Control 设计文档

**需求编号**：REQ-000 任务名可点击编辑

---

## 设计目标

在会话终端标题栏的任务选择器区域，让任务名（`currentTaskName`）可单独点击，点击后打开任务编辑弹窗。

---

## 现有结构分析

### 当前 HTML 结构（约第 4033-4044 行）

```html
<div class="task-selector">
    <button class="task-selector-btn" id="taskSelectorBtn" onclick="toggleTaskDropdown()" title="选择任务">
        <svg>...</svg>  <!-- 任务图标 -->
        <span class="task-name" id="currentTaskName">任务</span>
        <svg>...</svg>  <!-- 下拉箭头 -->
    </button>
</div>
```

### 问题

- 任务名在按钮内部，点击会触发 `toggleTaskDropdown()`
- 无法单独点击任务名

---

## 设计方案

### 方案：将任务名从按钮中分离

将任务名从按钮中独立出来，使其可单独点击。

### 新 HTML 结构

```html
<div class="task-selector">
    <span class="task-name-wrapper" id="taskNameWrapper" onclick="editCurrentTask(event)" title="点击编辑任务">
        <svg>...</svg>  <!-- 任务图标 -->
        <span class="task-name" id="currentTaskName">任务</span>
    </span>
    <button class="task-selector-dropdown-btn" id="taskSelectorBtn" onclick="toggleTaskDropdown()" title="选择任务">
        <svg>...</svg>  <!-- 下拉箭头 -->
    </button>
</div>
```

### CSS 样式

```css
/* 任务名包装器 */
.task-name-wrapper {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    cursor: default;
    border-radius: 6px;
    transition: background 0.2s;
}

.task-name-wrapper.has-task {
    cursor: pointer;
}

.task-name-wrapper.has-task:hover {
    background: var(--bg-hover);
}

.task-name-wrapper.has-task:hover .task-name {
    text-decoration: underline;
}

/* 下拉按钮 */
.task-selector-dropdown-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 6px;
    background: transparent;
    border: none;
    color: var(--text-secondary);
    cursor: pointer;
    border-radius: 6px;
    transition: background 0.2s;
}

.task-selector-dropdown-btn:hover {
    background: var(--bg-hover);
}
```

### JavaScript 逻辑

```javascript
// 点击任务名编辑当前任务
function editCurrentTask(event) {
    event.stopPropagation(); // 阻止事件冒泡
    
    if (!currentExecutingTask) {
        return; // 没有选中任务，不响应
    }
    
    // 调用现有的编辑任务函数
    editTaskInSession(currentExecutingTask.id);
}

// 编辑会话中的任务（适配当前任务的 list_id）
async function editTaskInSession(taskId) {
    // 获取任务所属列表 ID
    const listId = currentExecutingTask.list_id;
    if (!listId) return;
    
    // 设置当前列表上下文
    currentListId = listId;
    
    // 调用现有的 editTask 函数
    await editTask(taskId);
}
```

---

## 实施要点

### 1. HTML 修改

- 将 `task-selector` 内的按钮拆分为两部分：任务名区域 + 下拉按钮
- 任务名区域使用 `<span>` 而非 `<button>`

### 2. CSS 新增

- 新增 `.task-name-wrapper` 样式
- 新增 `.task-selector-dropdown-btn` 样式
- 新增 `.has-task` 状态类，用于区分有无任务时的交互状态

### 3. JavaScript 新增

- 新增 `editCurrentTask(event)` 函数
- 新增 `editTaskInSession(taskId)` 辅助函数
- 修改 `selectTask()` 和 `updateStepProgress()` 函数，在更新任务名时同步更新 `has-task` 类

---

## 涉及文件

| 文件 | 修改内容 |
|------|----------|
| `public/index.html` | HTML 结构调整、CSS 样式新增、JS 函数新增 |

---

## 测试要点

1. **有任务时**：点击任务名应打开编辑弹窗
2. **无任务时**：点击"选择任务"不应有任何响应
3. **下拉按钮**：点击下拉箭头应正常展开/收起任务选择列表
4. **样式验证**：有任务时 hover 应显示下划线和背景变化
