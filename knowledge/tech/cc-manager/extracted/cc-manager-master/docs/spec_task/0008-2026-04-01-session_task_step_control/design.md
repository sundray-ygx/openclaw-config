# CC Remote Control 设计文档

## 设计概述

本设计旨在优化会话终端标题栏的任务步骤控制区域，调整元素布局和样式，提升用户体验。

---

## 1. 整体架构

### 1.1 现有架构

当前标题栏 `topbar-left` 区域包含：
- `topbar-title`：会话名称
- `topbar-task-info`：任务信息（已存在但样式需优化）
- `completeStepBtnTopbar`：完成步骤按钮（已存在）
- `topbarPromptHint`：提示词显示（已存在）

### 1.2 改动范围

仅涉及前端 `public/index.html` 文件的修改：
- HTML 结构调整
- CSS 样式优化
- JavaScript 函数逻辑调整

---

## 2. 详细设计

### 2.1 布局设计

**目标布局顺序**：
```
[会话名称] [完成步骤按钮] [任务标题 (步骤进度)] [提示词: xxx...]
```

**布局示意**：
```
┌─────────────────────────────────────────────────────────────────┐
│ 📺 session-abc123  [完成步骤]  📋 任务标题 (1/3)  提示词: xxx... │
└─────────────────────────────────────────────────────────────────┘
```

### 2.2 HTML 结构调整

**修改位置**：`public/index.html` 第 3873-3882 行

**当前结构**：
```html
<div class="topbar-left">
    <span class="topbar-title" id="terminalTitle">选择一个会话</span>
    <span class="topbar-task-info" id="topbarTaskInfo" style="display: none;"></span>
    <button class="btn btn-success btn-sm complete-step-btn-topbar" id="completeStepBtnTopbar" ...></button>
    <span class="topbar-prompt-hint" id="topbarPromptHint" style="display: none;"></span>
</div>
```

**调整后结构**：
```html
<div class="topbar-left">
    <span class="topbar-title" id="terminalTitle">选择一个会话</span>
    <button class="btn btn-success btn-sm complete-step-btn-topbar" id="completeStepBtnTopbar" style="display: none;">完成步骤</button>
    <span class="topbar-task-info" id="topbarTaskInfo" style="display: none;"></span>
    <span class="topbar-prompt-hint" id="topbarPromptHint" style="display: none;"></span>
</div>
```

**改动说明**：
1. 将 `completeStepBtnTopbar` 移到 `topbar-title` 后面
2. `topbarTaskInfo` 移到按钮后面
3. `topbarPromptHint` 保持最后

### 2.3 CSS 样式设计

#### 2.3.1 完成步骤按钮样式

复用现有样式 `.complete-step-btn-topbar`，调整间距：

```css
.complete-step-btn-topbar {
    padding: 4px 12px;
    font-size: 0.75rem;
    border-radius: 4px;
    margin-left: 12px;  /* 与会话名保持合理距离 */
}
```

#### 2.3.2 任务信息样式（蓝体加黑）

**修改位置**：`.topbar-task-info` 样式（第 755-766 行）

```css
.topbar-task-info {
    font-size: 0.75rem;
    color: #2563eb;              /* 蓝色字体 */
    background: rgba(37, 99, 235, 0.1);  /* 浅蓝背景 */
    padding: 4px 12px;
    border-radius: 100px;
    font-weight: 700;            /* 加粗 */
    margin-left: 8px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
}
```

#### 2.3.3 提示词显示样式

复用现有样式 `.topbar-prompt-hint`，优化截断逻辑：

```css
.topbar-prompt-hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    background: var(--bg-hover);
    padding: 4px 10px;
    border-radius: 4px;
    margin-left: 8px;
    max-width: 200px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: help;  /* 悬浮时显示帮助光标 */
}
```

### 2.4 JavaScript 逻辑调整

**修改位置**：`updateTopbarTaskInfo()` 函数（第 8312-8355 行）

**改动内容**：

1. **任务标题截断**：保持现有逻辑（最多20字，超长显示...）
2. **步骤进度格式**：改为 `(X/Y)` 格式
3. **提示词截断**：保持现有逻辑（最多20字，悬浮显示完整内容）

**调整后的函数逻辑**：

```javascript
function updateTopbarTaskInfo() {
    const el = document.getElementById('topbarTaskInfo');
    const completeBtn = document.getElementById('completeStepBtnTopbar');
    const promptHint = document.getElementById('topbarPromptHint');
    
    if (!el) return;

    if (currentExecutingTask) {
        const steps = currentExecutingTask.steps || [];
        const current = currentStepIndex + 1;
        const total = steps.length;
        const fullTitle = currentExecutingTask.title;
        const displayTitle = fullTitle.length > 20 
            ? fullTitle.substring(0, 20) + '...' 
            : fullTitle;
        
        // 格式：任务标题 (X/Y)
        el.textContent = `${displayTitle} (${current}/${total})`;
        el.title = fullTitle;  // 悬浮显示完整标题
        el.style.display = 'inline-flex';

        // 完成步骤按钮：始终显示（有任务时）
        if (completeBtn) {
            completeBtn.style.display = 'inline-flex';
        }

        // 提示词显示
        const step = steps[currentStepIndex];
        if (promptHint) {
            if (step && step.prompt) {
                const fullPrompt = step.prompt;
                const displayPrompt = fullPrompt.length > 20 
                    ? fullPrompt.substring(0, 20) + '...' 
                    : fullPrompt;
                promptHint.textContent = `提示词: ${displayPrompt}`;
                promptHint.title = fullPrompt;
                promptHint.style.display = 'inline-block';
            } else {
                promptHint.style.display = 'none';
            }
        }
    } else {
        el.style.display = 'none';
        if (completeBtn) completeBtn.style.display = 'none';
        if (promptHint) promptHint.style.display = 'none';
    }
}
```

---

## 3. 实施要点

### 3.1 涉及文件

| 文件 | 改动类型 | 改动范围 |
|------|---------|---------|
| `public/index.html` | HTML结构调整 | 第3873-3882行 |
| `public/index.html` | CSS样式修改 | 第755-794行 |
| `public/index.html` | JavaScript逻辑调整 | 第8312-8355行 |

### 3.2 兼容性考虑

- 改动仅涉及前端，不影响后端 API
- 保持现有功能逻辑不变，仅调整布局和样式
- 复用现有 CSS 类名，避免样式冲突

### 3.3 测试要点

1. 验证布局顺序正确：会话名 → 完成步骤按钮 → 任务信息 → 提示词
2. 验证任务标题蓝色加粗显示
3. 验证步骤进度格式为 `(X/Y)`
4. 验证提示词截断和悬浮显示
5. 验证无任务时元素正确隐藏

---

## 4. 验收标准映射

| 验收标准 | 设计方案 |
|---------|---------|
| AC-001.1 | 调整 HTML 结构，完成步骤按钮紧跟会话名后面 |
| AC-001.2~001.4 | 复用现有 `completeCurrentStep()` 函数逻辑 |
| AC-002.1~002.3 | 修改 `.topbar-task-info` 样式为蓝色加粗 |
| AC-002.4 | 在 `updateTopbarTaskInfo()` 中控制显示/隐藏 |
| AC-003.1~003.4 | 优化 `topbarPromptHint` 的文本截断和悬浮提示 |
