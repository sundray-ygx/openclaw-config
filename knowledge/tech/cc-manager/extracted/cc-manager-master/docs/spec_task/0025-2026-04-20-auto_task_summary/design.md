# [CC Remote Control] AI会话任务自动摘要设计文档

## 1. 设计概述

### 1.1 设计目标

实现 AI 自动总结会话任务并在会话列表中展示，提升多会话管理效率。

### 1.2 核心设计决策

| 决策项 | 选择 | 理由 |
|--------|------|------|
| 备注存储 | 单一字段 `remark` | 简化实现，通过来源标记区分类型 |
| 文件监控 | 10秒轮询扫描 | 实现简单，性能开销可控 |
| 触发方式 | 前端指令替换 | 避免后端拦截所有输入，减少性能影响 |
| 文件清理 | 读取后立即删除 | 避免残留，减少磁盘占用 |

---

## 2. 数据模型设计

### 2.1 Session 类扩展

**文件**: `server.js`

```javascript
class Session {
  constructor(id, projectPath, name = null, notifyOnComplete = false, initCommands = []) {
    // ... 现有属性 ...
    
    // [REQ-004] 新增备注属性
    this.remark = null;  // 会话备注（用户自定义或AI生成）
    this.remarkSource = null;  // 备注来源: 'user' | 'ai' | null
  }
}
```

**toJSON() 扩展**:

```javascript
toJSON() {
  return {
    // ... 现有字段 ...
    remark: this.remark,
    remarkSource: this.remarkSource
  };
}
```

### 2.2 数据库表扩展

**文件**: `server.js` - TodoDB 类

```sql
-- session_configs 表新增字段
ALTER TABLE session_configs ADD COLUMN remark TEXT;
ALTER TABLE session_configs ADD COLUMN remark_source TEXT;
```

**迁移代码**:

```javascript
// 在 initSqlJs 初始化后添加迁移
try {
  const columns = db.exec("PRAGMA table_info(session_configs)");
  const columnNames = columns[0].values.map(col => col[1]);
  
  if (!columnNames.includes('remark')) {
    db.run("ALTER TABLE session_configs ADD COLUMN remark TEXT");
    console.log('[TodoDB] Added remark column to session_configs');
  }
  
  if (!columnNames.includes('remark_source')) {
    db.run("ALTER TABLE session_configs ADD COLUMN remark_source TEXT");
    console.log('[TodoDB] Added remark_source column to session_configs');
  }
} catch (e) {
  console.log('[TodoDB] Migration error:', e.message);
}
```

**saveSessionConfig 扩展**:

```javascript
saveSessionConfig(session) {
  const now = new Date().toISOString();
  this.db.run(`
    INSERT OR REPLACE INTO session_configs
    (id, name, project_path, init_commands, notify_on_complete, remark, remark_source, updated_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(
      (SELECT created_at FROM session_configs WHERE id = ?), ?
    ))
  `, [
    session.id,
    session.name,
    session.projectPath,
    JSON.stringify(session.initCommands || []),
    session.notifyOnComplete ? 1 : 0,
    session.remark,           // 新增
    session.remarkSource,     // 新增
    now,
    session.id,
    now
  ]);
  this.save();
}
```

**updateSessionConfig 扩展**:

```javascript
updateSessionConfig(id, updates) {
  const fields = [];
  const values = [];
  // ... 现有字段处理 ...
  
  // [REQ-004] 新增备注字段处理
  if (updates.remark !== undefined) {
    fields.push('remark = ?');
    values.push(updates.remark);
  }
  if (updates.remarkSource !== undefined) {
    fields.push('remark_source = ?');
    values.push(updates.remarkSource);
  }
  
  // ... 后续逻辑 ...
}
```

**getSessionConfig 扩展**:

确保返回 remark 和 remark_source 字段。

---

## 3. API 接口设计

### 3.1 扩展现有 PATCH /api/sessions/:id

**请求体**:

```json
{
  "remark": "实现用户登录功能",
  "remarkSource": "user"
}
```

**响应**:

```json
{
  "success": true,
  "session": {
    "id": "abc123...",
    "name": "会话 1",
    "remark": "实现用户登录功能",
    "remarkSource": "user",
    // ... 其他字段 ...
  }
}
```

**实现修改**:

```javascript
app.patch('/api/sessions/:id', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const updates = {};

  // ... 现有字段处理 ...

  // [REQ-004] 更新备注
  if (req.body.hasOwnProperty('remark')) {
    session.remark = req.body.remark || null;
    updates.remark = session.remark;
  }
  
  if (req.body.hasOwnProperty('remarkSource')) {
    session.remarkSource = req.body.remarkSource || null;
    updates.remarkSource = session.remarkSource;
  }

  // 同步更新数据库
  if (todoDb && Object.keys(updates).length > 0) {
    todoDb.updateSessionConfig(req.params.id, updates);
  }

  res.json({ success: true, session: session.toJSON() });
});
```

---

## 4. 文件监控机制设计

### 4.1 目录结构

```
data/
└── session_desc/           # 任务描述文件存放目录
    ├── abc123..._desc.txt  # 会话描述文件
    └── def456..._desc.txt
```

### 4.2 扫描器实现

**文件**: `server.js`

```javascript
// ============================================================
// [REQ-003] 任务描述文件扫描器
// ============================================================

const SESSION_DESC_DIR = path.join(__dirname, 'data', 'session_desc');
const SCAN_INTERVAL = 10000; // 10秒

// 确保目录存在
function ensureDescDir() {
  if (!fs.existsSync(SESSION_DESC_DIR)) {
    fs.mkdirSync(SESSION_DESC_DIR, { recursive: true });
    console.log('[SessionDesc] Created directory:', SESSION_DESC_DIR);
  }
}

// 扫描并处理描述文件
async function scanSessionDescFiles() {
  try {
    const files = fs.readdirSync(SESSION_DESC_DIR);
    const descFiles = files.filter(f => f.endsWith('_desc.txt'));
    
    for (const file of descFiles) {
      const filePath = path.join(SESSION_DESC_DIR, file);
      const sessionId = file.replace('_desc.txt', '');
      
      // 检查会话是否存在
      const session = sessions.get(sessionId);
      if (!session) {
        // 会话不存在，删除文件
        fs.unlinkSync(filePath);
        console.log(`[SessionDesc] Session ${sessionId.slice(0, 8)} not found, deleted file`);
        continue;
      }
      
      // 读取文件内容
      const content = fs.readFileSync(filePath, 'utf-8').trim();
      
      // 验证内容
      if (!content || content.length > 100) {
        fs.unlinkSync(filePath);
        console.log(`[SessionDesc] Invalid content for ${sessionId.slice(0, 8)}, deleted file`);
        continue;
      }
      
      // 检查是否有用户自定义备注（优先保留）
      if (session.remarkSource === 'user') {
        fs.unlinkSync(filePath);
        console.log(`[SessionDesc] Session ${sessionId.slice(0, 8)} has user remark, skipped`);
        continue;
      }
      
      // 更新会话备注
      session.remark = content.slice(0, 30);  // 最多30字
      session.remarkSource = 'ai';
      
      // 持久化
      if (todoDb) {
        todoDb.updateSessionConfig(sessionId, {
          remark: session.remark,
          remarkSource: 'ai'
        });
      }
      
      // 通知前端更新
      broadcastToAll({
        type: 'session_remark_update',
        sessionId: sessionId,
        remark: session.remark,
        remarkSource: 'ai'
      });
      
      // 删除文件
      fs.unlinkSync(filePath);
      console.log(`[SessionDesc] Updated remark for ${sessionId.slice(0, 8)}: ${session.remark}`);
    }
  } catch (err) {
    console.error('[SessionDesc] Scan error:', err.message);
  }
}

// 启动扫描器
function startSessionDescScanner() {
  ensureDescDir();
  setInterval(scanSessionDescFiles, SCAN_INTERVAL);
  console.log('[SessionDesc] Scanner started, interval:', SCAN_INTERVAL, 'ms');
}
```

**启动时机**: 在服务器启动后调用 `startSessionDescScanner()`。

---

## 5. 前端设计

### 5.1 输入指令替换

**文件**: `public/index.html`

```javascript
// [REQ-001] 输入指令替换
// 检测用户输入是否包含"更新CC任务描述"，自动替换为完整提示词

const TASK_DESC_KEYWORD = '更新CC任务描述';

function processUserInput(input, sessionId) {
  if (input.includes(TASK_DESC_KEYWORD)) {
    // 获取项目根目录（从当前会话的 projectPath 推断）
    const session = allSessions.find(s => s.id === sessionId);
    const projectPath = session?.projectPath || process.cwd();
    
    // 构建文件路径
    const descFilePath = `${projectPath}/data/session_desc/${sessionId}_desc.txt`;
    
    // 替换指令
    const newPrompt = input.replace(
      TASK_DESC_KEYWORD,
      `请总结本次任务至${descFilePath}中，30字内简要描述，用于快速了解本次功能`
    );
    
    return newPrompt;
  }
  return input;
}
```

**集成位置**: 在发送输入到后端之前调用此函数。

### 5.2 会话列表备注展示

**修改 refreshSessions 函数**:

```javascript
listEl.innerHTML = sessions.map(session => {
  const statusClass = session.status === 'active' ? 'active-session' : session.status;
  const isNewlyCompleted = newlyCompletedSessions.has(session.id);
  const displayName = session.name || `会话 ${session.id.slice(0, 8)}`;
  const notifyIcon = session.notifyOnComplete ? '<span class="notify-icon">🔔</span>' : '';
  
  // [REQ-005] 备注显示
  let remarkHtml = '';
  if (session.remark) {
    const remarkText = session.remark;
    const displayRemark = remarkText.length > 30 ? remarkText.substring(0, 30) + '...' : remarkText;
    const sourceIcon = session.remarkSource === 'user' ? '✏️' : '🤖';
    remarkHtml = `<span class="session-remark" title="${escapeHtml(remarkText)}">${sourceIcon} ${escapeHtml(displayRemark)}</span>`;
  }
  
  // ... taskStatusHtml 处理 ...
  
  return `
    <li class="session-item ${statusClass} ...">
      <span class="status-dot ..."></span>
      <div class="session-info">
        <div class="session-name" title="${session.projectPath}">${escapeHtml(displayName)}${notifyIcon}</div>
        <div class="session-meta">
          <span class="session-status">${session.status}</span>
          ${remarkHtml}
          ${statusClass !== 'idle' ? `<span class="session-id-mini">...</span>` : ''}
          ${taskStatusHtml}
        </div>
      </div>
      ...
    </li>
  `;
}).join('');
```

### 5.3 样式添加

```css
/* [REQ-005] 会话备注样式 */
.session-remark {
  display: inline-block;
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text-muted);
  background: var(--bg-elevated);
  padding: 2px 6px;
  border-radius: 4px;
  margin-left: 8px;
  cursor: default;
}

.session-remark:hover {
  background: var(--bg-muted);
}
```

### 5.4 WebSocket 事件处理

```javascript
// [REQ-003] 监听备注更新事件
ws.onmessage = (event) => {
  const data = JSON.parse(event.data);
  
  switch (data.type) {
    case 'session_remark_update':
      // 更新本地会话数据
      const session = allSessions.find(s => s.id === data.sessionId);
      if (session) {
        session.remark = data.remark;
        session.remarkSource = data.remarkSource;
        // 刷新会话列表
        refreshSessions();
      }
      break;
    // ... 其他事件处理 ...
  }
};
```

### 5.5 会话详情备注编辑

**右键菜单新增选项**:

```javascript
// 在 showContextMenu 函数中添加
const menuItems = [
  // ... 现有选项 ...
  {
    label: '编辑备注',
    icon: 'edit',
    action: () => showEditRemarkModal(sessionId)
  }
];
```

**编辑弹窗**:

```javascript
function showEditRemarkModal(sessionId) {
  const session = allSessions.find(s => s.id === sessionId);
  const currentRemark = session?.remark || '';
  
  // 使用现有弹窗组件或创建新弹窗
  const newRemark = prompt('编辑会话备注（最多100字）:', currentRemark);
  
  if (newRemark !== null) {
    // 发送更新请求
    fetch(`${API_BASE}/api/sessions/${sessionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        remark: newRemark.slice(0, 100) || null,
        remarkSource: newRemark ? 'user' : null
      })
    })
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        // 更新本地数据
        const session = allSessions.find(s => s.id === sessionId);
        if (session) {
          session.remark = data.session.remark;
          session.remarkSource = data.session.remarkSource;
        }
        refreshSessions();
      }
    });
  }
}
```

---

## 6. 通知系统扩展

### 6.1 修改 buildSingleNotifyContent

**文件**: `server.js`

```javascript
function buildSingleNotifyContent(session, task, sessionUrl) {
  const sessionName = session.name || `会话 ${session.id.slice(0, 8)}`;
  const taskProgress = task ? formatTaskProgress(task) : '';
  
  // [REQ-006] 添加备注信息
  const remark = session.remark ? `\n**备注**: ${session.remark}` : '';
  
  return { 
    sessionName, 
    sessionUrl, 
    taskProgress, 
    sessionId: session.id,
    remark: session.remark  // 新增
  };
}
```

### 6.2 修改通知模板

**企业微信通知**:

```javascript
const content = isMerged
  ? notifyData.content
  : `## ✅ CC 会话任务完成

**会话名称**: ${notifyData.sessionName}
**会话ID**: \`${notifyData.sessionId?.slice(0, 8) || ''}\`
${notifyData.remark ? `**备注**: ${notifyData.remark}\n` : ''}
**访问地址**: [点击查看](${notifyData.sessionUrl})

<${notifyData.sessionUrl}>

> 任务已完成，请查看结果`;
```

**钉钉通知**:

类似修改，在内容中添加备注字段。

---

## 7. 错误处理与边界情况

### 7.1 文件读取失败
- 捕获异常，记录日志，不中断扫描循环
- 文件损坏时删除文件

### 7.2 会话不存在
- 检测到描述文件但对应会话已终止
- 直接删除描述文件

### 7.3 备注冲突
- 用户备注优先于 AI 备注
- AI 备注不会覆盖用户备注

### 7.4 内容验证
- 空内容：跳过并删除文件
- 超长内容（>100字）：跳过并删除文件
- 截断到30字存储

---

## 8. 性能考虑

### 8.1 文件扫描开销
- 每次扫描遍历目录，复杂度 O(n)
- 预期描述文件数量 < 50，单次扫描 < 10ms
- 10秒间隔足够，不影响主线程

### 8.2 前端刷新
- 备注更新通过 WebSocket 推送，避免轮询
- 仅更新受影响的会话，不刷新整个列表

---

## 9. 测试要点

### 9.1 单元测试
- Session 类 remark 属性读写
- 数据库 remark 字段持久化
- 文件扫描器逻辑

### 9.2 集成测试
- 创建描述文件 → 会话备注更新
- 用户输入指令替换
- 备注在通知中显示

### 9.3 边界测试
- 会话终止后描述文件清理
- 用户备注不被 AI 备注覆盖
- 超长备注截断
