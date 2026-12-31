from playwright.sync_api import sync_playwright
import time
import urllib.request

# First, fetch the raw content from the API
with urllib.request.urlopen('http://localhost:3344/api/logs/session_5021bf50_20260323161742.ansi') as response:
    raw_content = response.read()
    print(f"Raw content length: {len(raw_content)}")
    print(f"First 500 bytes (hex): {raw_content[:500].hex()}")
    print(f"\nFirst 500 chars (decoded):")
    try:
        decoded = raw_content[:500].decode('utf-8')
        print(decoded)
    except:
        print("Decoding error")

    # Check for ESC characters
    esc_count = raw_content.count(b'\x1b')
    print(f"\nESC (0x1b) count in file: {esc_count}")

    # Check first ESC position
    first_esc = raw_content.find(b'\x1b')
    print(f"First ESC at position: {first_esc}")
    if first_esc >= 0:
        print(f"Context around first ESC: {raw_content[first_esc:first_esc+50]}")
