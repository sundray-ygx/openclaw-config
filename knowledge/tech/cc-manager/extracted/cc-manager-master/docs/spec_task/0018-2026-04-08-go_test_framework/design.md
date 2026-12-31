# [CC Remote Control] Go 测试框架设计文档

## 设计概述

基于成熟开源框架 **testify** 构建测试体系，使用标准 Go testing 包配合 testify/assert 进行断言，支持模块化测试套件和 JSON 报告输出。

### 框架选型

| 框架 | 说明 |
|------|------|
| **testify** | Go 社区最流行的测试工具库，提供 assert、require、suite、mock 模块 |
| **testing** | Go 标准库，轻量级无依赖 |
| **go-resty** | HTTP 客户端，用于 API 测试 |

**选择 testify 的原因**:
- 社区活跃，GitHub 23k+ stars
- 与标准 testing 包完美兼容
- 提供丰富的断言方法
- 支持 TestSuite 模式，便于组织测试
- 学习曲线低，迁移成本低

---

## 架构设计

### 文件结构

```
test/todo_api/
├── main_test.go          # 测试入口，TestMain 初始化
├── client.go             # HTTP 客户端封装
├── models.go             # 数据结构定义
├── reporter.go           # JSON 报告生成器
├── suite_todo_test.go    # 待办模块测试套件（迁移现有用例）
├── suite_session_test.go # 会话管理测试套件
├── suite_template_test.go# 任务模板测试套件
├── suite_rating_test.go  # 任务评价测试套件
├── suite_settings_test.go# 设置管理测试套件
├── go.mod                # Go 模块定义
├── go.sum                # 依赖锁定
└── test_cases.md         # 测试用例文档
```

### 模块职责

| 模块 | 职责 |
|------|------|
| main_test.go | TestMain 入口、全局初始化、报告生成 |
| client.go | HTTP 客户端封装、请求构建、响应解析 |
| models.go | API 响应数据结构定义 |
| reporter.go | JSON 报告收集与生成 |
| suite_*_test.go | 各模块测试用例实现（testify suite 模式） |

---

## 核心设计

### 1. 测试入口 (main_test.go)

```go
package main

import (
    "encoding/json"
    "os"
    "testing"
    "time"

    "github.com/stretchr/testify/suite"
)

// 全局测试客户端
var testClient *APIClient

// 测试报告收集器
var testReporter = NewReporter()

// TestMain 测试入口
func TestMain(m *testing.M) {
    // 初始化
    baseURL := getEnvOrDefault("TEST_BASE_URL", "https://localhost:3344")
    testClient = NewAPIClient(baseURL)

    // 运行测试
    code := m.Run()

    // 生成 JSON 报告
    if err := testReporter.SaveReport("report.json"); err != nil {
        println("Failed to save report:", err.Error())
    }

    os.Exit(code)
}

func getEnvOrDefault(key, defaultVal string) string {
    if val := os.Getenv(key); val != "" {
        return val
    }
    return defaultVal
}
```

### 2. HTTP 客户端 (client.go)

```go
package main

import (
    "crypto/tls"
    "time"

    "github.com/go-resty/resty/v2"
)

type APIClient struct {
    client *resty.Client
}

func NewAPIClient(baseURL string) *APIClient {
    client := resty.New().
        SetBaseURL(baseURL).
        SetTLSClientConfig(&tls.Config{InsecureSkipVerify: true}).
        SetTimeout(30 * time.Second)

    return &APIClient{client: client}
}

func (c *APIClient) Get(path string, result interface{}) (*resty.Response, error) {
    return c.client.R().SetResult(result).Get(path)
}

func (c *APIClient) Post(path string, body, result interface{}) (*resty.Response, error) {
    return c.client.R().
        SetBody(body).
        SetResult(result).
        Post(path)
}

func (c *APIClient) Patch(path string, body, result interface{}) (*resty.Response, error) {
    return c.client.R().
        SetBody(body).
        SetResult(result).
        Patch(path)
}

func (c *APIClient) Delete(path string, result interface{}) (*resty.Response, error) {
    return c.client.R().SetResult(result).Delete(path)
}
```

### 3. 报告生成器 (reporter.go)

```go
package main

import (
    "encoding/json"
    "os"
    "sync"
    "time"
)

type TestReport struct {
    Summary    Summary          `json:"summary"`
    TestCases  []TestCaseReport `json:"test_cases"`
    Generated  string           `json:"generated_at"`
    Duration   float64          `json:"total_duration_seconds"`
}

type Summary struct {
    Total   int `json:"total"`
    Passed  int `json:"passed"`
    Failed  int `json:"failed"`
    Skipped int `json:"skipped"`
}

type TestCaseReport struct {
    ID       string  `json:"id"`
    Name     string  `json:"name"`
    Module   string  `json:"module"`
    Status   string  `json:"status"`
    Duration float64 `json:"duration_seconds"`
    Error    string  `json:"error,omitempty"`
}

type Reporter struct {
    mu      sync.Mutex
    report  TestReport
}

func NewReporter() *Reporter {
    return &Reporter{}
}

func (r *Reporter) Record(id, name, module, status string, duration time.Duration, errMsg string) {
    r.mu.Lock()
    defer r.mu.Unlock()

    tc := TestCaseReport{
        ID:       id,
        Name:     name,
        Module:   module,
        Status:   status,
        Duration: duration.Seconds(),
        Error:    errMsg,
    }

    r.report.TestCases = append(r.report.TestCases, tc)
    r.report.Duration += duration.Seconds()
    r.report.Summary.Total++

    switch status {
    case "pass":
        r.report.Summary.Passed++
    case "fail":
        r.report.Summary.Failed++
    case "skip":
        r.report.Summary.Skipped++
    }
}

func (r *Reporter) SaveReport(filename string) error {
    r.report.Generated = time.Now().Format(time.RFC3339)
    data, err := json.MarshalIndent(r.report, "", "  ")
    if err != nil {
        return err
    }
    return os.WriteFile(filename, data, 0644)
}
```

### 4. 测试套件示例 (suite_session_test.go)

使用 testify suite 模式组织测试：

```go
package main

import (
    "testing"
    "time"

    "github.com/stretchr/testify/assert"
    "github.com/stretchr/testify/suite"
)

// SessionTestSuite 会话测试套件
type SessionTestSuite struct {
    suite.Suite
    testSessionID string
}

// SetupSuite 套件初始化（所有测试前执行一次）
func (s *SessionTestSuite) SetupSuite() {
    // 创建测试会话
    resp, err := testClient.Post("/api/sessions", map[string]interface{}{
        "name": "测试会话",
    }, &SessionResponse{})
    assert.NoError(s.T(), err)

    result := resp.Result().(*SessionResponse)
    s.testSessionID = result.Session.ID
}

// TearDownSuite 套件清理（所有测试后执行一次）
func (s *SessionTestSuite) TearDownSuite() {
    if s.testSessionID != "" {
        testClient.Delete("/api/sessions/"+s.testSessionID, nil)
    }
}

// TestSession_001_CreateSession 创建会话测试
func (s *SessionTestSuite) TestSession_001_CreateSession() {
    start := time.Now()

    resp, err := testClient.Post("/api/sessions", map[string]interface{}{
        "name": "临时测试会话",
    }, &SessionResponse{})

    duration := time.Since(start)
    testReporter.Record("TC-SESSION-001", "创建会话", "session", "pass", duration, "")

    assert.NoError(s.T(), err)
    assert.NotNil(s.T(), resp)

    result := resp.Result().(*SessionResponse)
    assert.True(s.T(), result.Success)
    assert.NotEmpty(s.T(), result.Session.ID)

    // 清理
    testClient.Delete("/api/sessions/"+result.Session.ID, nil)
}

// TestSession_002_ListSessions 获取会话列表测试
func (s *SessionTestSuite) TestSession_002_ListSessions() {
    start := time.Now()

    resp, err := testClient.Get("/api/sessions", &SessionsResponse{})

    duration := time.Since(start)
    testReporter.Record("TC-SESSION-002", "获取会话列表", "session", "pass", duration, "")

    assert.NoError(s.T(), err)

    result := resp.Result().(*SessionsResponse)
    assert.NotNil(s.T(), result.Sessions)
}

// TestSession_003_GetSession 获取会话详情测试
func (s *SessionTestSuite) TestSession_003_GetSession() {
    start := time.Now()

    resp, err := testClient.Get("/api/sessions/"+s.testSessionID, &SessionResponse{})

    duration := time.Since(start)
    testReporter.Record("TC-SESSION-003", "获取会话详情", "session", "pass", duration, "")

    assert.NoError(s.T(), err)

    result := resp.Result().(*SessionResponse)
    assert.Equal(s.T(), s.testSessionID, result.Session.ID)
}

// TestSession_004_UpdateSession 更新会话测试
func (s *SessionTestSuite) TestSession_004_UpdateSession() {
    start := time.Now()

    resp, err := testClient.Patch("/api/sessions/"+s.testSessionID, map[string]interface{}{
        "name": "更新后的会话名",
    }, &SessionResponse{})

    duration := time.Since(start)
    testReporter.Record("TC-SESSION-004", "更新会话", "session", "pass", duration, "")

    assert.NoError(s.T(), err)

    result := resp.Result().(*SessionResponse)
    assert.True(s.T(), result.Success)
}

// TestSession_005_SendInput 发送输入测试
func (s *SessionTestSuite) TestSession_005_SendInput() {
    start := time.Now()

    resp, err := testClient.Post("/api/sessions/"+s.testSessionID+"/input", map[string]string{
        "input": "echo test",
    }, &ApiResponse{})

    duration := time.Since(start)
    testReporter.Record("TC-SESSION-006", "发送输入", "session", "pass", duration, "")

    assert.NoError(s.T(), err)

    result := resp.Result().(*ApiResponse)
    assert.True(s.T(), result.Success)
}

// 运行测试套件
func TestSessionSuite(t *testing.T) {
    suite.Run(t, new(SessionTestSuite))
}
```

### 5. 数据结构 (models.go)

```go
package main

// ============ 通用响应 ============

type ApiResponse struct {
    Success bool   `json:"success"`
    Error   string `json:"error,omitempty"`
}

// ============ 待办类型 ============

type TodoType struct {
    ID           string `json:"id"`
    Name         string `json:"name"`
    PrefixPrompt string `json:"prefix_prompt"`
    Icon         string `json:"icon"`
    Color        string `json:"color"`
    IsSystem     int    `json:"is_system"`
    CreatedAt    string `json:"created_at"`
}

type TypesResponse struct {
    Success bool       `json:"success"`
    Types   []TodoType `json:"types"`
}

// ============ 待办列表 ============

type TodoList struct {
    ID        string `json:"id"`
    Name      string `json:"name"`
    Order     int    `json:"order"`
    CreatedAt string `json:"created_at"`
}

type ListsResponse struct {
    Success bool       `json:"success"`
    Lists   []TodoList `json:"lists"`
}

type ListResponse struct {
    Success bool     `json:"success"`
    List    TodoList `json:"list"`
}

// ============ 待办任务 ============

type TodoStep struct {
    ID            string `json:"id"`
    TaskID        string `json:"task_id"`
    Title         string `json:"title"`
    PreScript     string `json:"pre_script"`
    Prompt        string `json:"prompt"`
    PostScript    string `json:"post_script"`
    Note          string `json:"note"`
    BuiltinPrompt string `json:"builtin_prompt"`
    PromptGuide   string `json:"prompt_guide"`
    AutoComplete  int    `json:"auto_complete"`
    StepOrder     int    `json:"step_order"`
    CreatedAt     string `json:"created_at"`
}

type TodoTask struct {
    ID          string     `json:"id"`
    ListID      string     `json:"list_id"`
    Title       string     `json:"title"`
    Type        string     `json:"type"`
    Note        string     `json:"note"`
    IsSimple    int        `json:"is_simple"`
    CurrentStep int        `json:"current_step"`
    Completed   int        `json:"completed"`
    Order       int        `json:"order"`
    CreatedAt   string     `json:"created_at"`
    Steps       []TodoStep `json:"steps"`
}

type TasksResponse struct {
    Success bool       `json:"success"`
    Tasks   []TodoTask `json:"tasks"`
}

type TaskResponse struct {
    Success bool      `json:"success"`
    Task    TodoTask  `json:"task"`
}

// ============ 任务模板 ============

type Template struct {
    ID               string `json:"id"`
    Name             string `json:"name"`
    Description      string `json:"description"`
    IsSimple         int    `json:"is_simple"`
    IsSystem         int    `json:"is_system"`
    Icon             string `json:"icon"`
    Color            string `json:"color"`
    AfterGuideAction string `json:"after_guide_action"`
    CreatedAt        string `json:"created_at"`
}

type TemplatesResponse struct {
    Success   bool       `json:"success"`
    Templates []Template `json:"templates"`
}

type TemplateResponse struct {
    Success  bool     `json:"success"`
    Template Template `json:"template"`
}

type TemplateStep struct {
    ID           string `json:"id"`
    TemplateID   string `json:"template_id"`
    Title        string `json:"title"`
    PreCommand   string `json:"pre_command"`
    BuiltinPrompt string `json:"builtin_prompt"`
    PromptGuide  string `json:"prompt_guide"`
    PostCommand  string `json:"post_command"`
    AutoComplete int    `json:"auto_complete"`
    StepOrder    int    `json:"step_order"`
    CreatedAt    string `json:"created_at"`
}

type TemplateStepsResponse struct {
    Success bool           `json:"success"`
    Steps   []TemplateStep `json:"steps"`
}

type TemplateStepResponse struct {
    Success bool         `json:"success"`
    Step    TemplateStep `json:"step"`
}

// ============ 会话管理 ============

type Session struct {
    ID             string   `json:"id"`
    Name           string   `json:"name"`
    Status         string   `json:"status"`
    ProjectPath    string   `json:"projectPath"`
    NotifyOnComplete bool   `json:"notifyOnComplete"`
    InitCommands   []string `json:"initCommands"`
    CreatedAt      string   `json:"createdAt"`
}

type SessionsResponse struct {
    Sessions []Session `json:"sessions"`
}

type SessionResponse struct {
    Success bool    `json:"success"`
    Session Session `json:"session"`
}

// ============ 任务评价 ============

type Rating struct {
    ID         string `json:"id"`
    TaskID     string `json:"task_id"`
    TemplateID string `json:"template_id"`
    Rating     int    `json:"rating"`
    Feedback   string `json:"feedback"`
    CreatedAt  string `json:"created_at"`
}

type RatingResponse struct {
    Success bool    `json:"success"`
    Rating  Rating  `json:"rating"`
}

type RatingStats struct {
    TemplateID    string  `json:"template_id"`
    AverageRating float64 `json:"average_rating"`
    TotalRatings  int     `json:"total_ratings"`
}

type RatingStatsResponse struct {
    Success bool         `json:"success"`
    Stats   RatingStats  `json:"stats"`
}

// ============ 设置管理 ============

type Config struct {
    MappedAddress      string `json:"mappedAddress"`
    NotifyType         string `json:"notifyType"`
    WebhookUrl         string `json:"webhookUrl"`
    DingtalkWebhookUrl string `json:"dingtalkWebhookUrl"`
    DingtalkSecret     string `json:"dingtalkSecret"`
    FeishuWebhookUrl   string `json:"feishuWebhookUrl"`
    LogEnabled         bool   `json:"logEnabled"`
    CcClientApiUrl     string `json:"ccClientApiUrl"`
    CcClientToken      string `json:"ccClientToken"`
    CcClientSessionKey string `json:"ccClientSessionKey"`
    Port               int    `json:"port"`
    Env                string `json:"env"`
}

type ConfigResponse struct {
    Config Config `json:"config"`
}
```

---

## 测试套件设计

### 会话管理测试套件 (suite_session.go)

| 用例 ID | 测试内容 | API 端点 |
|---------|----------|----------|
| TC-SESSION-001 | 创建会话 | POST /api/sessions |
| TC-SESSION-002 | 获取会话列表 | GET /api/sessions |
| TC-SESSION-003 | 获取会话详情 | GET /api/sessions/:id |
| TC-SESSION-004 | 更新会话 | PATCH /api/sessions/:id |
| TC-SESSION-005 | 删除会话 | DELETE /api/sessions/:id |
| TC-SESSION-006 | 发送输入 | POST /api/sessions/:id/input |
| TC-SESSION-007 | 获取输出 | GET /api/sessions/:id/output |

### 任务模板测试套件 (suite_template.go)

| 用例 ID | 测试内容 | API 端点 |
|---------|----------|----------|
| TC-TPL-001 | 获取模板列表 | GET /api/todo/templates |
| TC-TPL-002 | 创建模板 | POST /api/todo/templates |
| TC-TPL-003 | 获取单个模板 | GET /api/todo/templates/:id |
| TC-TPL-004 | 更新模板 | PATCH /api/todo/templates/:id |
| TC-TPL-005 | 删除模板 | DELETE /api/todo/templates/:id |
| TC-TPL-006 | 获取模板步骤 | GET /api/todo/templates/:id/steps |
| TC-TPL-007 | 创建模板步骤 | POST /api/todo/templates/:id/steps |
| TC-TPL-008 | 更新模板步骤 | PATCH /api/todo/template-steps/:id |
| TC-TPL-009 | 删除模板步骤 | DELETE /api/todo/template-steps/:id |

### 任务评价测试套件 (suite_rating.go)

| 用例 ID | 测试内容 | API 端点 |
|---------|----------|----------|
| TC-RATE-001 | 提交任务评价 | POST /api/task/rating |
| TC-RATE-002 | 获取任务评价 | GET /api/task/:taskId/rating |
| TC-RATE-003 | 获取模板评价统计 | GET /api/template/:templateId/ratings |

### 设置管理测试套件 (suite_settings.go)

| 用例 ID | 测试内容 | API 端点 |
|---------|----------|----------|
| TC-CFG-001 | 获取设置 | GET /api/settings |
| TC-CFG-002 | 更新设置 | POST /api/settings |

---

## 命令行接口

使用标准 go test 命令运行测试：

```bash
# 运行所有测试
go test ./... -v

# 运行指定模块测试
go test -run TestSessionSuite -v      # 会话模块
go test -run TestTemplateSuite -v     # 模板模块
go test -run TestRatingSuite -v       # 评价模块
go test -run TestSettingsSuite -v     # 设置模块

# 指定测试服务器地址
TEST_BASE_URL=https://localhost:3355 go test ./... -v

# 生成覆盖率报告
go test ./... -coverprofile=coverage.out
go tool cover -html=coverage.out
```

### 环境变量

| 变量名 | 说明 | 默认值 |
|--------|------|--------|
| TEST_BASE_URL | 测试服务器地址 | https://localhost:3344 |

---

## 报告输出格式

### report.json

```json
{
  "summary": {
    "total": 50,
    "passed": 48,
    "failed": 2,
    "skipped": 0
  },
  "test_cases": [
    {
      "id": "TC-SESSION-001",
      "name": "创建会话",
      "module": "session",
      "status": "pass",
      "duration_seconds": 0.25
    },
    {
      "id": "TC-SESSION-002",
      "name": "获取会话列表",
      "module": "session",
      "status": "fail",
      "duration_seconds": 0.10,
      "error": "预期返回非空数组，实际为空"
    }
  ],
  "generated_at": "2026-04-08T10:30:00Z",
  "total_duration_seconds": 45.5
}
```

---

## 依赖关系

```
main_test.go
  ├── client.go
  ├── models.go
  ├── reporter.go
  └── suite_*_test.go (依赖以上模块)
```

### go.mod 依赖

```go
module todo_api_test

go 1.21

require (
    github.com/go-resty/resty/v2 v2.11.0
    github.com/google/uuid v1.6.0
    github.com/stretchr/testify v1.9.0
)
```

---

## 测试流程

```
1. TestMain 初始化 (main_test.go)
   ├── 加载环境变量
   ├── 初始化 HTTP 客户端 (client.go)
   └── 初始化报告收集器 (reporter.go)

2. 运行测试套件 (go test)
   ├── SetupSuite 初始化测试数据
   ├── 执行测试用例
   └── TearDownSuite 清理测试数据

3. 生成报告 (main_test.go)
   └── 保存 report.json
```

---

## 现有用例迁移计划

现有 `main.go` 中的 27 个测试用例需要迁移到 testify suite 模式：

| 原用例 ID | 新用例 ID | 测试内容 | 目标文件 |
|-----------|-----------|----------|----------|
| TC-TYPE-001~003 | TC-TYPE-001~003 | 待办类型测试 | suite_todo_test.go |
| TC-LIST-002~005 | TC-LIST-001~004 | 待办列表测试 | suite_todo_test.go |
| TC-TASK-001~007 | TC-TASK-001~007 | 待办任务测试 | suite_todo_test.go |
| TC-STEP-001~004 | TC-STEP-001~004 | 任务步骤测试 | suite_todo_test.go |
| TC-SCRIPT-001~004 | TC-SCRIPT-001~004 | 脚本执行测试 | suite_todo_test.go |
| TC-LINK-001~004 | TC-LINK-001~004 | 会话关联测试 | suite_todo_test.go |

迁移后原 `main.go` 可删除或保留作为参考。
