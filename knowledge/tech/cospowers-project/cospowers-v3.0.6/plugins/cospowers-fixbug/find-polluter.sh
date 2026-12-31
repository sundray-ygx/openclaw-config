#!/usr/bin/env bash
# Bisection script to find which test creates unwanted files/state.
# Product-line agnostic: the test command is always supplied by the caller
# (3rd argument or the TEST_CMD env var) — this script assumes no build system.
#
# Usage: ./find-polluter.sh <file_or_dir_to_check> <test_pattern_or_dir> <test_cmd>
# Test command examples (pick the one matching your project):
#   node/npm :  'npm test'
#   C/C++    :  'ctest --output-on-failure'
#   Go       :  'go test ./...'
#   Python   :  'pytest'
#   Rust     :  'cargo test'
# If TEST_CMD contains the placeholder {file}, it is substituted with the test
# target; otherwise the test target is appended as the final argument.
#
# 也可通过项目根 .cospowers/cospowers.config.json 的测试命令约定注入，勿在脚本内写死产品线。

set -e

if [ $# -lt 2 ] || [ $# -gt 3 ]; then
  echo "Usage: $0 <file_to_check> <test_pattern_or_dir> <test_cmd>"
  echo "Example: $0 '<artifact>' '<test/glob>' '<test-cmd>'"
  echo "  e.g.   $0 '/tmp/probe' 'tests/**' 'go test ./...'"
  echo "  or set TEST_CMD env var instead of the 3rd argument."
  exit 1
fi

POLLUTION_CHECK="$1"
TEST_PATTERN="$2"
TEST_CMD="${3:-${TEST_CMD:-}}"

if [ -z "$TEST_CMD" ]; then
  echo "❌ 缺少测试命令:请作为第 3 个参数传入,或设置 TEST_CMD 环境变量。"
  echo "   本脚本不假定任何产品线/构建系统,因此没有默认命令。"
  echo "   Example: $0 '<artifact>' '<test/glob>' 'go test ./...'"
  exit 1
fi

echo "🔍 Searching for test that creates: $POLLUTION_CHECK"
echo "Test pattern: $TEST_PATTERN"
echo "Test command: $TEST_CMD"
echo ""

# Get list of test files into an array so paths with spaces stay intact
# (逐行读入;空结果时数组为空,用 ${#arr[@]} 计数,避免 wc -l 把空输入误算成 1)
TEST_FILES=()
while IFS= read -r line; do
  [ -n "$line" ] && TEST_FILES+=("$line")
done < <(find . -path "$TEST_PATTERN" | sort)
TOTAL=${#TEST_FILES[@]}

echo "Found $TOTAL test files"
echo ""

COUNT=0
for TEST_FILE in "${TEST_FILES[@]}"; do
  COUNT=$((COUNT + 1))

  # Skip if pollution already exists
  if [ -e "$POLLUTION_CHECK" ]; then
    echo "⚠️  Pollution already exists before test $COUNT/$TOTAL"
    echo "   Skipping: $TEST_FILE"
    continue
  fi

  echo "[$COUNT/$TOTAL] Testing: $TEST_FILE"

  # Run the test target: substitute {file} if present, else append it as the last arg.
  # Test-runner semantics are the caller's concern (ctest/go test/pytest/npm all differ).
  if echo "$TEST_CMD" | grep -q '{file}'; then
    RUN_CMD="${TEST_CMD//\{file\}/$TEST_FILE}"
  else
    RUN_CMD="$TEST_CMD $TEST_FILE"
  fi
  sh -c "$RUN_CMD" > /dev/null 2>&1 || true

  # Check if pollution appeared
  if [ -e "$POLLUTION_CHECK" ]; then
    echo ""
    echo "🎯 FOUND POLLUTER!"
    echo "   Test: $TEST_FILE"
    echo "   Created: $POLLUTION_CHECK"
    echo ""
    echo "Pollution details:"
    ls -la "$POLLUTION_CHECK"
    echo ""
    echo "To investigate:"
    echo "  $RUN_CMD    # Run just this test"
    echo "  cat $TEST_FILE         # Review test code"
    exit 1
  fi
done

echo ""
echo "✅ No polluter found - all tests clean!"
exit 0
