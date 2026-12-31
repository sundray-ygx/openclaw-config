# Awesome-Selfhosted 深度研究报告

> 调研日期：2026-11-12 ｜ 方法：README 全量解析 + 数据仓库实装（拉取 1360 条 YAML 实跑筛选）+ CI/构建管线取证
> 数据快照：awesome-selfhosted-data @ master（2026-11-10 tarball），主仓库 336,214 star

---

## 1. 项目概况

| 维度 | 事实 |
|---|---|
| 定位 | **不是软件，是清单**：可自托管的自由软件网络服务/Web 应用精选目录（awesome 系列） |
| 体量 | GitHub 336,214 star（全站 Top 级）；**1360 个软件条目**、84 个有效分类、95 个 tag 定义 |
| 自述 | "Self-hosting is the practice of hosting and managing applications on your own server(s) instead of consuming from SaaSS providers." |
| 官网 | https://awesome-selfhosted.net（HTML 版，推荐）；GitHub README 为 Markdown 版（legacy） |
| 协议 | 清单内容 CC-BY-SA-3.0；收录软件须为自由/开源许可证 |
| 更新 | 每日活跃：三条 CI 定时跑（死链检测/失维护检测/元数据更新），bot 自动提交 |

## 2. 解决什么问题

1. **自托管选型信息分散**：自托管生态数千个项目散落 GitHub，质量参差、死项目多。该清单提供人工策展 + 自动化质检的统一目录，解决「找什么、信不信」的问题。
2. **SaaS 依赖与数据主权焦虑**：把数据从第三方 SaaS 收回到自己服务器，清单是「替代方案地图」——每条都是某个商业服务的开源自托管替代（如 Vaultwarden↔1Password、Frigate↔云监控）。
3. **许可证混乱**：强制标注 SPDX 许可证，非自由软件隔离到 non-free.md，专有依赖标 `⚠` 反特征——一眼可判「能不能用、商用有没有坑」。
4. **清单本身会腐烂**：项目用工程化手段对抗腐烂（见 §4），这是它比一般 awesome 清单强 336k star 的根本原因。

## 3. 数据画像（实装统计，1360 条全量）

- **分类 Top5**：Miscellaneous 77 / CMS 48 / 自定义通信系统 46 / 项目管理 44 / 记账理财 42
- **平台分布**：Docker 766（56%）≫ PHP 247 > Nodejs 226 > Python 169 > Go 152 > deb 107 > K8S 81
- **许可证 Top5**：MIT 369 / AGPL-3.0 319 / GPL-3.0 232 / Apache-2.0 144 / GPL-2.0 108
- **活跃度元数据**（每条 YAML 自带，每日 bot 更新）：1162 条有 star 数；**822/1360（60%）近 90 天有正式发布**；0 条已归档（archived 会被清出）
- **Star Top10**：n8n 210k、Ollama 186k、Dify 161k、Open-WebUI 158k、Immich 119k、Stirling-PDF 96k、Home Assistant 92k、Syncthing 90k、LobeHub 85k、Hoppscotch 81k
- 11 个分类（含 Backup、Monitoring、VPN）是**空重定向类**，直接指到姊妹清单 awesome-sysadmin 对应章节——运维基建类不重复造目录。

## 4. 技术实现原理（带源码证据）

### 4.1 双仓库架构：数据与呈现分离

- 主仓库 `awesome-selfhosted`（336k star）是**构建产物**；真实数据源在 `awesome-selfhosted-data`。
- 数据仓库每条软件一个 YAML 文件（`software/<slug>.yml`，1360 个），schema 分两类：**人工只填 7 个必填键**（name / website_url / source_code_url / description / licenses / platforms / tags，1360/1360 全覆盖），**机器补全元数据键**（stargazers_count 1162 / updated_at / archived / commit_history 近12个月逐月提交数 1135 / current_release 1037）——可选键 icon_url 668、demo_url 402。
- tag 定义在 `tags/*.yml`（含 description、related_tags、redirect 外链）；许可证白名单在 `licenses.yml` / `licenses-nonfree.yml`。

### 4.2 构建管线：hecat

`hecat`（nodiscc/hecat v1.8.0，Python）是声明式数据管线引擎，`Makefile` 串起全流程：

```
import.yml          → 把旧 README.md 导入为 YAML（一次性迁移）
update-metadata.yml → 从 GitHub/GitLab API 拉 star、发布、逐月 commit 数
awesome-lint(.strict).yml → 按入选规范校验数据
url-check.yml       → 全量 URL 健康检查
export-markdown.yml → 导出单页 README.md（排除 ⊘ Proprietary 等非自由许可证）
export-html.yml     → 导出官网 HTML 站点
```

本质是「**YAML 单一事实源 → 多格式导出**」的经典静态发布架构，任何条目改动 git 可审、CI 可验。两个精巧设计：
- **许可证是导出路由开关**：同一数据源靠 `exclude_licenses` / `include_licenses` 白黑名单，同时产出「纯 FOSS 主列表」和「非自由附录 non-free.md」（14 种专有类许可证被路由到附录，含 BUSL/SSPL/CC-BY-NC 等）；
- **url_check 带 ~50 条误报豁免白名单**（DDoS 防护页 403、CI 环境超时等），`errors_are_fatal: True` 保证真死链必拦。

### 4.3 质量门禁：三条每日 CI（`.github/workflows/`，每天 22:22 UTC）

| workflow | 机制 |
|---|---|
| `check-dead-links.yml` | `make url_check`，逐条 HTTP 探测所有官网/源码/演示链接，坏链自动汇总到常设 issue（README 顶部 badge 直链，作为问题看板） |
| `check-unmaintained-projects.yml` | `make awesome_lint_strict`：`last_updated_error_days: 365 / warn_days: 186`——项目 >186 天没更新警告、>365 天报错（简单静态项目有白名单豁免，见 awesome-lint-strict.yml `last_updated_skip`，约 14 项注释"simple/no maintenance required"） |
| `daily-update-metadata.yml` | bot 拉 API 刷新 star/release/commit_history，自动 commit+push（`[bot] update projects metadata`）→ 下载图标 → 触发 build 重建导出物。即**每天一次「刷新元数据→重建站点」完整闭环** |

### 4.4 入选门槛（CONTRIBUTING.md）

- 首次发布 >4 个月、活跃维护、安装说明可用、未被重复收录；
- 必须自由/开源许可证（SPDX 标识，白名单制）；专有外部依赖标 `⚠`；
- 6-12 个月无开发、无活跃社区、持续严重安全问题的会被移除；
- 每个 tag 至少 3 个项目引用，防分类碎片化。
- 有趣细节：CONTRIBUTING.md 开头有专门的 **"AI AGENTS" 禁令段**——禁止 AI 代替人类提交 Issue/PR/代写条目，只允许解释规则和核查客观条件（2026 年开源社区对 AI 灌水的典型防御）。

## 5. 应用场景

1. **NAS/家庭服务器选型地图**（对你最相关）：按分类直接找「某类需求有哪些成熟自托管方案」，活跃度元数据（近90天发布率、commit 曲线）辅助判断项目健康度。
2. **SaaS 替代检索**：找商业产品的开源自托管替代（密码管理、网盘、笔记、监控、AI 应用栈等）。
3. **企业内部工具引进评估**：许可证字段直接可判商用合规（AGPL 对 SaaS 化分发的限制等）。
4. **技术雷达/选型报告素材**：结构化 YAML 可直接程序化消费（本次实装即证明），比爬网页可靠。
5. **工程方法论参考**：「策展型开源项目如何用 CI 反腐活」本身就是一套可借鉴的工程实践。

## 6. 应该如何应用（落地方案，按决策分档）

**选型工作流（方法论）**：
① 明确需求关键词 → ② 在官网按分类检索 → ③ 读条目三要素：许可证（商用/修改限制）、platforms（你的 NAS 能不能跑，Docker 优先）、反特征 `⚠`（是否依赖外部专有服务）→ ④ 看健康度元数据：GitHub star + 近期 release + commit_history → ⑤ 装镜像实跑验证。

**推荐短名单**（本次实跑筛选：NAS 场景 × Docker 可部署 × 开源许可证，真实命中）：

| 你的场景 | 清单内命中 | 备注 |
|---|---|---|
| 密码管理 | Vaultwarden、Passbolt、AliasVault | Vaultwarden 你已在用，验证清单口径与你的实践一致 |
| 监控录像/摄像头 AI | Frigate（MIT）、Viseron、motionEye | Frigate 本地 AI 检测，可评估替代/增强现有 surveillance 管线 |
| 文档管理 | Stirling-PDF（Apache-2.0）、PdfDing、Signature PDF | PDF 工具箱，可补 office-doc 处理链 |
| 知识管理 | SiYuan（思源笔记，AGPL）、NoteDiscovery（MCP 集成） | 与 Notion 本地化备份体系互补 |
| 远程访问 | ShellHub、Termix、Warpgate | Web 端 SSH 网关，评估是否优于现有 frp 方案 |
| 视频流 | Tube Archivist、Restreamer、SRS | YouTube 归档/推流 |

**决策分档**：
- **A 档（建议做）**：把本报告落库为知识库索引文档；选型方法论固化为工作习惯（遇到「想自托管 X」先查清单再问搜索引擎）。
- **B 档（可选）**：Frigate、Stirling-PDF 两个与现有 NAS 体系有明确交集的项目，列为候选，需要时再单独深研实装。
- **C 档（不建议）**：不需要为清单本身搭本地镜像——官网 + GitHub 已够用，本地维护成本 > 收益。

## 7. 限制与合规

- 清单本身 CC-BY-SA-3.0，引用须署名+同方式共享；收录软件许可证各异，**用之前逐条看许可证**（尤其 AGPL-3.0 占比 23%，对外提供网络服务需开源修改）。
- 清单是「入选时合格」，非实时担保——部署前仍应自查项目当前状态（好在元数据每日刷新，腐烂率低）。
- 76 条含专有/Commons-Clause 类许可证条目（多在导出时被排除或进 non-free），商用需谨慎。

## 8. 实装验证记录（本次真实执行）

- 拉取 data 仓库 tarball（5.4MB，codeload 直连成功）→ 解出 1360 个条目 YAML；
- NAS python 3.8 无 pyyaml，自写轻量解析器完成全量统计（分类/平台/许可证/star/release 活跃度）；
- 实跑「场景×Docker×许可证」结构化筛选，产出 §6 短名单（真实命中数：文档管理 17、远程访问 11、视频流 8、密码管理 5、摄像头监控 5）；
- 取证文件：`/tmp/awesome-research/data/`（Makefile、.hecat/*.yml、.github/workflows/*、CONTRIBUTING.md）。
