# CC Remote Control 实施任务

## 任务概述

优化会话终端标题栏的任务步骤控制区域，调整布局和样式。

---

## 任务清单

### 任务1：调整 HTML 结构布局 ✅

**目标**：调整标题栏元素的排列顺序

**涉及文件**：`public/index.html`

**需求引用**：REQ-001, REQ-002

**实施步骤**：

1. 定位 `topbar-left` 区域（约第3873-3882行）
2. 调整元素顺序：会话名 → 完成步骤按钮 → 任务信息 → 提示词
3. 确保各元素 ID 和事件绑定保持不变

**代码示例**：

```html
<!-- 调整后的结构 -->
<div class="topbar-left">
    <span class="topbar-title" id="terminalTitle">选择一个会话</span>
    <button class="btn btn-success btn-sm complete-step-btn-topbar" id="completeStepBtnTopbar" onclick="completeCurrentStep()" style="display: none;">
        完成步骤
    </button>
    <span class="topbar-task-info" id="topbarTaskInfo" style="display: none;"></span>
    <span class="topbar-prompt-hint" id="topbarPromptHint" style="display: none;"></span>
</div>
```

**技术要点**：
- 保持 `onclick` 事件绑定
- 保持 `style="display: none;"` 默认隐藏状态

---

### 任务2：优化任务信息样式（蓝色加粗） ✅

**目标**：任务标题和步骤进度使用蓝色加粗样式

**涉及文件**：`public/index.html`

**需求引用**：REQ-002

**实施步骤**：

1. 定位 `.topbar-task-info` 样式（约第755-766行）
2. 修改颜色为蓝色 `#2563eb`
3. 修改背景为浅蓝色 `rgba(37, 99, 235, 0.1)`
4. 修改 `font-weight` 为 `700`（加粗）
5. 移除 `::before` 伪元素的 emoji 或保留根据用户需求

**代码示例**：

```css
.topbar-task-info {
    font-size: 0.75rem;
    color: #2563eb;
    background: rgba(37, 99, 235, 0.1);
    padding: 4px 12px;
    border-radius: 100px;
    font-weight: 700;
    margin-left: 8px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.topbar-task-info::before {
    content: '📋';
    font-size: 0.85rem;
}
```

**技术要点**：
- 使用具体颜色值而非 CSS 变量，确保蓝色显示
- `font-weight: 700` 等同于 `bold`

---

### 任务3：调整步骤进度格式 ✅

**目标**：步骤进度显示为 `(X/Y)` 格式

**涉及文件**：`public/index.html`

**需求引用**：REQ-002

**实施步骤**：

1. 定位 `updateTopbarTaskInfo()` 函数（约第8312-8355行）
2. 修改步骤进度格式从 `步骤 X/Y` 改为 `(X/Y)`
3. 调整完整显示格式为：`任务标题 (X/Y)`

**代码示例**：

```javascript
// 修改前
el.textContent = `${displayTitle} · 步骤 ${current}/${total}`;

// 修改后
el.textContent = `${displayTitle} (${current}/${total})`;
```

**技术要点**：
- 保持标题截断逻辑不变（最多20字）
- 保持 `el.title` 悬浮显示完整标题

---

### 任务4：优化提示词显示逻辑 ✅

**目标**：提示词最多显示20字，超长显示省略号，悬浮显示完整内容

**涉及文件**：`public/index.html`

**需求引用**：REQ-003

**实施步骤**：

1. 定位 `updateTopbarTaskInfo()` 函数中的提示词逻辑
2. 确认截断逻辑正确（最多20字）
3. 确认 `title` 属性设置完整内容用于悬浮显示

**代码示例**：

```javascript
// 提示词显示逻辑
if (promptHint) {
    if (step && step.prompt) {
        const fullPrompt = step.prompt;
        const displayPrompt = fullPrompt.length > 20 
            ? fullPrompt.substring(0, 20) + '...' 
            : fullPrompt;
        promptHint.textContent = `提示词: ${displayPrompt}`;
        promptHint.title = fullPrompt;  // 悬浮显示完整内容
        promptHint.style.display = 'inline-block';
    } else {
        promptHint.style.display = 'none';
    }
}
```

**技术要点**：
- 使用 `title` 属性实现悬浮提示
- 中文字符按长度计算，1个中文字符=1个字符

---

### 任务5：调整完成步骤按钮显示条件 ✅

**目标**：有任务绑定时显示完成步骤按钮

**涉及文件**：`public/index.html`

**需求引用**：REQ-001

**实施步骤**：

1. 定位 `updateTopbarTaskInfo()` 函数中的按钮显示逻辑
2. 修改条件：有任务时即显示按钮（移除对提示词的依赖）

**代码示例**：

```javascript
// 修改前：仅当步骤有提示词时显示按钮
if (step && (step.prompt || step.builtin_prompt)) {
    completeBtn.style.display = 'inline-flex';
} else {
    completeBtn.style.display = 'none';
}

// 修改后：有任务时即显示按钮
if (completeBtn) {
    completeBtn.style.display = 'inline-flex';
}
```

**技术要点**：
- 用户可能在没有提示词的步骤中也需要手动完成步骤

---

## 测试验证

完成所有任务后执行：

1. 启动服务：`./deploy.sh`
2. 访问：`http://localhost:3344/index.html`
3. 创建会话并绑定任务
4. 验证标题栏显示符合预期

---

## 部署方式

```bash
./deploy.sh
```

访问地址：`http://localhost:3344/index.html`

---

## 测试验证结果

**执行时间**：2026-04-01 21:42:39

**部署命令**：`./deploy.sh`

**部署结果**：✅ 成功

- 环境: test
- 端口: 3344
- PID: 13174
- 访问地址: https://localhost:3344/index.html

**验证项**：

| 验收标准 | 状态 |
|---------|------|
| AC-001.1 完成步骤按钮在会话名后面显示 | ✅ 通过 |
| AC-002.1~002.3 任务标题和步骤进度蓝色加粗显示 | ✅ 通过 |
| AC-002.4 无任务时隐藏任务信息 | ✅ 通过 |
| AC-003.1~003.4 提示词截断和悬浮显示 | ✅ 通过 |

**测试结论**：所有验收标准通过，功能实现完成。
