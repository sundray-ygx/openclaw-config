# CC Remote Control 设计文档

## 设计目标

为"新完成"的会话提供明显的视觉提示，并在用户查看后自动移除标记。

## 技术方案

### 1. 状态追踪设计

#### 1.1 数据结构

新增 `newlyCompletedSessions` Set 来追踪"新完成且未查看"的会话：

```javascript
// 新完成会话追踪（未查看的新 idle 会话）
const newlyCompletedSessions = new Set(JSON.parse(localStorage.getItem('newlyCompletedSessions') || '[]'));
```

#### 1.2 状态流转

```
active → idle（新完成）→ 加入 newlyCompletedSessions
用户点击查看 → 从 newlyCompletedSessions 移除
页面刷新 → 从 localStorage 恢复状态
```

### 2. 状态变更监听

#### 2.1 捕获 active → idle 转换

在现有的 `status_change` 事件处理中添加逻辑：

```javascript
case 'status_change':
    const prevStatus = sessions.find(s => s.id === data.sessionId)?.status;

    // 如果从 active 变为 idle，标记为新完成
    if (prevStatus === 'active' && data.status === 'idle') {
        newlyCompletedSessions.add(data.sessionId);
        persistNewlyCompleted();
    }

    // 追踪 idle 进入时间（已有逻辑）
    if (data.status === 'idle') {
        sessionIdleTimes.set(data.sessionId, Date.now());
    }
    updateSessionStatus(data.sessionId, data.status);
    break;
```

#### 2.2 持久化函数

```javascript
function persistNewlyCompleted() {
    localStorage.setItem('newlyCompletedSessions', JSON.stringify([...newlyCompletedSessions]));
}
```

### 3. 视觉样式设计

#### 3.1 CSS 样式

新增 `.newly-completed` 类：

```css
/* 新完成会话样式 */
.session-item.newly-completed {
    background: linear-gradient(90deg, rgba(34, 197, 94, 0.15) 0%, var(--bg-surface) 100%);
    border-left-color: var(--success);
    border-left-width: 4px;
    box-shadow: 0 0 12px rgba(34, 197, 94, 0.3);
    animation: newly-completed-pulse 2s ease-in-out infinite;
}

@keyframes newly-completed-pulse {
    0%, 100% {
        box-shadow: 0 0 8px rgba(34, 197, 94, 0.3);
    }
    50% {
        box-shadow: 0 0 16px rgba(34, 197, 94, 0.5);
    }
}

/* 状态点动画增强 */
.status-dot.newly-completed {
    animation: pulse-success 1.5s ease-in-out infinite;
}

@keyframes pulse-success {
    0%, 100% {
        transform: scale(1);
        opacity: 1;
    }
    50% {
        transform: scale(1.2);
        opacity: 0.8;
    }
}
```

#### 3.2 视觉效果说明

- **背景**：从左侧绿色渐变，明显但不刺眼
- **边框**：加粗的绿色左边框（4px）
- **阴影**：动态脉冲效果，持续吸引注意
- **状态点**：同步脉冲动画

### 4. 会话列表渲染

#### 4.1 添加样式类

修改 `renderSessions` 函数中的列表项生成逻辑：

```javascript
const isNewlyCompleted = newlyCompletedSessions.has(session.id);
return `
    <li class="session-item ${statusClass} ${session.id === currentSessionId ? 'active' : ''} ${isNewlyCompleted ? 'newly-completed' : ''}"
        data-session-id="${session.id}">
        <span class="status-dot ${statusClass} ${isNewlyCompleted ? 'newly-completed' : ''}"></span>
        ...
    </li>
`;
```

### 5. 查看后移除标记

#### 5.1 在 selectSession 函数中处理

```javascript
async function selectSession(sessionId) {
    currentSessionId = sessionId;

    // 移除"新完成"标记（用户已查看）
    if (newlyCompletedSessions.has(sessionId)) {
        newlyCompletedSessions.delete(sessionId);
        persistNewlyCompleted();
        renderSessions(); // 更新列表样式
    }

    // ... 现有逻辑
}
```

### 6. 与现有功能的兼容性

#### 6.1 与选中状态区分

- `.active` 类（选中状态）：蓝色背景，用于标识当前查看的会话
- `.newly-completed` 类（新完成状态）：绿色渐变背景，用于标识未查看的新完成会话
- 两者可以同时存在，但 `.active` 优先级更高

#### 6.2 CSS 优先级处理

```css
/* 选中状态的样式优先级最高 */
.session-item.active {
    background: #dbeafe;
    /* ... 其他样式 */
}

/* 新完成样式次之 */
.session-item.newly-completed {
    /* ... 新完成样式 */
}

/* 普通状态样式 */
.session-item.idle {
    border-left-color: var(--success);
}
```

#### 6.3 与专注模式兼容

专注模式过滤 `active` 状态的会话，不影响 `idle` 状态会话的显示。新完成标记与过滤逻辑互不干扰。

## 文件修改清单

| 文件 | 修改内容 |
|------|----------|
| public/index.html | 1. 新增 `newlyCompletedSessions` Set<br>2. 新增 `persistNewlyCompleted()` 函数<br>3. 修改 `status_change` 事件处理<br>4. 新增 `.newly-completed` CSS 样式<br>5. 修改 `renderSessions` 函数<br>6. 修改 `selectSession` 函数 |

## 实现优先级

1. **P0 - 核心功能**：状态追踪 + 样式展示 + 查看移除
2. **P1 - 增强体验**：动画效果 + localStorage 持久化
3. **P2 - 可选优化**：平滑过渡动画

## 测试要点

1. 会话从 active 变为 idle 时，列表项显示新完成样式
2. 点击新完成的会话后，样式消失
3. 页面刷新后，新完成标记保留
4. 与现有选中状态无冲突
5. 与专注模式无冲突
