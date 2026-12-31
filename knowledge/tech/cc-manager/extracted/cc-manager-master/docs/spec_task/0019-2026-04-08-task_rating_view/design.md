# CC Remote Control - 任务评价查看功能设计文档

## 设计目标

在现有任务列表基础上，为已完成任务添加"评价"按钮，点击后显示评价详情弹窗，使用 frontend-design skill 优化视觉效果。

---

## 技术架构

### 整体架构

```
┌─────────────────────────────────────────────────────────────────┐
│                         前端 (index.html)                        │
├─────────────────────────────────────────────────────────────────┤
│  任务列表组件                                                    │
│  ├── renderTaskSelector() - 扩展已完成任务渲染                   │
│  │   └── 添加"评价"按钮（仅 completed = 1 时显示）               │
│  └── 评价弹窗组件                                                │
│      ├── showRatingModal(taskId) - 显示评价弹窗                  │
│      ├── hideRatingModal() - 隐藏评价弹窗                        │
│      └── renderStars(rating) - 渲染星级评分                      │
├─────────────────────────────────────────────────────────────────┤
│  API 调用                                                        │
│  └── GET /api/task/:taskId/rating - 获取任务评价                 │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                      后端 (server.js)                            │
├─────────────────────────────────────────────────────────────────┤
│  现有 API（无需修改）                                            │
│  └── GET /api/task/:taskId/rating                               │
│      └── 返回: { success: true, rating: { id, task_id,          │
│            template_id, rating, feedback, created_at } | null } │
└─────────────────────────────────────────────────────────────────┘
```

---

## 前端组件设计

### 1. 任务列表评价按钮

**位置**: 在 `renderTaskSelector()` 函数的完整模式（非 simpleMode）中，为已完成任务添加评价按钮。

**修改点**: `public/index.html` 第 8735 行附近，任务项渲染逻辑。

```html
<!-- 已完成任务项结构 -->
<li class="todo-task-item completed" onclick="editTask('${task.id}')">
    <div class="task-checkbox checked" onclick="...">...</div>
    <div class="task-info" style="flex: 1;">
        <div class="task-header">
            <span class="task-title">${escapeHtml(task.title)}</span>
            <span class="task-template-badge">${escapeHtml(templateName)}</span>
            <!-- 新增：评价按钮（仅已完成任务显示） -->
            <button class="task-rating-btn" onclick="event.stopPropagation(); showRatingModal('${task.id}')" title="查看评价">
                <svg viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
                </svg>
            </button>
            <!-- 删除按钮 -->
            <button class="task-delete-btn" onclick="...">...</button>
        </div>
        <div class="task-meta">...</div>
    </div>
    <div class="task-move-actions">...</div>
</li>
```

### 2. 评价详情弹窗

**HTML 结构**:

```html
<!-- 任务评价详情弹窗 -->
<div class="modal-overlay" id="ratingModal" style="display: none;">
    <div class="modal rating-modal">
        <div class="modal-header">
            <span class="modal-title">任务评价</span>
            <button class="modal-close" onclick="hideRatingModal()">&times;</button>
        </div>
        <div class="modal-body">
            <!-- 任务信息 -->
            <div class="rating-task-info">
                <span class="rating-task-title" id="ratingTaskTitle">任务标题</span>
            </div>
            
            <!-- 评分展示 -->
            <div class="rating-display">
                <div class="rating-stars" id="ratingStars">
                    <!-- 星星由 JS 动态生成 -->
                </div>
                <div class="rating-level-text" id="ratingLevelText">评分等级</div>
            </div>
            
            <!-- 反馈内容 -->
            <div class="rating-feedback-section" id="ratingFeedbackSection">
                <div class="rating-feedback-label">反馈内容</div>
                <div class="rating-feedback-content" id="ratingFeedbackContent">用户反馈内容...</div>
            </div>
            
            <!-- 评价时间 -->
            <div class="rating-time" id="ratingTime">评价时间：2026-04-08 12:00:00</div>
            
            <!-- 无评价提示 -->
            <div class="rating-empty" id="ratingEmpty" style="display: none;">
                <div class="rating-empty-icon">📝</div>
                <div class="rating-empty-text">暂无评价</div>
                <div class="rating-empty-hint">任务完成后可提交评价</div>
            </div>
        </div>
    </div>
</div>
```

### 3. 样式设计

**评价按钮样式**:

```css
/* 任务评价按钮 */
.task-rating-btn {
    width: 28px;
    height: 28px;
    padding: 4px;
    border: none;
    background: transparent;
    border-radius: 6px;
    cursor: pointer;
    color: var(--text-muted);
    transition: all 0.2s ease;
    margin-left: 8px;
}

.task-rating-btn:hover {
    background: var(--warning-light);
    color: var(--warning);
}

.task-rating-btn svg {
    width: 16px;
    height: 16px;
}

/* 已评价状态 */
.task-rating-btn.has-rating {
    color: var(--warning);
}
```

**评价弹窗样式**:

```css
/* 评价弹窗 */
.rating-modal {
    max-width: 400px;
    width: 90%;
}

.rating-task-info {
    padding: 12px 16px;
    background: var(--bg-muted);
    border-radius: var(--radius-md);
    margin-bottom: 16px;
}

.rating-task-title {
    font-weight: 500;
    color: var(--text-primary);
}

.rating-display {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 20px 0;
    border-bottom: 1px solid var(--border-light);
}

.rating-stars {
    display: flex;
    gap: 8px;
    margin-bottom: 8px;
}

.rating-stars .star {
    width: 32px;
    height: 32px;
    color: var(--border-light);
    transition: all 0.2s ease;
}

.rating-stars .star.active {
    color: var(--warning);
    filter: drop-shadow(0 0 4px rgba(245, 158, 11, 0.3));
}

.rating-level-text {
    font-size: 0.9rem;
    color: var(--text-muted);
}

.rating-feedback-section {
    padding: 16px 0;
    border-bottom: 1px solid var(--border-light);
}

.rating-feedback-label {
    font-size: 0.75rem;
    color: var(--text-faint);
    margin-bottom: 8px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
}

.rating-feedback-content {
    font-size: 0.9rem;
    color: var(--text-primary);
    line-height: 1.6;
    white-space: pre-wrap;
}

.rating-time {
    font-size: 0.75rem;
    color: var(--text-faint);
    margin-top: 12px;
    text-align: right;
}

/* 无评价提示 */
.rating-empty {
    text-align: center;
    padding: 32px 0;
}

.rating-empty-icon {
    font-size: 48px;
    margin-bottom: 12px;
    opacity: 0.6;
}

.rating-empty-text {
    font-size: 1rem;
    color: var(--text-muted);
    margin-bottom: 4px;
}

.rating-empty-hint {
    font-size: 0.8rem;
    color: var(--text-faint);
}
```

---

## JavaScript 逻辑设计

### 1. 显示评价弹窗

```javascript
/**
 * 显示任务评价弹窗
 * @param {string} taskId - 任务 ID
 */
async function showRatingModal(taskId) {
    const modal = document.getElementById('ratingModal');
    const taskTitle = document.getElementById('ratingTaskTitle');
    const starsContainer = document.getElementById('ratingStars');
    const levelText = document.getElementById('ratingLevelText');
    const feedbackSection = document.getElementById('ratingFeedbackSection');
    const feedbackContent = document.getElementById('ratingFeedbackContent');
    const ratingTime = document.getElementById('ratingTime');
    const emptyState = document.getElementById('ratingEmpty');
    
    // 获取任务信息（从 linkedTasks 或 todoTasks）
    const task = findTaskById(taskId);
    if (task) {
        taskTitle.textContent = task.title;
    }
    
    // 显示弹窗
    modal.style.display = 'flex';
    
    try {
        // 调用 API 获取评价
        const response = await fetch(`${API_BASE}/api/task/${taskId}/rating`);
        const result = await response.json();
        
        if (result.success && result.rating) {
            // 有评价，显示评价内容
            const rating = result.rating;
            
            // 渲染星级
            renderStars(rating.rating);
            levelText.textContent = getRatingLevelText(rating.rating);
            
            // 显示反馈
            if (rating.feedback) {
                feedbackContent.textContent = rating.feedback;
                feedbackSection.style.display = 'block';
            } else {
                feedbackSection.style.display = 'none';
            }
            
            // 显示时间
            ratingTime.textContent = `评价时间：${formatDateTime(rating.created_at)}`;
            ratingTime.style.display = 'block';
            
            // 隐藏空状态
            emptyState.style.display = 'none';
        } else {
            // 无评价，显示空状态
            starsContainer.innerHTML = '';
            levelText.textContent = '';
            feedbackSection.style.display = 'none';
            ratingTime.style.display = 'none';
            emptyState.style.display = 'block';
        }
    } catch (err) {
        console.error('Failed to load rating:', err);
        Dialog.error('获取评价失败');
    }
}

/**
 * 渲染星级评分
 * @param {number} rating - 评分 1-5
 */
function renderStars(rating) {
    const container = document.getElementById('ratingStars');
    container.innerHTML = '';
    
    for (let i = 1; i <= 5; i++) {
        const star = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        star.setAttribute('viewBox', '0 0 24 24');
        star.setAttribute('fill', 'currentColor');
        star.classList.add('star');
        if (i <= rating) {
            star.classList.add('active');
        }
        star.innerHTML = '<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>';
        container.appendChild(star);
    }
}

/**
 * 获取评分等级文本
 * @param {number} rating - 评分 1-5
 * @returns {string} 评分等级文本
 */
function getRatingLevelText(rating) {
    const levels = {
        1: '非常不满意',
        2: '不满意',
        3: '一般',
        4: '满意',
        5: '非常满意'
    };
    return levels[rating] || '';
}
```

### 2. 隐藏评价弹窗

```javascript
/**
 * 隐藏任务评价弹窗
 */
function hideRatingModal() {
    document.getElementById('ratingModal').style.display = 'none';
}
```

---

## 实现优先级

### 第一阶段：评价按钮
1. 修改 `renderTaskSelector` 函数，为已完成任务添加评价按钮
2. 添加评价按钮样式

### 第二阶段：评价弹窗
3. 添加评价弹窗 HTML 结构
4. 添加评价弹窗样式
5. 实现 `showRatingModal` 函数
6. 实现 `hideRatingModal` 函数
7. 实现星级渲染函数

### 第三阶段：视觉优化
8. 使用 `/frontend-design` skill 优化评价按钮样式
9. 使用 `/frontend-design` skill 优化评价弹窗样式

---

## 文件变更清单

| 文件 | 变更类型 | 说明 |
|------|----------|------|
| public/index.html | 修改 | 添加评价按钮、弹窗 HTML、样式、JS 逻辑 |
| server.js | 无变更 | 复用现有 API |
