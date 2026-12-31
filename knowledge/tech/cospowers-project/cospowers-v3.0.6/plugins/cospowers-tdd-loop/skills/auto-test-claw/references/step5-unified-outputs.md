# Step 5: 生成统一测试产物

> **PEV 优先约定**：本轮 `REPORT_ROOT=<context.artifactRoot>/report`、`TASK_ROOT=context.artifactRoot`；以下 `$PRODUCT_ROOT/report` 与相对 `.cospowers/.../tasks/{task_dir}` 示例分别替换为 REPORT_ROOT 与 TASK_ROOT。只回收本轮产物，引用路径必须留在 context.artifactRoot，不能复制历史报告；task_config 和人类可读摘要必须删除密码、token 和票据。pytest 退出码、setup/teardown ERROR、请求/实际用例清单均纳入结果，不允许空测或漏测报告通过。

> **执行目录**：本步骤写入已绑定的绝对 `${taskOutputDir}/`，按主 Skill 的路径绑定规则确定，不随 CWD 或 `$PRODUCT_ROOT` 改变。下列命令先设置 `taskOutputDir`，JSON 路径占位符写入前替换为实际值。
>
> **输入**：
> - `$PRODUCT_ROOT/report/junit_{timestamp}.xml` — JUnit XML 结果
> - `$PRODUCT_ROOT/report/log/pytest_{timestamp}.log` — pytest 终端输出
> - `$PRODUCT_ROOT/report/log/testclaw_{timestamp}.log` — testclaw 框架日志
> - `$PRODUCT_ROOT/report/{name}_report_{timestamp}.md` — Step 4 生成的人类可读报告
> - `task_dir` — auto-test 主入口分配的任务目录名
>
> **输出**：写入 `${taskOutputDir}/`，供 Checker 与 Post-Lx 使用。

## 概述

将本地 pytest 产物转为标准化测试结果与原始证据，对齐 `auto-test-rf` / `auto-test-mcp` 的输出格式。

## 核心原则

1. **产物完整**：必须产出 `case_status.json` / `failed_tests.json` / `task_config.yaml` / `logs/`
2. **schema 对齐**：字段结构严格遵循 `../auto-test/references/unified-config.md`
3. **framework=claw**：所有产物中 `framework` 字段使用 `"claw"`
4. **framework_specific.claw**：case_status.json 每个 case 必须填充 `framework_specific.claw` 字段（file/class/method/level/title/caseId）

## 执行步骤

### 5.1 准备任务目录

确保任务目录存在：

```bash
mkdir -p "${taskOutputDir}/logs"
```

### 5.2 复制原始证据到任务目录

将 Step 3 / Step 4 的原始产物复制到任务目录，使用统一文件名（无时间戳后缀，覆盖式命名，对齐 RF 路径策略）：

```bash
# 复制 JUnit XML
cp $PRODUCT_ROOT/report/junit_{timestamp}.xml "${taskOutputDir}/junit_{timestamp}.xml"

# 复制 pytest 日志
cp $PRODUCT_ROOT/report/log/pytest_{timestamp}.log "${taskOutputDir}/pytest_{timestamp}.log"

# 复制 testclaw 框架日志
cp $PRODUCT_ROOT/report/log/testclaw_{timestamp}.log "${taskOutputDir}/testclaw_{timestamp}.log"

# 复制人类可读报告
cp $PRODUCT_ROOT/report/{name}_report_{timestamp}.md "${taskOutputDir}/report_{name}_{timestamp}.md"
```

> **说明**：保留时间戳后缀以与本地 `report/` 目录一一对应；每轮覆盖式命名（同一轮内时间戳一致，下一轮用新时间戳）。轮次间的追踪由 `round_stats.json` 负责。

### 5.3 创建 logs/ 软链

在 `logs/` 目录创建软链指向任务目录下的 pytest 日志和 testclaw 框架日志（Checker/Post-Lx 可将其作为产品运行日志证据）：

```bash
# Windows 不支持软链时退化为复制
cd "${taskOutputDir}/logs"
ln -sf ../pytest_{timestamp}.log pytest.log 2>/dev/null || cp ../pytest_{timestamp}.log pytest.log
ln -sf ../testclaw_{timestamp}.log testclaw.log 2>/dev/null || cp ../testclaw_{timestamp}.log testclaw.log
```

### 5.4 生成 case_status.json

解析 JUnit XML / pytest `-v` 输出，按 `../auto-test/references/unified-config.md` §3 的统一 schema 生成：

```json
{
  "task_dir": "{task_dir}",
  "framework": "claw",
  "executed_at": "{yyyy-MM-dd HH:mm:ss}",
  "total": 17,
  "passed": 15,
  "failed": 2,
  "skipped": 0,
  "passRate": 88.24,
  "cases": [
    {
      "id": "apply_3hosts_vs_cluster",
      "name": "三主机加入集群",
      "status": "PASS",
      "elapsed": 15500,
      "message": "",
      "framework_specific": {
        "claw": {
          "file": "cases/demo_l1/test_apply.py",
          "class": "TestApply",
          "method": "test_apply_3hosts_vs_cluster",
          "level": "bvt",
          "title": "三主机加入集群",
          "caseId": "apply_3hosts_vs_cluster"
        }
      }
    },
    {
      "id": "another_case_id",
      "name": "另一用例",
      "status": "FAIL",
      "elapsed": 8200,
      "message": "AssertionError: assert 200 == 500",
      "framework_specific": {
        "claw": {
          "file": "cases/demo_l1/test_another.py",
          "class": "TestAnother",
          "method": "test_another_case",
          "level": "level1",
          "title": "另一用例",
          "caseId": "another_case_id"
        }
      }
    }
  ]
}
```

#### 字段提取规则

| 字段 | 来源 |
|------|------|
| `id` | `@TestCase.add_attr(id=...)` |
| `name` | `@TestCase.add_attr(title=...)` |
| `status` | pytest PASSED→`PASS`、FAILED→`FAIL`、SKIPPED→`SKIP`、ERROR→`FAIL` |
| `elapsed` | JUnit XML `<testcase time="...">`（秒→毫秒） |
| `message` | JUnit XML `<failure message="...">` 或 pytest `-v` 输出的失败行 |
| `framework_specific.claw.file` | JUnit XML `<testcase classname="...">` 前缀或 pytest `-v` 输出的文件路径 |
| `framework_specific.claw.class` | pytest `-v` 输出的类名 |
| `framework_specific.claw.method` | pytest `-v` 输出的方法名 |
| `framework_specific.claw.level` | 从源码 `@TestCase.add_attr(level=...)` 提取 |
| `framework_specific.claw.title` | 从源码 `@TestCase.add_attr(title=...)` 提取 |
| `framework_specific.claw.caseId` | 从源码 `@TestCase.add_attr(id=...)` 提取，与 `id` 同源 |

#### 实现建议

可参考 `../auto-test-rf/scripts/parse_rf_output.js` 的实现模式，编写 `scripts/parse_pytest_output.js` 解析 JUnit XML：

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/auto-test-claw/scripts/parse_pytest_output.js" \
  "${taskOutputDir}/junit_{timestamp}.xml" \
  --product-root "$PRODUCT_ROOT" \
  > "${taskOutputDir}/case_status.json"
```

脚本职责：
1. 解析 JUnit XML 获取全量用例状态、耗时、失败 message
2. 从 `$PRODUCT_ROOT/cases/` 下源码文件提取 `@TestCase.add_attr` 元数据（id/title/level）
3. 按 `framework_specific.claw` schema 组装 case 对象
4. 计算总数、通过数、失败数、跳过数、通过率
5. 输出 `case_status.json`

> 若暂无脚本，可由 AI Agent 直接解析 JUnit XML 与源码文件生成 JSON。

### 5.5 生成 failed_tests.json

若 `case_status.json` 中 `failed > 0`，生成失败用例详情，供 Checker/Post-Lx 使用：

```json
{
  "task_dir": "{task_dir}",
  "framework": "claw",
  "executed_at": "{yyyy-MM-dd HH:mm:ss}",
  "failed_count": 2,
  "cases": [
    {
      "id": "another_case_id",
      "name": "另一用例",
      "status": "FAIL",
      "file": "cases/demo_l1/test_another.py",
      "class": "TestAnother",
      "method": "test_another_case",
      "message": "AssertionError: assert 200 == 500",
      "elapsed": 8200,
      "traceback": [
        "cases/demo_l1/test_another.py:42 in test_another_case",
        "    assert resp.status_code == 200",
        "E   AssertionError: assert 200 == 500"
      ],
      "assert_expected": "200",
      "assert_actual": "500",
      "logs": [
        "${taskOutputDir}/logs/pytest.log",
        "${taskOutputDir}/logs/testclaw.log"
      ]
    }
  ]
}
```

#### 字段提取规则

| 字段 | 来源 |
|------|------|
| `traceback` | pytest `--tb=long` 输出（FAILURES 段）或 JUnit XML `<failure>` 的完整文本，按行切分 |
| `assert_expected` | 从 `assert X == Y` 消息解析 X（可能为空） |
| `assert_actual` | 从 `assert X == Y` 消息解析 Y（可能为空） |
| `logs` | 固定为 `logs/pytest.log` 和 `logs/testclaw.log` 的相对路径 |

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/auto-test-claw/scripts/parse_pytest_output.js" \
  "${taskOutputDir}/junit_{timestamp}.xml" \
  --product-root "$PRODUCT_ROOT" \
  --failures-only \
  > "${taskOutputDir}/failed_tests.json"
```

### 5.6 写入 task_config.yaml

确保 `${taskOutputDir}/task_config.yaml` 已写入（启动前信息收集阶段已生成；若未生成则在此补写）：

```yaml
framework: claw
task_dir: {task_dir}
product: {claw.product}
branch: {claw.branch}
product_root: "{PRODUCT_ROOT}"
testclaw_root: "{TESTCLAW_ROOT}"
workspace_root: "{WORKSPACE_ROOT}"
case_ids: "{--case-ids 原始输入}"
created_at: "{yyyy-MM-dd HH:mm:ss}"
user_input: "{用户原始输入}"
```

### 5.7 完成执行

无论 `case_status.json` 是否包含失败用例，都在完成证据生成后返回。测试失败不是执行器技术失败。

---

## 产物汇总

所有产出数据写入 `${taskOutputDir}/`，目录结构详见 `../auto-test/references/unified-config.md` §2。

Checker 与 Post-Lx 可读取以下执行证据：

| 文件 | 用途 |
|------|------|
| `case_status.json` | 全量用例执行状态，含 `framework_specific.claw` 元数据 |
| `failed_tests.json` | 失败用例 traceback + assert 期望/实际 + 日志路径 |
| `logs/pytest.log` | pytest 完整终端输出（含 `--tb=long` 失败详情） |
| `logs/testclaw.log` | testclaw 框架日志（case_step/prefix/suffix/expect） |
| `task_config.yaml` | 任务配置（含 product/branch/路径信息） |
| `junit_{timestamp}.xml` | JUnit XML 原始结构化结果 |
| `report_{name}_{timestamp}.md` | 人类可读 Markdown 报告 |

## 质量关卡

- [ ] `case_status.json` 已生成，`framework: "claw"`，包含全量用例状态
- [ ] 每个 case 的 `framework_specific.claw` 字段已填充（file/class/method/level/title/caseId）
- [ ] 若存在失败用例，`failed_tests.json` 已生成，包含 traceback 和 logs 路径
- [ ] `logs/` 已包含 `pytest.log` 和 `testclaw.log`
- [ ] `task_config.yaml` 已写入 framework=claw 与路径信息

## 需避免的反模式

- **遗漏 framework_specific.claw**：缺失会导致 Checker/Post-Lx 无法定位用例文件和级别
- **logs 路径错误**：必须指向任务目录下 `logs/`，相对路径即可
- **status 未映射**：pytest 的 `PASSED`/`FAILED`/`ERROR`/`SKIPPED` 必须映射为统一值 `PASS`/`FAIL`/`SKIP`（ERROR 归为 `FAIL`）
- **在本步骤触发后续流程**：只生成执行结果和证据，不触发分类、修复、重试或 Dashboard

## 注意事项

- 所有产物文件写入 `${taskOutputDir}/`，不写入 `$PRODUCT_ROOT/report/`（那里只保留人类可读报告的原始副本）
- Checker/Post-Lx 可通过 `case_status.json` + `failed_tests.json` + `logs/` 分析测试差异
- claw 路径无远程 DUT，"产品日志"由本地 testclaw 框架日志（`logs/testclaw.log`）充当
- 若用例因环境问题全部 ERROR，`case_status.json` 中所有用例 `status` 为 `FAIL`；具体分类由 Checker/Post-Lx 决定
