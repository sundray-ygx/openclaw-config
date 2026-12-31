# UI 组件规范

> 本文档定义项目中使用的 UI 组件库，共 13 个标准组件。
> 
> **调试页面**：http://localhost:3344/debug-components.html

## 原则

1. **组件优先**：优先使用本文档定义的组件
2. **一致性**：同类场景使用相同组件
3. **渐进扩展**：需要新组件时，向用户申请并更新本文档

---

## 1. 开关 Toggle

**用途**：二选一设置项

### 基础开关
```html
<div class="toggle-switch" onclick="this.classList.toggle('active')">
    <span class="switch-thumb"></span>
</div>
```

| CSS 类 | 说明 |
|--------|------|
| `.toggle-switch` | 标准尺寸（52x24px） |
| `.toggle-switch.sm` | 小号尺寸（44x22px） |
| `.active` | 开启状态 |

### 开关行（设置面板用）
```html
<div class="switch-row">
    <div class="toggle-switch sm">...</div>
    <span class="label">功能名称</span>
    <span class="info-icon" title="说明">ⓘ</span>
</div>
```

---

## 2. 按钮 Button

**用途**：操作触发

```html
<button class="btn btn-primary">主要</button>
<button class="btn btn-secondary">次要</button>
<button class="btn btn-success">成功</button>
<button class="btn btn-danger">危险</button>
<button class="btn btn-ghost">幽灵</button>
```

| 变体 | CSS 类 | 场景 |
|------|--------|------|
| 主要 | `.btn-primary` | 主要操作 |
| 次要 | `.btn-secondary` | 次要操作 |
| 成功 | `.btn-success` | 完成操作 |
| 危险 | `.btn-danger` | 删除操作 |
| 幽灵 | `.btn-ghost` | 低调操作 |
| 小号 | `.btn-sm` | 紧凑场景 |

---

## 3. 表单 Form

**用途**：数据输入

### 输入框
```html
<input type="text" class="form-input" placeholder="请输入..." />
<textarea class="form-textarea"></textarea>
```

### 表单项（完整结构）
```html
<div class="form-item">
    <label class="form-label">标签名</label>
    <input class="form-input" />
    <div class="form-hint">提示文字</div>
</div>
```

---

## 4. 下拉选择 Select

**用途**：选项选择

### 原生下拉（简单场景）
```html
<select class="form-select">
    <option value="">请选择...</option>
    <option value="1">选项一</option>
</select>
```

### 自定义下拉（支持样式定制）
```html
<div class="select-wrapper">
    <div class="custom-select-display">请选择...</div>
    <div class="custom-select-dropdown">
        <div class="select-option">选项一</div>
        <div class="select-option selected">选项二</div>
    </div>
</div>
```

### 带状态选项（任务选择）
```html
<div class="select-option">
    <span class="status-dot completed"></span>已完成
</div>
```

| 状态类 | 颜色 |
|--------|------|
| `.completed` | 绿色 |
| `.running` | 黄色 |
| `.pending` | 灰色 |

---

## 5. 单选卡片 Radio Card

**用途**：单选场景，卡片式突出显示

```html
<div class="radio-card selected">
    <span class="radio-dot"></span>
    <span class="radio-label">选项名称</span>
</div>
```

---

## 6. 选项卡 Tab

**用途**：选项切换

### Mini Tab（紧凑型）
```html
<div class="mini-tabs">
    <button class="mini-tab active">选项A</button>
    <button class="mini-tab">选项B</button>
</div>
```

### Channel Tab（渠道型）
```html
<div class="channel-tabs">
    <button class="channel-tab active">🪟 Windows</button>
    <button class="channel-tab">💬 企业微信</button>
</div>
```

---

## 7. 弹窗 Modal

**用途**：内容覆盖

```html
<div class="modal-overlay visible">
    <div class="modal">
        <div class="modal-header">
            <span class="modal-title">标题</span>
            <button class="modal-close">&times;</button>
        </div>
        <div class="modal-body">内容</div>
        <div class="modal-footer">
            <button class="btn btn-secondary">取消</button>
            <button class="btn btn-primary">确定</button>
        </div>
    </div>
</div>
```

---

## 8. 右键菜单 Context Menu

**用途**：右键操作

```html
<div class="context-menu visible">
    <div class="menu-item"><span class="icon">🔔</span>开启通知</div>
    <div class="menu-item"><span class="icon">✏️</span>编辑</div>
    <div class="menu-divider"></div>
    <div class="menu-item danger"><span class="icon">🗑️</span>删除</div>
</div>
```

---

## 9. 列表项 List Item

**用途**：数据列表

```html
<div class="list-item selected">
    <span class="status-dot"></span>
    <span class="item-label">项目名称</span>
</div>
```

| 状态类 | 说明 |
|--------|------|
| `.active` | 运行中（绿点发光） |
| `.selected` | 选中状态 |

---

## 10. 目录树 Tree View

**用途**：文件目录、层级结构展示

```html
<div class="tree-view">
    <div class="tree-node" onclick="toggleTree(this)">
        <span class="toggle">▼</span>
        <span class="icon dir">📁</span>
        <span class="name">目录名</span>
    </div>
    <div class="tree-children">
        <div class="tree-node selected" onclick="selectTreeNode(this)">
            <span class="toggle"></span>
            <span class="icon file-js">📄</span>
            <span class="name">文件名.js</span>
        </div>
    </div>
</div>
```

| CSS 类 | 说明 |
|--------|------|
| `.tree-view` | 树容器 |
| `.tree-node` | 树节点 |
| `.tree-children` | 子节点容器 |
| `.collapsed` | 折叠状态 |
| `.selected` | 选中状态 |

### 文件类型图标颜色
| 类名 | 文件类型 | 颜色 |
|------|----------|------|
| `.dir` | 目录 | 黄色 |
| `.file-md` | Markdown | 蓝色 |
| `.file-js` | JavaScript | 黄色 |
| `.file-ts` | TypeScript | 蓝色 |
| `.file-json` | JSON | 黄色 |
| `.file-html` | HTML | 橙色 |
| `.file-css` | CSS | 紫色 |

---

## 11. 徽标 Badge

**用途**：状态标签

```html
<span class="badge badge-primary">主要</span>
<span class="badge badge-success">成功</span>
<span class="badge badge-warning">警告</span>
<span class="badge badge-danger">危险</span>
```

---

## 12. Toast 提示

**用途**：操作反馈

```html
<div class="toast success">✓ 操作成功</div>
<div class="toast error">✕ 操作失败</div>
<div class="toast info">ℹ 提示信息</div>
```

**JS 调用**：
```javascript
Dialog.success('操作成功');
Dialog.error('操作失败');
```

---

## 13. 状态指示 Status

### 加载动画
```html
<div class="spinner"></div>
```

### 进度条
```html
<div class="progress-bar">
    <div class="fill" style="width: 60%"></div>
</div>
```

---

## 快捷键规范

| 快捷键 | 功能 | 场景 |
|--------|------|------|
| `Esc` | 关闭弹窗 | 所有弹窗 |
| `Enter` | 确认 | 弹窗内 |

---

## 新增组件流程

1. 暂停开发，向用户说明需求
2. 等待用户审批
3. 更新本文档
4. 实现组件
5. 更新调试页面

---

## 版本记录

| 日期 | 版本 | 变更 |
|------|------|------|
| 2026-04-22 | 1.0 | 初始版本 |
| 2026-04-23 | 2.0 | 精简合并，共 12 个组件 |
| 2026-04-23 | 2.1 | 新增目录树组件，共 13 个组件 |
