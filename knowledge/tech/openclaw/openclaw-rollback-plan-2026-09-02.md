# OpenClaw 2026.8.1 回滚方案报告

> **版本**: 1.0  
> **日期**: 2026-09-02  
> **状态**: ⏳ 待决策  
> **背景**: OpenClaw 从 2026.7.1-2 升级至 2026.8.1（2.0）后出现多种故障，无法正常使用，需回滚  
> **依据**: `openclaw-upgrade-plan-2026-09-01.md` + `openclaw-upgrade-guide.md` + 历史升级经验

---

## 一、回滚可行性评估

### 1.1 核心判断

| 评估项 | 结论 | 说明 |
|--------|------|------|
| **备份是否存在** | ✅ 有 | 升级前执行了完整 tar 备份（`/root/openclaw-backups/openclaw-20260901_*.tar.gz`） |
| **回滚技术可行性** | ✅ 可行 | 恢复备份 + npm 降级，标准操作 |
| **数据损失风险** | ⚠️ 有 | 升级后产生的**新会话、新配置、新 cron 任务**会丢失（SQLite 迁移不可逆） |
| **预计停机时间** | 10-15 分钟 | 比升级短，不需要 npm 拉大量依赖 |
| **操作复杂度** | 低 | 5 步主流程，有明确验证点 |

### 1.2 关键风险：SQLite 会话迁移不可逆

升级方案中明确标注：**会话存储迁移 SQLite 是不可逆操作**。

这意味着：
- 升级后新产生的对话会话存在 SQLite 数据库中
- 2026.7.1-2 版本使用旧的会话存储格式，无法读取 SQLite 数据
- 回滚 = 回到升级前的会话状态，升级期间的新会话全部丢失

**缓解措施**：
1. 回滚前可用 8.1 CLI 导出重要会话（`openclaw sessions export`，如支持）
2. 如果升级后时间不长、会话不重要，可直接放弃

### 1.3 前置判断：要不要先排障？

在直接回滚之前，建议花 5 分钟判断故障类型：

| 故障类型 | 表现 | 建议 |
|----------|------|------|
| **Gateway 起不来/崩溃** | `systemctl status` 显示 failed，端口不通 | 直接回滚（核心故障） |
| **飞书插件失效** | 消息收不到/发不出 | 可先试 `openclaw doctor --fix` + 插件更新，不行再回滚 |
| **模型调用失败** | provider 报错 | 可先试 `openclaw doctor --fix` 补齐 provider 包 |
| **TUI/界面异常** | 显示错乱、功能不可用 | 视严重程度决定 |
| **多种故障并存** | 以上多个同时出现 | 直接回滚 |

**建议**：如果 Boss 说"各种故障，无法正常使用" → 直接回滚，不再花时间排障。

---

## 二、回滚方案（推荐：完整备份恢复法）

### 总体思路

**停服务 → 确认备份 → 移除当前版本 → 恢复备份 → 装回旧版 → 启动验证**

核心逻辑：既然备份是升级前的完整快照，直接恢复 .openclaw 目录 + 装回旧版 npm 包，就能回到升级前状态。

---

### 阶段 0：信息收集与确认（5 分钟）

```bash
# 1. 确认当前故障状态
systemctl --user status openclaw-gateway --no-pager
openclaw --version

# 2. 确认备份文件存在且完整
ls -lh /root/openclaw-backups/openclaw-20260901_*.tar.gz
tar -tzf /root/openclaw-backups/openclaw-20260901_*.tar.gz | head -20
# 能列出文件说明 tar 包完好

# 3. 确认备份的是升级前状态（看文件时间）
ls -la /root/openclaw-backups/

# 4. 备份当前故障状态（便于后续分析）
cp ~/.openclaw/openclaw.json ~/.openclaw/openclaw.json.broken.$(date +%Y%m%d_%H%M%S)
journalctl --user -u openclaw-gateway --since "2026-09-01" > ~/openclaw-backups/gateway-error-$(date +%Y%m%d).log
```

**决策点**：备份文件存在且完好 → 继续。不存在 → 走备选方案（见 §三）。

---

### 阶段 1：停止服务 + 准备环境（2 分钟）

```bash
# 1. 停止 Gateway 服务
systemctl --user stop openclaw-gateway

# 2. 确认已停止
systemctl --user status openclaw-gateway
# 应显示 inactive (dead)

# 3. 清理 npm 缓存（避免缓存干扰）
npm cache clean --force
```

---

### 阶段 2：重命名当前目录（保险操作，1 分钟）

**不直接删除，先重命名**。回滚成功后再删，失败还能切回来。

```bash
# 重命名当前 .openclaw 目录（保留故障现场）
mv ~/.openclaw ~/.openclaw.broken-$(date +%Y%m%d_%H%M%S)

# 确认重命名成功
ls -la ~/ | grep openclaw
```

---

### 阶段 3：从备份恢复（3 分钟）

```bash
# 1. 恢复备份
tar -xzf /root/openclaw-backups/openclaw-20260901_*.tar.gz -C ~/

# 2. 确认恢复成功
ls -la ~/.openclaw/
cat ~/.openclaw/openclaw.json | head -20

# 3. 确认配置文件是备份版本（时间戳匹配）
ls -la ~/.openclaw/openclaw.json
```

---

### 阶段 4：安装旧版本 OpenClaw（5-10 分钟）

```bash
# 1. 安装 2026.7.1-2 版本（内存受限环境）
NODE_OPTIONS="--max-old-space-size=1024" npm install -g openclaw@2026.7.1-2

# 2. 验证版本
openclaw --version
# 应显示 2026.7.1-2
```

**⚠️ 注意**：
- 如果 `openclaw@2026.7.1-2` 版本号不对，先用 `npm view openclaw versions --json | grep "2026.7"` 查准确版本号
- 也可以用 `openclaw@2026.7.x` 装 7 月最新小版本

---

### 阶段 5：启动服务 + 验证（3 分钟）

```bash
# 1. 启动 Gateway
systemctl --user start openclaw-gateway

# 2. 等待启动
sleep 5

# 3. 检查状态
systemctl --user status openclaw-gateway --no-pager

# 4. 功能验证清单
openclaw --version          # 版本正确 = 2026.7.1-2
openclaw status             # 服务正常
openclaw plugins list       # 插件列表正常
openclaw cron list          # cron 任务正常

# 5. 飞书测试（手动发一条消息，看机器人是否回复）
```

---

### 阶段 6：收尾（2 分钟）

```bash
# 1. 回滚成功后，故障目录可保留 3 天后删除
echo "故障目录：$(ls -d ~/.openclaw.broken-*)"
echo "3 天后确认无问题可删除：rm -rf ~/.openclaw.broken-*"

# 2. 记录回滚日志
echo "$(date '+%Y-%m-%d %H:%M:%S') - OpenClaw 从 2026.8.1 回滚至 2026.7.1-2，原因：升级后多故障不可用" >> ~/openclaw-backups/rollback.log
```

---

## 三、备选方案（备份不可用时）

如果升级前的备份找不到或损坏，用以下方案：

### 方案 B：npm 降级 + 配置手动修复

```bash
# 1. 停服务
systemctl --user stop openclaw-gateway

# 2. 降级 npm 包
NODE_OPTIONS="--max-old-space-size=1024" npm install -g openclaw@2026.7.1-2

# 3. 尝试启动
systemctl --user start openclaw-gateway
sleep 5
systemctl --user status openclaw-gateway

# 4. 如果启动失败（大概率因为 SQLite 数据格式不兼容）
#    a. 先备份当前数据
#    b. 删除 sessions 相关数据，让旧版重建
#    c. 或导出后清空
```

**风险**：成功率 ~60%，可能因数据格式不兼容导致启动失败。失败后还是得删干净重装。

**建议**：尽量找到备份，走方案 A。

---

## 四、回滚后验证清单

| # | 验证项 | 验证方法 | 通过标准 |
|---|--------|----------|----------|
| 1 | 版本号 | `openclaw --version` | = 2026.7.1-2 |
| 2 | Gateway 服务 | `systemctl --user status openclaw-gateway` | active (running) |
| 3 | 飞书收发 | 发测试消息给机器人 | 正常回复 |
| 4 | 历史会话 | TUI 中查看历史会话 | 升级前的会话可读 |
| 5 | Cron 任务 | `openclaw cron list` | 任务列表完整 |
| 6 | 模型调用 | 跑一次对话 | 正常返回 |
| 7 | 插件列表 | `openclaw plugins list` | openclaw-lark 在列 |
| 8 | 内存/CPU | `free -h` + `top` | 无异常占用 |

---

## 五、时间与影响评估

| 项目 | 估算 |
|------|------|
| **总耗时** | 15-25 分钟 |
| **Gateway 停机时间** | 8-12 分钟 |
| **数据损失** | 升级后至回滚前的新会话丢失 |
| **配置损失** | 升级后修改的配置丢失 |
| **cron 影响** | 停机期间的 cron 任务可能错过（时间短，影响小） |
| **业务影响** | 飞书机器人停机期间不可用 |

---

## 六、执行方式建议

### 推荐：预写一键脚本 + 手动执行

理由同升级方案：Gateway 停了之后 TUI 不可用，需要提前准备脚本。

**脚本位置**：`/root/openclaw-backups/rollback-openclaw-20260902.sh`

**执行方式**：
```bash
bash /root/openclaw-backups/rollback-openclaw-20260902.sh
```

脚本会自动完成：停服 → 重命名 → 恢复备份 → 装旧版 → 启动 → 验证。

---

## 七、决策点

| 选项 | 说明 |
|------|------|
| **A. 立即生成回滚脚本，准备执行** | 我生成完整的 rollback.sh 脚本和操作文档，Boss 在 ECS 上执行 |
| **B. 先排障再决定** | 先生成故障诊断脚本，尝试修复，不行再回滚 |
| **C. 调整方案** | 有其他想法或补充信息 |

---

*报告生成时间: 2026-09-02*  
*基于升级方案文档 + 升级指导文档 + 历史经验综合分析*
