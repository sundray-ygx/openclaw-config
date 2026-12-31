# 安全审计修复报告

**日期:** 2026-03-19
**来源:** 安全审计与修复
**标签:** #security #audit #openclaw

---

## 审计时间

2026-03-19 08:29 GMT+8

---

## 修复前状态

| 问题 | 严重程度 | 状态 |
|------|---------|------|
| 反向代理头未信任 | ⚠️ WARN | 待处理 |
| 飞书文档权限 | ⚠️ WARN | 待处理 |
| 命令限制不生效 | ⚠️ WARN | 待处理 |
| 插件版本未锁定 | ⚠️ WARN | 待处理 |

---

## 已执行的修复

### 1️⃣ 锁定插件版本 ✅

**问题:** `openclaw-lark` 使用未锁定版本 `@larksuite/openclaw-lark`

**修复:** 修改 `openclaw.json`
```json
"spec": "@larksuite/openclaw-lark@2026.3.17"
```

**状态:** ✅ 已修复

---

### 2️⃣ 修正 denyCommands 配置 ✅

**问题:** 使用了不存在的命令名（如 `camera.snap`）

**修复:** 添加正确的 Canvas 命令名
```json
"denyCommands": [
  "canvas.present",
  "canvas.hide",
  "canvas.navigate",
  "canvas.eval",
  "canvas.snapshot",
  "canvas.a2ui.push",
  "canvas.a2ui.pushJSONL",
  "canvas.a2ui.reset",
  "camera.snap",
  "camera.clip",
  "screen.record",
  "contacts.add",
  "calendar.add",
  "reminders.add",
  "sms.send"
]
```

**状态:** ✅ 已修复（待重启生效）

---

### 3️⃣ 添加 trustedProxies 配置 ✅

**问题:** `gateway.trustedProxies` 缺失

**修复:** 添加空数组（本地回环模式不需要）
```json
"trustedProxies": []
```

**状态:** ✅ 已修复（配置项已添加）

---

## 剩余问题

### ⚠️ 反向代理头未信任

**说明:** 当前 Gateway 绑定在 `127.0.0.1`（本地回环），不通过反向代理暴露。

**建议:** 保持现状即可，无需修复。如将来需要暴露，再配置 `trustedProxies`。

---

### ⚠️ 飞书文档创建权限

**说明:** 飞书文档创建功能可能授予请求者权限。

**建议:** 
- 当前环境为个人使用，风险可控
- 如需要禁用，修改 `channels.feishu.tools` 配置

---

## 修复后状态

| 问题 | 修复状态 |
|------|---------|
| 插件版本未锁定 | ✅ 已修复 |
| 命令限制配置 | ✅ 已修复 |
| trustedProxies | ✅ 已添加 |
| 反向代理 | ℹ️ 无需修复（本地模式） |
| 飞书文档权限 | ⚠️ 已知风险（个人使用可接受） |

---

## 执行的操作

```bash
# 1. 修改 openclaw.json
- 锁定插件版本
- 修正 denyCommands
- 添加 trustedProxies

# 2. 重启网关
openclaw gateway restart

# 3. 验证修复
openclaw security audit --json
```

---

## 后续建议

1. **定期审计:** 每周日凌晨 3 点自动执行（已配置 cron）
2. **监控日志:** 关注 `/tmp/openclaw/openclaw-*.log`
3. **版本更新:** 定期执行 `openclaw update status`

---

**归档路径:** `knowledge/tech/security-audit-2026-03-19.md`
