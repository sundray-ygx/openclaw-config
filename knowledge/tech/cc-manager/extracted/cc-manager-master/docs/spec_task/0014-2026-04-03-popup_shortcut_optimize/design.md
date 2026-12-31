# 弹窗快捷键优化 设计文档

**需求复杂度**：简单

## 1. 概述

本设计旨在为现有弹窗系统增加极简快捷键支持，提升键盘用户的操作效率。

**设计目标**：
- 最小改动：仅修改 `public/index.html` 单文件
- 零依赖：纯 JavaScript 实现，无外部库
- 可扩展：统一管理器便于后续扩展
- 兼容性：不破坏现有鼠标操作逻辑

---

## 2. 架构设计

### 2.1 快捷键管理器

创建 `PopupShortcutManager` 类统一管理所有弹窗快捷键：

```javascript
class PopupShortcutManager {
    constructor() {
        this.activePopup = null;      // 当前激活的弹窗
        this.handlers = new Map();    // 弹窗 ID → 处理函数映射
        this.highlightIndex = -1;     // 列表导航高亮索引
    }

    // 注册弹窗
    register(popupId, config) { ... }

    // 激活弹窗
    activate(popupId) { ... }

    // 处理键盘事件
    handleKeydown(e) { ... }

    // 关闭弹窗
    deactivate() { ... }
}
```

### 2.2 弹窗类型与配置

| 弹窗类型 | ID | 快捷键配置 |
|---------|-----|-----------|
| 快速任务创建 | `quickTaskModal` | 数字键选择模板、Tab 导航、Enter 确认、ESC 关闭 |
| 确认对话框 | `dialogOverlay` | Y/N 确认、ESC 关闭 |
| 任务编辑 | `taskEditModal` | Tab 导航、Enter 保存、ESC 关闭 |
| 任务总结 | `taskSummaryOverlay` | Enter/ESC 关闭 |

---

## 3. 详细设计

### 3.1 REQ-000：模板数字键选择

**实现位置**：`openQuickTaskModal()` 函数内

**设计思路**：
1. 弹窗打开时，为模板下拉框的选项添加数字前缀显示
2. 监听 `keydown` 事件，数字键 1-9 触发选择
3. 选中后自动触发确认操作

**代码示例**：

```javascript
// 在 openQuickTaskModal 中添加快捷键监听
function openQuickTaskModal() {
    // ... 现有代码 ...
    
    // 添加快捷键监听
    const handler = (e) => {
        // 数字键 1-9 选择模板
        if (e.key >= '1' && e.key <= '9') {
            const templateSelect = document.getElementById('quickTaskTemplate');
            const options = templateSelect.options;
            const targetIndex = parseInt(e.key);
            // 跳过第一个"无"选项
            if (targetIndex < options.length) {
                templateSelect.selectedIndex = targetIndex;
                // 视觉反馈
                flashSelect(templateSelect);
            }
        }
    };
    
    document.addEventListener('keydown', handler);
    // 存储 handler 以便关闭时移除
    currentPopupHandler = handler;
}
```

**视觉反馈**：选中时短暂高亮下拉框（边框变色 200ms）

---

### 3.2 REQ-001：表单 Tab 导航

**实现位置**：各弹窗 HTML 结构

**设计思路**：
1. 为可编辑字段添加 `tabindex` 属性
2. 确保 Tab 顺序符合视觉顺序（从上到下、从左到右）
3. 最后一个字段 Tab 循环回第一个字段

**修改示例**：

```html
<!-- 快速任务创建弹窗 -->
<div class="quick-task-modal" id="quickTaskModal">
    <div class="quick-task-row">
        <div class="quick-task-col">
            <label>任务模板</label>
            <select class="quick-task-select" id="quickTaskTemplate" tabindex="1">
                <!-- options -->
            </select>
        </div>
        <div class="quick-task-col">
            <label>任务列表</label>
            <select class="quick-task-select" id="quickTaskList" tabindex="2">
                <!-- options -->
            </select>
        </div>
    </div>
    <div class="quick-task-actions">
        <button class="btn btn-secondary" onclick="closeQuickTaskModal()" tabindex="4">取消</button>
        <button class="btn btn-primary" onclick="submitQuickTask()" tabindex="3">确认</button>
    </div>
</div>
```

---

### 3.3 REQ-002：确认框 Y/N 快速响应

**实现位置**：`Dialog.confirm()` 方法

**设计思路**：
1. 在现有 ESC 监听基础上，增加 Y/N 键监听
2. 检测是否存在输入框，有输入框时不响应 Y/N
3. Y 键触发确认，N 键触发取消

**代码示例**：

```javascript
// 在 Dialog.confirm() 中添加 Y/N 监听
confirm(message, options = {}) {
    return new Promise((resolve) => {
        // ... 现有代码 ...
        
        // 检查是否有输入框
        const hasInput = inputWrap.style.display !== 'none';
        
        // Y/N 快捷键（仅当无输入框时生效）
        const keyHandler = (e) => {
            if (hasInput) return; // 有输入框时不响应
            
            const key = e.key.toLowerCase();
            if (key === 'y') {
                overlay.classList.remove('visible');
                document.removeEventListener('keydown', keyHandler);
                resolve(true);
            } else if (key === 'n' || e.key === 'Escape') {
                overlay.classList.remove('visible');
                document.removeEventListener('keydown', keyHandler);
                resolve(false);
            }
        };
        document.addEventListener('keydown', keyHandler);
    });
}
```

---

### 3.4 REQ-003：列表键盘导航

**实现位置**：会话任务弹出列表 (`session-task-popup`)

**设计思路**：
1. 弹出列表显示时，记录当前高亮索引
2. ↑↓ 键移动高亮，循环边界处理
3. Enter 选中当前高亮项
4. ESC 关闭列表

**代码示例**：

```javascript
// 会话任务弹出列表键盘导航
let taskPopupHighlightIndex = -1;

function showSessionTaskPopup(sessionId, tasks) {
    // ... 现有代码 ...
    
    taskPopupHighlightIndex = -1;
    
    const keyHandler = (e) => {
        const items = popup.querySelectorAll('.session-task-popup-item');
        const len = items.length;
        
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            taskPopupHighlightIndex = (taskPopupHighlightIndex + 1) % len;
            updateHighlight(items);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            taskPopupHighlightIndex = (taskPopupHighlightIndex - 1 + len) % len;
            updateHighlight(items);
        } else if (e.key === 'Enter' && taskPopupHighlightIndex >= 0) {
            e.preventDefault();
            items[taskPopupHighlightIndex].click();
        } else if (e.key === 'Escape') {
            hideSessionTaskPopup();
        }
    };
    
    document.addEventListener('keydown', keyHandler);
}

function updateHighlight(items) {
    items.forEach((item, i) => {
        item.classList.toggle('highlighted', i === taskPopupHighlightIndex);
    });
}
```

**样式**：高亮项添加 `.highlighted` 类

```css
.session-task-popup-item.highlighted {
    background: #e0f2fe;
    border-color: #3b82f6;
}
```

---

### 3.5 REQ-004：快捷键提示显示

**实现位置**：各弹窗底部

**设计思路**：
1. 在弹窗底部添加 `.shortcut-hint` 区域
2. 根据弹窗类型显示对应提示文字
3. 样式统一：灰色小字，居中

**HTML 结构**：

```html
<!-- 快速任务弹窗底部添加 -->
<div class="quick-task-modal" id="quickTaskModal">
    <!-- 现有内容 -->
    <div class="shortcut-hint">数字键选择模板  Tab 切换字段  Enter 确认  ESC 关闭</div>
</div>

<!-- 确认对话框底部添加 -->
<div class="dialog" id="dialogBox">
    <!-- 现有内容 -->
    <div class="shortcut-hint" id="dialogShortcutHint">Y 确认  N 取消  ESC 关闭</div>
</div>
```

**CSS 样式**：

```css
.shortcut-hint {
    text-align: center;
    color: #999;
    font-size: 12px;
    padding: 8px 0;
    border-top: 1px solid #eee;
    margin-top: 8px;
}
```

---

## 4. 文件修改清单

| 文件 | 修改内容 |
|------|---------|
| public/index.html | 1. 新增 `PopupShortcutManager` 类<br>2. 修改 `openQuickTaskModal()` 添加数字键监听<br>3. 修改 `Dialog.confirm()` 添加 Y/N 监听<br>4. 修改会话任务弹出添加 ↑↓ 导航<br>5. 为表单字段添加 `tabindex` 属性<br>6. 添加快捷键提示 HTML 和 CSS |

---

## 5. 测试要点

1. **功能测试**
   - 数字键 1-9 能正确选择对应模板
   - Tab/Shift+Tab 能正确切换焦点
   - Y/N 键能正确响应确认对话框
   - ↑↓ 键能正确导航列表
   - Enter/ESC 能正确确认/关闭

2. **边界测试**
   - 模板数量少于 9 个时数字键行为
   - 弹窗关闭后快捷键不再响应
   - 有输入框时 Y/N 不响应

3. **兼容性测试**
   - 鼠标操作仍正常工作
   - 不影响现有快捷键（Ctrl+Alt+N 等）
