# 安全审计报告 - 2026-04-19 03:00

**审计类型**: deep audit  
**执行时间**: 2026-04-19 03:00 (Asia/Shanghai)  
**审计结果**: 通过 (发现 3 个低风险警告)

---

## 🔴 高危问题

**无** - 未发现高危安全问题

---

## 🟡 中危警告

### 1. agents.defaults 配置过宽

**问题**: `agents.defaults` 配置中 `sandbox=off`，且 `fs.workspaceOnly=false`

**风险**: 运行时/进程工具在没有完全沙箱化的环境中暴露

**建议修复**:
```json
{
  "agents": {
    "defaults": {
      "sandbox": {
        "mode": "all"
      },
      "tools": {
        "fs": {
          "workspaceOnly": true
        }
      }
    }
  }
}
```

---

### 2. Feishu 多用户访问策略开放

**问题**: 
- `channels.feishu.groupPolicy="open"`
- `channels.feishu.dmPolicy="open"`

**风险**: 飞书渠道对群聊和私聊开放，可能被多个用户访问

**建议修复**: 如果不需要多用户访问，改为 `allowlist` 模式或限制特定用户

---

### 3. Feishu 文档创建权限

**问题**: `channels.feishu` 工具包含 `doc`，创建文档时可能授予请求者访问权限

**风险**: 未受信任的用户可能通过创建文档获得访问权限

**建议修复**: 不需要时禁用 `channels.feishu.tools.doc`

---

## 🟢 安全状态

| 检查项 | 状态 |
|--------|------|
| 攻击面总结 | groups: open=1, allowlist=0 |
| 提权工具 | enabled |
| Webhooks | disabled ✅ |
| 内部 Hooks | enabled |
| 浏览器控制 | enabled |
| 信任模型 | personal assistant (单用户边界) |

---

## 结论

**整体风险等级**: 🟢 低危

当前部署符合个人助手安全模型，未发现高危漏洞。建议根据实际使用场景考虑是否收紧上述 3 个中危警告项。

---

*此报告由定时任务自动生成*
