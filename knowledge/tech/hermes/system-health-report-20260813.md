# 系统健康巡检诊断报告

> **巡检时间**: 2026-08-13 17:30
> **巡检范围**: Hermes Agent + 定时任务 + NAS 系统级 + 依赖服务
> **巡检方式**: 只读诊断，无任何修改操作
> **当前 Hermes 版本**: v0.18.0 (2026.7.1)

---

## 一、总览评分

| 维度 | 状态 | 评分 | 说明 |
|------|------|------|------|
| 系统整体 | 🟢 良好 | 85/100 | 核心业务正常，有少量可优化项 |
| 定时任务 | 🟡 注意 | 75/100 | 14个任务13个正常，1个飞书投递失败 |
| Hermes 系统 | 🟡 注意 | 78/100 | 版本滞后2个小版本，配置有告警项 |
| NAS 系统 | 🟢 良好 | 90/100 | 运行214天稳定，资源充足 |
| 磁盘空间 | 🟡 注意 | 70/100 | 系统盘77%偏高，数据盘充裕 |

---

## 二、定时任务巡检（14个）

### 2.1 任务清单

| # | 任务名称 | 调度 | 类型 | 最近运行 | 状态 | 备注 |
|---|---------|------|------|---------|------|------|
| 1 | morning-briefing | 每日 08:00 | no_agent脚本 | 今日 08:01 | 🟡 投递失败 | **飞书卡片字段校验失败**，内容生成成功但推送失败 |
| 2 | daily-reflection | 每日 22:00 | agent | 昨日 22:10 | ✅ 正常 | |
| 3 | 知识库自动归档 | 每日 01:00 | no_agent脚本 | 今日 01:00 | ✅ 正常 | |
| 4 | ⏰ 定时任务健康巡检 | 每日 09:00 | agent | 今日 09:00 | ✅ 正常 | |
| 5 | weekly-review | 每周五 19:00 | agent | 8/10 | ✅ 正常 | |
| 6 | weekly-reminder | 每周五 17:00 | agent | 8/7 | ✅ 正常 | |
| 7 | 微信资讯知识提炼 | 每周五 20:00 | agent | 8/7 | ✅ 正常 | |
| 8 | 课程资料自动归入 | 每周一 04:00 | agent | 8/10 | ✅ 正常 | |
| 9 | security-audit | 每周日 04:00 | agent | 8/9 | ✅ 正常 | |
| 10 | rent-bill-reminder (13B402) | 每月25日 09:00 | agent | 7/25 | ✅ 正常 | |
| 11 | rent-payment-reminder (16A503) | 每月27日 09:00 | agent | 7/27 | ✅ 正常 | |
| 12 | rent-quarterly-report | 每季首日 10:00 | agent | 7/1 | ✅ 正常 | |
| 13 | rent-annual-report | 每年1/5 10:00 | agent | 未运行过 | ⚪ 待验证 | 首次运行在2027-01-05 |
| 14 | openclaw-archive-cleanup | 每年6/7 03:00 | agent | 6/7 | ✅ 正常 | 低频维护任务 |

### 2.2 异常项深度分析

#### 🔴 异常1：morning-briefing 飞书推送失败（连续多日）

**现象**: 脚本执行成功，但飞书卡片投递返回 `[99992402] field validation failed`
**首次出现**: 至少 6/23 起（gateway 启动通知同样失败）
**影响范围**:
- morning-briefing 每日早间简报 → 飞书推送失败
- gateway 启动通知 → 失败
- 但其他 agent 任务（rent-bill 等）deliver=local，不受影响

**根因推测**: 飞书卡片 JSON 格式与飞书开放平台最新 API 不兼容。可能是卡片模板中某个字段结构变了，或者 `build_multi_section_card` 生成的格式不符合当前飞书接口要求。

**验证方法**: 手动调用 `send_card` 函数打印错误详情，或查看飞书开放平台错误码 99992402 对应原因。

---

## 三、Hermes Agent 系统健康

### 3.1 进程状态

| 进程 | PID | 运行时长 | 内存占用 | 状态 |
|------|-----|---------|---------|------|
| hermes TUI (主进程) | 27107 | 约3小时 | 60MB | ✅ 正常 |
| TUI Node 前端 | 27163 | 约3小时 | 138MB | ✅ 正常 |
| TUI Gateway Python | 27174 | 约3小时 | 138MB | ✅ 正常 |
| Hermes Gateway (飞书) | 18714 | 41天 | 358MB | ✅ 正常 |

### 3.2 配置健康度

**配置版本**: v27（最新 v32，落后 5 个版本）

**配置告警项**:
| 告警 | 级别 | 影响 |
|------|------|------|
| `providers.?: unknown config keys ignored: auth_type, headers` | ⚠️ 警告 | volcengine provider 配置中有不识别的 key（auth_type, headers），可能是旧版配置残留，不影响功能但产生噪音日志 |
| `display.personality` 已设但 `agent.personalities` 为空 | ℹ️ 提示 | 人设覆盖功能被跳过，无实质影响 |
| Config version 27 → 32 | ⚠️ 警告 | 配置格式版本落后，升级后需要执行 `hermes config migrate` |

**已配置并可用的服务**:
- ✅ GLM (智谱)
- ✅ DeepSeek
- ✅ ZAI (在野/Coding)
- ✅ Notion API
- ✅ 飞书 (Feishu)

### 3.3 日志错误统计（近3天）

| 错误类型 | 次数 | 级别 | 说明 |
|---------|------|------|------|
| 飞书字段校验失败 (99992402) | ≥2次/日 | 🔴 高 | morning-briefing + gateway 启动通知 |
| OpenRouter 支付/余额错误 | 多次/日 | 🟡 中 | 辅助模型调用失败，自动降级，不影响主流程 |
| Nous 认证未配置 | 多次/日 | 🟡 中 | 同上 |
| Chrome/Playwright 未找到 | 2次 | 🟡 中 | browser_navigate 工具不可用 |
| vision_analyze 模型不支持图片 | 1次 | 🟡 中 | 当前主模型 doubao-seed 不支持 vision 输入 |
| Lark 连接异常断开 | 1次 | 🟢 低 | 飞书 WebSocket 重连，自动恢复 |

### 3.4 存储占用

| 目录 | 大小 | 说明 |
|------|------|------|
| knowledge/ | 362MB | 知识库（主数据） |
| state.db | 331MB | Hermes 状态数据库（持续增长） |
| sessions/ | 95MB | 会话历史 |
| logs/ | 22MB | 日志 |
| memory/ | 14MB | 日志日记 |
| skills/ | 12MB | 技能 |

> **关注**: state.db 331MB 且会持续增长，建议定期清理或 VACUUM。

---

## 四、NAS 系统级健康

### 4.1 基本信息

| 项 | 值 |
|----|-----|
| 设备型号 | Synology DS220+ (geminilake) |
| 系统版本 | DSM (内核 4.4.302+) |
| 运行时长 | 214 天 20 小时 |
| 负载均值 | 0.74 / 0.62 / 0.62（低负载） |

### 4.2 资源使用

| 资源 | 总量 | 已用 | 可用 | 使用率 | 状态 |
|------|------|------|------|--------|------|
| 内存 | 5.6GB | 2.2GB | 2.9GB (可用) | 39% | ✅ 充裕 |
| Swap | 5.4GB | 526MB | 4.9GB | 10% | ⚠️ 轻微使用 |
| 系统盘 (/dev/md0) | 7.9GB | 5.9GB | 1.9GB | **77%** | 🟡 偏高 |
| 数据盘 volume1 | 1.8TB | 685GB | 1.1TB | 39% | ✅ 正常 |
| 数据盘 volume2 | 1.8TB | 904GB | 875GB | 51% | ✅ 正常 |

### 4.3 系统盘空间分析（77% 偏高）

| 目录 | 大小 | 说明 |
|------|------|------|
| /usr | 2.8GB | 系统程序 |
| /root | 2.5GB | root 用户数据 |
| /root/.hermes | 1.3GB | Hermes 主目录 |
| /root/.cache | 624MB | 缓存（可清理） |
| /root/.cache/ms-playwright | 555MB | Playwright 浏览器缓存 |
| /usr/local/lib/hermes-agent-0.16 | 747MB | Hermes 安装目录 |
| /usr/local/node-v22.19.0 | 479MB | Node.js 运行时 |
| /root/.npm | 328MB | npm 缓存（可清理） |

**可安全清理空间 (约 800MB+)**:
- /root/.cache/ms-playwright → 555MB（Playwright 浏览器，但 browser_navigate 本身不可用）
- /root/.npm → 328MB（npm 缓存）

### 4.4 RAID 状态

| 阵列 | 级别 | 成员盘 | 状态 |
|------|------|--------|------|
| md0 (系统) | RAID1 | sata1p1 + sata2p1 | ✅ [UU] 正常 |
| md1 (交换) | RAID1 | sata1p2 + sata2p2 | ✅ [UU] 正常 |
| md2 (数据) | RAID1 (单盘) | sata2p3 | ⚠️ [U] 单盘 |
| md3 (数据) | RAID1 (单盘) | sata1p3 | ⚠️ [U] 单盘 |

> 注：DS220+ 为2盘位，两块盘各自独立做 Basic/RAID1 单盘模式（volume1 和 volume2 各自独立，不组成存储池），这是有意为之的配置。

### 4.5 Docker 容器

| 容器 | 镜像 | 运行时长 | 内存 | 状态 |
|------|------|---------|------|------|
| vaultwarden | vaultwarden/server:latest | 2个月 | 60MB | ✅ healthy |
| sing-box | ghcr.io/sagernet/sing-box:latest | 3个月 | 17MB | ✅ 正常 |
| projects-console-1 | projects-console | 4周 | 3.3MB | ✅ 正常 |
| projects-console-api-1 | projects-console-api | 4周 | 57MB | ✅ 正常 |

### 4.6 其他服务

| 服务 | 状态 | 备注 |
|------|------|------|
| frpc | ✅ 运行中 | 进程 PID 25437，运行 2 个月+ |
| fail2ban | ✅ 运行中 | sshd 监控，当前 0 封禁 |
| bill-to-notion | ✅ 运行中 | uvicorn web 服务，139天 |
| Docker daemon | ✅ 运行中 | 4 个容器 |
| hermes-gateway.service | ❌ 未安装 systemd 服务 | gateway 以手动方式运行（PID 18714），非 systemd 管理 |

---

## 五、异常汇总与优化建议

### 🔴 高优先级（建议立即处理）

#### 1. morning-briefing 飞书推送失败
- **现象**: 飞书卡片字段校验错误 99992402，早间简报无法推送至飞书
- **影响**: 每日核心自动化业务失效
- **建议方案**: 检查 `scripts/daily/morning_briefing.py` 中 `send_card` / `build_multi_section_card` 生成的飞书卡片格式，对照飞书最新消息卡片规范修复

#### 2. Hermes Gateway 未用 systemd 管理
- **现象**: gateway 进程手动启动，无 systemd 守护，进程异常退出后无人重启
- **影响**: gateway 意外挂掉后飞书消息完全中断，无人知晓
- **建议方案**: 配置 systemd 服务 `hermes-gateway.service`，设置 `Restart=always`，同时 04:00 自动重启逻辑可移除

### 🟡 中优先级（建议近期处理）

#### 3. 系统盘使用率 77%（偏高）
- **风险**: 系统盘剩余 1.9GB，若继续增长可能导致系统服务异常
- **建议清理**:
  - Playwright 缓存 (555MB) — browser 工具当前不可用，可删
  - npm 缓存 (328MB) — 可清理
  - 合计可释放 ~880MB

#### 4. state.db 持续增长（331MB）
- **风险**: 会话状态数据库无限增长，影响查询性能和磁盘空间
- **建议**: 定期清理过期会话，或执行 `VACUUM` 回收空间

#### 5. volcengine provider 配置告警
- **现象**: `auth_type`, `headers` 配置项不被识别，日志中持续产生警告
- **影响**: 功能正常但日志噪音大
- **建议**: 参照新版 provider 配置规范调整 volcengine 自定义 provider 的配置格式

#### 6. 配置版本落后（v27 → v32）
- **风险**: 升级 Hermes 后可能有兼容性问题
- **建议**: 升级后执行 `hermes config migrate`

### 🟢 低优先级（按需处理）

#### 7. 14 个 cron 中有 8 个 deliver=local
- **说明**: 任务执行结果保存在本地，不会主动推送给你
- **建议**: 评估哪些任务需要飞书推送，调整 deliver 配置

#### 8. rent-annual-report 未验证
- **说明**: 年度账单任务尚未运行过（首次 2027-01-05）
- **建议**: 下次手动运行一次验证逻辑正确性

#### 9. sessions/ 目录 95MB
- **建议**: 定期归档或清理超期会话

---

## 六、优化操作清单（待决策）

| # | 操作 | 优先级 | 预计耗时 | 风险等级 |
|---|------|--------|---------|----------|
| 1 | 修复 morning-briefing 飞书卡片推送 | 高 | 30min | 低 |
| 2 | 配置 hermes-gateway systemd 服务 | 高 | 20min | 低 |
| 3 | 清理 Playwright + npm 缓存（释放 ~880MB） | 中 | 5min | 极低 |
| 4 | state.db VACUUM + 会话清理策略 | 中 | 10min | 低 |
| 5 | 修复 volcengine provider 配置告警 | 中 | 15min | 低 |
| 6 | 运行 hermes config migrate | 中 | 5min | 低 |
| 7 | 评估 cron 任务的 deliver 配置 | 低 | 10min | 极低 |
| 8 | 手动验证 rent-annual-report 任务 | 低 | 20min | 低 |

---

*报告生成时间: 2026-08-13 17:30*
*报告位置: /root/.hermes/knowledge/tech/hermes/system-health-report-20260813.md*
