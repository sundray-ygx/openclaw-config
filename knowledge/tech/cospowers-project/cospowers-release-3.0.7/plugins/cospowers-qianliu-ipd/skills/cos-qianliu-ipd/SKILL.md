---
name: cos-qianliu-ipd
description: 千流 IPD 工作项与交付物操作指南，通过插件内置的 cosworkflow MCP 完成：查询 Epic/Feature/Story/Tech/Task 清单与详情（含需求绑定的 SOP，支持更新需求 SOP）、查询工作台待办、查询 cospowers init 模板规则库、创建子任务、推进状态、改派负责人、上传/下载交付物与附件、按需求 ID 下载正文 Markdown。当用户要查 IPD 需求信息、查看工作台待办、创建任务、流转状态、更新需求 SOP、上传/下载交付物，或按需求 id 获取需求内容并联动 /cos-master（只指定需求 SOP id；stage-state 的立项/续跑由 cos-master 管理，缺失才立项、已存在续跑）时使用此 skill。
user-invocable: true
---

# 千流 IPD 场景化操作（cosworkflow MCP）

本 skill 是**场景化决策骨架**：把用户意图（「上传系统需求交付物」「下载模块设计」「查看我的待办」「按需求 id 获取内容」等）落成确定动作与多步闭环；逐工具的入参、边界与执行细则一律按需读 references，不在本文件展开。

- **引用文件**：工具用途/入参/返回/边界 → [references/mcp-tools.md](references/mcp-tools.md)；上传打包与 md 落盘执行细则 → [references/conventions.md](references/conventions.md)；cos-master 立项/续跑规则与「推进选项」交接细则 → [references/cos-master-handoff.md](references/cos-master-handoff.md)。
- **工具名**：由 cosworkflow MCP 提供，**前缀随宿主/插件而异**（如 `mcp__plugin_cospowers-qianliu-ipd_cosworkflow__list_issues`、`mcp__cosworkflow__list_issues`，末尾恒为 `<工具名>`）：调用以当前会话工具列表中**实际暴露的名称**为准。MCP 由 `.mcp.json` 自动注册，认证由 cosworkflow 自身处理（读取 csc 登录态），无需配置凭据、无需脚本。

## 工具速览（索引）

| 工具 | 一句话用途 |
| --- | --- |
| `list_issues` | 按类型/状态/范围分页列出工作项清单 |
| `handle_issues` | 查工作台「待我处理」事项（仅支持 task，或需求类） |
| `get_issue_detail` | 查单个工作项详情（正文/层级/附件直链/绑定 SOP `cospowersSop`） |
| `list_requirement_sops` | 查需求可用 SOP 候选（传 id 解析产品并附当前绑定；可仅传 productId） |
| `update_requirement_sop` | 更新需求绑定 SOP（implementation_mode 缺省 ai_native，仅动 SOP 字段） |
| `get_cospowers_template` | 查 cospowers init 模板规则库（无参数） |
| `create_subissue` | 在需求/故事/技术任务下批量创建子任务（仅 tech/task） |
| `update_subissue` | 改派已有开发任务（task）负责人 |
| `transition_state` | 推进工作项状态（in_progress / done / blocked / todo） |
| `upload_artifacts` | 上传文件/PR 链接等产物并归档评论到工作项 |
| `upload_deliverable` | 按交付物名称一步上传本地文件为「已提交」交付物（重复上传覆盖） |
| `download_deliverable` | 按交付物名称下载文件到本地（目录目标 + zip 自动解压） |
| `download_attachment` | 按附件下载直链下载附件到本地 |
| `download_issue_markdown` | 按需求 ID 把节点正文转 Markdown 下载到本地（自动附加需求元数据头） |

## 交付物固定目录（公共约定）

仅在处理交付物本地路径时解析产物根：从本 Skill 所在目录向上两级定位本插件根，运行 `node "<pluginRoot>/scripts/paths.mjs" --project-root "<当前项目根绝对路径>"`，取得 `projectRoot`、`feature`、`docsRoot`。调用方未明确项目根时，可省略 `--project-root` 从当前目录向上定位含 `.cospowers/` 的项目；首次初始化尚无 `.cospowers/` 时显式传项目根。产物目录由当前特性或遗留模式决定；命令失败时报告实际错误。查询 IPD 工作项不要求本地项目或路径解析。

交付物（下表四类）跟所属特性走：`feature` 按 `COSPOWERS_FEATURE`、特性指针 `.cospowers/.active-feature`、遗留布局的顺序确定，与流水线各阶段一致；`docsRoot` 是该特性的 `docs/`（固定为 `.cospowers/<feature>/docs`），`feature` 为 null 是遗留布局。上传或下载交付物前，先按解析结果告诉用户本次取的是哪个特性（为 null 时说明是遗留布局）和对应的 `docsRoot`，用户要换就加 `-f <feature>` 重新解析，要用遗留布局加 `-f none`。用户需求输入是仓库级共享的，不跟特性走，见场景 4。

本次上传或下载全程复用返回的绝对根，以下 `<docsRoot>` 替换为该实际值。向脚本传路径时加引号，向 MCP 传实际绝对路径，不传占位符。不迁移或搜索旧产物目录。

上传源目录与下载保存目录是**同一固定目录**（不再按日期建子目录）。`name` 与路径：

| 交付物（对象） | `name` | 固定目录（当前项目根下） |
| --- | --- | --- |
| 需求-系统需求 | `系统需求` | `<docsRoot>/2-system-requirements/output` |
| 需求-特性总设 | `特性总设` | `<docsRoot>/3-overall-design/output` |
| 任务-模块设计 | `模块设计` | `<docsRoot>/4-module-design/output` |
| 任务-特性设计 | `特性设计` | `<docsRoot>/3-feature-design/output` |

表内路径的 `N-阶段` 是各阶段的**默认产物段**：若该阶段在 `stage-config.json` 的 `stages.<stageKey>.outdir` 配了 outdir（如 `2-system-requirements` 配 `sys-req`），取配置值拼入 `<docsRoot>/<outdir>/output`；未配则用表中默认 `<N-阶段>`。上传/下载前按该规则确认实际段，不能固定用默认段。

表内路径从解析后的产物根推导；用户明确指定其他固定目录时以用户指定为准，相对目录以本次 `projectRoot` 为基准转成绝对路径。特性设计与各阶段一致为 stage-first 布局：交付物在 `output/` 下的轮数目录 `<runId>`（`YYYY-MM-DD-<特性名>-NN`）内，打包前先确认轮数目录。

## 场景化操作

### 1. 查看我的待办（按类型分组展示）

当用户说「查看我的待办」「我有哪些待办」等时：用 `list_issues(type=epic/feature/story/tech/task, statusFilter=todo, assignedToMe=true)` 查各类型名下待办，按 `EPIC / Feature / Story / Tech / Task` 五类分别输出，每类先汇总总数再列表格（字段：`需求ID`、`需求名称`、`优先级`、`状态`、`需求链接`），类内按创建时间倒序。

> 字段优先取 `list_issues` 返回值；未返回「优先级/创建时间」时用 `get_issue_detail(id)` 补全。待办即 `statusFilter=todo`。若用户意图是工作台「待我处理」（非名下范围），改用 `handle_issues`。

### 2. 场景化上传（固定目录整体打包 zip 上传）

当用户说「上传需求的【系统需求】交付物」「上传【特性总设】交付物」「上传任务的【模块设计】交付物」等时：

1. `name` 与打包源取「交付物固定目录」表中的固定目录本身（不挑选/创建日期子目录）；目录不存在或为空时，先提示用户放入本次要上传的文件（或按用户指定的固定目录处理）。特性设计的交付物在 `output/` 下的轮数目录内：先在 `<docsRoot>/3-feature-design/output/` 下与用户确认本次 run（唯一候选确认后使用，多个候选请用户选择，无 run 目录提示先执行特性设计阶段），打包源取该 run 目录整体。用户已明确指定打包目录时直接使用，不再选择 run。
2. 用 Node 脚本把固定目录整体打包并 `--list` 核对：zip 命名 `{交付物名称}{yyyyMMdd}.zip`、输出临时路径、UTF-8 编码要求与命令详见 references/conventions.md「上传打包与临时文件」。
3. 确定目标工作项 `id`（需求/任务）后，调 `upload_deliverable(id, name, <zip 路径>)` 上传到对应交付物；需一并归档说明或链接时用 `upload_artifacts`。
4. 上传成功后删除临时 zip；失败保留便于排查或重试。

### 3. 场景化下载（固定目录落盘）

当用户说「下载需求的【系统需求】交付物」「下载【特性总设】交付物」「下载任务的【模块设计】交付物」等时：

1. `name` 与保存目录取「交付物固定目录」表中的固定目录；不存在先创建（如 `mkdir -p "<固定目录>"`）。特性设计同样先与用户确认本次 run，落盘到 `<docsRoot>/3-feature-design/output/<runId>/`（不存在先创建）；本地无 run 目录时（如首次从 IPD 获取设计），请用户指定 run 名后创建再落盘。用户已明确指定保存目录时直接使用，不再选择 run。
2. 调 `download_deliverable(id, name, <固定目录>)` 直接落该固定目录（不建日期子目录），重复下载覆盖同名文件、供「场景化上传」直接打包。
3. zip 自动解压/GBK 修复/非 zip 与文件路径目标的行为由工具处理（见 references/mcp-tools.md「下载交付物」），AI 只需核对返回的解压产物清单。

### 4. 按需求 ID 获取需求内容 / 联动 cos-master（只指定 SOP，不生成 stage-state）

当用户说「根据需求 id 获取需求内容」「下载需求 `<id>` 的内容」「为需求 `<id>` 启动 cos-master」等时，把正文转 Markdown 落盘并确定需求 SOP id，**不生成 stage-state.json**（cos-master 缺失才立项、已存在续跑，细则见 references/cos-master-handoff.md「立项 / 续跑规则」）：

1. 调 `get_issue_detail(id)` 确定节点类型与名称（组成 `{需求类型}_{需求id}_{需求名称}.md` 文件名）与需求绑定的 SOP（`cospowersSop`）。**取值纪律**：所需字段只从本次返回直接摘录；返回不在上下文（被 `/clear`/压缩）就重查一次；严禁解析历史 `tool-results/call_*.json`、严禁写 Python/Shell 脚本切割解析——`cosworkflow@0.2.2` 字段全在正文区块直接给出，无尾部 JSON 需解析。
2. 正文落盘调 `download_issue_markdown(id, savePath)`：
   - 本场景属于仓库级共享用户需求输入，不跟特性走：解析产物根时加 `-f none`，取遗留 `docsRoot`（固定为 `.cospowers/docs`）；下载成功后保留实际绝对文档路径，交接给 cos-master 时原样传递，由 cos-master 复制到特性目录留档。
   - `savePath` 传固定文件路径 `<docsRoot>/1-user-requirements/input/{需求类型}_{需求id}_{需求名称}.md`，目录不存在先创建（如 `mkdir -p "<docsRoot>/1-user-requirements/input"`）。
   - 转换与边界（richtext/HTML 自动转 Markdown、markdown/纯文本原样保存、文件头自动附加元数据头、空正文返回「未下载」不生成文件）均由工具处理，细则见 references/conventions.md「转 Markdown 落盘」——不再手工复制或重写正文。
   - 正文为空时提示用户该需求正文为空：补充正文后重试，或改由 cos-master 直接接收需求原文。
3. 落盘后校验：文件存在、首部含「需求 ID：{id}」元数据行。该文件将作为交给 cos-master 的需求文档。
4. 确定本次 SOP id：详情含 `cospowersSop`（已绑定 SOP）→ 取绑定 SOP 的 `sopId`（详情「绑定 SOP」段 / `cospowersSop.flow_json.sopId`）；未绑定 → 调 `list_requirement_sops(id)` 展示产品候选并与用户确认选用哪个 SOP，用户要求绑定到 IPD 时再调 `update_requirement_sop(id, sop_id)`（是否在 IPD 侧绑定不影响传给 cos-master 的 `-sop`，仅影响平台记录）。
5. 本地**不生成、不校验、不替换**任何阶段状态文件（各特性的 `stage-state.json` 与遗留的 `.cospowers/stage-state.json`，即使此前绑过 SOP）。交接命令带 `-f <feature>`，特性标识按 references/cos-master-handoff.md「特性标识」从文件名折叠得到。cos-master 侧按该特性的状态文件：**缺失且带需求才立项、已存在即按文件内 `sopId` 只读续跑**；`-sop` 与文件内 `sopId` 不一致，或 `sopId`（`-sop`/文件引用/`default`）不在本项目 `.cospowers/stage-config.json` 的 `sops[]` 内，都会阻塞——处置为删该特性的状态文件重立项（删前确认无进行中工作；平台换绑落入此类），不动其他特性和遗留流程。细则见 references/cos-master-handoff.md「立项 / 续跑规则」。
6. 向用户汇报特性标识（`-f` 的值）、文档落盘路径与选定的 `sopId`，再按 references/cos-master-handoff.md 弹「推进选项」执行所选路径——选项 A「清理上下文后继续（推荐）」交付可复制命令（AI 不在本会话调用 cos-master）、选项 B「立即启动 cos-master」本会话经 grilling 后调用；两选项均含「该特性状态文件是否存在」「有无遗留流程在途」的分支决策与交付词，见该文件。

## 常用工作流（单工具快路径；场景化流程见上方）

- **查需求**：`list_issues(type=…, projectId=…)` 拿 `id` → `get_issue_detail(id)` 看正文与附件。
- **查工作台待办**：`handle_issues()`，可加 `issueType="task"`、`projectId` / `projectName` 过滤。
- **查模板规则库**：`get_cospowers_template()` 无参数调用。
- **建任务**：`create_subissue(parentNodeId=<story/tech id>, items=[{ kind: "task", title, description, descriptionFormat }])`；`items[]` 字段规则见 references/mcp-tools.md。
- **推进状态**：`transition_state(id, targetState)`，`notes` 可写流转说明/阻塞原因/评审意见。
- **改派**：`update_subissue(id, assignee)`。
- **查/改需求 SOP**：`list_requirement_sops(id)` 看产品候选与当前绑定 → `update_requirement_sop(id, sop_id)` 绑定（候选如 full-workflow 全量流程 / design 总设阶段 / incremental 增量开发 / micro 小微需求 / fixbug 修复TD）。
- **下载归档附件**：`get_issue_detail(id)` → 取附件 `url` → `download_attachment(url, savePath)`。
