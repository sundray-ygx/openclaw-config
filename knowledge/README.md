# Knowledge 知识库

Hermes Agent 持久性知识的结构化存储，遵循 MECE 原则。

> **核心原则**：每个知识恰好属于一个目录，所有知识都有归属。
> **分类维度**：按「知识领域」划分，与「内容格式」正交。
> **最后更新**：2026-06-01（P3 审核后全面更新）

---

## 目录结构

```
knowledge/
│
├── work/                            💼 工作业务知识
│   ├── AI-Native/                       AI-Native 专项
│   │   ├── okr/                             OKR / 里程碑汇总（各产线AI-Native OKR）
│   │   ├── team-plans/                      各团队落地执行计划
│   │   ├── sxf-week-report/                 AI-Native 双周报
│   │   ├── 研讨会/                          所有研讨会
│   │   │   ├── 第二次研讨会/                     第二次研讨会方案/模板/通知
│   │   │   └── 落地推进研讨会/                   第三次落地推进研讨会
│   │   │       └── 各产线预填模板内容/              产线预填材料
│   │   └── 培训课件/                         独立培训 PPT（含 output/）
│   ├── OKR/                             通用 OKR
│   │   ├── design/                          OKR 方法论 / 设计迭代（v1-v6）
│   │   ├── data/                            各产线 OKR 原始数据 (xlsx)
│   │   └── org/                             组织架构相关
│   ├── IPD/                             IPD 流程
│   │   ├── 全景表/                           IPD 全景表拆解（流程/权责/阶段）
│   │   │   └── 阶段/                             DCP/TR/MR/SR 阶段详解
│   │   ├── 项目管理/                         项目管理工具（计划/风险/汇总）
│   │   ├── 模板/                             原始 xlsx/docx 模板
│   │   └── 参考资料/                         流程图等
│   ├── collaboration/                   跨团队协同问题汇总
│   ├── quality/                         质量运营会议纪要
│   ├── develop-resumes/                 校招候选人材料
│   ├── bp/                              BP 战略规划
│   ├── plans/                           工作计划
│   ├── weekly-plans/                     周计划
│   ├── archive/                         过期工作文档
│   └── README.md
│
├── life/                            🏠 个人生活
│   ├── finance/                         财务管理
│   │   └── rent/                            租金账单（13B402、16A503）
│   │       ├── data/                            月度账单 JSON
│   │       └── reports/                         月度/季度/年度报告
│   └── projects/                        个人项目
│       └── sam-daigou/                      山姆代购项目
│
├── projects/                        📁 跨领域项目知识库
│   ├── console/                         Console 个人数字中心
│   │   ├── 01-research/                     调研报告
│   │   ├── 02-requirements/                 需求规格
│   │   ├── 03-design/                       架构设计
│   │   └── 04-implementation/               实施计划
│   └── bill-migration/                  账单系统迁移
│
├── tech/                            🔧 技术知识
│   ├── hermes/                           Hermes / OpenClaw 平台
│   │   ├── migration/                        迁移 / 升级报告
│   │   ├── vaultwarden/                      Vaultwarden 部署全系列
│   │   ├── webui/                            Console / WebUI 设计报告
│   │   └── *.md                              平台零散技术文档
│   ├── infrastructure/                   基础设施
│   │   ├── backup/                           备份配置
│   │   ├── setup/                            初始化脚本
│   │   └── singbox/                          sing-box 代理
│   ├── frontend/                         前端技术方案
│   │   └── _archive/                         废弃前端文档
│   ├── data-pipeline/                    数据管道
│   │   └── health/                           健康数据采集（iOS 快捷指令）
│   ├── cospowers/                        cospowers 插件解剖文档
│   │   ├── architecture/                     架构分析（7篇）
│   │   ├── getting-started/                  入门指南（7篇）
│   │   └── hermes-adaptation/                Hermes 适配方案（5篇）
│   ├── openhuman/                        OpenHuman 部署文档
│   ├── industry-analysis/                行业分析
│   ├── openclaw/                         OpenClaw 遗留技术文档
│   └── README.md
│
├── security/                        🔒 安全知识
│   ├── audits/                           安全审计报告
│   ├── config-checks/                    配置安全检查
│   ├── hardening/                        安全加固指南
│   └── scans/                            敏感数据扫描
│
├── productivity/                    📈 效率提升 / 个人事务
│   ├── personal/                         个人事务
│   │   ├── finance/                          个人财务记录
│   │   └── resume/                           个人简历（含 _archive/）
│   └── weekly-planning/                  周计划方法论（含 SKILL）
│
├── reflection/                      🟠 反思与方法论
│   ├── daily/                           每日反思归档（历史，已归档到 archive/）
│   └── methodology/                     反思方法论与改进指南
│
├── lessons/                         📝 经验教训（跨领域通用教训）
│   └── YYYY-MM-DD-title.md
│
├── people/                          👤 人物信息
│   └── person-name.md
│
├── inbox/                           📥 待分类缓冲区（应尽快清空）
│
└── archive/                         📦 全局归档（不再活跃的历史知识）
    ├── inbox-history/                    OpenClaw 每日知识 dump + 日复盘归档
    ├── openclaw-config/                  OpenClaw 遗留配置文档（9个）
    ├── openclaw-multi-agents-experiment/  OpenClaw 多代理实验残留
    ├── security-old/                     旧安全巡检报告
    └── CLASSIFICATION-GUIDE-OLD.md       旧版分类指南（已废弃）
```

---

## MECE 验证

### 一级目录（知识领域）

| 目录 | 定义 | 包含 | 不包含 |
|------|------|------|--------|
| **work** | 工作业务 | OKR、周计划、AI-Native、IPD、质量运营、协同 | 纯技术方案 |
| **life** | 个人生活 | 财务管理、租金账单、个人项目 | 工作事务、技术文档 |
| **projects** | 跨领域项目 | Console 数字中心、账单迁移 | 通用工作文档 |
| **tech** | 纯技术知识 | 平台、基础设施、前端、数据管道、cospowers | 工作业务文档 |
| **security** | 安全领域 | 审计、扫描、加固、配置检查 | 非安全类技术 |
| **productivity** | 效率/个人 | 个人简历、周计划方法 | 租房账单（life/） |
| **reflection** | 反思方法论 | 日复盘归档、改进方法论 | 具体技术/工作内容 |
| **lessons** | 跨领域教训 | 提炼后的通用经验 | 某领域专属知识 |
| **people** | 人物信息 | 联系人、关系网络 | 其他一切 |
| **archive** | 历史归档 | 不再活跃的知识、实验残留、旧配置 | 需要日常访问的内容 |

### 二级目录（领域细分）

| 一级 | 二级 | 定义 | 与兄弟目录的边界 |
|------|------|------|------------------|
| work | AI-Native | AI-Native 专项所有材料 | OKR方法论放 work/OKR/ |
| work | OKR | OKR 定义/方法论/数据 | AI-Native的OKR放 AI-Native/okr/ |
| work | IPD | IPD 流程与项目管理 | 通用项目管理方法也放这里 |
| work | collaboration | 跨团队协同问题汇总 | 质量运营放 quality/ |
| work | quality | 各产线质量运营会议纪要 | 通用质量问题放 IPD/ |
| work | weekly-plans | 周计划 | 日报已归入 archive/ |
| life | finance/rent | 租金账单管理 | 个人消费记录放 productivity/ |
| life | projects | 个人副业项目 | 跨领域项目放 projects/ |
| tech | hermes | Hermes/OpenClaw 平台技术 | 基础设施放 infrastructure/ |
| tech | infrastructure | NAS/ECS/网络基础设施 | 平台迁移放 hermes/migration/ |
| tech | frontend | 前端技术方案 | 平台 WebUI 放 hermes/webui/ |
| tech | data-pipeline | 数据采集/处理管道 | 数据分析放对应领域 |
| tech | cospowers | cospowers 插件解剖文档 | 通用工具文档放 tech/ |
| tech | industry-analysis | 行业分析报告 | 公司竞分析放 work/ |
| security | audits | 安全审计/系统安全报告 | 过期审计放 archive/ |
| security | config-checks | 配置合规检查 | 加固方案放 hardening/ |
| security | hardening | 安全加固实施指南 | 审计发现放 audits/ |
| security | scans | 敏感数据/漏洞扫描 | 扫描后的修复放 hardening/ |
| productivity | personal/resume | 个人简历 | 工作总结放 work/ |
| productivity | weekly-planning | 周计划方法论/模板 | 具体周计划放 work/weekly-plans/ |
| reflection | methodology | 反思方法论与改进指南 | 日复盘已归档到 archive/ |

### 三级目录关键边界

| 路径 | 定义 | 判断规则 |
|------|------|----------|
| work/AI-Native/okr/ | AI-Native 专项的 OKR/里程碑 | 仅限 AI-Native 相关 |
| work/AI-Native/team-plans/ | 各团队 AI-Native 落地计划 | 含执行计划，不含 OKR 定义 |
| work/AI-Native/研讨会/ | 所有 AI-Native 研讨会材料 | 按研讨会名称建子目录 |
| work/OKR/design/ | OKR 方法论/设计迭代草稿 | v1-v6 设计稿、路线图 |
| work/OKR/data/ | 各产线 OKR 原始 xlsx | 仅放原始数据文件 |
| work/OKR/org/ | 组织架构/职责定义 | 与 OKR 设计关联的组织文档 |
| work/IPD/全景表/ | IPD 流程全景拆解 | 从全景表提取的结构化文档 |
| work/IPD/模板/ | IPD 原始模板文档 | xlsx/docx 模板文件 |
| work/IPD/项目管理/ | 项目管理工具模板 | 计划/风险/汇总 |
| life/finance/rent/ | 租金账单管理（两套房） | 13B402 收租 + 16A503 缴租 |
| tech/hermes/migration/ | 平台迁移/升级报告 | 一次性迁移事件记录 |
| tech/hermes/vaultwarden/ | Vaultwarden 部署全系列 | 从部署到 SSL 修复的完整记录 |
| tech/hermes/webui/ | Console/WebUI 设计报告 | 平台管理界面相关设计 |
| tech/cospowers/ | cospowers 插件解剖 | 架构分析、入门指南、适配方案 |

---

## 文件命名规范

| 类型 | 格式 | 示例 |
|------|------|------|
| 日期类文档 | `YYYY-MM-DD-title.md` | `2026-05-09-ssh-hardening.md` |
| 人物文档 | `person-name.md` | `zhang-san.md` |
| 项目文档 | `README.md` 或 `YYYY-MM-DD-title.md` | `README.md` |
| 说明文档 | `topic-name.md` | `frp-config.md` |
| Office 文档 | 保持原名 | `信锐研发体系ORK.docx` |

---

## 文件存放决策树

```
新文件产生
│
├─ 不确定放哪？→ 按下方规则判断后直接归位
│
├─ 跟公司/团队业务相关？
│  ├─ AI-Native 专项？
│  │  ├─ OKR/里程碑？→ work/AI-Native/okr/
│  │  ├─ 团队落地计划？→ work/AI-Native/team-plans/
│  │  ├─ 研讨会材料？→ work/AI-Native/研讨会/{研讨会名}/
│  │  ├─ 双周报？→ work/AI-Native/sxf-week-report/
│  │  └─ 培训课件？→ work/AI-Native/培训课件/
│  ├─ OKR 方法论/数据？
│  │  ├─ 设计迭代？→ work/OKR/design/
│  │  ├─ 原始 xlsx？→ work/OKR/data/
│  │  └─ 组织架构？→ work/OKR/org/
│  ├─ IPD 流程？→ work/IPD/
│  │  ├─ 全景表内容？→ work/IPD/全景表/
│  │  ├─ 模板文档？→ work/IPD/模板/
│  │  └─ 项目管理？→ work/IPD/项目管理/
│  ├─ 跨团队协同？→ work/collaboration/
│  ├─ 质量运营？→ work/quality/
│  ├─ 周计划？→ work/weekly-plans/
│  └─ 通用工作文档？→ work/
│
├─ 个人生活？
│  ├─ 租金账单？→ life/finance/rent/
│  └─ 个人副业项目？→ life/projects/{项目名}/
│
├─ 跨领域项目？→ projects/{项目名}/
│
├─ 纯技术知识？
│  ├─ 安全相关？→ security/（按类型选子目录）
│  ├─ Hermes 平台？
│  │  ├─ 迁移/升级？→ tech/hermes/migration/
│  │  ├─ Vaultwarden？→ tech/hermes/vaultwarden/
│  │  ├─ WebUI/Console？→ tech/hermes/webui/
│  │  └─ 其他平台文档？→ tech/hermes/
│  ├─ cospowers 相关？→ tech/cospowers/
│  ├─ 基础设施？→ tech/infrastructure/
│  ├─ 前端技术？→ tech/frontend/
│  ├─ 行业分析？→ tech/industry-analysis/
│  └─ 其他技术？→ tech/ 对应子目录
│
├─ 个人事务/效率方法论？→ productivity/
│  ├─ 个人简历？→ productivity/personal/resume/
│  └─ 周计划方法？→ productivity/weekly-planning/
│
├─ 反思/方法论？→ reflection/methodology/
├─ 跨领域经验教训？→ lessons/
├─ 人物信息？→ people/
└─ 过期/历史？→ archive/
```

---

## 自动归档机制

| 任务 | 频率 | 脚本 | 说明 |
|------|------|------|------|
| 知识库自动归档 | 每天 01:00 | `scripts/utils/knowledge_auto_archive.py` | 扫描昨日日志 + 清理超期文件 |

---

## 维护规则

1. **禁止创建新的一级目录**（当前 11 个已 MECE）
2. **禁止 inbox 暂存模式**（新文件按决策树直接归位）
3. **新二级/三级目录需 Boss 审批**（防止目录膨胀）
4. 每次 AI 产生新文件时，按决策树直接写入对应目录
5. 定期检查是否有过期文件需要归档
6. 保持命名规范一致
7. README.md 为唯一目录定义文档（CLASSIFICATION-GUIDE.md 已废弃）
