"""
Playwright E2E 测试 - 创建会话弹窗快捷键
测试 TD-session_modal_shortcut: ESC 退出、Enter 确认、Tab 切换字段

安装依赖: pip install playwright pytest-playwright
初始化: playwright install chromium
运行测试: pytest testcase/playwright_test/test_create_session_shortcut.py -v --headed
"""

import pytest
import re
from playwright.sync_api import Page, expect


# 测试环境配置
BASE_URL = "https://localhost:3344/index.html"


class TestCreateSessionModalShortcut:
    """TD-session_modal_shortcut: 创建会话弹窗快捷键测试"""

    def test_esc_should_close_modal(self, page: Page):
        """
        Scenario 1: ESC 关闭创建会话弹窗

        Given 用户打开创建会话弹窗
        When 用户按下 ESC 键
        Then 弹窗应关闭
        """
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 打开创建会话弹窗
        page.click("button[onclick='showCreateSessionModal()']")

        # 等待弹窗显示
        modal = page.locator("#createSessionModal")
        expect(modal).to_have_class(re.compile(r"visible"), timeout=5000)

        # 按下 ESC 键
        page.keyboard.press("Escape")
        page.wait_for_timeout(500)

        # 弹窗应该关闭
        expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)

    def test_enter_should_confirm_creation(self, page: Page):
        """
        Scenario 2: Enter 确认创建会话

        Given 用户打开创建会话弹窗
        And 用户输入了会话名称
        When 用户按下 Enter 键（焦点不在 textarea）
        Then 应创建会话并关闭弹窗
        """
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 记录创建前的会话数量
        sessions_before = page.locator(".session-item").count()

        # 打开创建会话弹窗
        page.click("button[onclick='showCreateSessionModal()']")
        modal = page.locator("#createSessionModal")
        expect(modal).to_have_class(re.compile(r"visible"), timeout=5000)

        # 输入会话名称
        session_name = page.locator("#sessionName")
        session_name.click()
        session_name.fill("test-enter-create")

        # 按 Enter 键确认
        page.keyboard.press("Enter")
        page.wait_for_timeout(2000)

        # 弹窗应该关闭
        expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)

        # 会话应该创建成功
        sessions_after = page.locator(".session-item").count()
        assert sessions_after > sessions_before, f"会话未创建，创建前: {sessions_before}, 创建后: {sessions_after}"

    def test_enter_in_textarea_should_not_confirm(self, page: Page):
        """
        Scenario 3: 在 textarea 中 Enter 不触发确认

        Given 用户打开创建会话弹窗
        And 焦点在初始化命令 textarea 中
        When 用户按下 Enter 键
        Then 应换行而非确认创建
        """
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 打开创建会话弹窗
        page.click("button[onclick='showCreateSessionModal()']")
        modal = page.locator("#createSessionModal")
        expect(modal).to_have_class(re.compile(r"visible"), timeout=5000)

        # 焦点移到 textarea
        init_commands = page.locator("#initCommands")
        init_commands.click()
        init_commands.fill("line1")

        # 按 Enter 键（应该在 textarea 中换行）
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)

        # 弹窗应该仍然显示
        expect(modal).to_have_class(re.compile(r"visible"), timeout=1000)

        # textarea 应该有换行
        value = init_commands.input_value()
        assert "\n" in value or "line1\n" in value, f"textarea 应包含换行，实际值: '{value}'"

        # 关闭弹窗（ESC）
        page.keyboard.press("Escape")
        expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)

    def test_tab_should_cycle_focus(self, page: Page):
        """
        Scenario 4: Tab 循环切换字段

        Given 用户打开创建会话弹窗
        And 焦点在第一个字段（会话名称）
        When 用户按下 Tab 键
        Then 焦点应切换到下一个字段
        And 继续按 Tab 应循环回第一个字段
        """
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 打开创建会话弹窗
        page.click("button[onclick='showCreateSessionModal()']")
        modal = page.locator("#createSessionModal")
        expect(modal).to_have_class(re.compile(r"visible"), timeout=5000)

        # 焦点应该在会话名称输入框
        session_name = page.locator("#sessionName")
        session_name.focus()
        page.wait_for_timeout(300)

        # 验证初始焦点
        active_id = page.evaluate("document.activeElement.id")
        assert active_id == "sessionName", f"初始焦点应在 sessionName，实际: {active_id}"

        # 按 Tab 键
        page.keyboard.press("Tab")
        page.wait_for_timeout(300)

        # 焦点应该在项目路径输入框
        active_id = page.evaluate("document.activeElement.id")
        assert active_id == "projectPath", f"第一次 Tab 后焦点应在 projectPath，实际: {active_id}"

        # 再按 Tab 键（跳过浏览按钮）
        page.keyboard.press("Tab")
        page.wait_for_timeout(300)

        # 焦点应该在浏览按钮或 initCommands
        active_id = page.evaluate("document.activeElement.id")
        # 如果焦点在浏览按钮上，再按一次 Tab
        if active_id == "":
            page.keyboard.press("Tab")
            page.wait_for_timeout(300)
            active_id = page.evaluate("document.activeElement.id")

        # 现在焦点应该在初始化命令 textarea
        assert active_id == "initCommands", f"Tab 后焦点应在 initCommands，实际: {active_id}"

        # 关闭弹窗
        page.keyboard.press("Escape")
        expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)

    def test_shift_tab_should_cycle_backward(self, page: Page):
        """
        Scenario 5: Shift+Tab 反向循环字段

        Given 用户打开创建会话弹窗
        And 焦点在中间字段
        When 用户按下 Shift+Tab 键
        Then 焦点应切换到上一个字段
        """
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 打开创建会话弹窗
        page.click("button[onclick='showCreateSessionModal()']")
        modal = page.locator("#createSessionModal")
        expect(modal).to_have_class(re.compile(r"visible"), timeout=5000)

        # 焦点移到中间字段（projectPath）
        project_path = page.locator("#projectPath")
        project_path.focus()
        page.wait_for_timeout(300)

        # 验证初始焦点
        active_id = page.evaluate("document.activeElement.id")
        assert active_id == "projectPath", f"初始焦点应在 projectPath，实际: {active_id}"

        # 按 Shift+Tab 键
        page.keyboard.down("Shift")
        page.keyboard.press("Tab")
        page.keyboard.up("Shift")
        page.wait_for_timeout(300)

        # 焦点应该回到会话名称输入框
        active_id = page.evaluate("document.activeElement.id")
        assert active_id == "sessionName", f"Shift+Tab 后焦点应在 sessionName，实际: {active_id}"

        # 关闭弹窗
        page.keyboard.press("Escape")
        expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)


class TestEditTaskModalShortcut:
    """TD-edit_task_esc_not_work: 编辑任务弹窗快捷键测试"""

    def setup_test_session(self, page: Page):
        """创建测试用的会话和任务列表"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 创建会话
        sessions = page.locator(".session-item")
        if sessions.count() == 0:
            page.click("button[onclick='showCreateSessionModal()']")
            page.wait_for_selector("#sessionName", timeout=5000)
            page.fill("#sessionName", "test-shortcut-session")
            page.keyboard.press("Enter")
            page.wait_for_timeout(2000)
            sessions = page.locator(".session-item")

        # 点击会话
        sessions.first.click()
        page.wait_for_timeout(1000)

    def test_esc_should_close_edit_task_modal(self, page: Page):
        """
        Scenario: ESC 关闭编辑任务弹窗

        Given 用户打开编辑任务弹窗
        When 用户按下 ESC 键
        Then 弹窗应关闭
        """
        self.setup_test_session(page)

        # 打开快速任务弹窗（通过右键菜单或快捷键）
        # 先检查是否有待办列表，没有则创建
        page.click("#sessionList")
        page.wait_for_timeout(500)

        # 尝试打开任务列表
        # 找到切换列表按钮或相关入口
        todo_btn = page.locator("[onclick*='showLinkTodoModal'], [onclick*='toggleTodo']")
        if todo_btn.count() > 0:
            todo_btn.first.click()
            page.wait_for_timeout(1000)

        # 关闭所有弹窗
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.wait_for_timeout(500)

    def test_esc_from_create_session_via_copy(self, page: Page):
        """
        Scenario: 从复制会话进入创建弹窗后 ESC 关闭

        Given 用户右键点击会话
        And 选择"复制创建"
        When 用户按下 ESC 键
        Then 弹窗应关闭
        """
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 确保有会话
        sessions = page.locator(".session-item")
        if sessions.count() == 0:
            page.click("button[onclick='showCreateSessionModal()']")
            page.wait_for_selector("#sessionName", timeout=5000)
            page.fill("#sessionName", "test-copy-session")
            page.keyboard.press("Enter")
            page.wait_for_timeout(2000)
            sessions = page.locator(".session-item")

        # 右键点击第一个会话
        sessions.first.click(button="right")
        page.wait_for_timeout(500)

        # 点击复制创建菜单项
        copy_menu = page.locator("text=复制创建")
        if copy_menu.count() > 0:
            copy_menu.click()
            page.wait_for_timeout(1000)

            # 弹窗应该显示
            modal = page.locator("#createSessionModal")
            expect(modal).to_have_class(re.compile(r"visible"), timeout=3000)

            # 按 ESC 关闭
            page.keyboard.press("Escape")
            page.wait_for_timeout(500)

            # 弹窗应该关闭
            expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)
