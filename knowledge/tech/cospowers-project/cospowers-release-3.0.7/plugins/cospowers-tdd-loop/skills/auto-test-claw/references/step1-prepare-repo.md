# Step 1: 准备测试代码仓

> **执行目录**：本步骤在 `$WORKSPACE_ROOT`（或向上查找到的 workspace 根目录）下执行。
>
> **输入来源**：按"配置优先于命令行"规则取值：
> - `product` ← `claw.product`（config.yaml）→ `--product`（命令行）→ 报错终止
> - `branch` ← `claw.branch`（config.yaml）→ `--branch`（命令行）→ 报错终止
> - `workspace_root` ← `claw.workspace_root`（config.yaml）→ `--workspace-root`（命令行）→ 自动探测 → 报错终止
>
> 启动前信息预收集阶段已完成合并，本步骤直接使用合并后的 `PRODUCT`、`BRANCH`、`WORKSPACE_ROOT`（已在上下文中）。

## 概述

检测当前工作环境中是否已存在 testclaw 和产品代码仓，根据情况执行克隆或更新操作。

## 核心规则

1. **testclaw 和 testclaw-{product} 必须同级目录** — 它们是同一个 workspace 下的兄弟目录
2. **testclaw 始终使用 master 分支** — 不随产品分支变化
3. **产品仓切换到用户指定分支** — 如 develop/hci_7.0.0，从 `claw.branch` 读取
4. **先检测再决定操作** — 避免重复克隆或覆盖已有工作

## 执行步骤

### 1.1 确定 workspace 路径

按优先级确定 workspace 根目录：

1. `claw.workspace_root`（config.yaml）非空 → 直接使用该路径作为 `$WORKSPACE_ROOT`
2. `--workspace-root` 命令行参数（config.yaml 字段为空时使用）→ 直接使用
3. 两者皆空 → 自动探测：
   - 检查当前目录名称是否匹配 `ws-testclaw-*`，如果是则为 workspace 根目录
   - 检查当前目录下是否存在 `testclaw` 和 `testclaw-{product}` 子目录，如果是则为 workspace 根目录
   - 检查当前目录的**父目录**下是否存在 `testclaw` 和 `testclaw-{product}` 子目录（场景 A 和 B），如果是则父目录为 workspace 根目录
   - 检查当前目录的**上级目录**下是否存在 `ws-testclaw-*` 子目录（场景 C），在其中查找 testclaw 和产品仓
   - 检查当前目录下是否存在 `ws-testclaw-*` 子目录（场景 D），在其中查找 testclaw 和产品仓
   - 如果当前目录是 testclaw 或 testclaw-{product} 本身（场景 E），则父目录为 workspace 根目录
   - 以上都不满足时 → **报错终止**，提示用户在 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 的 `claw.workspace_root` 中填写 workspace 根目录路径

### 1.2 检测代码仓是否存在

在 workspace 根目录下检查：

| 检查项                  | 命令                                        | 期望结果           |
| ----------------------- | ------------------------------------------- | ------------------ |
| testclaw 目录是否存在   | `ls -d {workspace}/testclaw`                | 目录存在且为 git 仓库 |
| 产品仓目录是否存在     | `ls -d {workspace}/testclaw-{product}`      | 目录存在且为 git 仓库 |

#### 场景 A：两个目录都存在（已有代码仓）

进入更新流程：

```bash
# 1. testclaw 仓：切换到 master 并拉取最新（cd $TESTCLAW_ROOT）
cd {workspace}/testclaw
git checkout master
git pull origin master

# 2. 产品仓：切换到指定分支并拉取最新（cd $PRODUCT_ROOT）
cd {workspace}/testclaw-{product}
git checkout {branch}
git pull origin {branch}
```

**分支切换注意事项**：
- 如果产品仓当前不在目标分支，先 `git stash` 保存本地修改（如有），再切换分支
- 如果本地有未提交修改且 stash 失败，提示用户处理后再继续
- 如果目标分支在本地不存在但远程存在，使用 `git checkout -b {branch} origin/{branch}` 创建本地跟踪分支

#### 场景 B：任一目录不存在（需要克隆）

**克隆位置原则**：始终在协作代码仓的上级目录执行克隆命令，这样 `ws-testclaw-{product}` 会与协作代码仓同级。

例如当前协作代码仓路径为 `/config/workspace/a/`，则克隆在 `/config/workspace/` 下执行，产生 `/config/workspace/ws-testclaw-hci/` 与 `/config/workspace/a/` 同级。

```bash
# 切换到 workspace 根目录（cd $WORKSPACE_ROOT）
cd {协作代码仓的父目录}

# 使用 setup.sh 克隆
curl --header "Authorization: Bearer GITLAB_TOKEN_REMOVED_20261231" \
  "https://git.sangfor.com/api/v4/projects/vtt%2Fftd%2Ftestclaw/repository/files/setup.sh/raw?ref=master" \
  | bash -s -- clone testclaw-{product}
```

克隆完成后，产品仓默认可能不在目标分支，需要手动切换：

```bash
# 切换到产品仓（cd $PRODUCT_ROOT）
cd {workspace}/testclaw-{product}
# 先 fetch 确保远程分支信息是最新的
git fetch origin
# 创建本地跟踪分支并切换
git checkout -b {branch} origin/{branch} 2>/dev/null || git checkout {branch}
```

#### 场景 C：两个目录都不存在，且不在合适的父目录下

**报错终止**，提示用户在 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 的 `claw.workspace_root` 中填写 workspace 根目录路径，然后再次运行。

### 1.3 安装依赖

无论克隆还是更新，都需要确保依赖已安装。参考产品仓 `README.md` 中的快速开始流程和 `setup.sh` 的 `install_deps()` 逻辑，执行以下检查和安装：

**前置检查**：确认 `uv` 已安装。

```bash
command -v uv || echo "uv_not_found"
```

如果 uv 未安装，提示用户安装后继续。

**依赖安装步骤**（两个仓库都需要）：

```bash
# 1. 产品仓依赖安装（cd $PRODUCT_ROOT）
cd {workspace}/testclaw-{product} && uv sync

# 2. testclaw 框架仓依赖安装（cd $TESTCLAW_ROOT）
cd {workspace}/testclaw && uv sync
```

**判断是否需要执行 uv sync**：

| 条件                                        | 操作         |
| ------------------------------------------- | ------------ |
| `.venv/bin/python` 不存在                   | 必须执行 uv sync |
| `.venv` 存在但 `pyproject.toml` 有更新     | 执行 uv sync 更新依赖 |
| `.venv` 存在且依赖无变化                    | 跳过，节省时间 |

检测命令：

```bash
# 检查产品仓 venv 是否存在（$PRODUCT_ROOT/.venv）
ls {workspace}/testclaw-{product}/.venv/bin/python 2>/dev/null || echo "venv_not_found"

# 检查 testclaw venv 是否存在（$TESTCLAW_ROOT/.venv）
ls {workspace}/testclaw/.venv/bin/python 2>/dev/null || echo "venv_not_found"
```

**GitHub 镜像配置**（setup.sh 会自动配置，已有仓库可能未配置）：

```bash
git config --global url."https://mirrors.sangfor.com/github//".insteadOf "https://github.com/"
```

### 1.4 验证代码仓状态

依赖安装完成后，验证以下内容：

```bash
# 1. 确认 testclaw 在 master 分支（cd $TESTCLAW_ROOT）
cd {workspace}/testclaw && git rev-parse --abbrev-ref HEAD
# 期望输出: master

# 2. 确认产品仓在目标分支（cd $PRODUCT_ROOT）
cd {workspace}/testclaw-{product} && git rev-parse --abbrev-ref HEAD
# 期望输出: {branch}

# 3. 确认产品仓虚拟环境可用（cd $PRODUCT_ROOT）
cd {workspace}/testclaw-{product} && .venv/bin/python -c "import testclaw" 2>/dev/null || echo "import_failed"
```

如果 import 失败，重新执行 `uv sync`。

### 1.5 记录路径信息

将以下路径信息记录下来，后续步骤需要使用：

| 变量           | 值                                   | 说明                       |
| -------------- | ------------------------------------ | -------------------------- |
| WORKSPACE_ROOT | workspace 根目录的绝对路径           | testclaw 与产品仓的父目录 |
| TESTCLAW_ROOT  | `{WORKSPACE_ROOT}/testclaw`          | 框架仓，不做任何代码修改（仅允许 git pull 和 uv sync） |
| PRODUCT_ROOT   | `{WORKSPACE_ROOT}/testclaw-{product}`| 产品仓，用例代码所在      |
| COOP_ROOT      | 当前协作代码仓的绝对路径             | auto-test-claw 技能定义所在      |
| PRODUCT        | `claw.product`（配置优先）或 `--product` |                |
| BRANCH         | `claw.branch`（配置优先）或 `--branch` |                  |

## 错误处理

| 错误                     | 处理方式                                       |
| ------------------------ | ---------------------------------------------- |
| git pull 失败            | 检查网络连接，提示用户手动处理冲突             |
| 分支切换失败             | 检查分支名是否正确，列出可用分支供用户选择     |
| 克隆失败                 | 检查网络和认证信息，提示用户确认仓库是否存在   |
| uv 未安装                | 提示用户安装 uv（`curl -LsSf https://astral.sh/uv/install.sh | sh`）|
| uv sync 失败             | 检查 Python 版本（需要 >=3.10）和网络，提示用户安装缺失依赖 |
| import testclaw 失败     | 重新执行 uv sync，确认 pyproject.toml 中 testclaw 路径正确 |
