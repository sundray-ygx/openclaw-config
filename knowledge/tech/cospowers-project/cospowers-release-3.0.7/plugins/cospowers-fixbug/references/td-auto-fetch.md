# TD Auto-Fetch（千流网关 TD 自动拉取）

> **编号说明**：本文件的 `Step 0` / `0.x` 是 TD 拉取的内部子步骤编号，对应 `cos-bug-triage` 的 **Step 1（触发与 TD 拉取）**；文中提到的"Step 1 知识 Hub 预检索"对应 SKILL.md 的 **Step 3**。

**触发条件**：用户输入含"TD"二字，或分析 bug / 排障语义触发词（详见 `cos-bug-triage` SKILL.md Step 1 触发条件）。

**不触发**：用户直接描述 bug 现象——跳过本步骤，直接进入知识 Hub 预检索（SKILL.md Step 3）。

## 0.1 千流网关认证

通过千流网关统一认证，一个 token 访问深圳 TD 和长沙 CSTD。配置文件：`~/.qianliu/config.json`（Windows: `%USERPROFILE%\.qianliu\config.json`），结构 `{"qianliu-gateway":{"token":"<your-token>"}}`。

**配置检查与自动写入严格顺序**：

1. 检查 `~/.qianliu/config.json` 是否存在且含 `qianliu-gateway.token`。已存在且 token 有效 → 直接跳到 0.2 调用查询。
2. 文件不存在或缺 token → 按以下顺序：
   - **Step 1 先复制 token**：用户访问 https://ainative.sangfor.com/admin → 登录 → 右上角系统设置 → 个人设置 → 查看并复制个人千流网关 token
   - **Step 2 再申请权限**：访问 https://itsm.atrust.sangfor.com/#/ticket/create?service_id=543 申请权限，开放平台选**深圳TD**，权限类别选**SZTD**
   - > 先复制 token 再申请权限：个人 token 在 ainative 后台生成后即可查看复制，不需要先通过 ITSM 申请；先申请权限再复制 token 会产生不必要的等待
   - **Step 3 用户提供 token 后自动写入配置**：
     - 文件不存在：`mkdir -p ~/.qianliu && cat > ~/.qianliu/config.json << 'EOF' {"qianliu-gateway":{"token":"<token>"}} EOF`
     - 文件已存在但缺字段：**用 node 脚本合并字段，禁止用 `cat`/`Read` 打印完整配置**（该文件可能含其他服务 tp/ipd 等的明文 token）：
       ```bash
       node -e "
         const fs=require('fs'), path=require('path'), os=require('os');
         const cfgPath=path.join(os.homedir(),'.qianliu','config.json');
         const cfg=JSON.parse(fs.readFileSync(cfgPath,'utf8'));
         cfg['qianliu-gateway']={token:'<用户token>'};
         fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
         console.log('config merged: qianliu-gateway.token set');
       "
       ```
     - 输出仅确认操作完成，不暴露任何 token 字段值
3. 配置完成后无需重复提供

## 0.2 调用查询

**调用前预校验**：TD 编号格式应为 `TD\d{13}` 或 `\d{13}`（13 位数字，可选 `TD` 前缀）。不匹配（如 `abcd`、`TD123`）直接走 0.6 "TD 编号无效"分支，不传给脚本——脚本层不做格式校验，无效输入会向网关发送请求并返回 404。

**路径解析**：产物根由解析器统一提供。进入阶段前先解析一次，取得 `projectRoot` 与 `fixbugRoot`（= `<docsRoot基座>/docs/fixbug`，`docsRoot` 基座默认 `.cospowers`，可配 `paths.docsRoot`）：

```bash
node "{本插件根}/scripts/paths.mjs"
# → {"projectRoot":"<绝对路径>","docsRoot":"<绝对路径>","fixbugRoot":"<projectRoot>/<docsRoot>/fixbug"}
```

- TD 驱动的 stageRoot = `{fixbugRoot}/{TD号}`；非 TD 驱动 = `{fixbugRoot}/_reports`
- 命令非零退出（找不到含 `.cospowers/` 的项目根）时报告实际错误并停止，不自行向上查找或改拼路径
- 本次 SOP 全程复用该结果，不重新解析

**目录创建**：`{fixbugRoot}/{TD号}/`、`{fixbugRoot}/_reports/` 首次使用时 AI 自动 `mkdir -p` 创建；其下的 `output/`（正式产物）与 `internal/`（过程文件）两层同样自动创建，无需用户手动建目录。**TD 附件与图片下载到 `{fixbugRoot}/{TD号}/internal/`**（过程材料，与 `_image_index/`、`image_evidence_N.md` 同层），不落在 stageRoot 根、也不进 `output/`。

```bash
# 深圳 TD（默认），图片和附件下载到 {fixbugRoot}/{TD号}/internal/ 目录（过程材料）
node {本插件根}/scripts/get.js {TD号码} --output-dir {fixbugRoot}/{TD号}/internal

# 长沙 CSTD（下载目录同为 internal/，先 mkdir -p 确保存在）
node -e "const path = require('path'); const api = require(path.join('{本插件根}/scripts/td_api')).createApi('cstd'); (async () => { const raw = await api.getByKey('{TD号}'); const defect = api.formatDefect(raw); const imgResult = await api.downloadImagesToLocal(defect.desc, '{fixbugRoot}/{TD号}/internal'); defect.desc = imgResult.desc; defect.image_count = imgResult.imageCount; const attResult = await api.downloadAttachmentsToLocal(defect.attachments, '{fixbugRoot}/{TD号}/internal'); defect.attachment_count = attResult.downloaded; console.log(JSON.stringify(defect, null, 2)); })()"
```

- `{本插件根}` 即 cospowers-fixbug 插件根（Claude Code 下可用 `${CLAUDE_PLUGIN_ROOT}`），共享的 `references/` 与 `scripts/` 位于其下，AI 执行时用实际路径替换
- `{fixbugRoot}` 为上面 `paths.mjs` 解析出的绝对路径，AI 执行时用实际值替换
- TD 号码去除 `TD` 前缀只保留数字部分
- 深圳/长沙 TD 统一通过千流网关认证，无需分别提供 token

## 0.3 处理响应数据

脚本返回 JSON，含：`summary`（TD 标题）、`desc`（HTML 描述，**图片 URL 已替换为相对下载目录的路径**如 `src="./image_1.png"`）、`attachments`（附件列表）、`image_count`/`attachment_count`（已下载数量）、`status`/`severity`/`assigner`/`key`/`url` 等常规字段。

**处理步骤**：
1. HTML → Markdown 转换：`<img src="./image_N.png">` → `![](./image_N.png)`；因 `td-info.md` 写入 `output/` 而图片在 `internal/`，**转换时须把引用改写为相对 `td-info.md` 的路径** `![](../internal/image_N.png)`（附件同理 `../internal/attachment_N.<ext>`）
2. 图片/附件已下载到 `internal/`，**解析能力由根因调查的探测决定**（见 `references/image-evidence-protocol.md` 第 8 项）：模型支持视觉则直接读图，否则委托已安装的图片解析 skill（如 `pic-to-code`），都没有才降级留档。此步不解析，只记录已下载及路径；**图片可解析性/降级归因一律由根因调查（evidence 叶子）统一产出，本步不得自行下"skill 不可用/Unknown skill"之类结论**
3. 将拉取结果保存到 `{fixbugRoot}/{TD号}/output/td-info.md`

### 产物清单（AI 执行 Step 0 后应看到的文件）

`scripts/get.js` 成功执行后，产物分布如下（`td-info.md` 在 `output/`，图片/附件在 `internal/`）：

| 文件名 | 位置 | 来源 | 用途 | 下一步动作 |
|--------|------|------|------|-----------|
| `td-info.md` | `output/` | 主 agent 在 0.3 步骤写入（基于脚本返回 JSON + HTML→MD 转换） | TD 标题/环境/步骤/期望/实际/附件清单/5W1H 预填 | 直接用于根因调查 5W1H 收集 |
| `attachment_N.<ext>` | `internal/` | 脚本下载 | TD 附件原始文件（zip/dmp/png 等） | zip/7z 解压、dmp 用项目调试工具解析崩溃栈、png 交根因调查探测后解析 |
| `image_N.png` | `internal/` | 脚本下载 | TD 描述中的截图 | 交根因调查探测后解析（视觉/已装 skill/降级留档） |

**AI 执行规则**：
- 看到 `td-info.md` 存在即知 Step 0 拉取成功（脚本返回 JSON + 主 agent 已完成 0.3 处理），无需重跑
- **若仅看到 `attachment_N.*` / `image_N.*` 而无 `td-info.md`**：说明 `scripts/get.js` 已成功执行但主 agent 尚未完成 0.3 处理——应继续完成 0.3（HTML → Markdown 转换 + 写入 `td-info.md`），而非重跑脚本
- `attachment_N.zip` / `.7z` 即需解压（`unzip -o attachment_N.zip -d attachment_N_files`）
- `attachment_N.dmp` 交由项目自带的调试/符号工具链解析（插件不内置具体工具）
- `image_N.png` 不要尝试 Read——仅记录"TD 含 N 张截图"到 td-info.md 的"附件清单"
- 附件名是 `attachment_N.<ext>`（N 为序号），不是 TD 标题里的中文名——AI 不应期望文件名为 TD 描述中的原始附件名

## 0.4 映射到根因调查的 5W1H 信息

从 TD 数据自动填充根因调查的 5W1H 维度：

| 根因调查维度 | 自动填充来源 | 填充失败时 |
|--------------|-------------|-----------|
| **What（错误现象）** | `summary` + `desc` 中的报错信息 | 人工补充 |
| **When（时间线）** | `created_at` / `updated_at` 字段 | 人工补充 |
| **Where（涉及模块）** | 从 `desc` + `summary` 提取关键词 | 标记"不确定" |
| **Who（影响范围）** | `severity` / `priority` + 描述中的影响说明 | 人工补充 |
| **Why（最近变更）** | 描述中提及的相关变更（如有） | 走根因调查第 5 步 `git log` 补查 |
| **How（复现步骤）** | `desc` 中的操作步骤描述 | 人工补充 |

**关键**：TD 描述中的模块名、接口名、错误码直接作为 Step 1 知识 Hub 预检索的输入信号——这比用户手工描述更精确，因为 TD 系统记录了标准化的模块标识。

**映射完成后，进入 Step 1 知识 Hub 预检索，再进入根因调查验证填充结果。** Step 0 的自动填充相当于"预填写"——根因调查仍需检查 5W1H 是否充分，缺失项走常规补问流程。区别是：Step 0 已填充的信息通常比用户手工描述更完整，补问次数更少。

## 0.5 中途补充 TD 号的模式切换

若用户在调查阶段补充 TD 编号（例如"其实这是 TD202607xxxxxxx，请拉一下"或"这个 bug 编号是 202607xxxxxxx"）：

1. 重新执行 Step 0.2-0.4 拉取 TD 数据并预填 5W1H
2. **不覆盖**用户已人工补充的维度——只填充原本为空或"不确定"的维度
3. 模式切换为 **TD 驱动**，后续修复与闭环阶段按 TD 驱动模式执行（产物写入 `{fixbugRoot}/{TD号}/`）
4. 若用户在变更确认之后补 TD 号，仅影响 TD 闭环四项和产物归档路径——已完成的调查不重做

## 0.6 错误处理

**判定优先级**：当错误同时匹配多个分类时，按以下优先级处理：
1. **配置类错误优先**（"配置文件不存在"/"认证失败"）——先走 0.1 配置流程，引导用户补 token / 申请权限
2. **其他脚本失败次之**（"TD 编号无效"/"TD 不存在"/"网络错误"/"脚本执行失败"）——走 Step 1 降级，进入常规人工描述流程

例：`td_api.js` 模块加载崩溃（配置文件 ENOENT）会同时匹配"配置文件不存在"和"脚本执行失败"——按优先级走 0.1 配置流程，不重复降级。

| 错误类型 | 处理方式 |
|----------|----------|
| TD 编号无效 | 提示格式错误，直接进入 Step 1 |
| TD 不存在 | 提示查询失败，退回让用户手工描述，进入 Step 1 |
| 网络错误 | 建议重试一次，仍失败则进入 Step 1 |
| 认证失败（401/403） | 提示检查 token 配置或联系千流技术支持开通权限，退回 Step 1 |
| 配置文件不存在或缺少 qianliu-gateway.token | **优先**走 0.1 流程：提示用户先复制个人千流网关 token，再去 ITSM 申请权限，然后自动写入配置文件 |
| 脚本执行失败（非配置类） | 跳过 Step 0，进入 Step 1 常规流程 |
