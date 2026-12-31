const { test, expect } = require('@playwright/test');

// 忽略 HTTPS 证书错误
test.use({
  ignoreHTTPSErrors: true
});

test.describe('CC Manager 环境对比', () => {
  test('正式环境 8866 - 检查横幅', async ({ page }) => {
    page.on('console', msg => console.log('PAGE LOG:', msg.text()));

    console.log('访问 https://localhost:8866/index.html');
    await page.goto('https://localhost:8866/index.html', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(2000);

    // 检查横幅元素
    const envBanner = await page.locator('#envBanner');
    const isVisible = await envBanner.isVisible().catch(() => false);
    const bannerText = isVisible ? await envBanner.textContent() : '无横幅';

    console.log('横幅可见:', isVisible);
    console.log('横幅文本:', bannerText);

    // 检查页面标题
    const title = await page.title();
    console.log('页面标题:', title);

    // 截图
    await page.screenshot({ path: 'test-results/normal-8866-banner.png', fullPage: true });

    // 验证：正式环境不应该显示横幅
    if (isVisible && bannerText.includes('测试')) {
      console.log('错误：正式环境显示了测试横幅！');
    }
  });

  test('测试环境 3344 - 检查横幅', async ({ page }) => {
    page.on('console', msg => console.log('PAGE LOG:', msg.text()));

    console.log('访问 https://localhost:3344/index.html');
    await page.goto('https://localhost:3344/index.html', { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(2000);

    // 检查横幅元素
    const envBanner = await page.locator('#envBanner');
    const isVisible = await envBanner.isVisible().catch(() => false);
    const bannerText = isVisible ? await envBanner.textContent() : '无横幅';

    console.log('横幅可见:', isVisible);
    console.log('横幅文本:', bannerText);

    const title = await page.title();
    console.log('页面标题:', title);

    await page.screenshot({ path: 'test-results/test-3344-banner.png', fullPage: true });
  });
});
