# [CC Remote Control] 会话文件树设计文档

## 1. 系统设计目标

在现有终端会话界面中集成文件树面板，实现：
- 可缩放的文件目录浏览
- 时间戳与名称过滤
- Markdown 文件编辑
- Git 版本对比

---

## 2. 整体架构

### 2.1 布局结构

```
┌─────────────────────────────────────────────────────────────────────┐
│ .layout                                                              │
├──────────┬──────────────────────────────────────────────────────────┤
│ .sidebar │ .main-wrapper (margin-left: 260px)                       │
│ (260px)  │ ┌────────────────────────────────────────────────────┐  │
│          │ │ .topbar (现有，不变)                                │  │
│          │ ├────────────────────────────────────────────────────┤  │
│          │ │ .page-content                                      │  │
│          │ │ ┌──────────────────────────────────────────────┐   │  │
│          │ │ │ .terminal-card (新增 flex 布局)               │   │  │
│          │ │ │ ┌────────────┬───────────────────────────────┐│   │  │
│          │ │ │ │.file-panel │ .terminal-wrapper             ││   │  │
│          │ │ │ │ (可折叠)   │ (flex: 1)                     ││   │  │
│          │ │ │ │            │ ┌───────────────────────────┐ ││   │  │
│          │ │ │ │            │ │ .tab-bar (新增)           │ ││   │  │
│          │ │ │ │            │ ├───────────────────────────┤ ││   │  │
│          │ │ │ │            │ │ .tab-content              │ ││   │  │
│          │ │ │ │            │ │ ├─ .session-tab           │ ││   │  │
│          │ │ │ │            │ │ └─ .markdown-tab           │ ││   │  │
│          │ │ │ │            │ └───────────────────────────┘ ││   │  │
│          │ │ │ │            │                               ││   │  │
│          │ │ │ └────────────┴───────────────────────────────┘│   │  │
│          │ │ └──────────────────────────────────────────────┘   │  │
│          │ └────────────────────────────────────────────────────┘  │
└──────────┴──────────────────────────────────────────────────────────┘
```

### 2.2 组件层次

```
index.html
├── .terminal-card (改造)
│   ├── .file-panel (新增：文件树面板)
│   │   ├── .file-panel-toolbar
│   │   │   ├── .project-dir-selector [REQ-006] 项目目录选择器
│   │   │   │   ├── .project-dir-name (显示目录名)
│   │   │   │   └── .project-dir-dropdown (目录切换弹窗)
│   │   │   ├── 折叠/展开按钮
│   │   │   ├── 时间戳下拉选择器
│   │   │   ├── 搜索框
│   │   │   └── 添加时间戳按钮
│   │   ├── .file-panel-tree (文件树)
│   │   └── .file-panel-resize-handle (拖拽分隔条)
│   └── .terminal-wrapper (新增：终端容器)
│       ├── .tab-bar (新增：Tab 栏)
│       │   ├── .tab-item.session (会话)
│       │   └── .tab-item.markdown (Markdown 文档，动态)
│       └── .tab-content (Tab 内容区)
│           ├── .session-tab (会话内容)
│           └── .markdown-tab (Markdown 内容，动态)
```

---

## 3. 数据模型

### 3.1 文件树数据结构

```typescript
// 文件/目录节点
interface FileNode {
  name: string;           // 文件/目录名
  path: string;           // 相对路径
  type: 'file' | 'dir';   // 类型
  mtime: number;          // 修改时间戳 (ms)
  size?: number;          // 文件大小 (bytes)
  children?: FileNode[];  // 子节点（目录时）
  expanded?: boolean;     // 展开状态
}

// 时间戳记录
interface TimestampRecord {
  id: string;             // 唯一 ID
  label: string;          // 显示标签 (YYYY-MM-DD HH:mm:ss)
  timestamp: number;      // 时间戳 (ms)
  createdAt: number;      // 创建时间
}

// 过滤状态
interface FilterState {
  activeTimestamp: string | null;  // 当前激活的时间戳 ID
  nameKeyword: string;             // 名称过滤关键词
}
```

### 3.2 localStorage 存储

```javascript
// Key: 'cc_file_tree_timestamps'
// Value: JSON.stringify(TimestampRecord[])

// Key: 'cc_file_tree_panel_state'
// Value: JSON.stringify({ width: number, collapsed: boolean })
```

---

## 4. API 设计

### 4.1 文件树接口

#### GET /api/files/tree

获取项目目录树结构。

**请求参数**：
```json
{
  "sessionId": "string",      // 会话 ID
  "path": "string?",          // 可选，子目录路径，默认根目录
  "depth": "number?"          // 可选，递归深度，默认 3
}
```

**响应**：
```json
{
  "success": true,
  "data": {
    "name": "project-root",
    "path": "",
    "type": "dir",
    "mtime": 1713782400000,
    "children": [
      {
        "name": "src",
        "path": "src",
        "type": "dir",
        "mtime": 1713782300000,
        "children": []
      },
      {
        "name": "README.md",
        "path": "README.md",
        "type": "file",
        "mtime": 1713782200000,
        "size": 1024
      }
    ]
  }
}
```

#### GET /api/files/content

获取文件内容。

**请求参数**：
```json
{
  "sessionId": "string",
  "path": "string"
}
```

**响应**：
```json
{
  "success": true,
  "data": {
    "content": "# README\n\nContent here...",
    "encoding": "utf-8"
  }
}
```

#### POST /api/files/save

保存文件内容。

**请求体**：
```json
{
  "sessionId": "string",
  "path": "string",
  "content": "string"
}
```

### 4.2 Git 接口

#### GET /api/git/commits

获取文件提交历史。

**请求参数**：
```json
{
  "sessionId": "string",
  "path": "string?",
  "limit": "number?"  // 默认 20
}
```

**响应**：
```json
{
  "success": true,
  "data": [
    {
      "hash": "abc1234",
      "message": "feat: add new feature",
      "author": "user",
      "date": "2026-04-22T10:00:00Z"
    }
  ]
}
```

#### GET /api/git/diff

获取文件版本差异。

**请求参数**：
```json
{
  "sessionId": "string",
  "path": "string",
  "commitHash": "string"
}
```

**响应**：
```json
{
  "success": true,
  "data": {
    "oldContent": "原始内容",
    "newContent": "新内容",
    "diff": "@@ -1,3 +1,3 @@\n-old line\n+new line\n"
  }
}
```

#### GET /api/session/project-path [REQ-006]

获取会话的项目目录路径。

**请求参数**：
```json
{
  "sessionId": "string"
}
```

**响应**：
```json
{
  "success": true,
  "data": {
    "projectPath": "D:/work/code/claude_code/cc_remote_ctrl",
    "projectName": "cc_remote_ctrl"
  }
}
```

#### PUT /api/session/project-path [REQ-006]

更新会话的项目目录路径。

**请求体**：
```json
{
  "sessionId": "string",
  "projectPath": "D:/work/code/other_project"
}
```

**响应**：
```json
{
  "success": true,
  "data": {
    "projectPath": "D:/work/code/other_project",
    "projectName": "other_project"
  }
}
```

**错误响应**：
```json
{
  "success": false,
  "error": "目录不存在: D:/work/code/other_project"
}
```

---

## 5. 前端组件设计

### 5.1 文件树面板组件

```javascript
class FileTreePanel {
  constructor(container, options) {
    this.container = container;
    this.sessionId = options.sessionId;
    this.projectPath = options.projectPath;
    this.treeData = null;
    this.filterState = { activeTimestamp: null, nameKeyword: '' };
    this.timestamps = this.loadTimestamps();
    this.panelState = this.loadPanelState();
  }

  // 初始化渲染
  render() {}

  // 加载目录树
  async loadTree(path = '') {}

  // 渲染树节点
  renderTree(nodes, container) {}

  // 切换目录展开/收起
  toggleDir(node) {}

  // 应用时间戳过滤
  applyTimestampFilter(timestampId) {}

  // 应用名称过滤
  applyNameFilter(keyword) {}

  // 计算过滤后的树（仅保留符合条件的文件及其上级目录链）
  getFilteredTree(nodes, predicate) {}

  // 处理文件点击
  handleFileClick(node) {}

  // 处理右键菜单
  handleContextMenu(node, event) {}

  // 拖拽调整宽度
  handleResize(event) {}

  // localStorage 操作
  loadTimestamps() {}
  saveTimestamps() {}
  loadPanelState() {}
  savePanelState() {}
}
```

### 5.5 项目目录选择器组件 [REQ-006]

```javascript
class ProjectDirSelector {
  constructor(container, options) {
    this.container = container;
    this.sessionId = options.sessionId;
    this.projectPath = options.projectPath;
    this.projectName = path.basename(projectPath);
  }

  // 渲染目录选择器
  render() {
    return `
      <div class="project-dir-selector" onclick="showProjectDirDialog()">
        <svg class="folder-icon" width="14" height="14">...</svg>
        <span class="project-dir-name">${this.projectName}</span>
        <svg class="chevron-icon" width="12" height="12">...</svg>
      </div>
    `;
  }

  // 显示目录配置弹窗
  showProjectDirDialog() {}

  // 切换项目目录
  async switchProjectDir(newPath) {}

  // 验证目录路径
  async validatePath(path) {}

  // 更新显示
  updateDisplay(newPath) {}
}
```

**HTML 结构**：

```html
<!-- 项目目录选择器 - 位于文件树工具栏顶部 -->
<div class="project-dir-selector" id="projectDirSelector" onclick="showProjectDirDialog()">
  <svg class="folder-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
  </svg>
  <span class="project-dir-name" id="projectDirName">cc_remote_ctrl</span>
  <svg class="chevron-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
    <polyline points="6 9 12 15 18 9"/>
  </svg>
</div>

<!-- 项目目录配置弹窗 -->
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
        <div class="current-path" id="currentProjectPath">D:/work/code/claude_code/cc_remote_ctrl</div>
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

### 5.2 Tab 页管理器

```javascript
class TabManager {
  constructor(container) {
    this.container = container;
    this.tabs = [{ id: 'session', label: '会话', closable: false }];
    this.activeTabId = 'session';
  }

  // 添加 Tab
  addTab(id, label, content) {}

  // 切换 Tab
  switchTab(id) {}

  // 关闭 Tab
  closeTab(id) {}

  // 检查是否有未保存的修改
  hasUnsavedChanges() {}
}
```

### 5.3 Markdown 编辑器组件

```javascript
class MarkdownEditor {
  constructor(container, options) {
    this.container = container;
    this.filePath = options.filePath;
    this.content = '';
    this.isDirty = false;
    this.mode = 'view'; // 'view' | 'edit'
  }

  // 加载文件
  async load() {}

  // 渲染预览
  renderPreview() {}

  // 切换编辑模式
  toggleMode() {}

  // 保存文件
  async save() {}

  // 处理内容变更
  handleContentChange(newContent) {}
}
```

### 5.4 Git Diff 视图组件

```javascript
class GitDiffView {
  constructor(container, options) {
    this.container = container;
    this.filePath = options.filePath;
    this.commitHash = options.commitHash;
  }

  // 加载 diff 数据
  async load() {}

  // 渲染 diff 视图
  renderDiff(diffData) {}

  // 恢复到此版本
  async restoreVersion() {}
}
```

---

## 6. 界面设计

### 6.1 文件树面板样式

```css
/* 文件树面板容器 */
.file-panel {
  width: 280px;
  min-width: 200px;
  max-width: 500px;
  background: var(--bg-surface);
  border-right: 1px solid var(--border-light);
  display: flex;
  flex-direction: column;
  transition: width 0.2s ease;
}

.file-panel.collapsed {
  width: 40px;
  min-width: 40px;
}

/* 文件树工具栏 */
.file-panel-toolbar {
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-light);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.file-panel-toolbar-top {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* 搜索框 */
.file-search-input {
  flex: 1;
  padding: 6px 10px;
  border: 1px solid var(--border-medium);
  border-radius: var(--radius-md);
  font-size: 0.8rem;
  background: var(--bg-base);
}

/* 时间戳选择器 */
.timestamp-selector {
  display: flex;
  align-items: center;
  gap: 6px;
}

.timestamp-dropdown {
  flex: 1;
  padding: 6px 8px;
  border: 1px solid var(--border-medium);
  border-radius: var(--radius-md);
  font-size: 0.75rem;
}

/* 文件树 */
.file-tree {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
}

.tree-node {
  display: flex;
  align-items: center;
  padding: 4px 8px;
  cursor: pointer;
  border-radius: var(--radius-sm);
  font-size: 0.85rem;
}

.tree-node:hover {
  background: var(--bg-elevated);
}

.tree-node.selected {
  background: var(--primary-light);
}

.tree-node-icon {
  width: 16px;
  height: 16px;
  margin-right: 6px;
  flex-shrink: 0;
}

.tree-node-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 文件类型图标颜色 */
.tree-node-icon.file-md { color: #083fa1; }
.tree-node-icon.file-js { color: #f7df1e; }
.tree-node-icon.file-json { color: #cbcb41; }
.tree-node-icon.dir { color: var(--text-muted); }

/* 拖拽分隔条 */
.file-panel-resize-handle {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  cursor: col-resize;
  background: transparent;
}

.file-panel-resize-handle:hover {
  background: var(--primary);
}

/* [REQ-006] 项目目录选择器 */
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
}

.project-dir-selector .chevron-icon {
  color: var(--text-muted);
  transition: transform 0.15s;
}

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
  font-family: monospace;
  font-size: 0.8rem;
  word-break: break-all;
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

.project-dir-dialog input {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid var(--border-medium);
  border-radius: var(--radius-md);
  font-size: 0.9rem;
  background: var(--bg-base);
  color: var(--text-primary);
}

.project-dir-dialog input:focus {
  border-color: var(--primary);
  outline: none;
  box-shadow: 0 0 0 2px var(--primary-muted);
}
```

### 6.2 Tab 栏样式

```css
/* Tab 栏 */
.tab-bar {
  display: flex;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border-light);
  padding: 0 12px;
}

.tab-item {
  padding: 10px 16px;
  font-size: 0.85rem;
  color: var(--text-secondary);
  border-bottom: 2px solid transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
  transition: all 0.15s;
}

.tab-item:hover {
  color: var(--text-primary);
  background: var(--bg-muted);
}

.tab-item.active {
  color: var(--primary);
  border-bottom-color: var(--primary);
}

.tab-item .close-btn {
  width: 16px;
  height: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  opacity: 0;
  transition: opacity 0.15s;
}

.tab-item:hover .close-btn {
  opacity: 1;
}

.tab-item .close-btn:hover {
  background: var(--bg-muted);
}
```

### 6.3 Markdown 编辑器样式

```css
/* Markdown 编辑器容器 */
.markdown-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.markdown-toolbar {
  display: flex;
  gap: 4px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-light);
  background: var(--bg-elevated);
}

.markdown-toolbar-btn {
  padding: 6px 10px;
  border: none;
  background: transparent;
  cursor: pointer;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
}

.markdown-toolbar-btn:hover {
  background: var(--bg-muted);
  color: var(--text-primary);
}

.markdown-content {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
}

/* Markdown 预览样式 */
.markdown-preview {
  line-height: 1.6;
  font-size: 0.9rem;
}

.markdown-preview h1 { font-size: 1.8rem; margin: 1em 0 0.5em; }
.markdown-preview h2 { font-size: 1.5rem; margin: 1em 0 0.5em; }
.markdown-preview h3 { font-size: 1.2rem; margin: 1em 0 0.5em; }
.markdown-preview code {
  background: var(--bg-muted);
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  font-family: 'Fira Code', monospace;
}
.markdown-preview pre {
  background: var(--bg-muted);
  padding: 12px;
  border-radius: var(--radius-md);
  overflow-x: auto;
}
.markdown-preview pre code {
  background: transparent;
  padding: 0;
}

/* CodeMirror 编辑器覆盖 */
.CodeMirror {
  height: 100% !important;
  font-family: 'Fira Code', monospace;
  font-size: 0.85rem;
}
```

---

## 7. 交互流程

### 7.1 展开文件树面板

```
用户点击展开按钮
    ↓
检查面板状态 (localStorage)
    ↓
设置面板宽度 (上次保存值或默认 280px)
    ↓
加载目录树数据 (API: /api/files/tree)
    ↓
渲染文件树
    ↓
应用已有过滤条件
```

### 7.2 时间戳过滤流程

```
用户点击"添加时间戳"
    ↓
创建时间戳记录 (当前时间)
    ↓
保存到 localStorage
    ↓
更新时间戳下拉列表
    ↓
用户选择时间戳
    ↓
调用后端 API 或前端过滤
    ↓
计算符合条件的文件
    ↓
重建文件树视图（仅显示符合条件的文件及其上级目录链）
```

### 7.3 Markdown 文件编辑流程

```
用户点击 .md 文件
    ↓
检查是否已打开
    ├─ 已打开 → 切换到对应 Tab
    └─ 未打开 → 创建新 Tab
           ↓
       加载文件内容 (API: /api/files/content)
           ↓
       渲染 Markdown 预览
           ↓
       用户点击"编辑"
           ↓
       切换到编辑模式 (CodeMirror)
           ↓
       用户编辑 → 标记 dirty
           ↓
       用户点击"保存" 或 关闭 Tab
           ├─ 保存 → API: /api/files/save
           └─ 关闭 → 提示"是否保存"
```

### 7.4 Git 版本对比流程

```
用户右键点击文件
    ↓
显示上下文菜单
    ↓
用户选择"对比差异"
    ↓
加载提交历史 (API: /api/git/commits)
    ↓
显示版本选择对话框
    ↓
用户选择某个 commit
    ↓
创建新 Tab (Git Diff)
    ↓
加载 diff 数据 (API: /api/git/diff)
    ↓
渲染 diff 视图 (diff2html)
```

### 7.5 项目目录配置流程 [REQ-006]

```
文件树面板加载
    ↓
显示当前项目目录名（从 session.projectPath 提取）
    ↓
用户点击目录名
    ↓
显示项目目录配置弹窗
    ├── 显示当前目录完整路径
    └── 提供输入框切换目录
    ↓
用户输入新目录路径并确认
    ↓
前端调用验证 API
    ↓
验证成功 → 更新 session.projectPath
    ↓
持久化保存到会话数据
    ↓
刷新文件树
```

---

## 8. 第三方依赖

### 8.1 CDN 引入

```html
<!-- marked.js - Markdown 渲染 -->
<script src="https://cdn.jsdelivr.net/npm/marked@12.0.0/marked.min.js"></script>

<!-- CodeMirror 6 - Markdown 编辑器 -->
<script src="https://cdn.jsdelivr.net/npm/codemirror@6.0.1/dist/index.cjs"></script>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/codemirror@6.0.1/dist/style.css">

<!-- diff2html - Git diff 渲染 -->
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/diff2html@3.4.48/bundles/css/diff2html.min.css">
<script src="https://cdn.jsdelivr.net/npm/diff2html@3.4.48/bundles/js/diff2html-ui.min.js"></script>
```

### 8.2 备选方案

如 CodeMirror 6 CDN 不可用，可使用：
- **SimpleMDE**: 更轻量，内置 Markdown 工具栏
- **EasyMDE**: SimpleMDE 的活跃分支

```html
<!-- EasyMDE - 替代方案 -->
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/easymde/dist/easymde.min.css">
<script src="https://cdn.jsdelivr.net/npm/easymde/dist/easymde.min.js"></script>
```

---

## 9. 后端实现

### 9.1 文件树 API 实现

```javascript
// server.js 新增

// 递归获取目录树
function getDirectoryTree(dirPath, basePath, depth = 3) {
  const result = {
    name: path.basename(dirPath),
    path: path.relative(basePath, dirPath),
    type: 'dir',
    mtime: fs.statSync(dirPath).mtimeMs,
    children: []
  };

  if (depth <= 0) return result;

  const items = fs.readdirSync(dirPath);
  for (const item of items) {
    // 过滤隐藏文件和 node_modules
    if (item.startsWith('.') || item === 'node_modules') continue;

    const itemPath = path.join(dirPath, item);
    const stat = fs.statSync(itemPath);

    if (stat.isDirectory()) {
      result.children.push(getDirectoryTree(itemPath, basePath, depth - 1));
    } else {
      result.children.push({
        name: item,
        path: path.relative(basePath, itemPath),
        type: 'file',
        mtime: stat.mtimeMs,
        size: stat.size
      });
    }
  }

  // 按类型排序：目录在前，文件在后
  result.children.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return result;
}

// 获取会话的项目路径
function getSessionProjectPath(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  // 假设 session 对象包含 projectPath 属性
  return session.projectPath || session.cwd || process.cwd();
}

// [REQ-006] API: 获取会话项目目录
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

// [REQ-006] API: 更新会话项目目录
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

// API: 获取文件树
app.get('/api/files/tree', (req, res) => {
  const { sessionId, path: subPath, depth = 3 } = req.query;

  const projectPath = getSessionProjectPath(sessionId);
  if (!projectPath) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  const targetPath = subPath ? path.join(projectPath, subPath) : projectPath;

  try {
    const tree = getDirectoryTree(targetPath, projectPath, parseInt(depth));
    res.json({ success: true, data: tree });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: 获取文件内容
app.get('/api/files/content', (req, res) => {
  const { sessionId, path: filePath } = req.query;

  const projectPath = getSessionProjectPath(sessionId);
  if (!projectPath) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  const fullPath = path.join(projectPath, filePath);

  // 安全检查：防止路径遍历
  if (!fullPath.startsWith(projectPath)) {
    return res.status(403).json({ success: false, error: 'Access denied' });
  }

  try {
    const content = fs.readFileSync(fullPath, 'utf-8');
    res.json({ success: true, data: { content, encoding: 'utf-8' } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: 保存文件
app.post('/api/files/save', (req, res) => {
  const { sessionId, path: filePath, content } = req.body;

  const projectPath = getSessionProjectPath(sessionId);
  if (!projectPath) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  const fullPath = path.join(projectPath, filePath);

  // 安全检查
  if (!fullPath.startsWith(projectPath)) {
    return res.status(403).json({ success: false, error: 'Access denied' });
  }

  // 文件大小限制 (1MB)
  if (content.length > 1024 * 1024) {
    return res.status(400).json({ success: false, error: 'File too large' });
  }

  try {
    fs.writeFileSync(fullPath, content, 'utf-8');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
```

### 9.2 Git API 实现

```javascript
// server.js 新增

const { execSync } = require('child_process');

// 安全执行 Git 命令
function execGit(projectPath, args) {
  try {
    const result = execSync(`git ${args.join(' ')}`, {
      cwd: projectPath,
      encoding: 'utf-8',
      maxBuffer: 10 * 1024 * 1024 // 10MB
    });
    return { success: true, data: result };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// API: 获取提交历史
app.get('/api/git/commits', (req, res) => {
  const { sessionId, path: filePath, limit = 20 } = req.query;

  const projectPath = getSessionProjectPath(sessionId);
  if (!projectPath) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  // 检查是否是 Git 仓库
  if (!fs.existsSync(path.join(projectPath, '.git'))) {
    return res.json({ success: true, data: [] });
  }

  let gitCmd = ['log', `-${limit}`, '--pretty=format:%H|%s|%an|%ai'];
  if (filePath) {
    gitCmd.push('--', filePath);
  }

  const result = execGit(projectPath, gitCmd);
  if (!result.success) {
    return res.status(500).json({ success: false, error: result.error });
  }

  const commits = result.data.trim().split('\n')
    .filter(line => line)
    .map(line => {
      const [hash, message, author, date] = line.split('|');
      return { hash: hash.substring(0, 7), fullHash: hash, message, author, date };
    });

  res.json({ success: true, data: commits });
});

// API: 获取文件差异
app.get('/api/git/diff', (req, res) => {
  const { sessionId, path: filePath, commitHash } = req.query;

  const projectPath = getSessionProjectPath(sessionId);
  if (!projectPath) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  // 获取指定版本的文件内容
  const oldResult = execGit(projectPath, ['show', `${commitHash}:${filePath}`]);
  const newResult = execGit(projectPath, ['show', `HEAD:${filePath}`]);

  // 获取 diff
  const diffResult = execGit(projectPath, ['diff', commitHash, 'HEAD', '--', filePath]);

  res.json({
    success: true,
    data: {
      oldContent: oldResult.success ? oldResult.data : '',
      newContent: newResult.success ? newResult.data : '',
      diff: diffResult.success ? diffResult.data : ''
    }
  });
});
```

---

## 10. 文件影响范围

### 10.1 需修改的文件

| 文件 | 修改内容 |
|------|----------|
| `server.js` | 新增文件树、Git 相关 API |
| `public/index.html` | 新增文件树面板、Tab 栏、Markdown 编辑器组件 |

### 10.2 新增代码量估算

| 模块 | 预估代码行数 |
|------|-------------|
| 后端 API | ~200 行 |
| 前端 CSS | ~400 行 |
| 前端 JS | ~800 行 |
| **合计** | ~1400 行 |

---

## 11. 风险与缓解

| 风险 | 影响 | 缓解措施 |
|------|------|----------|
| 大型项目文件树加载慢 | 用户体验 | 懒加载子目录，虚拟滚动 |
| CodeMirror CDN 不稳定 | 编辑器不可用 | 提供备选方案 (EasyMDE) |
| Git 命令执行超时 | 功能不可用 | 设置超时，提供错误提示 |
| 文件路径遍历攻击 | 安全风险 | 严格校验路径，限制在项目目录内 |
