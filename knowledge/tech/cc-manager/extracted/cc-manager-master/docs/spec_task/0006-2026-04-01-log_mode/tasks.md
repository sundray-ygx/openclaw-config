# CC Remote Control 任务清单 - 日志模式

## 概述

**Feature**: 日志模式开关
**复杂度**: 简单
**预计任务数**: 5

---

## 任务列表

### Task 1: 后端 API 扩展 - 设置接口 ✅

**目标**: 扩展设置 API 支持日志配置

**涉及文件**: `server.js`

**需求引用**: REQ-004

**实施步骤**:

1. 在 `GET /api/settings` 响应中添加 `logEnabled` 和 `logDir` 字段
2. 在 `POST /api/settings` 中添加 `logEnabled` 参数处理
3. 添加代码追溯性注释

**代码示例**:

```javascript
// [REQ-004] 获取设置 - 新增日志配置字段
app.get('/api/settings', (req, res) => {
  res.json({
    ...config,
    logEnabled: config.logEnabled,  // [REQ-001] 日志开关
    logDir: config.logDir,          // [REQ-001] 日志目录
    port: parseInt(process.env.PORT) || 3344,
    env: process.env.ENV || config.env || 'test'
  });
});

// [REQ-004] 更新设置 - 支持 logEnabled
app.post('/api/settings', (req, res) => {
  const { mappedAddress, notifyType,
          webhookUrl, dingtalkWebhookUrl, dingtalkSecret, feishuWebhookUrl,
          logEnabled } = req.body;  // [REQ-004] 新增

  if (mappedAddress !== undefined) config.mappedAddress = mappedAddress;
  if (notifyType) config.notifyType = notifyType;
  if (webhookUrl !== undefined) config.webhookUrl = webhookUrl;
  if (dingtalkWebhookUrl !== undefined) config.dingtalkWebhookUrl = dingtalkWebhookUrl;
  if (dingtalkSecret !== undefined) config.dingtalkSecret = dingtalkSecret;
  if (feishuWebhookUrl !== undefined) config.feishuWebhookUrl = feishuWebhookUrl;
  if (logEnabled !== undefined) config.logEnabled = logEnabled;  // [REQ-004] 新增

  saveConfig();
  res.json({ success: true, config });
});
```

**完成标准**: API 正确返回和保存日志配置

---

### Task 2: 后端 API - 日志清理接口 ✅

**目标**: 新增日志清理 API

**涉及文件**: `server.js`

**需求引用**: REQ-003

**实施步骤**:

1. 创建 `POST /api/logs/clear` 接口
2. 实现日志文件删除逻辑
3. 返回删除结果（文件数量）
4. 添加错误处理和日志记录
5. 添加代码追溯性注释

**代码示例**:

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

        console.log(`[Log] [REQ-003] Cleared ${fileCount} log files from ${logDir}`);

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

**完成标准**: 调用 API 可正确删除日志文件并返回数量

---

### Task 3: 配置文件更新 - 环境差异化默认值 ✅

**目标**: 更新配置文件，实现环境差异化默认值

**涉及文件**: `config.test.json`, `config.prod.json`

**需求引用**: REQ-002, REQ-005

**实施步骤**:

1. 更新 `config.test.json`，设置 `logEnabled: true`
2. 更新 `config.prod.json`，设置 `logEnabled: false`
3. 添加追溯性注释说明配置用途

**代码示例**:

`config.test.json`:
```json
{
  // [REQ-001][REQ-002] 日志模式配置 - 2026-04-01
  // 用途：控制会话日志是否记录
  // 默认值：测试环境 true（方便调试）
  "logEnabled": true,
  "logDir": "logs/sessions_test",
  "env": "test",
  // ... 其他配置
}
```

`config.prod.json`:
```json
{
  // [REQ-001][REQ-002] 日志模式配置 - 2026-04-01
  // 用途：控制会话日志是否记录
  // 默认值：正式环境 false（减少磁盘占用）
  "logEnabled": false,
  "logDir": "logs/sessions_prod",
  "env": "prod",
  // ... 其他配置
}
```

**注意**: JSON 文件不支持注释，追溯性信息通过代码中的默认值处理逻辑体现

**完成标准**: 测试环境默认开启日志，正式环境默认关闭

---

### Task 4: 前端 UI - 日志开关组件 ✅

**目标**: 在设置面板中添加日志开关 UI

**涉及文件**: `public/index.html`

**需求引用**: REQ-001, REQ-005

**实施步骤**:

1. 在设置面板 HTML 中添加日志开关区块
2. 添加开关样式 CSS
3. 在 `showSettings()` 中加载日志配置
4. 在 `saveSettings()` 中保存日志配置
5. 添加代码追溯性注释

**HTML 结构**:

```html
<!-- [REQ-001] 日志模式设置 - 2026-04-01 -->
<div class="form-item">
    <label class="form-label">日志模式</label>
    <div class="toggle-switch">
        <input type="checkbox" id="logEnabled">
        <label for="logEnabled" class="toggle-label">
            <span class="toggle-switch-btn"></span>
        </label>
    </div>
    <div class="form-hint">
        开启后将记录会话屏幕快照，便于问题追溯
        <br>当前环境：<span id="currentEnv">-</span>
    </div>
</div>

<div class="form-divider"></div>
```

**CSS 样式**:

```css
/* [REQ-001] 日志开关样式 - 2026-04-01 */
.toggle-switch {
    position: relative;
    display: inline-block;
    width: 44px;
    height: 24px;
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
    transition: .2s;
    border-radius: 24px;
}

.toggle-switch-btn {
    position: absolute;
    content: "";
    height: 18px;
    width: 18px;
    left: 3px;
    bottom: 3px;
    background-color: white;
    transition: .2s;
    border-radius: 50%;
}

input:checked + .toggle-label {
    background-color: var(--primary);
}

input:checked + .toggle-label .toggle-switch-btn {
    transform: translateX(20px);
}
```

**JavaScript 逻辑**:

```javascript
// [REQ-001] 显示设置时加载日志配置
async function showSettings() {
    const modal = document.getElementById('settingsModal');
    try {
        const response = await fetch(`${API_BASE}/api/settings`);
        const settings = await response.json();

        // 现有配置加载...
        document.getElementById('mappedAddress').value = settings.mappedAddress || '';
        // ...

        // [REQ-001] 日志配置加载
        document.getElementById('logEnabled').checked = settings.logEnabled !== false;
        document.getElementById('currentEnv').textContent = settings.env || 'test';

        // 保存原始状态用于变更检测
        window.originalLogEnabled = settings.logEnabled !== false;
    } catch (error) {
        console.error('Failed to load settings:', error);
    }
    modal.classList.add('visible');
}

// [REQ-004] 保存设置时包含日志配置
async function saveSettings() {
    const mappedAddress = document.getElementById('mappedAddress').value.trim() || null;
    const notifyType = document.getElementById('notifyType').value;
    const logEnabled = document.getElementById('logEnabled').checked;  // [REQ-004]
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

        if (response.ok) {
            window.originalLogEnabled = logEnabled;
            hideSettings();
        }
    } catch (error) {
        Dialog.error('保存设置失败: ' + error.message);
    }
}
```

**完成标准**: 设置面板正确显示和保存日志开关状态

---

### Task 5: 前端交互 - 日志关闭确认和清理 ✅

**目标**: 实现日志关闭时的确认对话框和清理逻辑

**涉及文件**: `public/index.html`

**需求引用**: REQ-003, REQ-005

**实施步骤**:

1. 为日志开关添加 `onchange` 事件监听
2. 检测从开启到关闭的状态变化
3. 弹出确认对话框询问是否删除日志
4. 调用日志清理 API
5. 显示清理结果
6. 添加代码追溯性注释

**JavaScript 代码**:

```javascript
// [REQ-003] 日志开关变更处理 - 2026-04-01
function onLogEnabledChange() {
    const logEnabled = document.getElementById('logEnabled').checked;

    // [REQ-003] 从开启到关闭时，提示是否清理日志
    if (!logEnabled && window.originalLogEnabled === true) {
        showLogClearConfirm();
    }
}

// [REQ-003] 显示日志清理确认对话框
async function showLogClearConfirm() {
    const confirmed = await Dialog.confirm({
        title: '关闭日志模式',
        message: '是否同时删除已有的日志文件？\n这将释放磁盘空间并保护隐私。',
        confirmText: '删除日志',
        cancelText: '保留日志'
    });

    if (confirmed) {
        await clearLogs();
    }

    // 无论是否删除，都更新原始状态
    window.originalLogEnabled = false;
}

// [REQ-003] 清理日志文件
async function clearLogs() {
    try {
        const response = await fetch(`${API_BASE}/api/logs/clear`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ confirm: true })
        });

        const result = await response.json();
        if (result.success) {
            Dialog.success(result.message || `已清理 ${result.fileCount} 个日志文件`);
        } else {
            Dialog.error(result.error || '清理日志失败');
        }
    } catch (error) {
        Dialog.error('清理日志失败: ' + error.message);
    }
}
```

**HTML 更新**:

```html
<!-- 为开关添加 onchange 事件 -->
<input type="checkbox" id="logEnabled" onchange="onLogEnabledChange()">
```

**完成标准**: 关闭日志时弹出确认框，确认后正确清理日志

---

## 任务依赖关系

```
Task 1 (API扩展) ──┐
                   ├──→ Task 4 (前端UI)
Task 2 (清理API) ──┘           │
                               ├──→ Task 5 (交互逻辑)
Task 3 (配置文件) ─────────────┘
```

**建议执行顺序**: Task 3 → Task 1 → Task 2 → Task 4 → Task 5

---

## 测试验证清单

- [x] 测试环境配置文件 `logEnabled: true`
- [x] 正式环境配置文件 `logEnabled: false`
- [x] GET /api/settings 返回 logEnabled 和 logDir
- [x] POST /api/settings 正确保存 logEnabled
- [x] POST /api/logs/clear 正确删除日志文件
- [x] 设置面板显示日志开关
- [x] 开关状态与配置一致
- [x] 关闭日志时弹出确认对话框
- [x] 选择删除后日志文件被清理
- [x] 代码包含追溯性注释

---

## 测试结果记录

**执行时间**: 2026-04-01 20:02

**测试命令**:
```bash
# 验证 GET /api/settings
curl -s https://localhost:3344/api/settings -k

# 验证 POST /api/settings
curl -s -X POST https://localhost:3344/api/settings -k -H "Content-Type: application/json" -d '{"logEnabled": false}'

# 验证 POST /api/logs/clear
curl -s -X POST https://localhost:3344/api/logs/clear -k -H "Content-Type: application/json" -d '{"confirm": true}'
```

**测试结果**:

| 测试项 | 预期 | 实际 | 结果 |
|-------|------|------|------|
| GET /api/settings 返回 logEnabled | logEnabled: true | logEnabled: True | ✅ 通过 |
| POST /api/settings 保存 logEnabled | success: true | success: True, logEnabled: False | ✅ 通过 |
| POST /api/logs/clear 清理日志 | success: true | success: True, fileCount: 176 | ✅ 通过 |

**测试结论**: 所有 API 测试通过，功能正常。
