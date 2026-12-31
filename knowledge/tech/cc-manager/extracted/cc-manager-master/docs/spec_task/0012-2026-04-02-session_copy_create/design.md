# 会话复制创建 设计文档

## 概述

### 设计目标

在现有右键菜单中添加"复制创建"选项，点击后获取源会话配置并预填充到创建会话模态框中。

### 关键决策

| 决策项 | 选择 | 理由 |
|--------|------|------|
| 配置获取方式 | GET /api/sessions/:id | 复用现有 API，无需新增后端接口 |
| UI 组件 | 复用现有创建会话模态框 | 保持 UI 一致性，减少代码量 |
| 名称处理 | 添加" - 副本"后缀 | 区分源会话和新会话 |

---

## 前端设计

### 1. 右键菜单添加菜单项

**位置**：`public/index.html` 中的 `context-menu` div

**修改内容**：在"编辑配置"菜单项之前添加"复制创建"菜单项

```html
<!-- 在 id="menuToggleNotify" 之后添加 -->
<div class="context-menu-item" onclick="copyCreateSession()">
    <span class="menu-icon">📋</span>
    <span class="menu-text">复制创建</span>
</div>
```

### 2. 新增 copyCreateSession 函数

**功能**：获取源会话配置并预填充创建会话模态框

```javascript
// [REQ-001] 复制创建新会话
async function copyCreateSession() {
    if (!contextMenuSessionId) return;

    hideContextMenu();

    try {
        // [REQ-001] 获取源会话配置
        const response = await fetch(`${API_BASE}/api/sessions/${contextMenuSessionId}`);
        const result = await response.json();

        if (result.session) {
            const session = result.session;

            // [REQ-002] 预填充创建会话模态框
            // 名称：添加" - 副本"后缀
            const name = session.name ? `${session.name} - 副本` : '';
            document.getElementById('sessionName').value = name;

            // 项目路径：从配置中获取
            document.getElementById('projectPath').value = session.projectPath || '';

            // 初始化命令：从配置中获取
            // 需要从 session_configs 表获取，可能需要额外 API
            // 或者从 Session 对象的 initCommands 获取

            // 通知选项
            document.getElementById('notifyOnComplete').checked = session.notifyOnComplete || false;

            // 显示模态框
            showCreateSessionModal();
        }
    } catch (err) {
        console.error('[copyCreateSession] Failed:', err);
        Dialog.error('获取会话配置失败');
    }
}
```

### 3. 后端修改：Session.toJSON 返回 initCommands

**问题**：当前 GET /api/sessions/:id 返回的 session 对象可能不包含 initCommands

**解决方案**：修改 Session.toJSON 方法或从 session_configs 表获取

**位置**：`server.js` 中的 Session.toJSON 方法

```javascript
toJSON() {
    return {
        id: this.id,
        name: this.name,
        projectPath: this.projectPath,
        status: this.status,
        createdAt: this.createdAt,
        outputLines: this.output.length,
        snapshotCount: logWriter.getSnapshotCount(this.id),
        initCommands: this.initCommands || [],  // [REQ-001] 添加初始化命令
        notifyOnComplete: this.notifyOnComplete  // [REQ-001] 添加通知选项
    };
}
```

---

## 后端设计

### 修改 Session 构造函数

**位置**：`server.js` 中的 Session 类

**当前状态**：Session 构造函数需要检查是否已包含 initCommands 和 notifyOnComplete 参数

**修改内容**：确保 Session 对象存储 initCommands 和 notifyOnComplete

```javascript
class Session {
  constructor(id, projectPath, name = null, notifyOnComplete = false, initCommands = []) {
    this.id = id;
    this.projectPath = projectPath;
    this.name = name || `会话 ${++sessionCounter}`;
    this.notifyOnComplete = notifyOnComplete;  // [REQ-001] 存储通知选项
    this.initCommands = initCommands;          // [REQ-001] 存储初始化命令
    // ... 其他属性
  }
}
```

---

## 实施要点

1. **前端修改**：
   - 在右键菜单 HTML 中添加"复制创建"菜单项
   - 新增 `copyCreateSession` 函数
   - 处理名称后缀逻辑

2. **后端修改**：
   - 确保 Session.toJSON 返回 initCommands 和 notifyOnComplete
   - 验证 Session 构造函数已正确存储这些属性

3. **测试要点**：
   - 右键菜单显示正确
   - 点击后模态框预填充正确
   - 名称带有" - 副本"后缀
   - 创建新会话成功

---

## 文件修改清单

| 文件 | 修改内容 |
|------|----------|
| public/index.html | 添加右键菜单项、新增 copyCreateSession 函数 |
| server.js | 确保 Session.toJSON 返回完整配置 |
