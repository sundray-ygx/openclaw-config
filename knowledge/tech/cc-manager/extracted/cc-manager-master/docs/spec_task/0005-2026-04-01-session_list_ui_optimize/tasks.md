# CC Remote Control 任务清单

## 任务概述

| 属性 | 值 |
|-----|---|
| Feature | session_list_ui_optimize |
| 创建时间 | 2026-04-01 |
| 需求复杂度 | 简单 |

---

## 任务列表

### Task-001：idle 会话不显示 ID

**目标**：idle 状态的会话卡片不显示会话 ID，收窄卡片宽度。

**涉及文件**：`public/index.html`

**需求引用**：REQ-001

**实施步骤**：

1. 定位到会话卡片渲染逻辑（第4988行附近）
2. 修改 `session-id-mini` 的渲染条件，添加状态判断
3. 使用三元运算符：`statusClass !== 'idle'` 时才渲染 ID

**代码修改**：

当前代码（第4986-4989行）：
```html
<div class="session-meta">
    <span class="session-status">${session.status}</span>
    <span class="session-id-mini" data-session-id="${session.id}" title="点击复制ID">${session.id.slice(0, 8)}</span>
    ${taskStatusHtml}
</div>
```

目标代码：
```html
<div class="session-meta">
    <span class="session-status">${session.status}</span>
    ${statusClass !== 'idle' ? `<span class="session-id-mini" data-session-id="${session.id}" title="点击复制ID">${session.id.slice(0, 8)}</span>` : ''}
    ${taskStatusHtml}
</div>
```

**验收标准**：
- [ ] idle 会话不显示 ID
- [ ] active/exited 会话正常显示 ID
- [ ] ID 复制功能正常

---

### Task-002：删除创建会话重复标题

**目标**：删除创建会话区域上方的 `section-title`，释放宽度空间。

**涉及文件**：`public/index.html`

**需求引用**：REQ-002

**实施步骤**：

1. 定位到创建会话区域（第3515-3523行）
2. 删除 `<div class="section-title">创建会话</div>` 这一行

**代码修改**：

当前代码（第3514-3523行）：
```html
<!-- 创建会话 -->
<div class="sidebar-section">
    <div class="section-title">创建会话</div>
    <div class="create-form">
        <button class="btn btn-primary btn-block" onclick="showCreateSessionModal()">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            创建会话
        </button>
    </div>
</div>
```

目标代码：
```html
<!-- 创建会话 -->
<div class="sidebar-section">
    <div class="create-form">
        <button class="btn btn-primary btn-block" onclick="showCreateSessionModal()">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            创建会话
        </button>
    </div>
</div>
```

**验收标准**：
- [ ] 创建会话标题已删除
- [ ] 按钮功能正常
- [ ] 视觉布局正常

---

### Task-003：调整待办管理按钮

**目标**：将待办管理按钮调整为与设置按钮相同样式，并放在设置按钮旁边。

**涉及文件**：`public/index.html`

**需求引用**：REQ-003

**实施步骤**：

1. 删除原有的待办入口 HTML（第3505-3512行）
2. 在 sidebar-logo 内添加待办管理按钮（设置按钮前面）
3. 删除 `sidebar-todo-entry` 相关 CSS（第1695-1722行）

**代码修改**：

#### 3.1 删除原有待办入口 HTML

删除第3505-3512行：
```html
<!-- 待办入口 -->
<div class="sidebar-todo-entry" onclick="showTodoPage()" title="待办管理">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/>
        <rect x="9" y="3" width="6" height="4" rx="1"/>
        <path d="M9 12h6M9 16h6"/>
    </svg>
</div>
```

#### 3.2 在 sidebar-logo 内添加待办管理按钮

当前代码（第3489-3503行）：
```html
<div class="sidebar-logo">
    <div class="sidebar-logo-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M4 17l6-5-6-5"/>
            <path d="M12 19h8"/>
        </svg>
    </div>
    <div class="sidebar-logo-text">
        <span class="title">CC Remote</span>
        <span class="version">伪终端管理 v1.0</span>
    </div>
    <button class="btn btn-secondary btn-sm" onclick="showSettings()" title="设置" style="padding: 6px 8px;">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M4.93 4.93a10 10 0 0 0 0 14.14M12 2v2M12 20v2M2 12h2M20 12h2"/></svg>
    </button>
</div>
```

目标代码：
```html
<div class="sidebar-logo">
    <div class="sidebar-logo-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M4 17l6-5-6-5"/>
            <path d="M12 19h8"/>
        </svg>
    </div>
    <div class="sidebar-logo-text">
        <span class="title">CC Remote</span>
        <span class="version">伪终端管理 v1.0</span>
    </div>
    <button class="btn btn-secondary btn-sm" onclick="showTodoPage()" title="待办管理" style="padding: 6px 8px;">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/>
            <rect x="9" y="3" width="6" height="4" rx="1"/>
            <path d="M9 12h6M9 16h6"/>
        </svg>
    </button>
    <button class="btn btn-secondary btn-sm" onclick="showSettings()" title="设置" style="padding: 6px 8px;">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M4.93 4.93a10 10 0 0 0 0 14.14M12 2v2M12 20v2M2 12h2M20 12h2"/></svg>
    </button>
</div>
```

#### 3.3 删除 sidebar-todo-entry 相关 CSS

删除第1695-1722行的 CSS：
```css
        /* =====================
           待办管理样式
           ===================== */

        /* 待办入口按钮 */
        .sidebar-todo-entry {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 100%;
            padding: 12px;
            border-bottom: 1px solid var(--border-light);
            cursor: pointer;
            transition: all 0.15s;
        }

        .sidebar-todo-entry:hover {
            background: var(--bg-elevated);
        }

        .sidebar-todo-entry svg {
            width: 20px;
            height: 20px;
            stroke: var(--text-secondary);
        }

        .sidebar-todo-entry:hover svg {
            stroke: var(--primary);
        }
```

**验收标准**：
- [ ] 待办管理按钮位于设置按钮旁边
- [ ] 按钮样式与设置按钮一致
- [ ] 点击功能正常
- [ ] 原有 CSS 已删除

---

### Task-004：部署验证

**目标**：执行部署脚本，验证所有修改生效。

**涉及文件**：`deploy.sh`

**实施步骤**：

1. 执行 `./deploy.sh`
2. 验证服务启动成功
3. 访问 http://localhost:3344/index.html 验证功能

**验收标准**：
- [ ] 部署成功
- [ ] 页面正常显示
- [ ] 所有功能正常

---

## 执行进度

| 任务 | 状态 | 完成时间 |
|-----|------|---------|
| Task-001 | [x] | 2026-04-01 18:28 |
| Task-002 | [x] | 2026-04-01 18:28 |
| Task-003 | [x] | 2026-04-01 18:28 |
| Task-004 | [x] | 2026-04-01 18:28 |

---

## 测试结果

**执行时间**: 2026-04-01 18:28

**测试项**:
1. ✅ idle 会话 ID 隐藏逻辑验证通过（第4956行）
2. ✅ sidebar-todo-entry 相关代码已删除
3. ✅ 待办管理按钮已移至 sidebar-logo（第3471行）
4. ✅ 设置按钮位于待办管理按钮后面（第3478行）
5. ✅ 创建会话区域已删除重复标题（第3483行）
6. ✅ 部署成功，服务运行正常

**结论**: 所有测试通过
