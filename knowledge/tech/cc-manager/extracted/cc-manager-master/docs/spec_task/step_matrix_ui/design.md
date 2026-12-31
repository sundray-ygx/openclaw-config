# CC Remote Control - 步骤矩阵视图设计文档

## 设计目标

重构模板和任务的交互界面：
1. 统一步骤矩阵视图，取消简单/复杂任务区分
2. 方框+复选框配置项展示
3. 引导填写流程
4. 弹窗编辑交互

---

## 核心设计：步骤矩阵视图

### 方框矩阵组件

```
┌─────────────────────────────────────────────────────────────────────┐
│                        步骤矩阵组件结构                              │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  Step N:                                                             │
│  ┌──────────────────────────────────────────────────────────────────┐│
│  │  [前置命令]  [内置提示词]  [提示词引导/提示词]  [后置命令]  [☑自动执行] ││
│  │                                                                        ││
│  │  方框样式：                                                              ││
│  │  ┌─────────────┐   ┌─────────────┐   ┌─────────────┐                 ││
│  │  │  前置命令   │   │ 内置提示词  │   │ 后置命令    │                 ││
│  │  │   (暗色)    │   │   (亮色)    │   │   (暗色)    │                 ││
│  │  │  opacity    │   │  border:    │   │  opacity    │                 ││
│  │  │   0.5       │   │  success    │   │   0.5       │                 ││
│  │  └─────────────┘   └─────────────┘   └─────────────┘                 ││
│  │                                                                        ││
│  │  复选框样式：                                                           ││
│  │  ☐ 自动执行   ☑ 自动执行                                               ││
│  └──────────────────────────────────────────────────────────────────┘│
│                                                                      │
│  [+ 添加步骤]                                                        │
└─────────────────────────────────────────────────────────────────────┘
```

### 方框状态样式

```css
/* 方框基础样式 */
.step-box {
    padding: 8px 12px;
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.15s;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8rem;
}

/* 暗色（未配置） */
.step-box.unconfigured {
    background: var(--bg-muted);
    color: var(--text-faint);
    border: 1px solid var(--border-light);
    opacity: 0.6;
}

/* 亮色（已配置） */
.step-box.configured {
    background: var(--success-light);
    color: var(--success);
    border: 1px solid var(--success);
}

/* 悬浮 */
.step-box:hover {
    transform: translateY(-1px);
    box-shadow: 0 2px 4px rgba(0,0,0,0.1);
}

/* 复选框样式 */
.step-checkbox {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.8rem;
    color: var(--text-secondary);
    cursor: pointer;
}
```

---

## 任务创建流程设计

### 流程图

```
┌─────────────────────────────────────────────────────────────────────┐
│                        任务创建流程                                   │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│   点击"新增任务"                                                      │
│        │                                                             │
│        ▼                                                             │
│   ┌──────────────┐                                                  │
│   │ 选择模板下拉 │                                                  │
│   └──────┬───────┘                                                  │
│          │                                                           │
│          ├──── 选择"无" ─────────────────────────┐                  │
│          │                                      │                   │
│          │                                      ▼                   │
│          │                           ┌──────────────────┐          │
│          │                           │ 直接进入任务编辑 │          │
│          │                           │ （步骤矩阵视图） │          │
│          │                           └──────────────────┘          │
│          │                                                           │
│          ├──── 选择模板 ────┐                                       │
│          │                   │                                       │
│          ▼                   ▼                                       │
│   ┌──────────────┐    ┌──────────────────┐                          │
│   │ 输入任务标题 │───▶│ 检查模板是否有   │                          │
│   └──────────────┘    │ 提示词填写引导   │                          │
│                       └────────┬─────────┘                          │
│                                │                                     │
│                    ┌───────────┴───────────┐                        │
│                    │                       │                        │
│                    ▼                       ▼                        │
│             有引导步骤              无引导步骤                       │
│                    │                       │                        │
│                    ▼                       │                        │
│         ┌─────────────────┐               │                        │
│         │   引导填写页面   │               │                        │
│         │  (分步填写提示词) │               │                        │
│         └────────┬────────┘               │                        │
│                  │                        │                        │
│                  ▼                        │                        │
│         ┌─────────────────┐               │                        │
│         │ 填写完成，创建任务│               │                        │
│         └────────┬────────┘               │                        │
│                  │                        │                        │
│                  └────────────┬───────────┘                        │
│                               │                                     │
│                               ▼                                     │
│                    ┌──────────────────┐                            │
│                    │   任务编辑页面    │                            │
│                    │  （步骤矩阵视图）  │                            │
│                    └──────────────────┘                            │
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

### 引导填写页面设计

```
┌─────────────────────────────────────────────────────────────────────┐
│                        引导填写页面                                   │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐ │
│  │ 顶部栏                                                         │ │
│  │ ← 返回    创建任务 - Bug修复    Step 1/1                   │ │
│  └────────────────────────────────────────────────────────────────┘ │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐ │
│  │ 引导区域                                                        │ │
│  │ ┌────────────────────────────────────────────────────────────┐ │ │
│  │ │ 💡 提示词填写引导                                          │ │ │
│  │ │ 请输入具体问题描述...                                       │ │ │
│  │ └────────────────────────────────────────────────────────────┘ │ │
│  └────────────────────────────────────────────────────────────────┘ │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐ │
│  │ 填写区域                                                        │ │
│  │                                                                 │ │
│  │ 任务提示词                                                      │ │
│  │ ┌────────────────────────────────────────────────────────────┐ │ │
│  │ │                                                             │ │ │
│  │ │  [文本输入框]                                               │ │ │
│  │ │                                                             │ │ │
│  │ └────────────────────────────────────────────────────────────┘ │ │
│  │                                                                 │ │
│  │ 提示：最终提示词 = 内置提示词 + 您填写的内容                    │ │
│  │ 预览：/nmc-td-analysist 修复本TD，问题为: [您填写的内容]       │ │
│  └────────────────────────────────────────────────────────────────┘ │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐ │
│  │ 底部操作栏                                                      │ │
│  │                                                                 │ │
│  │                    [上一步]  [继续 →]                          │ │
│  │                              或（最后一步）                      │ │
│  │                    [上一步]  [完成]                             │ │
│  └────────────────────────────────────────────────────────────────┘ │
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 弹窗设计

### 配置编辑弹窗

```
┌─────────────────────────────────────────────────────────────────────┐
│                        配置编辑弹窗                                   │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐ │
│  │ Step 1: 前置命令                                          ✕  │ │
│  ├────────────────────────────────────────────────────────────────┤ │
│  │                                                                 │ │
│  │  ┌────────────────────────────────────────────────────────────┐ │ │
│  │  │                                                             │ │ │
│  │  │  [文本框/文本域]                                            │ │ │
│  │  │                                                             │ │ │
│  │  │  多行配置项使用 textarea                                    │ │ │
│  │  │                                                             │ │ │
│  │  └────────────────────────────────────────────────────────────┘ │ │
│  │                                                                 │ │
│  └────────────────────────────────────────────────────────────────┘ │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐ │
│  │                              [取消]  [确定]                    │ │
│  └────────────────────────────────────────────────────────────────┘ │
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 组件设计

### 1. 步骤矩阵组件 (StepMatrix)

```javascript
// 步骤矩阵组件
class StepMatrix {
    constructor(container, options) {
        this.container = container;
        this.mode = options.mode || 'template'; // 'template' | 'task'
        this.steps = options.steps || [];
        this.onStepChange = options.onStepChange || (() => {});
        this.onAddStep = options.onAddStep || (() => {});
    }

    render() {
        this.container.innerHTML = this.steps.map((step, index) =>
            this.renderStep(step, index)
        ).join('') + this.renderAddButton();
        this.bindEvents();
    }

    renderStep(step, index) {
        const boxes = this.getBoxesForMode(step, index);
        return `
            <div class="step-row">
                <span class="step-label">Step ${index + 1}:</span>
                <div class="step-boxes">
                    ${boxes.map(box => this.renderBox(box, index)).join('')}
                </div>
            </div>
        `;
    }

    getBoxesForMode(step, index) {
        const baseBoxes = [
            { key: 'pre_command', label: '前置命令', value: step.pre_command },
            { key: 'builtin_prompt', label: '内置提示词', value: step.builtin_prompt },
        ];

        if (this.mode === 'template') {
            baseBoxes.push({ key: 'prompt_guide', label: '提示词填写引导', value: step.prompt_guide });
        } else {
            baseBoxes.push({ key: 'prompt', label: '提示词', value: step.prompt });
        }

        baseBoxes.push({ key: 'post_command', label: '后置命令', value: step.post_command });

        return baseBoxes;
    }

    renderBox(box, stepIndex) {
        const isConfigured = box.value && box.value.trim();
        const className = isConfigured ? 'configured' : 'unconfigured';
        return `
            <div class="step-box ${className}"
                 data-step="${stepIndex}"
                 data-key="${box.key}"
                 data-value="${box.value || ''}"
                 title="${isConfigured ? box.value : '点击配置'}">
                ${box.label}
            </div>
        `;
    }
}
```

### 2. 引导填写组件 (GuidedInput)

```javascript
// 引导填写组件
class GuidedInput {
    constructor(container, template) {
        this.container = container;
        this.template = template;
        this.currentStep = 0;
        this.userInputs = {};
        this.guidedSteps = this.filterGuidedSteps();
    }

    filterGuidedSteps() {
        // 只显示有"提示词填写引导"的步骤
        return this.template.steps.filter(step => step.prompt_guide);
    }

    render() {
        if (this.guidedSteps.length === 0) {
            this.onComplete();
            return;
        }

        const step = this.guidedSteps[this.currentStep];
        this.container.innerHTML = `
            <div class="guided-input">
                <div class="guided-header">
                    <span class="step-indicator">Step ${this.currentStep + 1}/${this.guidedSteps.length}</span>
                </div>
                <div class="guided-guide">
                    <div class="guide-label">💡 提示词填写引导</div>
                    <div class="guide-content">${step.prompt_guide}</div>
                </div>
                <div class="guided-input-area">
                    <label>任务提示词</label>
                    <textarea id="userPromptInput" placeholder="请输入..."></textarea>
                    <div class="preview">
                        预览：${step.builtin_prompt || ''}<span class="user-part">[您填写的内容]</span>
                    </div>
                </div>
                <div class="guided-actions">
                    ${this.currentStep > 0 ? '<button class="btn btn-secondary" onclick="guidedInput.prevStep()">上一步</button>' : ''}
                    <button class="btn btn-primary" onclick="guidedInput.nextStep()">
                        ${this.currentStep < this.guidedSteps.length - 1 ? '继续' : '完成'}
                    </button>
                </div>
            </div>
        `;
    }

    nextStep() {
        const input = document.getElementById('userPromptInput');
        const step = this.guidedSteps[this.currentStep];
        this.userInputs[step.id] = input.value;

        if (this.currentStep < this.guidedSteps.length - 1) {
            this.currentStep++;
            this.render();
        } else {
            this.onComplete();
        }
    }

    prevStep() {
        if (this.currentStep > 0) {
            this.currentStep--;
            this.render();
        }
    }

    onComplete() {
        // 创建任务，进入编辑页面
    }
}
```

---

## CSS 样式规范

```css
/* ========== 步骤矩阵样式 ========== */

.step-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 12px;
    padding: 12px;
    background: var(--bg-surface);
    border: 1px solid var(--border-light);
    border-radius: var(--radius-md);
}

.step-label {
    font-weight: 600;
    color: var(--text-primary);
    min-width: 60px;
}

.step-boxes {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    flex: 1;
}

.step-box {
    padding: 6px 12px;
    border-radius: 4px;
    font-size: 0.8rem;
    cursor: pointer;
    transition: all 0.15s;
    border: 1px solid transparent;
}

.step-box.unconfigured {
    background: var(--bg-muted);
    color: var(--text-faint);
    border-color: var(--border-light);
    opacity: 0.6;
}

.step-box.configured {
    background: var(--success-light);
    color: var(--success);
    border-color: var(--success);
}

.step-box:hover {
    transform: translateY(-1px);
    box-shadow: 0 2px 4px rgba(0,0,0,0.1);
}

.step-checkbox {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.8rem;
    color: var(--text-secondary);
    cursor: pointer;
    padding: 6px 12px;
}

.step-checkbox input {
    width: 16px;
    height: 16px;
    cursor: pointer;
}

/* ========== 引导填写样式 ========== */

.guided-input {
    max-width: 600px;
    margin: 40px auto;
    padding: 24px;
    background: var(--bg-surface);
    border: 1px solid var(--border-light);
    border-radius: var(--radius-lg);
}

.guided-header {
    text-align: center;
    margin-bottom: 24px;
}

.step-indicator {
    font-size: 0.9rem;
    color: var(--text-muted);
}

.guided-guide {
    background: var(--primary-light);
    border: 1px solid var(--primary);
    border-radius: var(--radius-md);
    padding: 16px;
    margin-bottom: 20px;
}

.guide-label {
    font-weight: 600;
    color: var(--primary);
    margin-bottom: 8px;
}

.guide-content {
    color: var(--text-primary);
}

.guided-input-area label {
    display: block;
    font-weight: 500;
    margin-bottom: 8px;
    color: var(--text-primary);
}

.guided-input-area textarea {
    width: 100%;
    min-height: 100px;
    padding: 12px;
    border: 1px solid var(--border-medium);
    border-radius: var(--radius-md);
    font-size: 0.9rem;
    resize: vertical;
}

.guided-input-area .preview {
    margin-top: 12px;
    padding: 12px;
    background: var(--bg-elevated);
    border-radius: var(--radius-md);
    font-size: 0.85rem;
    color: var(--text-secondary);
}

.guided-input-area .user-part {
    color: var(--primary);
    font-style: italic;
}

.guided-actions {
    display: flex;
    justify-content: flex-end;
    gap: 12px;
    margin-top: 24px;
}

/* ========== 添加步骤按钮 ========== */

.add-step-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 12px;
    border: 2px dashed var(--border-dark);
    border-radius: var(--radius-md);
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.15s;
    margin-top: 12px;
}

.add-step-btn:hover {
    border-color: var(--primary);
    color: var(--primary);
    background: var(--primary-light);
}
```

---

## 文件变更清单

| 文件 | 变更类型 | 说明 |
|------|----------|------|
| public/index.html | 修改 | 新增步骤矩阵组件、引导填写组件、弹窗组件 |
| server.js | 无变更 | 复用现有 API |

---

## 实现优先级

### 第一阶段：步骤矩阵组件
1. 步骤矩阵 CSS 样式
2. 步骤矩阵 JavaScript 组件
3. 方框状态管理（亮/暗）
4. 悬浮提示功能

### 第二阶段：弹窗编辑
5. 配置编辑弹窗组件
6. 弹窗标题格式（Step X: 配置项名称）
7. 保存后更新方框状态

### 第三阶段：任务创建流程
8. 模板选择下拉框简化
9. 引导填写页面
10. 流程跳转逻辑

### 第四阶段：模板编辑改造
11. 模板编辑页面改用步骤矩阵
12. 任务编辑页面改用步骤矩阵
