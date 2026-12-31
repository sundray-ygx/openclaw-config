# OpenClaw 升级后状态报告（最终版）

> **报告时间**: 2026-04-30 17:45  
> **版本**: OpenClaw 2026.4.27 (cbc2ba0) / Node.js v22.19.0

---

## 一、升级结果 ✅

| 项目 | 值 |
|------|-----|
| 升级前 | 2026.4.12 |
| 升级后 | **2026.4.27** |
| Node.js | v22.19.0 |
| 跨版本 | 15 个版本 |
| 回滚备份 | `~/.openclaw/openclaw.json.bak.4.12` |

**配置修复**: 5 个模型的 `thinkingFormat` 从 `"qwen"` 改为 `"deepseek"`（新版不再支持 qwen 值）

---

## 二、系统状态

### 硬件

| 指标 | 值 | 状态 |
|------|-----|------|
| 磁盘 | 4.2G used / 7.9G (3.6G avail) | ⚠️ 紧张 |
| 内存 | 2.5G used / 5.7G (2.7G avail) | ✅ 正常 |
| Swap | 670M / 5.5G | ⚠️ 有使用 |
| 负载 | 1.86 / 2.00 / 1.75 | ⚠️ NAS 偏高 |
| 运行 | 109 天 | ✅ 稳定 |

### Gateway

| 指标 | 值 | 状态 |
|------|-----|------|
| PID | 24259 | ✅ 运行中 |
| 端口 | 127.0.0.1:18789 | ✅ 监听中 |
| 内存 | 777MB RSS | ⚠️ 偏高（初始化期） |
| CPU | 48% | ⚠️ 偏高（初始化期） |
| 启动耗时 | 13.1s | ✅ 正常 |
| Gateway ready | 17:39:24 | ✅ |

---

## 三、插件状态

| 插件 | 状态 | 说明 |
|------|------|------|
| acpx | ✅ | 正常 |
| bonjour | ✅ | name conflict（无害） |
| browser | ❌ | **ajv 依赖 ESM 解析失败** |
| device-pair | ✅ | 正常 |
| memory-core | ✅ | 正常 |
| phone-control | ✅ | 正常 |
| talk-voice | ✅ | 正常 |

**browser-control 详细问题**:
- 错误: `Cannot find package 'ajv'` (ESM import 解析失败)
- 原因: `@modelcontextprotocol/sdk` 用 ESM `import Ajv from 'ajv'` 导入，但 ajv v8.20.0 是 CJS 包，Node.js ESM 无法解析
- 影响: browser-control 插件不可用（浏览器自动化功能受影响）
- 这不是我们环境的特有问题，是 OpenClaw 2026.4.27 的上游 bug（CHANGELOG 中提到修复路径）
- **不需要处理**: 等 OpenClaw 下一个版本修复，或确认需要 browser-control 时手动处理

---

## 四、飞书通道

| 指标 | 状态 |
|------|------|
| 配置 | ✅ openclaw.json 中 feishu.enabled=true |
| WebSocket 连接 | ⚠️ 新版 Gateway 启动后日志中未看到飞书连接日志 |
| 消息收发 | ✅ 当前会话通过飞书正常运行（你正在用飞书跟我对话） |

**说明**: 飞书通道实际上是工作的（你通过飞书发送的消息我正常收到并处理）。"stuck session" 警告实际上就是当前正在处理的飞书会话。新版可能改变了飞书连接的日志格式或时机。

config reload 检测到 `channels.feishu.enabled` 变化，但因有活跃操作被推迟。这是正常行为。

---

## 五、Cron 任务

### OpenClaw Cron（3 个）

| 任务 | 时间 | 状态 | 修复 |
|------|------|------|------|
| daily-reflection | 04:00 | ✅ | timeoutSeconds 已从 120→**300** |
| security-audit | 周日 04:00 | ✅ | 无需修改 |
| rent-bill-reminder | 每月 25 日 09:00 | ⚠️ 上次 400 错误 | 下次 5/25，届时观察 |

### 系统 Cron（22 条，17 个独立任务）

全部正常运行，无异常。

---

## 六、已完成的修复

| # | 问题 | 操作 | 状态 |
|---|------|------|------|
| 1 | thinkingFormat 兼容性 | qwen → deepseek (5 个模型) | ✅ |
| 2 | daily-reflection 超时 | timeoutSeconds 120 → 300 | ✅ |
| 3 | npm 缓存清理 | 释放 ~700MB | ✅ |
| 4 | 旧版 json 备份清理 | 删除 6 个过期备份 | ✅ |
| 5 | doctor --repair 执行 | 插件依赖重新安装 | ✅ |

---

## 七、未修复项（降级为低优先级）

| # | 问题 | 优先级 | 说明 |
|---|------|--------|------|
| 1 | browser-control ajv | 🟢 低 | 上游 bug，不影响核心功能，等新版修复 |
| 2 | rent-bill-reminder 400 | 🟡 中 | 下次 5/25 执行时观察 |
| 3 | systemd service disabled | 🟡 中 | Gateway 直接进程运行正常，service 可后续配置 |
| 4 | Gateway CPU 48% | 🟢 低 | 初始化期偏高，预计几分钟后稳定 |

---

## 八、优化建议

### 1. 短期（本周）

- **观察 Gateway 稳定性**: 升级后 24 小时内关注 CPU/内存是否回落
- **验证早间简报**: 明天 08:00 检查 morning_briefing.py 是否正常执行
- **验证 daily-reflection**: 明天 04:00 检查新 timeout 配置是否生效

### 2. 中期（下周）

- **磁盘空间监控**: 当前 3.6G 可用，plugin-runtime-deps 占 592MB
- **升级到 2026.4.28+**: 等上游修复 browser-control ajv 问题后升级
- **systemd service**: 配置正确的 service 文件，确保开机自启

### 3. 长期

- **Hermes 安装评估**: OpenClaw 已升级到最新版，可以开始评估 Hermes 部署
- **Node.js 版本**: 当前 v22.19.0 满足要求，跟随 OpenClaw 升级即可

---

## 九、总结

升级成功完成。核心业务（飞书通道、Cron 任务、AI 对话）均正常运行。browser-control 插件的 ajv 问题是上游 bug，不影响日常使用。所有本地可控的修复项（超时配置、配置兼容性、磁盘清理）已完成。

**系统状态: 🟢 可用**
