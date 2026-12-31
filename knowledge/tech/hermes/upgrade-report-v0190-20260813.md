# Hermes Agent 升级报告 v0.18.0 → v0.19.0

> **升级日期**: 2026-08-13
> **升级前版本**: v0.18.0 (2026.7.1)
> **升级后版本**: v0.19.0 (2026.7.20) — *The Quicksilver Release*
> **升级方式**: pip install hermes-agent==0.19.0
> **耗时**: ~5 分钟（含配置迁移 + gateway 重启）

---

## 一、升级过程记录

| 步骤 | 操作 | 状态 | 备注 |
|------|------|------|------|
| 1 | 备份 config.yaml + state.db + skills | ✅ | pre-v0191.backup |
| 2 | 清理 Playwright + npm 缓存 | ✅ | 释放 ~880MB |
| 3 | pip install hermes-agent==0.19.0 | ✅ | 同时升级 Pillow 到 12.2.0 |
| 4 | hermes config migrate | ✅ | v27 → v33 |
| 5 | 重启 gateway | ✅ | ⚠️ 遇到飞书兼容性问题 |
| 6 | 升级 lark-oapi 1.5.3 → 1.7.2 | ✅ | 修复 `extra_ua_tags` 参数错误 |
| 7 | 二次重启 gateway | ✅ | 飞书连接成功 |
| 8 | 冒烟测试 | ✅ | 版本/配置/进程全部正常 |
| 9 | state.db VACUUM | ✅ | 释放 1.2MB（数据量大，碎片少） |
| 10 | 新增月度巡检 cron | ✅ | 每月1日 09:00，飞书推送 |

### ⚠️ 已知问题与修复

**问题**：v0.19.0 飞书适配器使用了 `extra_ua_tags` 参数，但随附的 lark-oapi 1.5.3 版本不支持该参数，导致飞书 WebSocket 连接失败。

**根因**：hermes-agent 包的 `install_requires` 没有锁定 lark-oapi 的最低版本。

**修复**：手动 `pip install --upgrade lark-oapi` 升级到 1.7.2，问题解决。

---

## 二、新版本核心特性

### 🚀 1. 响应速度提升 ~80%（最重要）

**是什么**：冷启动初始化时间从 ~4.3 秒降到 ~0.9 秒，首 token 速度提升约 80%。

**应用场景**：
- 飞书对话响应更快，不再"等半天"
- cron 任务启动更快，延迟更低
- TUI 里切换对话、新开会话更顺滑

**使用方式**：无需任何操作，自动生效。

---

### 💭 2. 推理过程实时流式展示

**是什么**：使用推理模型（如 deepseek-R1、o3）时，思考过程不再转圈圈等结果，而是逐 token 流式展示。

**应用场景**：
- 复杂代码调试、方案设计时，可以看到推理过程，提前判断方向对不对
- 长任务不再"黑盒等待"

**使用方式**：无需操作，自动生效。TUI 中可以看到思考过程的折叠/展开。

---

### 🔐 3. 智能审批（Smart Approvals）

**是什么**：默认开启，Hermes 会自动判断 flagged 命令的风险等级，低风险自动放行，高风险才会拦住问你。

**应用场景**：
- 日常运维命令不再反复确认，提升效率
- 真正危险的操作（删库、批量修改）仍会拦截

**使用方式**：
```bash
# 查看审批配置
hermes config get agent.smart_approvals
# 关闭（不推荐）
hermes config set agent.smart_approvals false
```

---

### 🔑 4. 密码管理器集成（Bitwarden / 1Password）

**是什么**：可以直接从 Bitwarden 或 1Password 读取密钥，不用把 API key 明文存在配置文件里。

**应用场景**：
- 更安全地管理多个平台的 API key
- 密钥集中管理，轮换方便

**使用方式**：
```bash
# Bitwarden
hermes config set secrets.provider bitwarden
# 1Password
hermes config set secrets.provider 1password
```
> 🔴 注意：当前 NAS 上没有安装 Bitwarden/1Password CLI，此功能暂不可用。需要时再部署。

---

### 👁️ 5. 子代理实时观察（Live Subagent View）

**是什么**：用 `delegate_task` 派生子代理时，可以实时看到子代理的工作进度，不用等最后结果。

**应用场景**：
- 并行跑多个任务时，实时了解每个子任务进展
- 调试长任务时，不用等到全部完成才发现走偏了

**使用方式**：使用 `delegate_task` 工具时自动生效，TUI/桌面端会显示子代理实时输出。

---

### 📦 6. 可靠消息投递（Durable Delivery Ledger）

**是什么**：gateway 崩溃也不会丢失已生成的回复，重启后会把没发出去的消息补发。

**应用场景**：
- 升级、重启 gateway 时，正在进行的飞书对话不会丢消息
- 系统异常恢复后，cron 任务的推送结果不会丢失

**使用方式**：自动生效，无需配置。

---

### 💻 7. 订阅管理命令（/subscription + /topup）

**是什么**：可以直接在 CLI 里管理 Nous 订阅和充值，不用跳网页。

**应用场景**：
- 查用量、续费、加额度

**使用方式**：
```bash
# 查看订阅状态
hermes /subscription
# 充值
hermes /topup
```
> 🔵 说明：当前使用的是火山引擎（volcengine）自有 API，不走 Nous 订阅，此功能不适用。

---

### 🛠️ 8. CLI 新增命令

| 命令 | 功能 |
|------|------|
| `!` | 直接进入 shell 模式（不用每次加 terminal 前缀） |
| `/init` | 初始化新项目 |
| `/diff` | 查看当前变更差异 |
| `/context` | 管理上下文 |
| `/focus` | 聚焦特定文件/目录 |

**使用方式**：在 TUI 交互模式下输入 `/` 查看全部命令。

---

## 三、配置变更

### 配置版本
- 升级前：v27
- 升级后：v33
- 迁移工具自动处理，无需手动修改

### 新增配置项（部分）
- `agent.smart_approvals` — 智能审批开关
- `secrets.provider` — 密码管理器提供商
- 大量新增 platform/provider 环境变量（191 个可选，大部分未配置属正常）

---

## 四、对当前业务的影响

| 业务 | 影响 | 说明 |
|------|------|------|
| 飞书对话 | ✅ 正向 | 响应更快，消息不丢 |
| 定时任务（9个cron） | ✅ 正向 | 启动更快，投递更可靠 |
| 飞书推送 | ✅ 正常 | lark-oapi 升级后恢复正常 |
| 知识库/技能 | ✅ 无影响 | 数据结构未变 |
| 现有脚本 | ✅ 兼容 | API 向后兼容 |
| TUI 使用 | ✅ 正向 | 流式渲染更顺滑 |

---

## 五、备份与回滚方案

### 备份文件
| 文件 | 路径 |
|------|------|
| 配置文件 | `~/.hermes/config.yaml.pre-v0191.backup` |
| 状态数据库 | `~/.hermes/state.db.pre-v0191.backup` |
| 技能目录 | `~/.hermes/skills.pre-v0191.backup.tar.gz` |

### 回滚命令
```bash
# 1. 停 gateway
kill <gateway_pid>

# 2. 回滚版本
/usr/local/lib/hermes-agent-0.16/venv/bin/pip install hermes-agent==0.18.0

# 3. 恢复配置
cp ~/.hermes/config.yaml.pre-v0191.backup ~/.hermes/config.yaml

# 4. 重启 gateway
hermes gateway run
```

> 回滚预计耗时 ~3 分钟。

---

## 六、后续建议

1. **观察 1-2 周**：确认 v0.19.0 稳定性，特别是飞书推送和 cron 任务
2. **v0.20.0 评估**：v0.20.0 主打语音功能，NAS 场景价值不大，建议等 v0.20.x 稳定版再考虑
3. **lark-oapi 版本锁定**：下次升级 hermes-agent 后，检查 lark-oapi 是否需要同步升级
4. **试试新功能**：`/diff` 和 `/context` 在日常开发中挺实用的

---

*升级报告生成于 2026-08-13*
