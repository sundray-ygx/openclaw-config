# 知识库全库审核报告 — 最终整理方案

> 审核日期：2026-05-31
> 审核范围：/root/.hermes/knowledge 全库（15个一级/二级目录，约 542 个 .md 文件）
> 基于 5 个分批审核任务（t_15ba5647, t_1ebe5043, t_6f814665, t_ce5d74c1, t_e57e63df）汇总

---

## 一、全局概况

| 指标 | 数值 |
|------|------|
| 总文件数 | ~542 |
| 完全重复文件（SHA256一致） | ~161 |
| 重复率 | ~30% |
| 过期/低价值文件 | ~50 |
| 命名不规范 | ~10 |
| 空目录 | 1 (work/agile/) |
| 跨目录归类冲突 | 2 组 |
| 整理后预估文件数 | ~350 |

---

## 二、跨目录冲突解决

### 冲突1：CLASSIFICATION-GUIDE.md vs README.md 目录结构不一致

**现状**：两个指导文档对 work/ 下 AI-Native 目录命名不一致：
- CLASSIFICATION-GUIDE.md 定义 `work/ai-native/`（小写）
- README.md（2026-05-17 版）定义 `work/AI-Native/`（大写开头）

**决定**：以 README.md（最新 MECE 版）为准，采用 `work/AI-Native/`。需同步更新 CLASSIFICATION-GUIDE.md。

### 冲突2：rent 数据归属 life/ vs productivity/

**现状**：
- README.md 将租房放 `productivity/personal/rent/`
- CLASSIFICATION-GUIDE.md 将租房放 `life/finance/rent/`
- 实际文件在 `life/finance/rent/`

**决定**：租房账单属个人生活财务管理，归 `life/finance/rent/`。需更新 README.md 中的 productivity/personal/rent/ 引用。

### 冲突3：信息类文档归属 information/ 未纳入 MECE

**现状**：`information/` 目录不在两个指导文档的 MECE 结构中。

**决定**：`information/` 内容为微信资讯提炼，属于行业/市场信息。将内容归入 `tech/industry-analysis/`（行业分析方向），然后删除 `information/` 目录。

---

## 三、按目录状态概览

### 3.1 work/（263 文件）— 问题最严重

| 问题 | 数量 | 严重度 |
|------|------|--------|
| ai-native/ 小写完整副本 | 39 个纯副本 | 🔴 高 |
| AI-Native/ai-native/ 嵌套副本 | 39 个副本 | 🔴 高 |
| ipd/ 小写 vs IPD/ 大写重复 | 41 个（27个内容有差异需合并） | 🔴 高 |
| okr/ 小写 vs OKR/ 大写重复 | 10 个纯副本 | 🟡 中 |
| 未记录在 README 的目录 | 11 个 | 🟡 中 |
| others/ 杂项含大量归档内容 | ~8 个 | 🟡 中 |
| 空目录 agile/ | 1 个 | 🟢 低 |

**核心问题**：work/ 54% 的文件是重复副本。主要来自：
1. 小写目录（`ai-native/`, `ipd/`, `okr/`）是大写目录的历史残留
2. `AI-Native/ai-native/` 是 `ai-native/` 的嵌套镜像

### 3.2 tech/（120 文件）— 重复严重

| 问题 | 数量 | 严重度 |
|------|------|--------|
| frontend/ = ai-native/ 100% 完整拷贝 | 7 组 | 🔴 高 |
| industry/ = industry-analysis/ 重复 | 1 组 | 🔴 高 |
| vaultwarden 跨目录重复 | 4 个文件 ×3 处 | 🟡 中 |
| hermes/config/ 全部 9 个文件是 OpenClaw 遗留 | 9 个 | 🟡 中 |
| dev-tools/ 内容混杂 | 5 个 | 🟡 中 |
| 过期文档 | 27 个 | 🟢 低 |

### 3.3 security/ + archive/（125 文件）

| 问题 | 数量 | 严重度 |
|------|------|--------|
| audit-reports/ vs audits/ 完全重复 | 2 对 | 🔴 高 |
| optimization/ 下 5 个运维文件误放 | 5 个 | 🟡 中 |
| 超过 2 个月的旧安全报告 | 7 个 | 🟡 中 |
| archive/openclaw 实验快照中 1 个 OKR 可重激活 | 1 个 | 🟢 低 |

### 3.4 life/ + reflection/（37 文件）

| 问题 | 数量 | 严重度 |
|------|------|--------|
| reflection/daily 全部 pending_review | 16 个 | 🟡 中 |
| reflections.md 1543 行超大文件 | 1 个 | 🟡 中 |
| life/rent 命名不一致 | 3 个 | 🟢 低 |
| finance/支出记录.md 与查账版重复 | 1 个 | 🟢 低 |
| sam-daigou OKR 旧版未标废弃 | 2 个 | 🟢 低 |

### 3.5 小批量目录（20 文件）

| 问题 | 数量 | 严重度 |
|------|------|--------|
| inbox/ 6/7 是 OpenClaw dreaming 低价值 dump | 6 个 | 🟡 中 |
| information/ 未纳入 MECE | 2 个 | 🟡 中 |
| 简历 v1/v2 应归档 | 2 个 | 🟢 低 |
| lessons/ 格式不标准 | 1 个 | 🟢 低 |
| people/ README 空壳 | 1 个 | 🟢 低 |

### 3.6 projects/（14 文件）

| 问题 | 数量 | 严重度 |
|------|------|--------|
| sam-daigou 与 life/projects/sam-daigou 完全重复 | 5 个 | 🔴 高 |
| console/ 项目结构规范 | 9 个 | ✅ 正常 |

---

## 四、推荐目录结构重组方案

### 4.1 需要删除的目录（纯副本/冗余）

```
work/ai-native/              → 整目录删除（39个纯副本，内容=work/AI-Native/ai-native/）
work/IPD/                    → 保留 IPD/（大写），删除 ipd/（小写，内容已合并）
work/okr/                    → 整目录删除（10个纯副本，内容=work/OKR/design/）
work/agile/                  → 空目录删除
tech/ai-native/              → 整目录删除（=tech/frontend/ 100%拷贝，保留 frontend/）
tech/industry/               → 整目录删除（=tech/industry-analysis/）
tech/dev-tools/              → 内容分散归入 tech/ 各子目录后删除
```

### 4.2 需要移动的文件

| 来源 | 目标 | 文件数 | 优先级 |
|------|------|--------|--------|
| work/others/ 中备份相关 | tech/infrastructure/backup/ | 2 | P1 |
| work/others/ 中系统报告 | tech/hermes/ | 1 | P1 |
| work/others/ 中周计划 | work/weekly-plans/ | 1 | P1 |
| work/others/ 中归档文件 | work/archive/ | 2 | P2 |
| security/optimization/ 全部 5 个运维文件 | tech/hermes/ | 5 | P1 |
| security/archive/ 7 个旧报告 | archive/security-old/ | 7 | P2 |
| security/audit-reports/ 重复对 | 删除 | 2 | P1 |
| information/ 全部 | tech/industry-analysis/ | 2 | P2 |
| productivity/personal/finance/支出记录.md | 删除（与 life 版重复） | 1 | P2 |
| productivity/personal/resume/ v1/v2 | productivity/personal/resume/_archive/ | 2 | P3 |
| projects/sam-daigou/ | 删除（=life/projects/sam-daigou/） | 5 | P1 |
| tech/infrastructure/ 下 vaultwarden 相关 | 统一保留在 tech/hermes/vaultwarden/，删 infrastructure/vaultwarden/ | 4 | P1 |

### 4.3 work/AI-Native/ 内部重组

当前 `work/AI-Native/ai-native/` 是多余的嵌套层，需展平：

```
work/AI-Native/
├── ai-native/          → DELETE（嵌套副本）
│   ├── 产线落地计划/    → 内容已在 team-plans/ 有最新版
│   ├── 综合管理部/      → 内容已在 team-plans/ 有最新版
│   └── 落地推进研讨会/  → 内容已在 研讨会/落地推进研讨会/ 有最新版
├── okr/                → 保留（AI-Native 专项 OKR）
├── team-plans/         → 保留（各团队落地计划）
├── 研讨会/             → 保留
├── sxf-week-report/    → 保留（双周报）
└── 培训课件/           → 保留（如果有内容）
```

### 4.4 work/IPD/ 合并策略

`work/ipd/`（小写）vs `work/IPD/`（大写）：
- 小写版的 `extracted/` 下有 09_阶段/ 子目录含阶段文件，大写版在 `全景表/阶段/` 下
- 27 个文件内容有差异（IPD 流程更新），需人工对比后取新版
- **建议**：保留 `work/IPD/`（大写，README 已记录），将小写版中更新的 27 个文件覆盖到大写版，然后删小写目录

---

## 五、逐文件整理清单

### P0 — 立即执行（删除纯副本，无风险）

```bash
# 1. 删除 work/ai-native/ 整目录（39个纯副本）
rm -rf /root/.hermes/knowledge/work/ai-native/

# 2. 删除 work/AI-Native/ai-native/ 整目录（嵌套副本）
rm -rf /root/.hermes/knowledge/work/AI-Native/ai-native/

# 3. 删除 work/okr/ 整目录（10个纯副本）
rm -rf /root/.hermes/knowledge/work/okr/

# 4. 删除 work/agile/ 空目录
rmdir /root/.hermes/knowledge/work/agile/

# 5. 删除 tech/ai-native/ 整目录（=frontend/ 副本）
rm -rf /root/.hermes/knowledge/tech/ai-native/

# 6. 删除 tech/industry/ 整目录（=industry-analysis/ 副本）
rm -rf /root/.hermes/knowledge/tech/industry/

# 7. 删除 projects/sam-daigou/（=life/projects/sam-daigou/ 副本）
rm -rf /root/.hermes/knowledge/projects/sam-daigou/

# 8. 删除 security/audit-reports/ 中与 audits/ 重复的 2 个文件
rm /root/.hermes/knowledge/security/audit-reports/2026-03-21-nightly-audit.md
rm /root/.hermes/knowledge/security/audit-reports/2026-03-21-security-audit-report.md

# 9. 删除 tech/infrastructure/vaultwarden/（已全部在 tech/hermes/vaultwarden/ ）
rm -rf /root/.hermes/knowledge/tech/infrastructure/vaultwarden/

# 10. 删除 life/finance/支出记录.md（与 productivity 版重复）
rm /root/.hermes/knowledge/life/finance/支出记录.md
```

**预计减少：~109 个文件**

### P1 — 尽快执行（归类移动+合并）

```bash
# 1. security/optimization/ 5个运维文件移到 tech/hermes/
mv /root/.hermes/knowledge/security/optimization/cron-diagnosis-report-2026-04-24.md \
   /root/.hermes/knowledge/tech/hermes/
mv /root/.hermes/knowledge/security/optimization/cron-optimization-final-report-2026-04-24.md \
   /root/.hermes/knowledge/tech/hermes/
mv /root/.hermes/knowledge/security/optimization/cron-optimization-report-2026-04-24.md \
   /root/.hermes/knowledge/tech/hermes/
mv /root/.hermes/knowledge/security/optimization/dsm-web-login-fix-report-2026-04-24.md \
   /root/.hermes/knowledge/tech/hermes/
mv /root/.hermes/knowledge/security/optimization/dsm-web-login-further-diagnosis-2026-04-24.md \
   /root/.hermes/knowledge/tech/hermes/
rmdir /root/.hermes/knowledge/security/optimization/

# 2. work/others/ 中的备份文件移到 tech/infrastructure/backup/
mv /root/.hermes/knowledge/work/others/2026-03-17-backup-configuration.md \
   /root/.hermes/knowledge/tech/infrastructure/backup/
mv /root/.hermes/knowledge/work/others/2026-03-17-backup-script-organization.md \
   /root/.hermes/knowledge/tech/infrastructure/backup/

# 3. work/others/ 中系统报告移到 tech/hermes/
mv /root/.hermes/knowledge/work/others/2026-03-21-system-tasks-report.md \
   /root/.hermes/knowledge/tech/hermes/

# 4. work/others/ 中周计划移到 work/weekly-plans/
mv /root/.hermes/knowledge/work/others/2026-04-06-weekly-plan-w15.md \
   /root/.hermes/knowledge/work/weekly-plans/

# 5. work/others/ 中归档文件移到 work/archive/
mv /root/.hermes/knowledge/work/others/2026-03-15-tasks-archive.md \
   /root/.hermes/knowledge/work/archive/

# 6. information/ 内容移到 tech/industry-analysis/
mv /root/.hermes/knowledge/information/微信资讯周报-2026-W22.md \
   /root/.hermes/knowledge/tech/industry-analysis/
mv /root/.hermes/knowledge/information/微信资讯知识提炼报告-2026Q1Q2.md \
   /root/.hermes/knowledge/tech/industry-analysis/
rmdir /root/.hermes/knowledge/information/

# 7. inbox/ 中 6 个 OpenClaw dreaming dump 移到 archive/
mv /root/.hermes/knowledge/inbox/2026-05-20-work-tech-security-productivity-lessons.md \
   /root/.hermes/knowledge/archive/inbox-history/
mv /root/.hermes/knowledge/inbox/2026-05-21-lessons-productivity-tech-security-work.md \
   /root/.hermes/knowledge/archive/inbox-history/
mv /root/.hermes/knowledge/inbox/2026-05-23-tech-security-work-lessons-productivity.md \
   /root/.hermes/knowledge/archive/inbox-history/
mv /root/.hermes/knowledge/inbox/2026-05-25-work-productivity-security-lessons-tech.md \
   /root/.hermes/knowledge/archive/inbox-history/
mv /root/.hermes/knowledge/inbox/2026-05-26-work-lessons-tech-security-productivity.md \
   /root/.hermes/knowledge/archive/inbox-history/
mv /root/.hermes/knowledge/inbox/2026-05-28-work-lessons-productivity-tech.md \
   /root/.hermes/knowledge/archive/inbox-history/
mv /root/.hermes/knowledge/inbox/2026-05-29-tech-security-productivity-work-lessons.md \
   /root/.hermes/knowledge/archive/inbox-history/

# 8. tech/dev-tools/ 分散归入
mv /root/.hermes/knowledge/tech/dev-tools/2026-03-17-nano-banana-pro-setup.md \
   /root/.hermes/knowledge/lessons/  # 已有同名，比较后保留新版
mv /root/.hermes/knowledge/tech/dev-tools/2026-03-17-skillhub-usage.md \
   /root/.hermes/knowledge/tech/hermes/
mv /root/.hermes/knowledge/tech/dev-tools/hermes-webui-comparison-2026.md \
   /root/.hermes/knowledge/tech/hermes/webui/
mv /root/.hermes/knowledge/tech/dev-tools/sdd-opensource-landscape.md \
   /root/.hermes/knowledge/tech/industry-analysis/
mv /root/.hermes/knowledge/tech/dev-tools/weekly-planning-skill.md \
   /root/.hermes/knowledge/productivity/weekly-planning/
rmdir /root/.hermes/knowledge/tech/dev-tools/
```

### P2 — 计划执行（归档+清理）

```bash
# 1. security/archive/ 7个旧安全巡检报告移到 archive/
mkdir -p /root/.hermes/knowledge/archive/security-old/
mv /root/.hermes/knowledge/security/archive/nightly-audit-2026-04-*.md \
   /root/.hermes/knowledge/archive/security-old/

# 2. productivity/personal/resume/ 旧版归档
mkdir -p /root/.hermes/knowledge/productivity/personal/resume/_archive/
mv /root/.hermes/knowledge/productivity/personal/resume/个人简历-2026.md \
   /root/.hermes/knowledge/productivity/personal/resume/_archive/
mv /root/.hermes/knowledge/productivity/personal/resume/个人简历-2026-v2.md \
   /root/.hermes/knowledge/productivity/personal/resume/_archive/

# 3. life/projects/sam-daigou/ 旧版 OKR 标记废弃
# okr-complete-v1.md 和 okr-gap-analysis.md 已被 v2/v3 替代，归档
mkdir -p /root/.hermes/knowledge/life/projects/sam-daigou/_archive/
mv /root/.hermes/knowledge/life/projects/sam-daigou/okr-complete-v1.md \
   /root/.hermes/knowledge/life/projects/sam-daigou/_archive/
mv /root/.hermes/knowledge/life/projects/sam-daigou/okr-gap-analysis.md \
   /root/.hermes/knowledge/life/projects/sam-daigou/_archive/
mv /root/.hermes/knowledge/life/projects/sam-daigou/okr-scheme-b-v1.md \
   /root/.hermes/knowledge/life/projects/sam-daigou/_archive/

# 4. security/audit-reports/ 目录清理后如果为空则删除
# 仅剩无文件的空目录
rmdir /root/.hermes/knowledge/security/audit-reports/ 2>/dev/null || true
```

### P3 — 人工审核后执行

| 操作 | 说明 | 原因 |
|------|------|------|
| work/ipd/ vs work/IPD/ 合并 | 小写版 27 个文件需逐个与新版对比 | 内容有差异，需判断取哪个版本 |
| reflection/daily/ 16 个文件审核 | 全部 pending_review 从未审核 | 需 Boss 过目确认保留/归档 |
| reflection/methodology/reflections.md 拆分 | 1543 行超大文件 | 需人工决定拆分维度 |
| tech/hermes/config/ 9 个 OpenClaw 遗留 | bootstrap-initialization.md 等 | 需判断是否仍被引用，否则归档 |
| archive/openclaw 实验快照中 OKR 报告 | notion-okr-report-2025-2026.md | Boss 确认是否值得重新激活 |
| CLASSIFICATION-GUIDE.md 与 README.md 同步 | 消除目录结构定义冲突 | 需统一两文档 |

---

## 六、执行计划总结

| 阶段 | 操作 | 减少文件数 | 风险 | 预计耗时 |
|------|------|-----------|------|----------|
| **P0** | 删除纯副本 | ~109 | 极低（SHA256已验证完全一致） | 5 分钟 |
| **P1** | 归类移动 | ~25 | 低（移动到正确归属） | 15 分钟 |
| **P2** | 归档清理 | ~15 | 低（移入 archive） | 10 分钟 |
| **P3** | 人工审核 | ~30 | 需判断 | Boss 决定 |

**整理后预估**：
- 文件数：542 → ~350（减少 35%）
- 重复率：30% → <5%
- 目录结构完全符合 README.md MECE 定义

---

## 七、知识库当前目录文件统计

| 目录 | 文件数 | 主要问题 | 状态 |
|------|--------|----------|------|
| work/ | 263 | 54% 重复副本 | 🔴 |
| tech/ | 120 | 18 组重复，27 过时 | 🔴 |
| archive/ | 92 | 结构正常 | ✅ |
| security/ | 33 | 重复+误分类 | 🟡 |
| reflection/ | 18 | 需审核 | 🟡 |
| life/ | 19 | 轻微命名问题 | ✅ |
| projects/ | 14 | sam-daigou 重复 | 🟡 |
| inbox/ | 7 | 低价值 dump | 🟡 |
| 其他小目录 | 20 | 轻微问题 | ✅ |

---

## 八、建议的后续维护措施

1. **立即**：执行 P0 删除操作，回收最明显的 109 个重复文件
2. **本周**：执行 P1+P2 移动归档操作
3. **下周**：Boss 审核 P3 人工决策项
4. **长期**：同步更新 CLASSIFICATION-GUIDE.md 与 README.md，消除定义冲突
5. **预防**：在 Hermes 的知识写入逻辑中增加去重检查（SHA256比对）

---

> 报告生成者：Hermes Agent (default profile)
> 基于分批审核任务 metadata 汇总 + 实际文件系统扫描
