# 交付物与 md 落盘约定（场景化执行细则）

SKILL.md 场景化操作引用的执行细则：上传打包/命名/临时文件、按需求 ID 转 Markdown 落盘。固定目录的 `name` 与路径取值以 SKILL.md「交付物固定目录」表为准，本文件不重复该表。

交付物上传和下载使用主 Skill 本次解析的 `projectRoot`、`docsRoot`，传给打包脚本与 MCP 的路径均为实际绝对路径，不重新从 cwd 推导，不搜索默认目录作为替代。用户显式指定的目录优先。

## 1. 上传打包与临时文件（场景化上传，步骤 2）

- **打包源**：交付物默认来源的固定目录本身（不再挑选或创建日期子目录）。目录不存在或为空 → 提示用户把本次要上传的文件放入该固定目录，或改用用户指定的固定目录。
- **打包命令**（本 skill 内置零依赖 Node 脚本，仅 `node:fs`/`node:zlib`）：
  `node "${CLAUDE_SKILL_DIR}/scripts/zip-dir.mjs" "<固定目录>" "<临时路径>/{交付物名称}{yyyyMMdd}.zip"`
- **zip 命名**：`{交付物名称}{yyyyMMdd}.zip`（如当天上传【系统需求】→ `系统需求20260819.zip`）；`{交付物名称}` 即该交付物 `name`，`yyyyMMdd` 取打包/上传当天。
- **临时路径**：系统临时目录（`${TMPDIR}` / `%TEMP%`）或项目 `.cospowers/tmp`——避免 zip 自身落在被打包目录内。
- **编码**：脚本手写 zip 并把每个条目置 **UTF-8 文件名标志位（bit 11）**，否则 Mac/Linux 解压中文名乱码；**不要用 PowerShell `Compress-Archive`、Python `zipfile` 或系统码页（GBK）打包**。
- **打包后核对**条目名为中文原文、无乱码：
  `node "${CLAUDE_SKILL_DIR}/scripts/zip-dir.mjs" --list "<临时路径>/{交付物名称}{yyyyMMdd}.zip"`
- `CLAUDE_SKILL_DIR` 指向本 skill 目录（SKILL.md 所在目录）；该变量未定义时，直接以 SKILL.md 所在目录下的 `scripts/zip-dir.mjs` 定位脚本。
- 上传成功后删除该临时 zip（仅清理本次打包产物，不影响固定目录内文件）；上传失败保留 zip 便于排查或重试。

## 2. 转 Markdown 落盘（按需求 ID 场景）

用户需求是仓库级共享输入，不跟特性走：`docsRoot` 用 `paths.mjs -f none` 解析（固定为 `.cospowers/docs`）。`1-user-requirements` 是 user-requirements 阶段的默认产物段：若该阶段在 `stage-config.json` 的 `stages.user-requirements.outdir` 配了 outdir，取配置值拼入 `<docsRoot>/<outdir>/input`；未配则用默认 `1-user-requirements/input`。下载后的实际绝对路径原样交给 cos-master，由 cos-master 复制到特性目录留档。

- **文件命名**：`{需求类型}_{需求id}_{需求名称}.md`（需求类型取 `EPIC` / `Feature` / `Story` / `Tech` / `Task`，如 `Feature_12345_某需求.md`）。
- **保存位置**：`<docsRoot>/1-user-requirements/input`（`docsRoot` 按上句解析），目录不存在先创建；`savePath` 传固定文件路径。
- **落盘方式**：调 `download_issue_markdown(id, savePath)` 一次落盘，`savePath` 传固定文件路径 `<docsRoot>/1-user-requirements/input/{需求类型}_{需求id}_{需求名称}.md`。转换与边界由工具处理：richtext/HTML 正文自动转 Markdown、markdown/纯文本原样保存、空正文不生成文件（返回「未下载」→ 提示用户补充正文后重试，或改由 cos-master 直接接收需求原文）、文件头自动附加**需求元数据头**。入参与目录/文件名缺省规则见 mcp-tools.md「下载需求 Markdown 正文」。
- **不手工重写**：不再手工复制/拼接/转换正文，也不需要任何「重写去 JSON」脚本——工具输出天然只含元数据头 + 业务正文，不含 SOP/`sopId`/阶段 id/`entrySkill`/`flow_json`/附件下载直链/JSON 代码块等。
- **落盘后校验**：文件存在、首部含「需求 ID：{id}」元数据行（该元数据头由工具统一附加，属需求元数据，允许保留在文件内）。
- **stage-state 不落盘**：本场景不生成、不校验、不替换任何阶段状态文件（各特性的 `stage-state.json` 与遗留的 `.cospowers/stage-state.json`；其命名、`sopId`、stages 等规则均交给 cos-master，此处不重复定义）；cos-master 的立项/续跑规则见 cos-master-handoff.md「立项 / 续跑规则」。
