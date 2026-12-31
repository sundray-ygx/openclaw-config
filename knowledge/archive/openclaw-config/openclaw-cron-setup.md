#### OpenClaw 定时任务配置方法

**日期:** 2026-03-19
**来源:** 配置实践
**标签:** #openclaw #cron #automation

##### 背景
配置 OpenClaw 定时任务执行周期性工作（安全审计、日志清理、每日反思等）。

##### 方案/方法

**命令格式：**
```bash
openclaw cron add \
  --name "<任务名称>" \
  --cron "<cron 表达式>" \
  --message "<Agent 消息>" \
  --session isolated|main \
  --no-deliver|--announce \
  --description "<描述>"
```

**常用参数：**
| 参数 | 说明 |
|------|------|
| `--name` | 任务唯一标识 |
| `--cron` | cron 表达式（如 `0 3 * * 0`） |
| `--message` | Agent 执行的消息 |
| `--session` | isolated（独立）或 main（主会话） |
| `--no-deliver` | 不发送通知，内部保存 |
| `--description` | 任务描述 |

##### 示例

```bash
# 每日反思（凌晨 4 点）
openclaw cron add \
  --name "daily-reflection" \
  --cron "0 4 * * *" \
  --message "执行每日自我反思与知识沉淀" \
  --session isolated \
  --no-deliver \
  --description "每日凌晨 4 点执行反思和知识沉淀"

# 每周安全审计（周日凌晨 3 点）
openclaw cron add \
  --name "security-audit" \
  --cron "0 3 * * 0" \
  --message "Run openclaw security audit --deep" \
  --session isolated \
  --no-deliver
```

##### 参考
- `openclaw cron --help`
- `openclaw cron list`
- `openclaw cron runs --id <job-id>`
