# Security Audit - 2026-04-12 03:00

**Command**: `openclaw security audit --deep`  
**Status**: ✅ Completed (exit code 0)  
**Summary**: 3 Critical · 4 Warn · 1 Info

---

## 🔴 CRITICAL (3)

### 1. security.exposure.open_groups_with_elevated
**Issue**: Open groupPolicy with elevated tools enabled

**Location**: `channels.feishu.groupPolicy`

**Risk**: With `groupPolicy="open"` and `tools.elevated` enabled, a prompt injection in those rooms can become a high-impact incident.

**Fix**: Set `groupPolicy="allowlist"` and keep elevated allowlists extremely tight.

---

### 2. security.exposure.open_groups_with_runtime_or_fs
**Issue**: Open groupPolicy with runtime/filesystem tools exposed

**Location**: `channels.feishu.groupPolicy`

**Risky tool exposure contexts**:
- `agents.defaults` (sandbox=off; runtime=[exec, process]; fs=[read, write, edit, apply_patch]; fs.workspaceOnly=false)

**Risk**: Prompt injection in open groups can trigger command/file actions in these contexts.

**Fix**: 
- For open groups, prefer `tools.profile="messaging"` (or deny group:runtime/group:fs)
- Set `tools.fs.workspaceOnly=true`
- Use `agents.defaults.sandbox.mode="all"` for exposed agents

---

### 3. channels.feishu.warning.1
**Issue**: Feishu security warning

**Details**: Feishu[default] groups with `groupPolicy="open"` allows any member to trigger (mention-gated).

**Fix**: Set `channels.feishu.groupPolicy="allowlist"` + `channels.feishu.groupAllowFrom` to restrict senders.

---

## 🟡 WARN (4)

### 1. gateway.trusted_proxies_missing
**Issue**: Reverse proxy headers are not trusted

**Details**: `gateway.bind` is loopback and `gateway.trustedProxies` is empty. If you expose the Control UI through a reverse proxy, configure trusted proxies so local-client checks cannot be spoofed.

**Fix**: Set `gateway.trustedProxies` to your proxy IPs or keep the Control UI local-only.

---

### 2. gateway.nodes.deny_commands_ineffective
**Issue**: Some `gateway.nodes.denyCommands` entries are ineffective

**Details**: Uses exact node command-name matching only, not shell-text filtering inside a command payload.

**Unknown command names** (not in defaults/allowCommands):
- `camera.snap` (did you mean: `camera.list`)
- `camera.clip` (did you mean: `camera.list`)
- `screen.record`
- `contacts.add`
- `calendar.add`
- `reminders.add` (did you mean: `reminders.list`)
- `sms.send`

**Fix**: Use exact command names (e.g., `canvas.present`, `canvas.hide`, `canvas.navigate`, `canvas.eval`, `canvas.snapshot`, `canvas.a2ui.push`, `canvas.a2ui.pushJSONL`, `canvas.a2ui.reset`). If you need broader restrictions, remove risky command IDs from allowCommands/default workflows and tighten tools.exec policy.

---

### 3. security.trust_model.multi_user_heuristic
**Issue**: Potential multi-user setup detected (personal-assistant model warning)

**Heuristic signals**:
- `channels.feishu.groupPolicy="open"`
- Runtime/process tools are exposed without full sandboxing in at least one context

**Potential high-impact tool exposure contexts**:
- `agents.defaults` (sandbox=off; runtime=[exec, process]; fs=[read, write, edit, apply_patch]; fs.workspaceOnly=false)

**Risk**: OpenClaw's default security model is personal-assistant (one trusted operator boundary), not hostile multi-tenant isolation on one shared gateway.

**Fix**: 
- If users may be mutually untrusted: split trust boundaries (separate gateways + credentials, ideally separate OS users/hosts)
- If intentionally running shared-user access: set `agents.defaults.sandbox.mode="all"`, keep `tools.fs.workspaceOnly=true`, deny runtime/fs/web tools unless required, and keep personal/private identities + credentials off that runtime

---

### 4. channels.feishu.doc_owner_open_id
**Issue**: Feishu doc create can grant requester permissions

**Details**: `channels.feishu` tools include "doc"; feishu_doc action "create" can grant document access to the trusted requesting Feishu user.

**Fix**: Disable `channels.feishu.tools.doc` when not needed, and restrict tool access for untrusted prompts.

---

## 🟢 INFO (1)

### Attack Surface Summary
- **Groups**: open=1, allowlist=0
- **tools.elevated**: enabled
- **hooks.webhooks**: disabled
- **hooks.internal**: enabled
- **Browser control**: enabled
- **Trust model**: personal assistant (one trusted operator boundary), not hostile multi-tenant on one shared gateway

---

## Recommended Actions (Priority Order)

1. **🔴 HIGH**: Change `channels.feishu.groupPolicy` from `"open"` to `"allowlist"`
2. **🔴 HIGH**: Set `tools.fs.workspaceOnly=true` in agents.defaults
3. **🔴 HIGH**: Set `agents.defaults.sandbox.mode="all"` for exposed agents
4. **🟡 MEDIUM**: Review and fix `gateway.nodes.denyCommands` with correct command names
5. **🟡 MEDIUM**: Configure `gateway.trustedProxies` if using reverse proxy
6. **🟡 LOW**: Consider disabling `channels.feishu.tools.doc` if not needed

---

**Next Audit**: Schedule weekly deep audit via cron
