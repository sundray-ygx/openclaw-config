# Dashboard 数据规范（存根）

> **统一 Schema 定义已迁移至 `auto-test/references/unified-config.md` §4。本文件仅作索引。**

## 文件位置

`${taskOutputDir}/dashboard_data.json`

## Dashboard HTML 生成

独立任务产物消费者读取插件模板 `${CLAUDE_PLUGIN_ROOT}/skills/auto-test/auto-test-dashboard.html`，将 `__DASHBOARD_DATA__` 占位符替换后写入 `${taskOutputDir}/dashboard.html`。这不是 PEV 执行步骤。详见 unified-config.md §6。
