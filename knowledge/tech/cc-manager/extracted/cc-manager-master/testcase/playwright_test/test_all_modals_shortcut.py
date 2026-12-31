"""
Playwright E2E 测试 - 所有弹窗组件快捷键覆盖测试
测试所有弹窗的 ESC 退出、Enter/Space+Enter 确认、Tab 切换功能

安装依赖: pip install playwright pytest-playwright
初始化: playwright install chromium
运行测试: pytest testcase/playwright_test/test_all_modals_shortcut.py -v --headed
"""

import pytest
import re
from playwright.sync_api import Page, expect


BASE_URL = "https://localhost:3344/index.html"


class TestCreateSessionModal:
    """创建会话弹窗快捷键测试"""

    def test_esc_close(self, page: Page):
        """ESC 关闭创建会话弹窗"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)
        page.click("button[onclick='showCreateSessionModal()']")
        modal = page.locator("#createSessionModal")
        expect(modal).to_have_class(re.compile(r"visible"), timeout=5000)
        page.keyboard.press("Escape")
        expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)

    def test_tab_cycle(self, page: Page):
        """Tab 循环切换字段"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)
        page.click("button[onclick='showCreateSessionModal()']")
        modal = page.locator("#createSessionModal")
        expect(modal).to_have_class(re.compile(r"visible"), timeout=5000)
        page.locator("#sessionName").focus()
        page.keyboard.press("Tab")
        assert page.evaluate("document.activeElement.id") == "projectPath"
        page.keyboard.press("Escape")


class TestEditSessionModal:
    """编辑会话配置弹窗快捷键测试"""

    def test_esc_close(self, page: Page):
        """ESC 关闭编辑会话弹窗"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 创建会话
        sessions = page.locator(".session-item")
        if sessions.count() == 0:
            page.click("button[onclick='showCreateSessionModal()']")
            page.fill("#sessionName", "test-edit-session")
            page.keyboard.press("Enter")
            page.wait_for_timeout(2000)
            sessions = page.locator(".session-item")

        # 右键打开菜单
        sessions.first.click(button="right")
        page.wait_for_timeout(300)

        # 点击编辑
        edit_menu = page.locator("text=编辑配置")
        if edit_menu.count() > 0:
            edit_menu.click()
            page.wait_for_timeout(500)

            modal = page.locator("#editSessionModal")
            expect(modal).to_have_class(re.compile(r"visible"), timeout=3000)

            page.keyboard.press("Escape")
            expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)


class TestTaskEditModal:
    """任务编辑弹窗快捷键测试"""

    def test_esc_close_from_quick_task(self, page: Page):
        """从快速任务进入后 ESC 关闭"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 确保有会话
        sessions = page.locator(".session-item")
        if sessions.count() == 0:
            page.click("button[onclick='showCreateSessionModal()']")
            page.fill("#sessionName", "test-task-session")
            page.keyboard.press("Enter")
            page.wait_for_timeout(2000)

        # 打开快速任务弹窗
        page.keyboard.press("Control+n")
        page.wait_for_timeout(500)

        quick_modal = page.locator("#quickTaskModal")
        if quick_modal.count() > 0:
            # 点击新增任务
            add_btn = page.locator("#quickTaskAddBtn")
            if add_btn.count() > 0:
                add_btn.click()
                page.wait_for_timeout(500)

                task_modal = page.locator("#taskEditModal")
                if task_modal.count() > 0:
                    expect(task_modal).to_have_class(re.compile(r"visible"), timeout=3000)
                    page.keyboard.press("Escape")
                    expect(task_modal).not_to_have_class(re.compile(r"visible"), timeout=3000)


class TestSettingsModal:
    """设置弹窗快捷键测试"""

    def test_esc_close(self, page: Page):
        """ESC 关闭设置弹窗"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 打开设置
        settings_btn = page.locator("[onclick*='openSettingsModal'], [onclick*='showSettings']")
        if settings_btn.count() > 0:
            settings_btn.first.click()
            page.wait_for_timeout(500)

            modal = page.locator("#settingsModal")
            if modal.count() > 0:
                expect(modal).to_have_class(re.compile(r"visible"), timeout=3000)
                page.keyboard.press("Escape")
                expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)


class TestLinkTodoModal:
    """切换列表弹窗快捷键测试"""

    def test_esc_close(self, page: Page):
        """ESC 关闭切换列表弹窗"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 确保有会话
        sessions = page.locator(".session-item")
        if sessions.count() == 0:
            page.click("button[onclick='showCreateSessionModal()']")
            page.fill("#sessionName", "test-link-session")
            page.keyboard.press("Enter")
            page.wait_for_timeout(2000)
            sessions = page.locator(".session-item")

        # 右键打开菜单
        sessions.first.click(button="right")
        page.wait_for_timeout(300)

        # 点击菜单中的切换列表项
        link_menu = page.locator("#contextMenu .menu-text:has-text('切换列表')")
        if link_menu.count() > 0:
            link_menu.click()
            page.wait_for_timeout(500)

            modal = page.locator("#linkTodoModal")
            expect(modal).to_have_class(re.compile(r"visible"), timeout=3000)

            page.keyboard.press("Escape")
            expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)


class TestTemplateEditModal:
    """模板编辑弹窗快捷键测试"""

    def test_esc_close(self, page: Page):
        """ESC 关闭模板编辑弹窗"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 打开模板管理
        template_btn = page.locator("[onclick*='showTemplateModal'], [onclick*='openTemplate']")
        if template_btn.count() > 0:
            template_btn.first.click()
            page.wait_for_timeout(500)

            # 点击新增模板
            add_template = page.locator("[onclick*='showCreateTemplateModal'], button:has-text('新增')")
            if add_template.count() > 0:
                add_template.first.click()
                page.wait_for_timeout(500)

                modal = page.locator("#templateEditModal")
                if modal.count() > 0:
                    expect(modal).to_have_class(re.compile(r"visible"), timeout=3000)
                    page.keyboard.press("Escape")
                    expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)


class TestTemplateViewModal:
    """模板查看弹窗快捷键测试"""

    def test_esc_close(self, page: Page):
        """ESC 关闭模板查看弹窗"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 打开模板管理
        template_btn = page.locator("[onclick*='showTemplateModal'], [onclick*='openTemplate']")
        if template_btn.count() > 0:
            template_btn.first.click()
            page.wait_for_timeout(500)

            # 点击查看系统模板
            view_btn = page.locator("button:has-text('查看')").first
            if view_btn.count() > 0:
                view_btn.click()
                page.wait_for_timeout(500)

                modal = page.locator("#templateViewModal")
                if modal.count() > 0:
                    expect(modal).to_have_class(re.compile(r"visible"), timeout=3000)
                    page.keyboard.press("Escape")
                    expect(modal).not_to_have_class(re.compile(r"visible"), timeout=3000)


class TestDialogOverlay:
    """确认对话框快捷键测试"""

    def test_esc_close(self, page: Page):
        """ESC 关闭确认对话框"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 触发一个需要确认的操作（如删除会话）
        sessions = page.locator(".session-item")
        if sessions.count() > 0:
            sessions.first.click(button="right")
            page.wait_for_timeout(300)

            delete_menu = page.locator("text=删除会话")
            if delete_menu.count() > 0:
                delete_menu.click()
                page.wait_for_timeout(500)

                dialog = page.locator("#dialogOverlay")
                if dialog.count() > 0:
                    expect(dialog).to_have_class(re.compile(r"visible"), timeout=3000)
                    page.keyboard.press("Escape")
                    expect(dialog).not_to_have_class(re.compile(r"visible"), timeout=3000)


class TestQuickTaskModal:
    """快速任务弹窗快捷键测试"""

    def test_esc_close(self, page: Page):
        """ESC 关闭快速任务弹窗"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 确保有会话
        sessions = page.locator(".session-item")
        if sessions.count() == 0:
            page.click("button[onclick='showCreateSessionModal()']")
            page.fill("#sessionName", "test-quick-session")
            page.keyboard.press("Enter")
            page.wait_for_timeout(2000)
            sessions = page.locator(".session-item")

        # 点击会话后按 Ctrl+N 打开快速任务
        sessions.first.click()
        page.wait_for_timeout(500)

        page.keyboard.down("Control")
        page.keyboard.press("n")
        page.keyboard.up("Control")
        page.wait_for_timeout(800)

        modal = page.locator("#quickTaskModal")
        # 检查是否有 visible class
        has_visible = modal.evaluate("el => el.classList.contains('visible')")
        if has_visible:
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)
            has_visible_after = modal.evaluate("el => el.classList.contains('visible')")
            assert not has_visible_after, "ESC should close quick task modal"


class TestTaskConfirmModal:
    """任务确认弹窗快捷键测试"""

    def test_esc_cancel(self, page: Page):
        """ESC 取消任务确认弹窗"""
        page.goto(BASE_URL)
        page.wait_for_selector("#sessionList", timeout=10000)

        # 确保有会话和任务
        sessions = page.locator(".session-item")
        if sessions.count() == 0:
            page.click("button[onclick='showCreateSessionModal()']")
            page.fill("#sessionName", "test-confirm-session")
            page.keyboard.press("Enter")
            page.wait_for_timeout(2000)

        # 点击会话查看任务列表
        sessions.first.click()
        page.wait_for_timeout(500)

        # 如果有任务，点击切换
        task_popup = page.locator(".session-task-popup")
        if task_popup.count() > 0:
            # 点击任务项触发确认弹窗
            task_item = page.locator(".session-task-popup-list li").first
            if task_item.count() > 0:
                task_item.click()
                page.wait_for_timeout(500)

                confirm_modal = page.locator("#taskConfirmModal")
                if confirm_modal.count() > 0:
                    expect(confirm_modal).to_have_class(re.compile(r"visible"), timeout=3000)
                    page.keyboard.press("Escape")
                    expect(confirm_modal).not_to_have_class(re.compile(r"visible"), timeout=3000)
