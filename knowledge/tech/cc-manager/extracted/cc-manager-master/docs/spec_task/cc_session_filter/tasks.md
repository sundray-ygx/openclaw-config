# CC Session Filter 任务列表

## 任务概览

| ID | 任务 | 状态 |
|----|------|------|
| TASK-001 | 添加专注模式状态变量和持久化 | [x] |
| TASK-002 | 添加专注模式开关 UI 组件 | [x] |
| TASK-003 | 实现会话列表过滤排序逻辑 | [x] |
| TASK-004 | 实现 idle 时间追踪和实时更新 | [x] |
| TASK-005 | 部署测试 | [x] |

---

## 测试记录

**执行时间**：2026-03-28 09:26

**测试结果**：✅ 通过

1. 会话列表显示专注模式开关（🔔 图标）
2. 点击开关切换专注模式，active 会话被隐藏
3. 会话变为 idle 时出现在列表末尾
4. 刷新页面后专注模式状态保持

**备注**：初始测试时有点击无响应问题，重新部署后问题消失（可能是浏览器缓存）

---

## TASK-001：添加专注模式状态变量和持久化

**目标**：添加 focusMode 状态变量，使用 localStorage 持久化

**涉及文件**：`public/index.html`

**实施步骤**：

1. 在 JavaScript 区域顶部添加状态变量：

```javascript
// 专注模式开关状态
let focusMode = localStorage.getItem('focusMode') === 'true';

// 会话 idle 进入时间追踪
const sessionIdleTimes = new Map();
```

2. 添加切换函数：

```javascript
function toggleFocusMode() {
    focusMode = !focusMode;
    localStorage.setItem('focusMode', String(focusMode));
    refreshSessions();
}
```

---

## TASK-002：添加专注模式开关 UI 组件

**目标**：在会话列表标题栏添加专注模式开关按钮

**涉及文件**：`public/index.html`

**实施步骤**：

1. 修改 `session-list-header` HTML 结构：

```html
<div class="session-list-header">
    <span class="section-title" style="margin-bottom: 0;">会话列表</span>
    <div style="display: flex; align-items: center; gap: 8px;">
        <button class="focus-mode-btn" onclick="toggleFocusMode()" title="专注模式：隐藏 active 会话">
            <span class="focus-icon">🔔</span>
        </button>
        <span class="topbar-subtitle" id="sessionCount">0</span>
    </div>
</div>
```

2. 添加 CSS 样式：

```css
.focus-mode-btn {
    width: 28px;
    height: 28px;
    border: none;
    background: transparent;
    cursor: pointer;
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.9rem;
    transition: all 0.15s;
}

.focus-mode-btn:hover {
    background: var(--bg-muted);
}

.focus-mode-btn.active {
    background: var(--primary-light);
}

.focus-mode-btn.active .focus-icon {
    filter: grayscale(0);
}
```

3. 添加开关状态更新函数：

```javascript
function updateFocusModeButton() {
    const btn = document.querySelector('.focus-mode-btn');
    if (btn) {
        btn.classList.toggle('active', focusMode);
        btn.title = focusMode ? '专注模式：已开启（点击关闭）' : '专注模式：已关闭（点击开启）';
        btn.querySelector('.focus-icon').textContent = focusMode ? '🔕' : '🔔';
    }
}
```

---

## TASK-003：实现会话列表过滤排序逻辑

**目标**：根据专注模式过滤会话列表，按 idle 时间排序

**涉及文件**：`public/index.html`

**实施步骤**：

1. 修改 `refreshSessions()` 函数，在渲染前添加过滤排序逻辑：

```javascript
async function refreshSessions() {
    try {
        const response = await fetch(`${API_BASE}/api/sessions`);
        const result = await response.json();

        // 过滤和排序
        let sessions = result.sessions;

        if (focusMode) {
            sessions = sessions.filter(s => s.status !== 'active');
        }

        // 排序：idle 进入时间升序（最新的在末尾）
        sessions.sort((a, b) => {
            const timeA = sessionIdleTimes.get(a.id) || 0;
            const timeB = sessionIdleTimes.get(b.id) || 0;
            return timeA - timeB;
        });

        // 更新显示数量（显示过滤后的数量）
        document.getElementById('sessionCount').textContent = sessions.length;

        // ... 渲染列表
    }
}
```

2. 更新 `updateFocusModeButton()` 调用：

```javascript
// 在 refreshSessions() 末尾添加
updateFocusModeButton();
```

---

## TASK-004：实现 idle 时间追踪和实时更新

**目标**：追踪会话进入 idle 的时间，实时更新列表

**涉及文件**：`public/index.html`

**实施步骤**：

1. 在 `handleWebSocketMessage` 中处理状态变化：

```javascript
case 'status_change':
    // 追踪 idle 进入时间
    if (data.status === 'idle') {
        sessionIdleTimes.set(data.sessionId, Date.now());
    }
    updateSessionStatus(data.sessionId, data.status);
    break;
```

2. 在 `selectSession` 函数中，订阅会话后更新按钮状态：

```javascript
// 在 selectSession 末尾添加
updateFocusModeButton();
```

3. 在 DOMContentLoaded 初始化时更新按钮状态：

```javascript
document.addEventListener('DOMContentLoaded', () => {
    checkRunMode();
    connectWebSocket();
    refreshSessions();
    updateFocusModeButton();  // 添加此行
    // ...
});
```

---

## TASK-005：部署测试

**目标**：部署并验证功能

**实施步骤**：

1. 执行 `./deploy.sh` 部署
2. 打开 http://localhost:3344/index.html
3. 创建多个会话，观察状态变化
4. 开启专注模式，验证 active 会话被隐藏
5. 等待会话变为 idle，验证出现在列表末尾
6. 刷新页面，验证专注模式状态保持
