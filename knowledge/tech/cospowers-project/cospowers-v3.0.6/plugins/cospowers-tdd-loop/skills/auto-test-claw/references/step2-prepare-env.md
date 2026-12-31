# Step 2: 准备测试环境

> **PEV 优先约定**：环境配置输出为 `<context.artifactRoot>/config/env.dev.yaml`，由 `TESTCLAW_CONFIG_DIR` 显式传给框架；本轮日志写入 `<context.artifactRoot>/report/log/`。下文产品仓 config/report 示例只用于独立调用。只检查冻结配置指定且已授权的资源，不申请新环境，不等待第二次确认，不进入后续开发。验证失败作为 technical_failed 回传。

> **执行目录**：本步骤在 `$PRODUCT_ROOT`（产品仓）下执行。
>
> **关键路径区分**：
> - `env.dev.yaml` 路径：`$PRODUCT_ROOT/config/env.dev.yaml`（产品仓，从 `env.example.yaml` 复制创建）
> - `env.example.yaml` 路径：`$PRODUCT_ROOT/config/env.example.yaml`（产品仓）
> - `.tmp_state.json` 路径：`$PRODUCT_ROOT/.tmp_state.json`（产品仓）
> - **框架仓 `$TESTCLAW_ROOT` 不做任何代码修改**（仅允许 git pull 和 uv sync）
>
> **输入来源**：按"配置优先于命令行"规则取值（启动前信息预收集阶段已合并）：
> - `claw.env` ← **数组类型配置**（每个元素含 `type` 与对应凭据），详见 `config-schema.md`
> - `claw.product` ← `claw.product`（config.yaml）→ `--product`（命令行）
> - `claw.branch` ← `claw.branch`（config.yaml）→ `--branch`（命令行）
>
> 本步骤直接使用合并后的 `claw.env` 数组（已在上下文中）。

## 概述

遍历 `claw.env` 数组中每个环境条目，按 `type` 分流生成 `resource_pool` 条目，写入 `config/env.dev.yaml`，然后调用 `test-env-ready` 技能验证环境可用性。

## 核心原则

1. **使用预收集的环境数组** — 启动前信息预收集阶段已按"配置优先于命令行"规则合并完成 `claw.env` 数组，直接遍历处理
2. **按 type 分流生成 resource_pool** — `hci` / `scp` 走 resource-help 注册资源到本地模式；其他 type 参考其 `category/descriptor` 结构直接写入
3. **优先注册 hci，再注册 scp** — 数组中 hci 条目先于 scp 条目处理，保证 resource-help 调用顺序
4. **委托 test-env-ready 做验证** — 使用 test-env-ready 技能验证环境可用性
5. **不重复收集** — 避免重复询问用户相同的环境信息

## claw.env 数组结构

`claw.env` 为**数组类型**，每个元素结构如下：

```yaml
claw:
  env:
    - type: hci              # 产品类型（hci/scp/其他）
      ip: "192.168.1.10"      # 测试环境 IP
      username: "admin"       # 页面登录账号
      password: "******"      # 页面登录密码
      port: 443               # 页面端口（可选，默认 443）
      env_version: "V8.0"    # 产品版本号
      ssh_username: "root"    # SSH 用户名（可选，默认 root）
      ssh_password: "******"  # SSH 密码（可选）
      ssh_port: 22            # SSH 端口（可选，默认 22）
    - type: scp
      ip: "192.168.1.20"
      username: "admin"
      password: "******"
      port: 443
      env_version: "V8.0"
      ssh_username: "root"
      ssh_password: "******"
      ssh_port: 22
```

字段说明见 `config-schema.md` 的"环境凭据（数组类型）"段。

## 执行步骤

### 2.1 遍历 claw.env 数组，按 type 分流生成 resource_pool

遍历 `claw.env` 数组每个条目，按 `type` 字段分流处理，**保证 hci 条目先于 scp 条目处理**（若同时存在，先处理 hci 再处理 scp），其他 type 在 hci/scp 之后依次处理。

#### 2.1.1 type 为 hci 或 scp —— 调用 resource-help 注册资源到本地

对于 `type: hci` 或 `type: scp` 的条目：

1. **优先处理 hci**：若数组中存在 `type: hci` 条目，先调用 `resource-help` 技能（产品仓内 skill，路径在 `$PRODUCT_ROOT` 下）
2. **再处理 scp**：若数组中存在 `type: scp` 条目，hci 处理完成后调用 `resource-help` 处理 scp
3. **调用方式**：使用 `Skill("resource-help")`，指定**注册资源到本地模式**
4. **传入参数**：当前条目的完整凭据信息（ip/username/password/port/ssh_*/env_version）
5. **接收产物**：resource-help 返回该 type 对应的 `category` 与 `descriptor` 结构（已注册到本地资源池），将其**按下述覆盖规则合并数组条目配置后**，再追加到 `env.dev.yaml` 的 `resource_pool` 数组

> **resource-help 说明**：resource-help 是 `$PRODUCT_ROOT` 中的 skill，本步骤只需按上述顺序调用即可，无需关注其内部实现细节。

#### 2.1.1.1 数组条目配置覆盖规则

调用 resource-help 返回该 type 的 `category`/`descriptor`（含一组默认值）后，**以 `claw.env` 数组当前条目中显式配置的值为准**，覆盖并合并到待生成的本地配置中，遵循以下规则：

1. **值不一致时以数组为准覆盖** — 若数组条目中某配置项的值与 resource-help 生成的默认值不一致，**优先使用数组条目中的配置值**覆盖默认值
2. **额外配置项一并写入** — 若数组条目中包含 resource-help 默认结构之外的**额外配置项**，**一并合并进**待生成的本地配置中，不做丢弃
3. **数组未显式配置的项** — 保留 resource-help 生成的默认值，不因数组缺省而清空或改写
4. **合并作用于 descriptor** — 上述覆盖与补充均作用于该条目对应的 `descriptor`（`category` 若数组提供了额外/不同的 category 值，同样按本规则处理），合并完成后才追加到 `env.dev.yaml` 的 `resource_pool`

**合并逻辑示意**：

```yaml
# resource-help 生成的默认 descriptor（示意）
descriptor:
  product: {type}
  host: {default_host}
  username: {default_username}
  password: {default_password}
  port: 443
  protocol: https

# claw.env 数组条目显式配置（示意）：与默认值不一致 → 覆盖；多出的项 → 补充
descriptor:
  host: {数组 ip，覆盖默认_host}
  username: {数组 username，覆盖默认_username}
  password: {数组 password，覆盖默认_password}
  port: {数组 port，覆盖默认 443}
  ssh_username: {数组 ssh_username，默认 root}
  env_version: {数组 env_version，额外项一并写入}

# 合并后最终 descriptor
descriptor:
  product: {type}            # 数组未提供，沿用默认
  host: {数组 ip}
  username: {数组 username}
  password: {数组 password}
  port: {数组 port}
  protocol: https            # 数组未提供，沿用默认
  ssh_username: {数组 ssh_username}   # 额外项，补充
  env_version: {数组 env_version}     # 额外项，补充
```

#### 2.1.2 type 非 hci/scp —— 参考结构直接写入

对于 `type` 非 `hci`/`scp` 的条目（如 `acg`/`agentbase`/`fastgpt`/`workbot`/`scc` 等）：

1. **参考 hci 或 scp 的 category/descriptor 结构**：根据该产品 type 的实际形态，选择最接近的 hci 或 scp 模板
2. **填充产品 schema**：按该产品 env.example.yaml/resource 定义映射 ip→host、type→product，并保留当前条目显式的 role、category、descriptor 及其他资源匹配字段；显式值优先于模板默认值，禁止按固定字段白名单丢失角色。不同角色必须保留为各自条目。ip/username/password/port/ssh_*/env_version 等按同一规则填入。
3. **直接写入 env.dev.yaml**：不调用 resource-help，直接构造 `resource_pool` 条目追加到 `env.dev.yaml`

参考结构（以 hci 为例）：

```yaml
- category: RESOURCE
  descriptor:
    product: {type 值}
    role: {条目显式 role 或 descriptor.role，按产品 schema 保留}
    host: {ip}
    username: {username}
    password: {password}
    port: {port，默认 443}
    protocol: https
    ssh_username: {ssh_username，默认 root}
    ssh_password: {ssh_password，默认无}
    ssh_port: {ssh_port，默认 22}
```

若该 type 的资源形态更接近 scp（如 scp 可能包含额外的区域/存储字段），参考 scp 的 category/descriptor 结构填充。具体差异由产品仓的 `env.example.yaml` 定义，本步骤参照其结构填充。

### 2.2 写入 env.dev.yaml

将所有条目处理完成后的 `resource_pool` 数组与 `env_version`、`log` 配置写入 **`$PRODUCT_ROOT/config/env.dev.yaml`**（产品仓，从 `env.example.yaml` 复制创建或刷新已有内容）：

```yaml
env_version: "{合并后的 env_version（取数组中第一个非空值，或与 product 对应的版本号）}"

resource_pool:
  # 由 resource-help 注册到本地后，按 2.1.1.1 覆盖规则合并 claw.env 数组条目配置后追加（hci 优先，scp 次之）
  - category: {合并后的 category}
    descriptor: {合并后的 descriptor，数组显式配置覆盖默认值、额外配置项一并写入，含 product/host/username/password/port/protocol/ssh_* 等}
  # ... 其他 hci/scp 条目按顺序追加
  # 非 hci/scp type 条目（参考 hci/scp 结构直接写入）
  - category: RESOURCE
    descriptor:
      product: {type}
      host: {ip}
      username: {username}
      password: {password}
      port: {port，默认 443}
      protocol: https
      ssh_username: {ssh_username，默认 root}
      ssh_password: {ssh_password，默认无}
      ssh_port: {ssh_port，默认 22}

log:
  format: "%(asctime)s [%(process)d] %(levelname)s %(pathname)s:%(lineno)d [-] %(message)s"
  format_debug: "%(asctime)s %(levelname)s %(pathname)s:%(lineno)d [-] %(message)s"
  date_format: "%Y-%m-%d %H:%M:%S"
  level: DEBUG
  file: $PRODUCT_ROOT/report/log/testclaw_{YYYYMMDD_HHmmss}.log
  file_level: INFO
```

**注意**：
- `env.dev.yaml` 路径在 `$PRODUCT_ROOT/config/` 下（产品仓），如不存在则从 `env.example.yaml` 复制创建
- `env_version` 取数组中与 `claw.product` 同 type 条目的 `env_version`；若数组中无对应 type，取第一个非空 `env_version`
- 如果文件已存在且包含有效配置，提示用户是否覆盖
- 保留 `log` 配置部分不变
- `resource_pool` 数组顺序：**hci 条目优先** → scp 条目次之 → 其他 type 条目按数组原顺序追加

### 2.3 调用 test-env-ready 验证环境

使用 `Skill("test-env-ready")` 调用环境准备技能，让该技能验证环境可用性。

test-env-ready 技能定义在 `$TESTCLAW_ROOT/.claude/skills/test-env-ready/`（通过产品仓的 `.claude` 符号链接也可访问）。调用时工作目录应在 `$PRODUCT_ROOT`，因为 test-env-ready 需要扫描 `cases/{feature}/*.py` 用例文件。

调用时传入参数：

```
产品是 {claw.product}
用户指定模式，环境信息已写入 config/env.dev.yaml（含 resource_pool 数组）
```

test-env-ready 会：
1. 检查 env.dev.yaml 配置完整性
2. 验证环境可达性（HTTP/SSH 连接测试，针对 resource_pool 中每个条目）
3. 确认环境状态正常

### 2.4 环境就绪确认

test-env-ready 完成后确认环境状态：

- 确认 `$PRODUCT_ROOT/config/env.dev.yaml` 已正确写入（resource_pool 数组完整）
- 确认 `$PRODUCT_ROOT/.tmp_state.json` 的 env_ready 状态
- **环境就绪**：继续执行 Step 3
- **环境不可用**：提示用户检查环境信息，修正后重试

## 前置条件

在执行本步骤之前，确认以下条件已满足（由 Step 1 保证）：

- [ ] testclaw 代码仓已存在且在 master 分支
- [ ] 产品代码仓已存在且在指定分支
- [ ] 虚拟环境已安装依赖（uv sync 已完成）

## 注意事项

1. **env.dev.yaml 在产品仓下**，从 `$PRODUCT_ROOT/config/env.example.yaml` 复制创建，不修改框架仓
2. **密码等敏感信息** — 只写入 env.dev.yaml，不打印到对话日志
3. **test-env-ready 可能需要额外交互** — 如环境验证失败时需要用户提供更多信息
4. **resource-help 调用顺序固定** — hci 优先于 scp，保证资源注册顺序一致
5. **数组配置覆盖 resource-help 默认值** — 调用 resource-help 后，须按 2.1.1.1 规则用 `claw.env` 数组条目显式配置的值覆盖不一致的默认值，并补充额外配置项，不得直接采用 resource-help 返回的原始 descriptor
5. **非 hci/scp type 不调用 resource-help** — 直接参考 hci 或 scp 的 category/descriptor 结构写入配置文件
6. **claw.env 数组至少包含一个条目** — 数组为空时报错终止
