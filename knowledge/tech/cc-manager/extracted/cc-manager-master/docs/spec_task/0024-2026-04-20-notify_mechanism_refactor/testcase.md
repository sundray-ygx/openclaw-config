# 通知机制重构 测试用例文档

## Feature: 通知渠道联合配置

**需求来源**: REQ-001
**优先级**: P0

### Scenario 1: 保存多渠道配置

**Given** 用户已登录 CC Manager
**When** 用户配置并保存多个通知渠道（企业微信 + Windows）
**Then** 系统应成功保存所有渠道配置

**验收标准**: AC-001.1
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_REQ001_AC001_保存多渠道配置`

### Scenario 2: 无渠道时跳过通知

**Given** 用户未配置任何通知渠道
**When** 会话完成需要发送通知
**Then** 系统应跳过通知发送流程

**验收标准**: AC-001.4
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_REQ001_AC004_无渠道时跳过通知`

---

## Feature: 渠道独立地址配置

**需求来源**: REQ-002
**优先级**: P0

### Scenario 1: 映射地址配置

**Given** 用户配置映射地址为 "myserver.com:443"
**When** 保存渠道配置并设置地址类型为 "mapped"
**Then** 系统应使用映射地址生成通知 URL

**验收标准**: AC-002.2
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_REQ002_AC002_映射地址配置`

### Scenario 2: 本机地址配置

**Given** 用户配置地址类型为 "local"
**When** 保存渠道配置
**Then** 系统应使用 localhost:port 生成通知 URL

**验收标准**: AC-002.1
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_REQ002_AC001_本机地址配置`

---

## Feature: 渠道独立合并配置

**需求来源**: REQ-003
**优先级**: P1

### Scenario 1: 合并窗口配置

**Given** 用户为企业微信配置 30 秒合并窗口
**And** 用户为 Windows 配置 0 秒（不合并）
**When** 保存配置
**Then** 各渠道合并窗口独立生效

**验收标准**: AC-003.1
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_REQ003_AC001_合并窗口配置`

### Scenario 2: 禁用合并

**Given** 用户配置合并窗口为 0
**When** 保存配置
**Then** 系统应立即发送单条通知

**验收标准**: AC-003.2
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_REQ003_AC002_禁用合并`

---

## Feature: URL 跳转目标配置

**需求来源**: REQ-005, REQ-006
**优先级**: P1

### Scenario 1: URL 跳转配置保存

**Given** 用户为企业微信配置跳转到列表页
**And** 用户为 Windows 配置跳转到单会话页（移动端）
**When** 保存配置
**Then** 各渠道 URL 跳转目标独立保存

**验收标准**: AC-005.1, AC-006.1, AC-006.2
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_REQ005_006_URL跳转配置`

---

## Feature: 配置界面验证

**需求来源**: REQ-007
**优先级**: P0

### Scenario 1: Tab 切换功能

**Given** 用户打开设置面板
**When** 点击不同的渠道 Tab
**Then** 显示对应的渠道配置面板

**验收标准**: AC-007.1
**测试类型**: E2E
**测试框架**: Playwright
**测试函数**: `test_REQ007_AC0071_Tab切换功能`

### Scenario 2: 渠道开关功能

**Given** 用户打开设置面板
**When** 点击渠道启用/关闭开关
**Then** 配置区域置灰/恢复

**验收标准**: AC-007.2
**测试类型**: E2E
**测试框架**: Playwright
**测试函数**: `test_REQ007_AC0072_渠道开关功能`

### Scenario 3: 默认关闭状态

**Given** 用户首次打开设置面板
**When** 查看各渠道状态
**Then** 所有渠道开关均为关闭状态

**验收标准**: AC-007.3
**测试类型**: E2E
**测试框架**: Playwright
**测试函数**: `test_REQ007_AC0073_默认关闭状态`

### Scenario 4: 必填项验证

**Given** 用户启用企业微信渠道
**When** 未填写 webhookUrl 就保存
**Then** 系统应返回错误提示

**验收标准**: AC-007.4
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_REQ007_AC0074_必填项验证`

---

## Feature: 新建会话默认通知

**需求来源**: REQ-008
**优先级**: P1

### Scenario 1: 默认开启通知

**Given** 系统配置了 defaultNotifyOnComplete = true
**When** 用户创建新会话（不指定 notifyOnComplete）
**Then** 会话的 notifyOnComplete 应为 true

**验收标准**: AC-008.1
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_REQ008_AC0081_默认开启通知`

### Scenario 2: 手动关闭通知

**Given** 用户创建会话时指定 notifyOnComplete = false
**When** 会话创建成功
**Then** 会话的 notifyOnComplete 应为 false

**验收标准**: AC-008.2
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_REQ008_AC0082_手动关闭通知`

---

## Feature: 向后兼容

**需求来源**: NFR-001
**优先级**: P0

### Scenario 1: 旧配置格式兼容

**Given** 用户使用旧格式配置（notifyType + webhookUrl）
**When** 保存配置
**Then** 系统应保留旧配置格式

**验收标准**: NFR-001
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_NFR001_旧配置兼容`

---

## Feature: Dim (Mattermost) 通知渠道

**需求来源**: REQ-dim
**优先级**: P1

### Scenario 1: Dim 渠道配置保存

**Given** 用户配置 Dim 渠道
**When** 保存包含 dimWebhookUrl 的渠道配置
**Then** 系统应成功保存 Dim 渠道配置

**验收标准**: AC-DIM.1
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_DIM_AC001_渠道配置保存`

### Scenario 2: Dim Webhook 测试接口

**Given** 用户已配置 Dim Webhook URL
**When** 调用 /api/test-webhook 接口测试 Dim 渠道
**Then** 系统应发送测试消息并返回成功状态

**验收标准**: AC-DIM.2
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_DIM_AC002_Webhook测试接口`

### Scenario 3: Dim 渠道必填项验证

**Given** 用户启用 Dim 渠道
**When** 未填写 dimWebhookUrl 就保存
**Then** 系统应返回错误提示

**验收标准**: AC-DIM.3
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_DIM_AC003_必填项验证`

### Scenario 4: Dim 渠道独立配置

**Given** 用户为 Dim 配置独立选项
**When** 保存配置（地址类型、合并窗口、跳转目标）
**Then** 各配置项独立保存且正确读取

**验收标准**: AC-DIM.4
**测试类型**: API
**测试框架**: Go
**测试函数**: `Test_DIM_AC004_独立配置项`

### Scenario 5: Dim 渠道 UI 配置

**Given** 用户打开设置面板
**When** 切换到 Dim Tab 并配置
**Then** 配置正确保存并加载

**验收标准**: AC-DIM.5
**测试类型**: E2E
**测试框架**: Playwright
**测试函数**: `test_DIM_AC005_UI配置`

---

## 测试任务列表

### 任务 1: Go API 测试

**测试类型**: API
**测试框架**: Go
**优先级**: P0
**依赖**: 无

**测试文件**: `testcase/go_apitest/notify_refactor_test.go`

**测试场景**:
- Scenario 1: 保存多渠道配置
- Scenario 2: 映射地址配置
- Scenario 3: 本机地址配置
- Scenario 4: 合并窗口配置
- Scenario 5: URL 跳转配置
- Scenario 6: 必填项验证
- Scenario 7: 默认通知测试
- Scenario 8: 旧配置兼容
- Scenario 9: 触发测试通知
- Scenario 10: Dim 渠道配置保存
- Scenario 11: Dim Webhook 测试接口
- Scenario 12: Dim 必填项验证
- Scenario 13: Dim 独立配置项

**验证命令**:
```bash
cd testcase/go_apitest && go mod tidy && go test -v ./...
```

### 任务 2: Playwright E2E 测试

**测试类型**: E2E
**测试框架**: Playwright
**优先级**: P1
**依赖**: 任务 1 通过

**测试文件**: `testcase/playwright_test/test_notify_settings.py`

**测试场景**:
- Scenario 1: Tab 切换功能（含 Dim 渠道）
- Scenario 2: 渠道开关功能
- Scenario 3: 默认关闭状态（含 Dim 渠道）
- Scenario 4: 地址类型选择
- Scenario 5: URL 目标选择
- Scenario 6: 合并窗口输入
- Scenario 7: Dim 渠道 UI 配置
- Scenario 8: Dim 必填项验证
- Scenario 5: URL 目标选择
- Scenario 6: 合并窗口输入

**验证命令**:
```bash
cd testcase/playwright_test && pip install -r requirements.txt && playwright install chromium && pytest -v
```

---

## 测试执行记录

### 执行时间
2026-04-21 00:42:00 (首次)

### Go API 测试结果
- 通过: 11
- 失败: 0
- 失败用例: 无

```
=== RUN   TestNotifyRefactorSuite
=== RUN   TestNotifyRefactorSuite/Test_NFR001_旧配置兼容
=== RUN   TestNotifyRefactorSuite/Test_REQ001_AC001_保存多渠道配置
=== RUN   TestNotifyRefactorSuite/Test_REQ001_AC004_无渠道时跳过通知
=== RUN   TestNotifyRefactorSuite/Test_REQ002_AC001_本机地址配置
=== RUN   TestNotifyRefactorSuite/Test_REQ002_AC002_映射地址配置
=== RUN   TestNotifyRefactorSuite/Test_REQ003_AC001_合并窗口配置
=== RUN   TestNotifyRefactorSuite/Test_REQ003_AC002_禁用合并
=== RUN   TestNotifyRefactorSuite/Test_REQ005_006_URL跳转配置
=== RUN   TestNotifyRefactorSuite/Test_REQ007_AC0074_必填项验证
=== RUN   TestNotifyRefactorSuite/Test_REQ008_AC0081_默认开启通知
=== RUN   TestNotifyRefactorSuite/Test_REQ008_AC0082_手动关闭通知
--- PASS: TestNotifyRefactorSuite (0.55s)
PASS
```

---

### 执行时间
2026-04-21 01:15:00 (新增触发通知功能)

### Go API 测试结果
- 通过: 13
- 失败: 0
- 失败用例: 无

```
=== RUN   TestNotifyRefactorSuite
=== RUN   TestNotifyRefactorSuite/Test_NFR001_旧配置兼容
=== RUN   TestNotifyRefactorSuite/Test_REQ001_AC001_保存多渠道配置
=== RUN   TestNotifyRefactorSuite/Test_REQ001_AC004_无渠道时跳过通知
=== RUN   TestNotifyRefactorSuite/Test_REQ002_AC001_本机地址配置
=== RUN   TestNotifyRefactorSuite/Test_REQ002_AC002_映射地址配置
=== RUN   TestNotifyRefactorSuite/Test_REQ003_AC001_合并窗口配置
=== RUN   TestNotifyRefactorSuite/Test_REQ003_AC002_禁用合并
=== RUN   TestNotifyRefactorSuite/Test_REQ005_006_URL跳转配置
=== RUN   TestNotifyRefactorSuite/Test_REQ007_AC0074_必填项验证
=== RUN   TestNotifyRefactorSuite/Test_REQ008_AC0081_默认开启通知
=== RUN   TestNotifyRefactorSuite/Test_REQ008_AC0082_手动关闭通知
=== RUN   TestNotifyRefactorSuite/Test_TriggerTestNotify_无渠道配置
=== RUN   TestNotifyRefactorSuite/Test_TriggerTestNotify_触发测试通知
--- PASS: TestNotifyRefactorSuite (1.93s)
PASS
```

### Playwright E2E 测试结果
- 通过: 9
- 失败: 0
- 失败用例: 无

```
test_notify_settings.py::TestNotifySettingsUI::test_REQ007_AC0071_Tab切换功能 PASSED
test_notify_settings.py::TestNotifySettingsUI::test_REQ007_AC0072_渠道开关功能 PASSED
test_notify_settings.py::TestNotifySettingsUI::test_REQ007_AC0073_默认关闭状态 PASSED
test_notify_settings.py::TestNotifySettingsUI::test_REQ007_AC0074_必填项验证 PASSED
test_notify_settings.py::TestNotifySettingsUI::test_REQ007_AC0075_保存加载配置 PASSED
test_notify_settings.py::TestDefaultNotify::test_REQ008_AC0081_默认开启通知开关 PASSED
test_notify_settings.py::TestAddressTypeSelection::test_REQ002_地址类型切换 PASSED
test_notify_settings.py::TestUrlTargetSelection::test_REQ005_006_URL目标切换 PASSED
test_notify_settings.py::TestMergeWindowInput::test_REQ003_合并窗口输入 PASSED
============================= 9 passed in 37.17s ==============================
```

---

### 执行时间
2026-04-21 12:55:00 (新增 Dim 渠道测试)

### Go API 测试结果
- 通过: 17
- 失败: 0
- 失败用例: 无

```
=== RUN   TestNotifyRefactorSuite
=== RUN   TestNotifyRefactorSuite/Test_DIM_AC001_渠道配置保存
=== RUN   TestNotifyRefactorSuite/Test_DIM_AC002_Webhook测试接口
=== RUN   TestNotifyRefactorSuite/Test_DIM_AC003_必填项验证
=== RUN   TestNotifyRefactorSuite/Test_DIM_AC004_独立配置项
=== RUN   TestNotifyRefactorSuite/Test_NFR001_旧配置兼容
=== RUN   TestNotifyRefactorSuite/Test_REQ001_AC001_保存多渠道配置
=== RUN   TestNotifyRefactorSuite/Test_REQ001_AC004_无渠道时跳过通知
=== RUN   TestNotifyRefactorSuite/Test_REQ002_AC001_本机地址配置
=== RUN   TestNotifyRefactorSuite/Test_REQ002_AC002_映射地址配置
=== RUN   TestNotifyRefactorSuite/Test_REQ003_AC001_合并窗口配置
=== RUN   TestNotifyRefactorSuite/Test_REQ003_AC002_禁用合并
=== RUN   TestNotifyRefactorSuite/Test_REQ005_006_URL跳转配置
=== RUN   TestNotifyRefactorSuite/Test_REQ007_AC0074_必填项验证
=== RUN   TestNotifyRefactorSuite/Test_REQ008_AC0081_默认开启通知
=== RUN   TestNotifyRefactorSuite/Test_REQ008_AC0082_手动关闭通知
=== RUN   TestNotifyRefactorSuite/Test_TriggerTestNotify_无渠道配置
=== RUN   TestNotifyRefactorSuite/Test_TriggerTestNotify_触发测试通知
--- PASS: TestNotifyRefactorSuite (2.38s)
PASS
```

### Playwright E2E 测试结果
- 通过: 11
- 失败: 0
- 失败用例: 无

```
test_notify_settings.py::TestNotifySettingsUI::test_REQ007_AC0071_Tab切换功能 PASSED
test_notify_settings.py::TestNotifySettingsUI::test_REQ007_AC0072_渠道开关功能 PASSED
test_notify_settings.py::TestNotifySettingsUI::test_REQ007_AC0073_默认关闭状态 PASSED
test_notify_settings.py::TestNotifySettingsUI::test_REQ007_AC0074_必填项验证 PASSED
test_notify_settings.py::TestNotifySettingsUI::test_REQ007_AC0075_保存加载配置 PASSED
test_notify_settings.py::TestDefaultNotify::test_REQ008_AC0081_默认开启通知开关 PASSED
test_notify_settings.py::TestAddressTypeSelection::test_REQ002_地址类型切换 PASSED
test_notify_settings.py::TestUrlTargetSelection::test_REQ005_006_URL目标切换 PASSED
test_notify_settings.py::TestMergeWindowInput::test_REQ003_合并窗口输入 PASSED
test_notify_settings.py::TestDimChannel::test_DIM_AC005_UI配置 PASSED
test_notify_settings.py::TestDimChannel::test_DIM_必填项验证 PASSED
============================= 11 passed in 58.05s ==============================
```
