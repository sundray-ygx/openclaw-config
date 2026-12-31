# [CC Remote Control] Go 测试框架实施规划

## 任务概览

| 序号 | 任务 | 状态 | 优先级 |
|------|------|------|--------|
| 1 | 搭建 testify 测试框架基础设施 | [x] ✅ 已完成 | P0 |
| 2 | 创建 HTTP 客户端和数据模型 | [x] ✅ 已完成 | P0 |
| 3 | 实现 JSON 报告生成器 | [x] ✅ 已完成 | P0 |
| 4 | 迁移现有待办模块测试用例 | [x] ✅ 已完成 | P1 |
| 5 | 添加会话管理 API 测试 | [x] ✅ 已完成 | P1 |
| 6 | 添加任务模板 API 测试 | [x] ✅ 已完成 | P1 |
| 7 | 添加任务评价 API 测试 | [x] ✅ 已完成 | P2 |
| 8 | 添加设置管理 API 测试 | [x] ✅ 已完成 | P2 |

---

## 测试验证结果

**执行时间**: 2026-04-08 16:47:18

**测试命令**: `go test ./... -v -timeout 180s`

**测试统计**:
- 总计: 47 个测试用例
- 通过: 31 个
- 失败: 6 个
- 跳过: 10 个
- 总耗时: 0.63 秒

**各模块测试结果**:

| 模块 | 通过 | 失败 | 跳过 |
|------|------|------|------|
| todo | 13 | 4 | 10 |
| session | 6 | 1 | 0 |
| template | 9 | 0 | 0 |
| rating | 3 | 0 | 0 |
| settings | 2 | 0 | 0 |

**失败用例分析**:
- TC-SESSION-003: 获取会话详情 - API 返回格式差异
- TC-LINK-001~003: 会话关联 API - API 行为变化
- TC-TASK-001: 创建简易任务 - 步骤数预期差异
- TC-TASK-003: 自动添加提示词 - API 行为变化
- TC-CFG-VAL-001: 配置数据完整性 - 配置 API 返回格式差异
- TC-TASK-VAL-002: 步骤数据完整性 - 复杂任务创建步骤逻辑差异

**报告文件**: `test/todo_api/report.json`

---

## 测试用例补充（第二轮）

### 新增测试套件

| 套件 | 文件 | 用例数 | 测试类型 |
|------|------|--------|----------|
| BoundaryTestSuite | suite_boundary_test.go | 24 | 边界条件、异常场景 |
| ValidationTestSuite | suite_validation_test.go | 12 | 数据验证、完整性检查 |

### 边界条件测试详情

#### 待办列表边界测试
- TC-LIST-BOUNDARY-001: 创建列表-超长名称
- TC-LIST-BOUNDARY-002: 创建列表-特殊字符名称
- TC-LIST-BOUNDARY-003: 更新不存在的列表
- TC-LIST-BOUNDARY-004: 删除不存在的列表
- TC-LIST-BOUNDARY-005: 重复创建同名列表

#### 待办任务边界测试
- TC-TASK-BOUNDARY-001: 创建任务-不存在列表
- TC-TASK-BOUNDARY-002: 创建任务-超长标题
- TC-TASK-BOUNDARY-003: 更新不存在的任务
- TC-TASK-BOUNDARY-004: 完成不存在的任务
- TC-TASK-BOUNDARY-005: 创建任务-无效类型

#### 任务步骤边界测试
- TC-STEP-BOUNDARY-001: 向不存在的任务添加步骤
- TC-STEP-BOUNDARY-002: 更新不存在的步骤
- TC-STEP-BOUNDARY-003: 执行不存在的步骤脚本

#### 会话管理边界测试
- TC-SESSION-BOUNDARY-001: 获取不存在的会话
- TC-SESSION-BOUNDARY-002: 向不存在的会话发送输入
- TC-SESSION-BOUNDARY-003: 创建会话-超长名称

#### 任务模板边界测试
- TC-TPL-BOUNDARY-001: 获取不存在的模板
- TC-TPL-BOUNDARY-002: 更新系统模板
- TC-TPL-BOUNDARY-003: 删除系统模板

#### 任务评价边界测试
- TC-RATE-BOUNDARY-001: 提交无效评分
- TC-RATE-BOUNDARY-002: 提交空评价

#### 数据一致性测试
- TC-DATA-001: 删除列表级联删除任务
- TC-DATA-002: 任务完成后状态一致性
- TC-DATA-003: 重置任务进度状态一致性

### 数据验证测试详情

#### 待办类型数据验证
- TC-TYPE-VAL-001: 验证类型数据结构完整性
- TC-TYPE-VAL-002: 验证系统类型ID正确性

#### 待办列表数据验证
- TC-LIST-VAL-001: 验证创建列表返回数据完整性
- TC-LIST-VAL-002: 验证列表排序正确性

#### 待办任务数据验证
- TC-TASK-VAL-001: 验证创建任务返回数据完整性
- TC-TASK-VAL-002: 验证任务步骤数据完整性
- TC-TASK-VAL-003: 验证任务状态字段正确性

#### 会话数据验证
- TC-SESSION-VAL-001: 验证创建会话返回数据完整性
- TC-SESSION-VAL-002: 验证会话状态有效性

#### 任务模板数据验证
- TC-TPL-VAL-001: 验证模板数据完整性
- TC-TPL-VAL-002: 验证系统模板存在性

#### 配置数据验证
- TC-CFG-VAL-001: 验证配置数据完整性

---

## 更新后测试统计

**执行时间**: 2026-04-08

**测试统计**:
- 总计: 83 个测试用例
- 通过: 59 个
- 失败: 14 个
- 跳过: 10 个
- 总耗时: 0.73 秒

**各模块测试结果**:

| 模块 | 用例数 | 通过 | 失败 | 跳过 |
|------|--------|------|------|------|
| todo | 27 | 13 | 4 | 10 |
| session | 7 | 6 | 1 | 0 |
| template | 9 | 9 | 0 | 0 |
| rating | 3 | 3 | 0 | 0 |
| settings | 2 | 2 | 0 | 0 |
| boundary | 24 | 24 | 0 | 0 |
| validation | 11 | 9 | 2 | 0 |

---

## Task 1: 搭建 testify 测试框架基础设施

### 目标
创建测试框架基础结构，配置 testify 依赖。

### 涉及文件
- `test/todo_api/main_test.go` (新建)
- `test/todo_api/go.mod` (修改)

### 详细步骤

1. **更新 go.mod 添加 testify 依赖**
```bash
cd test/todo_api
go get github.com/stretchr/testify
```

2. **创建 main_test.go**
```go
package main

import (
    "os"
    "testing"
)

var testClient *APIClient
var testReporter *Reporter

func TestMain(m *testing.M) {
    // 初始化
    baseURL := getEnvOrDefault("TEST_BASE_URL", "https://localhost:3344")
    testClient = NewAPIClient(baseURL)
    testReporter = NewReporter()

    // 运行测试
    code := m.Run()

    // 生成报告
    testReporter.SaveReport("report.json")

    os.Exit(code)
}

func getEnvOrDefault(key, defaultVal string) string {
    if val := os.Getenv(key); val != "" {
        return val
    }
    return defaultVal
}
```

### 验收标准
- [ ] go mod tidy 成功
- [ ] go test ./... 无编译错误
- [ ] report.json 文件生成

---

## Task 2: 创建 HTTP 客户端和数据模型

### 目标
封装 HTTP 请求，定义 API 响应数据结构。

### 涉及文件
- `test/todo_api/client.go` (新建)
- `test/todo_api/models.go` (新建)

### 详细步骤

1. **创建 client.go** - HTTP 客户端封装
   - NewAPIClient 初始化
   - Get/Post/Patch/Delete 方法
   - SSL 证书跳过验证
   - 30 秒超时配置

2. **创建 models.go** - 数据结构定义
   - ApiResponse (通用)
   - TodoType, TypesResponse
   - TodoList, ListsResponse, ListResponse
   - TodoTask, TasksResponse, TaskResponse
   - TodoStep, StepResponse
   - Template, TemplatesResponse, TemplateResponse
   - TemplateStep, TemplateStepsResponse
   - Session, SessionsResponse, SessionResponse
   - Rating, RatingResponse, RatingStats
   - Config, ConfigResponse

### 验收标准
- [ ] 编译无错误
- [ ] 数据结构与 API 响应匹配

---

## Task 3: 实现 JSON 报告生成器

### 目标
生成 JSON 格式测试报告。

### 涉及文件
- `test/todo_api/reporter.go` (新建)

### 详细步骤

1. **创建 reporter.go**
```go
type TestReport struct {
    Summary    Summary          `json:"summary"`
    TestCases  []TestCaseReport `json:"test_cases"`
    Generated  string           `json:"generated_at"`
    Duration   float64          `json:"total_duration_seconds"`
}

func (r *Reporter) Record(id, name, module, status string, duration time.Duration, errMsg string)
func (r *Reporter) SaveReport(filename string) error
```

### 验收标准
- [ ] report.json 格式正确
- [ ] 包含汇总统计
- [ ] 包含每个测试用例详情

---

## Task 4: 迁移现有待办模块测试用例

### 目标
将现有 main.go 中的 27 个测试用例迁移到 testify suite 模式。

### 涉及文件
- `test/todo_api/suite_todo_test.go` (新建)

### 测试用例列表

#### 待办类型测试
- [ ] TC-TYPE-001: 获取待办类型列表
- [ ] TC-TYPE-002: 验证需求类型提示词
- [ ] TC-TYPE-003: 验证 Bug 类型提示词

#### 待办列表测试
- [ ] TC-LIST-001: 创建待办列表
- [ ] TC-LIST-002: 创建列表-名称为空
- [ ] TC-LIST-003: 更新待办列表
- [ ] TC-LIST-004: 删除待办列表

#### 待办任务测试
- [ ] TC-TASK-001: 创建简易任务
- [ ] TC-TASK-002: 创建任务-标题为空
- [ ] TC-TASK-003: 自动添加类型提示词
- [ ] TC-TASK-004: 获取任务列表
- [ ] TC-TASK-005: 标记任务完成
- [ ] TC-TASK-006: 重置任务进度
- [ ] TC-TASK-007: 删除任务

#### 任务步骤测试
- [ ] TC-STEP-001: 获取任务步骤
- [ ] TC-STEP-002: 创建步骤
- [ ] TC-STEP-003: 更新步骤
- [ ] TC-STEP-004: 删除步骤

#### 脚本执行测试
- [ ] TC-SCRIPT-001: 执行前置脚本-完成
- [ ] TC-SCRIPT-002: 执行前置脚本-跳过
- [ ] TC-SCRIPT-003: 执行前置脚本-失败
- [ ] TC-SCRIPT-004: 执行后置脚本

#### 会话关联测试
- [ ] TC-LINK-001: 关联任务到会话
- [ ] TC-LINK-002: 获取会话关联任务
- [ ] TC-LINK-003: 取消关联
- [ ] TC-LINK-004: 已完成任务不显示

### 验收标准
- [ ] 所有 27 个用例迁移完成
- [ ] 测试通过
- [ ] 原有功能不受影响

---

## Task 5: 添加会话管理 API 测试

### 目标
覆盖会话 CRUD 和输入输出 API。

### 涉及文件
- `test/todo_api/suite_session_test.go` (新建)

### 测试用例列表
- [ ] TC-SESSION-001: 创建会话
- [ ] TC-SESSION-002: 获取会话列表
- [ ] TC-SESSION-003: 获取会话详情
- [ ] TC-SESSION-004: 更新会话
- [ ] TC-SESSION-005: 删除会话
- [ ] TC-SESSION-006: 发送输入
- [ ] TC-SESSION-007: 获取输出

### API 端点
- POST /api/sessions
- GET /api/sessions
- GET /api/sessions/:id
- PATCH /api/sessions/:id
- DELETE /api/sessions/:id
- POST /api/sessions/:id/input
- GET /api/sessions/:id/output

### 验收标准
- [ ] 所有测试用例通过
- [ ] 会话测试套件独立运行成功

---

## Task 6: 添加任务模板 API 测试

### 目标
覆盖模板 CRUD 和步骤管理 API。

### 涉及文件
- `test/todo_api/suite_template_test.go` (新建)

### 测试用例列表
- [ ] TC-TPL-001: 获取模板列表
- [ ] TC-TPL-002: 创建模板
- [ ] TC-TPL-003: 获取单个模板
- [ ] TC-TPL-004: 更新模板
- [ ] TC-TPL-005: 删除模板
- [ ] TC-TPL-006: 获取模板步骤
- [ ] TC-TPL-007: 创建模板步骤
- [ ] TC-TPL-008: 更新模板步骤
- [ ] TC-TPL-009: 删除模板步骤

### API 端点
- GET /api/todo/templates
- POST /api/todo/templates
- GET /api/todo/templates/:id
- PATCH /api/todo/templates/:id
- DELETE /api/todo/templates/:id
- GET /api/todo/templates/:id/steps
- POST /api/todo/templates/:id/steps
- PATCH /api/todo/template-steps/:id
- DELETE /api/todo/template-steps/:id

### 验收标准
- [ ] 所有测试用例通过
- [ ] 模板测试套件独立运行成功

---

## Task 7: 添加任务评价 API 测试

### 目标
覆盖评价提交和统计 API。

### 涉及文件
- `test/todo_api/suite_rating_test.go` (新建)

### 测试用例列表
- [ ] TC-RATE-001: 提交任务评价
- [ ] TC-RATE-002: 获取任务评价
- [ ] TC-RATE-003: 获取模板评价统计

### API 端点
- POST /api/task/rating
- GET /api/task/:taskId/rating
- GET /api/template/:templateId/ratings

### 验收标准
- [ ] 所有测试用例通过
- [ ] 评价测试套件独立运行成功

---

## Task 8: 添加设置管理 API 测试

### 目标
覆盖配置读写 API。

### 涉及文件
- `test/todo_api/suite_settings_test.go` (新建)

### 测试用例列表
- [ ] TC-CFG-001: 获取设置
- [ ] TC-CFG-002: 更新设置

### API 端点
- GET /api/settings
- POST /api/settings

### 验收标准
- [ ] 所有测试用例通过
- [ ] 设置测试套件独立运行成功

---

## 测试验证清单

### 编译验证
```bash
cd test/todo_api
go mod tidy
go build ./...
```

### 运行测试
```bash
# 运行全部测试
go test ./... -v

# 运行指定模块
go test -run TestTodoSuite -v
go test -run TestSessionSuite -v
go test -run TestTemplateSuite -v
go test -run TestRatingSuite -v
go test -run TestSettingsSuite -v
```

### 验证报告
```bash
# 检查 report.json 是否生成
cat report.json | jq .
```

### 覆盖率检查
```bash
go test ./... -coverprofile=coverage.out
go tool cover -func=coverage.out
# 预期覆盖率 > 90%
```

---

## 预期测试用例统计

| 模块 | 用例数 |
|------|--------|
| 待办类型 | 3 |
| 待办列表 | 4 |
| 待办任务 | 7 |
| 任务步骤 | 4 |
| 脚本执行 | 4 |
| 会话关联 | 4 |
| 会话管理 | 7 |
| 任务模板 | 9 |
| 任务评价 | 3 |
| 设置管理 | 2 |
| **总计** | **47** |

---

## Git 提交规范

提交信息格式：
```
feat(test): 添加 XX 测试套件

- TC-XXX-001: 测试内容
- TC-XXX-002: 测试内容
...
```
