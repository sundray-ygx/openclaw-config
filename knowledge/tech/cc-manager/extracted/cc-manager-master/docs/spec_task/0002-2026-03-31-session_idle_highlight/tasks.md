# 实施任务清单

## 任务概览

| 任务ID | 任务名称 | 状态 |
|--------|----------|------|
| TASK-001 | 新增状态追踪数据结构 | [x] |
| TASK-002 | 添加新完成会话 CSS 样式 | [x] |
| TASK-003 | 修改状态变更事件处理 | [x] |
| TASK-004 | 修改会话列表渲染逻辑 | [x] |
| TASK-005 | 修改选择会话函数 | [x] |
| TASK-006 | 测试验证 | [x] |

---

## TASK-001：新增状态追踪数据结构

### 目标
在前端 JavaScript 中新增用于追踪"新完成"会话的数据结构和持久化函数。

### 涉及文件
- `public/index.html`

### 需求引用
- REQ-001：新完成会话状态追踪

### 实施步骤

1. 在 `script` 标签内的变量声明区域（约第 4121 行，`sessionIdleTimes` 声明之后）添加：

```javascript
// 新完成会话追踪（未查看的新 idle 会话）
const newlyCompletedSessions = new Set(JSON.parse(localStorage.getItem('newlyCompletedSessions') || '[]'));
```

2. 在变量声明区域之后添加持久化函数：

```javascript
// 持久化新完成会话列表
function persistNewlyCompleted() {
    localStorage.setItem('newlyCompletedSessions', JSON.stringify([...newlyCompletedSessions]));
}
```

### 技术要点
- 使用 Set 数据结构保证会话 ID 唯一性
- 使用 localStorage 实现跨会话持久化
- 初始化时从 localStorage 读取已保存的状态

---

## TASK-002：添加新完成会话 CSS 样式

### 目标
为新完成的会话添加明显的视觉样式，包括背景渐变、边框高亮和脉冲动画。

### 涉及文件
- `public/index.html`

### 需求引用
- REQ-002：新完成会话视觉提示

### 实施步骤

1. 在 CSS 样式区域（约第 517 行，`.status-dot.idle` 样式之后）添加：

```css
/* 新完成会话样式 - 绿色渐变背景 + 脉冲动画 */
.session-item.newly-completed {
    background: linear-gradient(90deg, rgba(34, 197, 94, 0.2) 0%, rgba(34, 197, 94, 0.05) 50%, transparent 100%);
    border-left-width: 4px;
    box-shadow: 0 0 12px rgba(34, 197, 94, 0.4);
    animation: newly-completed-pulse 2s ease-in-out infinite;
}

@keyframes newly-completed-pulse {
    0%, 100% {
        box-shadow: 0 0 8px rgba(34, 197, 94, 0.3);
    }
    50% {
        box-shadow: 0 0 20px rgba(34, 197, 94, 0.6);
    }
}

/* 新完成状态点动画 */
.status-dot.newly-completed {
    animation: dot-pulse-success 1.5s ease-in-out infinite;
}

@keyframes dot-pulse-success {
    0%, 100% {
        transform: scale(1);
        box-shadow: 0 0 8px rgba(34, 197, 94, 0.4);
    }
    50% {
        transform: scale(1.3);
        box-shadow: 0 0 16px rgba(34, 197, 94, 0.7);
    }
}
```

### 技术要点
- 使用渐变背景而非纯色，视觉效果更柔和
- 脉冲动画 2 秒周期，既明显又不打扰
- 状态点同步动画，增强视觉一致性

---

## TASK-003：修改状态变更事件处理

### 目标
在会话状态从 active 变为 idle 时，将其标记为"新完成"状态。

### 涉及文件
- `public/index.html`

### 需求引用
- REQ-001：新完成会话状态追踪
- AC-001.1：当会话状态从 active 变为 idle 时，系统应将其标记为"新完成"状态

### 实施步骤

1. 定位 `status_change` 事件处理代码（约第 4607 行）

2. 修改为：

```javascript
case 'status_change':
    // 获取之前的状态
    const sessionForStatus = sessions.find(s => s.id === data.sessionId);
    const prevStatus = sessionForStatus ? sessionForStatus.status : null;

    // 如果从 active 变为 idle，标记为新完成
    if (prevStatus === 'active' && data.status === 'idle') {
        newlyCompletedSessions.add(data.sessionId);
        persistNewlyCompleted();
    }

    // 追踪 idle 进入时间
    if (data.status === 'idle') {
        sessionIdleTimes.set(data.sessionId, Date.now());
    }
    updateSessionStatus(data.sessionId, data.status);
    break;
```

### 技术要点
- 必须在 `updateSessionStatus` 调用前获取之前的状态
- 只在 `active → idle` 转换时添加标记，避免重复添加

---

## TASK-004：修改会话列表渲染逻辑

### 目标
在渲染会话列表时，为"新完成"的会话添加特殊样式类。

### 涉及文件
- `public/index.html`

### 需求引用
- REQ-002：新完成会话视觉提示

### 实施步骤

1. 定位 `renderSessions` 函数中的列表项生成代码（约第 4901 行）

2. 修改为：

```javascript
const isNewlyCompleted = newlyCompletedSessions.has(session.id);
return `
    <li class="session-item ${statusClass} ${session.id === currentSessionId ? 'active' : ''} ${isNewlyCompleted ? 'newly-completed' : ''}"
        data-session-id="${session.id}">
        <span class="status-dot ${statusClass} ${isNewlyCompleted ? 'newly-completed' : ''}"></span>
        <div class="session-info">
            <div class="session-name" title="${session.projectPath}">${escapeHtml(displayName)}${notifyIcon}</div>
            <div class="session-meta">
                <span class="session-status">${session.status}</span>
                <span class="session-id-mini" data-session-id="${session.id}" title="点击复制ID">${session.id.slice(0, 8)}</span>
                ${taskStatusHtml}
            </div>
        </div>
        <button class="delete-btn session-delete-btn" onclick="event.stopPropagation(); terminateSession('${session.id}')" title="终止会话">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
            </svg>
        </button>
    </li>
`;
```

### 技术要点
- 使用模板字符串中的条件表达式添加类名
- 状态点也添加 `newly-completed` 类以触发动画

---

## TASK-005：修改选择会话函数

### 目标
当用户切换到一个"新完成"的会话时，移除其特殊标记。

### 涉及文件
- `public/index.html`

### 需求引用
- REQ-003：查看后标记消失
- AC-003.1：当用户点击切换到一个"新完成"的会话时，该会话的特殊样式应立即消失
- AC-003.3：切换会话的操作应是即时的，无需刷新页面

### 实施步骤

1. 定位 `selectSession` 函数（约第 5124 行）

2. 在函数开头添加：

```javascript
async function selectSession(sessionId) {
    currentSessionId = sessionId;

    // 移除"新完成"标记（用户已查看）
    if (newlyCompletedSessions.has(sessionId)) {
        newlyCompletedSessions.delete(sessionId);
        persistNewlyCompleted();
        renderSessions(); // 更新列表样式
    }

    initTerminal();
    // ... 后续代码保持不变
}
```

### 技术要点
- 必须在 `initTerminal()` 之前处理标记移除
- 调用 `renderSessions()` 立即更新 UI，无需刷新页面

---

## TASK-006：测试验证

### 目标
验证所有功能正常工作，满足验收标准。

### 验证清单

1. **状态追踪验证**
   - [ ] 会话从 active 变为 idle 时，出现在 `newlyCompletedSessions` 中
   - [ ] 刷新页面后，`newlyCompletedSessions` 从 localStorage 正确恢复

2. **视觉提示验证**
   - [ ] 新完成的会话显示绿色渐变背景
   - [ ] 脉冲动画正常运行
   - [ ] 状态点有放大动画

3. **标记移除验证**
   - [ ] 点击新完成的会话后，样式立即消失
   - [ ] `newlyCompletedSessions` 中对应会话被移除
   - [ ] localStorage 同步更新

4. **兼容性验证**
   - [ ] 与选中状态（蓝色背景）不冲突
   - [ ] 专注模式正常工作
   - [ ] 现有通知机制不受影响

### 测试步骤

1. 启动服务：`./deploy.sh`
2. 打开浏览器访问：`http://localhost:3344/index.html`
3. 创建一个新会话，等待其从 active 变为 idle
4. 观察会话列表中新完成会话的样式
5. 点击该会话，确认样式消失
6. 刷新页面，确认历史新完成标记保留
