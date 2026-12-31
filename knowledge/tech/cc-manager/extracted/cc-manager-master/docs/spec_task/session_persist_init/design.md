# CC Remote Control 设计文档

## 设计目标

实现会话配置持久化和初始化命令配置功能，确保服务重启后会话可自动恢复，并支持自定义初始化命令。

---

## 2. 架构设计

### 2.1 整体架构

```
┌─────────────────────────────────────────────────────────────┐
│                       Web UI (index.html)                    │
├─────────────────────────────────────────────────────────────┤
│                       HTTP API Layer                         │
│  POST /api/sessions     GET /api/sessions/:id               │
│  PATCH /api/sessions/:id  DELETE /api/sessions/:id          │
├─────────────────────────────────────────────────────────────┤
│                     Session Manager                          │
│  - sessions: Map<id, Session>                                │
│  - loadPersistedSessions() ← 新增                            │
│  - saveSessionConfig() ← 新增                                │
├─────────────────────────────────────────────────────────────┤
│                       Session 类                             │
│  + id, name, projectPath, initCommands ← 新增字段            │
│  + start() - 启动 PTY                                        │
│  + executeInitCommands() ← 新增方法                          │
├─────────────────────────────────────────────────────────────┤
│                   SQLite (sql.js)                            │
│  - session_configs 表 ← 新增                                 │
└─────────────────────────────────────────────────────────────┘
```

### 2.2 数据流

**创建会话流程**：
```
用户输入 → API → 创建 Session → 保存到 session_configs 表 → 启动 PTY → 执行初始化命令
```

**服务启动流程**：
```
服务启动 → 读取 session_configs 表 → 遍历创建 Session → 启动 PTY → 执行初始化命令
```

---

## 3. 数据库设计

### 3.1 新增表：session_configs

```sql
CREATE TABLE IF NOT EXISTS session_configs (
    id TEXT PRIMARY KEY,              -- 会话 ID (UUID)
    name TEXT NOT NULL,               -- 会话名称
    project_path TEXT NOT NULL,       -- 项目路径
    init_commands TEXT,               -- 初始化命令（JSON 数组）
    notify_on_complete INTEGER DEFAULT 0,  -- 完成通知开关
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
```

**字段说明**：

| 字段 | 类型 | 说明 |
|------|------|------|
| id | TEXT | 会话唯一标识，UUID 格式 |
| name | TEXT | 会话名称，用于 UI 显示 |
| project_path | TEXT | 会话工作目录 |
| init_commands | TEXT | 初始化命令列表，JSON 数组格式，如 `["cd /path", "ls"]` |
| notify_on_complete | INTEGER | 完成通知开关，0=关闭，1=开启 |
| created_at | DATETIME | 创建时间 |
| updated_at | DATETIME | 最后更新时间 |

---

## 4. API 设计

### 4.1 修改现有 API

#### POST /api/sessions

**请求体变更**：

```json
{
  "name": "我的会话",
  "notifyOnComplete": false,
  "projectPath": "D:/projects/my-project",  // 新增：可选，默认使用 nmc-shell.ps1 目录
  "initCommands": ["cd src", "npm install"]  // 新增：可选，初始化命令列表
}
```

**响应**：无变化

### 4.2 新增 API

#### PATCH /api/sessions/:id/config

更新会话配置（名称、初始化命令等）

**请求体**：

```json
{
  "name": "新名称",
  "initCommands": ["新命令1", "新命令2"]
}
```

**响应**：

```json
{
  "success": true,
  "session": { ... }
}
```

---

## 5. Session 类设计

### 5.1 新增属性

```javascript
class Session {
  constructor(id, projectPath, name = null, notifyOnComplete = false, initCommands = []) {
    this.id = id;
    this.projectPath = projectPath;
    this.name = name || `会话 ${++sessionCounter}`;
    this.notifyOnComplete = notifyOnComplete;
    this.initCommands = initCommands;  // 新增：初始化命令列表
    // ... 其他属性
  }
}
```

### 5.2 新增方法

#### executeInitCommands()

在 PTY 启动后执行初始化命令。

```javascript
async executeInitCommands() {
  if (!this.initCommands || this.initCommands.length === 0) return;

  for (const cmd of this.initCommands) {
    // 等待终端就绪（通过检测静默状态）
    await this.waitForIdle(1000);
    // 发送命令
    this.ptyProcess.write(cmd + '\r');
  }
}
```

#### waitForIdle(timeout)

等待终端进入静默状态。

```javascript
waitForIdle(timeout = 2000) {
  return new Promise((resolve) => {
    const checkIdle = () => {
      const elapsed = Date.now() - this.idleDetector.lastOutputTime;
      if (elapsed >= timeout) {
        resolve();
      } else {
        setTimeout(checkIdle, 100);
      }
    };
    checkIdle();
  });
}
```

### 5.3 修改 start() 方法

```javascript
start() {
  // ... 现有启动逻辑

  // 启动后执行初始化命令
  setTimeout(() => {
    this.executeInitCommands();
  }, 2000);  // 等待 2 秒确保 shell 就绪
}
```

---

## 6. 持久化逻辑

### 6.1 数据库操作函数

```javascript
// 保存会话配置
function saveSessionConfig(session) {
  const stmt = todoDb.db.prepare(`
    INSERT OR REPLACE INTO session_configs
    (id, name, project_path, init_commands, notify_on_complete, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
  `);
  stmt.run([
    session.id,
    session.name,
    session.projectPath,
    JSON.stringify(session.initCommands || []),
    session.notifyOnComplete ? 1 : 0
  ]);
  todoDb.save();
}

// 删除会话配置
function deleteSessionConfig(sessionId) {
  todoDb.db.run('DELETE FROM session_configs WHERE id = ?', [sessionId]);
  todoDb.save();
}

// 获取所有会话配置
function getAllSessionConfigs() {
  const result = todoDb.db.exec('SELECT * FROM session_configs');
  // ... 解析结果
}
```

### 6.2 服务启动恢复

```javascript
async function restoreSessions() {
  const configs = getAllSessionConfigs();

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
      console.log(`[Restore] Session ${config.id.slice(0, 8)} restored`);
    } catch (err) {
      console.error(`[Restore] Failed to restore session ${config.id}:`, err.message);
    }
  }
}
```

---

## 7. 前端设计

### 7.1 创建会话表单

在侧边栏创建会话区域新增：

1. **项目路径输入框**（可选）
   - 默认使用 `nmc-shell.ps1` 所在目录
   - 支持文件夹选择按钮

2. **初始化命令输入框**（可选）
   - 多行文本框，每行一条命令
   - placeholder: "输入初始化命令（每行一条）"

### 7.2 会话详情页

显示会话配置信息：
- 项目路径
- 初始化命令列表
- 支持编辑

---

## 8. 实施要点

### 8.1 关键修改点

| 文件 | 修改内容 |
|------|---------|
| server.js | 新增 session_configs 表、持久化函数、恢复逻辑 |
| server.js | 修改 Session 类构造函数和 start() 方法 |
| server.js | 修改 POST /api/sessions API |
| server.js | 新增 PATCH /api/sessions/:id/config API |
| public/index.html | 创建会话表单新增项目路径和初始化命令输入 |

### 8.2 兼容性保证

1. **API 兼容**：`POST /api/sessions` 保持向后兼容，`projectPath` 和 `initCommands` 参数可选
2. **数据兼容**：旧版数据库自动添加新表，不影响现有数据
3. **启动兼容**：若 session_configs 表为空，正常启动服务

### 8.3 错误处理

1. **持久化失败**：记录错误日志，不影响会话创建
2. **恢复失败**：跳过损坏记录，继续恢复其他会话
3. **初始化命令执行失败**：记录日志，不影响会话正常使用

---

## 9. 测试要点

1. **创建会话**：验证配置正确保存到数据库
2. **服务重启**：验证会话自动恢复
3. **删除会话**：验证数据库记录同步删除
4. **初始化命令**：验证命令按顺序执行
5. **兼容性**：验证不带新参数的 API 调用正常工作
