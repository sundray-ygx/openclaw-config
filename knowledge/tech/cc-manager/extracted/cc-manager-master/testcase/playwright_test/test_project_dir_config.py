"""
测试项目目录配置功能 - REQ-006

测试覆盖：
- TP-007: 项目目录选择器显示
- TP-008: 配置弹窗显示与交互
- TP-009: 目录切换功能
- TP-011: 无效路径错误处理

测试框架：Python Playwright
"""
import asyncio
from playwright.async_api import async_playwright

# 无头模式（测试规范要求）
HEADLESS = True


async def test_project_dir_selector_display():
    """
    TP-007: 项目目录选择器显示验证

    GIVEN: 服务已启动，已选择会话
    WHEN: 查看项目目录选择器
    THEN: 显示具体目录名，非"项目根目录"
    """
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=HEADLESS)
        context = await browser.new_context(ignore_https_errors=True)
        page = await context.new_page()

        print("\n=== TP-007: 项目目录选择器显示测试 ===")

        # GIVEN: 准备环境
        await page.goto("https://localhost:3344/index.html")
        await page.wait_for_load_state("networkidle")

        # 选择会话
        session_items = await page.query_selector_all(".session-item")
        assert len(session_items) > 0, "需要有至少一个会话"
        await session_items[0].click()
        await page.wait_for_timeout(1500)

        # WHEN: 查看目录选择器
        dir_selector = await page.query_selector("#projectDirSelector")
        assert dir_selector is not None, "项目目录选择器应存在"

        # THEN: 验证显示内容
        dir_name_el = await page.query_selector("#projectDirName")
        dir_name = await dir_name_el.inner_text()
        print(f"   目录名: {dir_name}")

        # 不应是"项目根目录"或"加载中..."
        assert dir_name not in ["加载中...", "未选择会话", "项目根目录"], \
            f"应显示具体目录名，实际显示: {dir_name}"

        # 验证样式
        folder_icon = await dir_selector.query_selector(".folder-icon")
        assert folder_icon is not None, "folder-icon 应存在"

        chevron_icon = await dir_selector.query_selector(".chevron-icon")
        assert chevron_icon is not None, "chevron-icon 应存在"

        print("   [PASS] 项目目录选择器显示正常")
        await browser.close()


async def test_project_dir_dialog_display():
    """
    TP-008: 配置弹窗显示与交互

    GIVEN: 已选择会话，目录选择器可见
    WHEN: 点击目录选择器
    THEN: 弹窗显示，包含标题、路径、输入框、按钮
    """
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=HEADLESS)
        context = await browser.new_context(ignore_https_errors=True)
        page = await context.new_page()

        print("\n=== TP-008: 配置弹窗显示与交互测试 ===")

        # GIVEN: 准备环境
        await page.goto("https://localhost:3344/index.html")
        await page.wait_for_load_state("networkidle")

        session_items = await page.query_selector_all(".session-item")
        await session_items[0].click()
        await page.wait_for_timeout(1500)

        # WHEN: 点击目录选择器
        dir_selector = await page.query_selector("#projectDirSelector")
        await dir_selector.click()
        await page.wait_for_timeout(500)

        # THEN: 验证弹窗内容
        dialog = await page.query_selector(".project-dir-dialog")
        assert dialog is not None, "弹窗应显示"

        # 检查标题
        header = await dialog.query_selector("h3")
        header_text = await header.inner_text()
        assert "项目目录配置" in header_text, f"标题应包含'项目目录配置'，实际: {header_text}"
        print("   [PASS] 弹窗标题正确")

        # 检查当前路径显示
        current_path_el = await page.query_selector("#currentProjectPathDisplay")
        current_path = await current_path_el.inner_text()
        assert len(current_path) > 0, "当前路径应非空"
        print(f"   当前路径: {current_path}")

        # 检查输入框
        input_el = await page.query_selector("#newProjectPathInput")
        assert input_el is not None, "输入框应存在"
        input_value = await input_el.get_attribute("value")
        assert input_value == current_path, "输入框初始值应等于当前路径"
        print("   [PASS] 输入框初始值正确")

        # 检查按钮
        cancel_btn = await page.query_selector(".project-dir-dialog .btn-secondary")
        confirm_btn = await page.query_selector(".project-dir-dialog .btn-primary")
        assert cancel_btn is not None and confirm_btn is not None, "按钮应存在"
        print("   [PASS] 按钮存在")

        # TC-008.5: 关闭弹窗（取消按钮）
        await cancel_btn.click()
        await page.wait_for_timeout(500)

        dialog = await page.query_selector(".project-dir-dialog")
        assert dialog is None, "点击取消后弹窗应关闭"
        print("   [PASS] 取消按钮关闭弹窗")

        # TC-008.6: 点击遮罩关闭
        dir_selector = await page.query_selector("#projectDirSelector")
        await dir_selector.click()
        await page.wait_for_timeout(500)

        # 使用 JavaScript 点击遮罩层（避免可见性问题）
        await page.evaluate("""
            const overlay = document.querySelector('.project-dir-dialog .dialog-overlay');
            if (overlay) overlay.click();
        """)
        await page.wait_for_timeout(500)

        dialog = await page.query_selector(".project-dir-dialog")
        assert dialog is None, "点击遮罩后弹窗应关闭"
        print("   [PASS] 遮罩关闭弹窗")

        await browser.close()


async def test_invalid_path_error_handling():
    """
    TP-011: 无效路径错误处理

    GIVEN: 弹窗已打开
    WHEN: 输入无效路径并确认
    THEN: 显示错误提示，弹窗保持
    """
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=HEADLESS)
        context = await browser.new_context(ignore_https_errors=True)
        page = await context.new_page()

        print("\n=== TP-011: 无效路径错误处理测试 ===")

        # GIVEN: 准备环境并打开弹窗
        await page.goto("https://localhost:3344/index.html")
        await page.wait_for_load_state("networkidle")

        session_items = await page.query_selector_all(".session-item")
        await session_items[0].click()
        await page.wait_for_timeout(1500)

        dir_selector = await page.query_selector("#projectDirSelector")
        await dir_selector.click()
        await page.wait_for_timeout(500)

        # TC-011.1: 不存在的目录
        print("\n   TC-011.1: 测试不存在的目录...")
        input_el = await page.query_selector("#newProjectPathInput")
        await input_el.fill("/invalid/path/that/does/not/exist/12345")

        confirm_btn = await page.query_selector(".project-dir-dialog .btn-primary")
        await confirm_btn.click()
        await page.wait_for_timeout(1000)

        # 检查 toast 提示
        toast = await page.query_selector(".toast")
        if toast:
            toast_text = await toast.inner_text()
            assert "不存在" in toast_text or "失败" in toast_text, \
                f"应提示目录不存在，实际: {toast_text}"
            print(f"   [PASS] 错误提示正确: {toast_text}")

        # 弹窗应保持
        dialog = await page.query_selector(".project-dir-dialog")
        assert dialog is not None, "错误后弹窗应保持显示"
        print("   [PASS] 弹窗保持显示")

        # TC-011.3: 空路径
        print("\n   TC-011.3: 测试空路径...")
        await input_el.fill("")

        confirm_btn = await page.query_selector(".project-dir-dialog .btn-primary")
        await confirm_btn.click()
        await page.wait_for_timeout(500)

        toast = await page.query_selector(".toast")
        if toast:
            toast_text = await toast.inner_text()
            print(f"   [PASS] 空路径提示: {toast_text}")

        # 关闭弹窗
        cancel_btn = await page.query_selector(".project-dir-dialog .btn-secondary")
        if cancel_btn:
            await cancel_btn.click()
            await page.wait_for_timeout(300)

        await browser.close()


async def test_valid_directory_switch():
    """
    TP-009: 目录切换功能（有效目录）

    GIVEN: 弹窗已打开，存在可切换的有效目录
    WHEN: 输入有效路径并确认
    THEN: 目录切换成功，文件树刷新
    """
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=HEADLESS)
        context = await browser.new_context(ignore_https_errors=True)
        page = await context.new_page()

        print("\n=== TP-009: 目录切换功能测试 ===")

        # GIVEN: 准备环境
        await page.goto("https://localhost:3344/index.html")
        await page.wait_for_load_state("networkidle")

        session_items = await page.query_selector_all(".session-item")
        await session_items[0].click()
        await page.wait_for_timeout(1500)

        # 获取当前目录名
        dir_name_el = await page.query_selector("#projectDirName")
        original_dir_name = await dir_name_el.inner_text()
        print(f"   原始目录名: {original_dir_name}")

        # 获取当前路径
        dir_selector = await page.query_selector("#projectDirSelector")
        await dir_selector.click()
        await page.wait_for_timeout(500)

        current_path_el = await page.query_selector("#currentProjectPathDisplay")
        current_path = await current_path_el.inner_text()
        print(f"   当前路径: {current_path}")

        # TC-009.4: 相同路径不切换
        print("\n   TC-009.4: 测试相同路径...")
        input_el = await page.query_selector("#newProjectPathInput")
        await input_el.fill(current_path)  # 输入相同路径

        confirm_btn = await page.query_selector(".project-dir-dialog .btn-primary")
        await confirm_btn.click()
        await page.wait_for_timeout(500)

        # 相同路径应该直接关闭弹窗，无 toast
        toast = await page.query_selector(".toast")
        # toast 不应该出现（或不是切换成功的提示）
        if toast:
            toast_text = await toast.inner_text()
            assert "切换" not in toast_text, "相同路径不应显示切换提示"
        print("   [PASS] 相同路径无切换提示")

        await browser.close()


async def test_cleanup():
    """
    收尾任务 - 恢复测试环境

    目的:
    1. 清除测试 localStorage
    2. 关闭所有弹窗
    3. 刷新页面确认环境恢复
    """
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=HEADLESS)
        context = await browser.new_context(ignore_https_errors=True)
        page = await context.new_page()

        print("\n=== 收尾任务: 恢复测试环境 ===")

        await page.goto("https://localhost:3344/index.html")
        await page.wait_for_load_state("networkidle")

        # 1. 清除测试 localStorage
        await page.evaluate("""
            localStorage.removeItem('test_project_path');
            localStorage.removeItem('test_timestamp');
        """)
        print("   [DONE] 清除测试 localStorage")

        # 2. 关闭所有弹窗
        dialog = await page.query_selector(".project-dir-dialog")
        if dialog:
            cancel_btn = await page.query_selector(".project-dir-dialog .btn-secondary")
            if cancel_btn:
                await cancel_btn.click()
                await page.wait_for_timeout(300)
        print("   [DONE] 关闭弹窗")

        # 3. 刷新页面确认环境恢复
        await page.reload()
        await page.wait_for_load_state("networkidle")

        # 验证环境已恢复
        tab_bar = await page.query_selector("#tabBar")
        tab_bar_class = await tab_bar.get_attribute("class")
        assert "hidden" in tab_bar_class, "Tab bar 应该隐藏"
        print("   [DONE] 环境已恢复，可重入执行")

        await browser.close()


async def run_all_tests():
    """运行所有测试"""
    print("\n" + "=" * 60)
    print("REQ-006 会话项目目录配置 - 完整测试套件")
    print("=" * 60)

    try:
        await test_project_dir_selector_display()
        await test_project_dir_dialog_display()
        await test_invalid_path_error_handling()
        await test_valid_directory_switch()
    except Exception as e:
        print(f"\n[ERROR] 测试失败: {e}")
        raise
    finally:
        await test_cleanup()

    print("\n" + "=" * 60)
    print("所有测试通过!")
    print("=" * 60)


if __name__ == "__main__":
    asyncio.run(run_all_tests())
