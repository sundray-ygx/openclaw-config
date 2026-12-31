# cospowers-qianliu-ipd

千流 IPD 需求获取与交付物上传插件（Claude Code / Codex / CoStrict 多平台）。

## 能力范围

IPD 操作由内置 `cosworkflow` MCP 服务器提供；本地脚本只负责路径解析与交付物打包。实际能力对应 cosworkflow 的 14 个工具：

**查询（只读）**
- `list_issues`：分页列出工作项清单，按类型（epic/feature/story/tech/task）、状态（todo/in_progress/done/blocked）、范围（我名下 / 按项目）过滤
- `handle_issues`：查询当前用户工作台「待我处理」事项，支持按项目、类型（`issueType` 仅 `task`，省略为需求类）与分页过滤
- `get_issue_detail`：查单个工作项详情（节点正文、上下级层级、已归档产物附件、需求绑定的 SOP `cospowersSop`）
- `list_requirement_sops`：查询需求（或其产品）可用 SOP 候选（传 id 解析产品并附当前绑定；可仅传 productId）
- `get_cospowers_template`：查询 cospowers init 模板规则库（初始化模板仓库 name/repo_url/branch/scope 与启用/默认标记，无参数）
- `download_attachment`：把工作项的产物附件下载到本地文件
- `download_issue_markdown`：按工作项 ID 把节点正文按 Markdown 下载到本地（desc_type=markdown 或正文不含 HTML 标签则原样保存；richtext/HTML 自动转 Markdown；文件开头附加需求元数据头，正文为空返回「未下载」且不生成文件；详情见 skills/cos-qianliu-ipd/references/mcp-tools.md）

**创建 / 改派 / 更新**
- `create_subissue`：在需求/用户故事/技术任务/开发任务下批量创建子任务（tech/task）
- `update_subissue`：改派已有开发任务的负责人
- `update_requirement_sop`：更新需求绑定的 SOP（PUT /api/issues/<id>，implementation_mode 缺省 ai_native，仅动 SOP 字段，不推进状态）

**状态流转**
- `transition_state`：推进工作项状态（in_progress/done/blocked/todo），目标导向沿 IPD 状态机自动接力

**产物 / 交付物**
- `upload_artifacts`：上传设计文档、PR 链接或本地文件并归档到指定工作项
- `upload_deliverable`：按「交付物名称」一步定位并上传本地文件（仅附件类型交付物，名称为固定枚举：特性总设/系统需求/实例化需求/模块设计/测试设计）
- `download_deliverable`：按「交付物名称」下载需求交付物文件到本地（name 不限固定枚举；未提交或名称不匹配**不报错**，返回「未下载」结果并提示状态或可用名称）

> 场景化约定：常用交付物（系统需求/特性总设/模块设计）的固定目录、上传打包/zip 命名与 md 落盘执行细则，见 `skills/cos-qianliu-ipd/references/conventions.md`；四类场景流程（查看我的待办 / 场景化上传 / 场景化下载 / 按需求 ID 获取需求内容并联动 cos-master）见 `skills/cos-qianliu-ipd/SKILL.md` 的「场景化操作」。cosworkflow 全部 14 个 MCP 工具的入参、返回与边界说明见同一 skill 的 `references/mcp-tools.md`；指定需求 SOP 交 cos-master 的交接细则（stage-state 由 cos-master 生成）见 `references/cos-master-handoff.md`。

**认证**：由 `cosworkflow` 自身处理（读取 csc 登录态），无需配置凭据。

> 更宽泛的 IPD 能力（创建/更新/评论需求、按关键词搜索、版本/迭代范围查询、TD 缺陷、OR 需求等）不在本插件内置 cosworkflow 的工具面内。

## 内置 MCP

交付物上传、下载使用解析后的特性文档根 `.cospowers/<feature>/docs`，遗留模式使用 `.cospowers/docs`；用户显式指定的目录优先。用户需求正文统一下载到共享 `.cospowers/docs/1-user-requirements/input/`（`1-user-requirements` 是 user-requirements 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.user-requirements.outdir` 配了 outdir，取配置值；未配则用默认 `1-user-requirements`）。不迁移或搜索旧产物，不修改 `.gitignore`。

插件根目录的 `.mcp.json` 声明了 `cosworkflow` MCP 服务器，插件启用时自动注册，无需用户手动安装或配置：

- 包版本钉定：`@costrict/cosworkflow@0.2.2`
- npm 源：`http://npm.uedc.sangfor.com.cn/`（通过 `npm_config_registry` 注入 npx）

## 目录结构

```
plugins/cospowers-qianliu-ipd/
├── .claude-plugin/plugin.json      # Claude 插件清单
├── .codex-plugin/plugin.json       # Codex 插件清单
├── .mcp.json                       # 内置 MCP 服务器声明（cosworkflow）
├── scripts/paths.mjs               # 独立解析项目根和产物根
├── skills/cos-qianliu-ipd/
│   ├── SKILL.md                          # 场景化操作流程（MCP 工具细节引用 references）
│   ├── references/mcp-tools.md           # cosworkflow MCP 工具使用参考
│   ├── references/conventions.md         # 上传打包 / md 落盘执行细则（stage-state 不落盘）
│   ├── references/cos-master-handoff.md  # 指定需求 SOP 交 cos-master（stage-state 由 cos-master 生成）
│   └── scripts/zip-dir.mjs               # 场景化上传的 zip 打包 Node 脚本
├── tests/zip-dir.test.mjs        # zip-dir 脚本单元测试
└── tests/consistency.test.mjs    # SKILL / references 工具覆盖一致性门禁
```

## 同步策略

以仓库内插件为唯一事实来源；本地 `~/.agents/skills/qianliu-ipd` 为旧版运行环境，仅作参照不回写（本地文件一律不改动）。
