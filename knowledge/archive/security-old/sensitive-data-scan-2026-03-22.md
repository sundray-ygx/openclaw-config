# 🔒 敏感数据扫描报告 (2026-03-22)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⏰ 扫描时间：2026-03-22 06:06:26
📁 扫描目录：/root/.openclaw/workspace
━━━━━━━━━━━━━━━━

## 扫描结果

### ⚠️  API_KEY

```
/root/.openclaw/workspace/reflections/reflections.md:98:- 建议配置 `BRAVE_API_KEY` 以启用 `web_search` 功能
/root/.openclaw/workspace/reflections/report-2026-03-21.md:29:- 建议配置 `BRAVE_API_KEY` 启用 `web_search` 功能
/root/.openclaw/workspace/skills/skills/notion/SKILL.md:19:echo "ntn_your_key_here" > ~/.config/notion/api_key
/root/.openclaw/workspace/skills/skills/notion/SKILL.md:27:NOTION_KEY=$(cat ~/.config/notion/api_key)
/root/.openclaw/workspace/skills/skills/summarize/SKILL.md:23:- OpenAI: `OPENAI_API_KEY`
/root/.openclaw/workspace/skills/skills/summarize/SKILL.md:24:- Anthropic: `ANTHROPIC_API_KEY`
/root/.openclaw/workspace/skills/skills/summarize/SKILL.md:25:- xAI: `XAI_API_KEY`
/root/.openclaw/workspace/skills/skills/summarize/SKILL.md:26:- Google: `GEMINI_API_KEY` (aliases: `GOOGLE_GENERATIVE_AI_API_KEY`, `GOOGLE_API_KEY`)
/root/.openclaw/workspace/skills/skills/summarize/SKILL.md:48:- `FIRECRAWL_API_KEY` for blocked sites
/root/.openclaw/workspace/skills/security-audit/references/risk-patterns.md:30:- `API_KEY` / `SECRET_KEY` - Secret access
```

### ⚠️  SECRET_KEY

```
/root/.openclaw/workspace/knowledge/security/sensitive-data-scan-2026-03-22.md:22:/root/.openclaw/workspace/skills/security-audit/references/risk-patterns.md:30:- `API_KEY` / `SECRET_KEY` - Secret access
/root/.openclaw/workspace/skills/security-audit/references/risk-patterns.md:30:- `API_KEY` / `SECRET_KEY` - Secret access
```

### ⚠️  PRIVATE_KEY

```
/root/.openclaw/workspace/skills/security-audit/references/risk-patterns.md:17:- `PRIVATE_KEY` - Private key access
```

### ⚠️  PASSWORD

```
/root/.openclaw/workspace/skills/skills/himalaya/SKILL.md:21:3. IMAP/SMTP credentials configured (password stored securely)
/root/.openclaw/workspace/skills/skills/himalaya/SKILL.md:42:backend.auth.type = "password"
/root/.openclaw/workspace/skills/skills/himalaya/SKILL.md:50:message.send.backend.auth.type = "password"
/root/.openclaw/workspace/skills/skills/himalaya/SKILL.md:217:- Store passwords securely using `pass`, system keyring, or a command that outputs the password.
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:19:backend.auth.type = "password"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:20:backend.auth.raw = "your-password"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:28:message.send.backend.auth.type = "password"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:29:message.send.backend.auth.raw = "your-password"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:32:## Password Options
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:34:### Raw password (testing only, not recommended)
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:36:backend.auth.raw = "your-password"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:39:### Password from command (recommended)
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:42:# backend.auth.cmd = "security find-generic-password -a user@example.com -s imap -w"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:49:Then run `himalaya account configure <account>` to store the password.
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:64:backend.auth.type = "password"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:65:backend.auth.cmd = "pass show google/app-password"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:72:message.send.backend.auth.type = "password"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:73:message.send.backend.auth.cmd = "pass show google/app-password"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:76:**Note:** Gmail requires an App Password if 2FA is enabled.
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:90:backend.auth.type = "password"
```

### ⚠️  TOKEN

```
/root/.openclaw/workspace/AGENTS.md:179:You are free to edit `HEARTBEAT.md` with a short checklist or reminders. Keep it small to limit token burn.
/root/.openclaw/workspace/skills/skills/ui-ux-pro-max/SKILL.md:3:description: UI/UX design intelligence and implementation guidance for building polished interfaces. Use when the user asks for UI design, UX flows, information architecture, visual style direction, design systems/tokens, component specs, copy/microcopy, accessibility, or to generate/critique/refine frontend UI (HTML/CSS/JS, React, Next.js, Vue, Svelte, Tailwind). Includes workflows for (1) generating new UI layouts and styling, (2) improving existing UI/UX, (3) producing design-system tokens and component guidelines, and (4) turning UX recommendations into concrete code changes.
/root/.openclaw/workspace/skills/skills/ui-ux-pro-max/SKILL.md:22:- **Design system**: Tokens (color/typography/spacing/radius/shadow), component rules, accessibility notes.
/root/.openclaw/workspace/skills/skills/ui-ux-pro-max/SKILL.md:32:If you need to quickly generate tokens and page-specific overrides, use the bundled script:
/root/.openclaw/workspace/skills/skills/ui-ux-pro-max/SKILL.md:38:Prefer running it when the user wants a structured token output (ASCII-friendly).
/root/.openclaw/workspace/skills/skills/ui-ux-pro-max/SKILL.md:41:- Default to ASCII-only tokens/variables unless the project already uses Unicode.
/root/.openclaw/workspace/skills/skills/ui-ux-pro-max/SKILL.md:42:- Include: spacing scale, type scale, 2-3 font pair options, color tokens, component states.
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:149:backend.auth.access-token.cmd = "pass show oauth/access-token"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:150:backend.auth.refresh-token.cmd = "pass show oauth/refresh-token"
/root/.openclaw/workspace/skills/skills/himalaya/references/configuration.md:152:backend.auth.token-url = "https://provider.com/oauth/token"
/root/.openclaw/workspace/skills/skills/summarize/SKILL.md:33:- `--max-output-tokens <count>`
/root/.openclaw/workspace/skills/skills/summarize/SKILL.md:37:- `--youtube auto` (Apify fallback if `APIFY_API_TOKEN` set)
/root/.openclaw/workspace/skills/skills/summarize/SKILL.md:49:- `APIFY_API_TOKEN` for YouTube fallback
/root/.openclaw/workspace/memory/2026-03-22.md:29:  - `[dangerous-exec]` Shell command execution detected (child_process) (src/core/token-store.js:54)
```

### ⚠️  CREDENTIAL

```
/root/.openclaw/workspace/knowledge/security/sensitive-data-scan-2026-03-22.md:41:/root/.openclaw/workspace/skills/skills/himalaya/SKILL.md:21:3. IMAP/SMTP credentials configured (password stored securely)
/root/.openclaw/workspace/skills/skills/copywriting/SKILL.md:191:5. **Certifications or credentials:** If you have relevant ones. "Certified HubSpot Partner" or "10 years building automation systems."
/root/.openclaw/workspace/skills/skills/himalaya/SKILL.md:21:3. IMAP/SMTP credentials configured (password stored securely)
/root/.openclaw/workspace/skills/security-audit/references/risk-patterns.md:16:### Credential Theft
/root/.openclaw/workspace/memory/2026-03-22.md:28:  - `[env-harvesting]` Environment variable access combined with network send — possible credential harvesting (src/tools/mcp/shared.js:95)
/root/.openclaw/workspace/memory/2026-03-22.md:64:- **Fix:** If users may be mutually untrusted, split trust boundaries (separate gateways + credentials, ideally separate OS users/hosts). If intentionally running shared-user access, set `agents.defaults.sandbox.mode="all"`, keep `tools.fs.workspaceOnly=true`, deny runtime/fs/web tools unless required, and keep personal/private identities + credentials off that runtime.
```

### ⚠️  MNEMONIC

```
/root/.openclaw/workspace/skills/security-audit/references/risk-patterns.md:18:- `mnemonic` - Wallet mnemonic
```

## 建议

1. 检查上述文件是否包含真实的敏感数据
2. 如是配置示例，请使用占位符 (如 `YOUR_API_KEY`)
3. 如是真实密钥，请立即迁移到安全存储
4. 考虑将敏感配置添加到 

