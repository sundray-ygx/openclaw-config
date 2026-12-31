# CC Manager 常用提示词功能设计文档

---

## 1. 架构概览

### 1.1 功能模块
```
┌─────────────────────────────────────────────────────────┐
│                    常用提示词功能                         │
├─────────────────┬───────────────────┬───────────────────┤
│  模板级提示词    │   会话级通用提示词  │   提示词选择器     │
│  (REQ-001)      │   (REQ-003)       │   (REQ-002,004,005)│
├─────────────────┴───────────────────┴───────────────────┤
│                      数据存储层                          │
│   template_common_prompts + session_common_prompts      │
└─────────────────────────────────────────────────────────┘
```

### 1.2 技术栈
- 后端：Node.js + Express + better-sqlite3
- 前端：原生 JavaScript + CSS
- 数据库：SQLite（扩展现有数据库）

---

## 2. 数据库设计

### 2.1 模板常用提示词表 `template_common_prompts`

```sql
CREATE TABLE IF NOT EXISTS template_common_prompts (
    id TEXT PRIMARY KEY,
    template_id TEXT NOT NULL,
    content TEXT NOT NULL,
    scenario TEXT,
    display_order INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (template_id) REFERENCES task_templates(id) ON DELETE CASCADE
);
```

| 字段 | 类型 | 说明 |
|------|------|------|
| id | TEXT | UUID 主键 |
| template_id | TEXT | 关联模板ID |
| content | TEXT | 提示词内容 |
| scenario | TEXT | 使用场景说明 |
| display_order | INTEGER | 显示顺序 |
| created_at | DATETIME | 创建时间 |

### 2.2 会话通用提示词表 `session_common_prompts`

```sql
CREATE TABLE IF NOT EXISTS session_common_prompts (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    content TEXT NOT NULL,
    scenario TEXT,
    display_order INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);
```

### 2.3 数据迁移策略
- 在 `initTodoDB()` 函数中添加表创建逻辑
- 使用 `IF NOT EXISTS` 确保幂等性
- 不影响现有数据

---

## 3. API 接口设计

### 3.1 模板常用提示词 API

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/templates/:id/common-prompts` | 获取模板的常用提示词列表 |
| POST | `/api/templates/:id/common-prompts` | 添加常用提示词 |
| PUT | `/api/templates/:id/common-prompts/:promptId` | 更新常用提示词 |
| DELETE | `/api/templates/:id/common-prompts/:promptId` | 删除常用提示词 |

**POST/PUT 请求体**:
```json
{
  "content": "提示词内容",
  "scenario": "使用场景说明"
}
```

### 3.2 会话通用提示词 API

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/sessions/:id/common-prompts` | 获取会话可用提示词（合并模板+通用） |
| POST | `/api/sessions/:id/common-prompts` | 添加通用提示词 |
| DELETE | `/api/sessions/:id/common-prompts/:promptId` | 删除通用提示词 |

**GET 响应结构**:
```json
{
  "templatePrompts": [
    { "id": "...", "content": "...", "scenario": "...", "type": "template" }
  ],
  "sessionPrompts": [
    { "id": "...", "content": "...", "scenario": "...", "type": "session" }
  ]
}
```

---

## 4. 前端组件设计

### 4.1 模板编辑弹窗扩展

**位置**: 在"步骤配置"区域之前，新增"常用提示词"区域

```
┌──────────────────────────────────────┐
│ 模板名称: [                    ]     │
│ 类型描述: [                    ]     │
│ 引导后动作: [下拉选择]               │
├──────────────────────────────────────┤
│ 常用提示词                    [+添加] │
│ ┌──────────────────────────────────┐ │
│ │ 💡 检查代码风格           [编辑][删除] │
│ │    场景: 代码审查时使用           │ │
│ │ 💡 补充单元测试           [编辑][删除] │
│ │    场景: 功能完成后补充测试       │ │
│ └──────────────────────────────────┘ │
├──────────────────────────────────────┤
│ 步骤配置                             │
│ ...                                  │
└──────────────────────────────────────┘
```

### 4.2 提示词编辑弹窗

```
┌──────────────────────────────────────┐
│ 编辑常用提示词                   [×] │
├──────────────────────────────────────┤
│ 提示词内容                           │
│ ┌──────────────────────────────────┐ │
│ │                                  │ │
│ │  (多行文本输入)                  │ │
│ │                                  │ │
│ └──────────────────────────────────┘ │
│ 使用场景                             │
│ ┌──────────────────────────────────┐ │
│ │                                  │ │
│ └──────────────────────────────────┘ │
├──────────────────────────────────────┤
│              [取消] [保存]           │
└──────────────────────────────────────┘
```

### 4.3 输入区域"常用"按钮

**位置**: 在顶部栏 `topbarTaskInfo` 附近，或步骤控制按钮区域

```html
<span class="common-prompts-btn" onclick="showCommonPromptsPopup()">
    📝 常用
</span>
```

### 4.4 提示词选择弹窗

```
┌──────────────────────────────────────┐
│ 常用提示词                       [×] │
├──────────────────────────────────────┤
│ 🔍 [搜索提示词...              ]     │
├──────────────────────────────────────┤
│ ┌──────────────────────────────────┐ │
│ │ 📋 检查代码风格         [模板]    │ │
│ │    ↳ 代码审查时使用              │ │
│ ├──────────────────────────────────┤ │
│ │ 📋 补充单元测试         [模板]    │ │
│ │    ↳ 功能完成后补充测试          │ │
│ ├──────────────────────────────────┤ │
│ │ ⭐ 格式化输出           [通用]    │ │
│ │    ↳ 需要结构化输出时使用        │ │
│ └──────────────────────────────────┘ │
│              (滚动区域)              │
└──────────────────────────────────────┘
```

**交互特性**:
- 悬浮显示完整 scenario（tooltip）
- 模糊搜索：匹配 content 和 scenario
- 键盘导航：↑↓ 选择，Enter 确认，Esc 关闭
- 最多显示 8 条，超出滚动

---

## 5. 核心流程

### 5.1 添加常用提示词流程

```
用户点击"添加提示词"
    → 弹出编辑弹窗
    → 填写 content + scenario
    → 点击保存
    → POST /api/templates/:id/common-prompts
    → 更新前端列表
```

### 5.2 选择提示词流程

```
用户点击"常用"按钮
    → GET /api/sessions/:id/common-prompts
    → 渲染弹窗（合并模板+通用提示词）
    → 用户搜索/浏览
    → 点击选择
    → 填入命令输入框
    → 关闭弹窗
```

---

## 6. 文件修改清单

| 文件 | 修改内容 |
|------|---------|
| server.js | 新增数据表、API 路由 |
| public/index.html | 模板编辑弹窗扩展、提示词选择弹窗、CSS 样式 |

---

## 7. 风险与约束

### 7.1 兼容性
- 新增数据表不影响现有功能
- 模板编辑 UI 扩展不破坏现有布局

### 7.2 性能
- 提示词列表通常 < 20 条，搜索性能无忧
- 弹窗按需加载，不影响页面初始化

### 7.3 边界情况
- 未绑定任务的会话：不显示"常用"按钮
- 模板无常用提示词：显示空状态提示
- 搜索无结果：显示"无匹配提示词"
