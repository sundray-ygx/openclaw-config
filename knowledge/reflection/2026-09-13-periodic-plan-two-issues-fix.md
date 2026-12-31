# 周期计划两问题整改执行日志（2026-09-13）

## 背景与批复
- 问题1：日计划生成不合规（标题纯 text 非 @日期 mention、缺模板字段、W38 仅 5 天）
- 问题2：级联缺递增原则（仅 12/31 年→季→月三连，季/月计划无向下传导）
- Boss 批复：1A; 2A; 3A; 4A（7 天扩日 + 模板合规建页 + 输入传导式递增 + 本轮直接执行）

## 执行记录
1. **gen_daily_drafts.py 模板合规改造**：标题=mention-date（逐字复刻 2026-09-13 手动页默认态）+「今日复盘&反思」模板占位 + 空 paragraph 首块；幂等跳过时自动治愈旧版产物（标题化 mention、补占位，不触碰已有内容）；读回核验加 mention/模板断言
2. **存量修复**（fix_legacy_pages.py，dry-run→apply）：9-14~9-18 五页 治愈（原安排 104/80/61/57/55 字完整保留）；9-19/9-20 按周计划落库批 7 天规则补建（生活惯例初稿+W38 relation+模板合规）
3. **只读回查 7/7 全绿**：标题✓mention、模板✓、块✓、安排保留✓、W38 relation✓
4. **SKILL.md 级联第Ⅳ条定版**（方案A·输入传导式）：①向前消费显式化（周计划显式消费月计划落库态/草稿态+diagnosis 标注）②向后刷新（月落库→查已落库周计划→差异推复核卡不直改；季落库→查月计划）③年之夜止于月（1/1 周计划 cron 自然衔接）
5. **4 个 cron prompt 更新**（schedule 未动）：周计划 75202c8dbe48（消费月计划+gen_daily_drafts 模板合规说明）、月计划 772a5c340243（级联Ⅳ向后复核）、季计划 1d64dccf22af（级联Ⅳ向后复核）、年计划 4bc53d856191（三连止于月+边界论证）
6. **回归验证**：cron 落盘关键词 4/4 命中；新版脚本 dry-run 幂等 7×跳过 ALL OK

## 关键侦查结论（复用价值）
- Notion API 读不到数据库模板页（child blocks 空）→ 模板内容靠"活样本"反推：2026-09-13 页（明日、反思未写）= 完美模板默认态
- mention-date 标题完整结构：`{"type":"mention","mention":{"type":"date","date":{"start":"YYYY-MM-DD","end":null}}}`
- 跨月周（W40=9/28~10/4）是月计划→周计划传导的真实缝隙，机制②兜住

## 存档
- `/root/.hermes/scripts/plan/drafts/fix_legacy_pages-20260912.py`
- `references/daily-page-template-spec.md`（模板规格）
- `references/cascade-2026-09-12.md`（级联落地记录）

## 遗留
- gen_daily_drafts.py apply 实写路径：9/18 周计划落库批次首战（铁律）
- 级联Ⅳ机制②向后复核首次实战：9/30 月计划落库批（首例跨月周 W40 正好是第一个考验场景）
