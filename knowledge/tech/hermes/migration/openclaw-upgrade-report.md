# OpenClaw 升级状态报告

> **报告日期**: 2026-04-30 17:17  
> **执行人**: 小群（AI Agent）

---

## 一、升级结果

| 项目 | 状态 |
|------|------|
| **目标版本** | 2026.4.27 ✅ |
| **实际版本** | 2026.4.27 (cbc2ba0) ✅ |
| **升级耗时** | ~4 分钟（npm install） |
| **回滚可能** | ✅ 备份在 `~/.openclaw/openclaw.json.bak.4.12` |
| **Node.js 版本** | v22.19.0 ✅（升级时 npm 从 22.16.0 更新到 22.19.0） |

---

## 二、系统运行状态

### 硬件资源

| 指标 | 数值 | 评估 |
|------|------|------|
| 磁盘 | 4.4G used / 7.9G total（3.4G 可用） | ⚠️ 偏紧 |
| 内存 | 2.3G used / 5.7G total（2.8G available） | ✅ 正常 |
| Swap | 613M used / 5.5G total | ⚠️ 有 swap 使用 |
| 负载 | 1.48 / 1.69 / 1.64 | ⚠️ NAS 偏高 |
| 运行时间 | 109 天 | ✅ 稳定 |

### Gateway 状态

| 指标 | 数值 | 评估 |
|------|------|------|
| PID | 2005 | ✅ 运行中 |
| 端口 | 127.0.0.1:18789 | ✅ 监听中 |
| 内存占用 | 568MB（RSS） | ⚠️ 偏高 |
| 启动耗时 | ~11 秒 | ✅ 正常 |
| Gateway ready | 17:11:28 | ✅ 已就绪 |

### ⚠️ 关键问题

**1. 飞书通道未连接**
- 旧版 Gateway（16:12）飞书 WebSocket 正常连接
- 升级后新版 Gateway（17:06/17:11）**日志中未看到飞书 WebSocket 连接日志**
- 有 "stuck session: feishu:direct" 警告（17:03, 17:15）
- 有 "Outbound not configured for channel: feishu" 错误（16:54）
- **可能原因**: 新版 Gateway 启动后飞书通道加载延迟，或配置变化导致需要手动触发

**2. browser-control 插件失败**
- `Cannot find package 'ajv'` 错误
- 这是 2026.4.27 的已知问题（CHANGELOG 中有提到修复路径）
- **修复方法**: `openclaw plugins deps` 或 `openclaw doctor --repair`

**3. systemd 服务配置过时**
- Gateway service 状态为 "disabled"
- 实际通过直接进程方式运行
- 建议更新 systemd service 配置

**4. Stuck Session**
- `agent:main:feishu:direct:ou_b4dbeeeeb2e142f546f268fc7cf60581` 反复出现 processing 状态
- 这可能是升级过渡期间的残留会话

---

## 三、插件状态

### 已加载插件（7 个）

| 插件 | 状态 | 说明 |
|------|------|------|
| acpx | ✅ | 已注册（lazy） |
| bonjour | ✅ | 有 name conflict 警告（正常） |
| browser | ❌ | ajv 依赖缺失 |
| device-pair | ✅ | 正常 |
| memory-core | ✅ | 正常 |
| phone-control | ✅ | 正常 |
| talk-voice | ✅ | 正常 |

### 已安装的运行时依赖

| 依赖包 | 安装时间 | 用途 |
|--------|----------|------|
| @mariozechner/pi-ai@0.70.5 | 13.7s | Fireworks 插件 |
| node-edge-tts@^1.2.10 | 2.9s | Microsoft 插件 |
| @tencent-connect/qqbot-connector@^1.1.0 等 | 3.3s | QQBot 插件 |
| @mozilla/readability, linkedom | 3.3s | Web Readability |
| chokidar@^5.0.0 | 1.9s | Gateway 核心 |

### 插件运行时占用

- **plugin-runtime-deps**: 1.2GB ⚠️（占磁盘空间较大）

---

## 四、业务运行状态

### OpenClaw Cron 任务（3 个）

| 任务 | 状态 | 说明 |
|------|------|------|
| daily-reflection (04:00) | ✅ | 上次执行成功（57s），下次: 05-01 04:00 |
| security-audit (周日 04:00) | ✅ | 上次执行成功（101s），下次: 05-04 04:00 |
| rent-bill-reminder (每月 25 日 09:00) | ⚠️ | 上次执行失败（400 错误），下次: 05-25 09:00 |

### 系统 Cron 任务（17 个）

| 任务 | 状态 |
|------|------|
| process-monitor（每小时） | ✅ 运行中 |
| script-integrity-check（06:00,18:00） | ✅ |
| cleanup-logs（00:00） | ✅ |
| daily-backup（01:00） | ✅ |
| nightly-security-audit（周一三五日 03:10） | ✅ |
| sensitive-data-scan（06:00） | ✅ |
| morning-briefing（08:00） | ✅ |
| weekly-reflection（周日 03:00） | ✅ |
| monthly-reflection（每月 1 日 03:00） | ✅ |
| daily-report（08:30） | ✅ |
| weekly-review（周五 18:30） | ✅ |
| weekly-planning reminder（周五 17:00） | ✅ |
| github-sync（20:00） | ✅ |
| auto-archive（05:00） | ✅ |
| tmp-cleanup（03:05） | ✅ |
| sync-frpc-ssh-port（06:35） | ✅ |
| monitor-crontab-change（每 10 分钟） | ✅ |
| backup-synoman-config（00:00） | ✅ |
| synosched 任务（周二/一 02:15/02:35） | ✅ |

---

## 五、升级中的配置修复

### thinkingFormat 兼容性修复 ✅

新版不再支持 `thinkingFormat: "qwen"`，已修改为 `"deepseek"`：

| 模型 | 修改前 | 修改后 |
|------|--------|--------|
| bailian/qwen3.5-plus | qwen | deepseek |
| bailian/qwen3-max-2026-01-23 | qwen | deepseek |
| bailian/glm-5 | qwen | deepseek |
| bailian/glm-4.7 | qwen | deepseek |
| bailian/kimi-k2.5 | qwen | deepseek |

---

## 六、待处理问题

### 🔴 必须修复

1. **飞书通道连接** — 新版 Gateway 飞书未显示连接日志
2. **browser-control 插件 ajv 缺失** — `openclaw doctor --repair`

### 🟡 建议修复

3. **rent-bill-reminder 上次失败** — 400 错误需排查
4. **daily-reflection timeoutSeconds 过低** — 当前 120s，历史执行 57s，建议增加到 300s
5. **systemd service 配置** — 更新为当前版本路径
6. **plugin-runtime-deps 清理** — 旧版本依赖可清理释放空间

### 🟢 可选优化

7. **npm 缓存清理** — 再次清理释放空间
8. **旧版备份清理** — 确认稳定后可清理 `~/.openclaw/*-backup-4.12` 文件
9. **Bonjour name conflict** — 多个 Gateway 实例导致命名冲突（无害但日志有噪音）

---

## 七、优化建议

### 1. 空间优化（紧急）

```
plugin-runtime-deps: 1.2GB → 清理旧版本可释放约 600MB
npm cache: → 定期 npm cache clean --force
旧备份: → 稳定后清理 ~/.openclaw/*-backup-4.12*
```

### 2. Gateway 稳定性

- 运行 `openclaw doctor --repair` 修复插件依赖
- 更新 systemd service 配置以匹配新版本
- 建议启用 systemd service（`openclaw gateway install`）

### 3. Cron 任务优化

- `daily-reflection` timeoutSeconds 从 120 → 300
- `rent-bill-reminder` 检查 400 错误原因（可能是 scheduler 飞书账号配置问题）
- Cron 任务 `delivery.channel` 配置优化（2 个任务 delivery.mode=none 但 preview 显示找不到 channel）

### 4. 配置清理

- 清理 `channels.feishu.accounts.scheduler.allowFrom` 和 `channels.feishu.accounts.default.allowFrom`（导致 config reload 检测变化）
- 确认 `openclaw.json` 中没有新版不支持的配置项

---

## 八、下一步行动

1. **立即**: 执行 `openclaw doctor --repair` 修复插件依赖
2. **立即**: 确认飞书通道连接状态并修复
3. **短期**: 清理旧版本运行时依赖释放磁盘空间
4. **短期**: 修复 rent-bill-reminder 400 错误
5. **中期**: 更新 systemd service 配置
6. **中期**: 升级 Node.js 到 v22.19.0+（如需要）
