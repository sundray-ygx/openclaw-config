/**
 * 粘贴内容截断问题排查测试
 *
 * [nmc-td-debug] 粘贴大量内容时被截断 - 2026-04-16
 *
 * 测试点：
 * 1. 右键粘贴大量内容到终端
 * 2. 捕获各环节数据长度
 * 3. 对比截断位置
 */
const { test, expect } = require('@playwright/test');

// 生成测试文本（约 2000 字符）
function generateTestText(length) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = 'START_MARKER_';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  result += '_END_MARKER';
  return result;
}

test.describe('粘贴内容截断排查', () => {
  test('右键粘贴大量内容测试', async ({ page }) => {
    // 收集控制台日志
    const consoleLogs = [];
    page.on('console', msg => {
      const text = msg.text();
      if (text.includes('[nmc-td-debug]')) {
        consoleLogs.push(text);
        console.log('浏览器控制台:', text);
      }
    });

    // 生成 2000 字符测试文本
    const testText = generateTestText(2000);
    const originalLength = testText.length;
    console.log('原始测试文本长度:', originalLength);
    console.log('原始文本开头:', testText.substring(0, 50));
    console.log('原始文本结尾:', testText.substring(testText.length - 50));

    // 访问页面
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    console.log('页面加载完成');

    // 等待会话列表加载
    await page.waitForSelector('.session-item', { timeout: 10000 });

    // 点击第一个会话
    const sessionItems = await page.$$('.session-item');
    if (sessionItems.length === 0) {
      console.log('没有找到会话，先创建一个');
      // 点击创建会话按钮
      await page.click('#createSessionBtn');
      await page.waitForSelector('#sessionModal', { visible: true });
      await page.click('#sessionModal .btn-primary');
      await page.waitForSelector('.terminal', { timeout: 15000 });
    } else {
      await sessionItems[0].click();
      await page.waitForSelector('.terminal', { timeout: 10000 });
    }

    console.log('终端已出现');

    // 设置剪贴板内容
    await page.evaluate((text) => {
      return navigator.clipboard.writeText(text);
    }, testText);
    console.log('已设置剪贴板内容，长度:', testText.length);

    // 等待一下确保剪贴板设置完成
    await page.waitForTimeout(500);

    // 右键点击终端容器触发粘贴
    await page.click('#terminalContainer', { button: 'right' });
    console.log('已右键点击终端');

    // 等待处理完成
    await page.waitForTimeout(3000);

    // 输出收集到的日志
    console.log('\n========== 控制台日志汇总 ==========');
    consoleLogs.forEach((log, idx) => {
      console.log(`[${idx}] ${log}`);
    });

    // 分析日志，找出截断位置
    console.log('\n========== 数据长度对比 ==========');

    // 从日志中提取数据长度
    const clipboardLog = consoleLogs.find(l => l.includes('clipboard read success'));
    const wsSendLog = consoleLogs.find(l => l.includes('ws.send message length'));
    const wsReceiveLog = consoleLogs.find(l => l.includes('ws.on message received'));
    const inputLog = consoleLogs.find(l => l.includes('WS input case'));
    const sendInputLog = consoleLogs.find(l => l.includes('sendInput called'));

    if (clipboardLog) {
      const match = clipboardLog.match(/length: (\d+)/);
      if (match) console.log('剪贴板读取长度:', match[1]);
    }
    if (wsSendLog) {
      const match = wsSendLog.match(/message length: (\d+)/);
      if (match) console.log('WebSocket 发送长度:', match[1]);
    }
    if (wsReceiveLog) {
      const match = wsReceiveLog.match(/messageLength: (\d+)/);
      if (match) console.log('WebSocket 接收长度:', match[1]);
    }
    if (inputLog) {
      const match = inputLog.match(/inputLength: (\d+)/);
      if (match) console.log('解析后 input 长度:', match[1]);
    }
    if (sendInputLog) {
      const match = sendInputLog.match(/inputLength: (\d+)/);
      if (match) console.log('sendInput 收到长度:', match[1]);
    }

    console.log('\n原始文本长度:', originalLength);
  });

  test('底部输入框粘贴大量内容测试', async ({ page }) => {
    // 收集控制台日志
    const consoleLogs = [];
    page.on('console', msg => {
      const text = msg.text();
      if (text.includes('[nmc-td-debug]')) {
        consoleLogs.push(text);
        console.log('浏览器控制台:', text);
      }
    });

    // 生成 2000 字符测试文本
    const testText = generateTestText(2000);
    console.log('原始测试文本长度:', testText.length);

    // 访问页面
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    await page.waitForSelector('.session-item', { timeout: 10000 });

    // 点击第一个会话
    const sessionItems = await page.$$('.session-item');
    await sessionItems[0].click();
    await page.waitForSelector('.terminal', { timeout: 10000 });

    // 找到底部输入框
    const inputField = await page.$('#inputField');

    // 点击输入框获取焦点
    await inputField.click();

    // 通过 JavaScript 设置输入框值（模拟粘贴）
    await page.evaluate((text) => {
      const input = document.getElementById('inputField');
      input.value = text;
      // 触发 input 事件
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, testText);

    console.log('已设置输入框内容，长度:', testText.length);

    // 点击发送按钮
    await page.click('button:has-text("发送")');
    console.log('已点击发送按钮');

    // 等待处理
    await page.waitForTimeout(3000);

    // 输出日志
    console.log('\n========== 控制台日志汇总 ==========');
    consoleLogs.forEach((log, idx) => {
      console.log(`[${idx}] ${log}`);
    });
  });
});
