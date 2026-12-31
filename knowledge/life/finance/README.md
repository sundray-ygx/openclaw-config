# finance 目录结构（2026-12-01 整理定版）

个人财务知识库。整理原则：活数据在位、旧产物封存、零删除。

## 目录职责

| 目录/文件 | 职责 | 维护方 |
|---|---|---|
| `reports/YYYY-MM/` | 月度财务诊断报告（七节，md+html） | cron `5e39f6c10af8` 每月1日 19:30 自动落盘 |
| `rent/` | 租房出租台账（13B402/16A503 两线：data/ 源数据 + reports/ 月报季报） | 收租线 skill rent-bill-recording |
| `insurance/` | 保险相关（车险报价等） | 手工归档 |
| `analysis/quarterly/` | 季度财务分析 2025Q1–2026Q2 | 手工归档 |
| `analysis/annual/` | 年度财务分析（2025年、2026年H1） | 手工归档 |
| `analysis/dashboards/` | 个人财务报表 HTML 看板（2022-2026）+ echarts libs + 图表 png | 手工归档 |
| `analysis/legacy-202607/` | **历史封存区**：2026-07-01 前离线分析的中间 json/xlsx/散报告 | 只读，勿再写入 |
| `资产快照.json` | 月检 S2 数据源（现金/投资/固产/负债明细） | 月检时更新，**勿挪动**（cron 红线路径） |
| `财务摸排报告_2026-11-30.md` | 近期财务摸排查报告 | 手工 |

## legacy-202607 封存说明

该区 6 个 json + 2 个 xlsx 是 2026-07-01 之前某次离线财务分析的中间产物。
**bill-to-notion web 端「财务分析」页（web_service/routes/finance.py）实时直查 Notion 账单库，
不依赖这些本地文件**——已全库 grep 核实零引用（2026-12-01 取证），封存不影响任何线上功能。

## 红线（勿动）

- `资产快照.json` 路径被 skill `personal-finance-review` 与月检 cron 硬引用
- `reports/` 为 cron v3 自动归档落点
- `analysis/dashboards/` 内 `个人财务分析报告2022-2026-local.html` 以相对路径引用 `libs/echarts.min.js`，两者须保持同目录层级
