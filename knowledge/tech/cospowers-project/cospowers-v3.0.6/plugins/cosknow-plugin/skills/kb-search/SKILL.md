---
name: kb-search
description: 查询知识库（统一入口）— 按项目可用源查询已有知识图谱与外部知识源；支持单仓根与外层多仓布局（逐个查询各子仓图谱再融合）；多源并发融合；无可用图谱且无外部源时直接检索源码作答；图谱支持 BFS/DFS 遍历搜索、最短路径分析、概念解释
argument-hint: <问题>
---

# 统一知识查询入口

数据源按**来源身份**区分，不按实现技术分类：

- `cosknow-local`：指 **CosKnow 本地图谱**——单仓根时为 `.cosknow/repos/graphify-out/graph.json`；**外层多仓布局**（项目根自身不是 git 仓、其下有多个独立子仓）时为各子仓目录下的 `.cosknow/repos/graphify-out/graph.json`，每个子仓图谱是一个独立的本地图谱来源（`cosknow-local@<子仓名>`）。
- `external:<完整 skill-name>`：源列表中的每一个外部 skill。即使外部源内部也是知识图谱，仍然是独立外部源，不能占用或替代 `cosknow-local` 的任务。

以下“有图谱/无图谱”和 `graph_exists` **只指 CosKnow 本地图谱文件是否存在**（单仓根看项目根，多仓外层根看子仓，判定见 Step 0）。外部源名称、说明或查询结果中出现“图谱”不参与这个判定。

没有可用本地图谱（单仓根无 `graph.json`，且多仓外层根下也没有任何含图谱的子仓）且没有外部源时，主 agent 继续检索项目源码并回答原问题。知识库配置是可选增强，不能作为回答问题的前置条件。

## 职责边界

本 skill 只查询，不执行查询源的添加、删除或自动发现写入。
明确的源管理请求请引导使用 `/cosknow:kb-source`；不要把普通问题中出现的
add、delete、list 当作管理命令。无问题时询问用户要查询的内容。

## 查询流程

### Step 0 — 读取外部源配置并检查图谱（强制第一步；未完成不得派发任何查询）

先确定本次会话的项目根目录（`CLAUDE_PROJECT_DIR`，未设置时使用会话工作目录），切到该目录后执行。**单仓根**下图谱路径相对此项目根；**多仓外层根**下各子仓图谱路径相对对应子仓目录（图谱根，见下）。任何情况下都不能相对插件目录或临时子目录。

```bash
node "$HOME/.costrict/cosknow/dist/kb-cli.js" query-sources list
```

返回 `{"success":true,"sources":["kb-search",...]}`，读取 `sources` 数组。
`kb-search` 是默认内置本地查询能力，直接使用本 skill 下方流程，**不得再次调用自身或创建 kb-search 外部源 agent**；这不禁止路径 B 中创建独立的 `cosknow-local` 子 agent，它执行下方本地图谱查询正文，不递归调用 skill。
过滤且仅过滤 `kb-search` 和 `cosknow:kb-search` 这两个内置别名，再按完整 skill 名精确去重，剩余条目才是后续分流使用的外部源。不得根据“也是图谱”、相似名称或相似能力合并来源。
新项目默认只有内置源；旧 CLI 返回空列表时同样保留内置本地查询。
CLI 不存在、报错或返回 `success: false` 时视为无外部源，并说明配置读取失败；不创建、覆盖或修复配置。

由你（主 agent）在派发前探测图谱，分**单仓根**与**多仓外层根**两种情况，此探测不需要创建子 agent。

**先检查项目根自身的图谱**：

```bash
if [ -f .cosknow/repos/graphify-out/graph.json ]; then
  echo 'graph_exists=true'
else
  echo 'graph_exists=false'
fi
```

**当 `graph_exists=false` 时，必须继续做多仓发现**——项目根没有图谱不代表没有本地知识库：外层多仓布局（项目根自身不是 git 仓，其下有多个独立子仓）中，图谱位于**子仓**的各 `.cosknow/repos/graphify-out/graph.json`。用 CLI 的发现能力枚举（返回 `child_repos.repos_with_graph`；`root_has_git_remote=true` 表示项目根自身即单仓）：

```bash
node "$HOME/.costrict/cosknow/dist/kb-cli.js" sync --discovery --json
```

返回形如 `{"root_has_git_remote":false,"child_repos":{"total_count":6,"repos_with_graph":["AF8.0.40",...],"repos_without_graph":[...],"has_unattempted_repos":false}}`。读取 `child_repos.repos_with_graph` 得到**含图谱的子仓目录名列表** `child_repos_with_graph`。

- CLI 不存在、报错或返回不含 `child_repos` → 退化为手动探测：`ls -d */ | while read d; do [ -f "$d/.cosknow/repos/graphify-out/graph.json" ] && echo "$d"; done`（即遍历一级子目录找 `*/.cosknow/repos/graphify-out/graph.json`，去掉目录尾斜杠）。
- `graph_exists=true` 时无需多仓发现（项目根即单仓），`child_repos_with_graph` 视为空列表。

**记录两个量**：`graph_exists`（项目根图谱是否存在）与 `child_repos_with_graph`（含图谱的子仓目录名列表）。
**本地图谱可用** = `graph_exists=true` **或** `child_repos_with_graph` 非空；二者皆否才算「无本地图谱」。

接着做**分支对齐检查**。**单仓根**（`graph_exists=true`）用项目根的代码/KB 分支比对；**多仓外层根**（`graph_exists=false` 且 `child_repos_with_graph` 非空）需对**每个含图谱的子仓**分别比对（项目根自身不是 git 仓，无单一分支）：

```bash
# 单仓根
code_branch=$(git branch --show-current 2>/dev/null)
kb_branch=$(git -C .cosknow/repos branch --show-current 2>/dev/null)
echo "code=$code_branch kb=$kb_branch"

# 多仓外层根：对 child_repos_with_graph 中每个子仓
for d in <child_repos_with_graph 各个目录名>; do
  code_branch=$(git -C "$d" branch --show-current 2>/dev/null)
  kb_branch=$(git -C "$d/.cosknow/repos" branch --show-current 2>/dev/null)
  echo "$d: code=$code_branch kb=$kb_branch"
done
```

分支对应规则：代码分支 `main` 对应 KB 分支 `_main_`，其余分支同名；`kb_branch` 为空（尚未初始化 KB）或 `code_branch` 为空（detached HEAD，多仓外层根下常见）时**跳过该仓的检查**。当对应关系成立（`kb_branch` 等于映射后的 `code_branch`，或 `kb_branch` 为 `release`——这是 sync 对无同名分支的合法回落）时直接继续；**不成立时对相应仓先执行** `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" sync `` 完成对齐再继续查询，不询问用户。

最终回答时注明本次检索所用的 KB 分支：非 `release` 分支注明（如「知识来自 v2 分支」）；若 KB 停在 `release` 而代码在其他分支，提示「知识来自 release，与当前代码分支可能存在版本差异」。

### Step 1 — 选择执行路径（先判定本条，再动手；不得跳过 Step 0 直接查图）

完成 Step 0 后，按**本地图谱可用性**（`graph_exists=true` 或 `child_repos_with_graph` 非空）与外部源列表**走且仅走一条路径**：

| 路径 | 条件 | 执行 |
| --- | --- | --- |
| A | 有 CosKnow 本地图谱、外部源为空 | 主 agent 直接执行下方「CosKnow 本地图谱查询」（单仓）或「多仓图谱查询」（多仓外层根） |
| B | 有 CosKnow 本地图谱、外部源非空 | 每个图谱根各 1 个 `cosknow-local` agent（单仓根 = 项目根；多仓外层根 = `child_repos_with_graph` 每个子仓）+ 每个 `external:<完整 skill-name>` 各 1 个 agent，共 `图谱根数量 + 外部源数量` 个 |
| C | 无 CosKnow 本地图谱、外部源非空 | 每个外部源各 1 个 agent，不创建 `cosknow-local`；外部图谱源照常查询 |
| D | 无 CosKnow 本地图谱、外部源为空 | 简短提示可添加外部源或构建图谱，然后由主 agent 执行下方「路径 D — 源码检索」，继续回答原问题；不派发知识源查询 agent |

> **多仓外层根是常见布局，不得因项目根无 `graph.json` 就落入路径 C/D。** `graph_exists=false` 且 `child_repos_with_graph` 非空时，本地图谱**可用**，必须按路径 A/B 查询各子仓图谱。

派发前先列出待查询清单：每项记录 `source_id`、执行方式和任务归属。
**图谱根清单**：单仓根时为 `[<项目根>]`；多仓外层根时为 `child_repos_with_graph` 的每个子仓目录（绝对路径）。
路径 B 清单必须同时包含所有 `cosknow-local` 图谱根和所有外部源 ID；路径 C 只包含外部源 ID。
每个 ID 对应独立任务，派发后记录对应 agent，不能以“已启动一个图谱 agent”代替身份核对。
清单完全由本次读取的配置与 Step 0 的探测结果动态生成，不预设任何外部源名称或固定任务数量：

```text
external_sources = 按完整名称去重(sources 去除内置别名)
N = external_sources 的数量
graph_roots = graph_exists ? [<项目根>] : child_repos_with_graph 各子仓绝对路径   # 多仓外层根
路径 A: tasks = graph_roots（主 agent 直接执行，不派 agent）
路径 B: tasks = [cosknow-local@<root> for root in graph_roots] + [external:<name> for name in external_sources]
路径 C: tasks = [external:<name> for name in external_sources]
```

路径 B 必须覆盖 `len(graph_roots) + N` 个独立来源，路径 C 必须覆盖 `N` 个独立来源。
新增或删除外部源只改变配置及本次清单，不需要修改本 skill。

路径 B/C 在**同一条消息内**发出所需 Agent tool 调用（`subagent_type: general-purpose`），主 agent 不直接查询数据源。无 CosKnow 本地图谱时不执行本地的图谱构建、图谱遍历 fallback、reflect 或 save-result（外部源按各自 skill 查询，不受此限制）；路径 D 的源码检索不属于图谱 fallback。

- **CosKnow 本地图谱子 agent（source_id: `cosknow-local`）**（仅路径 B，**每个图谱根 1 个**；单仓根即项目根，多仓外层根为每个子仓），任务描述 = 头尾模板 + 图谱查询流程**完整原文**。构造 prompt 时，将下方「CosKnow 本地图谱查询」章节的全部内容**原样粘贴**到模板的占位处（子 agent 看不到本 SKILL.md，任务描述必须完整、可独立执行）。**多仓时每个子仓的 `<图谱根>` 取该子仓绝对路径**，并在 `source_id` 后附子仓名以区分（如 `cosknow-local@AF8.0.40`）：

  ```
  你的 source_id 是 cosknow-local，只查询 <图谱仓名> 的 CosKnow 本地图谱。
  不调用任何外部 skill，也不再次调用 kb-search。
  回答以下问题：

  <用户的原始问题>

  图谱根目录：<该图谱根的绝对路径>（单仓根 = 项目根；多仓时 = 子仓目录）。先切换到此目录。
  该目录下即为 `.cosknow/repos/` 所在位置的上一层；图谱文件是 <图谱根>/.cosknow/repos/graphify-out/graph.json。

  严格按以下流程执行（含其中的 CRITICAL 约定、reflect/LESSONS、fallback 条件、save-result 与无图边界）：

  <将本 SKILL.md 下方「CosKnow 本地图谱查询」章节的完整内容原样粘贴至此>

  你的最终回复会被上游融合。先标明 source_id: cosknow-local（多仓时含子仓名，如 cosknow-local@AF8.0.40），再输出本地图谱查询的回答或明确失败原因。
  ```

- **外部源子 agent**（路径 B/C，每个去重后的 skill 一个），prompt 模板：

  ```
  你的 source_id 是 external:<完整 skill-name>，只负责该外部源。
  即使该源使用知识图谱，也不代表 CosKnow 本地图谱任务已经执行。
  用 Skill tool 调用 skill "<完整 skill-name>"，回答以下问题：

  <用户的原始问题>

  项目根目录：<本次会话项目根的绝对路径>。

  要求：严格基于该 skill 检索到的内容作答并注明来源；检索不到相关内容就明确说明"该源无相关结果"，不要编造。你的最终回复会被上游融合。先标明 source_id: external:<完整 skill-name>，再输出该外部源的回答或明确失败原因。
  ```

路径 B/C 的主流程**不读取**任何源的内容，只接收各子 agent 返回的结果。plugin 提供的 skill 用 `plugin-name:skill-name` 全名调用，不能去掉命名空间。任一子 agent 失败不阻塞其他源。

### 路径 D — 源码检索

本路径由主 agent 直接执行，**不能只提示配置知识库就结束，也不等待用户决定是否构建**。

1. 简短说明：「当前没有可用知识源，我会直接检索项目源码回答；也可使用 `/kb-source add <skill-name>` 添加外部源，或 `/kb-graph` 构建图谱。」同一会话、同一项目已提醒过时，直接检索，不每次重复配置提示。不自动添加源或构建图谱。
2. 围绕用户原问题提取模块名、业务词、函数名或错误信息。先用 `rg --files` / Glob 定位相关文件，再用 `rg -n` / Grep 搜索关键词、符号定义与调用点；也可使用可用的符号搜索或代码导航工具。缺少 `rg` 时使用 Grep / Read 等可用工具继续。
3. 用 Read 或等效文件读取工具查看命中位置的上下文，按需要追踪调用链、配置和测试，确认实现行为；不要只凭搜索命中的一行就下结论。逐步缩小检索范围，优先项目自身源码，避开依赖、构建产物及图谱缓存。
4. 基于实际读到的代码回答原问题，引用关键文件路径及行号，区分代码事实与推断。明确本次依据是源码检索，不声称检索到了图谱或外部知识库结果。
5. 未找到相关实现时，尝试同义词、入口配置、项目文档或测试等线索；仍不足时说明已检查的范围、能确认的事实和缺失信息，必要时询问具体模块或仓库位置。没有可访问源码时明确说明限制；不能编造结论，也不能退回只让用户构建知识库。

已进入本次源码检索后，不因通用的“先用 `/kb-search`”提醒重复调用本 skill；本次入口检查已经完成。检索完成后直接给出源码答案，**不进入下方图谱查询或图谱结果保存流程**。

### 跨仓检索降级链（refs/ 与全局索引）

本节位于路径选择与融合之间：路径 A/B 完成本地图谱检索后（单仓根 = 主仓图谱；多仓外层根 = 各子仓图谱；或路径 C 判定本仓无可用图谱时），先评估答案充分性：

- 问题已被**明确、完整**回答 → 正常结束，不进入本节
- **检索不到相关信息 / 信息不够 / 答案模糊** → 必须走下面的降级链。
  典型情形：问题涉及**对端系统或其他仓库**的行为（如「调用 X 还能成功吗」），
  而主图只覆盖本仓视角——即使本端有命中（如本端的封禁/调用代码），对端的事实
  （如对端已删除该接口）也可能在关联仓的知识库里。**主图命中 ≠ 答案充分。**

#### 第 1 层：refs/ 关联仓（本地已拉取）

> **注意：refs/ 对 Grep/rg 是隐形的**——`.cosknow/repos/.gitignore` 屏蔽了 `refs/`（防止
> 提交进 KB 仓），ripgrep 默认遵守 gitignore，所以在 `.cosknow/repos` 根做的任何搜索
> **不会命中 refs 下的内容**。检索关联仓必须显式进入 refs 路径（或对该路径显式指定
> 搜索），也不要因根搜索无命中就断定关联仓里没有相关信息。

1. `` ls .cosknow/repos/refs/ `` —— 主动列出已拉取的关联仓（目录不存在或为空 → 直接进第 2 层）
2. 对每个与问题领域**可能相关**的关联仓，进入其目录执行同样的图谱遍历
   （`graphify query "问题"`，回退规则同主仓）
3. 结果标注来源仓前缀，如 `[cs-cloud] …`；主仓结果排在答案前面
4. `save-result` 只写主仓图谱
5. 关联仓是**只读引用**——绝不编辑或重建它们的 KB

#### 第 2 层：全局索引定位缺失仓（本地没有的）

第 1 层仍不能回答时，从全局索引定位缺失仓并**自动拉取**——不要停在「查不到」：

1. 读 `` ~/.costrict/cosknow/index/*.md ``（每个可见空间一份；目录不存在 → 跳过本层，
   在答案中说明全局索引不可用）
2. 将问题与各仓节匹配：`` 定位 `` / `` 业务领域 `` / `` 关键词 ``（同义词组）/ `` depends_on ``，
   选出领域可能覆盖问题的仓
3. 对选中且本地没有（不在 `.cosknow/repos/` 也不在 `refs/`）的仓执行：
   ```bash
   node "$HOME/.costrict/cosknow/dist/kb-cli.js" sync --repos <repo-url>[,<repo-url>…] --with-relations
   ```
   检查返回 steps 的 `relation:<name>` 条目（clone/pull/skip）；目标无知识库则记录后继续
4. 拉取后回到第 1 层继续检索

#### 子 agent 派发失败处理

外部源 / 图谱子 agent 派发遇到**平台级错误**（如 `Unauthorized access to model services`）时：
先重试一次（或用 SendMessage 续跑同一 agent），仍失败才按「该源失败」降级。
直接降级会绕过 refs/ 与全局索引整条降级链、只落到源码兜底——知识库侧的信息
（尤其关联仓里的对端事实）将整体丢失。

---

### Step 2 — 融合与反馈

先按派发清单逐项核对 `source_id`：每项必须有自己的结果或明确失败状态。
任一外部源的结果只能归于该外部源 ID，不能填入 `cosknow-local`。
若漏派发任何任务，补派发并等待；若派发工具失败，明确记录该源失败，不能当作已查询。
任务尚未返回时先等待；若平台容量限制无法同时启动所有任务，分批完成清单，不省略来源。
汇总时不要把“未派发/未返回”写成“该源无结果”。

- 本节用于路径 A/B/C；路径 D 按上方源码检索流程直接作答，不额外追加重复配置提醒。
- 将图谱结果与各子 agent 回答融合成**一段连贯回答**；子 agent 回答中自带的文件路径、source_location 等引用可自然保留
- 源间结论冲突时：并列呈现双方并说明各自依据，不隐讳取舍
- 某源失败或空结果：跳过该源，回答末尾注明「<源> 本次查询无结果/失败」
- 路径 C/D 无可用本地图谱（`graph_exists=false` 且 `child_repos_with_graph` 为空），或派发后图谱消失而返回「图谱未构建」时：跳过图谱源，回答末尾可附一句「本项目尚未构建知识图谱，可运行 /kb-graph 构建后获得代码仓知识」；同一会话、同一项目已提醒过则不重复（**绝不自动执行构建**）
- 多仓外层根（路径 A/B）：融合时**保留每个子仓的来源标注**；某子仓无命中时注明「[<子仓名>] 本次查询无结果」，不得因个别子仓无果而省略其状态
- save-result 分工：仅实际执行图谱查询时保存图谱结果；路径 A 由主 agent 执行，路径 B 由图谱子 agent 执行，路径 C/D 不执行。外部源的反馈机制由其 skill 自行处理，主流程不感知

---

## CosKnow 本地图谱查询

> **进入前提**：本章节**不是独立入口**，不得跳过 Step 0/Step 1 直接进入。仅路径 A（本地图谱可用且外部源为空）由主 agent 直接执行；仅路径 B（本地图谱可用且外部源非空）将正文**原样嵌入**图谱子 agent 的任务描述。路径 C/D 禁止进入。本段中的 Step 0/Step 1 由主 agent 完成，图谱子 agent 按已获派发任务执行本章节即可。
> **图谱根（GRAPH_ROOT）**：本章节所有 `.cosknow/repos/` 与 `graph.json` 路径均相对**图谱根**解析。单仓根时 GRAPH_ROOT = 项目根；多仓外层根时 GRAPH_ROOT = 具体子仓目录（见 Step 1 的 `graph_roots`），此时 `GRAPH_ROOT/.cosknow/repos/` 即该子仓的知识库工作树。多仓遍历详见下方「多仓图谱查询」。
> **无图边界**：若 `GRAPH_ROOT/.cosknow/repos/graphify-out/graph.json` 不存在，直接返回「图谱未构建」，**绝不自动执行构建**，也不要走 fallback。

## 多仓图谱查询（外层多仓布局）

当 Step 0 判定为**多仓外层根**（项目根无 `graph.json`，但 `child_repos_with_graph` 非空）时，本地图谱分布在多个子仓，**必须把每个子仓当作一个独立图谱根分别查询，再融合**——不能只查其中一个，也不能因项目根无图而放弃本地图谱。

- **路径 A（外部源为空，主 agent 直接执行）**：对 `child_repos_with_graph` 中**每个子仓**，`cd <子仓>/.cosknow/repos` 后按下方「graphify reference」执行 `graphify query`（按需 `--dfs`），得到该子仓结果；全部子仓查完后融合为一段连贯回答，**每条结论标注来源子仓**（如 `[AF8.0.40] …`）。判定哪些子仓与问题相关时优先用子仓名/`graphify-out/GRAPH_REPORT.md` 的模块概览，但**拿不准是否相关时应查而非跳过**。
- **路径 B（外部源非空）**：为**每个子仓**派 1 个 `cosknow-local` 子 agent（`source_id: cosknow-local@<子仓名>`），各自的 GRAPH_ROOT = 该子仓目录；同时为每个外部源派 agent。融合时保留各子仓前缀。
- **子仓筛选的边界**：子仓数量多时可按与问题的领域相关性排序，但**至少覆盖所有可能相关的子仓**；跳过任一子仓必须在回答中说明跳过的子仓名与理由，禁止静默只查一个。
- **save-result**：各子仓查询只把结果写回**该子仓自己的图谱**（在对应 `GRAPH_ROOT/.cosknow/repos` 下执行 `graphify save-result`），不跨仓写入。

> 与「跨仓检索降级链」的区别：本节处理的是**本地已存在的多个子仓图谱**（外层多仓布局，同一项目根下并列的独立仓）；降级链的 refs/ 处理的是**主仓图谱内部的关联仓引用**，全局索引处理的是**本地尚不存在的仓**。三者的图谱根不同，不要混用。

# graphify reference: query, path, explain

Two traversal modes - choose based on the question:

| Mode | Flag | Best for |
|------|------|----------|
| BFS (default) | _(none)_ | "What is X connected to?" - broad context, nearest neighbors first |
| DFS | `--dfs` | "How does X reach Y?" - trace a specific chain or dependency path |

> ⚠️ **CRITICAL: All graphify commands (query, path, explain, save-result) MUST be executed inside `GRAPH_ROOT/.cosknow/repos/`.** This directory is relative to the **图谱根 (GRAPH_ROOT)** (where `.cosknow/` lives, NOT `.costrict/projects/`). 单仓根时 GRAPH_ROOT 即项目工作目录；多仓外层根时 GRAPH_ROOT 是具体子仓目录. Before running any command below, `cd` into `GRAPH_ROOT/.cosknow/repos`. If already there, skip the cd. All file paths in commands below are relative to `GRAPH_ROOT/.cosknow/repos/`.

### Step 1 — Traversal

Run the query directly with the CLI. It handles token matching, BFS/DFS, and subgraph extraction internally:

```bash
graphify query "QUESTION"
# or: graphify query "QUESTION" --dfs --budget 3000
```

Replace `QUESTION` with the user's verbatim question, choose mode based on the table above. Then answer based on the output, using only what the graph contains. Quote `source_location` when citing a specific fact. If the graph lacks enough information, say so — do not hallucinate edges.

**Fallback conditions — retry with inline Python traversal when CLI:**
- Fails to run (command not found, error) → fall back
- Returns `No matching nodes found` or empty results → fall back
- Returns results that are clearly irrelevant to the question → fall back

When falling back, locate `graph-traversal-fallback.md` with the Glob tool (pattern `**/kb-search/references/graph-traversal-fallback.md`, search under `~/.costrict/plugins/cache/` and the project root; prefer the newest plugin version) and follow it: interpreter guard → constrained query expansion → inline NetworkX traversal.

### Step 2 — Save result (feedback loop)

After writing the answer, save it back into the graph:

```bash
graphify save-result --question "ORIGINAL_QUESTION" --answer "ANSWER" --type query --nodes NODE1 NODE2
```

Replace `ORIGINAL_QUESTION` with the user's verbatim question, `ANSWER` with your full answer text, `NODE1 NODE2` with the list of node labels you cited. Add `--outcome useful|dead_end|corrected` to build self-improving memory:

- `useful` — the cited nodes answered the question well (they become *preferred sources*).
- `dead_end` — the question/path led nowhere; don't re-derive it next time.
- `corrected` — the saved answer was wrong; `--correction` records what was right.

At the **start of graph work**, refresh and read the lessons: run `graphify reflect --if-stale`, then read `.cosknow/repos/graphify-out/reflections/LESSONS.md`. It lists **preferred sources** (start there), **known dead ends** (skip them), and prior **corrections**.

---

## For /graphify path

Find the shortest path between two named concepts. Prefer the CLI:

```bash
graphify path "NODE_A" "NODE_B"
```

If the CLI is unavailable, locate `graph-path-explain-fallback.md` with the Glob tool (pattern `**/kb-search/references/graph-path-explain-fallback.md`, search under `~/.costrict/plugins/cache/` and the project root; prefer the newest plugin version) and run the path section inline. Explain the path in plain language. Then save it back:

```bash
graphify save-result --question "Path from NODE_A to NODE_B" --answer "ANSWER" --type path_query --nodes NODE_A NODE_B
```

---

## For /graphify explain

Give a plain-language explanation of a single node. Prefer the CLI:

```bash
graphify explain "NODE_NAME"
```

If the CLI is unavailable, locate `graph-path-explain-fallback.md` with the Glob tool (pattern `**/kb-search/references/graph-path-explain-fallback.md`, search under `~/.costrict/plugins/cache/` and the project root; prefer the newest plugin version) and run the explain section inline. Write a 3-5 sentence explanation, using source locations as citations. Then save it back:

```bash
graphify save-result --question "Explain NODE_NAME" --answer "ANSWER" --type explain --nodes NODE_NAME
```
