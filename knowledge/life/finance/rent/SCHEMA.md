# 租赁数据规范

## 统一 JSON 数据格式

所有账单数据统一存放在 `data/` 目录，文件名 `{property}-{YYYY-MM}.json`。

### 收租数据（13B402 — income）

```json
{
  "property": "13B402",
  "type": "income",
  "month": "2026-04",
  "billing_date": "2026-04-25",
  "items": {
    "rent": {
      "amount": 4300.00,
      "period": "2026.3.26-4.26",
      "status": "已收"
    },
    "property_mgmt": {
      "amount": 159.99,
      "period": "2026.3.26-4.26",
      "status": "固定"
    },
    "water": {
      "amount": 48.06,
      "usage": 18,
      "unit": "m³",
      "period": "2026.3.1-4.1",
      "meter_start": 690,
      "meter_end": 708
    },
    "electricity": {
      "amount": 104.07,
      "usage": 157,
      "unit": "度",
      "period": "2026.3.1-3.31",
      "meter_start": 3559,
      "meter_end": 3716
    },
    "gas": {
      "amount": 88.66,
      "usage": 26,
      "unit": "m³",
      "period": "2026.3.18-4.18",
      "meter_start": 168,
      "meter_end": 194
    }
  },
  "total": 240.79,
  "note": "租户应付=水电气，租金已预收",
  "created_at": "2026-04-25T09:26:00+08:00"
}
```

### 缴租数据（16A503 — expense）

```json
{
  "property": "16A503",
  "type": "expense",
  "month": "2026-04",
  "billing_date": "2026-04-27",
  "items": {
    "rent": {
      "amount": 5700.00,
      "period": "2026.3.28-4.28",
      "status": "已缴"
    },
    "property_mgmt": {
      "amount": 197.05,
      "period": "2026-04",
      "status": "已缴"
    },
    "water": {
      "amount": 63.31,
      "usage": 0,
      "unit": "m³",
      "period": "2026-04"
    },
    "electricity": {
      "amount": 163.94,
      "usage": 0,
      "unit": "度",
      "period": "2026-04"
    },
    "gas": {
      "amount": 92.07,
      "usage": 0,
      "unit": "m³",
      "period": "2026.3.18-4.18"
    }
  },
  "total": 6216.37,
  "note": "",
  "created_at": "2026-04-27T10:00:00+08:00"
}
```

## 目录结构

```
knowledge/life/finance/rent/
├── SCHEMA.md                    # 本文件 — 数据规范
├── data/                        # JSON 原始数据（统一格式）
│   ├── 13b402-2026-04.json
│   ├── 16a503-2026-04.json
│   └── ...
├── reports/                     # 分析报告
│   ├── monthly-2026-04.md       # 月度快照
│   ├── quarterly-2026-Q1.md     # 季度汇总
│   └── annual-2026.md           # 年度总结
├── rent-bill-workflow.md        # 收租工作流
├── rent-bill-setup-guide.md     # 收租设置指南
├── summary-*.md                 # 历史汇总（保留）
└── 旧文件（逐步迁移到 data/）
```

## 报告模板定义

### 月度快照（monthly-YYYY-MM.md）

自动在每笔账单处理后更新，包含：
- 本月 13B402 收入明细
- 本月 16A503 支出明细
- 收支差（净现金流）
- 环比变化

### 季度汇总（quarterly-YYYY-QN.md）

每季初1日生成，包含：
- 3个月收支合计
- 各项费用趋势（水电气分项折线）
- 收租 vs 缴租 对比
- 阶梯计价档位变化提醒

### 年度总结（annual-YYYY.md）

每年1月5日生成，包含：
- 全年12个月收支总表
- 各项费用年度趋势
- 净现金流年度统计
- 阶梯档位年度统计（是否跨档）
- 下一年费用预测

---

*创建时间: 2026-05-25*
*版本: v1.0*
