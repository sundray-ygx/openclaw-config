# NAS + Hermes Agent 健康巡检与性能优化报告

> **巡检日期**: 2026-08-24（v0.20.5 升级当日）
> **触发背景**: Hermes v0.19.0 → v0.20.5 升级完成后的全面体检
> **巡检方式**: 只读诊断（除杀掉巡检自身的残留 du 进程外，无任何变更）

---

## 一、总览

| 层面 | 健康度 | 结论 |
|------|--------|------|
| NAS 系统资源 | 🟢 良好 | 负载 0.36/2核，内存可用 55%，iowait 静止后 0.1% |
| Docker 容器（4个） | 🟢 优秀 | 全部健康，0 异常重启，总内存 <140MB |
| 磁盘 | 🟡 根分区 72% | 今晨已释放 788MB（删旧版），仍有 ~1.2GB 可优化空间 |
| Hermes Gateway | 🟢 优秀 | 升级后零错误，飞书稳定，内存 239MB 正常 |
| Cron 任务（17个） | 🟢 优秀 | 近30天 44 次执行仅 1 次失败（429 限流） |
| state.db | 🟡 偏大 | 371MB，含 153 个 90 天前未归档 session |
| 孤儿/废弃进程 | 🟡 3个 | console 的 vite+esbuild（目录已删进程未死）等 |

---

## 二、NAS 基础设施层

### 2.1 系统资源

| 指标 | 数值 | 评价 |
|------|------|------|
| CPU | Intel Celeron J4025 @2.0GHz 2核 | 入门级，够用 |
| 负载 | 0.36 / 0.55 / 0.63 | 🟢 2核下很空闲 |
| 内存 | 5776MB 总 / 3185MB 可用（55%） | 🟢 健康 |
| Swap | 511/5513MB（9%） | 🟢 轻度使用，正常 |
| iowait | 静止后 0.1% | 🟢 健康 |
| 运行时长 | 225.8 天 | ⚪ 建议下次窗口期重启（非紧急） |

> ⚠️ 巡检插曲：初次采样 iowait 高达 44.9%，追查后确认是**巡检自身的 du 全盘扫描残留进程**（超时未死，持续扫盘 4 分钟），已终止并复测正常。这不是 NAS 问题，但暴露一个事实：J4025 + HDD 下全盘 du 会造成明显 IO 压力，巡检脚本应避免全盘扫描。

### 2.2 Docker 容器

| 容器 | 状态 | 内存 | 重启 | 评价 |
|------|------|------|------|------|
| vaultwarden 1.37.1 | Up 10d (healthy) | 71MB | 0 | 🟢 |
| projects-console-1 | Up 6w | 3MB | 0 | 🟢 |
| projects-console-api-1 | Up 6w | 49MB | 0 | 🟢 |
| sing-box | Up 4mo | 17MB | 0 | 🟢 |

### 2.3 非 Hermes 常驻业务进程

| 进程 | PID | 状态 | 评价 |
|------|-----|------|------|
| bill-to-notion (uvicorn) | 13833 | 正常运行 | 🟢 账单导入业务 |
| model-proxy (node v22) | 23244 | 正常运行 | 🟡 用的旧版独立 node v22.19.0 |
| frpc | 25437 | 正常运行 | 🟢 内网穿透 |
| **console vite + esbuild** | 28702/28713 | **孤儿进程** | 🔴 目录已标记 deleted（projects.bak 已清），进程未死，白占 1.9% 内存 |

### 2.4 磁盘占用

**根分区（7.9G，72%）**：
| 占用项 | 大小 | 可清理性 |
|--------|------|---------|
| /usr/local/lib/hermes-agent-v0.20.5 | 1.2G | 保留（现役） |
| /root/.cache/uv | **806M** | 🟡 可 prune（见建议2） |
| /root/.hermes/state.db | 371M | 保留（现役，见建议5） |
| /root/.hermes/state.db.pre-v0205.backup | **368M** | ⚪ 9/7 后删 |
| /var/log | 89M | 正常 |

**数据卷**：/volume1 39%（686G/1.8T）、/volume2 51% —— 健康。
可清理：hermes-upgrade-backup（90M）+ v016（140M）= 230M 旧升级备份。

---

## 三、Hermes Agent 业务层

### 3.1 Gateway（v0.20.5）

- 升级后（12:05 至今）**零错误**，飞书 WebSocket 稳定，今日无一条 ERROR
- 内存 239MB / CPU 1.2% —— 正常水位
- 全历史 210 条错误均为旧版本积累；最近一条值得注意：**7/22 agent idle 1801s 超时（cronjob 工具卡死 30 分钟）** —— 这正是 v0.20.5「cron 调度自愈」特性要解决的问题，升级后应不再复发

### 3.2 Cron 任务（17个，近30天 44 次执行）

| 状态 | 数量 | 明细 |
|------|------|------|
| ✅ 成功 | 43 次 | 所有日常任务（归档/briefing/复盘/巡检/租金/安全审计）零失败 |
| 🔴 失败 | 1 次 | weekly-review-monday（8/24 12:00，zai 429 五小时配额限流，14:00 重置） |

> 429 与已知规律吻合（glm-5 高峰期限流），且当天已给该任务 pin 了 fallback 策略之外的新配置（continuity+high），8/31 下次运行观察。cron 整体健康度极高。

### 3.3 state.db（371MB）

| 指标 | 数值 |
|------|------|
| sessions | 619 个（5月起） |
| messages | 27,537 条 |
| 月度 token | 5月 14.5M → 6月 14.8M → 7月 19.7M → 8月(半月) 9.7M |
| **90天前未归档** | **153 个 session / 7,096 条消息**（≈5-6月存量） |
| 最大单 session | 697 条消息（6/16 OKR复盘述职） |

### 3.4 Provider / 技能

- 自定义 volcengine provider 升级后工作正常（当前会话即为实证）
- skills/plugins 加载零错误

---

## 四、优化建议（分级）

### 🔴 立即处理

| # | 建议 | 预期收益 | 操作 |
|---|------|---------|------|
| 1 | **Vaultwarden 证书续期**（ECS 文档已交） | 恢复密钥链路 | Boss 喂给 ECS OpenClaw |

### 🟡 建议优化（需决策）

| # | 建议 | 预期收益 | 风险 |
|---|------|---------|------|
| 2 | **清理 uv 缓存** `uv cache prune`（清旧版本保留热包，预计释放 400-600MB） | 根分区 72% → ~65% | 下次装依赖稍慢 |
| 3 | **杀孤儿进程** vite+esbuild（PID 28702/28713，console 项目已废弃、目录已删） | 释放 ~110MB 内存 + 消除僵尸态 | 无（目录都没了，进程无意义） |
| 4 | **model-proxy 迁移到 node v26**（现用旧独立 v22.19.0，新 node 已在 /root/.hermes/node 就绪） | 统一运行时，减少一份 node 安装 | 需改 systemd/启动脚本并重启 proxy，短暂中断 |
| 5 | **归档 153 个 90 天前 session**（用 `hermes sessions` 原生归档，不删数据） | state.db 瘦身，FTS 索引变小，会话列表更快 | 无（archived 只是标记，可逆） |

### ⚪ 可观察（不急）

| # | 事项 | 时机 |
|---|------|------|
| 6 | 删 state.db.pre-v0205.backup（368M）+ volume1 两份升级备份（230M） | 9/7 试点复盘后 |
| 7 | NAS 重启（225 天 uptime） | 下次维护窗口 |
| 8 | SQLite WAL bug 警告 | 等官方内置 ≥3.51.3 的版本 |

---

## 五、巡检方法论备注

- 全部数据来自实时采集（/proc、iostat、docker inspect、sqlite 只读查询、日志 grep），非推测
- **教训**：du 全盘扫描在 J4025+HDD 上会产生 45% iowait 并残留僵尸进程，后续巡检脚本必须限定目录深度或加 timeout+kill
- state.db 的 started_at 是 epoch 秒，SQL 里要用 `strftime('%Y-%m', started_at, 'unixepoch')` 聚合

---

## 六、优化执行记录（2026-08-24 下午，Boss 批准"全做"）

| # | 项 | 结果 |
|---|-----|------|
| 2 | uv 缓存全清 | ✅ 释放 806MB（prune 无效果因全是活跃条目，改 clean 全清） |
| 3 | 杀孤儿 vite+esbuild | ✅ 双重身份验证后 kill，残留 0 |
| 4 | model-proxy → node v26 | ✅ 无需改 unit（/usr/local/bin/node 已软链 v26），restart 即完成。23 模型/3 provider/18 fallback 路由全部加载正常 |
| 5 | 归档 90 天前 session | ✅ 93 个软归档（可恢复）+ FTS optimize + VACUUM，state.db 371.6→366.7MB |

**执行后状态**：根分区 72%→71%（2.3G 可用）、model-proxy v26 运行中、gateway 零影响、session 列表已清爽。

**⚠️ 注意**：uv 缓存清空后，下次 `uv pip install` 会重新下载所有包（首次装依赖变慢，属预期）。

*报告归档: knowledge/tech/nas/nas-hermes-health-audit-20260824.md*
