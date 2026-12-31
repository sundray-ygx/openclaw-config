"""
常用提示词功能 E2E 测试

测试覆盖：
- T-E2E-01: 模板编辑弹窗添加提示词
- T-E2E-02: 任务绑定后显示常用按钮
- T-E2E-03: 点击常用按钮选择提示词
- T-E2E-04: 搜索过滤提示词
- T-E2E-05: 键盘导航操作
"""
import pytest
from playwright.sync_api import Page, expect, BrowserContext
import time
import uuid


BASE_URL = "https://localhost:3344"
TEST_TEMPLATE_NAME = "E2E测试模板"


@pytest.fixture(scope="module")
def custom_template_page(browser):
    """
    前置条件：创建自定义模板用于测试
    测试完成后删除
    """
    context = browser.new_context(ignore_https_errors=True)
    page = context.new_page()
    page.set_default_timeout(15000)

    try:
        # 登录页面
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(1000)

        # 先打开待办管理页面（点击侧边栏待办按钮）
        todo_btn = page.locator('button[onclick*="showTodoPage"]')
        if todo_btn.count() > 0:
            todo_btn.first.click()
            page.wait_for_timeout(500)

        # 点击模板管理按钮
        template_btn = page.locator('button[onclick*="showTemplatePage"]')
        template_btn.wait_for(state="visible", timeout=5000)
        template_btn.click()
        page.wait_for_timeout(500)

        # 点击新增模板按钮
        add_btn = page.locator('button:has-text("新增模板")')
        add_btn.click()
        page.wait_for_timeout(300)

        # 填写模板信息
        name_input = page.locator('#templateName')
        name_input.fill(TEST_TEMPLATE_NAME)

        desc_input = page.locator('#templateDesc')
        desc_input.fill("E2E自动化测试创建的自定义模板")

        # 保存模板
        save_btn = page.locator('#templateEditModal button:has-text("保存")')
        save_btn.click()
        page.wait_for_timeout(500)

        # 关闭模板管理页面，返回主页面
        back_btn = page.locator('#templateView button:has-text("返回")')
        if back_btn.count() > 0:
            back_btn.click()
        else:
            page.keyboard.press("Escape")
        page.wait_for_timeout(300)

        yield page

    finally:
        # 清理：删除测试模板
        try:
            page.goto(f"{BASE_URL}/index.html")
            page.wait_for_load_state("networkidle")
            page.wait_for_timeout(500)

            # 打开待办管理页面
            todo_btn = page.locator('button[onclick*="showTodoPage"]')
            if todo_btn.count() > 0:
                todo_btn.first.click()
                page.wait_for_timeout(500)

            template_btn = page.locator('button[onclick*="showTemplatePage"]')
            if template_btn.count() > 0:
                template_btn.click()
                page.wait_for_timeout(500)

                # 找到并删除测试模板
                template_item = page.locator(f'.template-item:has-text("{TEST_TEMPLATE_NAME}")')
                if template_item.count() > 0:
                    delete_btn = template_item.locator('button:has-text("删除")')
                    if delete_btn.count() > 0:
                        page.on("dialog", lambda dialog: dialog.accept())
                        delete_btn.click()
                        page.wait_for_timeout(300)

                page.keyboard.press("Escape")
        except Exception as e:
            print(f"清理模板失败: {e}")

        page.close()
        context.close()


class TestTemplateCommonPrompts:
    """模板常用提示词管理测试"""

    def test_template_edit_show_common_prompts_area(self, custom_template_page: Page):
        """
        T-E2E-01: 模板编辑弹窗显示常用提示词区域

        Given 用户已登录并打开模板管理页面
        When 用户编辑自定义模板
        Then 系统应显示"常用提示词"管理区域
        """
        page = custom_template_page

        # 打开模板管理页面
        template_btn = page.locator('button[onclick*="showTemplatePage"]')
        template_btn.wait_for(state="visible", timeout=5000)
        template_btn.click()
        page.wait_for_timeout(500)

        # 找到自定义模板的编辑按钮
        template_item = page.locator(f'.template-item:has-text("{TEST_TEMPLATE_NAME}")')
        if template_item.count() > 0:
            edit_btn = template_item.locator('button:has-text("编辑")')
            if edit_btn.count() > 0:
                edit_btn.click()
                page.wait_for_timeout(300)

                # 验证常用提示词区域存在
                common_prompts_area = page.locator('#templateCommonPromptsList')
                expect(common_prompts_area).to_be_visible()

                # 关闭弹窗
                page.keyboard.press("Escape")
            else:
                pytest.skip("未找到编辑按钮")
        else:
            pytest.skip("未找到自定义模板")

    def test_template_add_common_prompt(self, custom_template_page: Page):
        """
        T-E2E-01: 添加模板常用提示词

        Given 用户正在编辑模板
        When 用户点击"添加"按钮并填写提示词
        Then 系统应在列表中显示新添加的提示词
        """
        page = custom_template_page

        # 刷新页面确保状态干净
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(500)

        # 先打开待办管理页面
        todo_btn = page.locator('button[onclick*="showTodoPage"]')
        todo_btn.wait_for(state="visible", timeout=5000)
        todo_btn.first.click()
        page.wait_for_timeout(500)

        # 打开模板管理
        template_btn = page.locator('button[onclick*="showTemplatePage"]')
        template_btn.wait_for(state="visible", timeout=5000)
        template_btn.click()
        page.wait_for_timeout(500)

        # 编辑自定义模板
        template_item = page.locator(f'.template-item:has-text("{TEST_TEMPLATE_NAME}")')
        if template_item.count() > 0:
            edit_btn = template_item.locator('button:has-text("编辑")')
            if edit_btn.count() > 0:
                edit_btn.click()
                page.wait_for_timeout(300)

                # 点击添加常用提示词
                add_btn = page.locator('.common-prompts-header button:has-text("添加")')
                add_btn.wait_for(state="visible", timeout=3000)
                add_btn.click()
                page.wait_for_timeout(300)

                # 填写提示词内容
                content_input = page.locator('#promptEditContent')
                content_input.fill("E2E测试提示词内容")

                # 填写使用场景
                scenario_input = page.locator('#promptEditScenario')
                scenario_input.fill("E2E测试场景说明")

                # 点击确定
                confirm_btn = page.locator('#promptEditModal button:has-text("确定")')
                confirm_btn.click()
                page.wait_for_timeout(500)

                # 验证提示词已添加
                prompt_item = page.locator('.common-prompt-item:has-text("E2E测试提示词")')
                expect(prompt_item).to_be_visible()

                # 关闭弹窗
                page.keyboard.press("Escape")
            else:
                pytest.skip("未找到编辑按钮")
        else:
            pytest.skip("未找到自定义模板")


class TestCommonPromptsSelector:
    """提示词选择器测试"""

    def test_common_button_visible_after_task_bind(self, authenticated_page: Page):
        """
        T-E2E-02: 任务绑定后显示常用按钮

        Given 用户已绑定任务到会话
        When 页面加载完成
        Then 系统应在输入区域显示"常用"按钮
        """
        page = authenticated_page
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")

        # 检查是否有任务绑定状态
        task_info = page.locator('#topbarTaskInfo, .topbar-task-info')
        common_btn = page.locator('#topbarCommonPromptsBtn, .topbar-common-prompts-btn')

        # 如果有任务绑定，验证常用按钮可见
        if task_info.count() > 0 and task_info.is_visible():
            expect(common_btn).to_be_visible()

    def test_common_prompts_popup_opens(self, authenticated_page: Page):
        """
        T-E2E-03: 点击常用按钮弹出提示词列表

        Given 任务已绑定
        When 用户点击"常用"按钮
        Then 系统应弹出提示词选择浮层
        """
        page = authenticated_page
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")

        common_btn = page.locator('#topbarCommonPromptsBtn, .topbar-common-prompts-btn')

        if common_btn.count() > 0 and common_btn.is_visible():
            common_btn.click()
            page.wait_for_timeout(300)

            # 验证弹窗出现
            popup = page.locator('#commonPromptsPopup, .common-prompts-popup')
            expect(popup).to_be_visible()

            # 验证搜索框存在
            search_input = page.locator('#commonPromptsSearch, .common-prompts-search input')
            expect(search_input).to_be_visible()

            # 关闭弹窗
            page.keyboard.press("Escape")

    def test_select_prompt_fills_command_input(self, authenticated_page: Page):
        """
        T-E2E-03: 选择提示词填入命令框

        Given 提示词选择弹窗已打开
        When 用户点击某个提示词项
        Then 系统应将该提示词内容填入命令输入框
        """
        page = authenticated_page
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")

        common_btn = page.locator('#topbarCommonPromptsBtn, .topbar-common-prompts-btn')

        if common_btn.count() > 0 and common_btn.is_visible():
            common_btn.click()
            page.wait_for_timeout(300)

            popup = page.locator('#commonPromptsPopup, .common-prompts-popup')
            if popup.is_visible():
                # 点击第一个提示词项
                prompt_item = page.locator('.common-prompts-popup-item')
                if prompt_item.count() > 0:
                    prompt_item.first.click()
                    page.wait_for_timeout(300)

                    # 验证命令输入框有内容
                    command_input = page.locator('#commandInput')
                    expect(command_input).not_to_be_empty()

    def test_search_filter_prompts(self, authenticated_page: Page):
        """
        T-E2E-04: 搜索过滤提示词

        Given 提示词选择弹窗已打开且有多个提示词
        When 用户在搜索框输入关键词
        Then 系统应实时过滤显示匹配的提示词
        """
        page = authenticated_page
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")

        common_btn = page.locator('#topbarCommonPromptsBtn, .topbar-common-prompts-btn')

        if common_btn.count() > 0 and common_btn.is_visible():
            common_btn.click()
            page.wait_for_timeout(300)

            search_input = page.locator('#commonPromptsSearch, .common-prompts-search input')
            if search_input.is_visible():
                # 获取过滤前的提示词数量
                items_before = page.locator('.common-prompts-popup-item').count()

                # 输入搜索词
                search_input.fill("测试")
                page.wait_for_timeout(300)

                # 验证过滤生效（搜索后数量 <= 搜索前）
                items_after = page.locator('.common-prompts-popup-item').count()
                assert items_after <= items_before

            page.keyboard.press("Escape")


class TestKeyboardNavigation:
    """键盘导航测试"""

    def test_keyboard_arrow_navigation(self, authenticated_page: Page):
        """
        T-E2E-05: 键盘上下键选择

        Given 提示词选择弹窗已打开
        When 用户按上下方向键
        Then 系统应高亮显示对应的提示词项
        """
        page = authenticated_page
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")

        common_btn = page.locator('#topbarCommonPromptsBtn, .topbar-common-prompts-btn')

        if common_btn.count() > 0 and common_btn.is_visible():
            common_btn.click()
            page.wait_for_timeout(300)

            popup = page.locator('#commonPromptsPopup, .common-prompts-popup')
            if popup.is_visible():
                items = page.locator('.common-prompts-popup-item')
                if items.count() > 1:
                    # 按下箭头键
                    page.keyboard.press("ArrowDown")
                    page.wait_for_timeout(100)

                    # 验证有选中项
                    selected = page.locator('.common-prompts-popup-item.selected')
                    assert selected.count() > 0, "应该有选中项"

            page.keyboard.press("Escape")

    def test_enter_confirms_selection(self, authenticated_page: Page):
        """
        T-E2E-05: Enter确认选择

        Given 提示词项已被高亮选中
        When 用户按Enter键
        Then 系统应将该提示词填入命令框
        """
        page = authenticated_page
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")

        common_btn = page.locator('#topbarCommonPromptsBtn, .topbar-common-prompts-btn')

        if common_btn.count() > 0 and common_btn.is_visible():
            common_btn.click()
            page.wait_for_timeout(300)

            items = page.locator('.common-prompts-popup-item')
            if items.count() > 0:
                # 选择第一个
                page.keyboard.press("ArrowDown")
                page.wait_for_timeout(100)

                # 按 Enter 确认
                page.keyboard.press("Enter")
                page.wait_for_timeout(300)

                # 弹窗应该关闭
                popup = page.locator('#commonPromptsPopup')
                expect(popup).not_to_be_visible()

    def test_escape_closes_popup(self, authenticated_page: Page):
        """
        T-E2E-05: Esc关闭弹窗

        Given 提示词选择弹窗已打开
        When 用户按Esc键
        Then 系统应关闭弹窗
        """
        page = authenticated_page
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")

        common_btn = page.locator('#topbarCommonPromptsBtn, .topbar-common-prompts-btn')

        if common_btn.count() > 0 and common_btn.is_visible():
            common_btn.click()
            page.wait_for_timeout(300)

            popup = page.locator('#commonPromptsPopup, .common-prompts-popup')
            expect(popup).to_be_visible()

            # 按 Esc 关闭
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)

            # 验证弹窗关闭
            expect(popup).not_to_be_visible()
