# CC Manager 常用提示词功能 - 任务清单

---

## 任务概览

| ID | 任务 | 涉及文件 | 状态 |
|----|------|---------|------|
| T-01 | 数据库表创建与迁移 | server.js | [x] |
| T-02 | 模板常用提示词 API | server.js | [x] |
| T-03 | 会话通用提示词 API | server.js | [x] |
| T-04 | 模板编辑弹窗扩展 - 常用提示词管理 | public/index.html | [x] |
| T-05 | 提示词编辑弹窗组件 | public/index.html | [x] |
| T-06 | 输入区域"常用"按钮 | public/index.html | [x] |
| T-07 | 提示词选择弹窗组件 | public/index.html | [x] |
| T-08 | 部署测试 | deploy.sh | [x] |

---

## T-01: 数据库表创建与迁移

**目标**: 新增 `template_common_prompts` 和 `session_common_prompts` 数据表

**涉及文件**: server.js

**实施步骤**:

1. 在 `initTodoDB()` 函数中，找到 `task_templates` 表创建后位置
2. 添加 `template_common_prompts` 表创建:
```javascript
db.run(`
    CREATE TABLE IF NOT EXISTS template_common_prompts (
        id TEXT PRIMARY KEY,
        template_id TEXT NOT NULL,
        content TEXT NOT NULL,
        scenario TEXT,
        display_order INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (template_id) REFERENCES task_templates(id) ON DELETE CASCADE
    )
`);
```

3. 添加 `session_common_prompts` 表创建:
```javascript
db.run(`
    CREATE TABLE IF NOT EXISTS session_common_prompts (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        content TEXT NOT NULL,
        scenario TEXT,
        display_order INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    )
`);
```

---

## T-02: 模板常用提示词 API

**目标**: 实现模板常用提示词的 CRUD API

**涉及文件**: server.js

**需求引用**: REQ-001

**实施步骤**:

1. 添加 GET `/api/templates/:id/common-prompts` 接口:
```javascript
app.get('/api/templates/:id/common-prompts', (req, res) => {
    const templateId = req.params.id;
    const result = db.exec(
        "SELECT * FROM template_common_prompts WHERE template_id = ? ORDER BY display_order, created_at",
        [templateId]
    );
    res.json(result[0]?.values.map(row => {
        const cols = result[0].columns;
        const obj = {};
        cols.forEach((c, i) => obj[c] = row[i]);
        return obj;
    }) || []);
});
```

2. 添加 POST `/api/templates/:id/common-prompts` 接口:
```javascript
app.post('/api/templates/:id/common-prompts', (req, res) => {
    const templateId = req.params.id;
    const { content, scenario } = req.body;
    const id = uuidv4();
    const orderResult = db.exec(
        "SELECT COALESCE(MAX(display_order), -1) + 1 FROM template_common_prompts WHERE template_id = ?",
        [templateId]
    );
    const displayOrder = orderResult[0]?.values[0]?.[0] || 0;
    db.run(
        "INSERT INTO template_common_prompts (id, template_id, content, scenario, display_order) VALUES (?, ?, ?, ?, ?)",
        [id, templateId, content, scenario, displayOrder]
    );
    saveDatabase();
    res.json({ id, template_id: templateId, content, scenario, display_order: displayOrder });
});
```

3. 添加 PUT `/api/templates/:id/common-prompts/:promptId` 接口
4. 添加 DELETE `/api/templates/:id/common-prompts/:promptId` 接口

---

## T-03: 会话通用提示词 API

**目标**: 实现会话通用提示词 API，返回合并后的提示词列表

**涉及文件**: server.js

**需求引用**: REQ-002, REQ-003

**实施步骤**:

1. 添加 GET `/api/sessions/:id/common-prompts` 接口:
   - 查询该会话绑定的任务模板ID
   - 获取模板的常用提示词
   - 获取会话的通用提示词
   - 合并返回

2. 添加 POST `/api/sessions/:id/common-prompts` 接口
3. 添加 DELETE `/api/sessions/:id/common-prompts/:promptId` 接口

---

## T-04: 模板编辑弹窗扩展 - 常用提示词管理

**目标**: 在模板编辑弹窗中添加常用提示词管理区域

**涉及文件**: public/index.html

**需求引用**: REQ-001

**实施步骤**:

1. 在模板编辑弹窗 HTML 中，步骤配置之前添加常用提示词区域
2. 添加 CSS 样式
3. 添加渲染函数 `renderTemplateCommonPrompts()`
4. 修改 `editTemplate()` 和 `saveTemplate()` 函数以处理常用提示词

**HTML 结构**:
```html
<!-- 常用提示词管理 -->
<div class="form-item">
    <div class="common-prompts-header">
        <label class="form-label">常用提示词</label>
        <button class="btn btn-sm btn-secondary" onclick="addTemplateCommonPrompt()">+ 添加</button>
    </div>
    <div class="common-prompts-list" id="templateCommonPromptsList">
        <!-- 动态渲染 -->
    </div>
</div>
```

---

## T-05: 提示词编辑弹窗组件

**目标**: 创建提示词编辑弹窗，用于添加/编辑常用提示词

**涉及文件**: public/index.html

**需求引用**: REQ-001

**实施步骤**:

1. 添加弹窗 HTML 结构
2. 添加 CSS 样式
3. 实现 `showPromptEditModal()` 和 `hidePromptEditModal()` 函数
4. 实现保存逻辑

---

## T-06: 输入区域"常用"按钮

**目标**: 在任务绑定后显示"常用"按钮

**涉及文件**: public/index.html

**需求引用**: REQ-002

**实施步骤**:

1. 在顶部栏添加"常用"按钮 HTML
2. 添加 CSS 样式（与步骤控制按钮风格一致）
3. 修改 `updateTopbarTaskInfo()` 函数，任务绑定时显示按钮
4. 实现 `showCommonPromptsPopup()` 函数

---

## T-07: 提示词选择弹窗组件

**目标**: 创建提示词选择弹窗，支持搜索、悬浮提示、键盘导航

**涉及文件**: public/index.html

**需求引用**: REQ-002, REQ-004, REQ-005

**实施步骤**:

1. 添加弹窗 HTML 结构
2. 添加 CSS 样式（搜索框、列表、标签）
3. 实现数据加载 `loadCommonPrompts()`
4. 实现搜索过滤 `filterCommonPrompts()`
5. 实现悬浮提示
6. 实现键盘导航
7. 实现选择填入 `selectCommonPrompt()`

---

## T-08: 部署测试

**目标**: 部署并验证功能

**涉及文件**: deploy.sh

**实施步骤**:

1. 执行 `bash deploy.sh`
2. 验证数据库表创建成功
3. 验证模板编辑弹窗显示常用提示词区域
4. 验证添加/编辑/删除常用提示词
5. 验证任务绑定后显示"常用"按钮
6. 验证提示词选择弹窗搜索、选择功能
