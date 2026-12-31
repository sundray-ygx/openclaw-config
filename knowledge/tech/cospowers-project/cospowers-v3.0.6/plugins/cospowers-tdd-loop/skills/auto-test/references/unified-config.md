# auto-test 统一配置定义

> **这是 `auto-test`、`auto-test-rf`、`auto-test-mcp`、`auto-test-claw` 四个技能的唯一定义来源。**
>
> **职责说明（v3）**：`auto-test` 只使用本文件的框架配置、任务目录和测试结果结构，不执行后续分类、修复、重试、轮次统计或 Dashboard 流程。后续章节保留给既有产物消费者兼容使用，不构成 auto-test 的运行步骤。
> 所有目录结构、文件命名、数据 schema 在此定义。各子技能的 references/ 文件仅作索引存根。

## 1. 项目级统一配置

**存储路径**: `.cospowers/rules/6-tdd-loop/auto-test/config.yaml`（项目级配置，运行前一次性填写）

```yaml
# =============================================================================
# auto-test 统一配置
# 路径: .cospowers/rules/6-tdd-loop/auto-test/config.yaml
# 首次使用前填写，运行过程中直接读取，无需交互询问
# =============================================================================

# --- 全局设置 ---
framework: auto            # auto（自动识别）| rf（强制RF）| mcp（强制MCP/TP）| claw（强制 testclaw pytest）

# --- Robot Framework 配置（framework=rf 或 auto-detect=rf 时读取）---
rf:
  testbed:
    ip: ""                  # 测试床 IP（自动检查并注册到 ferret，无需手动 add-server）
    ssh_user: "root"        # SSH 用户名
    ssh_password: "sangfor"  # SSH 密码
    ssh_port: 22            # SSH 端口
    root_dir: "/root/at_os" # 远程工作目录
  workflow:                  # build_config.yaml 中 workflow 项的参数
    testbed_path: "/root/at_os/config/testbed/sfos/local/1dut4pc.sfos-docker"  # 测试床配置文件路径
    gitrepo: "git@code.sangfor.org:autotest/at_os.git"  # Git 仓库地址
    branch: ""               # 分支名
    casedir: ""              # 用例目录（必填）
    include: "拓扑-1dut4pc-ws,状态-调试通过"  # 包含标签（逗号分隔）
    exclude: ""              # 排除标签（逗号分隔）

# --- TP/MCP 配置（framework=mcp 或 auto-detect=mcp 时读取）---
mcp:
  testbed:
    ip: ""                  # 从 testbed_name 自动提取，或用户指定
    ssh_user: "admin"       # SSH 用户名
    ssh_password: "Sangfor@123"  # SSH 密码
    ssh_port: 22            # SSH 端口
    root_dir: "/root/at_os" # 远程工作目录
  tp_task:
    project_id: ""
    version_id: ""
    ai_testcase_task_id: ""
    testbed_name: ""
    exec_host_name: ""
    agent_version: "v2"
    tp_base_url: "https://tp.sangfor.com"
  strategy:
    case_fix: "auto_high"   # auto_high（高置信度自动修改）| skip（全部跳过）
    code_fix: "auto_deploy" # auto_deploy（自动修复并提交部署）| analyze_only（仅分析）

# --- testclaw pytest 配置（framework=claw 或 auto-detect=claw 时读取）---
# 配置优先于命令行参数：若某字段在配置中已填写，则忽略命令行同名参数；
# 若配置中为空，则从命令行参数读取；两者皆空时报错终止并提示补齐 config.yaml。
claw:
  # --- 静态项（跨次稳定，强烈建议写入配置）---
  product: ""               # 必填：产品名（hci/acg/agentbase/fastgpt/workbot/scc/scp），决定 testclaw-{product}
  branch: ""                # 必填：产品仓分支（如 develop/hci_7.0.0）；testclaw 框架仓固定 master
  workspace_root: ""        # 可选：workspace 根目录，缺省由 auto-test-claw Step 1 自动探测

  # --- 环境凭据（可写入配置以跳过每次命令行传入；不写则每次必须命令行提供）---
  env:
    - type: "scp"            # 必填：配置类型
      config:
        ip: ""             # 必填：测试环境 IP
        username: ""         # 必填：页面登录账号
        password: ""         # 必填：页面登录密码
    - type: "hci"            # 必填：配置类型
      config:
        ip: ""             # 必填：测试环境 IP
        username: ""         # 必填：页面登录账号
        password: ""         # 必填：页面登录密码
    - type: "TEMPLATE"       # 必填：配置类型 虚拟机镜像
      config:
        username: ""         # 必填：镜像的账号
        password: ""         # 必填：镜像的密码
        template_name: ""    # 必填：镜像名称
    - type: "STORAGE"       # 必填：配置类型 存储
      config:
        type: "vs"           # 必填：存储类型  vs/iscsi/fc/nfs
        name: ""             # 必填：存储名称
        size: ""             # 必填：存储大小

  # --- 用例输入（可写入配置以跳过每次命令行传入）---
  cases:
    ids: ""                 # 必填：用例 ID/路径/逗号分隔列表
    extra_args: ""          # 可选：透传给 pytest 的额外参数（如 "-k filter --maxfail=3"）

# --- 重试策略（共享）---
strategy:
  max_rounds: 3             # 最大重试轮数
```

### claw 路径的参数优先级

**配置优先于命令行**：每个字段的取值顺序为 `config.yaml.claw.<field>` → `命令行 --<field>` → 报错终止。

| 配置字段 | 命令行参数 | 必填 | 说明 |
|---------|----------|------|------|
| `claw.product` | `--product` | 是 | 产品名（hci/acg/...） |
| `claw.branch` | `--branch` | 是 | 产品仓分支 |
| `claw.workspace_root` | `--workspace-root` | 否 | workspace 根目录，缺省自动探测 |
| `claw.env.ip` | `--env-ip` | 是 | 测试环境 IP |
| `claw.env.username` | `--env-username` | 是 | 页面登录账号 |
| `claw.env.password` | `--env-password` | 是 | 页面登录密码 |
| `claw.env.port` | `--env-port` | 否 | 页面端口，默认 443 |
| `claw.env.env_version` | `--env-version` | 是 | 产品版本号 |
| `claw.env.ssh_username` | `--ssh-username` | 否 | SSH 用户名，默认 root |
| `claw.env.ssh_password` | `--ssh-password` | 否 | SSH 密码，默认无 |
| `claw.env.ssh_port` | `--ssh-port` | 否 | SSH 端口，默认 22 |
| `claw.cases.ids` | `--case-ids` | 是 | 用例 ID/路径/逗号分隔列表 |
| `claw.cases.extra_args` | `--extra-args` | 否 | 透传给 pytest 的额外参数 |

**取值规则**：
- 字段在 `config.yaml` 中已填写（非空）→ 使用配置值，忽略命令行同名参数
- 字段在 `config.yaml` 中为空 → 使用命令行参数值
- 两者皆空 → **报错终止**，提示用户在 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 的 `claw:` 段中补齐后重试。**不进行交互式询问**

**首次使用建议**：将所有跨次稳定字段（至少 product/branch，可选 env.* 和 cases.ids）写入 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml`，即可实现零命令行参数启动：
```
/auto-test --product hci --branch develop/hci_7.0.0
```
甚至（若 config 中 product/branch 也已填写）：
```
/auto-test
```

## 2. 统一运行时目录结构

**路径解析**：先确定用户项目的绝对 `projectRoot`，再运行：

```sh
node "${CLAUDE_PLUGIN_ROOT}/scripts/tdd_paths.js" --project-root "<projectRoot>"
```

读取返回的 `autoTestTaskRoot`，独立调用的 `taskOutputDir=path.join(autoTestTaskRoot, task_dir)`。`autoTestTaskRoot` 由项目配置的 `paths.docsRoot` 解析得到；配置缺失或解析失败时使用默认产物根，不迁移或搜索旧产物。项目连接配置仍使用 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml`。

PEV 调用使用 `projectRoot=context.inputs.source`、`taskOutputDir=context.artifactRoot`。不得用独立任务根覆盖本轮目录。JSON/YAML 中的 `${taskOutputDir}` 是说明占位符，写入时必须换成实际绝对路径；Shell 命令先绑定同名变量并给路径加引号。

进入产品仓或切换 cwd 前保存这些绝对路径。接收任务名的统计与看板脚本在 `projectRoot` 下执行，使用插件脚本绝对路径；它们供独立任务产物消费者使用，不属于 PEV 执行步骤。PEV 的 RF 构建配置直接写到 `${taskOutputDir}/build_config.yaml`，使用冻结 testConfig 的参数，不调用按任务名定位的 `gen_build_config.js`。

**独立任务根目录**: `<autoTestTaskRoot>/`。

```
${taskOutputDir}/
├── dashboard.html                   # 统一 Dashboard 报告
├── dashboard_data.json              # 统一仪表盘数据
├── case_status.json                 # 统一用例执行状态快照（每轮覆盖）
├── round_stats.json                 # 每轮统计（累计追加，含ABCD分类）
├── execution_timing.json            # 每轮执行耗时记录
├── task_config.yaml                 # 任务配置（framework + 用户输入）
├── run.log                          # 运行日志
│
├── output.xml                       # [RF] Robot Framework 原始输出（每轮覆盖）
├── log.html                         # [RF] RF 日志（每轮覆盖）
├── report.html                      # [RF] RF 报告（每轮覆盖）
├── failed_tests.json                # [RF/claw] 失败用例详情（每轮覆盖）
│
├── {caseCode}_detail.json           # [MCP] 各失败用例详情（每轮覆盖）
├── mcp_logs_{caseCode}.log          # [MCP] MCP Server 日志
│
├── pytest_{timestamp}.log           # [claw] pytest 终端输出（软链/复制自 $PRODUCT_ROOT/report/log/）
├── testclaw_{timestamp}.log         # [claw] testclaw 框架日志（软链/复制自 $PRODUCT_ROOT/report/log/）
├── junit_{timestamp}.xml            # [claw] JUnit XML 结果（复制自 $PRODUCT_ROOT/report/）
├── report_{name}_{timestamp}.md     # [claw] 人类可读 Markdown 报告（auto-test-claw Step 4 产出）
│
├── logs/                            # 产品运行日志（供 Checker/Post-Lx 取证）
│
└── analysis/
    ├── summary.md                   # 分类汇总报告（每轮覆盖）
    ├── {caseCode}.md                # 各失败用例独立分析报告（每轮覆盖）
    ├── code_fixes.md                # 旧版代码修复记录（兼容既有产物）
    └── screenshots/                 # [MCP] 截图
        └── {caseCode}/
```

### 框架特定文件说明

| 文件 | 适用框架 | 说明 |
|------|---------|------|
| `output.xml` / `log.html` / `report.html` | RF | `parse_rf_output.js` 解析源 |
| `failed_tests.json` | RF / claw | 每个失败用例的完整调用链（RF：关键字链；claw：traceback + assert 期望/实际 + 框架日志路径） |
| `{caseCode}_detail.json` | MCP | 单个用例的步骤-操作详情（`fetch_failed_details.js` 产出） |
| `mcp_logs_{caseCode}.log` | MCP | 涉及"调用工具"步骤的 MCP Server 日志 |
| `pytest_{timestamp}.log` | claw | pytest 完整终端输出（含 `-v` 用例结果和 `--tb=long` 失败详情） |
| `testclaw_{timestamp}.log` | claw | testclaw 框架日志（case_step/prefix/suffix/expect 等） |
| `junit_{timestamp}.xml` | claw | JUnit XML 结构化结果，`parse_pytest_output.js` 解析源 |
| `report_{name}_{timestamp}.md` | claw | 人类可读 Markdown 报告 |
| `analysis/screenshots/` | MCP | 失败步骤截图 |

### task_config.yaml

```yaml
framework: rf              # rf | mcp | claw
task_dir: "{task_dir}"     # 任务目录名
created_at: "2026-06-10T14:30:00+08:00"
user_input: "/auto-test ..."  # 用户原始输入
# ====== 以下字段按框架写入 ======
server: {server_name}      # [RF] ferret 服务器名
casedir: {casedir}         # [RF] 远程测试用例目录
tp_url: "{TP链接}"         # [MCP] TP 平台链接
product: {product}         # [claw] 产品名（hci/acg/...）
branch: {branch}          # [claw] 产品仓分支
product_root: "{PRODUCT_ROOT}"  # [claw] 产品仓绝对路径
testclaw_root: "{TESTCLAW_ROOT}"  # [claw] 框架仓绝对路径
workspace_root: "{WORKSPACE_ROOT}"  # [claw] workspace 根目录
case_ids: "{原始 case-ids 输入}"  # [claw] 用户传入的用例 ID/路径
```

> **MCP 额外嵌套段**：`auto-test-mcp` 会在 task_config.yaml 中额外写入 `tp_platform_config` 与 `task_info` 两个嵌套段（取值自 `config.yaml` 的 `mcp.tp_task`、`~/.qianliu/config.json` 的 `tp.token`、qianliu-aitest `case_status.json` 的 `report_id`），供 `fetch_failed_details.js` 读取失败用例详情；`tp_token` 缺省时回退全局 token。

### 任务目录命名规范

`{framework}-{purpose}-{YYYYMMDD}-{HHmmss}`

- `framework`: `rf` / `mcp` / `claw`
- `purpose`: 可选，kebab-case 简短描述
- 时间戳: 本地时间，到秒

示例: `rf-regression-20260610-143000`、`mcp-smoke-20260610-143000`、`claw-apply-3hosts-20260610-143000`

`dashboard_data.json` 中的 `taskId` 字段使用 `{task_dir}` 名称。

## 3. case_status.json（统一 Schema）

```json
{
  "task_dir": "{task_dir}",
  "framework": "rf | mcp | claw",
  "executed_at": "2026-06-10T14:30:00+08:00",
  "total": 10,
  "passed": 7,
  "failed": 3,
  "skipped": 0,
  "passRate": 70.0,
  "cases": [
    {
      "id": "s1-t1",
      "name": "Login With Valid Credentials",
      "status": "PASS | FAIL | SKIP",
      "elapsed": 15500,
      "message": "",
      "framework_specific": {
        "rf": {
          "suite": "Login Tests",
          "suiteSource": "tests/login.robot",
          "tags": ["smoke", "login"]
        },
        "mcp": {
          "caseId": 167540
        },
        "claw": {
          "file": "cases/demo_l1/test_xxx.py",
          "class": "TestClass",
          "method": "test_method",
          "level": "bvt",
          "title": "用例标题",
          "caseId": "apply_3hosts_vs_cluster"
        }
      }
    }
  ]
}
```

### 字段对照

| 统一字段 | RF 来源 | MCP 来源 | claw 来源 | 说明 |
|---------|---------|---------|----------|------|
| `id` | 测试名称（空格→`_`） | `caseCode`（如 `tc_xxx`） | `@TestCase.add_attr(id=...)` | 唯一标识，用于关联分析报告 |
| `name` | RF test name 原始值 | TP `caseName` | `title`（来自 add_attr） | 可读名称 |
| `status` | `PASS` / `FAIL` / `SKIP` | `PASS` / `FAIL` / `SKIP` | `PASSED` / `FAILED` / `ERROR` / `SKIPPED`（统一映射为 `PASS`/`FAIL`/`SKIP`） | 统一状态值 |
| `elapsed` | RF `elapsed` (ms) | action `actionCostTime` 求和 | pytest 用例耗时 (ms) | 执行耗时（毫秒） |
| `message` | RF `message` 字段 | 最后一个 fail action 的 `actionResult` | assert 错误消息（含期望/实际值） | 错误信息 |
| `framework_specific.rf.suite` | RF `<suite>` name | — | — | RF 专用 |
| `framework_specific.rf.suiteSource` | RF suite 文件名 | — | — | RF 专用 |
| `framework_specific.rf.tags` | RF tags | — | — | RF 专用 |
| `framework_specific.mcp.caseId` | — | TP 用例数字 ID | — | MCP 专用 |
| `framework_specific.claw.file` | — | — | pytest 测试文件路径 | claw 专用 |
| `framework_specific.claw.class` | — | — | 测试类名 | claw 专用 |
| `framework_specific.claw.method` | — | — | 测试方法名 | claw 专用 |
| `framework_specific.claw.level` | — | — | `@TestCase.add_attr(level=...)` | claw 专用 |
| `framework_specific.claw.title` | — | — | `@TestCase.add_attr(title=...)` | claw 专用 |
| `framework_specific.claw.caseId` | — | — | `@TestCase.add_attr(id=...)` | claw 专用，与 `id` 同源 |

## 4. dashboard_data.json（统一 Schema）

```json
{
  "taskId": "{task_dir}",
  "taskName": "{task_dir 或用户指定}",
  "framework": "rf | mcp | claw",
  "status": "running | completed | failed | stopped",
  "startTime": "2026-06-10T10:00:00+08:00",
  "endTime": "2026-06-10T11:42:36+08:00 | null",
  "config": {
    "maxRounds": 3,
    "targetSuccessRate": 95,
    "framework_specific": {
      "rf": { "testPlatform": "Robot Framework" },
      "mcp": { "testPlatform": "TP" },
      "claw": { "testPlatform": "testclaw pytest" }
    }
  },
  "summary": {
    "totalRounds": 2,
    "totalCases": 20,
    "initialPassRate": 60.00,
    "finalPassRate": 95.00,
    "fixedCases": 7,
    "codeChanges": 4,
    "framework_specific": {
      "mcp": { "caseChanges": 3 }
    }
  },
  "rounds": [
    {
      "round": 1,
      "startTime": "2026-06-10T10:00:00+08:00",
      "endTime": "2026-06-10T10:18:30+08:00",
      "totalCases": 20,
      "passed": 12,
      "failed": 8,
      "skipped": 0,
      "fixes": [
        {
          "caseId": "{id}",
          "caseName": "{name}",
          "fixType": "code | case | null",
          "description": "{具体变更描述，不可为空，见下方描述规范}",
          "files": ["path/to/file"]
        }
      ]
    }
  ],
  "cases": [
    {
      "id": "{id}",
      "name": "{name}",
      "module": "{从 suite 或 caseName 前缀提取}",
      "finalStatus": "passed | failed",
      "firstFailRound": 1,
      "fixedInRound": 2,
      "fixType": "code | case | null",
      "history": [
        { "round": 1, "status": "failed", "error": "...", "duration": 1500 },
        { "round": 2, "status": "passed", "error": null, "duration": 800 }
      ],
      "fixes": [
        {
          "round": 1,
          "type": "code",
          "description": "{具体变更描述}",
          "files": ["..."]
        }
      ],
      "framework_specific": {
        "rf": { "suite": "Login Tests" },
        "mcp": {},
        "claw": { "file": "cases/demo_l1/test_xxx.py", "level": "bvt" }
      }
    }
  ]
}
```

### fixes[].description 规范

- **代码修复**: "修复 {文件名} 中的 {具体问题描述}"（如 "修复 token_handler.py 中 Token 刷新接口缺少 refresh_token 参数校验"）
- **用例修改**: "步骤{N}: {原文摘要} → {修改后摘要}" 或 "预期结果{N}: {原文摘要} → {修改后摘要}"
- **禁止**空字符串或通用描述（如 "修复 bug"）

### 字段数据来源

| 字段 | 数据来源 |
|------|---------|
| `taskId` | `{task_dir}` 目录名 |
| `framework` | `task_config.yaml` 的 `framework` 字段 |
| `status` | 闭环状态机: 启动→`running`，完成→`completed`，异常→`failed` |
| `startTime` / `endTime` | 闭环启动/结束时间（ISO 8601） |
| `config.maxRounds` | `config.yaml` → `strategy.max_rounds` |
| `config.targetSuccessRate` | 100 |
| `config.framework_specific.*.testPlatform` | 固定值 |
| `summary.*` | 从 `rounds[]` 和 `cases[]` 汇总计算 |
| `rounds[]` | 每轮 `case_status.json` 统计 |
| `cases[].id` | `case_status.json` → `cases[].id` |
| `cases[].name` | `case_status.json` → `cases[].name` |
| `cases[].module` | RF: 从 `suite` 提取；MCP: 从 `caseName` 前缀提取 |
| `cases[].history[].error` | `case_status.json` → `cases[].message` |
| `cases[].history[].duration` | `case_status.json` → `cases[].elapsed` |
| `cases[].fixes (code)` | `analysis/code_fixes.md` 变更记录 |
| `cases[].framework_specific.rf.suite` | RF suite name |

### 更新时序

```
闭环启动 → 创建文件，写入 round 1 + cases 初始数据
  → 阶段一完成 → 补充 cases[].history[].error / duration
  → 阶段二完成 → 补充 analysis 分类信息
  → 修复完成 → 写入 fixes 记录
  → 重试完成 → 写入 round N + 更新 finalStatus + summary + status
```

## 5. analysis/summary.md（统一格式）

```markdown
# 失败用例分析汇总

**任务目录**: {task_dir}
**框架**: {RF | MCP/TP | testclaw pytest}
**分析时间**: {yyyy-MM-dd HH:mm:ss}
**本轮失败用例数**: {N}
**本轮通过用例数**: {M}

## 分类结果

| 用例标识 | 根因分类 | 置信度 | 一句话结论 | 关键错误 | 建议操作 | 详情 |
|:---|:---|:---|:---|:---|:---|:---|
| {id} | A/B/C/D | 高(90%) | ... | ... | ... | [查看](./{caseCode}.md) |

## 按分类统计

| 分类 | 数量 | 用例 |
|:---|:---|:---|
| A类—用例编写错误 | N | {id} 列表 |
| B类—业务代码缺陷 | N | {id} 列表 |
| C类—环境/数据问题 | N | {id} 列表 |
| D类—MCP工具问题 | N | {id} 列表（仅 MCP 框架出现） |

## 处置建议

1. 【代码修复】N 个 B 类问题，交由外层 TDD 编码流程处理
2. 【需人工】N 个 A 类问题，需手动修正用例
3. 【需人工】N 个 C 类问题，需排查环境后重试
4. 【需人工】N 个 D 类问题，需排查 MCP Server（仅 MCP 框架）

```

### 分类标准

| 分类 | 说明 | 典型特征 | 辅助证据（失败分类时使用） | 处理方式 | 适用框架 |
|------|------|---------|-------------------------------|---------|---------|
| A类—用例编写错误 | 步骤描述不准确、定位器错误、参数传错 | Element not found、locator 不匹配、MCP 工具传参错误、pytest assert 期望与产品实际行为不符 | **产品日志**：服务正常无异常；**设计文档**：预期行为与测试断言不一致 | 记录报告，人工修改用例 | RF / MCP / claw |
| B类—业务代码缺陷 | 被测系统逻辑 bug、接口返回异常 | 接口错误码、页面渲染异常、数据错乱、assert 失败因产品返回错误 | **产品日志**：有异常堆栈/panic/error；**设计文档**：预期行为明确但代码实现不符；**源代码**：逻辑缺陷可定位 | 外层 TDD 编码流程修复 | RF / MCP / claw |
| C类—环境/数据问题 | 服务不可用、超时、数据污染 | 502/503、timeout、connection refused、SSH/HTTP 连接失败 | **产品日志**：服务未启动/资源不足/依赖异常 | 记录报告，人工排查 | RF / MCP / claw |
| D类—MCP工具问题 | MCP工具内部逻辑异常 | 入参正确但内部执行失败 | **MCP日志**：工具内部错误/异常堆栈 | 记录报告，排查 MCP Server | 仅 MCP |

### 处置规则

| 根因分类 | 建议操作 | 自动化 | 下游 |
|:---|:---|:---|:---|
| A类—用例编写错误 | 报告中标注，人工修正 | 否 | 无 |
| B类—业务代码缺陷 | 交由外层 TDD 编码流程修复 | 由外层编排决定 | Post-Lx / coding Execute |
| C类—环境/数据问题 | 报告中标注，人工排查 | 否 | 无 |
| D类—MCP工具问题 | 报告中标注，排查 MCP Server | 否 | 无 |


## 6. 结果摘要展示

```
Auto-Test 闭环完成 ({framework})

  测试框架: {Robot Framework | MCP/TP | testclaw pytest}
  任务目录: ${taskOutputDir}/
  总轮次:   {N} 轮
  总用例:   {total}
  最终通过率: {passRate}%
  分类统计:
    A类(用例): {aCount} → 需人工修改用例
    B类(代码): {bCount} → 已自动修复 {fixedCount} 个
    C类(环境): {cCount} → 需人工排查环境
    D类(MCP): {dCount} → 需排查MCP Server（仅 MCP 框架）

  Dashboard: ${taskOutputDir}/dashboard.html
```

## 7. round_stats.json（每轮统计）

**存储路径**: `${taskOutputDir}/round_stats.json`

以下轮次追踪格式仅供旧版 Dashboard 消费者兼容；v3 `auto-test` 不追加、读取或维护该数据。

```json
{
  "task_dir": "{task_dir}",
  "framework": "rf | mcp | claw",
  "rounds": [
    {
      "round": 1,
      "executed_at": "2026-06-25T10:00:00+08:00",
      "total": 20,
      "passed": 12,
      "failed": 8,
      "skipped": 0,
      "passRate": 60.0,
      "classification": {
        "A": 3,
        "B": 3,
        "C": 1,
        "D": 1
      },
      "fixed": 0,
      "fixes": [
        {
          "caseId": "{id}",
          "fixType": "code",
          "description": "{具体变更描述}"
        }
      ]
    },
    {
      "round": 2,
      "executed_at": "2026-06-25T10:30:00+08:00",
      "total": 20,
      "passed": 16,
      "failed": 4,
      "skipped": 0,
      "passRate": 80.0,
      "classification": {
        "A": 3,
        "B": 0,
        "C": 1,
        "D": 0
      },
      "fixed": 3,
      "fixes": []
    }
  ]
}
```

### 字段说明

| 字段 | 说明 | 数据来源 |
|------|------|---------|
| `rounds[].round` | 轮次编号，从 1 开始 | auto-test 编排器 |
| `rounds[].executed_at` | 该轮执行完成时间 | `case_status.json` → `executed_at` |
| `rounds[].total/passed/failed/skipped` | 该轮用例统计 | `case_status.json` |
| `rounds[].passRate` | 通过率百分比 | `case_status.json` → `passRate` |
| `rounds[].classification` | ABCD 分类计数 | `analysis/summary.md` 解析 |
| `rounds[].fixed` | 该轮外层编码 Execute 实际修复的 B 类数量 | `analysis/code_fixes.md` 解析 |
| `rounds[].fixes` | 该轮修复记录 | `analysis/code_fixes.md` 解析 |

### 更新时序

```
每轮测试执行完成 → 从 case_status.json 写入 round/passRate 等字段（classification 暂为空）
  → Post-Lx 分类完成 → 从 summary.md 补充 classification 字段
  → coding Execute 修复完成 → 从 code_fixes.md 补充 fixed 和 fixes 字段
```

### 文件覆盖策略

每轮测试执行时，以下文件使用**覆盖式**命名（不再使用 `_r{N}` 后缀）：

| 文件 | 说明 |
|------|------|
| `output.xml` | 每轮覆盖，仅保留最后一轮 |
| `log.html` | 每轮覆盖，仅保留最后一轮 |
| `report.html` | 每轮覆盖，仅保留最后一轮 |
| `case_status.json` | 每轮覆盖，仅保留最后一轮 |
| `failed_tests.json` | 每轮覆盖，仅保留最后一轮 |
| `{caseCode}_detail.json` | 每轮覆盖，仅保留最后一轮 |
| `analysis/summary.md` | 每轮覆盖，仅保留最后一轮 |
| `analysis/{caseCode}.md` | 每轮覆盖，仅保留最后一轮 |
| `pytest_{timestamp}.log` | [claw] 每轮覆盖（同名时间戳），仅保留最后一轮 |
| `testclaw_{timestamp}.log` | [claw] 每轮覆盖（同名时间戳），仅保留最后一轮 |
| `junit_{timestamp}.xml` | [claw] 每轮覆盖（同名时间戳），仅保留最后一轮 |
| `report_{name}_{timestamp}.md` | [claw] 每轮覆盖（同名时间戳），仅保留最后一轮 |

轮次间的统计数据通过 `round_stats.json` 追踪，无需保留每轮的原始报告文件。

## 8. failed_tests.json（统一 Schema，RF / claw 共用）

**存储路径**: `${taskOutputDir}/failed_tests.json`

仅包含失败用例详情，供 Checker/Post-Lx 取证和分类时使用。

### RF 路径

每个失败用例的完整关键字调用链，每条关键字记录：`name`、`library`、`status`、`args`、`elapsed`、`messages[]`。由 `parse_rf_output.js` 从 `output.xml` 解析产出。

### claw 路径

每个失败用例的 traceback + assert 期望/实际值 + 框架日志路径。由 `parse_pytest_output.js` 从 JUnit XML / pytest `-v` 输出解析产出。

```json
{
  "task_dir": "{task_dir}",
  "framework": "claw",
  "executed_at": "2026-06-10T14:30:00+08:00",
  "failed_count": 3,
  "cases": [
    {
      "id": "apply_3hosts_vs_cluster",
      "name": "三主机加入集群",
      "status": "FAIL",
      "file": "cases/demo_l1/test_apply.py",
      "class": "TestApply",
      "method": "test_apply_3hosts_vs_cluster",
      "message": "AssertionError: assert 200 == 500",
      "elapsed": 8200,
      "traceback": [
        "cases/demo_l1/test_apply.py:42 in test_apply_3hosts_vs_cluster",
        "    assert resp.status_code == 200",
        "E   AssertionError: assert 200 == 500"
      ],
      "assert_expected": "200",
      "assert_actual": "500",
      "logs": [
        "${taskOutputDir}/logs/pytest_{timestamp}.log",
        "${taskOutputDir}/logs/testclaw_{timestamp}.log"
      ]
    }
  ]
}
```

### 字段说明

| 字段 | 说明 |
|------|------|
| `cases[].id` | 用例 ID（`@TestCase.add_attr(id=...)`） |
| `cases[].traceback` | 失败调用栈，按行切分 |
| `cases[].assert_expected` | assert 期望值（从 message 解析，可能为空） |
| `cases[].assert_actual` | assert 实际值（从 message 解析，可能为空） |
| `cases[].logs` | 关联日志文件路径列表（pytest log + testclaw 框架 log），供 Checker/Post-Lx 读取 |
