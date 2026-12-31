from playwright.sync_api import sync_playwright
import time

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()

    # Capture console logs
    console_logs = []
    page.on("console", lambda msg: console_logs.append(f"{msg.type}: {msg.text}"))

    # Navigate to log viewer
    page.goto('http://localhost:3344/log-viewer.html')
    page.wait_for_load_state('networkidle')
    time.sleep(1)

    # Take a screenshot
    page.screenshot(path='/tmp/log_viewer_1.png', full_page=True)
    print("Screenshot 1 saved")

    # Get log list items
    log_items = page.locator('.log-item').all()
    print(f"Found {len(log_items)} log files")

    # Click on the latest log
    if log_items:
        log_items[0].click()
        time.sleep(2)

        # Take screenshot after loading log
        page.screenshot(path='/tmp/log_viewer_2.png', full_page=True)
        print("Screenshot 2 saved")

        # Get terminal content via JavaScript
        terminal_content = page.evaluate('''() => {
            if (terminal) {
                return terminal.buffer.active.getLine(0).translateToString(true);
            }
            return "No terminal";
        }''')
        print(f"Terminal line 0: {terminal_content[:200] if terminal_content else 'empty'}")

        # Get snapshot info
        snapshot_info = page.locator('#snapshotInfo').text_content()
        print(f"Snapshot info: {snapshot_info}")

        # Check if terminal is initialized
        terminal_exists = page.evaluate('() => typeof terminal !== "undefined" && terminal !== null')
        print(f"Terminal exists: {terminal_exists}")

        # Print console logs
        print("\nConsole logs:")
        for log in console_logs:
            print(f"  {log}")

    browser.close()
