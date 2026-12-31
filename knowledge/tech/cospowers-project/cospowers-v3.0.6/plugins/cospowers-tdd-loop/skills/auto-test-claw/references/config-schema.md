# 配置结构（存根）

> **统一配置定义已迁移至 `auto-test/references/unified-config.md`。本文件仅作索引。**

## 存储位置

- **项目级配置**: `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` → `claw:` 段（详见 unified-config.md §1）
- **任务目录**: `${taskOutputDir}/`（详见 unified-config.md §2）

## 取值规则：配置优先于命令行

**每个字段的取值顺序**：`config.yaml.claw.<field>` → 命令行 `--<field>` → 报错终止。

- 字段在 `config.yaml` 中已填写（非空）→ 使用配置值，**忽略命令行同名参数**
- 字段在 `config.yaml` 中为空 → 使用命令行参数值
- 两者皆空 → **报错终止**，提示用户在 `config.yaml` 中补齐该字段

**期望零交互**：所有字段已在 config.yaml 中填写完成时，运行时不与用户交互确认。

## claw 特定字段索引

### 静态项（跨次稳定，强烈建议写入配置）

| 字段路径 | 必填 | 对应命令行参数 | 说明 | 默认值 |
|---------|------|----------------|------|-------|
| `claw.product` | 是 | `--product` | 产品名（hci/acg/agentbase/fastgpt/workbot/scc/scp） | "" |
| `claw.branch` | 是 | `--branch` | 产品仓分支（testclaw 框架仓固定 master） | "" |
| `claw.workspace_root` | 否 | `--workspace-root` | workspace 根目录，缺省由 Step 1 自动探测 | "" |

### 环境凭据（数组类型）

`claw.env` 为**数组类型**，每个元素描述一个测试环境条目（含 `type` 与对应凭据）。Step 2 按 `type` 分流处理：
- `type: hci` / `type: scp` → 调用 `resource-help` 技能（产品仓内）以"注册资源到本地"模式生成 `category/descriptor`，**优先注册 hci，再注册 scp**
- 其他 `type` → 参考其 `category/descriptor` 结构直接写入 `env.dev.yaml`

数组元素字段：

| 字段路径 | 必填 | 对应命令行参数 | 说明 | 默认值 |
|---------|------|----------------|------|-------|
| `claw.env[].type` | 是 | — | 产品类型（hci/scp/acg/agentbase/fastgpt/workbot/scc 等） | "" |
| `claw.env[].ip` | 是 | `--env-ip` | 测试环境 IP | "" |
| `claw.env[].username` | 是 | `--env-username` | 页面登录账号 | "" |
| `claw.env[].password` | 是 | `--env-password` | 页面登录密码 | "" |
| `claw.env[].port` | 否 | `--env-port` | 页面端口 | 443 |
| `claw.env[].env_version` | 是 | `--env-version` | 产品版本号（写入 env.dev.yaml 的 env_version） | "" |
| `claw.env[].ssh_username` | 否 | `--ssh-username` | SSH 用户名 | root |
| `claw.env[].ssh_password` | 否 | `--ssh-password` | SSH 密码 | 无 |
| `claw.env[].ssh_port` | 否 | `--ssh-port` | SSH 端口 | 22 |

> **命令行补齐**：当 `claw.env` 数组为空或缺失时，命令行 `--env-*` 参数会构造一个以 `claw.product` 为 `type` 的单元素数组。命令行参数无法表达多 type 数组，多环境场景必须在 config.yaml 中配置。

**配置示例**：

```yaml
claw:
  env:
    - type: hci
      ip: "192.168.1.10"
      username: "admin"
      password: "******"
      port: 443
      env_version: "V8.0"
      ssh_username: "root"
      ssh_password: "******"
      ssh_port: 22
    - type: scp
      ip: "192.168.1.20"
      username: "admin"
      password: "******"
      env_version: "V8.0"
```

### 用例输入（可写入配置以跳过每次命令行传入）

| 字段路径 | 必填 | 对应命令行参数 | 说明 | 默认值 |
|---------|------|----------------|------|-------|
| `claw.cases.ids` | 是 | `--case-ids` | 用例 ID/路径/逗号分隔列表 | "" |
| `claw.cases.extra_args` | 否 | `--extra-args` | 透传给 pytest 的额外参数 | "" |

### 共享字段

| 字段路径 | 必填 | 说明 | 默认值 |
|---------|------|------|-------|
| `strategy.max_rounds` | 否 | 最大重试轮数（共享字段） | 3 |

## 配置文件首次生成

首次运行时，若 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 不存在或 `claw:` 段关键字段为空，**报错终止**并提示用户在 config.yaml 中补齐字段。用户手动填写后再次运行即可零交互执行。

若配置文件已存在且所有必填字段非空，直接执行，无需用户确认。

## 零命令行参数启动示例

将所有字段写入 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 的 `claw:` 段后，可直接：

```
/auto-test
```

或仅传动态变化项（如 `cases.ids` 每次不同，配置留空则命令行补）：

```
/auto-test --case-ids apply_3hosts_vs_cluster
```
