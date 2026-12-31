# 发版手册（Maintainer）

Cospowers v3 的发版流程速查。规则来源：《AI-Native 基建内部开源治理公告》第八节「发版节奏」。
公告文案与 Release Notes 的**成品模板**见 [`发布公告模板.md`](发布公告模板.md)。

## 一、节奏与版本号

- 语义化版本：**MAJOR** 大的版本变更 / **MINOR** 向下兼容的新功能 / **PATCH** 向下兼容的修复；
- 发布周期：MINOR 每两周的周二、MAJOR 每月一次、PATCH 按需（紧急修复走 hotfix）；
- 分支：日常改动都合进 **`develop`**（集成分支），发版时由维护者把 `develop` 合到 **`v3`**（发布分支）
  —— 使用者拿到的版本只从 `v3` 出；`master` 是 2.0 的主分支，3.0 线不往它合；
  `.gitlab/` 下的 MR / 议题模板由 GitLab 按**项目默认分支**（本项目是 `v3`）取，
  所以改模板得让它落到 v3 上才在界面里生效；
- **版本号只在发版这一步改**：合到 `develop` 的日常 MR 一律不许动版本号，全部版本由维护者在
  把 `develop` 合到 `v3` 时统一推进。多人并行开发时各改各的版本号必然撞车（同一插件两处升到
  同一个号、升号顺序对不上），把「改版本」收敛到发布一次就不会撞。千流CI 门禁
  （[`scripts/quality-gate.sh`](../../scripts/quality-gate.sh)）按目标分支选模式：合 `develop`
  走 freeze（动了版本号就拦），合 `v3` 走 bump（改动的插件必须升版、各位点一致）；
- 发完版要把 `v3` 合回 `develop`（`Merge origin/v3 into develop`）—— 这一步会带来 v3 上的
  升版，属正常，不该被门禁拦；
- 一次发版涉及三层版本号，别混：

  | 层 | 在哪 | 谁维护 |
  | --- | --- | --- |
  | 仓库版本 | `package.json` | 发版时递增，本手册与 CHANGELOG 的小节号 |
  | 插件版本 | `plugins/<name>/.claude-plugin/plugin.json` 等 | 维护者在合到 v3 时统一递增（日常 MR 不许改） |
  | 市场登记版本 | `.claude-plugin/marketplace.json`、`.codex-plugin/marketplace.json` | 同一次一起改，必须与插件版本一致 |

## 二、发版前检查

- [ ] 待发内容已全部合入 `develop`；`npm test` 与
      `npm run check:versions -- --base origin/develop --mode freeze` 通过
      （freeze 校验日常改动没动过版本号）
- [ ] **统一推进版本号** —— 跑脚本，别手工改：

      ```sh
      npm run bump:versions -- --base origin/v3          # 先看计划（dry-run，一个字节都不写）
      npm run bump:versions -- --base origin/v3 --write  # 确认后落盘
      ```

      它把「本批有改动的插件」（`git diff <基线>...HEAD`，只看已提交的）的各位点一次升到位、
      两个 `marketplace.json` 同步、仓库 `package.json` 的 `version` 一并递增（默认全 PATCH，
      `--level minor`、`--plugin <名>=<级别>`、`--set <名>=<版本>` 可改）。
      位点值已高于目标时**中止**、不降级；落盘后**自动跑一遍 v3 门禁**（`--mode bump`），
      不过就整批回滚；最后打印建议的提交信息，人工核对 `git diff` 后自己提交。
      这是唯一该改版本号的地方 —— 日常 MR 改了版本号的话，在这里要改回/对齐
- [ ] 把 `develop` 合到 `v3`（用 `merge` 模板填清单）—— **这一步千流CI 门禁按 `v3` 跑
      bump 模式**（`scripts/quality-gate.sh`，TARGET_BRANCH=v3），校验各插件相对 v3 基线
      已递增、各位点一致
- [ ] **质量门禁跑一轮**：`npm run quality-gate -- --branch <发布分支>`（千流CI 流水线
      [353675](http://devops.sangfor.com/ci/pipeline/353675)；本仓库不注册 GitLab Runner，
      这道流水线就是门禁本体，退出码 0 才算过）
- [ ] 从 `v3` 拉出 `release/vX.Y.Z`，完成回归；涉及 Prompt / 模型 / 策略 / 评测集的改动，
      已在测评集上跑一轮，核心指标不低于基线（附基线 vs 本次对比）
- [ ] CHANGELOG 已生成并**人工校对**（见下节）
- [ ] 打 tag `vX.Y.Z` → GitLab Release（附构建产物、源码、校验信息）
- [ ] 关键目录变更 / MAJOR 版本已经 Owner 最终确认

## 三、CHANGELOG 怎么维护
**[`CHANGELOG.md`](../../CHANGELOG.md) 是给使用者看的**：只放「新增了什么能力、修了什么、
有没有破坏性变更与迁移动作」，让人升级前能判断要不要升、升了要做什么。所以：

- 维护方式（脚本怎么跑、怎么校对）写在本手册里，不放进 CHANGELOG；
- 实现细节、逐条提交历史放 `git log`，不进 CHANGELOG。

生成与校对：

```sh
# 1. dry-run 看一眼：区间 = 上一个 tag 到 HEAD
npm run changelog -- --since v3.0.3 --version 3.0.4

# 2. 确认后写进 CHANGELOG.md（替换「未发布」小节，并在顶部补回一个空的「未发布」）
npm run changelog -- --since v3.0.3 --version 3.0.4 --write

# 3. 人工校对：脚本只搬运提交标题。重要变更、破坏性变更、迁移说明要自己写成人话，
#    该删的噪音（内部重构、纯文档）删掉。
```

脚本行为（`scripts/update-changelog.mjs`，零依赖）：

- 从 `git log` 按 Conventional Commits 抽条目，认标准前缀（feat / fix / perf / refactor /
  **remove**（下架）/ docs / test / build / ci / chore / style / revert）、`[AI-COMMIT][FIX]`
  这类方括号 tag、以及 `sync (SHA-1: …) fix(x): …` 的格式同步提交；
- **不符合规范的提交不会被静默丢掉**：结尾报出条数，想一并列出才加 `--include-other`；
- 不带 `--since` 时取最近一个 `v*` 标签；不带 `--version` 时只打印不落盘。

## 四、灰度与推进

1. **内部灰度**：核心维护者 + 内部测试用户先升，跑几条真实流水线；
2. 达标口径：MR 效果达到议题预期，且不影响既有功能；
3. 稳定后**全量**：群里补一条「已全量」的说明；
4. 灰度期间发现的问题，按严重程度决定：修 PATCH 重发 / 回退 / 公告已知问题。

## 五、发完这几步才算发完

```
递增版本号（`npm run bump:versions`）→ 更新并校对 CHANGELOG → develop 合到 v3 → 打 tag vX.Y.Z
→ GitLab Release → 群里发公告（模板见发布公告模板.md）→ 灰度 → 全量
```
