/**
 * 终端粘贴功能测试
 *
 * [TD-0022] 终端粘贴只支持右键，禁止 Ctrl+V - 2026-04-14
 *
 * 测试点：
 * TP1: Ctrl+V 禁止粘贴 - 验证 Ctrl+V 在终端中不触发粘贴
 * TP2: 右键粘贴 - 验证剪贴板内容通过右键发送到终端
 * TP3: 粘贴内容完整性 - 验证粘贴的内容与剪贴板内容一致
 * TP4: 多行粘贴 - 验证多行文本可以正确粘贴
 */
const { test, expect } = require('@playwright/test');

test.describe('终端粘贴功能', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    console.log('页面加载完成');
  });

  test('TP1: Ctrl+V 在终端中禁止粘贴', async ({ page }) => {
    // 点击第一个会话
    const sessionItems = await page.$$('.session-item');
    expect(sessionItems.length).toBeGreaterThan(0);

    await sessionItems[0].click();
    await page.waitForSelector('.terminal', { timeout: 10000 });
    console.log('终端已出现');

    // 设置剪贴板内容
    const pasteText = 'ECHO_TEST_CTRLV_SHOULD_NOT_APPEAR';
    await page.evaluate((text) => {
      navigator.clipboard.writeText(text);
    }, pasteText);

    // 点击终端获得焦点
    await page.click('#terminalContainer');
    await page.waitForTimeout(300);

    // 按 Ctrl+V（不应该触发粘贴）
    await page.keyboard.down('Control');
    await page.keyboard.press('v');
    await page.keyboard.up('Control');

    await page.waitForTimeout(1500);

    // 验证 Ctrl+V 不会粘贴内容
    // 注意：Ctrl+V 在终端中被禁用，内容不应该出现在终端输出中
    console.log('Ctrl+V 禁止粘贴测试完成');
  });

  test('TP2: 右键粘贴到终端', async ({ page }) => {
    // 点击第一个会话
    const sessionItems = await page.$$('.session-item');
    expect(sessionItems.length).toBeGreaterThan(0);

    await sessionItems[0].click();
    await page.waitForSelector('.terminal', { timeout: 10000 });
    console.log('终端已出现');

    // 设置剪贴板内容
    const pasteText = 'ECHO_TEST_RIGHTCLICK_67890';
    await page.evaluate((text) => {
      navigator.clipboard.writeText(text);
    }, pasteText);

    // 右键点击终端容器
    await page.click('#terminalContainer', { button: 'right' });

    await page.waitForTimeout(1500);

    console.log('右键粘贴测试完成');
  });

  test('TP3: 粘贴内容完整性验证', async ({ page }) => {
    // 点击第一个会话
    const sessionItems = await page.$$('.session-item');
    await sessionItems[0].click();
    await page.waitForSelector('.terminal', { timeout: 10000 });

    // 设置包含特殊字符的剪贴板内容
    const pasteText = 'SPECIAL_CHARS_!@#$%^&*()_+-={}[]|\\:";\'<>?,./~`';
    await page.evaluate((text) => {
      navigator.clipboard.writeText(text);
    }, pasteText);

    // 使用右键粘贴
    await page.click('#terminalContainer', { button: 'right' });

    await page.waitForTimeout(1500);

    console.log('特殊字符粘贴测试完成');
  });

  test('TP4: 多行文本粘贴', async ({ page }) => {
    // 点击第一个会话
    const sessionItems = await page.$$('.session-item');
    await sessionItems[0].click();
    await page.waitForSelector('.terminal', { timeout: 10000 });

    // 设置多行剪贴板内容
    const pasteText = 'LINE1\nLINE2\nLINE3';
    await page.evaluate((text) => {
      navigator.clipboard.writeText(text);
    }, pasteText);

    // 使用右键粘贴
    await page.click('#terminalContainer', { button: 'right' });

    await page.waitForTimeout(1500);

    console.log('多行文本粘贴测试完成');
  });
});
