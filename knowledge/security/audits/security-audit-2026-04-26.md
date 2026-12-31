# 安全审计报告 - 2026-04-26

**审计命令**: `openclaw security audit --deep`
**执行时间**: 2026-04-26 04:00 (Asia/Shanghai)
**审计结果**: 3 critical · 6 warn · 1 info

---

## 🔴 Critical (3项)

### 1. security.exposure.open_groups_with_elevated
- **问题**: Open groupPolicy with elevated tools enabled
- **位置**: `channels.feishu.accounts.default.groupPolicy = "open"`
- **风险**: 开放群组中，prompt injection 可能导致高影响事件
- **修复**: 设置 `groupPolicy="allowlist"`，并保持 elevated allowlists 非常严格

### 2. security.exposure.open_groups_with_runtime_or_fs
- **问题**: Open groupPolicy with runtime/filesystem tools exposed
- **位置**: `channels.feishu.accounts.default.groupPolicy = "open"`
- **风险上下文**:
  - `agents.defaults` (sandbox=off; runtime=[exec, process]; fs=[read, write, edit, apply_patch]; fs.workspaceOnly=false)
  - `agents.list.main` (sandbox=off; runtime=[exec, process]; fs=[read, write, edit, apply_patch]; fs.workspaceOnly=false)
  - `agents.list.scheduler` (sandbox=off; runtime=[exec, process]; fs=[read, write, edit, apply_patch]; fs.workspaceOnly=false)
- **风险**: 开放群组中的 prompt injection 可触发命令/文件操作
- **修复**: 对于开放群组，优先使用 `tools.profile="messaging"`（或拒绝 group:runtime/group:fs），设置 `tools.fs.workspaceOnly=true`，并对暴露的 agents 使用 `agents.defaults.sandbox.mode="all"`

### 3. channels.feishu.warning.1
- **问题**: Feishu security warning
- **风险**: Feishu[default] groups 中 `groupPolicy="open"` 允许任何成员触发（mention-gated）
- **修复**: 设置 `channels.feishu.groupPolicy="allowlist"` + `channels.feishu.groupAllowFrom` 来限制发送者

---

## 🟡 Warn (6项)

### 1. gateway.trusted_proxies_missing
- **问题**: Reverse proxy headers are not trusted
- **风险**: `gateway.bind` 是 loopback 且 `gateway.trustedProxies` 为空。如果通过反向代理暴露 Control UI，本地客户端检查可能被欺骗
- **修复**: 设置 `gateway.trustedProxies` 为你的代理 IP，或保持 Control UI 仅限本地

### 2. gateway.control_ui.insecure_auth
- **问题**: Control UI insecure auth toggle enabled
- **风险**: `gateway.controlUi.allowInsecureAuth=true` 不会绕过安全上下文或设备身份检查；只有 `dangerouslyDisableDeviceAuth` 才会禁用 Control UI 设备身份检查
- **修复**: 禁用它或切换到 HTTPS (Tailscale Serve) 或 localhost

### 3. config.insecure_or_dangerous_flags
- **问题**: Insecure or dangerous config flags enabled
- **风险**: 检测到 1 个启用的标志：`gateway.controlUi.allowInsecureAuth=true`
- **修复**: 在非调试时禁用这些标志，或保持部署范围限于受信任/仅本地网络

### 4. gateway.nodes.deny_commands_ineffective
- **问题**: Some gateway.nodes.denyCommands entries are ineffective
- **风险**: `gateway.nodes.denyCommands` 仅使用精确节点命令名称匹配（如 `system.run`），不对命令负载内的 shell 文本进行过滤
- **无效的命令名称**:
  - `camera.snap` (应是: `camera.list`)
  - `camera.clip` (应是: `camera.list`)
  - `screen.record`
  - `contacts.add`
  - `calendar.add`
  - `reminders.add` (应是: `reminders.list`)
  - `sms.send`
- **修复**: 使用精确命令名称（如：`canvas.present`, `canvas.hide`, `canvas.navigate`, `canvas.eval`, `canvas.snapshot`, `canvas.a2ui.push`, `canvas.a2ui.pushJSONL`, `canvas.a2ui.reset`）。如需更广泛限制，从 `allowCommands`/默认工作流中移除有风险的命令 ID，并收紧 `tools.exec` 策略

### 5. security.trust_model.multi_user_heuristic
- **问题**: Potential multi-user setup detected (personal-assistant model warning)
- **风险信号**:
  - `channels.feishu.groupPolicy="allowlist"` 配置了群组目标
  - `channels.feishu.accounts.scheduler.dmPolicy="open"`
  - `channels.feishu.accounts.default.groupPolicy="open"`
  - `channels.feishu.accounts.default.dmPolicy="open"`
  - Runtime/process 工具在至少一个上下文中未完全沙箱化
- **高风险工具暴露上下文**:
  - `agents.defaults` (sandbox=off; runtime=[exec, process]; fs=[read, write, edit, apply_patch]; fs.workspaceOnly=false)
  - `agents.list.main` (sandbox=off; runtime=[exec, process]; fs=[read, write, edit, apply_patch]; fs.workspaceOnly=false)
  - `agents.list.scheduler` (sandbox=off; runtime=[exec, process]; fs=[read, write, edit, apply_patch]; fs.workspaceOnly=false)
- **风险**: OpenClaw 的默认安全模型是个人助手（一个可信操作者边界），不是恶意多租户隔离
- **修复**: 如果用户可能相互不可信，拆分信任边界（独立的网关 + 凭证，最好使用独立的 OS 用户/主机）。如果故意运行共享用户访问，设置 `agents.defaults.sandbox.mode="all"`，保持 `tools.fs.workspaceOnly=true`，除非需要否则拒绝 runtime/fs/web 工具，并保持个人/私有身份 + 凭证不在该运行时上

### 6. channels.feishu.doc_owner_open_id
- **问题**: Feishu doc create can grant requester permissions
- **风险**: `channels.feishu` tools 包括 "doc"；`feishu_doc` action "create" 可以授予可信请求飞书用户文档访问权限
- **修复**: 不需要时禁用 `channels.feishu.tools.doc`，并限制不可信提示的工具访问

---

## ℹ️ Info (1项)

### summary.attack_surface
- **群组**: open=0, allowlist=1
- **工具**: tools.elevated: enabled
- **Webhooks**: hooks.webhooks: disabled
- **Internal hooks**: hooks.internal: enabled
- **Browser control**: browser control: enabled
- **信任模型**: personal assistant (one trusted operator boundary), not hostile multi-tenant on one shared gateway

---

## 优先级修复建议

### 🔥 立即处理 (Critical)
1. 将飞书群组策略从 `open` 改为 `allowlist`
2. 限制开放群组中的 runtime 和 filesystem 工具访问
3. 配置飞书群组白名单

### ⚠️ 尽快处理 (Warn)
1. 禁用 `gateway.controlUi.allowInsecureAuth`
2. 修正无效的 denyCommands 列表
3. 评估多用户访问风险，考虑设置沙箱模式
4. 如使用反向代理，配置 `gateway.trustedProxies`

---

## 标签
#security-audit #feishu #critical #warn #trust-model