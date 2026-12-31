---
name: auto-test-claw
description: |-
  本地执行 testclaw pytest 自动化测试用例的完整流水线技能，作为 auto-test 统一入口的 claw 执行引擎。支持：
  (1) 从 .cospowers/rules/6-tdd-loop/auto-test/config.yaml 的 claw: 段读取配置（product/branch/workspace_root/env.*/cases.*），配置优先于命令行；缺项时报错终止并提示补齐 config.yaml，配置完整则零交互直接执行；
  (2) 自动检测/拉取测试代码仓(testclaw + 产品仓)，切换到指定分支并拉取最新代码;
  (3) 配置测试环境信息(env.dev.yaml)并调用 test-env-ready 验证;
  (4) 根据用例ID在 testclaw-{product}/cases/ 下搜索用例文件并执行;
  (5) 产出统一测试产物（case_status.json、failed_tests.json、logs）写入 ${taskOutputDir}/，供独立 Checker 取证；
  (6) 生成人类可读 Markdown 报告并返回路径供后续分析。
  触发词："testclaw"、"本地执行测试"、"auto-test-claw"、"claw 测试"。
  Discovered automatically by writing-plans Skill Discovery (category: 测试执行)。
user-invocable: false
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# auto-test-claw — 本地 testclaw pytest 测试执行流水线

## 路径绑定

执行前读取 [统一路径合同](../auto-test/references/unified-config.md#2-统一运行时目录结构)。PEV 调用使用 `projectRoot=context.inputs.source`、`taskOutputDir=context.artifactRoot`；独立调用在切换目录前确定项目根，运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/tdd_paths.js" --project-root "<projectRoot>"`，取返回的 `autoTestTaskRoot`，令 `taskOutputDir=path.join(autoTestTaskRoot, task_dir)`。

`taskOutputDir` 为绝对路径，下文命令的同名变量及 JSON/YAML 示例中的路径均替换为该实际值。创建目录后再下载或写入。切换 cwd、进入产品仓或远程执行不改变此绑定。独立调用的任务名参数脚本在项目根运行，插件脚本用插件绝对路径调用。

### PEV 输入与输出

由 `auto-test` 传入 execute-context 时，只读取其中已由 `cos-tdd-init` receipt 绑定的绝对 testConfig，不使用 cwd 配置、命令行补值或探测回退；本次 result、case status、日志和报告全部写入 `context.artifactRoot`。下文独立调用的收集规则不得覆盖该契约。执行前把 `REPORT_ROOT=context.artifactRoot/report`、`TASK_ROOT=context.artifactRoot` 解析为绝对路径，所有 Step 2–5 的独立调用相对目录示例在 PEV 模式均替换为这两个根。

PEV 使用冻结的 `claw.env[]` 指定资源和角色，初始化后的环境检查零交互；只核验已授权环境，不重新申请资源、不等待二次确认、不继续 test-env-ready 的开发阶段。配置不足或连接失败返回 technical_failed，保留证据。本地资源池模式清除继承的 `JOB_NAME`，显式设置 `TEST_ENV=dev`、`TESTCLAW_CONFIG_DIR=<context.artifactRoot>/config`；env.dev.yaml 写在该目录，log.file 绑定本轮 REPORT_ROOT/log。配置、日志及 JUnit 以 `umask 077` 写入；报告不回显凭据或票据。pytest 必须在产品仓 cwd 通过 `uv run --frozen python -m pytest -p testclaw.runner` 调用，避免 console-script 导入框架仓的 cases/test.py。

在本地环境中执行一次 testclaw pytest 自动化测试，从测试代码仓准备到统一测试产物生成一站式完成。作为 `auto-test` 的 claw 执行引擎，产出对齐 `auto-test-rf` / `auto-test-mcp`，供独立 Checker 取证。

**Skill 标识**: `auto-test-claw`

______________________________________________________________________

## 命令功能

- **本技能负责**：测试代码仓准备、环境配置与验证、pytest 执行、原始证据采集（pytest log / JUnit XML / testclaw 框架 log）、统一产物生成（case_status.json / failed_tests.json / logs）、人类可读 Markdown 报告
- **本技能不负责**：失败分类、代码或用例修复、环境修复、重试编排和 PASS 裁决；这些由 Post/Finally、外层 Level 状态机和 Checker 各自负责

______________________________________________________________________

## 外部技能依赖

| 依赖技能        | 来源                                        | 用途                                |
| --------------- | ------------------------------------------- | ----------------------------------- |
| test-env-ready   | testclaw 框架仓 `.claude/skills/test-env-ready/` | 环境信息配置和可用性验证          |

testclaw 框架仓通过 `.claude` 符号链接被产品仓引用，因此 test-env-ready 技能在 testclaw-{product} 的工作目录下可直接调用。

______________________________________________________________________

## 代码仓结构

auto-test-claw 涉及3个代码仓，其核心约束是：**testclaw 框架仓和 testclaw-{product} 产品仓必须在同一级目录下**（即 `$TESTCLAW_ROOT` 和 `$PRODUCT_ROOT` 互为兄弟目录）。协作代码仓的位置不固定，Step 1 会自动查找。

### 常见布局示例

**布局 A：协作代码仓与测试代码仓同级**

```
some-dir/
├── my-project/              ← 协作代码仓（$COOP_ROOT，auto-test-claw 技能定义所在）
│   └── skills/auto-test-claw/
├── testclaw/                ← 框架仓（$TESTCLAW_ROOT）
│   └── .claude/skills/test-env-ready/
└── testclaw-hci/            ← 产品仓（$PRODUCT_ROOT）
    ├── cases/
    ├── config/env.dev.yaml
    └── report/
```

**布局 B：测试代码仓在 workspace 子目录下**

```
some-dir/
├── my-project/              ← 协作代码仓（$COOP_ROOT）
├── ws-testclaw-hci/         ← workspace 目录
│   ├── testclaw/            ← 框架仓（$TESTCLAW_ROOT）
│   └── testclaw-hci/        ← 产品仓（$PRODUCT_ROOT）
```

**布局 C：当前目录就是产品仓或框架仓**

```
some-dir/
├── testclaw/                ← 框架仓（$TESTCLAW_ROOT）
└── testclaw-hci/            ← 产品仓（$PRODUCT_ROOT，当前目录）
```

### 确定性规则

| 规则 | 说明 |
| ---- | ---- |
| **testclaw 和 testclaw-{product} 必须同级** | 它们是同一个 workspace 下的兄弟目录，`$WORKSPACE_ROOT` 即它们共同的父目录 |
| **协作代码仓位置不固定** | 可能与测试代码仓同级、在上级、或在子目录，Step 1 会自动查找 |
| **产品仓的 `.claude` 指向 `../testclaw/.claude`** | 通过符号链接，test-env-ready 等技能在产品仓目录下也可直接调用 |

### 三个代码仓的职责

| 代码仓          | 路径变量         | 职责                                                      |
| --------------- | ---------------- | --------------------------------------------------------- |
| 协作代码仓      | `$COOP_ROOT`     | auto-test-claw 技能定义，当前对话起始目录                       |
| testclaw 框架仓 | `$TESTCLAW_ROOT` | 技能定义(.claude/skills/)、框架代码；**此仓不做任何代码修改**（仅允许 git pull 更新和 uv sync 安装依赖） |
| 产品仓          | `$PRODUCT_ROOT`  | 用例代码(cases/)、环境配置(env.dev.yaml)、报告输出(report/)、pytest 执行目录 |

______________________________________________________________________

## 核心原则

1. **配置驱动 + 命令行补齐** — 所有字段优先从 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 的 `claw:` 段读取；配置中为空时从命令行参数读取；两者皆空时报错终止并提示补齐 config.yaml。配置值优先于命令行同名参数。**期望零交互**：配置完整即直接执行
2. **代码仓先行** — 先确认 testclaw + 产品代码仓就绪，再进入环境准备
3. **环境就绪再执行** — 调用 test-env-ready 技能确保环境配置完整，再执行用例
4. **只执行不修改** — 无论用例通过还是失败，绝不修改测试代码，如实记录结果
5. **产物对齐** — 必须产出 `case_status.json` / `failed_tests.json` / `logs` 写入 `${taskOutputDir}/`，格式对齐 `auto-test/references/unified-config.md`
6. **报告精准** — 每个用例的 ID、标题、结果、失败原因都从实际执行输出中提取，不编造

______________________________________________________________________

## 启动前：信息预收集

### 配置存储规范

所有字段统一存储在 **项目级目录**（`.cospowers/rules/6-tdd-loop/auto-test/config.yaml`）的 `claw:` 段，**配置优先于命令行**。配置结构和字段索引详见 `references/config-schema.md`。

**期望零交互**：所有字段已在 config.yaml 中填写完成时，运行时不与用户交互确认。

### 取值规则

**每个字段的取值顺序**：`config.yaml.claw.<field>` → 命令行 `--<field>` → 报错终止。

- 字段在 `config.yaml` 中已填写（非空）→ 使用配置值，**忽略命令行同名参数**
- 字段在 `config.yaml` 中为空 → 使用命令行参数值
- 两者皆空 → **报错终止**，提示用户在 `config.yaml` 中补齐该字段

### 收集流程

**第 0 步：读取项目级配置**

1. 使用 `Read` 工具读取 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml`
2. 若文件存在 → 解析 `claw:` 段，加载所有已填写字段作为默认值
3. 若文件不存在 → 所有字段初始为空，进入第 2 步检查

**第 1 步：解析命令行参数**

从 `auto-test` 主入口透传的参数中解析（仅用于补齐配置中为空的字段）。参数与配置字段对照表见 `references/config-schema.md`。

**第 2 步：合并配置与命令行 + 完整性检查**

按字段逐一合并（配置非空 → 用配置；配置为空 → 用命令行）。

检查必填字段（product/branch/env[].type/env[].ip/env[].username/env[].password/env[].env_version/cases.ids）是否齐全：

- **齐全** → 直接执行，可选地向用户展示一次合并后的最终值（不等待确认，不阻塞）
- **缺失** → **报错终止**，列出缺失字段名和对应命令行参数名，提示用户在 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 的 `claw:` 段中补齐后重试。**不进行交互式询问**

**第 3 步：写入 task_config.yaml**

将任务信息写入 `${taskOutputDir}/task_config.yaml`：

```yaml
framework: claw
task_dir: {task_dir}
product: {product}
branch: {branch}
product_root: "{PRODUCT_ROOT}"
testclaw_root: "{TESTCLAW_ROOT}"
workspace_root: "{WORKSPACE_ROOT}"
case_ids: "{原始 case-ids 输入}"
created_at: "{yyyy-MM-dd HH:mm:ss}"
user_input: "{用户原始输入}"
```

然后进入执行流程。

______________________________________________________________________

## 支持的产品列表

| 产品名      | 仓库名             | GitLab 仓库地址                                          |
| ----------- | ------------------ | -------------------------------------------------------- |
| hci         | testclaw-hci       | https://git.sangfor.com/vtt/ftd/testclaw-hci             |
| acg         | testclaw-acg       | https://git.sangfor.com/vtt/ftd/testclaw-acg             |
| agentbase   | testclaw-agentbase | https://git.sangfor.com/vtt/ftd/testclaw-agentbase        |
| fastgpt     | testclaw-fastgpt   | https://git.sangfor.com/vtt/ftd/testclaw-fastgpt          |
| workbot     | testclaw-workbot   | https://git.sangfor.com/vtt/ftd/testclaw-workbot          |
| scc         | testclaw-scc       | https://git.sangfor.com/vtt/ftd/testclaw-scc              |
| scp         | testclaw-scp       | https://git.sangfor.com/vtt/ftd/testclaw-scp              |

克隆命令中的 `{product}` 对应上表的产品名列，例如：
- `product=hci` → `clone testclaw-hci`
- `product=acg` → `clone testclaw-acg`
- `product=agentbase` → `clone testclaw-agentbase`

环境信息在 Step 2 写入 `env.dev.yaml` 并由 test-env-ready 验证。

______________________________________________________________________

## 执行流程

按顺序执行，到达该步骤时再读取对应文档。

| 步骤   | 文档                                 | 说明                                               | 执行目录          |
| ------ | ------------------------------------ | -------------------------------------------------- | ----------------- |
| Step 1 | `references/step1-prepare-repo.md`   | 准备测试代码仓：检测/克隆/切换分支/拉取最新        | `$WORKSPACE_ROOT` |
| Step 2 | `references/step2-prepare-env.md`    | 写入 env.dev.yaml，调用 test-env-ready 验证环境    | `$PRODUCT_ROOT`   |
| Step 3 | `references/step3-execute.md`        | 根据用例ID在 cases/ 中搜索文件，执行 pytest         | `$PRODUCT_ROOT`   |
| Step 4 | `references/step4-report.md`         | 解析结果，生成人类可读 Markdown 报告                | `$PRODUCT_ROOT`   |
| Step 5 | `references/step5-unified-outputs.md` | 产出统一测试结果与原始证据（case_status.json / failed_tests.json / logs） | `$PRODUCT_ROOT` → `${taskOutputDir}/` |

所有步骤文档路径位于：`skills/auto-test-claw/references/`

______________________________________________________________________

## 数据流示意

```
Step 0: 读取 .cospowers/rules/6-tdd-loop/auto-test/config.yaml 的 claw: 段
        + 解析命令行参数（--env-* / --case-ids / --extra-args）
        缺项 → 报错终止并提示补齐 config.yaml（不交互）
        配置完整 → 零交互执行

Step 1: cd $WORKSPACE_ROOT
        扫描同级目录是否存在 testclaw + testclaw-{product}
        ├── 不存在 → curl 克隆代码仓，切换产品仓到指定分支
        └── 已存在 → 切换分支 + git pull 拉取最新代码

Step 2: cd $PRODUCT_ROOT
        写入环境信息到 config/env.dev.yaml（含 log.file 日志路径配置）
        → 调用 Skill("test-env-ready") 验证环境可用性

Step 3: cd $PRODUCT_ROOT
        根据用例ID在 cases/ 目录中搜索对应文件
        → uv run --frozen python -m pytest -p testclaw.runner {精确 nodeids} -v --tb=long --import-mode=importlib
        → 按 Step 3 写本轮绝对日志/JUnit 路径并保存 pytest 退出码
        → 收集 pytest 输出 + 框架日志 + JUnit XML

Step 4: cd $PRODUCT_ROOT
        解析 pytest 输出，生成 Markdown 报告
        → 保存到 report/{name}_report_{timestamp}.md

Step 5: 写入 ${taskOutputDir}/
        ├── 解析 JUnit XML / pytest -v 输出 → case_status.json（含 framework=claw、framework_specific.claw）
        ├── 提取失败用例 traceback + assert 期望/实际 → failed_tests.json
        ├── 软链/复制 pytest_{ts}.log + testclaw_{ts}.log → logs/
        └── 返回 REPORT_PATH / LOG_DIR / JUNIT_XML 供 Checker/Post-Lx 使用
```

______________________________________________________________________

## 用例ID定位逻辑

用户传入的 `case_ids` 支持三种格式：

| 输入格式             | 示例                                       | 转换方式                                  |
| -------------------- | ------------------------------------------ | ----------------------------------------- |
| 单个用例ID           | `apply_3hosts_vs_cluster`                  | 在 cases/ 目录搜索 add_attr 中包含该 ID 的文件 |
| 逗号分隔的ID列表     | `id1,id2,id3`                              | 逐个搜索，合并文件路径并去重              |
| 文件/目录路径        | `cases/demo_l1/test_xxx.py` 或 `cases/demo_l1/` | 直接使用                            |

搜索用例ID的命令（在产品仓根目录执行）：

```bash
cd $PRODUCT_ROOT && grep -rl "id=\"{case_id}\"" cases/ || grep -rl "id='{case_id}'" cases/
```

> **路径上下文**：用例ID搜索命令必须在 `$PRODUCT_ROOT` 目录下执行，因为用例代码位于产品仓的 `cases/` 目录中。

如果多个ID指向同一个文件，去重后执行。如果某个ID找不到对应文件，报错提示。

______________________________________________________________________

## 统一测试产物

执行完成后，**必须产出以下文件**写入 `${taskOutputDir}/`，作为 Checker/Post-Lx 的执行证据（详见 `../auto-test/references/unified-config.md`）：

| 产物 | 来源 | 用途 |
|------|------|------|
| `case_status.json` | Step 5 解析 JUnit XML / pytest `-v` 输出 | 全量用例状态（含 `framework: "claw"`、`framework_specific.claw` 字段） |
| `failed_tests.json` | Step 5 从 FAILURES/ERRORS 段提取每个失败用例的 traceback + assert 期望/实际 + 日志路径 | 失败用例原始证据 |
| `task_config.yaml` | 启动前信息收集阶段写入 | 任务恢复 |
| `logs/` | Step 5 软链/复制 pytest log + testclaw 框架 log | 后续检查使用的产品运行日志 |
| `report_{name}_{ts}.md` | Step 4 生成 | 人类可读 Markdown 报告 |
| `pytest_{ts}.log` / `testclaw_{ts}.log` / `junit_{ts}.xml` | Step 3 产出，Step 5 复制到任务目录 | 原始执行证据 |

### case_status.json schema（claw 路径）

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
    }
  ]
}
```

### failed_tests.json schema（claw 路径）

详见 `../auto-test/references/unified-config.md` §8。

______________________________________________________________________

## 产品仓克隆命令模板

当需要初始克隆代码仓时，在 workspace 根目录执行以下命令（确保 `ws-testclaw-{product}` 与协作代码仓同级）：

```bash
cd $WORKSPACE_ROOT  # 切换到 workspace 根目录

curl --header "Authorization: Bearer GITLAB_TOKEN_REMOVED_20261231" \
  "https://git.sangfor.com/api/v4/projects/vtt%2Fftd%2Ftestclaw/repository/files/setup.sh/raw?ref=master" \
  | bash -s -- clone testclaw-{product}
```

其中 `{product}` 替换为实际产品名（如 hci、acg）。

该命令会：
1. 在当前目录下创建 `ws-testclaw-{product}/` workspace 目录
2. 克隆 testclaw（master 分支）和 testclaw-{product} 仓库
3. 安装依赖、配置 pre-commit hooks

______________________________________________________________________

## 错误处理

| 错误                     | 原因                         | 解决方案                                     |
| ------------------------ | ---------------------------- | -------------------------------------------- |
| 配置文件缺失             | 首次使用                     | 报错终止，提示用户在 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 的 `claw:` 段中补齐字段后重试 |
| 代码仓不存在             | 未克隆过测试仓库             | 使用 setup.sh clone 命令克隆                 |
| 分支不存在               | 分支名拼写错误               | 使用 git branch -a 确认可用分支              |
| test-env-ready 失败      | 环境不可达或配置异常         | 按该技能的错误处理流程处理                   |
| 用例ID找不到对应文件     | ID拼写错误或用例已删除       | 列出相近ID供用户确认                         |
| pytest 执行超时          | 用例数量多或环境响应慢       | 根据用例数量动态设置超时                     |
| uv 依赖缺失              | 虚拟环境未同步               | 执行 uv sync 安装依赖                        |

______________________________________________________________________

## 质量关卡

- [ ] pytest 测试已执行完成（无论通过/失败）
- [ ] `case_status.json` 已生成，包含全量用例状态（`framework: "claw"`）
- [ ] 若存在失败用例，`failed_tests.json` 已生成
- [ ] `logs/` 已包含 pytest log 和 testclaw 框架 log
- [ ] `task_config.yaml` 已写入 framework=claw 与路径信息
- [ ] 人类可读 Markdown 报告已生成

## 需避免的反模式

- **跳过 config.yaml 读取直接交互**：先读配置，缺项再决定；配置完整即零交互
- **命令行参数覆盖已配置字段**：配置中已填写的字段优先于命令行，禁止命令行值绕过配置
- **缺项时交互询问**：缺项应报错终止并提示补齐 config.yaml，不应交互询问
- **在本技能中修复代码或分类**：本技能仅负责执行和证据采集，分类与差异分析由 Checker/Post-Lx 负责
- **自动修改测试用例**：cases/ 下的测试文件不可自动修改
- **遗漏统一产物**：case_status.json / failed_tests.json / logs 是后续检查的输入，必须产出
- **框架仓做代码修改**：`$TESTCLAW_ROOT` 仅允许 git pull 和 uv sync，禁止任何代码变更

## 中断与恢复

- 执行完成后：产物已保存到 `${taskOutputDir}/`，用户可直接查看
- 可通过 `auto-test --task-dir` 传入已有目录，由 auto-test 主入口识别 `framework=claw` 后重新调用本技能

## 注意事项

- 所有任务数据保存在本地 `${taskOutputDir}/` 目录
- `case_status.json` 包含**全量**用例状态（通过+失败+跳过）
- 执行完成后立即返回；不得在本技能中触发分类、修复、重试或 Dashboard
- 静态配置在 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 的 `claw:` 段
