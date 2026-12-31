# OpenClaw 升级评估报告

> **评估日期**: 2026-04-30  
> **当前版本**: 2026.4.12 (commit 1c0672b)  
> **目标版本**: 2026.4.27（最新稳定版）  
> **跨版本**: 15 个版本（2026.4.12 → 2026.4.27）

---

## 一、升级收益

### 关键新特性

| 类别 | 特性 | 影响 |
|------|------|------|
| **内存/记忆** | People Wiki（人物元数据、关系图谱）、会话级 Active Memory 过滤、REM 预览诊断 | ⭐⭐⭐ 记忆管理更精细 |
| **消息队列** | Active-run steering 默认启用、visible-reply 强制、子 agent 路由元数据 | ⭐⭐⭐ 消息处理更可靠 |
| **提供商** | NVIDIA 提供商、DeepInfra 提供商、Bedrock Opus 4.7、更快的模型目录加载 | ⭐⭐ 模型选择更多 |
| **通道** | Feishu 空消息过滤、Telegram 代理/webhook 可靠性、WhatsApp 送达/存活检测、Discord 限速处理 | ⭐⭐⭐ 通道稳定性提升 |
| **安全** | OpenGrep 扫描、exec/pairing/owner 范围更安全、Docker 自动化、web-fetch IPv6 ULA | ⭐⭐⭐ 安全加固 |
| **Gateway** | 启动诊断时间线、会话恢复、版本作用域更新缓存、慢主机启动优化 | ⭐⭐ 稳定性提升 |
| **Cron** | 禁用任务编辑验证、超时 cron 会话恢复 | ⭐ 定时任务更可靠 |
| **插件** | SQLite 状态存储、运行时依赖修复、启动缓存优化 | ⭐ 插件加载更快 |

### 与当前环境最相关的改进

1. **Feishu 空消息过滤** — 修复了空文本消息导致 LLM 拒绝的问题（#74634）
2. **Gateway 启动优化** — 缓解了 NAS 上慢启动的问题
3. **Cron 会话恢复** — 避免 cron 超时后会话卡在 `running`
4. **会话克隆内存优化** — 减少 RSS 增长
5. **配置校验改进** — `browser.tabCleanup` 等配置不再报错

---

## 二、风险评估

### 🟢 低风险

| 项目 | 说明 |
|------|------|
| 配置兼容性 | `openclaw.json` 向后兼容，新增字段有默认值 |
| 飞书通道 | 修复了空消息 bug，不影响现有功能 |
| Cron 任务 | 已有任务格式不变，新版本增加了验证 |

### 🟡 中等风险

| 项目 | 说明 | 缓解措施 |
|------|------|----------|
| **磁盘空间** | 升级需要约 200MB 临时空间，当前仅 3.6GB 可用 | 升级前清理 npm 缓存（658MB） |
| **插件兼容性** | 部分 SDK 接口废弃（legacy aliases） | 当前未使用自定义插件 |
| **模型配置** | 新版本对模型 catalog 处理有变化 | 备份 openclaw.json |
| **Gateway 重启** | 升级后需重启 Gateway，约 1-2 分钟服务中断 | 选择低峰期执行 |

### 🔴 高风险

无

---

## 三、对当前业务的影响

### 定时任务

| 任务 | 影响 |
|------|------|
| 早间简报 (08:00) | 无影响，升级后自动恢复 |
| 工作日报 (08:30) | 无影响 |
| daily-reflection (04:00) | 无影响 |
| security-audit (周日 03:00) | 无影响 |
| Memory Dreaming (03:00) | 无影响 |
| 其他系统 cron | 无影响 |

**注意**: 升级过程中 Gateway 会重启，约 1-2 分钟内无法响应消息。建议在非高峰时段执行。

### 自定义脚本

| 脚本 | 影响 |
|------|------|
| `check_config.sh` | 可能需要更新（新版本有配置校验变化） |
| `morning_briefing.py` | 无影响 |
| 安全相关脚本 | 无影响 |

### 飞书集成

- **WebSocket 连接**: 升级后自动重连
- **消息处理**: 改进了空消息过滤，更稳定
- **Bitable**: 修复了占位行清理问题

---

## 四、空间评估

```
当前磁盘使用: 4.2G / 7.9G（剩余 3.6G）
OpenClaw 安装: 1.1G
npm 缓存: 658M
OpenClaw 数据: 217M

升级需要:
  - 下载新版本: ~1.1G（npm install 临时空间）
  - 安装过程: ~200MB 额外
  - 升级后旧版本会被替换

空间操作计划:
  1. 清理 npm 缓存: 释放 ~658MB → 可用 4.2GB
  2. 升级安装: 消耗 ~1.3GB
  3. 升级后可用: ~2.9GB
```

---

## 五、升级方案

### 方案 A：原地升级（推荐）

**优点**: 简单快速，保留所有配置和数据  
**缺点**: 如果出问题需要回滚  
**风险**: 🟢 低

### 方案 B：备份后升级

**优点**: 有完整备份可以回滚  
**缺点**: 需要额外空间存放备份  
**风险**: 🟢 低（磁盘空间允许）

### 推荐方案：B（备份后升级）

---

## 六、详细升级步骤

### 第一阶段：准备工作

```bash
# 1. 检查当前状态
openclaw status
openclaw --version  # 确认 2026.4.12

# 2. 检查磁盘空间
df -h /

# 3. 清理 npm 缓存（释放 ~658MB）
npm cache clean --force

# 4. 再次确认空间
df -h /  # 应有 ~4.2GB 可用
```

### 第二阶段：备份

```bash
# 5. 备份关键配置和数据
cp ~/.openclaw/openclaw.json ~/.openclaw/openclaw.json.bak.4.12
cp -r ~/.openclaw/workspace/memory ~/.openclaw/workspace/memory-backup-4.12
cp -r ~/.openclaw/scripts ~/.openclaw/scripts-backup-4.12 2>/dev/null || true
cp -r ~/.openclaw/cron ~/.openclaw/cron-backup-4.12 2>/dev/null || true

# 6. 备份当前版本号
echo "2026.4.12" > ~/.openclaw/.version-before-upgrade
```

### 第三阶段：执行升级

```bash
# 7. 升级 OpenClaw
npm install -g openclaw@2026.4.27

# 8. 验证安装
openclaw --version  # 应显示 2026.4.27

# 9. 运行兼容性检查
openclaw doctor

# 10. 如果 doctor 建议修复
openclaw doctor --fix
```

### 第四阶段：重启 Gateway

```bash
# 11. 重启 Gateway
openclaw gateway restart

# 12. 等待启动完成（约 30-60 秒）
sleep 30

# 13. 检查状态
openclaw status

# 14. 检查飞书连接
openclaw status --all | grep -i feishu
```

### 第五阶段：验证

```bash
# 15. 检查配置完整性
diff ~/.openclaw/openclaw.json ~/.openclaw/openclaw.json.bak.4.12
# 如果有差异，检查是否为预期变化

# 16. 检查 Cron 任务
openclaw cron list  # 或通过 API 检查

# 17. 测试消息收发（通过飞书发送测试消息）

# 18. 检查日志
openclaw logs --tail 50
```

### 第六阶段：清理

```bash
# 19. 确认一切正常后，清理备份（可选）
# rm ~/.openclaw/openclaw.json.bak.4.12
# rm -rf ~/.openclaw/workspace/memory-backup-4.12

# 20. 清理 npm 缓存
npm cache clean --force
```

---

## 七、回滚方案

如果升级后出现问题：

```bash
# 1. 回退到旧版本
npm install -g openclaw@2026.4.12

# 2. 恢复配置
cp ~/.openclaw/openclaw.json.bak.4.12 ~/.openclaw/openclaw.json

# 3. 重启 Gateway
openclaw gateway restart
```

---

## 八、时间窗口建议

| 时段 | 适用性 |
|------|--------|
| 工作日 08:00-09:00 | ❌ 早间简报运行中 |
| 工作日 12:00-13:00 | ✅ 午休时段 |
| 工作日 18:00 后 | ✅ 工作日结束 |
| 周末 | ✅ 最佳时段 |
| 凌晨 03:00-05:00 | ⚠️ cron 任务密集期 |

**推荐时间**: 周末白天 或 工作日午休时段

---

## 九、升级后验证清单

- [ ] `openclaw --version` 显示 2026.4.27
- [ ] `openclaw status` Gateway 运行正常
- [ ] 飞书通道连接正常
- [ ] Cron 任务列表完整
- [ ] 内存/记忆系统正常
- [ ] 发送测试消息并收到回复
- [ ] 配置校验脚本正常运行
- [ ] 早间简报正常执行（次日验证）
