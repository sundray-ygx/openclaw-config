---
name: kb-publish
description: 发布知识库到云端 — 获取远程仓、注册映射、拉取、质量门禁、推送；支持外层目录多仓批量发布
args: []
---

# 发布知识库到云端

你负责将本地知识仓推送到云端。先检测发布模式，再按对应流程执行。

## 阶段 0：检测发布模式

调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" publish-scan ``

- 返回 `mode: "single"` → 按**阶段 S1~S4**（单仓流程）执行
- 返回 `mode: "empty"` → 当前目录及一层子目录都没有可发布的 git 仓，向用户说明后结束
- 返回 `mode: "multi"` → 按**阶段 M1~M5**（多仓批量流程）执行

---

## 单仓流程

### 阶段 S1：选择发布空间

1. 获取代码仓 remote URL
2. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" call-ensure <code-remote> `` 进入发现模式
   - 返回 `{ success: true, discovery: { discovery: true, team_space: {...}, personal_space: {...} } }`
   - 如果返回 `{ success: false, error: "..." }` → 提示用户执行 `/login` 重新登录
3. **必须使用 AskUserQuestion** 让用户确认发布目标。根据 discovery 返回的 `discovery.team_space` 和 `discovery.personal_space` 动态构建选项：
   - **首先检查** `discovery.team_space` 是否为 null
     - **不为 null** → 选项 1: "个人空间 - 知识库只属于你"；选项 2: "Team: {team_space.display_name}"。两选一。
     - **为 null** → 说明没有团队，只有选项 1: "个人空间 - 将知识库发布到 CoStrict 个人空间"。单选项也必须 AskUserQuestion。
   - **禁止自行判断或跳过**：即使只有一个选项，也必须弹出 AskUserQuestion 等待用户确认。不要根据选项数量决定是否跳过。
   - **禁止在 team_space 为 null 时展示"团队空间"选项。**
4. 用户确认后，用对应的参数再次调用：
   - 选择个人空间：`` node "$HOME/.costrict/cosknow/dist/kb-cli.js" call-ensure <code-remote> --space-type user ``
   - 选择 Team：`` node "$HOME/.costrict/cosknow/dist/kb-cli.js" call-ensure <code-remote> --space-type team --space-id <team_id> ``
   - 如果 Team 返回 409（多团队）：`{ success: true, conflict: { conflict: true, teams: [...] } }` → 再次 AskUserQuestion 选具体 Team，重试
5. 成功后返回 `{ success: true, kb_clone_url: "...", space_type: "...", space_id: "..." }` → 记录，继续下一步

### 阶段 S2：注册映射关系

调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" register-mapping <code-remote> <space-type> [space-id] ``
- `<space-type>` 是 `team` 或 `user`
- `<space-id>`：Team 空间必需（team_id），个人空间可省略（API 自动识别）
- 此命令将代码仓→知识仓的映射写入对应空间的 kb-register 仓库
- 如果返回 `{ success: false, error: "..." }` → **立即停止**，将错误展示给用户排查

### 阶段 S3：推送到远程

1. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" publish <kb_clone_url> `` 执行推送
2. 检查返回的 JSON：
   - `success: true` → 展示 steps，提示发布成功，继续阶段 S4
     - steps 中的 `branch-align` 条目说明本次发布落到的 KB 分支：
       `ok (created KB branch v2 ...)` 表示在非默认代码分支上首次发布、自动创建了同名
       KB 分支；普通 `ok` 表示按当前代码分支镜像推送；向用户展示该信息即可，无需额外操作
   - `success: false` → **立即停止**，将 step 中的错误详情暴露给用户排查，不要自行修复
3. 同一返回中的 `sources` 字段是知识源数据目录的分段结果（独立成败）：
   - `sources.skipped: true` → 本项目没有登记源目录，无需展示
   - `sources.items[]` 每项 `name`/`dir`/`result`（`pushed`/`no-changes`/`failed`）
   - 失败的源（`result: failed` 或 `sources.failed[]`）把错误详情展示给用户排查，
     **不要自行修复**；KB 段成功 + 源段失败时明确告知"知识库已发布，以下源未发布"
   - `sources.tombstoned[]` 列出本次从 register 移除的已删除源

### 阶段 S4：更新全局索引 + 依赖推荐（发布成功后自动执行）

> 失败语义：本阶段任何一步失败都**不阻塞发布**（发布主体已成功），但必须把详细报错完整展示给用户，并提示「下次 /kb-publish 会自动重试索引更新」。

### S4a 提取索引信息

按 `prompts/index-extract.md` 的规则读取本仓知识库（`.cosknow/repos/`）并产出结构化 JSON（含自适应模式容错，文件缺失不得失败）。

### S4b 写入全局索引

将 S4a 的 JSON 作为 stdin 调用：

```
node "$HOME/.costrict/cosknow/dist/kb-cli.js" index-update <<'EOF'
<S4a 的 JSON>
EOF
```

- `success: true` → 本仓的索引节已更新到空间 register 的 index.md；`distributed: true` 表示本地全局索引（`~/.costrict/cosknow/index/`）已同步刷新——S4c 读到的即最新
- `success: false` → 展示 `error`（含重试次数），按本阶段失败语义处理

### S4c 依赖推荐登记

基于 S4a 提取的 `depends_on`（内部依赖仓**短名**列表）：

1. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" relation-list `` 获取当前已登记的关联，剔除已登记的短名
2. 对剩余短名解析完整 URL（**按顺序**）：
   - 读本地全局索引 `` ~/.costrict/cosknow/index/*.md ``，按节标题 `` ## <仓库名> `` 匹配短名 → 取该节的 `` code_repo_url ``
   - 索引匹配不到 → 用 `` relation-suggest `` 的候选集（go.mod/package.json 依赖清单路线）按名兜底
   - 仍匹配不到 → 说明该仓尚无知识库（或索引过期，可提示先 /kb-pull），**不要**拿猜测的 URL 登记
3. 解析出至少一个候选 → **AskUserQuestion**（multiSelect，label 用短名、description 带 code_repo_url）让用户勾选；一个都没有 → 静默跳过
4. 对每个勾选项调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" relation-add <repo-url> ``
5. 登记失败 → 展示错误，不阻塞

> 注意：`` relation-suggest `` 只扫**代码依赖清单**（go.mod 等），看不到「仓库依赖.md」
> 声明的文档级依赖——它在此只作兜底，主判定用全局索引。

---

## 多仓批量流程（外层目录）

`publish-scan` 返回 `mode: "multi"` 时走此流程。scan 结果包含：
- `repos[]`：有效仓库（已生成 graph.json），每项含 `index`（编号）、`dir`、`remote`、`pending`（是否有待上传变更）、`pending_reasons`、`cached_space`（此前发布过的空间，`null` 表示从未发布）
- `invalid_repos[]`：无效仓库（子目录是 git 仓但没有图谱产物）
- `summary`：`{ total, valid, pending, invalid }`

### 阶段 M1：展示清单并选择范围

1. 先渲染编号清单（全部有效仓）：
   - 有更新的：`[12] repo-x — 有更新（kb-dirty）`
   - 无更新的：`[13] repo-y — 无更新`
2. 再列出无效仓库（不编号），提醒用户：这些仓库尚未生成知识图谱，如需发布请**进入对应仓库目录内**运行 `/kb-init`；**不要在外层目录跑 kb-init，否则会触发全部仓库重新构建**
3. **必须使用 AskUserQuestion** 让用户选择上传范围，三个选项：
   - "仅上传有更新的仓库（N 个）"
   - "上传全部有效仓库（M 个）"——选项描述中注明：**有效 = 已生成 graph.json 的仓库**
   - 用户也可以选择 Other 手动指定：支持编号（`1,3,5-10`）或目录名，你负责解析为目录名列表
4. 若有仓库的 `cached_space` 与即将选择的空间不同（见 M2），在选择空间前向用户说明：这些仓库将在所选空间新建知识仓（原空间的旧仓保留）

### 阶段 M2：选择发布空间（问一次，全部仓库共用）

1. 取任一选中仓库的 `remote` 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" call-ensure <remote> `` 进入发现模式
2. 与单仓阶段 S1 相同的 AskUserQuestion 规则选空间（必须问、单选项也要问、team_space 为 null 时不展示团队选项、409 时再选）
3. 得到 `space_type` / `space_id`；所有选中仓库统一发布到该空间（同空间重复 ensure 是幂等的）

### 阶段 M3：批量执行

调用（`<dir...>` 是 M1 解析出的目录名列表，按选中范围拼接；并发默认 5）：

```bash
node "$HOME/.costrict/cosknow/dist/kb-cli.js" publish-batch <dir1> <dir2> ... --space-type <user|team> [--space-id <id>] --concurrency 5
```

- 进度会输出在 stderr；命令结束后 stdout 返回汇总 JSON，耐心等待完成
- 命令报错（如锁冲突）→ 展示错误，不要自行重试超过一次

### 阶段 M4：汇总反馈

解析返回的 JSON，向用户完整汇报：

1. **总览**：`summary`（pushed / no_changes / failed 计数）+ `register.status`（written/skipped/failed）
2. **失败仓库**：逐仓列出 `dir` + `error`（区分 KB 段/源段失败），并给出重跑命令——
   对失败的子集重新执行阶段 M3 的命令（只换目录列表），流程幂等
3. **register 写入失败时**（`register.status: "failed"`）：明确告知部分知识库已推送但 register 未登记，重跑同一命令即可修复；不要自行修复
4. **无效仓库**（若 scan 有 `invalid_repos`）：再次列出目录名，提示**进入对应仓库目录内**运行 `/kb-init`（勿在外层目录跑，会全部重建）

### 阶段 M5：并发更新全局索引（批量发布成功后自动执行）

> 范围：M3 中**成功**的仓（含 pushed 与 no_changes）。失败仓跳过——重跑批量发布时会自然补上。
> 失败语义与阶段 S4 一致：不阻塞、详细报错展示、重跑补齐。

**必须使用子 agent 并发执行，禁止主 agent 串行逐仓处理**（上百仓时串行不可接受）：

1. 为每个成功仓创建一个子 agent 任务，**最多同时运行 5 个**（用 Task 工具分批派发：
   每批 ≤5 个，一批全部返回后再派下一批；不要一次派发全部）
2. 子 agent 任务描述模板（派发前替换全部尖括号占位符，见模板后说明）：

   ```
   你负责为一个仓库更新全局索引。**以下尖括号占位符已由派发者填好实际值，直接使用，不要重新计算。**

   仓库目录：<repo-dir>
   code_repo_url：<repo-url>（https 形式）
   发布空间：space_type=<space-type>，space_id=<space-id>

   任务：
   1. 按下方「提取规范」读取 <repo-dir>/.cosknow/repos/ 的知识文档，产出规范要求的
      JSON（外层三字段用上面填好的值，不改动）。
   2. 将 JSON 通过 heredoc 作为 stdin 调用（**必须用 <<'EOF'，防转义**）：
      node "$HOME/.costrict/cosknow/dist/kb-cli.js" index-update <<'EOF'
      <JSON>
      EOF
   3. index-update 成功后**自动登记依赖**（批量模式无人值守，不询问用户）：
      对 depends_on 的每个仓库名，读 `` ~/.costrict/cosknow/index/*.md `` 按节标题
      `` ## <仓库名> `` 匹配取 `` code_repo_url ``（本地索引已被上一步 index-update
      自动刷新）；匹配不到 → 跳过该依赖。每匹配一个，在 <repo-dir> 目录下执行：
      node "$HOME/.costrict/cosknow/dist/kb-cli.js" relation-add <repo-url>
      relation-add 失败 → 记入结果行，不中断后续依赖。
   4. .cosknow/repos/ 目录不存在 → 直接报 failed，不要尝试构建。
   5. 只输出一行结果（超长截断到一行）：
      `<repo-dir> | success (relations: +a, +b; skipped: c)` 或
      `<repo-dir> | failed: <错误摘要>`

   ──── 提取规范（来自 prompts/index-extract.md）────
   <extract-rules>
   ──── 规范结束 ────
   ```

   派发前替换：`<repo-dir>` 用仓库目录名、`<repo-url>` 用 publish-scan 的
   `repos[].remote`（https 形式）、`<space-type>`/`<space-id>` 用 M2 的值；
   `<extract-rules>` 用本 skill 的 `prompts/index-extract.md` **全文粘贴**
   （主 agent 在 skill 上下文中读取后嵌入——子 agent 无法自行定位该文件）。

3. 全部批次结束后汇总：成功数 / 失败清单（含错误摘要）。失败仓提示重跑批量发布即可补齐
4. 依赖登记在批量模式下由子 agent **自动完成**（模板第 3 步：depends_on 解析后直接 relation-add，无人值守不询问）；汇总里展示各仓登记结果（`+added / skipped`）。索引匹配不到的依赖仓意味着其尚无知识库，发布后再重跑批量即可补登记

> 并发安全：每个子 agent 的 index-update 独立临时 clone register，push 冲突自动
> pull 重试；偶发重试耗尽的仓会出现在失败清单里，重跑即修复。

---

## 注意事项


- **分支镜像**：知识随代码分支落同名 KB 分支（`main` 映射 `_main_`，
  因为 KB 仓 `main` 是保护分支）；在非默认分支首次 publish 会自动创建该分支（基点为当前
  本地 KB 检出），`release` 仍是无同名分支时的默认线。分支间知识不自动同步——代码
  cherry-pick/merge 时顺手处理知识提交；淘汰分支用 `` git -C .cosknow/repos push origin --delete <branch> ``
- KB repo 的 remote URL 和 token 由 `call-ensure` 自动缓存到 `~/.costrict/share/kb-repos.json`
- `publish` 命令会自动创建 `kb.yaml`（如不存在）
- 阶段 S4 与阶段 S1~S3 使用同一发布空间（`space_type`/`space_id` 一致）
- 知识源目录由 `/kb-source add <name> --dir <path>` 登记；publish 会把每个源
  推到独立云端源仓并登记 register（同事 sync 时自动拉取到同一相对目录）
- 源仓通过现有 `call-ensure` API 按虚拟 URL 自动创建（与 register 仓同一机制），
  服务端无需新接口；源数据推送到 `release` 分支，不受 `main` 分支保护影响
- 多仓批量时 register（mappings + sources）由 `publish-batch` 在全部仓库完成后
  **合并写入一次**，不存在逐仓写 register 的竞态；中断后重跑即补齐
