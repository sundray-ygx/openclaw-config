"""
通知机制重构 E2E 测试

测试目标：验证通知配置界面功能正确可用
测试范围：REQ-007 配置界面、REQ-008 默认通知
"""
import json
import pytest
from playwright.sync_api import Page, expect


BASE_URL = "https://localhost:3344"


class TestNotifySettingsUI:
    """通知设置界面测试"""

    def open_settings(self, page: Page):
        """打开设置面板"""
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")

        # 点击设置按钮（齿轮图标）
        settings_btn = page.locator('[onclick="showSettings()"], .settings-btn, [title="设置"]').first
        if settings_btn.is_visible():
            settings_btn.click()
        else:
            # 尝试通过菜单或其他方式打开
            page.evaluate("showSettings()")

        # 等待设置面板出现
        page.wait_for_selector("#settingsModal.visible", timeout=5000)

    def switch_settings_tab(self, page: Page, tab_name: str):
        """切换设置标签页"""
        tab_map = {
            "notify": "settingsNotify",
            "session": "settingsSession",
            "about": "settingsAbout"
        }
        tab_id = tab_map.get(tab_name, tab_name)

        # 点击对应的标签
        tab = page.locator(f'[onclick*="{tab_name}"], .settings-tab[data-tab="{tab_name}"]').first
        if tab.is_visible():
            tab.click()
        else:
            # 尝试直接显示通知设置
            page.evaluate(f"switchSettingsTab('{tab_name}')")

    def save_settings(self, page: Page):
        """保存设置"""
        save_btn = page.locator("#settingsModal .btn-primary, [onclick='saveSettings()']").first
        save_btn.click()
        # 等待保存完成
        page.wait_for_timeout(500)

    def has_class(self, locator, class_name: str) -> bool:
        """检查元素是否包含指定class"""
        classes = locator.get_attribute("class") or ""
        return class_name in classes.split()

    # ============================================================
    # REQ-007: 配置界面测试
    # ============================================================

    def test_REQ007_AC0071_Tab切换功能(self, page: Page):
        """
        AC-007.1: 验证Tab标签页切换功能
        Given: 打开设置面板
        When: 点击不同的渠道Tab
        Then: 显示对应的渠道配置面板
        """
        self.open_settings(page)

        # 验证渠道Tab存在 (6个: windows, wecom, dingtalk, feishu, cc-client, dim)
        tabs = page.locator(".channel-tab")
        expect(tabs).to_have_count(6, timeout=3000)

        # 验证Tab切换功能
        channels = ["wecom", "dingtalk", "feishu", "cc-client", "windows", "dim"]
        for channel in channels:
            # 点击Tab
            tab = page.locator(f".channel-tab[data-channel='{channel}']")
            if tab.is_visible():
                tab.click()
                page.wait_for_timeout(100)

                # 验证对应面板显示 - 检查active class
                panel_id = f"panel{channel.capitalize().replace('-', '')}"
                if channel == "cc-client":
                    panel_id = "panelCc-client"
                if channel == "dim":
                    panel_id = "panelDim"

                panel = page.locator(f"#{panel_id}")
                # 使用 get_attribute 检查 class
                classes = panel.get_attribute("class") or ""
                assert "active" in classes, f"Panel {panel_id} should have 'active' class, got: {classes}"

    def test_REQ007_AC0072_渠道开关功能(self, page: Page):
        """
        AC-007.2: 验证渠道启用/关闭开关功能
        Given: 打开设置面板
        When: 点击渠道开关
        Then: 配置区域置灰/恢复
        """
        self.open_settings(page)

        # 选择企业微信Tab
        wecom_tab = page.locator(".channel-tab[data-channel='wecom']")
        if wecom_tab.is_visible():
            wecom_tab.click()
            page.wait_for_timeout(100)

        # 获取开关元素 - 使用 label 点击
        toggle = page.locator("#wecomEnabled")
        toggle_label = page.locator("label[for='wecomEnabled']")
        panel = page.locator("#panelWecom")

        # 关闭开关
        if toggle.is_checked():
            toggle_label.click()
            page.wait_for_timeout(100)

        # 验证配置区域置灰（面板添加 disabled class）
        classes = panel.get_attribute("class") or ""
        assert "disabled" in classes, f"Panel should have 'disabled' class when toggle is off"

        # 打开开关
        toggle_label.click()
        page.wait_for_timeout(100)

        # 验证配置区域恢复（面板移除 disabled class）
        classes = panel.get_attribute("class") or ""
        assert "disabled" not in classes, f"Panel should not have 'disabled' class when toggle is on"

    def test_REQ007_AC0073_默认关闭状态(self, page: Page):
        """
        AC-007.3: 验证默认所有渠道关闭
        Given: 首次打开设置面板
        When: 查看各渠道状态
        Then: 所有渠道开关均为关闭状态
        """
        self.open_settings(page)

        # 检查所有渠道开关默认关闭 (包括 dim)
        channels = ["wecom", "dingtalk", "feishu", "cc-client", "windows", "dim"]
        for channel in channels:
            toggle = page.locator(f"#{channel}Enabled")
            if toggle.is_visible():
                expect(toggle).not_to_be_checked(timeout=1000)

    def test_REQ007_AC0074_必填项验证(self, page: Page):
        """
        AC-007.4: 验证必填项验证功能
        Given: 打开设置面板
        When: 启用企业微信但不填写webhookUrl
        Then: 保存失败，提示错误
        """
        self.open_settings(page)

        # 选择企业微信Tab
        wecom_tab = page.locator(".channel-tab[data-channel='wecom']")
        if wecom_tab.is_visible():
            wecom_tab.click()
            page.wait_for_timeout(100)

        # 启用开关 - 使用 label 点击
        toggle = page.locator("#wecomEnabled")
        toggle_label = page.locator("label[for='wecomEnabled']")

        if not toggle.is_checked():
            toggle_label.click()
            page.wait_for_timeout(100)

        # 清空webhookUrl
        webhook_input = page.locator("#wecomWebhookUrl")
        webhook_input.fill("")
        page.wait_for_timeout(100)

        # 尝试保存
        self.save_settings(page)

        # 验证错误提示（根据实际实现可能不同）
        # 这里检查是否有错误提示或保存失败
        page.wait_for_timeout(500)

        # 设置面板应该仍然可见（保存失败）
        modal = page.locator("#settingsModal")
        classes = modal.get_attribute("class") or ""
        assert "visible" in classes, "Settings modal should still be visible when save fails"

    def test_REQ007_AC0075_保存加载配置(self, page: Page):
        """
        AC-007.5: 验证配置保存和加载功能
        Given: 打开设置面板
        When: 配置并保存渠道设置
        Then: 重新打开设置面板时，配置正确加载
        """
        self.open_settings(page)

        # 选择企业微信Tab
        wecom_tab = page.locator(".channel-tab[data-channel='wecom']")
        if wecom_tab.is_visible():
            wecom_tab.click()
            page.wait_for_timeout(100)

        # 配置企业微信 - 使用 label 点击
        toggle = page.locator("#wecomEnabled")
        toggle_label = page.locator("label[for='wecomEnabled']")

        if not toggle.is_checked():
            toggle_label.click()
            page.wait_for_timeout(100)

        # 填写webhookUrl
        webhook_input = page.locator("#wecomWebhookUrl")
        webhook_input.fill("https://qyapi.weixin.qq.com/webhook/e2e_test")

        # 选择映射地址
        mapped_option = page.locator(".address-type-option[data-value='mapped']").first
        if mapped_option.is_visible():
            mapped_option.click()

        # 设置合并窗口
        merge_input = page.locator("#wecomMergeWindow")
        merge_input.fill("30")

        # 保存设置
        self.save_settings(page)
        page.wait_for_timeout(1000)

        # 检查模态框是否仍然可见（保存失败时）或已关闭（保存成功时）
        modal = page.locator("#settingsModal")
        if modal.is_visible():
            close_btn = page.locator("#settingsModal .modal-close")
            if close_btn.is_visible():
                close_btn.click()
                page.wait_for_timeout(500)

        # 重新打开设置面板
        self.open_settings(page)

        # 切换到企业微信Tab
        wecom_tab = page.locator(".channel-tab[data-channel='wecom']")
        if wecom_tab.is_visible():
            wecom_tab.click()
            page.wait_for_timeout(100)

        # 验证配置正确加载
        toggle = page.locator("#wecomEnabled")
        webhook_input = page.locator("#wecomWebhookUrl")
        merge_input = page.locator("#wecomMergeWindow")

        expect(toggle).to_be_checked(timeout=2000)
        expect(webhook_input).to_have_value("https://qyapi.weixin.qq.com/webhook/e2e_test", timeout=2000)
        expect(merge_input).to_have_value("30", timeout=2000)


class TestDefaultNotify:
    """默认通知设置测试"""

    def test_REQ008_AC0081_默认开启通知开关(self, page: Page):
        """
        AC-008.1: 验证默认通知开关存在且可用
        Given: 打开设置面板
        When: 查看默认通知开关
        Then: 开关存在且可切换
        """
        # 打开设置面板
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")
        page.evaluate("showSettings()")
        page.wait_for_selector("#settingsModal.visible", timeout=5000)

        # 查找默认通知开关的 label（checkbox 可能被隐藏）
        toggle = page.locator("#defaultNotifyOnComplete")
        toggle_label = page.locator("label[for='defaultNotifyOnComplete'], #defaultNotifyOnCompleteLabel").first

        # 检查 toggle 或 label 是否存在
        if not toggle.is_visible() and toggle_label.is_visible():
            # 使用 label 操作
            toggle_label.scroll_into_view_if_needed()
            initial_state = toggle.is_checked()
            toggle_label.click()
            page.wait_for_timeout(100)

            # 验证状态改变
            new_state = toggle.is_checked()
            assert new_state != initial_state, "Toggle state should change after clicking label"

            # 恢复原状态
            toggle_label.click()
            page.wait_for_timeout(100)
        else:
            # 直接操作 toggle
            toggle.scroll_into_view_if_needed()
            expect(toggle).to_be_attached(timeout=3000)

            initial_state = toggle.is_checked()
            toggle.click(force=True)
            page.wait_for_timeout(100)

            if not initial_state:
                expect(toggle).to_be_checked(timeout=1000)
            else:
                expect(toggle).not_to_be_checked(timeout=1000)

            # 恢复原状态
            toggle.click(force=True)
            page.wait_for_timeout(100)


class TestAddressTypeSelection:
    """地址类型选择测试"""

    def test_REQ002_地址类型切换(self, page: Page):
        """
        REQ-002: 验证地址类型选择功能
        Given: 打开设置面板，选择企业微信Tab
        When: 切换地址类型
        Then: 对应选项被选中
        """
        # 打开设置面板
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")
        page.evaluate("showSettings()")
        page.wait_for_selector("#settingsModal.visible", timeout=5000)

        # 选择企业微信Tab
        wecom_tab = page.locator(".channel-tab[data-channel='wecom']")
        if wecom_tab.is_visible():
            wecom_tab.click()
            page.wait_for_timeout(100)

        # 选择本机地址
        local_option = page.locator(".address-type-option[data-value='local']").first
        if local_option.is_visible():
            local_option.click()
            page.wait_for_timeout(100)

            # 验证选中状态
            classes = local_option.get_attribute("class") or ""
            assert "selected" in classes, f"Local option should have 'selected' class"

        # 选择映射地址
        mapped_option = page.locator(".address-type-option[data-value='mapped']").first
        if mapped_option.is_visible():
            mapped_option.click()
            page.wait_for_timeout(100)

            # 验证选中状态
            classes = mapped_option.get_attribute("class") or ""
            assert "selected" in classes, f"Mapped option should have 'selected' class"


class TestUrlTargetSelection:
    """URL跳转目标选择测试"""

    def test_REQ005_006_URL目标切换(self, page: Page):
        """
        REQ-005 & REQ-006: 验证URL跳转目标选择功能
        Given: 打开设置面板，选择渠道Tab
        When: 切换跳转目标和页面类型
        Then: 对应选项被选中，页面类型显示/隐藏正确
        """
        # 打开设置面板
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")
        page.evaluate("showSettings()")
        page.wait_for_selector("#settingsModal.visible", timeout=5000)

        # 选择Windows Tab（因为它不需要webhook验证）
        windows_tab = page.locator(".channel-tab[data-channel='windows']")
        if windows_tab.is_visible():
            windows_tab.click()
            page.wait_for_timeout(100)

        # 启用开关 - 使用 label 点击
        toggle = page.locator("#windowsEnabled")
        toggle_label = page.locator("label[for='windowsEnabled']")
        if not toggle.is_checked():
            toggle_label.click()
            page.wait_for_timeout(100)

        # 选择会话列表
        list_option = page.locator("#panelWindows .url-target-option[data-value='list']").first
        if list_option.is_visible():
            list_option.click()
            page.wait_for_timeout(100)

            # 验证页面类型组隐藏
            page_type_group = page.locator("#windowsPageTypeGroup")
            if page_type_group.is_visible():
                display = page_type_group.evaluate("el => window.getComputedStyle(el).display")
                assert display == "none", f"Page type group should be hidden when list is selected, got display: {display}"

        # 选择单会话页面
        session_option = page.locator("#panelWindows .url-target-option[data-value='session']").first
        if session_option.is_visible():
            session_option.click()
            page.wait_for_timeout(100)

            # 验证页面类型组显示
            page_type_group = page.locator("#windowsPageTypeGroup")
            expect(page_type_group).to_be_visible(timeout=2000)

            # 切换页面类型
            mobile_option = page.locator("#panelWindows .page-type-option[data-value='mobile']").first
            if mobile_option.is_visible():
                mobile_option.click()
                page.wait_for_timeout(100)
                classes = mobile_option.get_attribute("class") or ""
                assert "selected" in classes, f"Mobile option should have 'selected' class"


class TestMergeWindowInput:
    """合并窗口输入测试"""

    def test_REQ003_合并窗口输入(self, page: Page):
        """
        REQ-003: 验证合并窗口输入功能
        Given: 打开设置面板，选择渠道Tab
        When: 输入合并窗口值
        Then: 值正确保存
        """
        # 打开设置面板
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")
        page.evaluate("showSettings()")
        page.wait_for_selector("#settingsModal.visible", timeout=5000)

        # 选择企业微信Tab
        wecom_tab = page.locator(".channel-tab[data-channel='wecom']")
        if wecom_tab.is_visible():
            wecom_tab.click()
            page.wait_for_timeout(100)

        # 输入合并窗口
        merge_input = page.locator("#wecomMergeWindow")
        merge_input.fill("45")
        page.wait_for_timeout(100)

        # 验证值正确
        expect(merge_input).to_have_value("45", timeout=2000)

        # 输入0（禁用合并）
        merge_input.fill("0")
        page.wait_for_timeout(100)

        expect(merge_input).to_have_value("0", timeout=2000)


class TestDimChannel:
    """Dim (Mattermost) 渠道测试"""

    def open_settings(self, page: Page):
        """打开设置面板"""
        page.goto(f"{BASE_URL}/index.html")
        page.wait_for_load_state("networkidle")
        page.evaluate("showSettings()")
        page.wait_for_selector("#settingsModal.visible", timeout=5000)

    def test_DIM_AC005_UI配置(self, page: Page):
        """
        AC-DIM.5: 验证 Dim 渠道 UI 配置功能
        Given: 打开设置面板
        When: 切换到 Dim Tab 并配置
        Then: 配置正确保存并加载
        """
        self.open_settings(page)

        # 切换到 Dim Tab
        dim_tab = page.locator(".channel-tab[data-channel='dim']")
        expect(dim_tab).to_be_visible(timeout=3000)
        dim_tab.click()
        page.wait_for_timeout(100)

        # 验证 Dim 面板显示
        dim_panel = page.locator("#panelDim")
        expect(dim_panel).to_be_visible(timeout=2000)
        classes = dim_panel.get_attribute("class") or ""
        assert "active" in classes, f"Dim panel should be active"

        # 启用 Dim 渠道
        toggle = page.locator("#dimEnabled")
        toggle_label = page.locator("label[for='dimEnabled']")

        if not toggle.is_checked():
            toggle_label.click()
            page.wait_for_timeout(100)

        # 验证面板不再 disabled
        classes = dim_panel.get_attribute("class") or ""
        assert "disabled" not in classes, f"Dim panel should not be disabled when enabled"

        # 填写 Webhook URL
        webhook_input = page.locator("#dimWebhookUrl")
        webhook_input.fill("https://mattermost.example.com/hooks/test_e2e")
        page.wait_for_timeout(100)

        # 配置各选项 - 使用 mini-tab
        # 选择本机地址
        local_tab = page.locator("#panelDim .compact-option-group:first-child .mini-tab[data-value='local']")
        if local_tab.is_visible():
            local_tab.click()
            page.wait_for_timeout(50)

        # 设置合并窗口
        merge_input = page.locator("#dimMergeWindow")
        merge_input.fill("60")
        page.wait_for_timeout(50)

        # 选择列表跳转
        list_tab = page.locator("#panelDim .compact-option-group:nth-child(3) .mini-tab[data-value='list']")
        if list_tab.is_visible():
            list_tab.click()
            page.wait_for_timeout(50)

        # 保存设置
        save_btn = page.locator("#settingsModal .btn-primary")
        save_btn.click()
        page.wait_for_timeout(1000)

        # 关闭并重新打开设置面板
        close_btn = page.locator("#settingsModal .modal-close")
        if close_btn.is_visible():
            close_btn.click()
            page.wait_for_timeout(500)

        self.open_settings(page)

        # 切换到 Dim Tab
        dim_tab = page.locator(".channel-tab[data-channel='dim']")
        dim_tab.click()
        page.wait_for_timeout(100)

        # 验证配置正确加载
        toggle = page.locator("#dimEnabled")
        webhook_input = page.locator("#dimWebhookUrl")
        merge_input = page.locator("#dimMergeWindow")

        expect(toggle).to_be_checked(timeout=2000)
        expect(webhook_input).to_have_value("https://mattermost.example.com/hooks/test_e2e", timeout=2000)
        expect(merge_input).to_have_value("60", timeout=2000)

    def test_DIM_必填项验证(self, page: Page):
        """
        AC-DIM.3: 验证 Dim 渠道必填项验证
        Given: 打开设置面板，选择 Dim Tab
        When: 启用 Dim 但不填写 webhookUrl
        Then: 保存失败，提示错误
        """
        self.open_settings(page)

        # 切换到 Dim Tab
        dim_tab = page.locator(".channel-tab[data-channel='dim']")
        dim_tab.click()
        page.wait_for_timeout(100)

        # 启用 Dim 渠道
        toggle = page.locator("#dimEnabled")
        toggle_label = page.locator("label[for='dimEnabled']")

        if not toggle.is_checked():
            toggle_label.click()
            page.wait_for_timeout(100)

        # 清空 webhook URL
        webhook_input = page.locator("#dimWebhookUrl")
        webhook_input.fill("")
        page.wait_for_timeout(50)

        # 尝试保存
        save_btn = page.locator("#settingsModal .btn-primary")
        save_btn.click()
        page.wait_for_timeout(500)

        # 设置面板应该仍然可见（保存失败）
        modal = page.locator("#settingsModal")
        classes = modal.get_attribute("class") or ""
        assert "visible" in classes, "Settings modal should still be visible when save fails"
