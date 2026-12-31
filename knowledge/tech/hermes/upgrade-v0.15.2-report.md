# Hermes v0.13 → v0.15.2 升级报告

**升级日期:** 2026-05-31
**版本跨度:** v0.13.0 (2026.5.7) → v0.15.2 (v2026.5.29.2)
**停机时间:** ~3 分钟（含 lazy install）

## 升级过程

| 步骤 | 耗时 | 备注 |
|------|------|------|
| 备份源码+配置 | 1 min | rsync 排除 venv → 70M |
| 下载 tarball | 28s | 31M, GitHub CDN |
| 解压+并行安装 | 15 min | venv + uv pip install |
| 额外依赖(feishu/fastapi/edge-tts) | 5 min | |
| config migrate v23→v24 | 自动 | |
| 切换 symlink + 启动 Gateway | 3 min | lazy install discord.py |
| **总计** | ~25 min | 实际停机 ~3 min |

## 验证结果

- ✅ Gateway: 飞书 WebSocket 连接正常
- ✅ Provider: DeepSeek 200, Volcengine 200, ZAI 429(频率限制非故障)
- ✅ Cron: 12/12 jobs enabled
- ✅ 飞书消息推送: 成功
- ✅ Secret Redaction: 默认开启

## 关键变更(v0.14 + v0.15)

### A档-高价值特性
1. **Kanban 多代理平台** — 104 PRs, 自动分解/Swarm拓扑/每task不同模型/worktree隔离
2. **hermes proxy** — 本地OpenAI兼容代理, OAuth Provider转标准API
3. **session_search 4500x加速+免费** — FTS5直接索引, 90s→20ms, 零token
4. **Skill Bundles** — 一个/命令加载多skill
5. **Secret Redaction默认开启** — 自动遮蔽API Key

### B档-中等价值
6. **Bitwarden Secrets Manager** — 一个token替代所有API Key
7. **/handoff实时转交** — 活跃会话中无缝切换模型
8. **LSP语义诊断** — write_file/patch后自动语法检查
9. **xAI Grok OAuth+1M上下文** — 需SuperGrok订阅
10. **x_search工具** — 内置Twitter搜索

### C档-低优先级
- Dashboard前端重构, MCP Catalog, ntfy平台, 冷启动加速20s, skills.sh 858→19932

## 回滚方案

备份位于 `/volume1/hermes-upgrade-backup/`:
- hermes-agent-0.13-source/ (70M源码)
- hermes-home-config-20260531.tar.gz (9K配置)

旧版保留于 `/usr/local/lib/hermes-agent-0.13/` (552M), 稳定24h后清理。

回滚命令:
```bash
systemctl --user stop hermes-gateway
rm /usr/local/bin/hermes
ln -s /usr/local/lib/hermes-agent-0.13/venv/bin/hermes /usr/local/bin/hermes
# 恢复旧 systemd service + 重启
```

## 新特性行动计划

| 优先级 | 行动 | 状态 |
|--------|------|------|
| P0 | session_search加速验证 | 已生效 |
| P1 | hermes proxy vs ModelProxy评估 | 待执行 |
| P1 | Kanban多代理试用(研究/知识库/代码) | 待执行 |
| P2 | Skill Bundles工作流打包 | 待执行 |
| P2 | /handoff模型切换试用 | 待执行 |
| P3 | Bitwarden Secrets Manager细化方案 | 待执行 |
| P3 | x_search集成到资讯cron | 待执行 |
