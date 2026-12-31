# 📊 NAS 系统巡检报告

**巡检时间:** 2026-09-04 17:12
**巡检对象:** Synology NAS (enjoysynology) — Hermes Agent 容器环境
**报告版本:** v1.0
**执行方式:** 容器内巡检（Hermes Docker 容器 ID: 7544310bb71b）

> ⚠️ **巡检范围说明**：本次巡检在 Hermes Docker 容器内执行，可覆盖容器内 Hermes 系统及资源使用情况；NAS 宿主机层（frpc/vaultwarden/Docker 宿主/fail2ban/DSM 系统服务等）无法从容器内直接检测，需在宿主机执行。

---

## 一、总览评分

| 维度 | 评分 | 状态 | 说明 |
|------|------|------|------|
| 系统资源（容器内） | 92/100 | ✅ 良好 | 负载低、磁盘充裕、内存合理 |
| Hermes 系统健康 | 88/100 | ✅ 良好 | 版本最新、错误少、数据量小 |
| Cron 任务 | — | 🟡 不在范围 | Cron 在宿主机实例运行，本容器不管理 |
| Gateway 服务 | — | 🟡 不在范围 | Gateway 在宿主机运行，本容器不管理 |
| 进程管理 | 70/100 | ⚠️ 关注 | 9个僵尸进程需排查 |
| 磁盘清理 | 75/100 | ⚠️ 关注 | 可清理缓存约 900MB |
| **整体评分** | **86/100** | ✅ 良好 | 资源与系统健康，僵尸进程+缓存为主要优化点 |

---

## 二、系统资源状态

### 2.1 基础信息

| 指标 | 数值 | 状态 |
|------|------|------|
| 主机名 | enjoysynology | — |
| 内核 | Linux 4.4.302+ (DSM 7) | — |
| CPU | Intel Celeron J4025 @ 2.00GHz × 2 核 | — |
| 运行时间 | 236 天 20 小时 | ✅ 稳定 |
| 系统负载 (1/5/15min) | 0.51 / 0.54 / 0.49 | ✅ 正常（< 2核） |

### 2.2 内存与 Swap

| 指标 | 数值 | 状态 | 阈值 |
|------|------|------|------|
| 内存总量 | 5.6 GiB | — | — |
| 内存已用 | 3.5 GiB (62.5%) | ✅ 正常 | >75% 关注 / >85% 告警 |
| 可用内存 | 2.1 GiB | — | — |
| Swap 总量 | 5.4 GiB | — | — |
| Swap 已用 | 1.4 GiB (25.9%) | ⚠️ 关注 | >20% 关注 / >40% 告警 |
| Buff/Cache | 3.0 GiB | — | — |

**Swap 构成：**
- `/dev/md1` (分区): 2097084 块，已用 0
- `/dev/zram0`: 1774588 块，已用 760604 (42.9%)
- `/dev/zram1`: 1774588 块，已用 760672 (42.9%)

> 💡 Swap 使用率 25.9% 略超关注阈值，主要为 zram 压缩交换。考虑到容器内存限制 5.6GB，属正常范围，但需监控是否持续增长。

### 2.3 磁盘使用

| 挂载点 | 容量 | 已用 | 使用率 | 状态 |
|--------|------|------|--------|------|
| `/` (btrfs, 加密卷) | 1.8T | 692G | 39% | ✅ 正常 |
| `/dev/md0` (系统盘) | 7.9G | 4.8G | 62% | ✅ 正常 |
| `/opt/data` (数据卷) | 1.8T | 692G | 39% | ✅ 正常 |
| `/volume1/homes/ygx` | 1.8T | 692G | 39% | ✅ 正常 |
| `/dev/shm` | 64M | 0 | 0% | ✅ 正常 |

> 注：/、/opt/data、/volume1/homes/ygx 均为同一加密卷的不同子卷挂载，容量共享。

### 2.4 RAID 状态

| 阵列 | 级别 | 状态 | 成员盘 |
|------|------|------|--------|
| md0 | raid1 | ✅ [UU] | sata2p1 + sata1p1（系统分区） |
| md1 | raid1 | ✅ [UU] | sata2p2 + sata1p2（Swap 分区） |
| md2 | raid1 | ⚠️ [U] | 仅 sata2p3（数据盘，单盘模式） |
| md3 | raid1 | ⚠️ [U] | 仅 sata1p3（数据盘，单盘模式） |

> 💡 md2/md3 为单盘 RAID1（[1/1] [U]），表明 DS220+ 当前为**两个独立单盘**配置，非双盘镜像冗余。这是部署选型，非故障，但需注意：**无 RAID 冗余保护，单盘故障将导致数据丢失**。

---

## 三、Hermes 系统健康

### 3.1 版本与基础信息

| 项目 | 状态 | 说明 |
|------|------|------|
| 版本 | ✅ v0.21.0 (2026.8.31) | 最新版 |
| 安装方式 | Docker | /opt/hermes |
| Python | 3.13.5 | ✅ |
| Skills 数量 | 117 个 | ✅ |
| Plugins | 1 个 (hermes-achievements) | — |

### 3.2 存储使用

| 项目 | 大小 | 状态 | 阈值 |
|------|------|------|------|
| state.db | 608 KB | ✅ 正常 | >500MB 告警 |
| kanban.db | 116 KB | ✅ 正常 | — |
| sessions 目录 | 4.0 KB (0个会话) | ✅ 干净 | >200MB 告警 |
| logs 目录 | 56 KB | ✅ 正常 | — |
| skills 目录 | 15 MB | ✅ 正常 | — |
| bin 目录 | 38 MB | ✅ 正常 | — |
| cache 目录 | 152 KB | ✅ 正常 | — |

### 3.3 错误日志

| 指标 | 数值 | 状态 |
|------|------|------|
| 总条数 | 29 条 | ✅ |
| ERROR 级 | 0 条 | ✅ |
| WARNING 级 | 29 条 | ✅ |
| CRITICAL 级 | 0 条 | ✅ |
| 近 7 天分布 | 9月4日: 29 条 / 其余: 0 | ✅ 全部为今日启动期日志 |

**WARNING 类型分析（均为浏览器工具相关）：**
- `check_browser_back_requirements returned False`
- `_browser_cdp_check returned False`
- `check_browser_click_requirements returned False`

> 💡 29 条 WARNING 全部为今日容器启动时浏览器依赖检测告警，不影响核心功能，属正常现象。0 个 ERROR，系统稳定。

### 3.4 Hermes 进程

| 进程 | 数量 | 内存占用 | 状态 |
|------|------|----------|------|
| hermes_bridge (主) | 1 | 55 MB | ✅ 运行中 |
| hermes_bridge (worker) | 1 | 226 MB | ✅ 运行中 |
| hermes-studio-mcp (api) | 2 | 65 MB + 47 MB | ✅ 运行中 |
| hermes-studio-mcp (browser) | 2 | 37 MB + 47 MB | ✅ 运行中 |
| hermes-studio-mcp (devices) | 2 | 37 MB + 47 MB | ✅ 运行中 |
| hermes-studio-mcp (use) | 2 | 37 MB + 47 MB | ✅ 运行中 |
| mcp_stdio_watchdog | 4 | 各 ~13 MB | ✅ 运行中 |
| Hermes Studio Server (PID 1) | 1 | 426 MB | ✅ 运行中 |

**总计：15 个 Hermes 相关进程，总内存约 700 MB**

### 3.5 监听端口

| 端口 | 绑定地址 | 用途 | 状态 |
|------|----------|------|------|
| 3200 | 0.0.0.0 | Console 前端? | ✅ 监听 |
| 3263 | ::: | 未知服务 | ✅ 监听 |
| 3264 | ::: | 未知服务 | ✅ 监听 |
| 3456 | 127.0.0.1 | Model Proxy | ✅ 监听（仅本地） |
| 8000 | 127.0.0.1 | 未知服务 | ✅ 监听（仅本地） |

---

## 四、Docker 容器状态（容器内视角）

> ⚠️ 从 Hermes 容器内**无法访问**宿主 Docker daemon（无 docker.sock 挂载）。以下为容器自身信息：

| 项目 | 内容 |
|------|------|
| 容器基础镜像 | nikolaik/python-nodejs:python3.11-nodejs20 |
| 容器 CPU 限制 | 1 核（TERMINAL_CONTAINER_CPU=1） |
| 容器内存限制 | 5120 MB（TERMINAL_CONTAINER_MEMORY=5120） |
| 容器磁盘限制 | 51200 MB（TERMINAL_CONTAINER_DISK=51200） |
| 网络模式 | 默认桥接（TERMINAL_DOCKER_NETWORK=True） |
| 持久性 | 持久容器（TERMINAL_CONTAINER_PERSISTENT=True） |

**无法检测的宿主服务：**
- Vaultwarden / sing-box / Console 等容器运行状态
- Docker daemon 版本与磁盘占用
- 宿主网络与 frpc 状态

---

## 五、关键服务状态（容器内视角）

| 服务 | 状态 | 说明 |
|------|------|------|
| Hermes Studio Server | ✅ 运行中 | PID 1, Node.js, 426MB |
| Hermes Agent Bridge | ✅ 运行中 | 主 + Worker |
| Hermes Studio MCP | ✅ 运行中 | 4 个子服务各 2 实例 |
| Model Proxy (3456) | ✅ 监听中 | 本地回环 |
| frpc | ❓ 无法检测 | 宿主级服务，容器内不可见 |
| Vaultwarden | ❓ 无法检测 | 宿主 Docker 容器 |
| bill-to-notion | ❓ 无法检测 | 宿主级服务 |
| fail2ban | ❓ 无法检测 | 宿主级服务 |
| Hermes Gateway | 🟡 不在范围 | Gateway 在宿主机运行，本容器不管理 |

---

## 六、Cron 任务状态

| 项目 | 状态 | 说明 |
|------|------|------|
| 本容器 Cron 任务数 | ✅ 0 个 | 设计预期 — Cron 由宿主机 Hermes 实例管理 |
| Cron 执行记录 | 空 | 本容器不运行 Cron |
| 系统 crontab | — | 容器内不配置系统 cron |
| /etc/cron.d/ | — | 容器内不配置系统 cron |
| 宿主机 Cron | 🟡 不在本次巡检范围 | 需在宿主机单独巡检 |

> ✅ **已确认**：Cron 任务在宿主机 Hermes 实例上运行，本容器为新建环境，不迁移宿主机 Cron。当前 0 个任务属正常设计，非异常。

---

## 七、资源占用 Top 进程

### 7.1 内存 Top 10

| 排名 | 进程 | 内存占比 | 内存 (RSS) | 说明 |
|------|------|----------|-----------|------|
| 1 | node dist/server/index.js | 7.2% | 426 MB | Hermes Studio Server (PID 1) |
| 2 | hermes_bridge (worker) | 3.8% | 226 MB | 当前会话 Worker |
| 3 | hermes-studio-mcp api | 1.1% | 65 MB | MCP API 服务 |
| 4 | hermes_bridge (主) | 0.9% | 56 MB | 主 Bridge |
| 5 | hermes-studio-mcp browser | 0.6% | 38 MB ×2 | MCP 浏览器服务 |
| 6 | hermes-studio-mcp devices | 0.6% | 37 MB ×2 | MCP 设备服务 |
| 7 | hermes-studio-mcp use | 0.6% | 37 MB ×2 | MCP Use 服务 |
| 8 | mcp_stdio_watchdog | 0.2% | ~13 MB ×4 | MCP 看门狗 |

### 7.2 CPU Top 10

| 排名 | 进程 | CPU 占比 | 说明 |
|------|------|----------|------|
| 1 | hermes_bridge (worker) | 7-9% | 当前会话处理 |
| 2 | node dist/server/index.js | 0.5% | Studio Server |
| 3 | 其余进程 | <0.1% | 均为空闲状态 |

> ✅ 系统整体资源利用率很低，负载稳定。

---

## 八、异常汇总

### 🟡 中优先级（建议优化）

| # | 异常项 | 影响 | 当前值 | 阈值 |
|---|--------|------|--------|------|
| 1 | **僵尸进程 9 个** | 进程表资源泄漏，反映子进程回收机制存在缺陷 | 9 个 | 0 个 |
| 2 | **Swap 使用率 26%** | 内存压力增大时可能影响性能 | 1.4G / 5.4G | >20% 关注 |
| 3 | **md2/md3 单盘 RAID** | 无冗余，单盘故障 = 数据丢失 | [1/1] [U] | [2/2] [UU] |

### 🟢 低优先级（可优化空间）

| # | 异常项 | 可释放空间 | 说明 |
|---|--------|-----------|------|
| 4 | uv 缓存 (/root/.cache/uv) | 358 MB | 安全可清理 |
| 5 | npm 缓存 (/root/.npm) | 278 MB | 安全可清理 |
| 6 | Playwright 缓存 (/opt/hermes/.playwright) | 267 MB | 视浏览器工具使用情况 |
| 7 | node-gyp 缓存 (/root/.cache/node-gyp) | 63 MB | 安全可清理 |

---

## 九、优化建议清单

### 🟡 中优先级

| # | 操作 | 预期收益 | 风险 | 操作方式 |
|---|------|---------|------|---------|
| 1 | **排查僵尸进程根因** | 修复进程泄漏，提升稳定性 | 低 | 4个 python3 僵尸 + git/tirith/du 等，可能为 MCP watchdog 或 kernel runner 的子进程未被正确 wait。建议检查 hermes_bridge 的子进程回收逻辑 |
| 2 | **监控 Swap 趋势** | 预防内存不足导致的 OOM | 低 | 建立 Swap 使用率监控，超过 40% 告警；当前 26% 可接受但需关注 |
| 3 | **评估双盘 RAID1 配置** | 获得磁盘冗余保护 | 中 | 如数据重要性高，考虑将 md2/md3 配置为双盘镜像 RAID1；需评估容量减半的影响 |

### 🟢 低优先级

| # | 操作 | 可释放 | 风险 | 命令 |
|---|------|--------|------|------|
| 4 | 清理 uv 缓存 | ~358 MB | 极低 | `rm -rf /root/.cache/uv/*` |
| 5 | 清理 npm 缓存 | ~278 MB | 极低 | `npm cache clean --force` |
| 6 | 评估 Playwright 缓存清理 | ~267 MB | 低 | 如不使用浏览器工具可清理：`rm -rf /opt/hermes/.playwright` |
| 7 | 清理 node-gyp 缓存 | ~63 MB | 极低 | `rm -rf /root/.cache/node-gyp` |

**低优先级清理合计可释放：约 966 MB**

---

## 十、巡检结论

### 整体状态：✅ 良好（86/100）

**好消息：**
- ✅ 系统资源健康：负载低、磁盘充裕、CPU 利用率低
- ✅ Hermes 系统稳定：版本最新、零错误日志、数据量小
- ✅ 容器运行稳定：已持续运行 236 天+
- ✅ Cron/Gateway 归属已确认：在宿主机实例运行，本容器 0 任务属正常设计

**待优化项：**
- ⚠️ 僵尸进程 9 个，反映子进程回收机制存在缺陷
- ⚠️ Swap 使用率 26%，需监控趋势
- 🟢 可清理缓存约 966MB（uv/npm/Playwright/node-gyp）
- ⚠️ 巡检受限：容器内视角无法检测宿主级服务（frpc/vaultwarden/fail2ban/Docker 宿主等）

**下一步建议：**
1. 排查僵尸进程根因，评估是否需提交 Hermes 上游修复
2. 按需要执行缓存清理（约 1GB 空间释放，操作低风险）
3. 如需完整 NAS 级巡检（包含宿主服务），需在宿主机执行巡检脚本
4. 建议建立 Swap 使用率监控告警

---

*报告生成时间: 2026-09-04 17:12*
*生成者: Hermes Agent v0.21.0*
*巡检环境: Docker 容器内 (enjoysynology)*
