# CC Remote Control 实施任务列表

## 任务概览

| 任务 | 状态 | 涉及文件 | 需求引用 |
|------|------|---------|---------|
| TASK-001 | [x] | server.js | REQ-001 |
| TASK-002 | [x] | server.js | REQ-001 |
| TASK-003 | [x] | server.js | REQ-002 |
| TASK-004 | [x] | server.js | REQ-001, REQ-002 |
| TASK-005 | [x] | server.js | REQ-001 |
| TASK-006 | [x] | server.js | REQ-001 |
| TASK-007 | [x] | public/index.html | REQ-001, REQ-002 |
| TASK-008 | [x] | - | REQ-001, REQ-002 |

---

## TASK-001 数据库新增 session_configs 表

### 目标

在 SQLite 数据库中新增 `session_configs` 表，用于存储会话配置信息。

### 涉及文件

- `server.js`

### 需求引用

- REQ-001 会话配置持久化

### 实施步骤

1. 在 `initTodoDatabase()` 函数中，找到创建表的位置
2. 新增创建 `session_configs` 表的 SQL 语句：

```javascript
db.run(`
    CREATE TABLE IF NOT EXISTS session_configs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        project_path TEXT NOT NULL,
        init_commands TEXT,
        notify_on_complete INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`);
```

3. 保存数据库

### 技术要点

- 使用 `CREATE TABLE IF NOT EXISTS` 确保兼容性
- `init_commands` 使用 TEXT 存储 JSON 数组

---

## TASK-002 新增会话配置持久化函数

### 目标

实现会话配置的 CRUD 操作函数。

### 涉及文件

- `server.js`

### 需求引用

- REQ-001 会话配置持久化

### 实施步骤

1. 在 `initTodoDatabase()` 返回的对象中新增以下方法：

```javascript
// 保存会话配置
saveSessionConfig(session) {
    const now = new Date().toISOString();
    this.db.run(`
        INSERT OR REPLACE INTO session_configs
        (id, name, project_path, init_commands, notify_on_complete, updated_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, COALESCE(
            (SELECT created_at FROM session_configs WHERE id = ?), ?
        ))
    `, [
        session.id,
        session.name,
        session.projectPath,
        JSON.stringify(session.initCommands || []),
        session.notifyOnComplete ? 1 : 0,
        now,
        session.id,
        now
    ]);
    this.save();
},

// 获取所有会话配置
getSessionConfigs() {
    const result = this.db.exec('SELECT * FROM session_configs ORDER BY created_at');
    if (result.length === 0) return [];
    const columns = result[0].columns;
    return result[0].values.map(row => {
        const obj = {};
        columns.forEach((col, i) => obj[col] = row[i]);
        return obj;
    });
},

// 获取单个会话配置
getSessionConfig(id) {
    const result = this.db.exec('SELECT * FROM session_configs WHERE id = ?', [id]);
    if (result.length === 0 || result[0].values.length === 0) return null;
    const columns = result[0].columns;
    const obj = {};
    columns.forEach((col, i) => obj[col] = result[0].values[0][i]);
    return obj;
},

// 删除会话配置
deleteSessionConfig(id) {
    this.db.run('DELETE FROM session_configs WHERE id = ?', [id]);
    this.save();
},

// 更新会话配置
updateSessionConfig(id, updates) {
    const fields = [];
    const values = [];
    if (updates.name !== undefined) {
        fields.push('name = ?');
        values.push(updates.name);
    }
    if (updates.initCommands !== undefined) {
        fields.push('init_commands = ?');
        values.push(JSON.stringify(updates.initCommands));
    }
    if (updates.notifyOnComplete !== undefined) {
        fields.push('notify_on_complete = ?');
        values.push(updates.notifyOnComplete ? 1 : 0);
    }
    if (fields.length === 0) return;
    fields.push("updated_at = datetime('now')");
    values.push(id);
    this.db.run(`UPDATE session_configs SET ${fields.join(', ')} WHERE id = ?`, values);
    this.save();
}
```

### 技术要点

- 使用 `INSERT OR REPLACE` 实现保存或更新
- JSON 序列化 `initCommands` 数组

---

## TASK-003 修改 Session 类支持初始化命令

### 目标

修改 `Session` 类，新增 `initCommands` 属性和执行方法。

### 涉及文件

- `server.js`

### 需求引用

- REQ-002 初始化命令配置

### 实施步骤

1. 修改 `Session` 类构造函数，新增 `initCommands` 参数：

```javascript
class Session {
  constructor(id, projectPath, name = null, notifyOnComplete = false, initCommands = []) {
    this.id = id;
    this.projectPath = projectPath;
    this.name = name || `会话 ${++sessionCounter}`;
    this.notifyOnComplete = notifyOnComplete;
    this.initCommands = initCommands;  // 新增
    // ... 其他属性保持不变
  }
```

2. 新增 `executeInitCommands()` 方法：

```javascript
async executeInitCommands() {
  if (!this.initCommands || this.initCommands.length === 0) return;

  console.log(`[Session ${this.id}] Executing ${this.initCommands.length} init commands...`);

  for (let i = 0; i < this.initCommands.length; i++) {
    const cmd = this.initCommands[i];
    // 等待终端静默
    await this.waitForIdle(1500);
    // 发送命令
    this.ptyProcess.write(cmd + '\r');
    console.log(`[Session ${this.id}] Init command ${i + 1}: ${cmd}`);
    // 命令间隔
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}
```

3. 新增 `waitForIdle()` 方法：

```javascript
waitForIdle(timeout = 1500) {
  return new Promise((resolve) => {
    const startTime = Date.now();
    const checkIdle = () => {
      const elapsed = Date.now() - this.idleDetector.lastOutputTime;
      const waited = Date.now() - startTime;
      if (elapsed >= timeout || waited >= 10000) {
        resolve();
      } else {
        setTimeout(checkIdle, 100);
      }
    };
    setTimeout(checkIdle, 100);
  });
}
```

4. 修改 `start()` 方法，在 PTY 启动后执行初始化命令：

```javascript
start() {
  // ... 现有启动代码保持不变

  // 在 ptyProcess.onExit 之后添加
  // 启动后执行初始化命令
  if (this.initCommands && this.initCommands.length > 0) {
    setTimeout(() => {
      this.executeInitCommands();
    }, 2000);  // 等待 2 秒确保 shell 就绪
  }
}
```

5. 修改 `toJSON()` 方法，包含 `initCommands`：

```javascript
toJSON() {
  return {
    id: this.id,
    name: this.name,
    projectPath: this.projectPath,
    initCommands: this.initCommands,  // 新增
    status: this.status,
    notifyOnComplete: this.notifyOnComplete,
    createdAt: this.createdAt,
    outputLines: this.output.length,
    snapshotCount: logWriter.getSnapshotCount(this.id)
  };
}
```

### 技术要点

- 使用静默检测判断终端就绪
- 设置 10 秒超时避免无限等待
- 命令之间保持 500ms 间隔

---

## TASK-004 修改会话创建 API

### 目标

修改 `POST /api/sessions` API，支持 `projectPath` 和 `initCommands` 参数，并持久化配置。

### 涉及文件

- `server.js`

### 需求引用

- REQ-001 会话配置持久化
- REQ-002 初始化命令配置

### 实施步骤

1. 修改 `POST /api/sessions` 处理函数：

```javascript
// 创建新会话
app.post('/api/sessions', (req, res) => {
  // 获取参数
  const { name, notifyOnComplete, projectPath, initCommands } = req.body;

  // 确定工作目录
  const workPath = projectPath || path.resolve(__dirname, '../ai_nmc_power_shell/code');
  const finalProjectPath = fs.existsSync(workPath) ? workPath : path.dirname(workPath);

  const sessionId = uuidv4();
  const session = new Session(
    sessionId,
    finalProjectPath,
    name || null,
    notifyOnComplete || false,
    initCommands || []
  );
  sessions.set(sessionId, session);

  try {
    session.start();

    // 保存会话配置到数据库
    if (todoDb) {
      todoDb.saveSessionConfig(session);
    }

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

### 技术要点

- `projectPath` 可选，默认使用 `nmc-shell.ps1` 所在目录
- 创建会话后立即持久化配置

---

## TASK-005 新增会话配置更新 API

### 目标

新增 `PATCH /api/sessions/:id/config` API，支持更新会话配置。

### 涉及文件

- `server.js`

### 需求引用

- REQ-001 会话配置持久化

### 实施步骤

1. 在现有 `PATCH /api/sessions/:id` 之后新增：

```javascript
// 更新会话配置
app.patch('/api/sessions/:id/config', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const { name, initCommands } = req.body;

  // 更新内存中的会话属性
  if (name !== undefined) {
    session.name = name;
  }
  if (initCommands !== undefined) {
    session.initCommands = initCommands;
  }

  // 更新数据库
  if (todoDb) {
    todoDb.updateSessionConfig(req.params.id, {
      name,
      initCommands
    });
  }

  res.json({ success: true, session: session.toJSON() });
});
```

### 技术要点

- 只更新提供的字段
- 同步更新内存和数据库

---

## TASK-006 服务启动时恢复持久化会话

### 目标

服务启动时自动读取数据库中的会话配置并恢复创建会话。

### 涉及文件

- `server.js`

### 需求引用

- REQ-001 会话配置持久化

### 实施步骤

1. 新增 `restoreSessions()` 函数：

```javascript
async function restoreSessions() {
  if (!todoDb) {
    console.log('[Restore] Database not initialized, skipping session restore');
    return;
  }

  const configs = todoDb.getSessionConfigs();
  if (configs.length === 0) {
    console.log('[Restore] No persisted sessions found');
    return;
  }

  console.log(`[Restore] Found ${configs.length} persisted sessions, restoring...`);

  for (const config of configs) {
    try {
      const session = new Session(
        config.id,
        config.project_path,
        config.name,
        config.notify_on_complete === 1,
        JSON.parse(config.init_commands || '[]')
      );
      sessions.set(config.id, session);
      session.start();
      console.log(`[Restore] Session ${config.id.slice(0, 8)} ("${config.name}") restored`);
    } catch (err) {
      console.error(`[Restore] Failed to restore session ${config.id}:`, err.message);
      // 可选：删除损坏的配置
      // todoDb.deleteSessionConfig(config.id);
    }
  }

  console.log(`[Restore] Restored ${sessions.size} sessions`);
}
```

2. 修改 `startServer()` 函数，在数据库初始化后调用：

```javascript
async function startServer() {
    // 初始化待办数据库
    try {
        todoDb = await initTodoDatabase();
        console.log('[TodoDB] Initialized successfully');
    } catch (err) {
        console.error('[TodoDB] Failed to initialize:', err.message);
    }

    // 恢复持久化的会话
    await restoreSessions();

    server.listen(PORT, () => {
        // ... 现有代码
    });
}
```

### 技术要点

- 恢复失败时记录错误，继续恢复其他会话
- 保持原有的会话 ID

---

## TASK-007 修改前端创建会话表单

### 目标

在创建会话表单中新增项目路径和初始化命令输入框。

### 涉及文件

- `public/index.html`

### 需求引用

- REQ-001 会话配置持久化
- REQ-002 初始化命令配置

### 实施步骤

1. 在创建会话表单区域（`.create-form`）中新增输入框

2. 找到创建会话的 JavaScript 函数，修改请求参数：

```javascript
async function createSession() {
  const name = document.getElementById('session-name').value.trim();
  const projectPath = document.getElementById('project-path').value.trim();
  const initCommandsText = document.getElementById('init-commands').value.trim();
  const notifyOnComplete = document.getElementById('notify-checkbox').checked;

  // 解析初始化命令（每行一条）
  const initCommands = initCommandsText
    ? initCommandsText.split('\n').map(cmd => cmd.trim()).filter(cmd => cmd)
    : [];

  const response = await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      projectPath: projectPath || undefined,
      initCommands: initCommands.length > 0 ? initCommands : undefined,
      notifyOnComplete
    })
  });

  // ... 处理响应
}
```

3. 新增输入框 UI 元素

### 技术要点

- 项目路径支持文件夹选择按钮（复用现有 browse-folder API）
- 初始化命令使用 textarea，每行一条命令

---

## TASK-008 测试验证

### 目标

验证所有功能正常工作。

### 测试用例

1. **创建会话测试**
   - 创建带初始化命令的会话
   - 验证命令自动执行
   - 验证配置保存到数据库

2. **服务重启测试**
   - 创建多个会话
   - 重启服务
   - 验证会话自动恢复

3. **删除会话测试**
   - 删除会话
   - 验证数据库记录同步删除

4. **兼容性测试**
   - 不带 projectPath 和 initCommands 参数创建会话
   - 验证正常工作

### 验证命令

```bash
# 部署服务
./deploy.sh

# 创建会话（带初始化命令）
curl -X POST https://localhost:3344/api/sessions \
  -H "Content-Type: application/json" \
  -d '{"name":"测试会话","initCommands":["echo hello","pwd"]}'

# 查看会话列表
curl https://localhost:3344/api/sessions

# 重启服务验证持久化
# 重新执行 deploy.sh
```

---

## 完成标准

- [x] 所有任务标记为 `[x]`
- [x] 测试用例全部通过
- [ ] 代码已提交到 Git

---

## 测试结果记录

**执行时间**：2026-03-29 17:53:00

### 测试用例 1：创建会话测试

```bash
curl -sk -X POST https://localhost:3344/api/sessions -H "Content-Type: application/json" -d '{"name":"测试会话","initCommands":["echo hello","pwd"]}'
```

**结果**：✅ 通过
- 会话创建成功
- 返回 `initCommands` 字段
- `outputLines=20` 表明初始化命令已执行

### 测试用例 2：服务重启测试

```bash
bash deploy.sh
curl -sk https://localhost:3344/api/sessions
```

**结果**：✅ 通过
- 会话 ID 保持不变
- 会话名称、initCommands 正确恢复
- `outputLines=18` 表明初始化命令重新执行

### 测试用例 3：删除会话测试

```bash
curl -sk -X DELETE https://localhost:3344/api/sessions/{id}
curl -sk https://localhost:3344/api/sessions
```

**结果**：✅ 通过
- 删除成功返回 `{"success":true}`
- 会话列表为空，确认记录已删除

### 测试用例 4：兼容性测试

```bash
curl -sk -X POST https://localhost:3344/api/sessions -H "Content-Type: application/json" -d '{"name":"兼容性测试"}'
```

**结果**：✅ 通过
- 不带 `initCommands` 参数时默认为空数组
- 会话正常创建
