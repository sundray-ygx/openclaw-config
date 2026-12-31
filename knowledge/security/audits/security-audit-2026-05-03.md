# 安全审计报告

**审计时间**: 2026-05-03 04:00:00 (Asia/Shanghai)
**审计类型**: 深度安全审计 (--deep)
**审计命令**: openclaw security audit --deep

## 摘要

- **严重问题 (CRITICAL)**: 2 项
- **警告 (WARN)**: 6 项
- **信息 (INFO)**: 1 项

---

## 🔴 严重问题 (CRITICAL)

### 1. 开放群组中启用了特权工具

**问题**: security.exposure.open_groups_with_elevated
- 发现 `groupPolicy="open"` 在:
  - `channels.feishu.accounts.default.groupPolicy`
- 当 `tools.elevated` 启用时，这些房间的提示词注入可能造成高影响事件

**修复方案**: 
- 设置 `groupPolicy="allowlist"`
- 保持特权白名单极其严格

### 2. 开放群组暴露了运行时/文件系统工具

**问题**: security.exposure.open_groups_with_runtime_or_fs
- 发现 `groupPolicy="open"` 在:
  - `channels.feishu.accounts.default.groupPolicy`
- 风险工具暴露上下文:
  - `agents.defaults` (sandbox=off; runtime=[exec, process]; fs=[read, write, edit, apply_patch]; fs.workspaceOnly=false)
  - `agents.list.main` (sandbox=off; runtime=[exec, process]; fs=[read, write, edit, apply_patch]; fs.workspaceOnly=false)
  - `agents.list.scheduler` (sandbox=off; runtime=[exec, process]; fs=[read, write, edit, apply_patch]; fs.workspaceOnly=false)
- 开放群组中的提示词注入可能触发这些上下文中的命令/文件操作

**修复方案**:
- 对于开放群组，优先使用 `tools.profile="messaging"` (或拒绝 group:runtime/group:fs)
- 设置 `tools.fs.workspaceOnly=true`
- 对暴露的 agent 使用 `agents.defaults.sandbox.mode="all"`

---

## 🟡 警告 (WARN)

### 1. 缺少反向代理信任配置

**问题**: gateway.trusted_proxies_missing
- `gateway.bind` 是 loopback 且 `gateway.trustedProxies` 为空
- 如果通过反向代理暴露控制 UI，需要配置可信代理以防止本地客户端检查被欺骗

**修复方案**: 
- 将 `gateway.trustedProxies` 设置为代理 IP，或将控制 UI 限制为本地访问

### 2. 控制 UI 启用了不安全认证

**问题**: gateway.control_ui.insecure_auth
- `gateway.controlUi.allowInsecureAuth=true` 不会绕过安全上下文或设备身份检查
- 只有 `dangerouslyDisableDeviceAuth` 才会禁用控制 UI 设备身份检查

**修复方案**:
- 禁用此选项，或切换到 HTTPS (Tailscale Serve) 或 localhost

### 3. 启用了不安全或危险配置标志

**问题**: config.insecure_or_dangerous_flags
- 检测到 1 个启用的标志: `gateway.controlUi.allowInsecureAuth=true`

**修复方案**:
- 非主动调试时禁用这些标志，或将部署限制在受信任/仅本地网络

### 4. 部分节点拒绝命令无效

**问题**: gateway.nodes.deny_commands_ineffective
- `gateway.nodes.denyCommands` 仅使用精确节点命令名匹配（如 `system.run`），不对命令负载内的 shell 文本进行过滤
- 未知的命令名（不在 defaults/allowCommands 中）:
  - `camera.snap` (应该是: `camera.list`)
  - `camera.clip` (应该是: `camera.list`)
  - `screen.record`
  - `contacts.add`
  - `calendar.add`
  - `reminders.add` (应该是: `reminders.list`)
  - `sms.send`

**修复方案**:
- 使用精确的命令名（如: `canvas.present`, `canvas.hide`, `canvas.navigate`, `canvas.eval`, `canvas.snapshot`, `canvas.a2ui.push`, `canvas.a2ui.pushJSONL`, `canvas.a2ui.reset`）
- 如果需要更广泛的限制，从 allowCommands/default 工作流中移除有风险的命令 ID，并收紧 `tools.exec` 策略

### 5. 检测到潜在多用户设置

**问题**: security.trust_model.multi_user_heuristic
- 启发式信号表明此网关可能被多个用户访问:
  - `channels.feishu.groupPolicy="allowlist"` 配置了群组目标
  - `channels.feishu.accounts.scheduler.dmPolicy="open"`
  - `channels.feishu.accounts.default.groupPolicy="open"`
  - `channels.feishu.accounts.default.dmPolicy="open"`
- 至少在一个上下文中暴露了运行时/进程工具且未完全沙盒化
- 潜在的高影响工具暴露上下文: (同 CRITICAL #2)

**修复方案**:
- 如果用户可能互不信任，拆分信任边界（独立的网关 + 凭据，理想情况下是独立的 OS 用户/主机）
- 如果有意运行共享用户访问，设置 `agents.defaults.sandbox.mode="all"`，保持 `tools.fs.workspaceOnly=true`，除非必需否则拒绝 runtime/fs/web 工具，并将个人/私有身份 + 凭据从该运行时中移除

### 6. 扩展存在但未设置白名单

**问题**: plugins.extensions_no_allowlist
- 在 `/root/.openclaw/extensions` 下发现 1 个扩展
- 未设置 `plugins.allow` 时，任何发现的插件 ID 都可能加载（取决于配置和插件行为）

**修复方案**:
- 将 `plugins.allow` 设置为您信任的插件 ID 的明确列表

---

## 🔵 信息 (INFO)

### 攻击面摘要

- **群组**: open=0, allowlist=1
- **特权工具**: 启用
- **Webhooks**: 禁用
- **内部钩子**: 启用
- **浏览器控制**: 启用
- **信任模型**: 个人助手（一个受信任的操作员边界），而非敌对的多租户隔离

---

## 建议优先级

### 🔴 立即修复 (本周内)
1. 将飞书 `groupPolicy` 从 "open" 改为 "allowlist"
2. 为暴露的 agent 启用 sandbox 模式

### 🟡 近期修复 (本月内)
1. 设置 `plugins.allow` 白名单
2. 配置 `gateway.trustedProxies` 或限制控制 UI 访问
3. 考虑禁用 `allowInsecureAuth`

### 🔵 长期优化
1. 清理无效的 `denyCommands` 条目
2. 评估多用户访问模式，必要时拆分信任边界

---

## 标签
#安全审计 #飞书配置 #沙盒 #访问控制 #NAS安全
