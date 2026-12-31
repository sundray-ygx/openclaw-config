# GitLab MR 流程

仅在当前分支已经 Push，且用户明确确认创建 MR 后执行。全部 Shell 命令在同一会话中完成；不得输出变量 `GITLAB_TOKEN`，不得启用命令跟踪。

## 1. 解析远端项目

读取：

```sh
PROJECT_ROOT=$(git rev-parse --show-toplevel)
REMOTE_URL=$(git remote get-url origin)
SOURCE_BRANCH=$(git branch --show-current)
```

支持以下 URL：

- `git@<host>:<group>/<repo>.git`
- `http(s)://<host>/<group>/<repo>.git`

从 remote 中动态提取：

- `GITLAB_HOST`：GitLab 域名；
- `PROJECT_PATH`：去掉开头 `/` 和结尾 `.git` 的 `<group>/<repo>`；
- `GITLAB_BASE_URL`：HTTP remote 沿用其 scheme 与 host；SSH remote 使用 `http://<host>`；
- `PROJECT_PATH_ENCODED`：对 `PROJECT_PATH` 做完整 URL 编码。

远端无法可靠解析、当前分支为空或不是 GitLab 项目时停止，不猜测服务地址。通过以下命令确认远端同名分支的提交与当前 `HEAD` 完全一致：

```sh
LOCAL_HEAD=$(git rev-parse HEAD)
REMOTE_HEAD=$(git ls-remote --heads origin "refs/heads/$SOURCE_BRANCH" | awk 'NR == 1 {print $1}')
```

`REMOTE_HEAD` 为空表示当前分支尚未 Push；两者不一致表示本地仍有未推送提交。任一情况都停止创建 MR，返回 Push 步骤；不得为旧远端提交创建 MR。

## 2. 获取 Token

只读取项目根 `.cospowers/cospowers.config.json` 的 `env.GITLAB_TOKEN` 和 `env.GITLAB_TOKEN_PATH`。在同一 Shell 会话中执行以下逻辑，把结果保存在变量中，不把 Token 返回给 Agent：

```sh
GITLAB_TOKEN=$(node -e '
const fs = require("fs");
const path = require("path");
const projectRoot = process.argv[1];
const configPath = path.join(projectRoot, ".cospowers", "cospowers.config.json");
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
let token = String(config.env?.GITLAB_TOKEN ?? "").trim();
if (!token) {
  let tokenPath = String(config.env?.GITLAB_TOKEN_PATH ?? "").trim();
  if (tokenPath) {
    if (!path.isAbsolute(tokenPath)) tokenPath = path.resolve(projectRoot, tokenPath);
    const data = JSON.parse(fs.readFileSync(tokenPath, "utf8"));
    token = String(data.token ?? data.gitlab?.token ?? "").trim();
  }
}
process.stdout.write(token);
' "$PROJECT_ROOT")
```

`GITLAB_TOKEN` 为空时停止，并提示用户填写项目配置。不得从系统环境变量、用户目录或其他插件配置回退读取；不得把 Token 写入命令输出、日志、MR 描述或阶段文件。

## 3. 查询项目与目标分支

使用项目路径调用 GitLab Projects API：

```sh
PROJECT_JSON=$(curl --silent --show-error --fail \
  --header "PRIVATE-TOKEN: $GITLAB_TOKEN" \
  "$GITLAB_BASE_URL/api/v4/projects/$PROJECT_PATH_ENCODED")
```

用户明确指定目标分支时优先使用；否则从 `PROJECT_JSON.default_branch` 读取。目标分支为空时停止，不从本地分支名猜测。

## 4. 生成 MR 标题与描述

按当前分支前缀选择仓库模板：

| 分支前缀 | 模板 |
|---|---|
| `feature*` | `.gitlab/merge_request_templates/feature.md` |
| `bug*` / `fix*` | `.gitlab/merge_request_templates/bug.md` |
| 其他 | `.gitlab/merge_request_templates/default.md` |

模板不存在时，根据目标分支到当前 HEAD 的 commit 和 diff 生成描述，包含问题描述、改动思路、实际影响、BUG ID 和 Checklist。单个 commit 可以复用其正文；多个 commit 必须汇总，不能只复制最后一条。

MR 标题使用最新 commit subject；subject 没有 AI 标签时补 `[AI-COMMIT]`。

## 5. 查询已有 MR

创建前先查询当前 source branch 的 opened MR：

```sh
EXISTING_MR_JSON=$(curl --silent --show-error --fail --get \
  --header "PRIVATE-TOKEN: $GITLAB_TOKEN" \
  --data-urlencode "state=opened" \
  --data-urlencode "source_branch=$SOURCE_BRANCH" \
  --data-urlencode "target_branch=$TARGET_BRANCH" \
  "$GITLAB_BASE_URL/api/v4/projects/$PROJECT_PATH_ENCODED/merge_requests")
```

存在同时匹配 source branch 和 target branch 的结果时不重复创建，只返回第一条匹配项的 `iid`、`web_url`、`title`、`source_branch` 和 `target_branch`。

## 6. 创建 MR

不存在 opened MR 时，把经过 JSON 转义的 `source_branch`、`target_branch`、`title`、`description` 和 `remove_source_branch: true` 写入仓库外的临时 JSON 文件，然后执行：

```sh
MR_RESULT=$(curl --silent --show-error --fail \
  --request POST \
  --header "PRIVATE-TOKEN: $GITLAB_TOKEN" \
  --header "Content-Type: application/json" \
  --data-binary "@$MR_PAYLOAD_FILE" \
  "$GITLAB_BASE_URL/api/v4/projects/$PROJECT_PATH_ENCODED/merge_requests")
```

请求结束后立即删除临时 payload。只从 `MR_RESULT` 返回 `iid`、`web_url`、`title`、`source_branch` 和 `target_branch`：

- 创建成功：返回上述字段；
- GitLab 报告 MR 已存在：重新执行步骤 5 并返回已有 MR；
- 鉴权、权限、网络、JSON 或 API 失败：保留不含 Token 的关键错误并停止，不重复创建、不改写 Git 历史。
