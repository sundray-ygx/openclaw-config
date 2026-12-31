"""
Playwright E2E 测试 - 键盘快捷键拦截
测试 REQ-003: 非终端/命令行区域 Ctrl+U 拦截

安装依赖: pip install playwright pytest-playwright
初始化: playwright install chromium
运行测试: pytest testcase/playwright_test/test_keyboard_intercept.py -v --headed
"""

import pytest
from playwright.sync_api import Page, expect, BrowserContext


# 测试环境配置
BASE_URL = "https://localhost:3344/index.html"


@pytest.fixture(scope="function")
def context(browser):
    """创建忽略 HTTPS 错误的浏览器上下文"""
    context = browser.new_context(ignore_https_errors=True)
    yield context
    context.close()


class TestCtrlUIntercept:
    """REQ-003: Ctrl+U 拦截测试"""

    def test_ctrl_u_in_terminal_should_pass(self, page: Page):
        """
        Scenario 1: 终端区域 Ctrl+U 放行

        Given 存在一个活跃会话
        When 用户在终端区域按下 Ctrl+U
        Then 事件应传递给终端，不拦截
        """
        page.goto(BASE_URL)

        # 等待页面加载
        page.wait_for_selector("#sessionList", timeout=10000)

        # 检查是否有会话，如果没有则创建一个
        sessions = page.locator(".session-item")
        if sessions.count() == 0:
            # 点击新建会话按钮
            page.click("#newSessionBtn")
            page.wait_for_selector("#sessionName", timeout=5000)
            page.fill("#sessionName", "test-session")
            page.click("#createSessionBtn")
            page.wait_for_timeout(2000)

        # 点击第一个会话
        sessions.first.click()
        page.wait_for_timeout(1000)

        # 点击终端区域获取焦点
        page.click("#terminalContainer")
        page.wait_for_timeout(500)

        # 监听控制台日志
        intercept_logs = []
        def handle_console(msg):
            if "Ctrl+U intercepted" in msg.text:
                intercept_logs.append(msg.text)
        page.on("console", handle_console)

        # 在终端区域按下 Ctrl+U
        page.keyboard.down("Control")
        page.keyboard.press("u")
        page.keyboard.up("Control")

        page.wait_for_timeout(500)

        # 终端区域不应该有拦截日志
        assert len(intercept_logs) == 0, "终端区域 Ctrl+U 不应被拦截"

    def test_ctrl_u_in_input_field_should_pass(self, page: Page):
        """
        Scenario 2: 命令行输入框 Ctrl+U 放行

        Given 存在一个活跃会话
        When 用户在命令行输入框按下 Ctrl+U
        Then 事件应传递给输入框，不拦截
        """
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 确保有会话
        sessions = page.locator(".session-item")
        if sessions.count() == 0:
            page.click("#newSessionBtn")
            page.wait_for_selector("#sessionName", timeout=5000)
            page.fill("#sessionName", "test-session")
            page.click("#createSessionBtn")
            page.wait_for_timeout(2000)

        sessions.first.click()
        page.wait_for_timeout(1000)

        # 在输入框中输入内容
        input_field = page.locator("#inputField")
        input_field.click()
        input_field.fill("hello world test content")
        page.wait_for_timeout(300)

        # 监听控制台日志
        intercept_logs = []
        def handle_console(msg):
            if "Ctrl+U intercepted" in msg.text:
                intercept_logs.append(msg.text)
        page.on("console", handle_console)

        # 按下 Ctrl+U
        page.keyboard.down("Control")
        page.keyboard.press("u")
        page.keyboard.up("Control")

        page.wait_for_timeout(500)

        # 输入框不应该被拦截，内容应该被删除
        assert len(intercept_logs) == 0, "命令行输入框 Ctrl+U 不应被拦截"

        # 验证 Ctrl+U 删除到行首的功能生效
        remaining_value = input_field.input_value()
        assert remaining_value == "", f"Ctrl+U 应删除输入框内容，但剩余: '{remaining_value}'"

    def test_ctrl_u_in_session_list_should_intercept(self, page: Page):
        """
        Scenario 3: 会话列表区域 Ctrl+U 拦截

        Given 用户点击会话列表区域
        When 用户按下 Ctrl+U
        Then 事件应被拦截，控制台输出拦截日志
        """
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 点击会话列表区域（非终端、非输入框）
        page.click("#sessionList")
        page.wait_for_timeout(500)

        # 监听控制台日志
        intercept_logs = []
        def handle_console(msg):
            if "Ctrl+U intercepted" in msg.text:
                intercept_logs.append(msg.text)
        page.on("console", handle_console)

        # 按下 Ctrl+U
        page.keyboard.down("Control")
        page.keyboard.press("u")
        page.keyboard.up("Control")

        page.wait_for_timeout(500)

        # 应该有拦截日志
        assert len(intercept_logs) > 0, "会话列表区域 Ctrl+U 应被拦截，但未发现拦截日志"

    def test_ctrl_u_in_header_should_intercept(self, page: Page):
        """
        Scenario 4: 页面头部区域 Ctrl+U 拦截

        Given 用户点击页面头部区域
        When 用户按下 Ctrl+U
        Then 事件应被拦截
        """
        page.goto(BASE_URL)
        page.wait_for_selector("header", timeout=10000)

        # 点击页面头部
        page.click("header")
        page.wait_for_timeout(500)

        # 监听控制台日志
        intercept_logs = []
        def handle_console(msg):
            if "Ctrl+U intercepted" in msg.text:
                intercept_logs.append(msg.text)
        page.on("console", handle_console)

        # 按下 Ctrl+U
        page.keyboard.down("Control")
        page.keyboard.press("u")
        page.keyboard.up("Control")

        page.wait_for_timeout(500)

        # 应该有拦截日志
        assert len(intercept_logs) > 0, "页面头部区域 Ctrl+U 应被拦截"


class TestTerminalFocusDetection:
    """终端焦点检测测试"""

    def test_active_element_when_clicking_session_list(self, page: Page):
        """
        测试点击会话列表后的 activeElement

        用于调试焦点检测逻辑
        """
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 点击会话列表
        page.click("#sessionList")
        page.wait_for_timeout(500)

        # 获取 activeElement
        active_tag = page.evaluate("document.activeElement.tagName")
        active_id = page.evaluate("document.activeElement.id")
        active_class = page.evaluate("document.activeElement.className")

        print(f"[DEBUG] activeElement: tag={active_tag}, id={active_id}, class={active_class}")

        # 检查是否在终端容器内
        in_terminal = page.evaluate("""
            () => {
                const terminal = document.getElementById('terminalContainer');
                return terminal && terminal.contains(document.activeElement);
            }
        """)

        print(f"[DEBUG] in_terminal: {in_terminal}")

        # 点击会话列表后，焦点不应在终端容器内
        assert in_terminal == False, f"点击会话列表后，焦点不应在终端容器内，但 in_terminal={in_terminal}"

    def test_active_element_when_clicking_terminal(self, page: Page):
        """
        测试点击终端后的 activeElement
        """
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 创建会话
        sessions = page.locator(".session-item")
        if sessions.count() == 0:
            page.click("#newSessionBtn")
            page.wait_for_selector("#sessionName", timeout=5000)
            page.fill("#sessionName", "test-session")
            page.click("#createSessionBtn")
            page.wait_for_timeout(2000)

        sessions.first.click()
        page.wait_for_timeout(1000)

        # 点击终端
        page.click("#terminalContainer")
        page.wait_for_timeout(500)

        # 获取焦点信息
        active_tag = page.evaluate("document.activeElement.tagName")
        active_id = page.evaluate("document.activeElement.id")

        print(f"[DEBUG] Terminal click - activeElement: tag={active_tag}, id={active_id}")

        # 检查是否在终端容器内
        in_terminal = page.evaluate("""
            () => {
                const terminal = document.getElementById('terminalContainer');
                return terminal && terminal.contains(document.activeElement);
            }
        """)

        print(f"[DEBUG] in_terminal: {in_terminal}")

        # 点击终端后，焦点应在终端容器内
        assert in_terminal == True, f"点击终端后，焦点应在终端容器内，但 in_terminal={in_terminal}"
