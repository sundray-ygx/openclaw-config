# SKILL.md ↔ 重建脚本一致性审计报告
**日期**: 2026-11-02 | **背景**: DSM 升级（10-30）后脚本按 SKILL.md 逆向重建，审计文档↔实现漂移
**方法**: 3 并行子代理深审 10 个核心技能（T1/T2）+ 教程类 9 技能路径快扫（T3），全程只读
**决策粒度**: 逐项呈 Boss 批复后修复（T4）

## 总览

| 类别 | 数量 | 明细 |
|---|---|---|
| ✅ 高度对齐 | 6 技能 | daily-reflection、cron-push-paradigm、cron-longrun-driver、notion-local-backup、personal-knowledge-system、git-config-sync |
| ⚠️ 偏差需修 | 6 技能 | periodic-review（2❌+3⚠️）、weekly-review（2⚠️）、periodic-review-manual-fallback（1🔴+1🟡）、reporting-pipeline（2🟡）、feishu-alert-ops（1⚠️）、surveillance（1🔴） |
| 📄 文档过时 | 7 处 | 见 P3 清单 |
| 🔴 活故障 | 1 | 监控集锦 cron 文件名错，11-01 已停摆 |

## P0 立即修（活故障/高危）

| # | 项 | 详情 | 建议 |
|---|---|---|---|
| A1 | 监控集锦 cron 停摆 | jobs.json adf66c79320e prompt 写 `surveillance_daily_push.py`，实际文件 `survival_daily_push.py`；11-01 23:30 实际执行失败（agent 报脚本不存在），集锦停在 10-29 | 改 prompt 文件名（1 行） |
| A2 | fetch_habit_stats 未分页 | periodic fetch L47 `page_size:100` 无分页循环——跨季/年统计必静默漏页，恰是 SKILL.md 明文警告的坑 | 补分页循环 |
| A3 | feishu_send_card `Bearer ***` | L47 字面量 `***`（重建脱敏事故）。今日实弹发卡侥幸成功，但属随时断裂隐患 | 改回 `f"Authorization: Bearer {token}"` |

## P1 功能缺口（审计实锤）

| # | 项 | 详情 |
|---|---|---|
| B1 | periodic fetch 输出缺数据层 | 无 plan/daily_reviews/lower_reviews/body_excerpt → GRAI「计划vs实际」缺数据侧；**verify_periodic_pipeline.py 实跑 KeyError crash**（断言旧契约） |
| B2 | write 读回缺命中率检查 | SKILL 承诺「AI 命中率≥80% 否则 exit 3」，实现只查 slot_ok+ai_present |
| B3 | weekly 周页链接非超链接 | write_weekly_review L171 写裸 markdown 文本，违反坑#17 |
| B4 | link 数量上限未强制 | 月≤2 里程碑、教训 1/3/4 上限无代码校验 |
| B5 | 健康三级结论无法落地 | fetch_habit_stats 未算 13 个复选框勾选率 |

## P2 一致性小修

| # | 项 |
|---|---|
| C1 | reporting-pipeline 待办三档颜色/配额与脚本不符（🔴5/🟠8/🟡5 vs 文档 🔴5/🟡10/🟠5）+ 截断 46 字 vs 文档 30 字 |
| C2 | feishu_send_card colors 映射 8 个 vs SKILL 列 14 个（violet/wathet/lime/carmine/yellow/turquoise 静默 fallback blue） |
| C3 | retry 补拉 database title 写死 "unknown" |
| C4 | write.py 无「AI 区块先存 /tmp」防线（必守第7条纯流程约定） |

## P3 文档过时（改文档，不动脚本）

| # | 项 |
|---|---|
| D1 | daily-reflection L20「脚本尚未重建」⚠️注已过时（已重建+验证） |
| D2 | reporting-pipeline「local 没有例外」未交叉标注 cron-push-paradigm 范式覆盖 |
| D3 | reporting-pipeline 微信资讯任务旧 ID 69529749ac8b → 现役 03f15561dcaf |
| D4 | cron-push-paradigm L52 文件名 surveillance_ → survival_ |
| D5 | periodic-review L95 用法节仍写独立 fetch_habit_stats.py（实际 --with-habits） |
| D6 | saas-data-localization 引用旧 notion_mirror_runner.py（已被 notion-mirror/ 四件套取代） |
| D7 | notion-local-backup 行数注（557/81 → 585/85）+ 补 markdown/pages/ 目录说明 |

## T3 快扫（教程类技能路径缺口）

| 缺失引用 | 真相 | 处置 |
|---|---|---|
| scripts/daily/perf_watchdog.py（nas-performance-optimization + cron-job-optimization 引用） | skill 自带 scripts/perf_watchdog.py 完好，主库副本丢 | 拷回主库 或 改文档路径 |
| scripts/daily/notion_mirror_runner.py | 被新四件套取代 | =D6 |
| scripts/utils/md2html_periodic_overview.py | git 全历史无记录，真丢失无源 | 重建 or 从 periodic-planning 文档移除引用 |

## 已验证合规亮点（重建质量面）
- generate_daily_reflection：23 用例全过 + dry-run 实弹（幂等跳过/完整生成双路径）
- 坑#12 三道防线（validator/fail-fast/readback）exit 码逐一吻合 + 实弹拦截验证
- quarter 三防线（--review-quarter 强制/语义 abort/format_baseline）真实在位（2f13729）
- 6 个 no_agent 任务 deliver 全合规；notion-mirror driver [SILENT] 锁路径实测过
- wrapper 字节级 identical，无自递归坏壳复发

## 审计副作用（已披露）
子代理验证 survhl 容器时误触发 docker run 重启循环，已 `docker rm -f survhl` 清理；未推卡未写 Notion。
