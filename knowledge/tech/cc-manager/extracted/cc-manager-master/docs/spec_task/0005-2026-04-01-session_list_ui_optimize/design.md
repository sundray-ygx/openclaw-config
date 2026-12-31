# CC Remote Control 设计文档

## 概述

本文档描述会话列表 UI 优化的设计方案，目标是收窄侧边栏宽度，让更多会话能够在有限空间内显示。

---

## 设计目标

| 目标 | 说明 |
|-----|------|
| 收窄侧边栏 | 通过优化布局，减少不必要的宽度占用 |
| 保持功能完整 | 所有现有功能保持不变 |
| 视觉一致 | 新布局与现有设计风格保持一致 |

---

## 详细设计

### D-001：idle 会话不显示 ID

**当前实现**（第4988行）：
```html
<span class="session-id-mini" data-session-id="${session.id}" title="点击复制ID">${session.id.slice(0, 8)}</span>
```

**目标实现**：
```html
${statusClass !== 'idle' ? `<span class="session-id-mini" data-session-id="${session.id}" title="点击复制ID">${session.id.slice(0, 8)}</span>` : ''}
```

**设计要点**：
- 使用三元运算符条件渲染
- 仅 `idle` 状态不显示 ID
- `active-session`、`exited` 等状态仍显示 ID

---

### D-002：删除创建会话标题

**当前结构**（第3515-3523行）：
```html
<!-- 创建会话 -->
<div class="sidebar-section">
    <div class="section-title">创建会话</div>
    <div class="create-form">
        <button class="btn btn-primary btn-block" onclick="showCreateSessionModal()">
            <svg>...</svg>
            创建会话
        </button>
    </div>
</div>
```

**目标结构**：
```html
<!-- 创建会话 -->
<div class="sidebar-section">
    <div class="create-form">
        <button class="btn btn-primary btn-block" onclick="showCreateSessionModal()">
            <svg>...</svg>
            创建会话
        </button>
    </div>
</div>
```

**设计要点**：
- 删除 `<div class="section-title">创建会话</div>`
- 按钮内的"创建会话"文本保留，确保功能明确
- 释放约 20px 垂直空间

---

### D-003：待办管理按钮调整

**当前位置**：侧边栏独立区域，使用 `sidebar-todo-entry` 类（第3506-3512行）

**目标位置**：sidebar-logo 内，设置按钮旁边

**当前结构**（第3489-3512行）：
```html
<div class="sidebar-logo">
    <div class="sidebar-logo-icon">...</div>
    <div class="sidebar-logo-text">
        <span class="title">CC Remote</span>
        <span class="version">伪终端管理 v1.0</span>
    </div>
    <button class="btn btn-secondary btn-sm" onclick="showSettings()" title="设置" style="padding: 6px 8px;">
        <svg>...</svg>
    </button>
</div>

<!-- 待办入口 -->
<div class="sidebar-todo-entry" onclick="showTodoPage()" title="待办管理">
    <svg>...</svg>
</div>
```

**目标结构**：
```html
<div class="sidebar-logo">
    <div class="sidebar-logo-icon">...</div>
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
        <svg>...</svg>
    </button>
</div>
```

**CSS 清理**：
删除以下 CSS（第1699-1722行）：
```css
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

**设计要点**：
- 待办管理按钮移入 sidebar-logo，放在设置按钮前面
- 使用与设置按钮相同的样式：`btn btn-secondary btn-sm`
- SVG 图标尺寸调整为 14x14，与设置按钮一致
- 删除原有的 `sidebar-todo-entry` 相关 CSS

---

## 影响范围

| 文件 | 修改类型 | 影响范围 |
|-----|---------|---------|
| public/index.html | HTML + CSS | 会话列表渲染、创建会话区域、待办管理按钮 |

---

## 测试要点

1. **idle 会话 ID 隐藏**：验证 idle 会话不显示 ID，其他状态正常显示
2. **创建会话功能**：验证按钮点击正常，功能不受影响
3. **待办管理按钮**：验证按钮位置、样式、点击功能正常
4. **响应式布局**：验证不同屏幕宽度下的布局表现
