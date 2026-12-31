"""
测试文件树功能 - 验证改动是否生效
"""
import asyncio
from playwright.async_api import async_playwright

# 无头模式（测试规范要求）
HEADLESS = True

async def test_file_tree():
    """测试文件树功能"""
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=HEADLESS)
        context = await browser.new_context(ignore_https_errors=True)
        page = await context.new_page()

        print("\n=== TEST START ===")

        # 1. 访问页面
        print("\n1. Loading page...")
        await page.goto("https://localhost:3344/index.html")
        await page.wait_for_load_state("networkidle")

        # 2. 检查初始状态 - Tab 栏应该隐藏
        print("\n2. Check initial state (no session selected)...")
        tab_bar = await page.query_selector("#tabBar")
        tab_bar_class = await tab_bar.get_attribute("class") if tab_bar else "not found"
        print(f"   Tab bar class: {tab_bar_class}")

        # 检查是否包含 hidden 类
        if tab_bar_class and "hidden" in tab_bar_class:
            print("   [PASS] Tab bar is hidden")
        else:
            print("   [FAIL] Tab bar is NOT hidden")

        # 检查文件树面板
        file_panel = await page.query_selector("#filePanel")
        file_panel_class = await file_panel.get_attribute("class") if file_panel else "not found"
        print(f"   File panel class: {file_panel_class}")

        if file_panel_class and "hidden" in file_panel_class:
            print("   [PASS] File panel is hidden")
        else:
            print("   [FAIL] File panel is NOT hidden")

        # 3. 选择一个会话
        print("\n3. Selecting a session...")
        session_items = await page.query_selector_all(".session-item")
        if session_items and len(session_items) > 0:
            await session_items[0].click()
            await page.wait_for_timeout(1000)

            # 检查文件树面板是否显示
            file_panel = await page.query_selector("#filePanel")
            file_panel_class = await file_panel.get_attribute("class") if file_panel else "not found"
            print(f"   File panel class: {file_panel_class}")

            if file_panel_class and "hidden" not in file_panel_class:
                print("   [PASS] File panel is visible")
            else:
                print("   [FAIL] File panel is still hidden")

            # 检查展开按钮
            toggle_bar = await page.query_selector("#filePanelToggleBar")
            toggle_bar_class = await toggle_bar.get_attribute("class") if toggle_bar else "not found"
            print(f"   Toggle bar class: {toggle_bar_class}")

            if toggle_bar_class and "hidden" not in toggle_bar_class:
                print("   [PASS] Toggle bar is visible")
            else:
                print("   [FAIL] Toggle bar is hidden")

            # Tab 栏仍应隐藏（只有一个 session tab）
            tab_bar = await page.query_selector("#tabBar")
            tab_bar_class = await tab_bar.get_attribute("class") if tab_bar else "not found"
            print(f"   Tab bar class: {tab_bar_class}")

            if tab_bar_class and "hidden" in tab_bar_class:
                print("   [PASS] Tab bar is hidden (only one tab)")
            else:
                print("   [FAIL] Tab bar is NOT hidden")

            # 4. 点击展开按钮（面板当前是 expanded，点击后应该收起）
            print("\n4. Toggling file panel...")
            if toggle_bar:
                await toggle_bar.click()
                await page.wait_for_timeout(500)

                file_panel = await page.query_selector("#filePanel")
                file_panel_class = await file_panel.get_attribute("class") if file_panel else "not found"
                print(f"   File panel class: {file_panel_class}")

                # 点击后应该收起（没有 expanded）
                if file_panel_class and "expanded" not in file_panel_class:
                    print("   [PASS] File tree collapsed after toggle")
                else:
                    print("   [FAIL] File tree still expanded")

                # 再次点击展开
                await toggle_bar.click()
                await page.wait_for_timeout(500)
                file_panel_class = await file_panel.get_attribute("class") if file_panel else "not found"
                print(f"   File panel class: {file_panel_class}")

                if file_panel_class and "expanded" in file_panel_class:
                    print("   [PASS] File tree expanded again")
                else:
                    print("   [FAIL] File tree NOT expanded")

            # 5. 检查文件树内容
            print("\n5. Checking file tree content...")
            tree_nodes = await page.query_selector_all(".tree-node")
            print(f"   Found {len(tree_nodes)} tree nodes")

            if len(tree_nodes) > 0:
                print("   [PASS] File tree loaded")

                # 6. 右键点击第一个文件节点测试
                print("\n6. Testing right-click menu...")
                # 找到文件类型的节点
                file_nodes = await page.query_selector_all(".tree-node[data-type='file']")
                if file_nodes and len(file_nodes) > 0:
                    # 使用 force=True 强制点击（浮动覆盖层可能被拦截）
                    await file_nodes[0].click(button="right", force=True)
                    await page.wait_for_timeout(500)

                    context_menu = await page.query_selector(".file-context-menu")
                    if context_menu:
                        print("   [PASS] Context menu shown")
                        menu_items = await context_menu.query_selector_all(".context-menu-item")
                        print(f"   Menu items count: {len(menu_items)}")

                        # 检查是否有"对比差异"选项
                        menu_text = await context_menu.inner_text()
                        print(f"   Menu text: {menu_text[:100]}...")

                        if "复制路径" in menu_text:
                            print("   [PASS] Copy path option exists")
                        else:
                            print("   [WARN] Copy path option not found")

                        # 点击其他地方关闭菜单
                        await page.mouse.click(10, 10)
                    else:
                        print("   [FAIL] Context menu NOT shown")
                else:
                    print("   [WARN] No file nodes found")
            else:
                print("   [FAIL] File tree NOT loaded")
        else:
            print("   [FAIL] No sessions found")

        print("\n=== TEST COMPLETE ===")

        # 保持浏览器打开以便查看
        await page.wait_for_timeout(3000)
        await browser.close()

if __name__ == "__main__":
    asyncio.run(test_file_tree())
