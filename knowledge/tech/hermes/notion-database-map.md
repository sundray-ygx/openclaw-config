# Notion 数据库关系图谱

## 周期性计划自动化（2026-09-11 沉淀）

- **查询约定**：周/月/日页面定位一律用「开始日期」/「日期」date filter（title filter 因标题尾随空格静默失败）；周页面标题=周一日期+尾随空格（如 "2026-09-14 "）
- **周页面/月页面可能由库模板自动建页（字段全空）**，落库前必须先查存在性；手术式写入=只填空槽字段
- **脚本资产** `/root/.hermes/scripts/plan/`：probe_next_week.py / probe_w38_detail.py（周计划探针）、probe_oct_month.py + probe_oct_kr_carry.py（月计划探针，延续KR=状态进行中∧对应月份含当月）、write_w38_plan.py（落库，--dry-run/--apply）、send_w38_draft*.py / send_oct_draft.py（飞书卡片审批通道）、fetch_w37_review_fresh.py（复盘刷新）
- **草稿载荷** /tmp/plan_draft_w38.json（W38周）、/tmp/plan_draft_oct.json（10月月）、/tmp/oct_kr_carry.json（延续KR证据）
- **格式规则**（周/月计划通用）：领域分组→组内编号→【优先级】【项目/KR短标签】+行动描述；生活三域（经济理财/家庭生活/身体健康）固定惯例；工作标签与项目库【部门】【子标签】前缀唯一匹配
- **待办库惯例**：周期性待办带【每月】【每季度】【半年】前缀，靠截止日期落到周期内被捞起

## 核心数据库 ID 与字段

### OKR 体系

| 层级 | 数据库 | ID | 关键字段 |
|------|--------|-----|---------|
| 领域 | 领域🌌 | `91e23617-3502-4f4b-baa7-f3d51f71c001` | title:领域, relation:目标→目标DB |
| 目标 | 目标 | `1d70b25e-3869-40eb-a74b-170e51283316` | title:目标, **status**:状态[未来/暂停/进行中/挂起/归档], select:优先级, select:周期, relation:领域→领域DB, relation:关键结果→KR DB, relation:对应季度→季度复盘DB |
| 关键结果 | 关键结果 | `76a77973-17a8-478a-9d59-e913be15324d` | title:关键结果, status:状态[未开始/进行中/暂停/挂起/归档], number:完成度得分, number:需要完成, number:已完成, formula:进度, select:优先级, relation:目标→目标DB, relation:项目→项目DB, relation:对应月份→月复盘DB |

### PDCA 体系

| 层级 | 数据库 | ID | 关键字段 |
|------|--------|-----|---------|
| 年 | 年复盘 | `137deda2-9c3d-4b83-9684-6a1ebc017c02` | title:年度, relation:对应季度→季度, relation:经验教训 |
| 季 | 季度复盘 | `38195be0-9e7c-4288-8de8-c90871af6332` | title:季度, relation:关联目标→目标, relation:对应月→月, relation:所在年度→年 |
| 月 | 月复盘 | `da80ff53-e3af-4601-ae78-2d5ab4a3c9aa` | title:月, rich_text:月计划, relation:关联KR→KR, relation:对应周→周, relation:所在季度→季 |
| 周 | 周复盘 | `345f5210-acd8-4c1a-8d69-27a55263e4e7` | title:周(=周一日期+尾随空格,如"2026-09-14 "), date:开始日期(=该周一), rich_text:周计划, rich_text:周复盘, select:效率打分, rollup:月计划, relation:对应日→日, relation:所在月→月, relation:关联项目→项目, relation:里程碑, relation:经验教训 |
| 日 | 日复盘 | `2bd7772a-4011-8033-b363-e7b41b72dcbd` | title:日, date:日期, rich_text:今天安排, rich_text:今日复盘&反思, relation:关联任务→任务, relation:关联待办→待办, relation:所在周→周 |

### 执行体系

| 数据库 | ID | 关键字段 |
|--------|-----|---------|
| 我的项目 | `374ac64d-bbb8-401d-9f05-4041e9fdffcb` | title:项目, status:状态[即将/未来/进行中/暂停/挂起/完成], select:优先级, formula:进度, relation:关键结果→KR, relation:任务→任务 |
| 我的任务 | `cbe3188c-3538-4d6a-97bf-1572a4f8ed76` | title:任务, status:状态[Not started/Pause/In progress/Halt/Done], select:优先级, relation:对应日→日, relation:我的待办→待办, relation:项目→项目 |
| 我的待办📚 | `5c0f7915-6a2d-473a-b096-8bed209b8919` | title:待办事项, status:状态[Not started/Suspend/In progress/Halt/Done], select:类别[工作-管理/工作-产品/工作-技术/生活/成长], select:优先级, select:重要紧急[重要紧急/重要不紧急/紧急不重要/不重要不紧急], date:开始日期, date:截止日期, relation:领域→领域 |
| 每日习惯 | `1a9efc2b-c537-4ce2-8537-d2097f7a22f6` | title:日, date:日期, checkbox:早起/早睡/冥想/阅读/运动/喝水/午休..., select:今日心情, select:今日天气 |

### 知识库体系

| 数据库 | ID | 关键字段 |
|--------|-----|---------|
| 知识主题📖🧠🎯 | `e4a90d63-28b0-414b-9b04-455b7b104bf4` | title:主题, select:状态, rollup:书籍/资料/灵感/宝藏库数量, relation:领域→领域 |
| 图书馆📚 | `0b2e9016-4cf2-476d-838d-d7c97c55d04a` | title:书, status:状态[待读/在读/暂停读/待写笔记/读完/完成笔记], formula:阅读进度, select:类别, multi_select:标签, select:评分 |
| 资料搜集 | `5680a87f-6a9f-4148-8f17-7e88c361e4c1` | title:标题, select:类别, multi_select:标签, select:分类[生活/工作/成长], select:状态 |
| 灵感&文档 | `4c4aeb0f-dc0b-43ef-93c6-7dd7f21711c7` | title:标题, multi_select:类别, multi_select:标签, select:分类, select:状态 |
| 宝藏库💎💖🎁 | `f93e7e3e-84c8-412d-a779-000e4a179ae1` | title:标题, select:分类[生活/工作/成长], select:类别, multi_select:标签, select:状态 |

## 关系图

```
领域🌌
  ├──→ 目标🎯 (1:N)
  │      ├──→ 关键结果💯 (1:N)
  │      │      ├──→ 我的项目📋 (1:N)
  │      │      │      └──→ 我的任务📝 (1:N)
  │      │      │             └──→ 我的待办📚
  │      │      └──→ 月复盘
  │      └──→ 季度复盘 (1:N)
  │
  ├──→ 知识主题📖🧠🎯
  │      ├──→ 图书馆📚
  │      ├──→ 资料搜集
  │      ├──→ 灵感&文档
  │      └──→ 宝藏库💎
  │
  └──→ 习惯管理

年复盘 → 季度复盘 → 月复盘 → 周复盘 → 日复盘
                                      ├──→ 我的任务
                                      └──→ 我的待办
```
