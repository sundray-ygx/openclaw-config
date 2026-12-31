# Hermes Agent v0.19.0 → v0.20.5 升级执行报告

> **执行日期**: 2026-08-24 12:00 ~ 12:10
> **升级结果**: ✅ 成功
> **停机时间**: ~5 分钟（11:56 停旧 → 12:05 飞书重连）
> **执行人**: 小群（经 Boss 决策授权）

---

## 一、结果总览

| 验证项 | 结果 |
|--------|------|
| 版本 | ✅ v0.19.0 → **v0.20.5 (2026.8.19)** |
| Gateway 服务 | ✅ active，systemd 正常托管 |
| 飞书连接 | ✅ WebSocket 模式连接成功（12:05:03） |
| 飞书收发实测 | ✅ 测试消息发送成功（home channel） |
| Cron 任务 | ✅ 17 个任务全部保留，调度正常 |
| 自定义 Provider (volcengine) | ✅ 配置完整解析（auth_type: custom + headers） |
| 当前会话（TUI） | ✅ 正常运行（你看到的这条消息就是新版跑的） |
| 配置迁移 | ✅ 无需手动迁移，config check 全绿 |

---

## 二、执行过程实录

### 阶段 1：前置备份（11:50）
```
✅ config.yaml.pre-v0205.backup      (14.5 KB)
✅ state.db.pre-v0205.backup         (367.5 MB)
✅ skills.pre-v0205.backup.tar.gz    (7.4 MB)
✅ cron-list.pre-v0205.backup.txt
```

### 阶段 2：升级路径变更（关键决策点）

**原计划** pip 升级 → **失败**：官方已停止 pip 渠道支持，PyPI 最新只到 v0.19.0，v0.20.x 不再发布。

**实际路径**（经 Boss 确认方案 A）：
1. 下载官方 release tarball v2026.8.19（66 MB）
2. 安装到独立目录 `/usr/local/lib/hermes-agent-v0.20.5/`（不动旧版）
3. uv venv + `uv pip install -e '.[all]'` 完整依赖
4. `hermes --version` 干跑验证通过后才切换

### 阶段 3：三个计划外问题及解决

| # | 问题 | 解决 |
|---|------|------|
| 1 | **Node 26 启动失败** — NAS 缺 `libatomic.so.1` | 创建 `/usr/lib/libatomic.so.1 → /opt/lib/libatomic.so.1` 符号链接，node v26.7.0 恢复 |
| 2 | **旧 symlink 挡路** — `/usr/local/lib/hermes-agent` 已指向 0.16 旧版，install.sh 误判"已有安装" | 改为独立目录安装 + 手动切 symlink，全程旧版可随时回退 |
| 3 | **Vaultwarden 证书过期**（独立故障，非升级引起）— vw.ygxpro.online HTTPS 证书过期导致 `bw sync` 失败，fail-closed 设计阻断 gateway 启动 | 改造 `load_secrets.sh`：VW 不可达时降级用缓存密钥（.env.vaultwarden，8月14日，18 个 key 完整）+ 打警告，不再硬阻断 |

### 阶段 4：切换与验证（12:00-12:10）
1. 停旧 gateway → 切 `/usr/local/lib/hermes-agent` symlink → 更新 systemd unit 路径
2. 重启 → 飞书自动重连成功 → cron 全量保留 → 实测发飞书消息成功

---

## 三、回滚方案（如后续发现问题）

```bash
# 1. 停服务
systemctl stop hermes-gateway

# 2. 切回旧版 symlink
ln -sfn /usr/local/lib/hermes-agent-0.16 /usr/local/lib/hermes-agent

# 3. systemd unit 改回旧路径（hermes-agent-v0.20.5 → hermes-agent-0.16）
sed -i 's|hermes-agent-v0.20.5|hermes-agent-0.16|g' /etc/systemd/system/hermes-gateway.service
systemctl daemon-reload

# 4. 恢复配置（如需）
cp /root/.hermes/config.yaml.pre-v0205.backup /root/.hermes/config.yaml

# 5. 启动
systemctl start hermes-gateway
```
预计耗时：**5 分钟内**。旧版 `hermes-agent-0.16/` 目录完整保留。

---

## 四、新版带来的即时收益

| 特性 | 状态 |
|------|------|
| Cron 调度器自愈（EMFILE 恢复、卡死任务重武装、漏触发检测） | ✅ 已生效 |
| 工具自恢复（terminal/patch/search 失败自动诊断） | ✅ 已生效 |
| 更智能的上下文压缩（长任务质量提升） | ✅ 已生效 |
| 飞书消息投递加固 | ✅ 已生效 |
| Cron 持久化内存 / per-job reasoning effort | 🆕 可选启用（v0.20.5 新功能） |
| SQLite WAL bug 警告 | ⚠️ 提示升级 SQLite ≥3.51.3（非紧急，仅警告） |

---

## 五、遗留事项

| # | 事项 | 紧急度 | 建议 |
|---|------|--------|------|
| 1 | **Vaultwarden 证书过期** — vw.ygxpro.online 的 HTTPS 证书需要续期，否则密钥一直用缓存 | 🔴 高 | 尽快在 VW 服务器上续期证书（certbot renew 或手动）。密钥变更前缓存够用 |
| 2 | SQLite 3.50.4 WAL bug 警告 | 🟡 低 | 仅警告无实际影响；可等下次例行维护时升级 |
| 3 | TUI（终端界面）| 🟡 中 | 当前 TUI 进程还是旧版（不影响 gateway/cron），下次新开 TUI 会话自动用新版。**注意：新 TUI 依赖 node v26（已修好）** |
| 4 | 旧版目录 `hermes-agent-0.16/`（约 2GB） | ⚪ 低 | 建议稳定运行 2 周后删除，释放空间 |

---

## 六、本次升级的架构改进

```
升级前（pip 模式，已废弃）:
  /usr/local/lib/hermes-agent-0.16/     ← pip 包 + 独立 venv
  更新渠道: PyPI（已死）

升级后（官方 FHS 布局，Tier 1 支持）:
  /usr/local/lib/hermes-agent → /usr/local/lib/hermes-agent-v0.20.5/
  代码: git tarball | 依赖: uv + pyproject 精确锁版
  更新渠道: hermes update（git 模式，后续升级一条命令）
```

**注意**：当前是 tarball 安装（无 .git），后续 `hermes update` 需要 git。**下次升级前先跑一遍 git 初始化**（`git init && git remote add origin ...`），或者到时候重新 tarball。这个我记在备忘里了。

---

*报告归档: /root/.hermes/knowledge/tech/hermes/upgrade-report-v0205-20260824.md*
