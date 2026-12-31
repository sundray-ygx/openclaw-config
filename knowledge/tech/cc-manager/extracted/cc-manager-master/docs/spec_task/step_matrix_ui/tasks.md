# CC Remote Control - 步骤矩阵视图任务清单

## 任务概述

| 项目 | 值 |
|------|-----|
| Feature | step_matrix_ui |
| 创建时间 | 2026-03-30 |
| 预计任务数 | 12 |

---

## 任务列表

### 任务1: 添加步骤矩阵 CSS 样式

- [x] **目标**: 新增步骤矩阵组件的基础 CSS 样式
- **涉及文件**: `public/index.html` (style 部分)
- **完成说明**: 已添加 `.step-matrix`, `.step-matrix-row`, `.step-box`, `.step-checkbox`, `.add-step-btn` 等样式，以及引导填写页面样式

---

### 任务2: 实现步骤矩阵 JavaScript 组件

- [x] **目标**: 创建 StepMatrix 类，支持模板和任务两种模式
- **涉及文件**: `public/index.html` (script 部分)
- **完成说明**: 已创建 `StepMatrix` 类，支持 `template` 和 `task` 两种模式

---

### 任务3: 实现方框状态管理

- [x] **目标**: 实现方框的亮色/暗色状态切换逻辑
- **涉及文件**: `public/index.html`
- **完成说明**: 已在 `renderBox()` 方法中根据配置项内容判断状态，切换 `configured` / `unconfigured` 类名

---

### 任务4: 实现悬浮提示功能

- [x] **目标**: 鼠标悬浮时显示配置内容摘要
- **涉及文件**: `public/index.html`
- **完成说明**: 已通过 `title` 属性实现悬浮提示，截取前30字符作为摘要

---

### 任务5: 实现配置编辑弹窗组件

- [x] **目标**: 创建通用的配置编辑弹窗组件
- **涉及文件**: `public/index.html`
- **完成说明**: 已添加 `#configEditModal` 弹窗 HTML 和相关函数

---

### 任务6: 实现弹窗数据交互

- [x] **目标**: 弹窗与步骤矩阵的数据绑定
- **涉及文件**: `public/index.html`
- **完成说明**: 已实现 `stepMatrixOpenEditor()`, `saveConfigEdit()` 函数，完成数据绑定

---

### 任务7: 简化模板选择下拉框

- [x] **目标**: 移除任务类型选择，简化模板选择
- **涉及文件**: `public/index.html`
- **完成说明**: 已移除"简单任务/复杂任务"选项，模板下拉框只显示"无"、系统模板、自定义模板

---

### 任务8: 实现引导填写组件

- [x] **目标**: 创建引导填写组件，支持分步填写提示词
- **涉及文件**: `public/index.html`
- **完成说明**: 已实现 `startGuidedInput()`, `renderGuidedStep()`, `guidedNextStep()`, `guidedPrevStep()`, `finishGuidedInput()` 等函数

---

### 任务9: 实现引导填写页面 HTML 结构

- [x] **目标**: 添加引导填写页面的 HTML 容器
- **涉及文件**: `public/index.html`
- **完成说明**: 已添加 `#guidedInputPage` 页面容器

---

### 任务10: 实现任务创建流程跳转

- [x] **目标**: 根据模板选择决定进入引导填写或直接编辑
- **涉及文件**: `public/index.html`
- **完成说明**: 已在 `onTaskTemplateSelect()` 中实现流程跳转逻辑

---

### 任务11: 改造模板编辑页面

- [x] **目标**: 模板编辑使用步骤矩阵视图替代原有表单
- **涉及文件**: `public/index.html`
- **完成说明**: 已修改 `showCreateTemplateModal()`, `editTemplate()`, `renderTemplateStepMatrix()` 函数

---

### 任务12: 改造任务编辑页面

- [x] **目标**: 任务编辑使用步骤矩阵视图
- **涉及文件**: `public/index.html`
- **完成说明**: 已修改 `showCreateTaskModal()`, `editTask()`, `saveTaskEdit()`, `renderTaskStepMatrix()` 函数

---

## 测试验证

- [x] 运行部署脚本: `bash deploy.sh`
- [x] 访问 http://localhost:3344/index.html
- [x] 验证模板编辑步骤矩阵显示
- [x] 验证任务编辑步骤矩阵显示
- [x] 验证方框亮/暗状态切换
- [x] 验证弹窗编辑功能
- [x] 验证引导填写流程
- [x] 验证"无"模板直接进入编辑
- [x] 验证新建默认步骤

**测试时间**: 2026-03-30
**测试结果**: ✅ 全部通过

---

## Git 提交

- [ ] 创建功能分支: `feature/step-matrix-ui`
- [ ] 提交代码
- [ ] 推送到远程
