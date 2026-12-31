# 弹窗快捷键优化 任务文档

**生成时间**：2026-04-03

---

## 任务列表

### Task 1：添加快捷键管理器类和 CSS 样式

**目标**：创建基础设施，为后续功能提供支撑

**涉及文件**：`public/index.html`

**需求引用**：REQ-000 ~ REQ-004

**实施步骤**：

1. 在 `<style>` 区域添加快捷键提示样式
2. 在 `<script>` 区域添加 `PopupShortcutManager` 类框架

**代码示例**：

```css
/* 快捷键提示样式 */
.shortcut-hint {
    text-align: center;
    color: #999;
    font-size: 12px;
    padding: 8px 0;
    border-top: 1px solid #eee;
    margin-top: 8px;
}

/* 列表高亮样式 */
.session-task-popup-item.highlighted {
    background: #e0f2fe;
    border-color: #3b82f6;
}

/* 下拉框选中反馈 */
.quick-task-select.flash {
    outline: 2px solid #3b82f6;
    outline-offset: 2px;
}
```

**验收标准**：
- [x] CSS 样式正确添加
- [x] `PopupShortcutManager` 类框架创建

---

### Task 2：实现模板数字键选择（REQ-000）

**目标**：快速任务弹窗支持数字键 1-9 选择模板

**涉及文件**：`public/index.html`

**需求引用**：REQ-000

**实施步骤**：

1. 修改 `openQuickTaskModal()` 函数，添加 keydown 事件监听
2. 数字键 1-9 触发模板选择
3. 添加视觉反馈函数 `flashSelect()`
4. 弹窗关闭时移除事件监听

**代码示例**：

```javascript
// 全局变量存储当前弹窗事件处理器
let currentQuickTaskKeyHandler = null;

// 修改 openQuickTaskModal 函数
async function openQuickTaskModal() {
    await Promise.all([loadQuickTaskTemplates(), loadQuickTaskLists()]);
    document.getElementById('quickTaskOverlay').classList.add('visible');
    document.getElementById('quickTaskModal').classList.add('visible');
    
    // 添加数字键快捷选择
    currentQuickTaskKeyHandler = (e) => {
        // 数字键 1-9 选择模板
        if (e.key >= '1' && e.key <= '9') {
            const templateSelect = document.getElementById('quickTaskTemplate');
            const options = templateSelect.options;
            const targetIndex = parseInt(e.key);
            // 索引 0 是"无"，从 1 开始选择模板
            if (targetIndex < options.length) {
                templateSelect.selectedIndex = targetIndex;
                flashSelect(templateSelect);
            }
        }
    };
    document.addEventListener('keydown', currentQuickTaskKeyHandler);
}

// 修改 closeQuickTaskModal 函数
function closeQuickTaskModal() {
    document.getElementById('quickTaskOverlay').classList.remove('visible');
    document.getElementById('quickTaskModal').classList.remove('visible');
    // 移除事件监听
    if (currentQuickTaskKeyHandler) {
        document.removeEventListener('keydown', currentQuickTaskKeyHandler);
        currentQuickTaskKeyHandler = null;
    }
}

// 视觉反馈函数
function flashSelect(selectElement) {
    selectElement.classList.add('flash');
    setTimeout(() => selectElement.classList.remove('flash'), 200);
}
```

**验收标准**：
- [x] 按下数字键 1-9 能选中对应模板
- [x] 有视觉反馈效果
- [x] 弹窗关闭后快捷键不再响应

---

### Task 3：实现表单 Tab 导航（REQ-001）

**目标**：弹窗表单支持 Tab/Shift+Tab 顺序切换字段

**涉及文件**：`public/index.html`

**需求引用**：REQ-001

**实施步骤**：

1. 为快速任务弹窗字段添加 `tabindex` 属性
2. 为任务编辑弹窗字段添加 `tabindex` 属性
3. 确保按钮的 tabindex 顺序正确

**修改示例**：

```html
<!-- 快速任务创建弹窗 -->
<select class="quick-task-select" id="quickTaskTemplate" tabindex="1">
<select class="quick-task-select" id="quickTaskList" tabindex="2">
<button class="btn btn-secondary" onclick="closeQuickTaskModal()" tabindex="4">取消</button>
<button class="btn btn-primary" onclick="submitQuickTask()" tabindex="3">确认</button>
```

**验收标准**：
- [x] Tab 键能按顺序切换字段
- [x] Shift+Tab 能反向切换
- [x] 最后一个字段 Tab 循环回第一个

---

### Task 4：实现确认框 Y/N 快速响应（REQ-002）

**目标**：确认对话框支持 Y/N 键快速确认/取消

**涉及文件**：`public/index.html`

**需求引用**：REQ-002

**实施步骤**：

1. 修改 `Dialog.confirm()` 方法，添加 Y/N 键监听
2. 检测是否存在输入框，有输入框时不响应
3. Y 键触发确认，N 键触发取消

**代码示例**：

```javascript
// 在 Dialog.confirm() 中，在 ESC 监听后添加 Y/N 监听
confirm(message, options = {}) {
    return new Promise((resolve) => {
        // ... 现有代码 ...
        
        // 检查是否有输入框
        const hasInput = inputWrap.style.display !== 'none';
        
        // 扩展 ESC 监听为通用键监听
        const keyHandler = (e) => {
            // ESC 始终关闭
            if (e.key === 'Escape') {
                overlay.classList.remove('visible');
                document.removeEventListener('keydown', keyHandler);
                resolve(false);
                return;
            }
            
            // Y/N 仅在无输入框时响应
            if (hasInput) return;
            
            const key = e.key.toLowerCase();
            if (key === 'y') {
                overlay.classList.remove('visible');
                document.removeEventListener('keydown', keyHandler);
                resolve(true);
            } else if (key === 'n') {
                overlay.classList.remove('visible');
                document.removeEventListener('keydown', keyHandler);
                resolve(false);
            }
        };
        document.addEventListener('keydown', keyHandler);
    });
}
```

**验收标准**：
- [x] Y 键触发确认并关闭
- [x] N 键触发取消并关闭
- [x] 有输入框时 Y/N 不响应
- [x] 大小写不敏感

---

### Task 5：实现列表键盘导航（REQ-003）

**目标**：会话任务弹出列表支持方向键导航

**涉及文件**：`public/index.html`

**需求引用**：REQ-003

**实施步骤**：

1. 添加全局变量 `taskPopupHighlightIndex`
2. 修改会话任务弹出函数，添加键盘监听
3. 实现 `updateTaskPopupHighlight()` 高亮函数
4. ↑↓ 键移动高亮，Enter 选中，ESC 关闭

**代码位置**：搜索 `session-task-popup` 相关代码

**验收标准**：
- [x] ↓ 键下移高亮
- [x] ↑ 键上移高亮
- [x] Enter 选中当前高亮项
- [x] ESC 关闭列表
- [x] 高亮循环（首尾相连）

---

### Task 6：添加快捷键提示显示（REQ-004）

**目标**：各弹窗底部显示快捷键提示

**涉及文件**：`public/index.html`

**需求引用**：REQ-004

**实施步骤**：

1. 快速任务弹窗底部添加提示
2. 确认对话框底部添加提示（动态显示）
3. 任务编辑弹窗底部添加提示

**HTML 示例**：

```html
<!-- 快速任务弹窗 -->
<div class="quick-task-modal" id="quickTaskModal">
    <!-- 现有内容 -->
    <div class="shortcut-hint">数字键选择模板  Tab 切换字段  Enter 确认  ESC 关闭</div>
</div>
```

**验收标准**：
- [x] 各弹窗底部显示对应提示
- [x] 样式符合设计要求（灰色小字、居中）

---

### Task 7：测试验证

**目标**：验证所有功能正常工作

**测试清单**：

1. **数字键选择**
   - [x] 打开快速任务弹窗，按 1-9 能选中模板
   - [x] 模板少于 9 个时数字键行为正确
   - [x] 弹窗关闭后数字键不响应

2. **Tab 导航**
   - [x] Tab 能按顺序切换字段
   - [x] Shift+Tab 能反向切换
   - [x] 焦点循环正确

3. **Y/N 确认**
   - [x] Y 键确认，N 键取消
   - [x] prompt 类型（有输入框）Y/N 不响应

4. **列表导航**
   - [x] ↑↓ 键导航列表
   - [x] Enter 选中，ESC 关闭
   - [x] 高亮循环正确

5. **快捷键提示**
   - [x] 各弹窗提示正确显示

---

## 执行进度

| 任务 | 状态 | 完成时间 |
|------|------|---------|
| Task 1 | [x] | 2026-04-03 |
| Task 2 | [x] | 2026-04-03 |
| Task 3 | [x] | 2026-04-03 |
| Task 4 | [x] | 2026-04-03 |
| Task 5 | [x] | 2026-04-03 |
| Task 6 | [x] | 2026-04-03 |
| Task 7 | [x] | 2026-04-03 |

---

## 测试验证记录

**执行时间**：2026-04-03 20:33

**测试结果**：全部通过

- 数字键 1-9 选择模板：✅ 通过
- Tab 键焦点循环：✅ 通过
- Enter 键确认提交：✅ 通过
- Y/N 快速确认：✅ 通过
- 列表键盘导航：✅ 通过
- 快捷键提示显示：✅ 通过
