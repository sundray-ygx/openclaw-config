# CC Remote Control 设计文档 - 日志模式

## 设计目标

在设置面板中添加日志开关功能，支持：
- 可视化控制日志开关
- 环境差异化默认值
- 关闭时可选删除已有日志

---

## 架构设计

### 模块关系

```
┌─────────────────────────────────────────────────────────┐
│                    前端 (index.html)                     │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐ │
│  │ 设置面板    │ → │ 日志开关    │ → │ 确认对话框  │ │
│  │ showSettings│    │ logEnabled  │    │ 日志清理    │ │
│  └─────────────┘    └─────────────┘    └─────────────┘ │
└───────────────────────────┬─────────────────────────────┘
                            │ HTTP API
                            ▼
┌─────────────────────────────────────────────────────────┐
│                    后端 (server.js)                      │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐ │
│  │ /api/settings│ → │ 配置管理    │ → │ LogWriter   │ │
│  │ GET/POST    │    │ load/save   │    │ createLog   │ │
│  └─────────────┘    └─────────────┘    └─────────────┘ │
│                      ↓                                   │
│              ┌─────────────┐                            │
│              │ 日志清理    │                            │
│              │ clearLogs   │                            │
│              └─────────────┘                            │
└───────────────────────────┬─────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────┐
│                  配置文件 (config.*.json)                │
│  logEnabled: boolean    // 日志开关                      │
│  logDir: string         // 日志目录                      │
│  env: string            // 环境标识                      │
└─────────────────────────────────────────────────────────┘
```

---

## 详细设计

### 1. 配置文件设计

#### 文件位置

- 测试环境：`config.test.json`
- 正式环境：`config.prod.json`

#### 配置项（新增注释）

```json
{
  // [REQ-001/REQ-002] 日志模式配置 - 2026-04-01
  // logEnabled: 控制会话日志是否记录
  // 默认值: test=true, prod=false
  "logEnabled": true,
  
  // logDir: 日志文件存储目录，按环境隔离
  "logDir": "logs/sessions_test",
  
  "env": "test"
}
```

---

### 2. 后端 API 设计

#### 2.1 扩展 GET /api/settings

**响应示例**：

```json
{
  "mappedAddress": "127.0.0.1:3344",
  "notifyType": "wecom",
  "webhookUrl": "...",
  
  // [REQ-004] 新增日志配置字段
  "logEnabled": true,
  "logDir": "logs/sessions_test",
  "env": "test"
}
```

#### 2.2 扩展 POST /api/settings

**请求体**：

```json
{
  "mappedAddress": "...",
  "notifyType": "wecom",
  "logEnabled": false,    // [REQ-004] 新增
  "clearLogs": true       // [REQ-003] 可选，是否清理已有日志
}
```

**响应体**：

```json
{
  "success": true,
  "config": { ... },
  "logClearResult": {           // [REQ-003] 清理结果
    "cleared": true,
    "fileCount": 15,
    "message": "已清理 15 个日志文件"
  }
}
```

#### 2.3 新增 POST /api/logs/clear

**用途**：清理当前环境的日志目录

**请求体**：

```json
{
  "confirm": true
}
```

**响应体**：

```json
{
  "success": true,
  "fileCount": 15,
  "message": "已清理 15 个日志文件"
}
```

---

### 3. 前端 UI 设计

#### 3.1 设置面板日志开关

**位置**：在"通知类型"选择器之前，新增"日志模式"区块

**HTML 结构**：

```html
<!-- 日志模式设置 [REQ-001] -->
<div class="form-item">
    <label class="form-label">日志模式</label>
    <div class="toggle-switch">
        <input type="checkbox" id="logEnabled" onchange="onLogEnabledChange()">
        <label for="logEnabled" class="toggle-label">
            <span class="toggle-inner"></span>
            <span class="toggle-switch-btn"></span>
        </label>
    </div>
    <div class="form-hint">
        开启后将记录会话屏幕快照，便于问题追溯
        <br>当前环境：<span id="currentEnv">test</span>
    </div>
</div>

<div class="form-divider"></div>
```

#### 3.2 样式设计

```css
/* [REQ-001] 日志开关样式 */
.toggle-switch {
    position: relative;
    display: inline-block;
    width: 50px;
    height: 26px;
}

.toggle-switch input {
    opacity: 0;
    width: 0;
    height: 0;
}

.toggle-label {
    position: absolute;
    cursor: pointer;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background-color: #ccc;
    transition: .3s;
    border-radius: 26px;
}

.toggle-label .toggle-inner {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    font-size: 12px;
    color: white;
    font-weight: 500;
}

.toggle-switch-btn {
    position: absolute;
    content: "";
    height: 20px;
    width: 20px;
    left: 3px;
    bottom: 3px;
    background-color: white;
    transition: .3s;
    border-radius: 50%;
}

input:checked + .toggle-label {
    background-color: var(--primary);
}

input:checked + .toggle-label .toggle-switch-btn {
    transform: translateX(24px);
}
```

#### 3.3 交互逻辑

```javascript
// [REQ-001] 日志开关变更处理
async function onLogEnabledChange() {
    const logEnabled = document.getElementById('logEnabled').checked;
    
    // [REQ-003] 从开启到关闭时，提示是否清理日志
    if (!logEnabled && originalLogEnabled === true) {
        const confirmed = await Dialog.confirm({
            title: '关闭日志模式',
            message: '是否同时删除已有的日志文件？\n这将释放磁盘空间并保护隐私。',
            confirmText: '删除日志',
            cancelText: '保留日志'
        });
        
        if (confirmed) {
            // 用户选择删除日志
            await clearLogs();
        }
    }
    
    originalLogEnabled = logEnabled;
}

// [REQ-003] 清理日志
async function clearLogs() {
    try {
        const response = await fetch(`${API_BASE}/api/logs/clear`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ confirm: true })
        });
        
        const result = await response.json();
        if (result.success) {
            Dialog.success(`已清理 ${result.fileCount} 个日志文件`);
        }
    } catch (error) {
        Dialog.error('清理日志失败: ' + error.message);
    }
}

// [REQ-001] 保存设置时包含日志配置
async function saveSettings() {
    const logEnabled = document.getElementById('logEnabled').checked;
    // ... 其他配置
    
    try {
        const response = await fetch(`${API_BASE}/api/settings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                mappedAddress,
                notifyType,
                webhookUrl,
                dingtalkWebhookUrl,
                dingtalkSecret,
                feishuWebhookUrl,
                logEnabled  // [REQ-004] 新增
            })
        });
        
        // ...
    } catch (error) {
        Dialog.error('保存设置失败: ' + error.message);
    }
}
```

---

### 4. 后端逻辑设计

#### 4.1 配置加载时环境差异化默认值

```javascript
// [REQ-002] 根据环境设置默认值
function getConfigDefaults(env) {
    return {
        logEnabled: env === 'test',  // test 默认 true, prod 默认 false
        logDir: env === 'test' ? 'logs/sessions_test' : 'logs/sessions_prod',
        env: env
    };
}

function loadConfig() {
    const currentEnv = process.env.ENV || 'test';
    const CONFIG_FILE = path.join(__dirname, `config.${currentEnv}.json`);
    
    try {
        if (fs.existsSync(CONFIG_FILE)) {
            config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
            console.log(`[Config] Loaded: ${CONFIG_FILE}`);
        } else {
            // [REQ-002] 配置文件不存在时，使用环境默认值
            config = getConfigDefaults(currentEnv);
            console.log(`[Config] Using defaults for env: ${currentEnv}`);
            saveConfig();
        }
    } catch (err) {
        console.error('[Config] Failed to load:', err.message);
        config = getConfigDefaults(currentEnv);
    }
}
```

#### 4.2 日志清理 API

```javascript
// [REQ-003] 清理日志文件
app.post('/api/logs/clear', (req, res) => {
    const { confirm } = req.body;
    
    if (!confirm) {
        return res.status(400).json({ error: '需要确认操作' });
    }
    
    const logDir = path.resolve(config.logDir || 'logs/sessions_test');
    
    if (!fs.existsSync(logDir)) {
        return res.json({ 
            success: true, 
            fileCount: 0, 
            message: '日志目录不存在' 
        });
    }
    
    try {
        let fileCount = 0;
        const files = fs.readdirSync(logDir);
        
        files.forEach(file => {
            const filePath = path.join(logDir, file);
            if (fs.statSync(filePath).isFile() && file.endsWith('.ansi')) {
                fs.unlinkSync(filePath);
                fileCount++;
            }
        });
        
        console.log(`[Log] Cleared ${fileCount} log files from ${logDir}`);
        
        res.json({
            success: true,
            fileCount,
            message: `已清理 ${fileCount} 个日志文件`
        });
    } catch (err) {
        console.error('[Log] Failed to clear logs:', err.message);
        res.status(500).json({ 
            success: false, 
            error: err.message 
        });
    }
});
```

---

## 数据流设计

### 日志开关保存流程

```
用户点击开关
    ↓
前端 onLogEnabledChange()
    ↓
判断是否从开启→关闭？
    ├─ 是 → 弹出确认对话框
    │        ├─ 选择删除 → 调用 POST /api/logs/clear
    │        └─ 选择保留 → 仅保存设置
    └─ 否 → 仅保存设置
    ↓
POST /api/settings { logEnabled }
    ↓
后端更新 config 对象
    ↓
saveConfig() 持久化到文件
    ↓
返回成功响应
```

### 配置加载流程

```
服务启动 / ENV 环境变量
    ↓
确定配置文件路径 config.{env}.json
    ↓
文件存在？
    ├─ 是 → 读取配置
    └─ 否 → 使用环境默认值（REQ-002）
    ↓
config 对象初始化完成
```

---

## 界面原型

### 设置面板（日志模式区域）

```
┌─────────────────────────────────────────────┐
│  设置                                    ×  │
├─────────────────────────────────────────────┤
│                                             │
│  日志模式                                   │
│  ┌─────┐                                   │
│  │ ●── │  开启                              │
│  └─────┘                                   │
│  开启后将记录会话屏幕快照，便于问题追溯    │
│  当前环境：test                             │
│                                             │
│  ─────────────────────────────────────────  │
│                                             │
│  映射地址                                   │
│  [127.0.0.1:3344                        ]  │
│  服务映射到公网后的访问地址...             │
│                                             │
│  ...                                        │
│                                             │
├─────────────────────────────────────────────┤
│                    [取消]  [保存]           │
└─────────────────────────────────────────────┘
```

### 关闭日志确认对话框

```
┌─────────────────────────────────────────────┐
│  ⚠️ 关闭日志模式                            │
├─────────────────────────────────────────────┤
│                                             │
│  是否同时删除已有的日志文件？               │
│  这将释放磁盘空间并保护隐私。               │
│                                             │
├─────────────────────────────────────────────┤
│           [保留日志]  [删除日志]            │
└─────────────────────────────────────────────┘
```

---

## 测试要点

### 功能测试

1. **日志开关 UI 显示**：设置面板中正确显示日志开关
2. **开关状态同步**：开关状态与配置文件一致
3. **保存设置**：修改开关后保存，配置文件正确更新
4. **环境默认值**：test 环境 logEnabled=true，prod 环境 logEnabled=false
5. **日志清理**：关闭日志时选择删除，日志文件被正确清理

### 边界测试

1. 日志目录不存在时的处理
2. 日志文件正在被写入时尝试删除
3. 无权限删除日志文件时的错误处理

### 追溯性验证

1. 配置文件中的注释是否符合追溯性要求
2. API 代码中的注释是否包含需求编号
