# [CC Remote Control] 会话文件树测试任务文档

## 测试任务概览

| 任务ID | 任务名称 | 框架 | 优先级 |
|--------|----------|------|--------|
| TT-001 | 文件树面板浮动覆盖层测试 | Python Playwright | P0 |
| TT-002 | 文件树加载与渲染测试 | Python Playwright | P0 |
| TT-003 | 时间戳过滤功能测试 | Python Playwright | P1 |
| TT-004 | Tab栏显示逻辑测试 | Python Playwright | P0 |
| TT-005 | Markdown文件编辑测试 | Python Playwright | P1 |
| TT-006 | 右键菜单与Git Diff测试 | Python Playwright | P2 |
| TT-007 | 文件树API测试 | Go API Test | P0 |
| TT-008 | 测试收尾任务 | Python Playwright | P0 |

---

## TT-001：文件树面板浮动覆盖层测试

**框架**：Python Playwright

**测试步骤**：

```python
# 1. 未选会话时面板隐藏
async def test_panel_hidden_without_session():
    page.goto("https://localhost:3344/index.html")
    file_panel = page.query_selector("#filePanel")
    assert "hidden" in file_panel.get_attribute("class")

# 2. 未选会话时Tab栏隐藏
async def test_tabbar_hidden_without_session():
    tab_bar = page.query_selector("#tabBar")
    assert "hidden" in tab_bar.get_attribute("class")

# 3. 选中会话时面板显示
async def test_panel_visible_with_session():
    session_item = page.query_selector(".session-item")
    session_item.click()
    page.wait_for_timeout(1000)
    file_panel = page.query_selector("#filePanel")
    assert "hidden" not in file_panel.get_attribute("class")

# 4. 展开文件树为覆盖层
async def test_panel_expanded_as_overlay():
    toggle_bar = page.query_selector("#filePanelToggleBar")
    toggle_bar.click()
    page.wait_for_timeout(500)
    file_panel = page.query_selector("#filePanel")
    assert "expanded" in file_panel.get_attribute("class")

# 5. 终端宽度不受影响
async def test_terminal_width_unchanged():
    terminal_wrapper = page.query_selector(".terminal-wrapper")
    width_before = terminal_wrapper.bounding_box()["width"]
    # 展开文件树
    toggle_bar.click()
    page.wait_for_timeout(500)
    width_after = terminal_wrapper.bounding_box()["width"]
    assert width_before == width_after  # 覆盖层不改变终端宽度
```

---

## TT-002：文件树加载与渲染测试

**框架**：Python Playwright

**测试步骤**：

```python
async def test_file_tree_loading():
    # 前置：选中会话
    page.click(".session-item")
    page.wait_for_timeout(1000)

    # 点击展开按钮
    page.click("#filePanelToggleBar")
    page.wait_for_timeout(500)

    # 验证树节点存在
    tree_nodes = page.query_selector_all(".tree-node")
    assert len(tree_nodes) > 0, "文件树节点数量应大于0"

async def test_directory_expand():
    # 点击目录节点
    dir_node = page.query_selector(".tree-node[data-type='dir']")
    dir_node.click()
    page.wait_for_timeout(300)

    # 验证子节点显示（通过层级缩进判断）
    # 子节点的 padding-left 更大

async def test_md_file_click():
    # 点击 .md 文件
    md_node = page.query_selector(".tree-node")  # 找到 md 文件
    md_node.click()
    page.wait_for_timeout(500)

    # 验证 Tab 栏显示
    tab_bar = page.query_selector("#tabBar")
    assert "hidden" not in tab_bar.get_attribute("class")

    # 验证 markdown-tab 存在
    md_tab = page.query_selector(".markdown-tab")
    assert md_tab is not None
```

---

## TT-003：时间戳过滤功能测试

**框架**：Python Playwright

**测试步骤**：

```python
async def test_add_timestamp():
    # 记录当前时间戳数量
    dropdown = page.query_selector("#timestampDropdown")
    options_before = dropdown.query_selector_all("option")

    # 点击添加时间戳
    page.click("button[onclick='addTimestamp()']")
    page.wait_for_timeout(300)

    # 验证新增时间戳选项
    options_after = dropdown.query_selector_all("option")
    assert len(options_after) == len(options_before) + 1

async def test_timestamp_filter():
    # 展开文件树
    page.click("#filePanelToggleBar")
    page.wait_for_timeout(500)

    # 记录过滤前节点数
    nodes_before = len(page.query_selector_all(".tree-node"))

    # 选择时间戳过滤
    page.select_option("#timestampDropdown", index=1)
    page.wait_for_timeout(500)

    # 验证过滤后节点数减少
    nodes_after = len(page.query_selector_all(".tree-node"))
    assert nodes_after <= nodes_before

async def test_clear_filter():
    # 点击清除过滤
    page.click("button[onclick='clearFileFilter()']")
    page.wait_for_timeout(300)

    # 验证恢复完整文件树
    dropdown = page.query_selector("#timestampDropdown")
    assert dropdown.evaluate("el => el.value") == ""
```

---

## TT-004：Tab栏显示逻辑测试

**框架**：Python Playwright

**测试步骤**：

```python
async def test_tabbar_visibility_logic():
    # 1. 初始状态隐藏
    tab_bar = page.query_selector("#tabBar")
    assert "hidden" in tab_bar.get_attribute("class")

    # 2. 选中会话后仍隐藏（只有一个Tab）
    page.click(".session-item")
    page.wait_for_timeout(1000)
    assert "hidden" in tab_bar.get_attribute("class")

    # 3. 打开md文件后显示
    page.click("#filePanelToggleBar")
    page.wait_for_timeout(500)
    # 点击一个md文件
    md_nodes = page.query_selector_all(".tree-node")
    for node in md_nodes:
        text = node.inner_text()
        if text.endswith(".md"):
            node.click()
            break
    page.wait_for_timeout(500)
    assert "hidden" not in tab_bar.get_attribute("class")

    # 4. 关闭Tab后隐藏
    page.click(".tab-item .close-btn")
    page.wait_for_timeout(300)
    assert "hidden" in tab_bar.get_attribute("class")
```

---

## TT-005：Markdown文件编辑测试

**框架**：Python Playwright

**测试步骤**：

```python
async def test_markdown_edit_flow():
    # 打开md文件
    page.click("#filePanelToggleBar")
    page.wait_for_timeout(500)
    # 点击md文件...

    # 验证预览渲染
    preview = page.query_selector(".markdown-preview")
    assert preview.is_visible()

    # 点击编辑按钮
    page.click("button[onclick*='toggleMarkdownEdit']")
    page.wait_for_timeout(300)

    # 验证编辑器显示
    editor = page.query_selector(".markdown-editor-textarea")
    assert editor.is_visible()

    # 修改内容
    editor.fill("# Test Content\n\nModified by test.")

    # 点击保存
    page.click("button[id^='saveBtn_']")
    page.wait_for_timeout(500)

    # 验证保存成功提示
    # 检查 toast 消息
```

---

## TT-006：右键菜单与Git Diff测试

**框架**：Python Playwright

**测试步骤**：

```python
async def test_context_menu():
    # 展开文件树
    page.click("#filePanelToggleBar")
    page.wait_for_timeout(500)

    # 右键点击文件节点
    file_node = page.query_selector(".tree-node[data-type='file']")
    file_node.click(button="right")
    page.wait_for_timeout(300)

    # 验证菜单显示
    menu = page.query_selector(".file-context-menu")
    assert menu is not None

    # 验证菜单项
    menu_text = menu.inner_text()
    assert "复制路径" in menu_text

    # 如果是Git仓库，验证Git选项
    if is_git_repo():  # 辅助函数判断
        assert "对比差异" in menu_text

async def test_git_diff():
    # 点击对比差异
    page.click(".context-menu-item:has-text('对比差异')")
    page.wait_for_timeout(500)

    # 验证提交选择对话框
    dialog = page.query_selector(".commit-select-dialog")
    assert dialog.is_visible()

    # 选择一个提交
    page.click(".commit-item:first-child")
    page.wait_for_timeout(500)

    # 验证Diff视图
    diff_tab = page.query_selector(".diff-tab")
    assert diff_tab.is_visible()
```

---

## TT-007：文件树API测试

**框架**：Go API Test

**测试步骤**：

```go
// 文件树API测试
func TestFileTreeAPI(t *testing.T) {
    // 1. 获取文件树
    t.Run("GET /api/files/tree", func(t *testing.T) {
        resp, err := http.Get("https://localhost:3344/api/files/tree?sessionId=" + testSessionID)
        assert.NoError(t, err)
        assert.Equal(t, 200, resp.StatusCode)

        var result struct {
            Success bool `json:"success"`
            Data    struct {
                Name     string `json:"name"`
                Type     string `json:"type"`
                Children []struct {
                    Name string `json:"name"`
                    Type string `json:"type"`
                } `json:"children"`
            } `json:"data"`
        }
        json.NewDecoder(resp.Body).Decode(&result)
        assert.True(t, result.Success)
        assert.Equal(t, "dir", result.Data.Type)
        assert.Greater(t, len(result.Data.Children), 0)
    })

    // 2. 获取文件内容
    t.Run("GET /api/files/content", func(t *testing.T) {
        resp, err := http.Get("https://localhost:3344/api/files/content?sessionId=" + testSessionID + "&path=README.md")
        assert.NoError(t, err)
        assert.Equal(t, 200, resp.StatusCode)
    })

    // 3. 保存文件
    t.Run("POST /api/files/save", func(t *testing.T) {
        body := strings.NewReader(`{"sessionId":"` + testSessionID + `","path":"test.md","content":"# Test"}`)
        resp, err := http.Post("https://localhost:3344/api/files/save", "application/json", body)
        assert.NoError(t, err)
        assert.Equal(t, 200, resp.StatusCode)
    })

    // 4. Git提交历史
    t.Run("GET /api/git/commits", func(t *testing.T) {
        resp, err := http.Get("https://localhost:3344/api/git/commits?sessionId=" + testSessionID + "&limit=10")
        assert.NoError(t, err)
        assert.Equal(t, 200, resp.StatusCode)
    })

    // 5. Git Diff
    t.Run("GET /api/git/diff", func(t *testing.T) {
        // 需要先获取一个有效的 commitHash
        resp, err := http.Get("https://localhost:3344/api/git/diff?sessionId=" + testSessionID + "&path=README.md&commitHash=HEAD~1")
        assert.NoError(t, err)
        // 可能返回404如果不是Git仓库
    })
}
```

---

## TT-008：测试收尾任务

**框架**：Python Playwright

**测试步骤**：

```python
async def test_cleanup():
    """测试收尾 - 恢复测试环境"""

    # 1. 清除测试时间戳
    await page.evaluate("""
        localStorage.removeItem('cc_file_tree_timestamps');
        localStorage.removeItem('cc_file_tree_panel_state');
    """)

    # 2. 关闭所有非会话Tab
    close_buttons = await page.query_selector_all(".tab-item:not(.session) .close-btn")
    for btn in close_buttons:
        await btn.click()
        page.wait_for_timeout(100)

    # 3. 收起文件树面板
    file_panel = await page.query_selector("#filePanel")
    file_panel_class = await file_panel.get_attribute("class")
    if "expanded" in file_panel_class:
        await page.click("#filePanelToggleBar")
        page.wait_for_timeout(300)

    # 4. 取消选择会话
    await page.click(".session-item.active")
    page.wait_for_timeout(500)

    # 5. 刷新页面确认环境恢复
    await page.reload()
    page.wait_for_load_state("networkidle")

    # 验证：Tab栏隐藏，文件树面板隐藏
    tab_bar = await page.query_selector("#tabBar")
    assert "hidden" in await tab_bar.get_attribute("class")

    file_panel = await page.query_selector("#filePanel")
    assert "hidden" in await file_panel.get_attribute("class")

    print("测试环境已恢复，可重入执行")
```

---

## 执行命令

**Python Playwright 测试**：
```bash
cd testcase/playwright_test
python test_file_tree.py
```

**Go API 测试**：
```bash
cd testcase/go_apitest
go test -v ./...
```

---

## 测试报告

测试完成后生成报告至：`output/test-reports/session_file_tree_<timestamp>.html`
