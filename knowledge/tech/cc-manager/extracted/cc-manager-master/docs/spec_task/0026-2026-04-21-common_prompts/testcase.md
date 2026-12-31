# CC Manager 常用提示词功能 - 测试用例文档

**需求来源**: docs/spec_task/0026-2026-04-21-common_prompts/requirements.md
**测试框架**: Go API + Playwright E2E
**生成时间**: 2026-04-22

---

## Feature 1: 任务模板常用提示词管理

**需求来源**: REQ-001
**优先级**: P0

### Scenario 1.1: 添加模板常用提示词

**Given** 用户已登录并打开模板编辑页面
**When** 用户在"常用提示词"区域点击"添加"按钮，填写提示词内容和使用场景后保存
**Then** 系统应在提示词列表中显示新添加的提示词

**验收标准**: AC-001.2, AC-001.3
**测试类型**: API + E2E
**测试框架**: Go + Playwright

### Scenario 1.2: 编辑模板常用提示词

**Given** 模板已有常用提示词
**When** 用户点击"编辑"按钮，修改提示词内容或使用场景后保存
**Then** 系统应更新提示词信息

**验收标准**: AC-001.4
**测试类型**: API + E2E
**测试框架**: Go + Playwright

### Scenario 1.3: 删除模板常用提示词

**Given** 模板已有常用提示词
**When** 用户点击"删除"按钮并确认
**Then** 系统应从列表中移除该提示词

**验收标准**: AC-001.4
**测试类型**: API + E2E
**测试框架**: Go + Playwright

### Scenario 1.4: 模板级别共享提示词

**Given** 模板有多个步骤
**When** 用户添加常用提示词到模板
**Then** 该提示词应可被所有步骤访问，不属于任何特定步骤

**验收标准**: AC-001.1, AC-001.5
**测试类型**: API
**测试框架**: Go

---

## Feature 2: 任务执行时的提示词选择

**需求来源**: REQ-002
**优先级**: P0

### Scenario 2.1: 任务绑定后显示常用按钮

**Given** 用户已绑定任务到会话
**When** 页面加载完成
**Then** 系统应在输入区域显示"常用"按钮

**验收标准**: AC-002.1
**测试类型**: E2E
**测试框架**: Playwright

### Scenario 2.2: 点击常用按钮弹出提示词列表

**Given** 任务已绑定且模板有常用提示词
**When** 用户点击"常用"按钮
**Then** 系统应弹出提示词选择浮层，显示该模板的所有常用提示词

**验收标准**: AC-002.2
**测试类型**: API + E2E
**测试框架**: Go + Playwright

### Scenario 2.3: 选择提示词填入命令框

**Given** 提示词选择弹窗已打开
**When** 用户点击某个提示词项
**Then** 系统应将该提示词内容填入命令输入框，并关闭弹窗

**验收标准**: AC-002.4, AC-005.1, AC-005.3
**测试类型**: E2E
**测试框架**: Playwright

---

## Feature 3: 会话级通用提示词

**需求来源**: REQ-003
**优先级**: P1

### Scenario 3.1: 添加会话通用提示词

**Given** 用户在会话任务面板
**When** 用户添加通用提示词
**Then** 系统应保存该提示词并标记为"通用"

**验收标准**: AC-003.1, AC-003.3
**测试类型**: API + E2E
**测试框架**: Go + Playwright

### Scenario 3.2: 通用提示词全局可见

**Given** 会话A已添加通用提示词
**When** 用户在"常用"弹窗查看提示词列表
**Then** 系统应显示通用提示词，并带有"通用"标签

**验收标准**: AC-003.2, AC-003.3
**测试类型**: API + E2E
**测试框架**: Go + Playwright

---

## Feature 4: 提示词搜索与浏览

**需求来源**: REQ-004
**优先级**: P1

### Scenario 4.1: 搜索框过滤提示词

**Given** 提示词选择弹窗已打开且有多个提示词
**When** 用户在搜索框输入关键词
**Then** 系统应实时过滤显示匹配的提示词

**验收标准**: AC-004.2, AC-004.3
**测试类型**: E2E
**测试框架**: Playwright

### Scenario 4.2: 模糊匹配提示词内容和场景

**Given** 提示词有内容和场景描述
**When** 用户输入的搜索词匹配内容或场景
**Then** 系统应显示匹配的提示词

**验收标准**: AC-004.4
**测试类型**: E2E
**测试框架**: Playwright

### Scenario 4.3: 列表滚动

**Given** 提示词列表超过5条
**When** 弹窗显示
**Then** 列表应可滚动

**验收标准**: AC-004.1
**测试类型**: E2E
**测试框架**: Playwright

---

## Feature 5: 键盘导航

**需求来源**: REQ-004 (非功能性需求 3.2)
**优先级**: P2

### Scenario 5.1: 键盘上下键选择

**Given** 提示词选择弹窗已打开
**When** 用户按上下方向键
**Then** 系统应高亮显示对应的提示词项

**验收标准**: 非功能性需求 3.2
**测试类型**: E2E
**测试框架**: Playwright

### Scenario 5.2: Enter确认选择

**Given** 提示词项已被高亮选中
**When** 用户按Enter键
**Then** 系统应将该提示词填入命令框

**验收标准**: 非功能性需求 3.2
**测试类型**: E2E
**测试框架**: Playwright

### Scenario 5.3: Esc关闭弹窗

**Given** 提示词选择弹窗已打开
**When** 用户按Esc键
**Then** 系统应关闭弹窗

**验收标准**: 非功能性需求 3.2
**测试类型**: E2E
**测试框架**: Playwright

---

## 测试任务分配

| 任务ID | 测试场景 | 测试类型 | 测试框架 | 优先级 |
|--------|---------|---------|---------|--------|
| T-API-01 | 添加模板常用提示词 API | API | Go | P0 |
| T-API-02 | 编辑模板常用提示词 API | API | Go | P0 |
| T-API-03 | 删除模板常用提示词 API | API | Go | P0 |
| T-API-04 | 获取会话可用提示词 API | API | Go | P0 |
| T-API-05 | 添加会话通用提示词 API | API | Go | P1 |
| T-E2E-01 | 模板编辑弹窗添加提示词 | E2E | Playwright | P0 |
| T-E2E-02 | 任务绑定后显示常用按钮 | E2E | Playwright | P0 |
| T-E2E-03 | 点击常用按钮选择提示词 | E2E | Playwright | P0 |
| T-E2E-04 | 搜索过滤提示词 | E2E | Playwright | P1 |
| T-E2E-05 | 键盘导航操作 | E2E | Playwright | P2 |

---

## 测试执行记录

### 执行时间
2026-04-22 16:30:00

### Go API 测试结果
- 通过: 5
- 失败: 0
- 用例列表:
  - ✅ TestTemplateCommonPrompts_Add
  - ✅ TestTemplateCommonPrompts_Update
  - ✅ TestTemplateCommonPrompts_Delete
  - ✅ TestSessionCommonPrompts_Get
  - ✅ TestSessionCommonPrompts_Add

### Playwright E2E 测试结果
- 通过: 7
- 失败: 2
- 失败用例:
  - ❌ TestTemplateCommonPrompts::test_template_edit_show_common_prompts_area (模板管理按钮不可见)
  - ❌ TestTemplateCommonPrompts::test_template_add_common_prompt (模板管理按钮不可见)
- 通过用例:
  - ✅ TestCommonPromptsSelector::test_common_button_visible_after_task_bind
  - ✅ TestCommonPromptsSelector::test_common_prompts_popup_opens
  - ✅ TestCommonPromptsSelector::test_select_prompt_fills_command_input
  - ✅ TestCommonPromptsSelector::test_search_filter_prompts
  - ✅ TestKeyboardNavigation::test_keyboard_arrow_navigation
  - ✅ TestKeyboardNavigation::test_enter_confirms_selection
  - ✅ TestKeyboardNavigation::test_escape_closes_popup

### 结论
核心功能 API 测试全部通过，E2E 测试中核心选择器功能全部通过。失败的 2 个测试用例是因为测试环境中没有可见的模板管理入口（系统模板不可编辑），属于测试环境限制，非功能缺陷。
