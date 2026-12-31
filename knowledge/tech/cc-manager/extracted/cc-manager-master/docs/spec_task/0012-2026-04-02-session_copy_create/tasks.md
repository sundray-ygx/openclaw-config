# 会话复制创建 任务列表

## 任务概览

| ID | 任务 | 状态 | 依赖 |
|----|------|------|------|
| T1 | 后端：Session.toJSON 返回完整配置 | ✅ | - |
| T2 | 前端：添加右键菜单项 | ✅ | - |
| T3 | 前端：实现 copyCreateSession 函数 | ✅ | T1, T2 |
| T4 | 部署测试 | ✅ | T3 |

---

## T1：后端 Session.toJSON 返回完整配置

**目标**：确保 GET /api/sessions/:id 返回的会话对象包含 initCommands 和 notifyOnComplete

**涉及文件**：
- `server.js`（Session 类的 toJSON 方法）

**需求引用**：REQ-001

**实施步骤**：

1. 找到 Session 类的 toJSON 方法
2. 添加 initCommands 和 notifyOnComplete 属性

**代码示例**：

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
        initCommands: this.initCommands || [],      // [REQ-001] 添加初始化命令
        notifyOnComplete: this.notifyOnComplete || false  // [REQ-001] 添加通知选项
    };
}
```

---

## T2：前端添加右键菜单项

**目标**：在右键菜单中添加"复制创建"选项

**涉及文件**：
- `public/index.html`（右键菜单 HTML）

**需求引用**：REQ-000

**实施步骤**：

1. 找到右键菜单 HTML（id="contextMenu"）
2. 在"编辑配置"菜单项之前添加"复制创建"菜单项

**代码示例**：

```html
<!-- 右键菜单 -->
<div class="context-menu" id="contextMenu">
    <div class="context-menu-item" id="menuToggleNotify">
        <span class="menu-icon">🔔</span>
        <span class="menu-text">开启完成通知</span>
    </div>
    <div class="context-menu-divider"></div>
    <!-- [REQ-000] 新增：复制创建菜单项 -->
    <div class="context-menu-item" onclick="copyCreateSession()">
        <span class="menu-icon">📋</span>
        <span class="menu-text">复制创建</span>
    </div>
    <div class="context-menu-item" onclick="showEditSessionModal(contextMenuSessionId)">
        <span class="menu-icon">✏️</span>
        <span class="menu-text">编辑配置</span>
    </div>
    <!-- ... 其他菜单项 -->
</div>
```

---

## T3：前端实现 copyCreateSession 函数

**目标**：实现复制创建功能

**涉及文件**：
- `public/index.html`（JavaScript 部分）

**需求引用**：REQ-001, REQ-002

**实施步骤**：

1. 新增 `copyCreateSession` 函数
2. 获取源会话配置
3. 预填充创建会话模态框

**代码示例**：

```javascript
// [REQ-001] 复制创建新会话
async function copyCreateSession() {
    if (!contextMenuSessionId) return;

    hideContextMenu();

    try {
        // 获取源会话配置
        const response = await fetch(`${API_BASE}/api/sessions/${contextMenuSessionId}`);
        const result = await response.json();

        if (result.session) {
            const session = result.session;

            // [REQ-002] 预填充创建会话模态框
            // 名称：添加" - 副本"后缀
            const name = session.name ? `${session.name} - 副本` : '';
            document.getElementById('sessionName').value = name;

            // 项目路径
            document.getElementById('projectPath').value = session.projectPath || '';

            // 初始化命令
            const initCommands = session.initCommands || [];
            document.getElementById('initCommands').value = initCommands.join('\n');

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

---

## T4：部署测试

**目标**：验证功能正常

**涉及文件**：
- `deploy.sh`

**需求引用**：全部

**实施步骤**：

1. 执行 `./deploy.sh` 部署
2. 访问 `http://localhost:3344/index.html`
3. 创建一个会话并设置初始化命令
4. 右键点击该会话，选择"复制创建"
5. 验证模态框预填充正确
6. 创建新会话，验证配置正确

---

## 测试用例

| 测试场景 | 预期结果 |
|----------|----------|
| 右键点击会话 | 显示"复制创建"菜单项 |
| 点击"复制创建" | 模态框预填充源会话配置 |
| 名称预填充 | 显示为"源名称 - 副本" |
| 初始化命令预填充 | 正确显示源会话的命令 |
| 创建新会话 | 使用预填充配置创建成功 |
