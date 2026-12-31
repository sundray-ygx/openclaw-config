# 任务列表

**Feature**：任务名可点击编辑
**创建时间**：2026-04-01

---

## 任务进度

- [x] TASK-001：修改 HTML 结构，将任务名从按钮中分离 ✅ 2026-04-01
- [x] TASK-002：新增 CSS 样式，实现任务名可点击效果 ✅ 2026-04-01
- [x] TASK-003：新增 JavaScript 函数，处理任务名点击事件 ✅ 2026-04-01
- [x] TASK-004：修改相关函数，同步更新任务状态样式 ✅ 2026-04-01
- [x] TASK-005：测试验证功能完整性 ✅ 2026-04-01

---

## TASK-001：修改 HTML 结构，将任务名从按钮中分离

### 目标

将任务选择器中的任务名从按钮内部分离出来，使其可独立点击。

### 涉及文件

- `public/index.html`（约第 4033-4044 行）

### 实施步骤

1. 定位 `<div class="task-selector">` 区域
2. 将原有的 `<button class="task-selector-btn">` 拆分为两部分：
   - `<span class="task-name-wrapper">`：包含任务图标和任务名
   - `<button class="task-selector-dropdown-btn">`：仅包含下拉箭头图标
3. 为任务名包装器添加 `onclick="editCurrentTask(event)"` 事件
4. 为下拉按钮保留 `onclick="toggleTaskDropdown()"` 事件

### 代码修改

**修改前**：
```html
<div class="task-selector">
    <button class="task-selector-btn" id="taskSelectorBtn" onclick="toggleTaskDropdown()" title="选择任务">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/>
            <rect x="9" y="3" width="6" height="4" rx="1"/>
        </svg>
        <span class="task-name" id="currentTaskName">任务</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M6 9l6 6 6-6"/>
        </svg>
    </button>
</div>
```

**修改后**：
```html
<div class="task-selector">
    <span class="task-name-wrapper" id="taskNameWrapper" onclick="editCurrentTask(event)" title="点击编辑任务">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/>
            <rect x="9" y="3" width="6" height="4" rx="1"/>
        </svg>
        <span class="task-name" id="currentTaskName">任务</span>
    </span>
    <button class="task-selector-dropdown-btn" id="taskSelectorBtn" onclick="toggleTaskDropdown()" title="选择任务">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M6 9l6 6 6-6"/>
        </svg>
    </button>
</div>
```

---

## TASK-002：新增 CSS 样式，实现任务名可点击效果

### 目标

为新拆分的任务名区域和下拉按钮添加样式，实现：
- 有任务时任务名可点击，显示 hover 效果
- 无任务时任务名不可点击
- 下拉按钮保持原有交互

### 涉及文件

- `public/index.html`（`<style>` 标签内）

### 实施步骤

1. 在 CSS 区域找到 `.task-selector-btn` 相关样式
2. 新增 `.task-name-wrapper` 样式
3. 新增 `.task-selector-dropdown-btn` 样式
4. 调整 `.task-selector` 布局样式

### 新增样式

```css
/* 任务名包装器 */
.task-name-wrapper {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    cursor: default;
    border-radius: 6px 0 0 6px;
    transition: background 0.2s;
    font-size: 0.85rem;
    color: var(--text-secondary);
}

.task-name-wrapper.has-task {
    cursor: pointer;
}

.task-name-wrapper.has-task:hover {
    background: var(--bg-hover);
}

.task-name-wrapper.has-task:hover .task-name {
    text-decoration: underline;
    color: var(--text-primary);
}

/* 下拉按钮 */
.task-selector-dropdown-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 6px 8px;
    background: transparent;
    border: none;
    color: var(--text-secondary);
    cursor: pointer;
    border-radius: 0 6px 6px 0;
    transition: background 0.2s;
}

.task-selector-dropdown-btn:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
}

/* 调整 task-selector 布局 */
.task-selector {
    display: flex;
    align-items: center;
    background: var(--bg-elevated);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    overflow: hidden;
}
```

---

## TASK-003：新增 JavaScript 函数，处理任务名点击事件

### 目标

新增点击任务名打开编辑弹窗的功能。

### 涉及文件

- `public/index.html`（`<script>` 标签内）

### 实施步骤

1. 新增 `editCurrentTask(event)` 函数
2. 新增 `editTaskInSession(taskId)` 辅助函数
3. 确保正确获取任务所属列表 ID

### 新增代码

```javascript
// 点击任务名编辑当前任务
function editCurrentTask(event) {
    event.stopPropagation(); // 阻止事件冒泡
    
    if (!currentExecutingTask) {
        return; // 没有选中任务，不响应
    }
    
    // 调用编辑任务函数
    editTaskInSession(currentExecutingTask.id);
}

// 编辑会话中的任务
async function editTaskInSession(taskId) {
    // 获取任务所属列表 ID
    const listId = currentExecutingTask.list_id;
    if (!listId) {
        console.warn('[editTaskInSession] No list_id for task:', taskId);
        return;
    }
    
    // 设置当前列表上下文（editTask 函数依赖此变量）
    currentListId = listId;
    
    // 调用现有的 editTask 函数
    await editTask(taskId);
}
```

---

## TASK-004：修改相关函数，同步更新任务状态样式

### 目标

在选择任务或更新任务状态时，同步更新任务名包装器的 `has-task` 类。

### 涉及文件

- `public/index.html`

### 实施步骤

1. 找到 `selectTask()` 函数（约第 8473 行附近）
2. 找到 `updateStepProgress()` 函数
3. 找到清空任务状态的代码（约第 6004 行附近）
4. 在这些位置添加/修改更新 `has-task` 类的逻辑

### 修改点

**1. selectTask() 函数末尾添加：**
```javascript
// 更新任务名包装器的 has-task 类
const taskNameWrapper = document.getElementById('taskNameWrapper');
if (taskNameWrapper) {
    taskNameWrapper.classList.add('has-task');
}
```

**2. 清空任务状态时（约第 6004 行）添加：**
```javascript
// 清空任务执行状态
currentExecutingTask = null;
currentStepIndex = 0;

// 移除 has-task 类
const taskNameWrapper = document.getElementById('taskNameWrapper');
if (taskNameWrapper) {
    taskNameWrapper.classList.remove('has-task');
}
```

**3. restoreSessionTaskState() 函数中添加：**
在恢复任务状态后，根据 `currentExecutingTask` 是否存在来设置 `has-task` 类。

---

## TASK-005：测试验证功能完整性

### 目标

验证所有功能正常工作。

### 测试用例

| 序号 | 测试场景 | 预期结果 |
|------|----------|----------|
| 1 | 启动服务，访问页面 | 任务选择器正常显示，无任务时任务名不可点击 |
| 2 | 创建任务并选中 | 任务名显示任务标题，hover 显示下划线，cursor 为 pointer |
| 3 | 点击任务名 | 打开任务编辑弹窗，显示当前任务信息 |
| 4 | 修改任务标题并保存 | 弹窗关闭，任务名更新为新标题 |
| 5 | 点击下拉箭头 | 展开/收起任务选择列表 |
| 6 | 取消任务选择 | 任务名恢复为"选择任务"，不可点击状态 |

### 验证步骤

1. 执行 `./deploy.sh` 部署服务
2. 浏览器访问 `https://localhost:3344/index.html`
3. 创建一个会话
4. 创建一个待办列表和任务
5. 在会话终端选择该任务
6. 点击任务名，验证编辑弹窗是否打开
7. 点击下拉箭头，验证任务选择列表是否正常展开
