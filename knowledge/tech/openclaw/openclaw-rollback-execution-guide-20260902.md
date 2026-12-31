# OpenClaw 回滚执行手册

> **日期**: 2026-09-02  
> **目标**: 从 2026.8.1 回滚到 2026.7.1-2  
> **预计耗时**: 15-25 分钟  
> **停机时间**: 8-12 分钟

---

## 一、准备工作

### 1.1 将脚本传到 ECS

脚本文件：`rollback-openclaw-20260902.sh`

传到 ECS 的 `/root/openclaw-backups/` 目录下：

```bash
# 上传后确认
ls -la /root/openclaw-backups/rollback-openclaw-20260902.sh

# 加执行权限
chmod +x /root/openclaw-backups/rollback-openclaw-20260902.sh
```

### 1.2 确认备份存在

```bash
ls -lh /root/openclaw-backups/openclaw-20260901_*.tar.gz
```

应该能看到一个 200M+ 的 tar.gz 文件。

---

## 二、执行回滚

### 2.1 运行脚本

```bash
bash /root/openclaw-backups/rollback-openclaw-20260902.sh
```

脚本会自动执行 6 个阶段，每步都有输出。中间会有一次确认，输入 `y` 继续。

### 2.2 脚本做了什么

| 阶段 | 内容 | 耗时 |
|------|------|------|
| 0 | 前置检查（备份验证、版本确认） | 10 秒 |
| 1 | 停 Gateway + 保存故障日志 | 10 秒 |
| 2 | 重命名 .openclaw 为 .openclaw.broken-* | 5 秒 |
| 3 | 从 tar 备份恢复 .openclaw | 1-2 分钟 |
| 4 | npm 装回 2026.7.1-2 | 3-8 分钟 |
| 5 | 启动 Gateway | 5 秒 |
| 6 | 功能验证输出 | 10 秒 |

### 2.3 如果脚本中途失败

脚本内置了失败回退：
- npm 安装失败 → 自动尝试 2026.7.x 最新版
- Gateway 启动失败 → 输出手动回退命令

如果需要手动退回 8.1 版本（故障状态）：

```bash
systemctl --user stop openclaw-gateway
rm -rf ~/.openclaw
mv ~/.openclaw.broken-<时间戳> ~/.openclaw
npm install -g openclaw@latest
systemctl --user start openclaw-gateway
```

---

## 三、回滚后验证

脚本跑完后，手动验证以下几项：

### ✅ 必做验证

1. **飞书收发测试** — 给机器人发一条消息，确认正常回复
2. **TUI 连接** — `openclaw tui` 能正常打开
3. **历史会话** — 升级前的会话能正常打开读取
4. **Cron 任务** — `openclaw cron list` 列表完整

### 🔍 可选验证

5. **模型调用** — 跑一次对话，确认模型正常
6. **插件状态** — `openclaw plugins list` 显示正常
7. **内存占用** — `free -h` 无异常

---

## 四、收尾

### 4.1 确认没问题后

故障目录先保留 3 天，确认稳定后再删：

```bash
# 查看故障目录名
ls -d ~/.openclaw.broken-*

# 3 天后删除
rm -rf ~/.openclaw.broken-<时间戳>
```

### 4.2 记录日志

回滚日志已自动写入：
```bash
cat /root/openclaw-backups/rollback.log
```

---

## 五、常见问题

**Q: npm install 很慢/卡住？**  
A: 正常，内存受限环境下安装可能需要 5-10 分钟。超过 15 分钟没反应再 Ctrl+C 重试。

**Q: 版本号找不到 2026.7.1-2？**  
A: 脚本会自动 fallback 到 2026.7.x 最新小版本，功能一样。

**Q: 回滚后飞书没反应？**  
A: 先 `systemctl --user status openclaw-gateway` 看服务状态，再检查插件 `openclaw plugins list`。

**Q: 旧会话找不到了？**  
A: 确认恢复的是升级前的备份。旧会话在备份里，恢复后应该都在。

---

*有问题随时找我排查* 🫡
