# CC Remote Control 设计文档 - Ctrl+N 快速创建任务

## 设计目标

在现有任务管理功能基础上，添加 Ctrl+N 全局快捷键支持，实现快速唤起任务创建流程。

---

## 技术方案

### 1. 快捷键监听机制

**方案选择**：使用 `document.addEventListener('keydown')` 全局监听

**原因**：
- 已有类似实现（ESC 关闭弹窗），保持一致性
- 可以在事件处理中判断当前状态，避免冲突
- 实现简单，无需引入新依赖

### 2. 事件处理流程

```
用户按下 Ctrl+N
    ↓
检查是否有弹窗/页面打开
    ├─ 是 → 忽略快捷键
    └─ 否 → 检查是否在终端输入框
              ├─ 是（输入框聚焦）→ 忽略快捷键
              └─ 否 → 调用 showTemplateSelectPage()
```

### 3. 冲突处理

| 场景 | 处理方式 |
|------|----------|
| 终端聚焦 | `attachCustomKeyEventHandler` 优先处理 Ctrl+C/V，Ctrl+N 不在终端处理范围内，由 document 处理 |
| 输入框聚焦 | 检查 `document.activeElement`，如果是 input/textarea 则忽略 |
| 弹窗打开 | 检查关键弹窗元素的 `display` 状态 |

### 4. 代码修改点

**文件**：`public/index.html`

**修改位置**：在 `DOMContentLoaded` 事件处理中添加快捷键监听

**关键代码结构**：

```javascript
// Ctrl+N 快速创建任务
document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && (e.key === 'n' || e.key === 'N')) {
        // 检查是否有输入框聚焦
        const activeElement = document.activeElement;
        if (activeElement && (activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA')) {
            return; // 输入框聚焦时忽略
        }

        // 检查是否有弹窗打开
        const modalElements = [
            'taskEditModal',
            'templateSelectPage',
            'guidedInputPage',
            // ... 其他弹窗
        ];
        const hasOpenModal = modalElements.some(id => {
            const el = document.getElementById(id);
            return el && el.style.display !== 'none' && el.classList.contains('visible');
        });

        if (hasOpenModal) {
            return; // 弹窗打开时忽略
        }

        // 触发任务创建
        e.preventDefault();
        showTemplateSelectPage();
    }
});
```

---

## 详细设计

### REQ-000：Ctrl+N 全局快捷键创建任务

#### 实现位置

在 `public/index.html` 的 `<script>` 标签内，`DOMContentLoaded` 事件处理函数末尾添加快捷键监听代码。

#### 状态检查逻辑

1. **输入框检查**：
   - 获取 `document.activeElement`
   - 判断是否为 `INPUT` 或 `TEXTAREA` 元素

2. **弹窗检查**：
   - 检查以下元素的可见状态：
     - `taskEditModal`（任务编辑弹窗）
     - `templateSelectPage`（模板选择页面）
     - `guidedInputPage`（引导填写页面）
     - `sessionConfigModal`（会话配置弹窗）
     - 其他可能存在的弹窗

3. **触发条件**：
   - 无输入框聚焦
   - 无弹窗打开
   - 用户按下 Ctrl+N

#### 边界条件处理

| 边界条件 | 处理方式 |
|----------|----------|
| 未选择任务列表 | `showTemplateSelectPage()` 内部已处理，会提示"请先选择一个列表" |
| 快捷键连续按下 | 每次触发都会执行，弹窗打开后再次按下会被忽略 |
| 与浏览器默认行为冲突 | `e.preventDefault()` 阻止浏览器新建窗口行为 |

---

## 文件修改清单

| 文件 | 修改类型 | 说明 |
|------|----------|------|
| public/index.html | 修改 | 添加 Ctrl+N 快捷键监听代码 |

---

## 验证方法

1. **功能验证**：
   - 在主界面按下 Ctrl+N，应显示模板选择页面
   - 在输入框聚焦时按下 Ctrl+N，应无响应
   - 在弹窗打开时按下 Ctrl+N，应无响应

2. **兼容性验证**：
   - 终端内 Ctrl+C/V 功能正常
   - 其他快捷键功能正常

3. **浏览器验证**：
   - Chrome/Edge/Firefox 均正常工作
