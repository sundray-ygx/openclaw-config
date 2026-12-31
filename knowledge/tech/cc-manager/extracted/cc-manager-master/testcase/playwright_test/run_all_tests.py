"""
CC Remote Control - 统一测试入口

运行所有 Python Playwright 测试用例，防止改动引发回归问题。

使用方法:
    python run_all_tests.py              # 运行所有测试（无头模式）
    python run_all_tests.py --headed    # 有头模式运行（调试用）
    python run_all_tests.py --test file_tree  # 运行指定测试
"""
import asyncio
import sys
import argparse
from playwright.async_api import async_playwright

# 默认无头模式（测试规范要求）
DEFAULT_HEADLESS = True

# 测试模块导入
import test_file_tree
import test_project_dir_config

# 可选测试模块（如果存在）
try:
    import test_all_modals_shortcut
    import test_common_prompts
    import test_create_session_shortcut
    import test_notify_settings
    import test_keyboard_intercept
    OPTIONAL_TESTS = [
        ("modals_shortcut", test_all_modals_shortcut),
        ("common_prompts", test_common_prompts),
        ("create_session_shortcut", test_create_session_shortcut),
        ("notify_settings", test_notify_settings),
        ("keyboard_intercept", test_keyboard_intercept),
    ]
except ImportError:
    OPTIONAL_TESTS = []

# 核心测试列表
CORE_TESTS = [
    ("file_tree", test_file_tree),
    ("project_dir_config", test_project_dir_config),
]


async def run_test(test_name, test_module, headless=False):
    """运行单个测试模块"""
    print(f"\n{'='*60}")
    print(f"运行测试: {test_name}")
    print(f"{'='*60}")

    try:
        # 获取测试模块中的主测试函数
        if hasattr(test_module, 'run_all_tests'):
            # 修改 headless 设置
            if hasattr(test_module, 'HEADLESS'):
                test_module.HEADLESS = headless
            await test_module.run_all_tests()
        elif hasattr(test_module, 'test_file_tree'):
            await test_module.test_file_tree()
        elif hasattr(test_module, 'test_project_dir_config'):
            await test_module.test_project_dir_config()
        else:
            print(f"  [WARN] 测试模块 {test_name} 没有可执行的测试函数")
            return True

        print(f"  [PASS] {test_name} 测试通过")
        return True
    except Exception as e:
        print(f"  [FAIL] {test_name} 测试失败: {e}")
        return False


async def run_all_tests(headless=False, test_filter=None):
    """运行所有测试"""
    print("\n" + "="*60)
    print("CC Remote Control - 完整测试套件")
    print("="*60)
    print(f"模式: {'无头模式' if headless else '有头模式'}")
    if test_filter:
        print(f"过滤: {test_filter}")

    results = []

    # 运行核心测试
    for test_name, test_module in CORE_TESTS:
        if test_filter and test_filter not in test_name:
            continue
        passed = await run_test(test_name, test_module, headless)
        results.append((test_name, passed))

    # 运行可选测试
    for test_name, test_module in OPTIONAL_TESTS:
        if test_filter and test_filter not in test_name:
            continue
        try:
            passed = await run_test(test_name, test_module, headless)
            results.append((test_name, passed))
        except Exception as e:
            print(f"  [SKIP] {test_name} 跳过: {e}")
            results.append((test_name, None))

    # 输出汇总
    print("\n" + "="*60)
    print("测试结果汇总")
    print("="*60)

    passed_count = sum(1 for _, p in results if p is True)
    failed_count = sum(1 for _, p in results if p is False)
    skipped_count = sum(1 for _, p in results if p is None)

    for test_name, passed in results:
        status = "✅ PASS" if passed is True else ("❌ FAIL" if passed is False else "⏭ SKIP")
        print(f"  {status}: {test_name}")

    print(f"\n总计: {passed_count} 通过, {failed_count} 失败, {skipped_count} 跳过")

    if failed_count > 0:
        print("\n❌ 存在失败的测试!")
        return False
    else:
        print("\n✅ 所有测试通过!")
        return True


def main():
    parser = argparse.ArgumentParser(description='CC Remote Control 测试套件')
    parser.add_argument('--headed', action='store_true', help='有头模式运行（调试用，默认无头模式）')
    parser.add_argument('--test', type=str, help='运行指定测试（支持部分匹配）')

    args = parser.parse_args()

    # 默认无头模式，--headed 参数切换为有头模式
    headless = not args.headed

    success = asyncio.run(run_all_tests(
        headless=headless,
        test_filter=args.test
    ))

    sys.exit(0 if success else 1)


if __name__ == "__main__":
    main()
