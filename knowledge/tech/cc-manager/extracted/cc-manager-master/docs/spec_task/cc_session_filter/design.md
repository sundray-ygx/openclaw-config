# CC Session Filter 设计文档

## 设计目标

在会话列表区域实现"专注模式"功能，过滤 active 状态的会话，并按 idle 进入时间排序显示。

---

## 前端设计

### 1. UI 组件

#### 专注模式开关

**位置**：会话列表标题栏右侧（session-list-header）

**样式**：
- 使用 toggle switch 或 icon button
- 开启状态：显示高亮图标（如 🔕 或 "专注中"）
- 关闭状态：显示普通图标（如 🔔 或 "全部显示"）

```
[会话列表]          [🔔] 专注模式：关
```

### 2. 状态管理

#### 新增状态变量

```javascript
// 专注模式开关状态（localStorage 持久化）
let focusMode = localStorage.getItem('focusMode') === 'true';

// 会话 idle 进入时间追踪（用于排序）
// key: sessionId, value: timestamp
const sessionIdleTimes = new Map();
```

#### 状态持久化

```javascript
// 切换专注模式时保存
function toggleFocusMode() {
    focusMode = !focusMode;
    localStorage.setItem('focusMode', focusMode);
    renderSessionList();
}
```

### 3. 过滤与排序逻辑

#### 会话列表渲染

```javascript
function getFilteredSessions(sessions) {
    let filtered = sessions;

    // 专注模式：过滤 active 会话
    if (focusMode) {
        filtered = filtered.filter(s => s.status !== 'active');
    }

    // 排序：按 idle 进入时间降序（最新 idle 的在末尾）
    // exited 会话优先显示在最后
    filtered.sort((a, b) => {
        const timeA = sessionIdleTimes.get(a.id) || 0;
        const timeB = sessionIdleTimes.get(b.id) || 0;
        return timeA - timeB;
    });

    return filtered;
}
```

#### idle 时间追踪

```javascript
// 监听会话状态变化
function handleStatusChange(sessionId, newStatus) {
    if (newStatus === 'idle') {
        // 记录 idle 进入时间
        sessionIdleTimes.set(sessionId, Date.now());
    }
}
```

### 4. WebSocket 消息处理

在 `handleWebSocketMessage` 中处理 `status_change` 消息时，更新 idle 时间追踪：

```javascript
case 'status_change':
    if (data.status === 'idle') {
        sessionIdleTimes.set(data.sessionId, Date.now());
    }
    updateSessionStatus(data.sessionId, data.status);
    break;
```

---

## 涉及文件

| 文件 | 修改内容 |
|------|---------|
| public/index.html | 添加专注模式开关、过滤排序逻辑、状态持久化 |

---

## 实施要点

1. **开关位置**：在 `session-list-header` 中添加开关按钮
2. **过滤逻辑**：修改 `refreshSessions()` 中的列表渲染
3. **排序逻辑**：维护 `sessionIdleTimes` Map，在状态变化时更新
4. **持久化**：使用 localStorage 保存专注模式状态
5. **实时响应**：WebSocket 收到 `status_change` 时更新 idle 时间并重新渲染
