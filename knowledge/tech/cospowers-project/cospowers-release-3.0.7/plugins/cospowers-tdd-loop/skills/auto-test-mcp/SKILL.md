---
name: auto-test-mcp
description: TP平台测试执行——通过千流平台执行一次测试，记录全量用例结果并采集截图、MCP日志等原始证据，供独立 Checker 取证；不负责分类、修复、重试或裁决。
user-invocable: false
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# /auto-test-mcp

**Skill 标识**: `auto-test-mcp`

## 路径绑定

执行前读取 [统一路径合同](../auto-test/references/unified-config.md#2-统一运行时目录结构)。PEV 调用使用 `projectRoot=context.inputs.source`、`taskOutputDir=context.artifactRoot`；独立调用在切换目录前确定项目根，运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/tdd_paths.js" --project-root "<projectRoot>"`，取返回的 `autoTestTaskRoot`，令 `taskOutputDir=path.join(autoTestTaskRoot, task_dir)`。

`taskOutputDir` 为绝对路径，下文命令的同名变量及 JSON/YAML 示例中的路径均替换为该实际值。创建目录后再下载或写入。切换 cwd、进入产品仓或远程执行不改变此绑定。独立调用的任务名参数脚本在项目根运行，插件脚本用插件绝对路径调用。

### PEV 输入与输出

由 `auto-test` 传入 execute-context 时，只读取其中已由 `cos-tdd-init` receipt 绑定的绝对 testConfig，不使用 cwd 配置、命令行补值或探测回退；本次 result、case status、下载日志和报告全部写入 `context.artifactRoot`。下文独立调用的收集规则不得覆盖该契约。

## 命令功能

通过千流平台 TP 执行一次测试任务，记录全量用例执行结果并采集原始证据（截图、MCP日志等），供独立 Checker 取证。

**职责边界**：
- **本技能负责**：测试执行、结果记录、原始证据采集（用例详情、截图、MCP日志）
- **本技能不负责**：失败分类、代码或用例修复、环境修复、MCP工具修复、重试编排和 PASS 裁决；这些由 Post/Finally、外层 Level 状态机和 Checker 各自负责

## 适用场景

- 需要触发 TP 平台测试任务并产出标准化执行数据
- 作为 `auto-test` 统一入口的 MCP/TP 执行引擎被调用
- 修复代码后需要验证是否通过 E2E 测试

## 使用示例

```
/auto-test-mcp <TP平台链接>
/auto-test-mcp <TP平台链接> --case-ids case1,case2
/auto-test-mcp --task-dir <已有任务目录>   # 读取已有结果，重新执行测试
```

## 输入

用户传入的参数直接透传给 `qianliu-aitest`：
- TP 平台链接
- 指定用例范围（`--case-ids`）
- 或已有任务目录（`--task-dir`，读取既有配置后重新执行一次）

## 工作原理

单阶段流程：**执行**（TP 平台跑用例 + 获取结果 + 采集原始证据），产出标准化数据供 Checker 与 Post-Lx 使用。

```mermaid
graph LR
    subgraph AGENT["Agent - 本地"]
        A_CORE["auto-test-mcp"]
    end

    subgraph QL["千流平台 TP"]
        TP_TASK["测试任务"]
        TP_CASE["测试用例"]
        TP_REPORT["测试报告"]
    end

    subgraph EXEC["执行机"]
        BROWSER["浏览器"]
        MCP_CLI["MCP Client"]
    end

    subgraph TESTBED["测试床"]
        SUT["被测系统"]
    end

    A_CORE -->|"执行"| TP_TASK
    A_CORE -->|"采集证据"| TP_REPORT
    TP_TASK -->|"调度"| BROWSER
    BROWSER -->|"操作"| SUT
```

## 产品架构背景

本产品采用 **微服务架构，K8s 部署**，由多个 Pod 组成。通常一个代码仓库对应一个 Pod。

**关键原则**：
- **不必事先确定代码仓库信息**：启动时无需预先收集 Git 仓库、分支等信息
- **按需获取**：Checker 或 Post-Lx 需要仓库信息时，从当前工作目录获取
- **跨仓库协同**：E2E 测试失败可能涉及多个微服务，分类时需考虑跨仓库依赖

## 启动前：信息预收集

### 配置存储规范

所有配置统一存储在 **项目级目录**（`.cospowers/rules/6-tdd-loop/auto-test/config.yaml`），切换工作目录后每个项目独立配置。配置结构详见 `@references/config-schema.md`。

### 收集流程

**第 0 步：依赖检查**

**① MCP 服务检查**：

| MCP 服务 | 用途 | 配置位置 |
|---------|------|---------|
| `qianliu-ci` | CI 打包 | `~/.claude/.claude.json` |

检查 `~/.claude/.claude.json` 中 `mcpServers` 是否包含 `qianliu-ci`。若缺失，自动追加（`cos-tdd-init` 对 mcp 框架项目的 apply 已幂等确保此项，缺失时同样自动追加；此处为运行时兜底）：
```json
{
  "mcpServers": {
    "qianliu-ci": {
      "type": "streamableHttp",
      "url": "http://10.74.167.79:9000/mcp"
    }
  }
}
```

**② Skill 依赖检查**：

| Skill | 用途 | 检查方式 |
|-------|------|---------|
| `qianliu-aitest` | TP 测试任务调度 | 目录存在 |
| `qianliu-tp` | TP 用例查询 | 目录存在 |
| `ferret` | 远程命令执行 | 见下方 ferret 检查逻辑 |

- `qianliu-aitest` / `qianliu-tp` 缺失时自动安装：
  ```bash
  npx ainative@latest install skill https://git.sangfor.com/ai-native/ai-native-hub/ai-native-hub-aiee:qianliu-aitest:aiee
  npx ainative@latest install skill https://git.sangfor.com/ai-native/ai-native-hub/ai-native-hub-aiee:qianliu-tp:aiee
  ```

- **ferret 检查逻辑**：按优先级查找：
  1. `~/.claude/plugins/` 下搜索 `*/cospowers/*/skills/ferret/SKILL.md`
  2. `~/.claude/skills/ferret/SKILL.md`
  3. 任一路径存在即可

**第 1 步：加载已有配置 + 自动探测**

1. 读取 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml`，若存在则加载已有值作为默认
2. 读取当前工作目录下的 `tp-aitest-config.yaml`（若存在），填充 `tp_task` 字段
3. 如果 `testbed.ip` 字段为空，从 `testbed_name` 提取 IP（如 `SUT_10.0.0.1 → 10.0.0.1`），写入 `testbed.ip`
4. 检查 ferret 的 `bin/config.json` 中是否已配置目标测试服务器。若未配置则自动添加：
```bash
node <ferret skill目录>/scripts/ferret.js add-server --name <name> --host <ip> --user <ssh_user> --password <ssh_password> --port <ssh_port> --remote-root <root_dir>
```

**第 2 步：交互式确认**

按 `@references/confirmation-prompt.md` 中的固定格式向用户确认信息。

**第 3 步：验证连通性**

1. 通过 ferret 验证测试床 SSH 连通性
2. 验证 `~/.qianliu/config.json` 中的 TP token 存在

任何验证失败都立即报告给用户并终止。

**第 4 步：展示确认清单**

格式见 `@references/launch-checklist.md`。用户确认后进入执行流程。

---

## 测试执行

### 文件覆盖策略

每轮测试执行产出的文件使用**覆盖式**命名，不使用 `_r{N}` 后缀：
- `{caseCode}_detail.json`、`mcp_logs_{caseCode}.log` — 每轮覆盖上一轮
- `case_status.json` — 每轮覆盖上一轮

轮次间的统计数据通过 `round_stats.json` 追踪（详见 `../auto-test/references/unified-config.md` §7）。

### 步骤 1：执行 TP 测试任务

通过 `qianliu-aitest` 技能调度 TP 平台测试：

```
调用 Skill 工具：
  skill: "qianliu-aitest"
  args: "{用户原始参数}"
```
等待测试完成，获取测试报告。

### 步骤 2：获取全量用例状态

从 `qianliu-aitest` 任务目录读取 `case_status.json`，获取全量用例执行状态。

若文件不存在，通过 `qianliu-tp` 查询并生成。

获取后复制到本地任务目录：

```bash
cp <qianliu-aitest任务目录>/case_status.json "${taskOutputDir}/case_status.json"
```

`case_status.json` 结构：

```json
{
  "task_dir": "{task_dir}",
  "framework": "mcp",
  "executed_at": "{yyyy-MM-dd HH:mm:ss}",
  "total": 10,
  "passed": 7,
  "failed": 3,
  "passRate": 70.0,
  "cases": [
    {
      "caseCode": "tc_LongTemplate_FUNC_001",
      "caseName": "用例名称",
      "caseId": 167540,
      "status": "PASS"
    },
    {
      "caseCode": "tc_LongTemplate_FUNC_002",
      "caseName": "用例名称",
      "caseId": 167541,
      "status": "FAIL"
    }
  ]
}
```

### 步骤 3：写入 task_config.yaml

写入 `${taskOutputDir}/task_config.yaml`：

```yaml
framework: mcp
task_dir: {task_dir}
tp_url: "{用户传入的 TP 链接}"
created_at: "{yyyy-MM-dd HH:mm:ss}"
tp_platform_config:
  project_id: "{config.yaml 的 mcp.tp_task.project_id}"
  version_id: "{config.yaml 的 mcp.tp_task.version_id}"
  ai_testcase_task_id: "{config.yaml 的 mcp.tp_task.ai_testcase_task_id}"
  agent_version: "{config.yaml 的 mcp.tp_task.agent_version}"   # 缺省 v1
  tp_token: "{~/.qianliu/config.json 的 tp.token}"              # 可选；缺省时 fetch_failed_details.js 走全局 token
  env: "prod"                                                     # 或与 task_info.run_env 一致
  testbed_name: "{config.yaml 的 mcp.tp_task.testbed_name}"
task_info:
  report_id: "{case_status.json 的 report_id}"                   # 步骤 2 复制来的 qianliu-aitest case_status.json 顶层字段
  run_env: "prod"
```

> `tp_platform_config` / `task_info` 两个嵌套段供 `fetch_failed_details.js` 读取（`scripts/fetch_failed_details.js:46-65`），缺省会导致 MCP 失败用例详情采集为空。`tp_token` 可不写，读取时会回退到 `~/.qianliu/config.json` 全局 token。


### 步骤 4：采集失败用例证据

若 `case_status.json` 中 `failed > 0`，对每个失败用例采集原始证据：

**5a. 获取失败用例详情**：

```bash
node {skill目录}/scripts/fetch_failed_details.js "${taskOutputDir}" --case-code {caseCode} 2>/dev/null > "${taskOutputDir}/{caseCode}_detail.json"
```

detail JSON 结构：
- `caseCode`、`caseName`、`caseStatus`
- `caseSteps[]` — 步骤列表
  - `stepIndex`、`stepType`（execute/check）
  - `stepContent` — 步骤描述
  - `actions[]` — 操作列表
    - `actionDesc`、`actionStatus`（success/fail）
    - `actionResult` — 执行结果详情
    - `beforeScreenshot`、`afterScreenshot` — 截图 URL
    - `thought` — AI agent 思考过程
    - `toolName`、`toolParam` — 调用的 MCP 工具信息

**5b. 下载截图**：

```bash
mkdir -p "${taskOutputDir}/analysis/screenshots/{caseCode}"
curl -s -o "${taskOutputDir}/analysis/screenshots/{caseCode}/step{stepIndex}_{stepType}_a{actionIndex}_before.png" "{beforeScreenshot URL}"
curl -s -o "${taskOutputDir}/analysis/screenshots/{caseCode}/step{stepIndex}_{stepType}_a{actionIndex}_after.png" "{afterScreenshot URL}"
```

**5c. 查询 MCP 日志**（涉及"调用工具"的失败步骤时必须执行）：

```bash
node {skill目录}/scripts/fetch_mcp_logs.js --keyword "{工具名关键词}" --lines 200 2>/dev/null > "${taskOutputDir}/mcp_logs_{caseCode}.log"
```

### 步骤 5：完成执行

无论 `case_status.json` 是否包含失败用例，完成证据采集后都直接进入[产物汇总](#产物汇总)。测试失败不是执行器技术失败。

---

## 产物汇总

所有产出数据写入 `${taskOutputDir}/`，目录结构详见 `../auto-test/references/unified-config.md` §2。

Checker 与 Post-Lx 可读取以下执行证据：
- `case_status.json` — 全量用例执行状态
- `{caseCode}_detail.json` — 各失败用例详情（步骤、操作、截图引用）
- `mcp_logs_{caseCode}.log` — MCP Server 日志（涉及工具调用时）
- `analysis/screenshots/{caseCode}/` — 失败步骤截图
- `task_config.yaml` — 任务配置（含 testbed 信息，供获取日志）

## 质量关卡

- [ ] TP 测试任务已执行完成（无论通过/失败）
- [ ] `case_status.json` 已生成，包含全量用例状态
- [ ] 若存在失败用例，`{caseCode}_detail.json` 已获取
- [ ] 若涉及"调用工具"失败，MCP 日志已获取

## 需避免的反模式

- **跳过连通性验证**：不要在 ferret/TP 未验证可达前启动
- **在本技能中修复代码或分类**：本技能仅负责执行和证据采集，分类与差异分析由 Checker/Post-Lx 负责
- **在本技能中修改用例**：用例修改需人工介入，不可自动修改
- **遗漏原始证据**：截图和 MCP 日志是后续检查的关键证据，必须完整采集
- **跳过 MCP 日志查询**：涉及"调用工具"的失败步骤必须查询 MCP 日志

## 中断与恢复

- 执行完成后：结果已保存，用户可直接查看 `case_status.json`
- 证据已采集，可供 Checker 与 Post-Lx 读取
- 可通过 `--task-dir` 传入已有目录，重新执行测试

## 注意事项

- 闭环启动前必须完成全部信息预收集和连通性验证
- 所有远程执行必须通过 ferret 技能，禁止使用 ssh/scp 命令行
- 所有任务数据仅保存在本地任务目录，不上报远程服务器
- 执行完成后立即返回；不得在本技能中触发分类、修复、重试或 Dashboard
