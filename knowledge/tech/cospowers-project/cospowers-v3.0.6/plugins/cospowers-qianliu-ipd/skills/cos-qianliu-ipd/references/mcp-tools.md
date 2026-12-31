# cosworkflow MCP 工具使用参考

本文件是 `cos-qianliu-ipd` skill 的 **MCP 工具使用手册**：`cosworkflow` 全部工具（共 14 个）的用途、入参、返回要点与边界说明。SKILL.md 只保留场景化流程，执行具体工具调用前若不确定参数或语义，先读本文件对应小节。

- **注册与命名空间**：MCP 由插件 `.mcp.json` 自动注册、认证由 cosworkflow 自身处理（读取 csc 登录态），**无需配置凭据、无需脚本**；工具名**前缀随宿主/插件而异**（末尾恒为 `<工具名>`），调用以当前会话工具列表中**实际暴露的名称**为准（详述见 SKILL.md 顶部「工具名」段）。
- **职责边界**：全部工具只做各自职责（查询/创建/改派/流转/上传/下载），不改动工作项正文内容；各节尾句给出该工具的只读或写属性与边界，冲突时以节尾句为准。

## 一、查询类

### 1. 列出工作项 —— `list_issues`

按类型/状态/范围分页查询需求清单。参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `type` | 是 | 工作项类型：`epic` / `feature` / `story` / `tech` / `task` |
| `statusFilter` | 否 | 状态过滤：`todo` / `in_progress` / `done` / `blocked` |
| `assignedToMe` | 否 | `true` 时只查当前用户名下 |
| `projectId` / `projectName` | 否 | 按项目过滤；同传时优先 `projectId` |
| `limit` | 否 | 每页条数，默认 50，范围 1~200 |
| `cursor` | 否 | 分页游标（页码） |

返回扁平列表，每项含工作项 `id`、标题、状态、负责人、归属、父链、详情链接。该工具仅用于查询，不推进状态、不创建任务、不修改数据。

### 2. 查询工作台待办 —— `handle_issues`

查询当前用户工作台「待我处理」的事项（服务端按当前登录用户返回待处理事项），支持按项目、类型过滤与分页。参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `issueType` | 否 | 类型过滤：仅支持 `task`（开发任务）；省略则查需求类（epic/feature/story/tech）待办 |
| `projectId` / `projectName` | 否 | 按项目过滤；同传时优先 `projectId` |
| `limit` | 否 | 每页条数，默认 30，范围 1~200 |
| `cursor` | 否 | 分页游标（页码） |

返回当前用户工作台待办清单。该工具仅用于查询，不推进状态、不创建任务、不修改数据。

> 与 `list_issues`（名下/项目范围查询）语义不同：`handle_issues` 查的是工作台「待我处理」集合；`list_issues` 查的是名下/项目范围内按条件过滤的清单。用户意图是「工作台待我处理」用本工具，是「我名下的需求清单/待办」用 `list_issues`。

### 3. 查单个工作项详情 —— `get_issue_detail`

参数 `id`（工作项 ID，取自 `list_issues` 结果）。返回节点正文、层级上下级、已归档的产物附件（含附件下载直链，供下方「下载附件」使用），以及**需求绑定的 SOP 记录 `cospowersSop`**（仅当该需求绑定了 SOP 时返回）：

- `cospowersSop.name`：SOP 名称。
- `cospowersSop.flow_json`：SOP 流程 JSON，含 `sopId`（SOP 流程 id）、`from`（来源）、`version`（流程版本）、`stages`（阶段集合，键为阶段 id，每项含 `entrySkill` 入口能力与 `status` 状态）。

未绑定 SOP 时 `cospowersSop` 不返回。该字段是 SKILL.md「按需求 ID 获取需求内容 / 联动 cos-master」场景取需求 `sopId`（作为交给 cos-master 的 `-sop` 传参）的依据；本插件不落盘 stage-state.json（其立项/续跑规则见 cos-master-handoff.md「立项 / 续跑规则」）。该工具仅用于查询，不推进状态、不创建任务、不修改数据。

### 4. 查询 cospowers init 模板规则库 —— `get_cospowers_template`

无参数（只接受空对象）。返回 cospowers init 模板规则库配置：初始化模板仓库（`name` / `repoUrl` / `branch` / `scope` 等）及启用/默认标记与备注，供 cospowers init 按模板初始化项目。返回末尾附可保存的结构化 JSON。该工具仅用于查询，不修改任何数据。

### 5. 查询需求可用 SOP —— `list_requirement_sops`

查询某需求（或其所属产品）当前可用的 SOP 模板候选（如 `full-workflow` 全量流程 / `design` 总设阶段 / `incremental` 增量开发 / `micro` 小微需求 / `fixbug` 修复TD 等），数据来自产品级接口（`GET /api/products/<id>/cospowers_sops`）。参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 否 | 需求（工作项）ID；传了会解析其所属产品，返回末尾附「当前绑定」的 SOP；与 `productId` 至少其一 |
| `productId` | 否 | 产品 ID；传入则跳过需求详情查询，直接返回该产品的 SOP 候选 |

传 `id` 时返回首行为「需求 `<id>`（标题）可用 SOP 候选」，随后逐行候选（`- full-workflow（全量流程）` 格式），再附「当前绑定」段（`SOP 名称` / `sopId`）；未绑定 SOP 的需求无「当前绑定」段。仅传 `productId` 则首行为「产品 `<id>` 可用 SOP 候选」。该工具仅用于查询，不修改任何数据；候选 `id` 供 `update_requirement_sop` 的 `sop_id` 使用。

## 二、创建 / 改派 / 更新类

### 1. 批量创建子任务 —— `create_subissue`

在指定需求/用户故事/技术任务/开发任务下批量创建子任务（仅 `tech` / `task`，不创建 epic/feature/story）。参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `parentNodeId` | 是 | 父工作项 ID（task 挂 story/tech，tech 挂 feature/story，层级合法性由 IPD 服务端裁决） |
| `items` | 是 | 待创建项数组，每项见下 |
| `sprintId` | 否 | 迭代 ID；不传则尝试从父节点继承 |

`items[]` 每项：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `kind` | 是 | `tech` / `task`（不接受 epic/feature/story） |
| `title` | 是 | 标题（默认按「父节点 + 标题」去重，已存在同名则跳过） |
| `description` | 否 | 正文 |
| `descriptionFormat` | 否 | `plain`（默认）/ `markdown`；**必须放在 `items[]` 每个子对象内**，放顶层会使整个调用被拒 |
| `assignee` | 否 | 负责人 ID/工号/姓名；不传默认当前用户 |

该工具仅新增子任务，不推进状态、不修改正文。

### 2. 改派负责人 —— `update_subissue`

改派已有开发任务（仅 `task`）的负责人，不创建任务、不推进状态、不修改正文。参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | task 工作项 ID |
| `assignee` | 是 | 新负责人 ID/工号/姓名 |
| `reason` | 否 | 改派原因（当前仅用于返回说明，不写入评论） |

### 3. 更新需求 SOP —— `update_requirement_sop`

更新需求绑定的 SOP（实施模式 + 模板），底层为 `PUT /api/issues/<id>`，请求体 `{implementation_mode, sop_id}`。提交前先校验 `sop_id` 在该需求所属产品的候选列表内（不在则报错并列出可用候选）。参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 需求（工作项）ID |
| `sop_id` | 是 | 目标 SOP id（如 `full-workflow`）；须在产品候选内，候选先用 `list_requirement_sops` 确认 |
| `implementation_mode` | 否 | 实施模式，缺省 `ai_native`，随 `sop_id` 一并提交 |
| `productId` | 否 | 产品 ID；缺省从需求详情解析，用于校验候选 |

返回「更新结果」段（类型 / 实施模式 / 原 SOP / 新 SOP）与详情链接。该工具只更新 SOP 字段，不推进状态、不创建任务、不修改正文。

## 三、状态流转 —— `transition_state`

推进工作项到目标状态。目标导向自动接力：当前态不能一步到位时，会沿 IPD 状态机多跳走通；遇 IPD 前置钩子（缺子任务/计划时间/子项未完成）则停在卡点并报因。参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 工作项 ID |
| `targetState` | 是 | `in_progress` / `done` / `blocked` / `todo` |
| `notes` | 否 | 流转说明、阻塞原因或评审意见 |

> 注意：`blocked` 对全部类型不可达（无对应流转）；`todo` 为切回待办。

## 四、上传类

### 1. 上传产物/附件 —— `upload_artifacts`

把设计文档、PR 链接、本地文件归档到指定工作项。参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 归档目标工作项 ID |
| `comment` | 是 | 归档评论内容 |
| `files` | 否 | 本地文件列表：`[{ path, name?, description? }]` |
| `links` | 否 | 外部链接列表：`[{ url, title?, description? }]`（如 PR 链接） |

`files` 与 `links` 至少传其一。允许重复提交，不做去重或版本校验；只写产物与评论，不推进状态、不创建新任务、不更新节点正文。

### 2. 按交付物名称一步上传 —— `upload_deliverable`

把一个本地文件上传为指定需求下、指定名称的交付物（仅附件类型交付物）。参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 需求（工作项）ID |
| `name` | 是 | 交付物名称，固定枚举：`特性总设` / `系统需求` / `实例化需求` / `模块设计` / `测试设计` |
| `file_path` | 是 | 本地待上传文件路径 |
| `file_name` | 否 | 上传后的展示文件名，缺省用 `file_path` 的文件名 |

上传后该交付物状态变为「已提交」，重复上传为覆盖。

## 五、下载类

### 1. 按名称下载需求交付物 —— `download_deliverable`

把指定需求下、指定名称的交付物文件下载到本地。工具先查询该需求的交付物实例列表（`GET /api/ipd/requirement_deliverable/issue/<id>`），按 `name` 精确定位交付物实例，取其文件下载直链后拉取字节写入本地 `savePath`。参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 需求（工作项）ID |
| `name` | 是 | 交付物名称，按名称精确定位；**不限固定枚举**（如 特性总设 / 系统需求 / 测试用例评审报告 等） |
| `savePath` | 是 | 本地保存目标：传目录则按交付物文件名推断存入，传文件路径则按该路径写入 |

> 注意：未提交文件（`state=not_submitted`）的交付物或名称不匹配时，工具**不报错**，返回「未下载」结果并提示状态或列出当前可用交付物名称——批量拉取交付物时对未提交项直接跳过即可。只读交付物并写本地文件，不修改工作项数据、不推进状态。
>
> 自动解压：`savePath` 为目录且下载内容为 zip 时，工具自动解压到该目录（zip 内中文文件名乱码已由工具按 GBK 修复），解压成功后自动删除原始 zip；解压失败保留 zip 并在返回中说明原因。非 zip 交付物保持原样；`savePath` 为具体文件路径时按原样写入，不解压、不删除。

### 2. 下载附件到本地 —— `download_attachment`

参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `url` | 是 | 附件下载直链（来自 `get_issue_detail` 返回的附件链接） |
| `savePath` | 是 | 本地保存目标：传目录则按附件文件名推断存入，传文件路径则按该路径写入 |

附件直链获取：先用 `get_issue_detail(id)` 拿到该工作项已归档产物的附件列表，从其中取附件下载直链（`url`）。

### 3. 下载需求 Markdown 正文 —— `download_issue_markdown`

按工作项 `id` 获取详情并把节点正文（`desc`）按 Markdown 保存到本地，供「按需求 ID 获取需求内容」场景作交给 cos-master 的需求文档；文件开头自动附加需求元数据头。参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 工作项（需求/用户故事/技术任务/开发任务）ID，取自 `list_issues` / `get_issue_detail` |
| `savePath` | 是 | 本地保存目标：是已存在目录或以路径分隔符结尾 → 文件名默认 `<id>-<清洗后的标题>.md`；否则视为明确的文件路径直接写入 |

正文处理规则：

- `desc_type=markdown` 或正文不含 HTML 标签（未标注/纯文本）→ **原样保存**；
- richtext/HTML 正文（含 HTML 标签）→ 自动 HTML→Markdown 转换后保存（**表格保留为原生 HTML**留在文件内）；
- 空/纯空白正文 → 返回「未下载」，**不生成文件**。

文件开头自动附加**需求元数据头**（这几行与工具实际输出一致）：

```
需求来源：千流 IPD（<ipd_project.name，无则省略括号>）
> - 需求 ID：<id>
> - 类型：<issue_category.name …>
> - 状态：<status.name>
> - 优先级：<custom_fields.priority>
> - 负责人：<assigner.display_name …>
> - 版本：<plan_version_v2.name> · 迭代：<sprint.name> · 团队：<version.id> · 产品：<product.id>（缺失段显示 —）
> - 详情链接：https://ipd.atrust.sangfor.com/ipd/product/<productId>/issue/<id>
```

返回为多行中文结果文本（例如首行给出保存位置，随后为文件头部若干行需求元数据头示例，空正文时为「未下载」提示），直接向用户转述即可，无需二次加工。该工具只读 IPD（仅拉取详情）并写本地文件，不推进状态、不创建任务、不修改任何 IPD 数据。
