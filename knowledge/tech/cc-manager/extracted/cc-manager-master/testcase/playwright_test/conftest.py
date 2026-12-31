"""
Playwright E2E 测试配置
"""
import pytest
from playwright.sync_api import sync_playwright, Browser, Page, BrowserContext


BASE_URL = "https://localhost:3344"


@pytest.fixture(scope="session")
def browser():
    """创建浏览器实例"""
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=['--ignore-certificate-errors']
        )
        yield browser
        browser.close()


@pytest.fixture(scope="function")
def page(browser: Browser):
    """创建页面实例，每个测试独立上下文"""
    context: BrowserContext = browser.new_context(ignore_https_errors=True)
    page = context.new_page()
    page.set_default_timeout(10000)
    yield page
    context.close()


@pytest.fixture(scope="function")
def authenticated_page(page: Page):
    """已认证的页面（如果需要）"""
    page.goto(f"{BASE_URL}/index.html")
    yield page
