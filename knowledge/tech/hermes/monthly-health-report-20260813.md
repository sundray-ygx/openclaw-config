# NAS 系统健康月度报告 — 2026-08

> **生成时间**: 2026-08-13 18:09
> **Hermes 版本**: Hermes Agent v0.19.0 (2026.7.20)
> **系统运行时间**: 18:09:10 up 214 days, 21:12,  2 users,  load average: 1.56, 1.77, 1.37 [IO: 0.15, 0.17, 0.14 CPU: 1.41, 1.59, 1.20]

---

## 一、系统资源概览

### 磁盘使用
```
/dev/md0                7.9G  5.9G  1.9G  76% /
/dev/mapper/cryptvol_1  1.8T  685G  1.1T  39% /volume1
/dev/vg2/volume_2       1.8T  904G  875G  51% /volume2
```

### 内存使用
```
total        used        free      shared  buff/cache   available
Mem:          5.6Gi       2.2Gi       1.1Gi       292Mi       2.4Gi       2.9Gi
Swap:         5.4Gi       537Mi       4.9Gi
```

### state.db 体积
- **当前大小**: 331.2 MB

---

## 二、关键进程状态

- `hermes.*gateway`: ✅ 运行中 (4 进程)
- `frpc`: ✅ 运行中 (1 进程)
- `docker`: ✅ 运行中 (1 进程)

---

## 三、定时任务概览

- **weekly-review** `c94ba5f4353c` — 启用 — {'kind': 'cron', 'expr': '0 19 * * 5', 'display': '0 19 * * 5'}
- **weekly-reminder** `b3ff0d04495f` — 启用 — {'kind': 'cron', 'expr': '0 17 * * 5', 'display': '0 17 * * 5'}
- **daily-reflection** `6df1cbff8e20` — 启用 — {'kind': 'cron', 'expr': '0 22 * * *', 'display': '0 22 * * *'}
- **morning-briefing** `5a8d236f9706` — 启用 — {'kind': 'cron', 'expr': '0 8 * * *', 'display': '0 8 * * *'}
- **rent-bill-reminder** `2ca83e2934ff` — 启用 — {'kind': 'cron', 'expr': '0 9 25 * *', 'display': '0 9 25 * *'}
- **security-audit** `d222aaf32716` — 启用 — {'kind': 'cron', 'expr': '0 4 * * 0', 'display': '0 4 * * 0'}
- **openclaw-archive-cleanup** `4941fc5ec00a` — 启用 — {'kind': 'cron', 'expr': '0 3 7 6 *', 'display': '0 3 7 6 *'}
- **知识库自动归档** `2bc538602d70` — 启用 — {'kind': 'cron', 'expr': '0 1 * * *', 'display': '0 1 * * *'}
- **rent-payment-reminder-16a503** `b66e104f96f2` — 启用 — {'kind': 'cron', 'expr': '0 9 27 * *', 'display': '0 9 27 * *'}
- **rent-quarterly-report** `43699eec8242` — 启用 — {'kind': 'cron', 'expr': '0 10 1 1,4,7,10 *', 'display': '0 10 1 1,4,7,10 *'}
- **rent-annual-report** `cb1f3365b0cb` — 启用 — {'kind': 'cron', 'expr': '0 10 5 1 *', 'display': '0 10 5 1 *'}
- **课程资料自动归入** `d6d6d9648ad5` — 启用 — {'kind': 'cron', 'expr': '0 4 * * 1', 'display': '0 4 * * 1'}
- **微信资讯知识提炼（周五20:00）** `69529749ac8b` — 启用 — {'kind': 'cron', 'expr': '0 20 * * 5', 'display': '0 20 * * 5'}
- **⏰ 定时任务健康巡检（每日09:00）** `cron-health-check-19575660` — 启用 — {'kind': 'cron', 'expr': '0 9 * * *', 'display': '每天 09:00'}

---

## 四、错误统计

| 指标 | 数值 |
|------|------|
| 本月 errors.log 累计 | 9280 条 |

---

## 五、健康评分

- 🟢 **系统资源**: 正常
- 🟢 **关键进程**: 正常
- 🟡 **定时任务**: 需人工确认
- 🟡 **错误日志**: 9280 条，需关注

---

## 六、建议

1. 持续监控磁盘使用率，>80% 时启动清理
2. 关注 state.db 增长趋势，超过 500MB 时考虑归档
3. 定期检查错误日志，及时处理异常

---
*本报告由 Hermes 月度巡检 cron 自动生成*
