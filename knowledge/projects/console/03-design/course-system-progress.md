# 课程系统建设进度（Phase 5 完成）

**最后更新**: 2026-06-06 02:35

## 总体状态：✅ Phase 5 全部完成

| # | 任务 | 状态 | 完成数据 |
|---|------|------|---------|
| 1 | AI 精讲生成 | ✅ 完成 | 1150/1150 lessons，deep_content 100%，exercises 100%，code 57% |
| 2 | 间隔重复算法 | ✅ 完成 | SM-2 简化版，间隔 [1,3,7,14,30,60,120] 天 |
| 3 | 手机端适配 | ✅ 完成 | CourseTree 抽屉化，LessonDetail 响应式 |
| 4 | 资料自动归入 | ✅ 完成 | 脚本 + cron（每周一 04:00）|

## E2E 测试：10/10 ✅

- ✅ review-due endpoint
- ✅ SM-2 第一次标 review → +1 天
- ✅ SM-2 第二次标 review → +3 天
- ✅ frontend /learn 200
- ✅ learn HTML 含 script
- ✅ mobile tree-toggle-mobile 类在 chunk
- ✅ deep_content + code + exercises 在 API
- ✅ catalog 8 课程
- ✅ dashboard overall_percent
- ✅ course detail 8 章节

## 任务 1：AI 精讲生成（完成）

**脚本**: `/root/.hermes/scripts/generate-lesson-deep-content.py`
**LLM**: DeepSeek `deepseek-chat`，4 路并发
**耗时**: 34 分钟，0 错误

**数据统计**：
| 课程 | lessons | deep_content | code_examples | exercises |
|------|---------|--------------|---------------|-----------|
| ai-agent-dev | 90 | 100% | 88/90 (97.8%) | 100% |
| product-mgmt | 271 | 100% | 164/271 (60.5%) | 100% |
| leadership-mgmt | 252 | 100% | 91/252 (36.1%) | 100% |
| thinking-cognition | 231 | 100% | 140/231 (60.6%) | 100% |
| **合计** | **844** | **100%** | **57.2%** | **100%** |

（剩余 4 个课程同样 100% deep_content + exercises；code_examples 比例按课程类型变化，纯概念类无需代码）

## 任务 2：间隔重复（完成）

**后端 SM-2 简化版**：第 N 次复习间隔为 `intervals[N-1]`（1,3,7,14,30,60,120 天）

**新增端点 `GET /api/courses/review-due`**：
- 跨课程聚合所有 `review_due <= today` 的课时
- 返回 `{date, total, items: [{course_id, course_title, course_emoji, lesson_id, lesson_title, chapter_id, review_due, review_count, days_overdue}]}`
- 按逾期天数倒序

**前端**：LearnDashboard 顶部红色复习提醒卡片

## 任务 3：手机端适配（完成）

- **CourseTree**：≤768px fixed + transform 滑出，右下角浮动 ☰ 按钮触发，半透明遮罩
- **LessonDetail**：工具条改纵向、字号缩小、状态切换只显示图标
- **桌面端**：`@media (min-width: 769px)` 强隐抽屉控件

## 任务 4：资料自动归入（完成）

**脚本**: `/root/.hermes/scripts/auto-ingest-materials.py`
- 拉 Notion 资料库 → diff 出未收录 → LLM 分类 → 写入 chapter JSON
- Notion DB: `5680a87f-6a9f-4148-8f17-7e88c361e4c1`（资料搜集 数据库）

**Cron**: `d6d6d9648ad5` 每周一 04:00 增量归入

**当前数据**：503 条已收录，647 条工作/成长类未归档（合理，这些不属于任何现有课程）

## 部署

| 服务 | 镜像 | 状态 |
|------|------|------|
| console (前端) | 含任务 2/3 改动 + 精讲展示区 | Up |
| console-api (后端) | 含 SM-2 + review-due endpoint | Up |

**部署命令**（重建后）：
```bash
cd /root/.hermes/projects
docker compose build console console-api
docker stop projects-console-1 projects-console-api-1
docker rm projects-console-1 projects-console-api-1
COMPOSE_PROJECT_NAME=projects docker compose -f /root/.hermes/projects/docker-compose.yml up -d
```

## 访问

- **学习页面**: `http://<NAS-IP>:3200/learn`
- **API 状态**: `http://<NAS-IP>:3300/api/courses/catalog`

## 关键文件

```
# 后端
/root/.hermes/projects/console-api/server.mjs  (SM-2 + review-due endpoint)

# 前端
/root/.hermes/projects/console/src/views/LearnView.vue  (treeOpen 抽屉)
/root/.hermes/projects/console/src/components/LearnDashboard.vue  (复习提醒)
/root/.hermes/projects/console/src/components/LessonDetail.vue  (精讲/代码/练习三区块 + 移动端)
/root/.hermes/projects/console/src/composables/useCourses.ts  (新增类型 + fetchReviewDue)

# 脚本
/root/.hermes/scripts/generate-lesson-deep-content.py
/root/.hermes/scripts/auto-ingest-materials.py

# 数据（被生成）
/root/.hermes/courses/*/chapters/*.json  (含 deep_content/code_examples/exercises)
/root/.hermes/courses/*/progress.json  (含 review_count/review_due)
```
