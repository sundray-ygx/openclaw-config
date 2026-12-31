# Step 4: 生成执行报告（人类可读 Markdown）

> **PEV 优先约定**：本轮 `REPORT_ROOT=<context.artifactRoot>/report`、`TASK_ROOT=context.artifactRoot`；以下 `$PRODUCT_ROOT/report` 与相对 `.cospowers/.../tasks/{task_dir}` 示例分别替换为 REPORT_ROOT 与 TASK_ROOT。只回收本轮产物，引用路径必须留在 context.artifactRoot，不能复制历史报告；task_config 和人类可读摘要必须删除密码、token 和票据。pytest 退出码、setup/teardown ERROR、请求/实际用例清单均纳入结果，不允许空测或漏测报告通过。

> **执行目录**：本步骤在 `$PRODUCT_ROOT`（产品仓）下执行。
>
> **关键路径**：
> - 报告保存目录：`$PRODUCT_ROOT/report/`
> - pytest 日志：`$PRODUCT_ROOT/report/log/pytest_{timestamp}.log`
> - 框架日志：`$PRODUCT_ROOT/report/log/testclaw_{timestamp}.log`
> - JUnit XML：`$PRODUCT_ROOT/report/junit_{timestamp}.xml`
> - 用例源码搜索：`$PRODUCT_ROOT/cases/`
>
> **本步骤仅生成人类可读报告；测试执行产物（case_status.json / failed_tests.json / logs）由 Step 5 生成。**

## 概述

解析 Step 3 收集的 pytest 输出，生成结构化的 Markdown 执行报告并保存到产品仓的 report 目录。

## 报告路径

保存到 `$PRODUCT_ROOT/report/{文件名}_report_{YYYYMMDD_HHmmss}.md`

文件名从测试路径提取，如 `test_hci_resource` → `test_hci_resource_report_20260602_143000.md`

确保 report 目录存在：

```bash
cd $PRODUCT_ROOT && mkdir -p report
```

**报告路径必须在执行完成后明确返回给调用方**，以便后续 skill 或人工可以读取报告分析问题。

返回格式：

```
REPORT_PATH={PRODUCT_ROOT}/report/{文件名}_report_{YYYYMMDD_HHmmss}.md
LOG_DIR={PRODUCT_ROOT}/report/log/
JUNIT_XML={PRODUCT_ROOT}/report/junit_{YYYYMMDD_HHmmss}.xml
```

## 报告模板

严格按以下结构生成：

```markdown
# 测试执行报告

**测试文件**: {测试文件路径，多个用逗号分隔}
**执行时间**: {YYYY-MM-DD HH:mm:ss}
**执行耗时**: {X.XXs}
**产品**: {claw.product}
**产品仓分支**: {claw.branch}
**testclaw分支**: master

## 测试环境

| 配置项   | 值                       |
| -------- | ------------------------ |
| 目标服务 | {--env-ip}:{--env-port}  |
| 协议     | https                    |
| 登录账号 | {--env-username}         |
| 环境版本 | {--env-version}          |

## 概述

| 指标     | 数量 |
| -------- | ---- |
| 总用例数 | {N}  |
| 通过     | {N}  |
| 失败     | {N}  |
| 错误     | {N}  |
| 跳过     | {N}  |
| 通过率   | {XX.X%} |

## 用例明细

### 通过用例

| ID | 标题 | 级别 |
| --- | --- | --- |
| {id} | {title} | {level} |

### 失败用例

#### 失败用例汇总

| 序号 | ID | 标题 | 级别 | 失败类型 | 失败原因（简述） |
| --- | --- | --- | --- | --- | --- |
| {序号} | {id} | {title} | {level} | {FAILED / ERROR} | {一句话概括} |

#### 详细分析

##### {序号}. {title}

- **ID**: {id}
- **级别**: {level}
- **测试目的**: {从 docstring 或 title 提取}
- **失败原因**: {从 assert 错误消息提取，包含期望值和实际值}
- **实际响应**: {后端返回的 HTTP 状态码和 body，如有}
- **修复建议**: {具体建议}

{对每个失败用例重复上述块}

### 跳过用例（如有）

| ID | 标题 | 级别 | 跳过原因 |
| --- | --- | --- | --- |
| {id} | {title} | {level} | {skip 原因} |

### 框架错误（如有）

{仅记录 teardown ERROR 等框架层面的问题，简要说明原因}
```

## 报告生成规则

1. **通过用例**只列表格，不逐个展开
2. **失败用例**先输出汇总表格，再逐个展开详细分析
3. **不编造信息** — 所有数据来自实际执行输出，ID/title 来自源码装饰器
4. **不包含** pytest 原始日志、框架 setup/teardown 日志等冗余信息
5. 报告写完后向用户汇报：通过率、失败数、报告文件路径

## 用例元数据提取

从测试文件源码中提取 `@TestCase.add_attr` 信息：

```bash
# 在产品仓根目录执行（cd $PRODUCT_ROOT）
cd $PRODUCT_ROOT && grep -A 10 "add_attr" cases/{path}/{test_file}.py
```

提取字段：`id`、`title`、`level`。

## 疑似 Bug 判定规则（可选增强）

对每个失败用例，可按以下逻辑判断是否为疑似 Bug：

**疑似 Bug**（以下任一成立）：
- 接口返回的 HTTP 状态码或业务码明显不合理
- 接口行为与 API 文档定义不一致
- 接口对明显非法输入不做校验直接返回成功

**非 Bug（用例问题）**（以下任一成立）：
- 用例的期望值与接口实际设计不符
- 用例缺少必填字段
- 用例前置数据准备不充分

## 保存后操作

1. 确认报告文件已成功写入
2. 向用户汇报执行摘要：
   - 通过率
   - 失败用例数
   - **报告文件绝对路径**：`$PRODUCT_ROOT/report/{name}_report_{timestamp}.md`
   - **日志目录**：`$PRODUCT_ROOT/report/log/`
3. 返回关键路径信息，供 Step 5 使用：
   - `REPORT_PATH`：Markdown 报告文件路径
   - `LOG_DIR`：日志文件目录（含 pytest 输出日志和 testclaw 框架日志）
   - `JUNIT_XML`：JUnit XML 结果文件路径
4. 进入 Step 5：将本地产物转为 auto-test 统一产物
