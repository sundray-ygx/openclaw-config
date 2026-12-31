# CC Session Manager Enhancement 任务清单

## 执行状态

🔄 **进行中** - 2026-03-27

## 任务概览

| 任务ID | 任务名称 | 优先级 | 状态 |
|--------|----------|--------|------|
| TASK-001 | 后端 Session 类添加 name 属性 | P1 | [ ] 待执行 |
| TASK-002 | 创建会话 API 支持 name 参数 | P1 | [ ] 待执行 |
| TASK-003 | 前端创建会话模态框 | P1 | [ ] 待执行 |
| TASK-004 | 会话列表显示会话名称 | P1 | [ ] 待执行 |

---

## TASK-001：后端 Session 类添加 name 属性

### 目标
扩展 Session 类，支持会话名称存储和管理。

### 涉及文件
- `server.js` - 修改 Session 类

### 实施步骤

#### 步骤 1：添加会话计数器
**文件**：`server.js`
**位置**：在 `const sessions = new Map();` 之后（约第 27 行后）

**添加内容**：
```javascript
let sessionCounter = 0;  // 用于生成默认会话名称
```

#### 步骤 2：修改 Session 构造函数
**文件**：`server.js`
**位置**：`Session` 类的 `constructor` 方法（约第 218-232 行）

**修改前**：
```javascript
class Session {
  constructor(id, projectPath) {
    this.id = id;
    this.projectPath = projectPath;
    this.status = 'idle';
    // ...
  }
}
```

**修改后**：
```javascript
class Session {
  constructor(id, projectPath, name = null) {
    this.id = id;
    this.projectPath = projectPath;
    this.name = name || `会话 ${++sessionCounter}`;  // 新增：会话名称
    this.status = 'idle';
    // ...
  }
}
```

#### 步骤 3：修改 toJSON 方法
**文件**：`server.js`
**位置**：`Session` 类的 `toJSON` 方法（约第 424-433 行）

**修改前**：
```javascript
toJSON() {
  return {
    id: this.id,
    projectPath: this.projectPath,
    status: this.status,
    createdAt: this.createdAt,
    outputLines: this.output.length,
    snapshotCount: logWriter.getSnapshotCount(this.id)
  };
}
```

**修改后**：
```javascript
toJSON() {
  return {
    id: this.id,
    name: this.name,
    projectPath: this.projectPath,
    status: this.status,
    createdAt: this.createdAt,
    outputLines: this.output.length,
    snapshotCount: logWriter.getSnapshotCount(this.id)
  };
}
```

### 验证方式
- [ ] 启动服务，检查无语法错误
- [ ] 创建会话后，Session 对象包含 name 属性

---

## TASK-002：创建会话 API 支持 name 参数

### 目标
修改创建会话 API，支持接收可选的 name 参数。

### 涉及文件
- `server.js` - 修改 POST /api/sessions 接口

### 实施步骤

#### 步骤 1：修改创建会话 API
**文件**：`server.js`
**位置**：`app.post('/api/sessions', ...)` 处理函数（约第 443-463 行）

**修改前**：
```javascript
// 创建新会话
app.post('/api/sessions', (req, res) => {
  // 使用 nmc-shell.ps1 所在目录作为固定工作目录
  const nmcShellScript = path.resolve(__dirname, '../ai_nmc_power_shell/code/nmc-shell.ps1');
  const projectPath = path.dirname(nmcShellScript);

  const sessionId = uuidv4();
  const session = new Session(sessionId, projectPath);
  sessions.set(sessionId, session);

  try {
    session.start();
    res.json({
      success: true,
      session: session.toJSON()
    });
  } catch (err) {
    sessions.delete(sessionId);
    res.status(500).json({ error: err.message });
  }
});
```

**修改后**：
```javascript
// 创建新会话
app.post('/api/sessions', (req, res) => {
  // 使用 nmc-shell.ps1 所在目录作为固定工作目录
  const nmcShellScript = path.resolve(__dirname, '../ai_nmc_power_shell/code/nmc-shell.ps1');
  const projectPath = path.dirname(nmcShellScript);

  // 获取可选的会话名称
  const { name } = req.body;

  const sessionId = uuidv4();
  const session = new Session(sessionId, projectPath, name || null);
  sessions.set(sessionId, session);

  try {
    session.start();
    res.json({
      success: true,
      session: session.toJSON()
    });
  } catch (err) {
    sessions.delete(sessionId);
    res.status(500).json({ error: err.message });
  }
});
```

### 验证方式
- [ ] 使用 curl 测试：`curl -X POST -H "Content-Type: application/json" -d '{"name":"测试会话"}' http://localhost:3344/api/sessions`
- [ ] 响应中 session.name 为 "测试会话"
- [ ] 不传 name 参数时，使用默认名称 "会话 N"

---

## TASK-003：前端创建会话模态框

### 目标
添加创建会话时的名称输入模态框。

### 涉及文件
- `public/index.html` - 添加模态框 HTML、CSS 和 JavaScript

### 实施步骤

#### 步骤 1：添加模态框 HTML
**文件**：`public/index.html`
**位置**：设置面板模态框之后（约第 920 行后）

**添加内容**：
```html
<!-- 创建会话模态框 -->
<div class="modal-overlay" id="createSessionModal">
    <div class="modal">
        <div class="modal-header">
            <span class="modal-title">创建新会话</span>
            <button class="modal-close" onclick="hideCreateSessionModal()">&times;</button>
        </div>
        <div class="modal-body">
            <div class="form-item">
                <label class="form-label">会话名称</label>
                <input type="text" class="form-input" id="sessionName" placeholder="输入会话名称（可选）" maxlength="50" />
                <div class="form-hint">名称用于在列表中识别会话，留空将使用默认名称</div>
            </div>
        </div>
        <div class="modal-footer">
            <button class="btn btn-secondary" onclick="hideCreateSessionModal()">取消</button>
            <button class="btn btn-primary" onclick="confirmCreateSession()">创建</button>
        </div>
    </div>
</div>
```

#### 步骤 2：修改创建会话按钮
**文件**：`public/index.html`
**位置**：创建会话区域（约第 820 行）

**修改前**：
```html
<button class="btn btn-primary btn-block" onclick="createSession()">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
    创建会话
</button>
```

**修改后**：
```html
<button class="btn btn-primary btn-block" onclick="showCreateSessionModal()">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
    创建会话
</button>
```

#### 步骤 3：添加 JavaScript 函数
**文件**：`public/index.html`
**位置**：`<script>` 标签内，`createSession` 函数处（约第 1099 行）

**修改前**：
```javascript
// 创建会话
async function createSession() {
    try {
        const response = await fetch(`${API_BASE}/api/sessions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
        });

        const result = await response.json();
        if (result.success) {
            await refreshSessions();
            selectSession(result.session.id);
        } else {
            alert('创建会话失败: ' + result.error);
        }
    } catch (error) {
        alert('请求失败: ' + error.message);
    }
}
```

**修改后**：
```javascript
// 显示创建会话模态框
function showCreateSessionModal() {
    document.getElementById('sessionName').value = '';
    document.getElementById('createSessionModal').classList.add('visible');
    setTimeout(() => document.getElementById('sessionName').focus(), 100);
}

// 隐藏创建会话模态框
function hideCreateSessionModal() {
    document.getElementById('createSessionModal').classList.remove('visible');
}

// 确认创建会话
async function confirmCreateSession() {
    const name = document.getElementById('sessionName').value.trim() || null;
    hideCreateSessionModal();

    try {
        const response = await fetch(`${API_BASE}/api/sessions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });

        const result = await response.json();
        if (result.success) {
            await refreshSessions();
            selectSession(result.session.id);
        } else {
            alert('创建会话失败: ' + result.error);
        }
    } catch (error) {
        alert('请求失败: ' + error.message);
    }
}

// 原函数保留用于兼容
async function createSession() {
    showCreateSessionModal();
}
```

#### 步骤 4：添加 Enter 键支持
**文件**：`public/index.html`
**位置**：`DOMContentLoaded` 事件处理内（约第 1347 行后）

**添加内容**：
```javascript
// 创建会话模态框 Enter 键提交
document.getElementById('sessionName').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        confirmCreateSession();
    }
});
```

### 验证方式
- [ ] 点击"创建会话"按钮，模态框正确弹出
- [ ] 输入框自动聚焦
- [ ] 输入名称后点击"创建"，会话正确创建
- [ ] 按 Enter 键可提交
- [ ] 点击"取消"或关闭按钮，模态框关闭且不创建会话

---

## TASK-004：会话列表显示会话名称

### 目标
修改会话列表渲染，显示会话名称而非项目路径。

### 涉及文件
- `public/index.html` - 修改会话列表渲染逻辑

### 实施步骤

#### 步骤 1：修改会话列表渲染
**文件**：`public/index.html`
**位置**：`refreshSessions` 函数内（约第 1133-1148 行）

**修改前**：
```javascript
listEl.innerHTML = result.sessions.map(session => {
    const statusClass = session.status === 'active' ? 'active-session' : session.status;
    return `
        <li class="session-item ${statusClass} ${session.id === currentSessionId ? 'active' : ''}"
            onclick="selectSession('${session.id}')">
            <span class="status-dot ${statusClass}"></span>
            <div class="session-info">
                <div class="session-header">
                    <span class="session-id" onclick="event.stopPropagation(); copySessionId('${session.id}')" title="点击复制">${session.id.slice(0, 8)}</span>
                    <span class="session-status">${session.status}</span>
                </div>
                <div class="session-path" title="${session.projectPath}">${session.projectPath}</div>
            </div>
        </li>
    `;
}).join('');
```

**修改后**：
```javascript
listEl.innerHTML = result.sessions.map(session => {
    const statusClass = session.status === 'active' ? 'active-session' : session.status;
    const displayName = session.name || `会话 ${session.id.slice(0, 8)}`;
    return `
        <li class="session-item ${statusClass} ${session.id === currentSessionId ? 'active' : ''}"
            onclick="selectSession('${session.id}')">
            <span class="status-dot ${statusClass}"></span>
            <div class="session-info">
                <div class="session-name" title="${session.projectPath}">${escapeHtml(displayName)}</div>
                <div class="session-meta">
                    <span class="session-status">${session.status}</span>
                    <span class="session-id-mini" onclick="event.stopPropagation(); copySessionId('${session.id}')" title="点击复制ID">${session.id.slice(0, 8)}</span>
                </div>
            </div>
        </li>
    `;
}).join('');
```

#### 步骤 2：添加 CSS 样式
**文件**：`public/index.html`
**位置**：`.session-path` 样式之后（约第 404 行后）

**添加内容**：
```css
.session-name {
    font-size: 0.85rem;
    color: var(--text-primary);
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin-bottom: 2px;
}

.session-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.7rem;
    color: var(--text-muted);
}

.session-id-mini {
    font-family: 'SF Mono', 'Fira Code', 'Consolas', monospace;
    color: var(--primary);
    background: var(--primary-light);
    padding: 1px 5px;
    border-radius: 3px;
    cursor: pointer;
    transition: all 0.15s;
}

.session-id-mini:hover {
    background: var(--primary);
    color: white;
}
```

#### 步骤 3：更新顶栏标题显示
**文件**：`public/index.html`
**位置**：`selectSession` 函数内（约第 1199 行）

**修改前**：
```javascript
document.getElementById('terminalTitle').textContent = result.session.projectPath;
```

**修改后**：
```javascript
document.getElementById('terminalTitle').textContent = result.session.name || result.session.projectPath;
```

### 验证方式
- [ ] 会话列表显示会话名称
- [ ] 鼠标悬停在名称上显示完整路径 tooltip
- [ ] 点击 ID 可复制完整 Session ID
- [ ] 顶栏标题显示会话名称

---

## 测试验证清单

### 功能测试
- [ ] 点击"创建会话"按钮，弹出名称输入模态框
- [ ] 模态框输入框自动聚焦
- [ ] 输入名称并创建，会话列表显示该名称
- [ ] 留空名称创建，显示默认名称"会话 N"
- [ ] 会话列表正确显示会话名称而非路径
- [ ] 鼠标悬停显示完整路径提示
- [ ] 顶栏标题显示会话名称
- [ ] 按 Enter 键可提交创建

### 集成测试
- [ ] 完整流程：创建会话 → 输入名称 → 查看列表 → 选择会话
- [ ] 创建多个会话，验证默认名称递增
