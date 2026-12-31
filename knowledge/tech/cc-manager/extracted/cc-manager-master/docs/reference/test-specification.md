# 测试规范文档

## 1. 测试覆盖原则

### 1.1 需求变化必补测试

**核心原则**：只要有需求变化，就必须补齐测试场景进行覆盖。

| 变化类型 | 测试覆盖要求 |
|---------|-------------|
| 新增功能 | 必须设计完整测试点，覆盖主流程和边界情况 |
| 功能修改 | 更新相关测试点，验证修改后的行为 |
| Bug 修复 | 添加回归测试，防止问题复现 |
| 配置变更 | 验证配置生效，测试默认值和边界值 |

### 1.2 测试覆盖范围

```
需求文档 (requirements.md)
    ↓
设计文档 (design.md)
    ↓
代码实现
    ↓
测试点设计 (testdesign.md) ← 必须覆盖所有需求点
    ↓
测试任务 (testtask.md) ← 具体执行步骤
```

---

## 2. 测试点设计规范

### 2.1 SMART 原则

测试点必须符合 SMART 原则：

| 原则 | 说明 | 示例 |
|------|------|------|
| **S**pecific（具体） | 明确测试什么功能 | "验证文件树面板展开功能" |
| **M**easurable（可度量） | 有明确的判断标准 | "class 属性包含 'expanded'" |
| **A**chievable（可达成） | 技术上可实现 | 使用 Playwright 检查 DOM 属性 |
| **R**elevant（相关性） | 与需求直接相关 | 对应 REQ-001 文件树面板 |
| **T**ime-bound（时限性） | 执行时间可控 | 单个用例执行 < 5s |

### 2.2 BDD 格式（WHEN-GIVEN-THEN）

测试点采用 BDD 行为驱动格式描述：

```markdown
**测试点ID**: TP-001

**描述**: 文件树面板展开验证

**GIVEN（前置条件）**:
- 服务已启动在端口 3344
- 页面已加载完成
- 已选择一个会话

**WHEN（触发动作）**:
- 点击文件树展开按钮

**THEN（预期结果）**:
- 文件面板 class 属性包含 "expanded"
- 文件树节点数量 > 0
- 终端宽度不变（浮动覆盖层模式）
```

### 2.3 测试点设计模板

```markdown
### TP-XXX：[测试功能名称]

**测试目标**：[一句话描述测试目的]

**需求引用**：REQ-XXX

**前置条件（GIVEN）**：
- 条件1
- 条件2

**测试用例**：

| 用例ID | 场景 | GIVEN | WHEN | THEN |
|--------|------|-------|------|------|
| TC-XXX.1 | [场景名] | [前置条件] | [动作] | [预期结果] |
| TC-XXX.2 | ... | ... | ... | ... |

**SMART 指标**：
- **具体**：验证 xxx 行为
- **可度量**：通过 xxx 属性判断
- **可达成**：使用 Playwright/API 测试
- **相关性**：对应 REQ-XXX
- **时限性**：执行时间 < Xs
```

---

## 3. 测试文档位置

### 3.1 spec 目录开发（nmc-spec-developer/nmc-td-analysist）

当使用 `nmc-spec-developer` 或 `nmc-td-analysist` 进行需求开发时，测试文档放在对应的 spec 目录：

```
docs/spec_task/<序号>-<日期>-<特性名>/
├── requirements.md      # 需求文档
├── design.md            # 设计文档
├── tasks.md             # 任务列表
├── testdesign.md        # 测试点设计文档
└── testtask.md          # 测试任务文档
```

### 3.2 非 spec 目录开发

其他情况，测试文档放在 output 目录：

```
output/<日期>-<需求/问题英文简写>/
├── testdesign.md        # 测试点设计文档
└── testtask.md          # 测试任务文档
```

**命名示例**：
- `output/2026-04-24-user_auth/`
- `output/2026-04-24-fix_login_bug/`

---

## 4. 测试任务文档规范

### 4.1 testtask.md 结构

```markdown
# 测试任务文档

## 测试任务概览

| 任务ID | 任务名称 | 框架 | 优先级 |
|--------|----------|------|--------|
| TT-001 | [任务名] | Python Playwright | P0 |
| TT-002 | [任务名] | Go API | P0 |

---

## TT-001：[任务名称]

**框架**：Python Playwright / Go API

**测试步骤**：

[具体代码实现]

**验收标准**：
- [ ] 标准1
- [ ] 标准2
```

### 4.2 框架选择指南

| 测试场景 | 推荐框架 | 原因 |
|---------|---------|------|
| UI 交互测试 | Python Playwright | 需要验证视觉效果 |
| API 接口测试 | Go API | 直接验证后端逻辑 |
| 表单提交验证 | Python Playwright | 需要验证前端反馈 |
| 数据持久化 | Go API | 直接查询数据库验证 |
| 组件显示/隐藏 | Python Playwright | 需要 DOM 检查 |
| 权限控制 | Go API | 直接验证响应状态码 |

### 4.3 WHEN-GIVEN-THEN 的完美模拟

#### Python Playwright 示例

```python
async def test_file_panel_expand():
    """
    TP-001: 文件树面板展开验证
    
    GIVEN: 服务已启动，已选择会话
    WHEN: 点击展开按钮
    THEN: 面板展开，class 包含 'expanded'
    """
    # GIVEN: 准备环境
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(ignore_https_errors=True)
        page = await context.new_page()
        
        await page.goto("https://localhost:3344/index.html")
        await page.wait_for_load_state("networkidle")
        
        # 选择会话
        session_items = await page.query_selector_all(".session-item")
        await session_items[0].click()
        await page.wait_for_timeout(1000)
        
        # WHEN: 执行动作
        toggle_bar = await page.query_selector("#filePanelToggleBar")
        await toggle_bar.click()
        await page.wait_for_timeout(500)
        
        # THEN: 验证结果
        file_panel = await page.query_selector("#filePanel")
        file_panel_class = await file_panel.get_attribute("class")
        
        assert "expanded" in file_panel_class, \
            f"Expected 'expanded' in class, got: {file_panel_class}"
        
        await browser.close()
```

#### Go API 示例

```go
func TestFileTreeAPI(t *testing.T) {
    /*
    TP-007: 文件树API验证
    
    GIVEN: 服务已启动，存在有效会话
    WHEN: 请求 GET /api/files/tree
    THEN: 返回 200，data.children 非空
    */
    
    // GIVEN: 准备请求
    url := "https://localhost:3344/api/files/tree?sessionId=" + testSessionID
    
    // WHEN: 发送请求
    resp, err := http.Get(url)
    require.NoError(t, err)
    defer resp.Body.Close()
    
    // THEN: 验证响应
    assert.Equal(t, 200, resp.StatusCode)
    
    var result struct {
        Success bool `json:"success"`
        Data    struct {
            Type     string `json:"type"`
            Children []struct {
                Name string `json:"name"`
            } `json:"children"`
        } `json:"data"`
    }
    
    err = json.NewDecoder(resp.Body).Decode(&result)
    require.NoError(t, err)
    
    assert.True(t, result.Success)
    assert.Equal(t, "dir", result.Data.Type)
    assert.Greater(t, len(result.Data.Children), 0)
}
```

---

## 5. 测试环境还原

### 5.1 收尾任务要求

**必须包含**：每个测试套件最后必须有收尾任务。

**目的**：
- 还原测试过程中修改的配置
- 清理测试数据
- 保证测试可重入性（可重复执行）

### 5.2 收尾任务模板

```python
async def test_cleanup():
    """
    测试收尾 - 恢复测试环境
    """
    # 1. 清除测试数据
    await page.evaluate("""
        localStorage.removeItem('test_key_1');
        localStorage.removeItem('test_key_2');
    """)
    
    # 2. 关闭所有测试打开的 Tab
    close_buttons = await page.query_selector_all(".tab-item:not(.session) .close-btn")
    for btn in close_buttons:
        await btn.click()
        await page.wait_for_timeout(100)
    
    # 3. 收起展开的面板
    panel = await page.query_selector("#filePanel")
    panel_class = await panel.get_attribute("class")
    if "expanded" in panel_class:
        await page.click("#filePanelToggleBar")
        await page.wait_for_timeout(300)
    
    # 4. 取消选择会话
    active_session = await page.query_selector(".session-item.active")
    if active_session:
        await active_session.click()
        await page.wait_for_timeout(500)
    
    # 5. 刷新页面确认环境恢复
    await page.reload()
    await page.wait_for_load_state("networkidle")
    
    # 验证环境已恢复
    tab_bar = await page.query_selector("#tabBar")
    tab_bar_class = await tab_bar.get_attribute("class")
    assert "hidden" in tab_bar_class, "Tab bar should be hidden after cleanup"
    
    print("测试环境已恢复，可重入执行")
```

### 5.3 常见需要还原的项

| 类型 | 还原操作 |
|------|---------|
| localStorage | `localStorage.removeItem('key')` |
| sessionStorage | `sessionStorage.clear()` |
| 配置文件 | 恢复原始配置值 |
| 数据库记录 | 删除测试插入的数据 |
| 临时文件 | 删除测试创建的文件 |
| UI 状态 | 关闭弹窗、收起面板 |

---

## 6. 本项目测试框架详解

### 6.1 Python Playwright

#### 目录结构

```
testcase/playwright_test/
├── conftest.py           # pytest 配置和 fixtures
├── requirements.txt      # Python 依赖
├── test_xxx.py          # 测试文件
└── __pycache__/         # 缓存目录
```

#### 环境配置

```bash
# 安装依赖
pip install playwright pytest

# 安装浏览器
playwright install chromium

# 运行测试
cd testcase/playwright_test
python test_xxx.py

# 运行所有测试（统一入口）
python run_all_tests.py
```

#### ⚠️ 强制规范：无头模式

**所有测试用例必须使用无头模式（headless=True）**

```python
# 正确示例
HEADLESS = True  # 测试规范要求

async def test_example():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=HEADLESS)  # 无头模式
        # ...
```

**原因**：
1. CI/CD 环境不支持有头模式
2. 无头模式执行更快
3. 避免干扰用户操作
4. 保证测试环境一致性
# 或
pytest test_xxx.py -v
```

#### 核心用法

```python
import asyncio
from playwright.async_api import async_playwright

# 无头模式（测试规范要求：所有测试必须使用无头模式）
HEADLESS = True

async def test_example():
    async with async_playwright() as p:
        # 启动浏览器（无头模式）
        browser = await p.chromium.launch(headless=HEADLESS)

        # 创建上下文（忽略 HTTPS 错误）
        context = await browser.new_context(ignore_https_errors=True)
        page = await context.new_page()

        # 访问页面
        await page.goto("https://localhost:3344/index.html")
        await page.wait_for_load_state("networkidle")

        # 元素操作
        element = await page.query_selector("#myElement")
        await element.click()

        # 获取属性
        class_name = await element.get_attribute("class")

        # 验证
        assert "active" in class_name

        await browser.close()

if __name__ == "__main__":
    asyncio.run(test_example())
```

#### 常用操作

| 操作 | 代码 |
|------|------|
| 点击元素 | `await element.click()` |
| 右键点击 | `await element.click(button="right")` |
| 强制点击 | `await element.click(force=True)` |
| 输入文本 | `await element.fill("text")` |
| 获取文本 | `text = await element.inner_text()` |
| 获取属性 | `attr = await element.get_attribute("class")` |
| 等待超时 | `await page.wait_for_timeout(1000)` |
| 执行 JS | `await page.evaluate("return document.title")` |
| 查询多个元素 | `elements = await page.query_selector_all(".item")` |

### 6.2 Go API 测试

#### 目录结构

```
testcase/go_apitest/
├── main_test.go          # 主测试文件
├── xxx_test.go           # 功能测试文件
├── go.mod                # Go 模块定义
└── go.sum                # 依赖校验
```

#### 环境配置

```bash
# 初始化模块
cd testcase/go_apitest
go mod init apitest

# 安装依赖
go get github.com/stretchr/testify

# 运行测试
go test -v ./...
```

#### 核心用法

```go
package main

import (
    "encoding/json"
    "net/http"
    "testing"
    "github.com/stretchr/testify/assert"
    "github.com/stretchr/testify/require"
)

func TestAPIExample(t *testing.T) {
    // 创建 HTTP 客户端（忽略 HTTPS 证书）
    client := &http.Client{
        Transport: &http.Transport{
            TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
        },
    }
    
    // 发送请求
    resp, err := client.Get("https://localhost:3344/api/session/list")
    require.NoError(t, err)
    defer resp.Body.Close()
    
    // 验证状态码
    assert.Equal(t, 200, resp.StatusCode)
    
    // 解析响应
    var result struct {
        Success bool `json:"success"`
        Data    []struct {
            ID   string `json:"id"`
            Name string `json:"name"`
        } `json:"data"`
    }
    
    err = json.NewDecoder(resp.Body).Decode(&result)
    require.NoError(t, err)
    
    // 验证数据
    assert.True(t, result.Success)
    assert.Greater(t, len(result.Data), 0)
}
```

#### 常用操作

| 操作 | 代码 |
|------|------|
| GET 请求 | `client.Get(url)` |
| POST 请求 | `client.Post(url, contentType, body)` |
| 设置 Header | `req.Header.Set("Key", "Value")` |
| 读取响应体 | `io.ReadAll(resp.Body)` |
| 解析 JSON | `json.NewDecoder(resp.Body).Decode(&v)` |

### 6.3 测试框架对比

| 特性 | Python Playwright | Go API |
|------|------------------|--------|
| **测试类型** | E2E 端到端测试 | API 接口测试 |
| **验证层级** | 前端 UI + 后端 | 后端 |
| **执行速度** | 较慢（需启动浏览器） | 快速 |
| **调试难度** | 较难（涉及多层） | 简单 |
| **适用场景** | 用户交互流程 | 接口逻辑验证 |
| **环境要求** | 浏览器、Python | Go 环境 |

---

## 7. 测试执行流程

```
1. 设计测试点 (testdesign.md)
   ↓
2. 编写测试任务 (testtask.md)
   ↓
3. 实现测试代码
   ├── Python Playwright: testcase/playwright_test/
   └── Go API: testcase/go_apitest/
   ↓
4. 执行测试
   ├── Python: python test_xxx.py
   └── Go: go test -v ./...
   ↓
5. 验证结果
   ↓
6. 执行收尾任务（还原环境）
   ↓
7. 生成测试报告
```

---

## 8. 测试报告

测试完成后，在 tasks.md 或测试文档中记录：

```markdown
## 测试验证记录

**执行时间**：YYYY-MM-DD HH:MM

**测试框架**：Python Playwright / Go API

**测试结果**：✅ 全部通过 / ❌ 有失败

| 功能点 | 状态 | 备注 |
|--------|------|------|
| TP-001 | ✅ 通过 | ... |
| TP-002 | ❌ 失败 | 原因：... |

**测试命令**：
\`\`\`bash
cd testcase/playwright_test
python test_xxx.py
\`\`\`

**测试输出**：
\`\`\`
=== TEST START ===
[PASS] xxx
[PASS] xxx
=== TEST COMPLETE ===
\`\`\`
```
