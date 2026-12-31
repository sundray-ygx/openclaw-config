#### OpenClaw NAS 部署安全配置指南

**日期:** 2026-03-19
**来源:** 安全审计与配置
**标签:** #openclaw #nas #security

##### 背景
OpenClaw 部署在 NAS 存储服务器上，需要额外的数据安全保护措施防止误操作。

##### 方案/方法

1. **创建安全约束文档**
   - `SOUL.NAS-SECURITY.md` - 定义禁止的操作和安全规范
   - 在 `SOUL.md` 顶部添加安全约束引用

2. **修复安全审计问题**
   - 锁定插件版本：`@larksuite/openclaw-lark@2026.3.17`
   - 修正 `denyCommands` 使用精确命令名
   - 添加 `trustedProxies` 配置项

3. **配置定期审计**
   - 每周日凌晨 3 点执行 `openclaw security audit --deep`
   - 输出内部保存，不发送通知

##### 示例

```bash
# 创建安全审计 cron 任务
openclaw cron add \
  --name "security-audit" \
  --cron "0 3 * * 0" \
  --message "Run openclaw security audit --deep and save results to memory" \
  --session isolated \
  --no-deliver
```

##### 参考
- `SOUL.NAS-SECURITY.md`
- `/usr/local/lib/node_modules/openclaw/skills/healthcheck/SKILL.md`
