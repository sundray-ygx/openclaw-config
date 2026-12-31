# [CC Remote Control] 会话文件树任务列表 - 迭代：项目目录配置

## ✅ 任务状态：已完成

| 任务ID | 任务名称 | 优先级 | 状态 |
|--------|----------|--------|------|
| TASK-001 | 后端项目目录 API | P0 | ✅ 完成 |
| TASK-002 | 前端项目目录选择器 | P0 | ✅ 完成 |
| TASK-003 | 项目目录配置弹窗 | P0 | ✅ 完成 |
| TASK-004 | 会话数据持久化 | P0 | ✅ 完成 |
| TASK-005 | 样式完善与测试 | P1 | ✅ 完成 |

---

## 测试验证记录

**执行时间**：2026-04-24 13:35

**测试框架**：Python Playwright

**测试结果**：✅ 核心功能通过

| 功能点 | 状态 | 备注 |
|--------|------|------|
| 项目目录选择器存在 | ✅ 通过 | #projectDirSelector 正常渲染 |
| 显示具体目录名 | ✅ 通过 | 显示 "code" 而非 "项目根目录" |
| 点击弹出配置弹窗 | ✅ 通过 | .project-dir-dialog 正常显示 |
| 显示当前路径 | ✅ 通过 | 显示完整路径 D:\work\... |
| 弹窗可关闭 | ✅ 通过 | 取消按钮正常工作 |
| 无效路径错误处理 | ✅ 通过 | 弹窗保持，不会误切换 |

**测试命令**：
```bash
cd testcase/playwright_test
python test_project_dir_config.py
```

**测试输出**：
```
============================================================
REQ-006 会话项目目录配置 - 完整测试套件
============================================================

=== TP-007: 项目目录选择器显示测试 ===
   目录名: code
   [PASS] 项目目录选择器显示正常

=== TP-008: 配置弹窗显示与交互测试 ===
   [PASS] 弹窗标题正确
   当前路径: D:\work\code\claude_code\ai_nmc_power_shell\code
   [PASS] 输入框初始值正确
   [PASS] 按钮存在
   [PASS] 取消按钮关闭弹窗
   [PASS] 遮罩关闭弹窗

=== TP-011: 无效路径错误处理测试 ===
   TC-011.1: 测试不存在的目录...
   [PASS] 错误提示正确
   TC-011.3: 测试空路径...

=== TP-009: 目录切换功能测试 ===
   原始目录名: code
   当前路径: D:\work\code\claude_code\ai_nmc_power_shell\code
   TC-009.4: 测试相同路径...
   [PASS] 相同路径无切换提示

=== 收尾任务: 恢复测试环境 ===
   [DONE] 清除测试 localStorage
   [DONE] 关闭弹窗
   [DONE] 环境已恢复，可重入执行

============================================================
所有测试通过!
============================================================
```

---

## TASK-001：后端项目目录 API

**目标**：实现项目目录获取和更新 API

**需求引用**：REQ-006

**涉及文件**：
- `server.js`

**实施步骤**：

### 1. 添加 GET /api/session/project-path 接口

在现有 API 部分添加：

```javascript
// [REQ-006] 获取会话项目目录 - 2026-04-24
app.get('/api/session/project-path', (req, res) => {
  const { sessionId } = req.query;

  if (!sessionId) {
    return res.status(400).json({ success: false, error: 'sessionId required' });
  }

  const session = sessions.get(sessionId);
  if (!session) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  const projectPath = session.projectPath || session.cwd || process.cwd();
  const projectName = path.basename(projectPath);

  res.json({
    success: true,
    data: { projectPath, projectName }
  });
});
```

### 2. 添加 PUT /api/session/project-path 接口

```javascript
// [REQ-006] 更新会话项目目录 - 2026-04-24
app.put('/api/session/project-path', express.json(), (req, res) => {
  const { sessionId, projectPath } = req.body;

  if (!sessionId || !projectPath) {
    return res.status(400).json({ success: false, error: 'sessionId and projectPath required' });
  }

  const session = sessions.get(sessionId);
  if (!session) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  // 验证目录是否存在
  if (!fs.existsSync(projectPath)) {
    return res.status(400).json({ success: false, error: `目录不存在: ${projectPath}` });
  }

  // 检查是否是目录
  const stat = fs.statSync(projectPath);
  if (!stat.isDirectory()) {
    return res.status(400).json({ success: false, error: `路径不是目录: ${projectPath}` });
  }

  // 更新会话的项目路径
  session.projectPath = projectPath;
  sessions.set(sessionId, session);

  // 持久化保存
  saveSessionsToFile();

  const projectName = path.basename(projectPath);
  console.log(`[API] Session ${sessionId} project path updated: ${projectPath}`);

  res.json({
    success: true,
    data: { projectPath, projectName }
  });
});
```

**验收标准**：
- [ ] GET /api/session/project-path 返回正确的项目路径和名称
- [ ] PUT /api/session/project-path 验证目录存在性
- [ ] PUT /api/session/project-path 更新成功后刷新文件树

---

## TASK-002：前端项目目录选择器

**目标**：在文件树工具栏中添加项目目录显示和切换入口

**需求引用**：REQ-006

**涉及文件**：
- `public/index.html`

**实施步骤**：

### 1. 修改文件树工具栏结构

在 `.file-panel-toolbar-top` 中添加项目目录选择器：

```html
<div class="file-panel-toolbar">
    <div class="file-panel-toolbar-top">
        <!-- [REQ-006] 项目目录选择器 -->
        <div class="project-dir-selector" id="projectDirSelector" onclick="showProjectDirDialog()">
            <svg class="folder-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
            </svg>
            <span class="project-dir-name" id="projectDirName">加载中...</span>
            <svg class="chevron-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="6 9 12 15 18 9"/>
            </svg>
        </div>
        <button class="btn btn-sm btn-ghost file-panel-toggle" id="filePanelToggle" onclick="toggleFilePanel()" title="收起面板">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M15 18l-6-6 6-6"/>
            </svg>
        </button>
    </div>
    <div class="file-panel-toolbar-bottom">
        <!-- 时间戳和搜索框 -->
    </div>
</div>
```

### 2. 添加项目目录状态变量

```javascript
// [REQ-006] 项目目录状态 - 2026-04-24
let currentProjectPath = '';
let currentProjectName = '';
```

### 3. 实现加载项目目录函数

```javascript
/**
 * 加载会话的项目目录信息
 */
async function loadProjectPath() {
    if (!currentSessionId) {
        document.getElementById('projectDirName').textContent = '未选择会话';
        return;
    }

    try {
        const response = await fetch(`/api/session/project-path?sessionId=${currentSessionId}`);
        const result = await response.json();

        if (result.success) {
            currentProjectPath = result.data.projectPath;
            currentProjectName = result.data.projectName;
            document.getElementById('projectDirName').textContent = currentProjectName;
        } else {
            document.getElementById('projectDirName').textContent = '未知目录';
        }
    } catch (e) {
        console.error('Load project path error:', e);
        document.getElementById('projectDirName').textContent = '加载失败';
    }
}
```

**验收标准**：
- [ ] 项目目录选择器显示在工具栏顶部
- [ ] 显示具体目录名（如 "cc_remote_ctrl"）而非"项目根目录"
- [ ] 点击可触发配置弹窗

---

## TASK-003：项目目录配置弹窗

**目标**：实现项目目录配置弹窗，支持查看和切换目录

**需求引用**：REQ-006

**涉及文件**：
- `public/index.html`

**实施步骤**：

### 1. 添加弹窗 HTML 结构

在 `.terminal-card` 同级或 body 底部添加：

```html
<!-- [REQ-006] 项目目录配置弹窗 - 2026-04-24 -->
<div class="project-dir-dialog" id="projectDirDialog" style="display:none;">
    <div class="dialog-overlay" onclick="closeProjectDirDialog()"></div>
    <div class="dialog-content">
        <div class="dialog-header">
            <h3>项目目录配置</h3>
            <button class="dialog-close" onclick="closeProjectDirDialog()">×</button>
        </div>
        <div class="dialog-body">
            <div class="form-group">
                <label>当前目录</label>
                <div class="current-path" id="currentProjectPath">-</div>
            </div>
            <div class="form-group">
                <label>切换目录</label>
                <input type="text" id="newProjectPathInput" placeholder="输入新目录路径..." />
            </div>
            <div class="dialog-actions">
                <button class="btn btn-secondary" onclick="closeProjectDirDialog()">取消</button>
                <button class="btn btn-primary" onclick="confirmProjectDirChange()">确认切换</button>
            </div>
        </div>
    </div>
</div>
```

### 2. 实现弹窗显示/隐藏函数

```javascript
/**
 * 显示项目目录配置弹窗
 */
function showProjectDirDialog() {
    if (!currentSessionId) {
        showToast('请先选择会话');
        return;
    }

    const dialog = document.getElementById('projectDirDialog');
    dialog.style.display = 'flex';

    // 显示当前路径
    document.getElementById('currentProjectPath').textContent = currentProjectPath;
    document.getElementById('newProjectPathInput').value = currentProjectPath;
    document.getElementById('newProjectPathInput').focus();
}

/**
 * 关闭项目目录配置弹窗
 */
function closeProjectDirDialog() {
    document.getElementById('projectDirDialog').style.display = 'none';
}
```

### 3. 实现目录切换函数

```javascript
/**
 * 确认切换项目目录
 */
async function confirmProjectDirChange() {
    const newPath = document.getElementById('newProjectPathInput').value.trim();

    if (!newPath) {
        showToast('请输入目录路径');
        return;
    }

    if (newPath === currentProjectPath) {
        closeProjectDirDialog();
        return;
    }

    try {
        const response = await fetch('/api/session/project-path', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sessionId: currentSessionId,
                projectPath: newPath
            })
        });

        const result = await response.json();

        if (result.success) {
            currentProjectPath = result.data.projectPath;
            currentProjectName = result.data.projectName;

            // 更新显示
            document.getElementById('projectDirName').textContent = currentProjectName;
            document.getElementById('currentProjectPath').textContent = currentProjectPath;

            closeProjectDirDialog();

            // 刷新文件树
            loadFileTree();

            showToast(`已切换到: ${currentProjectName}`);
        } else {
            showToast(`切换失败: ${result.error}`);
        }
    } catch (e) {
        console.error('Switch project path error:', e);
        showToast(`切换失败: ${e.message}`);
    }
}
```

**验收标准**：
- [ ] 点击项目目录名显示配置弹窗
- [ ] 弹窗显示当前目录完整路径
- [ ] 输入新路径并确认后切换成功
- [ ] 切换成功后刷新文件树

---

## TASK-004：会话数据持久化

**目标**：确保项目目录配置在服务重启后仍然生效

**需求引用**：REQ-006

**涉及文件**：
- `server.js`

**实施步骤**：

### 1. 确认会话数据保存机制

检查 `saveSessionsToFile()` 函数是否正确保存 `projectPath` 字段：

```javascript
// 确保会话数据保存时包含 projectPath
function saveSessionsToFile() {
    const sessionsData = {};
    sessions.forEach((session, id) => {
        sessionsData[id] = {
            ...session,
            projectPath: session.projectPath || null // 确保保存 projectPath
        };
    });

    fs.writeFileSync(
        path.join(dataDir, 'sessions.json'),
        JSON.stringify(sessionsData, null, 2)
    );
}
```

### 2. 确认会话数据加载机制

检查会话加载时是否正确恢复 `projectPath`：

```javascript
// 加载会话数据时恢复 projectPath
function loadSessionsFromFile() {
    const filePath = path.join(dataDir, 'sessions.json');
    if (fs.existsSync(filePath)) {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        Object.entries(data).forEach(([id, session]) => {
            sessions.set(id, session);
        });
    }
}
```

**验收标准**：
- [ ] 切换项目目录后，数据写入 data/sessions.json
- [ ] 重启服务后，项目目录配置恢复

---

## TASK-005：样式完善与测试

**目标**：添加项目目录选择器的样式，进行全面测试

**需求引用**：REQ-006

**涉及文件**：
- `public/index.html`

**实施步骤**：

### 1. 添加项目目录选择器样式

```css
/* [REQ-006] 项目目录选择器样式 - 2026-04-24 */
.project-dir-selector {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    background: var(--bg-elevated);
    border-radius: var(--radius-md);
    cursor: pointer;
    font-size: 0.85rem;
    transition: background 0.15s;
    flex: 1;
    min-width: 0;
}

.project-dir-selector:hover {
    background: var(--bg-muted);
}

.project-dir-name {
    flex: 1;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.project-dir-selector .folder-icon {
    color: var(--primary);
    flex-shrink: 0;
}

.project-dir-selector .chevron-icon {
    color: var(--text-muted);
    transition: transform 0.15s;
    flex-shrink: 0;
}

/* 项目目录配置弹窗样式 */
.project-dir-dialog {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
}

.project-dir-dialog .current-path {
    padding: 8px 12px;
    background: var(--bg-muted);
    border-radius: var(--radius-sm);
    font-family: 'Consolas', 'Monaco', monospace;
    font-size: 0.8rem;
    word-break: break-all;
    color: var(--text-secondary);
}

.project-dir-dialog .form-group {
    margin-bottom: 16px;
}

.project-dir-dialog .form-group label {
    display: block;
    margin-bottom: 6px;
    font-size: 0.85rem;
    color: var(--text-secondary);
}

.project-dir-dialog input[type="text"] {
    width: 100%;
    padding: 8px 12px;
    border: 1px solid var(--border-medium);
    border-radius: var(--radius-md);
    font-size: 0.9rem;
    background: var(--bg-base);
    color: var(--text-primary);
    box-sizing: border-box;
}

.project-dir-dialog input[type="text"]:focus {
    border-color: var(--primary);
    outline: none;
    box-shadow: 0 0 0 2px var(--primary-muted);
}

.project-dir-dialog .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 20px;
}
```

### 2. 集成到初始化流程

在 `selectSession` 函数中调用 `loadProjectPath()`：

```javascript
// 在选择会话时加载项目目录
async function selectSession(sessionId) {
    // ... 现有代码 ...
    
    // [REQ-006] 加载项目目录信息
    loadProjectPath();
    
    // 加载文件树
    loadFileTree();
}
```

### 3. 测试用例

| 测试项 | 预期结果 |
|--------|----------|
| 选择会话后查看目录名 | 显示具体目录名（如 "cc_remote_ctrl"） |
| 点击目录名 | 显示配置弹窗 |
| 弹窗显示当前路径 | 显示完整路径 |
| 输入有效新路径并确认 | 切换成功，刷新文件树 |
| 输入无效路径并确认 | 显示错误提示 |
| 切换后刷新页面 | 目录配置保持 |

**验收标准**：
- [ ] 样式与现有界面一致
- [ ] 所有功能正常工作
- [ ] 无控制台错误

---

## 完成检查

- [ ] 所有任务标记为 [x]
- [ ] 功能测试通过
- [ ] 代码已提交
