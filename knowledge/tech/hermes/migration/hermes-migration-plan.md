# Hermes 迁移方案（归档）

> **归档日期**: 2026-04-30  
> **状态**: 待 OpenClaw 升级后继续执行

## 一、背景

Hermes Agent 是由 Nous Research 开发的 AI 代理工具，与 OpenClaw 类似但功能更丰富。
- GitHub: https://github.com/NousResearch/hermes-agent
- Web UI: https://github.com/EKKOLearnAI/hermes-web-ui
- **原生支持从 OpenClaw 迁移**: `hermes claw migrate`

## 二、迁移内容

| OpenClaw | Hermes | 说明 |
|----------|--------|------|
| `~/.openclaw/workspace/SOUL.md` | `~/.hermes/memory/` | Agent 人格定义 |
| `~/.openclaw/workspace/MEMORY.md` | `~/.hermes/memory/` | 长期记忆 |
| `~/.openclaw/workspace/USER.md` | `~/.hermes/memory/` | 用户偏好 |
| `~/.openclaw/workspace/AGENTS.md` | `~/.hermes/` | 工作区规则 |
| `~/.openclaw/workspace/skills/` | `~/.hermes/skills/openclaw-imports/` | 用户技能 |
| `openclaw.json` channels | `~/.hermes/config.yaml` | 平台配置 |
| `openclaw.json` providers | `~/.hermes/auth.json` | API 密钥 |
| `openclaw.json` command allowlist | `~/.hermes/config.yaml` | 安全配置 |

## 三、安装步骤（待执行）

```bash
# 1. 安装 Hermes Agent
curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash
source ~/.bashrc

# 2. 预览迁移
hermes claw migrate --dry-run

# 3. 执行迁移
hermes claw migrate

# 4.（可选）安装 Web UI
npm install -g hermes-web-ui
hermes-web-ui start  # http://localhost:8648
```

## 四、迁移脚本

已保存在: `scripts/migrate-to-hermes.sh`（已归档至本目录）

## 五、前置条件

- [x] OpenClaw 升级到最新版本
- [ ] 磁盘空间 ≥ 1GB（当前仅 3.6GB）
- [ ] 确认 z.ai API Key 在 Hermes 中的兼容性
- [ ] 确认飞书 channel 迁移后的配置
