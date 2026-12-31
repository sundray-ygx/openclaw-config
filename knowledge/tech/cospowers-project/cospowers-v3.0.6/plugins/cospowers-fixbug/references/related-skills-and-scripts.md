# 关联 Skills 与脚本

所有关联 skill 均为**可选依赖**：不可用/未安装时按对应阶段的手工流程降级执行，不阻塞主流程。

## 关联 Skills

- **cospowers-master:daedalus-knowledge** —— 团队知识 Hub **归档**（仅 Knowledge Archival 环节；**不承担检索**，检索走下面的 KB skill）
- **项目 KB / 检索 skill**（读 `.cospowers/cospowers.config.json` 的 `kb.skill`，默认 `cosknow:kb-search`）—— 知识预检索（Triage Step 3）与 KB 模块路由（可降级到 Grep/Glob）—— 定位 bug 涉及模块、上下游调用链；入口选择见 `knowledge-base-discovery.md`
- **cospowers-tdd-loop:cos-code-review** —— 代码评审（实施阶段可选收口）
- **cospowers-master:commit** —— 按结构化 commit 格式提交（实施阶段，人工批准后）

以下是本插件**内置流程**（不依赖外部 skill，方法细节见对应 reference 文档）：

- **根因调查 Crash 证据策略** —— Crash 类型崩溃实证优先（见 `investigate-root-cause.md`），调试工具由项目自行提供
- **根因调查图片证据提取** —— TD 图片附件提取（见 `image-evidence-protocol.md`）
- **修复质量门禁** —— commit 前统一质量门禁（可降级；noRun 自动推导为真时跳过命令型检查），见 `fix-quality-gate.md`

## 脚本（Scripts）

TD 缺陷查询脚本（`cos-bug-triage` Step 1 使用），位于插件根 `scripts/` 下：

- **`scripts/get.js`** - 按 TD 号查询缺陷详情（默认深圳 TD），下载图片和附件到本地
- **`scripts/td_api.js`** - API 客户端，`createApi('td')` 或 `createApi('cstd')` 切换平台
- **`scripts/search.js`** - 关键词搜索缺陷（`cos-bug-triage` Step 1，无 TD 号时用现象反查是否有对应 TD）
- **`scripts/render_dashboard.js`** - 生成本地 HTML 排障看板（`node render_dashboard.js <stageRoot>` → `<stageRoot>/output/dashboard.html`）。纯本地自包含单文件、零依赖、不发起网络请求；扫描 `stageRoot/output/`（正式产物）与 `stageRoot/internal/`（过程文件）两层产物，首页精简为「关键指标 + 总结（原因/解决方案/测试建议）+ 修复信息（变更文件/改动量/测试结果）」，产物全文收入可折叠附录，并在页头/页脚写入插件版本戳（`cospowers-fixbug vX.Y.Z · 生成于 …`）。改动量优先取产物登记，缺失时回退 `git diff --numstat`，无数据即显示「未登记」。产物缺失时跳过不报错；置信度抽取仅在 0–100 且带 `%` 的行内取值，>100 一律判为抽取失败显示「未登记」
- 认证：千流网关统一 token，配置文件 `~/.qianliu/config.json`，字段 `qianliu-gateway.token`

## 实战效果（Real-World Impact）

从排障实战数据：
- 系统化方法：15-30 分钟修复
- 随机修复方法：2-3 小时折腾
- 一次修复成功率：95% vs 40%
- 引入新 bug：接近零 vs 常见
