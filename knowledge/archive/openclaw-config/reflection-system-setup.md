#### 反思系统配置指南

**日期:** 2026-03-22
**来源:** 周反思 + 月反思配置实践
**标签:** #reflection #cron #automation #知识管理

##### 背景

建立完整的反思体系：每日反思（知识沉淀）+ 周反思（模式汇总）+ 月反思（深度改进）。

##### 反思体系架构

| 类型 | Cron 表达式 | 执行时间 | 脚本 | 输出 | 推送 |
|------|-------------|----------|------|------|------|
| 每日反思 | `0 4 * * *` | 每天凌晨 4:00 | 内置 Skill | `reflections/reflections.md` | ✅ 飞书 |
| 周反思 | `0 3 * * 0` | 周日凌晨 3:00 | `cron/weekly-reflection.sh` | `archive/weekly-YYYY-MM-DD.md` | ✅ 飞书 |
| 月反思 | `0 3 1 * *` | 每月 1 日凌晨 3:00 | `cron/monthly-reflection.sh` | `archive/YYYY-MM.md` | ✅ 飞书 |

##### Cron 任务列表

```bash
# 查看已配置的反思任务
openclaw cron list | grep reflection

# 输出示例：
daily-reflection     cron 0 4 * * *   (每天 4:00)
weekly-reflection    cron 0 3 * * 0   (周日 3:00)
monthly-reflection   cron 0 3 1 * *   (每月 1 日 3:00)
```

##### 脚本位置

```
/root/.openclaw/workspace/
├── cron/
│   ├── weekly-reflection.sh   # 周反思脚本
│   └── monthly-reflection.sh  # 月反思脚本
├── reflections/
│   ├── reflections.md         # 每日反思日志（追加式）
│   ├── patterns.md            # 重复模式
│   ├── memory.md              # 关键记忆
│   ├── report-YYYY-MM-DD.md   # 每日推送报告
│   └── archive/
│       ├── weekly-YYYY-MM-DD.md  # 周报归档
│       └── YYYY-MM.md            # 月报归档
└── knowledge/
    ├── tech/   # 技术知识
    └── work/   # 工作流程
```

##### 周反思脚本功能

**`cron/weekly-reflection.sh` 执行：**

1. 读取本周所有每日反思报告
2. 提取技术教训和工作教训
3. 汇总本周新增知识条目
4. 生成周报归档到 `archive/weekly-YYYY-MM-DD.md`
5. 检查 `patterns.md` 是否需要更新

**输出格式：**
```markdown
#### 📊 周反思报告 | 第 XX 周 (YYYY-MM-DD ~ YYYY-MM-DD)

一、本周核心教训
二、本周新增知识
三、重复模式更新
四、优化建议
```

##### 月反思脚本功能

**`cron/monthly-reflection.sh` 执行：**

1. 统计本月教训数量（技术/工作分类）
2. 分析教训类型分布（高频问题排序）
3. 识别核心模式
4. 制定下月改进计划
5. 深度归档到 `archive/YYYY-MM.md`

**输出格式：**
```markdown
#### 📈 月度反思报告 | YYYY-MM

一、本月统计（表格）
二、教训类型分布（高频排序）
三、核心模式识别
四、改进计划
五、下月目标
```

##### 管理命令

```bash
# 查看反思任务状态
openclaw cron list | grep reflection

# 查看某任务执行历史
openclaw cron runs --id <job-id>

# 临时禁用周反思
openclaw cron disable --id <weekly-job-id>

# 手动触发周反思（测试用）
openclaw cron run --id <weekly-job-id>
```

##### 关键要点

1. **每日反思推送** - 每日报告通过飞书推送给用户
2. **周报/月报推送** - 周反思和月反思完成后通过飞书推送摘要
3. **归档到 `archive/`** - 所有报告同时归档到文件，便于追溯和查阅
4. **脚本使用 bash 编写** - 便于调试和修改
5. **Cron 表达式使用本地时区** - Asia/Shanghai (GMT+8)

##### 下一步优化

- [ ] 添加周报/月报推送选项（可选通知用户）
- [ ] 增加季度反思（每 3 个月深度回顾）
- [ ] 集成 Self-Reflection Skill 的教训数据
- [ ] 添加反思质量评估（教训是否重复出现）

##### 参考

- `knowledge/work/daily-reflection-workflow.md` - 每日反思流程
- `skills/self-reflection/SKILL.md` - Self-Reflection Skill
- `reflections/daily-reflection-prompt.md` - 反思提示词
