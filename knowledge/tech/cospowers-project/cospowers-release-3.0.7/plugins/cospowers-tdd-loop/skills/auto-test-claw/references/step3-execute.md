# Step 3: 执行测试用例

> **执行目录**：本步骤在 `$PRODUCT_ROOT`（产品仓）下执行。
>
> **关键路径**：
> - 用例搜索目录：`$PRODUCT_ROOT/cases/`
> - 报告输出目录：`$PRODUCT_ROOT/report/`
> - 日志输出目录：`$PRODUCT_ROOT/report/log/`
> - JUnit XML：`$PRODUCT_ROOT/report/junit_{YYYYMMDD_HHmmss}.xml`
> - 框架日志：`$PRODUCT_ROOT/report/log/testclaw_{YYYYMMDD_HHmmss}.log`（由 `$PRODUCT_ROOT/config/env.dev.yaml` 中 log.file 配置）
>
> **输入来源**：按"配置优先于命令行"规则取值（启动前信息预收集阶段已合并）：
> - `case_ids` ← `claw.cases.ids`（config.yaml）→ `--case-ids`（命令行）
> - `extra_args` ← `claw.cases.extra_args`（config.yaml）→ `--extra-args`（命令行）
>
> 本步骤直接使用合并后的 `CASE_IDS`、`EXTRA_ARGS`（已在上下文中）。

> **PEV 优先约定**：REPORT_ROOT 是 `<context.artifactRoot>/report` 的绝对路径；所有日志/JUnit/报告均使用该根，不能使用产品仓历史 report。TASK_ROOT 是 context.artifactRoot。配置根为 `<context.artifactRoot>/config`，显式 `TEST_ENV=dev`、清除 `JOB_NAME`，使用本地指定资源池。以下独立目录示例不得覆盖此约定。

## 概述

根据合并后的用例ID或路径，在 `testclaw-{product}/cases/` 目录中定位用例文件，然后执行 pytest 并收集原始输出。

## 用例定位

### 输入格式与处理

| 输入格式             | 示例                                       | 处理方式                                  |
| -------------------- | ------------------------------------------ | ----------------------------------------- |
| 单个用例ID           | `apply_3hosts_vs_cluster`                  | 在 cases/ 目录搜索 add_attr 中包含该 ID 的文件 |
| 逗号分隔的ID列表     | `id1,id2,id3`                              | 逐个搜索，合并文件路径并去重              |
| 文件路径             | `cases/demo_l1/test_xxx.py`                | 直接使用，验证文件存在                    |
| 目录路径             | `cases/demo_l1/`                           | 直接使用，验证目录存在                    |

### 用例ID搜索命令

在产品仓根目录 `$PRODUCT_ROOT` 下执行：

```bash
# 在产品仓根目录执行（cd $PRODUCT_ROOT）
# 搜索 @TestCase.add_attr 中 id="{case_id}" 的文件
cd $PRODUCT_ROOT && grep -rl "id=\"{case_id}\"" cases/ 2>/dev/null || grep -rl "id='{case_id}'" cases/ 2>/dev/null
```

**注意**：
- 用例ID在代码中通过 `@TestCase.add_attr(id="xxx")` 装饰器声明
- 搜索可能返回多个文件（理论上一个ID只在一个文件中，但做去重处理）
- 如果搜索不到，尝试模糊匹配（前缀/后缀）并提示用户确认

### ID列表处理

当 `case_ids` 提供逗号分隔的ID列表时：

1. 按 `,` 分割，去除首尾空格
2. 逐个搜索每个ID对应的文件
3. 合并所有搜索结果并去重
4. 每个指定 ID 必须解析为唯一 pytest nodeid（文件::类::方法），按请求清单 collect-only 核对；缺失/歧义/额外收集或零用例均停止并记录 technical_failed。明确指定文件/目录时才允许执行整个文件/目录。

### 构建 pytest 路径

将搜索到的文件路径合并为 pytest 可执行的参数：

```bash
# 多个文件
cd $PRODUCT_ROOT && uv run --frozen python -m pytest -p testclaw.runner cases/a/test_x.py cases/b/test_y.py -v --tb=long --import-mode=importlib

# 单个文件
cd $PRODUCT_ROOT && uv run --frozen python -m pytest -p testclaw.runner cases/demo_l1/test_xxx.py -v --tb=long --import-mode=importlib

# 目录
cd $PRODUCT_ROOT && uv run --frozen python -m pytest -p testclaw.runner cases/demo_l1/ -v --tb=long --import-mode=importlib

# 指定用例ID（解析为精确 nodeid 后执行）
cd $PRODUCT_ROOT && uv run --frozen python -m pytest -p testclaw.runner cases/demo_l1/test_apply.py::TestApply::test_apply_3hosts_vs_cluster -v --tb=long --import-mode=importlib
```

**选择执行方式**：
- 如果输入是文件路径或目录路径 → 直接用路径执行
- 如果输入是用例ID → 解析精确 nodeid 后执行，禁止扩大成整个文件或用模糊 -k 猜测；保存请求 ID 与实际 nodeid 对照。

## 执行命令

执行前确保输出目录存在（在 `$PRODUCT_ROOT` 下）：

```bash
cd $PRODUCT_ROOT && mkdir -p report/log
```

### 执行 pytest 并记录日志

```bash
# PEV 模式中 REPORT_ROOT / TESTCLAW_CONFIG_DIR 已从 context.artifactRoot 确定；
# TEST_NODEIDS 与 EXTRA_ARGS 为已经解析的参数数组，不用 eval 或未校验字符串展开。
umask 077
mkdir -p "$REPORT_ROOT/log" "$TESTCLAW_CONFIG_DIR"
cd "$PRODUCT_ROOT"
pytest_exit=0
env -u JOB_NAME TEST_ENV=dev TESTCLAW_CONFIG_DIR="$TESTCLAW_CONFIG_DIR" \
  uv run --frozen python -m pytest -p testclaw.runner "${TEST_NODEIDS[@]}" \
  -v --tb=long --import-mode=importlib --junitxml="$REPORT_ROOT/junit_${timestamp}.xml" \
  "${EXTRA_ARGS[@]}" >"$REPORT_ROOT/log/pytest_${timestamp}.log" 2>&1 || pytest_exit=$?
printf '%s\n' "$pytest_exit" >"$REPORT_ROOT/pytest-exit-code.txt"
# 不用 tee 的退出码冒充 pytest 状态；退出 1 仍回收失败证据，2–5 为技术失败。
# 原始日志可能含认证数据，不直接回显，只解析并生成脱敏摘要。
```

参数说明：
- `-v`：显示每个用例的完整名称和结果（PASSED/FAILED/ERROR）
- `--tb=long`：失败时输出完整 traceback，用于提取失败原因和实际返回值
- `--import-mode=importlib`：使用 importlib 直接导入测试文件，绕过 Python 默认 prepend 模式对含连字符目录名（如 stretched-storage）的兼容性问题
- `--junitxml=report/junit_{timestamp}.xml`：生成 JUnit XML 格式的结构化结果文件，便于后续解析
- stdout/stderr 直接写本轮私有日志，并保存真实 pytest 退出码；不存在 tee 覆盖状态的问题。
- `extra_args`：透传给 pytest 的额外参数（如 `-k filter` / `--maxfail=N` 等，来自 `claw.cases.extra_args` 配置或 `--extra-args` 命令行）

### 框架日志文件

testclaw 框架的 LOG 日志（case_step/prefix/suffix/expect 等）是否写入文件取决于 `config/env.dev.yaml` 中的 `log.file` 配置。Step 2 写入 env.dev.yaml 时已自动配置日志文件路径：

```yaml
log:
  file: $PRODUCT_ROOT/report/log/testclaw_{YYYYMMDD_HHmmss}.log
  file_level: INFO
```

这样框架的用例步骤日志、前置/后置日志、断言期望日志等都会保存到本地文件，便于后续分析问题。

### 日志文件清单

执行完成后，`$PRODUCT_ROOT/report/log/` 目录下包含：

| 文件                        | 内容                                        |
| --------------------------- | ------------------------------------------- |
| `pytest_{timestamp}.log`    | pytest 完整终端输出（含 -v 用例结果和 --tb=long 失败详情） |
| `testclaw_{timestamp}.log`  | testclaw 框架日志（case_step/prefix/suffix/expect 等） |
| `../junit_{timestamp}.xml`  | JUnit XML 结构化结果（$PRODUCT_ROOT/report/ 下） |

## 超时设置

执行的超时时间根据用例数量动态设置：

| 用例数量     | 超时时间 |
| ------------ | -------- |
| ≤20 个用例   | 60s      |
| 21-50 个     | 120s     |
| 51-100 个    | 180s     |
| > 100 个     | 300s     |

## 收集内容

从 pytest 输出中提取以下信息（Step 4 / Step 5 使用）：

### 1. 整体统计行

pytest 最后一行格式如：`17 passed, 2 warnings, 2 errors in 3.92s`

提取：passed 数、failed 数、error 数、执行耗时。

### 2. 每个用例的结果

从 `-v` 输出中逐行提取，格式如：

```
cases/demo_l1/test_xxx.py::TestClass::test_method PASSED  [ 5%]
cases/demo_l1/test_xxx.py::TestClass::test_method FAILED  [ 10%]
```

对每个用例记录：类名、方法名、结果（PASSED/FAILED/ERROR/SKIPPED）。

### 3. 失败用例的详细信息

从 FAILURES 段和 ERRORS 段提取：
- 断言失败的 assert 语句
- 期望值 vs 实际值
- 完整的错误消息

### 4. 用例元数据

从测试文件源码中提取每个用例的 `@TestCase.add_attr` 装饰器信息：
- `id`：用例 ID
- `level`：用例级别（bvt/level1/level2/level3）
- `title`：用例标题

## 注意事项

- **绝不修改测试文件**，无论结果如何
- pytest 输出可能很长，确保完整捕获
- 如果输出被截断，用 `offset` 继续读取
- setup/teardown ERROR 必须计入未通过结果，并保留 phase 和错误证据；不得排除后报告全绿。
- 如果 pytest 因环境问题全部 ERROR，先检查 `$PRODUCT_ROOT/config/env.dev.yaml` 配置是否正确
- 时间戳 `{YYYYMMDD_HHmmss}` 在同一轮内保持一致，确保 `junit_{ts}.xml` / `pytest_{ts}.log` / `testclaw_{ts}.log` 文件名配套
