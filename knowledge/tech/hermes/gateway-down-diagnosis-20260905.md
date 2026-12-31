# 飞书消息无响应 - 根因诊断与修复方案

> 诊断时间：2026-09-05 21:40
> 症状：发飞书消息给机器人无任何反应
> 环境：宿主机 hermes gateway (systemd unit: hermes-gateway)

---

## 一、根因诊断（三层叠加）

### 现状
- **gateway 已死 9.6 小时**：12:04:12 最后一次退出，之后再无启动记录
- 容器内无 gateway 进程（容器不跑 gateway，宿主 systemd 负责）

### 时间线（本地时间，2026-09-05）

| 时间 | 事件 |
|------|------|
| 11:15 | 版本修复：卸载 pip v0.19 → uv 装 v0.21.0，gateway 被 SIGTERM 重启 |
| 11:16 | gateway v0.21 启动。⚠️ 但 **certifi 证书路径失效**，飞书发消息全挂 |
| 11:38 | 第2次 SIGTERM 重启 |
| 11:39 | 第3次启动。⚠️ **md0 系统分区写满**（No space left），feishu runtime 文件写不进去 |
| 11:51 | 第4次启动（磁盘稍缓，11:47 飞书曾重连成功） |
| 12:04 | 第6次 SIGTERM → 退出。⏹️ **systemd 之后未再拉起**（start-limit 或被 stop） |
| 12:04~now | gateway 完全下线 9.6 小时，飞书消息 0 响应 |

### 三个叠加故障

**① TLS CA 证书路径失效（直接死因）**
```
OSError: Could not find a suitable TLS certificate bundle, invalid path:
/usr/local/lib/hermes-agent/venv/lib/python3.13/site-packages/certifi/cacert.pem
```
- 11:15 版本切换后，`/usr/local/lib/hermes-agent`（无版本号目录）的 venv 布局变了
- requests/certifi 在这个路径找不到 cacert.pem → 所有 HTTPS 请求（飞书 API）失败
- 12:04 最后一次发送（shutdown 通知）依然报此错 → **当时未修复**

**② md0 系统分区写满（11:39-11:51 期间）**
```
OSError: [Errno 28] No space left on device
```
- uv 安装多版本 venv + v0.19/v0.20.5 旧 venv 残留堆积
- 当前已缓解（72%，2.2G 可用），但残留旧 venv 建议清理

**③ systemd 停止拉起（gateway 躺平的最终原因）**
- 1 小时内 5 次重启，可能触发 systemd start-limit（默认 5 次/10s 窗口不完全匹配，但 StartLimitIntervalSec 配置可能更严）
- 或 Boss 12:04 附近手动 systemctl stop 过
- 容器内无法查宿主 systemd 状态，需 Boss 在宿主机确认

---

## 二、修复步骤（宿主机 SSH 执行）

### 步骤 1：确认 systemd 状态

```bash
systemctl status hermes-gateway
# 看是 failed (start-limit) 还是 inactive (stopped)
```

### 步骤 2：修复 certifi 证书路径（关键！）

```bash
# 2.1 验证问题存在
ls -la /usr/local/lib/hermes-agent/venv/lib/python3.13/site-packages/certifi/cacert.pem
# 预期：不存在（这就是 TLS 错误的原因）

# 2.2 找到 certifi 的真实位置
find /usr/local/lib/hermes-agent* -name "cacert.pem" 2>/dev/null
# 可能找到：
#   /usr/local/lib/hermes-agent-v0.21.0/venv/.../certifi/cacert.pem ← 真实存在
#   /usr/local/lib/hermes-agent/venv/... ← 符号链接断了

# 2.3 修复方式 A：重建符号链接（推荐）
ls -la /usr/local/lib/hermes-agent
# 如果 hermes-agent 是指向 hermes-agent-v0.21.0 的软链 → 检查为什么断
# 如果不是软链 → 创建：
rm -rf /usr/local/lib/hermes-agent
ln -s /usr/local/lib/hermes-agent-v0.21.0 /usr/local/lib/hermes-agent

# 2.4 修复方式 B：重装 certifi（如果 A 不适用）
/usr/local/lib/hermes-agent-v0.21.0/venv/bin/pip install --force-reinstall certifi
```

### 步骤 3：清理旧版本残留（释放 md0 空间）

```bash
# 3.1 查看残留的旧 venv
du -sh /usr/local/lib/hermes-agent-v*
# 预期看到 v0.19.0 和 v0.20.5 还在，各占几百 MB

# 3.2 确认当前版本指向
ls -la /usr/local/lib/hermes-agent
cat /usr/local/bin/hermes 2>/dev/null | head -5

# 3.3 清理旧版本（确认 v0.21.0 工作正常后再删）
rm -rf /usr/local/lib/hermes-agent-v0.19.0
rm -rf /usr/local/lib/hermes-agent-v0.20.5

# 3.4 uv 缓存也清一下
uv cache clean
```

### 步骤 4：重置 start-limit 并启动 gateway

```bash
# 4.1 重置失败计数器
systemctl reset-failed hermes-gateway

# 4.2 启动
systemctl start hermes-gateway

# 4.3 确认运行
systemctl status hermes-gateway
```

### 步骤 5：验证飞书收发

```bash
# 5.1 看日志确认飞书连接成功
journalctl -u hermes-gateway -n 30 --no-pager | grep -E "feishu|Connected|running"
# 预期看到：
#   [Feishu] Connected in websocket mode (feishu)
#   Gateway running with 1 platform(s)

# 5.2 手机发一条飞书消息测试
# 5.3 检查有无 TLS 错误
tail -f /home/agent/.hermes/logs/gateway.log | grep -i -E "tls|cert|error"
```

---

## 三、如果步骤 2 修复后仍报 TLS 错误

进阶排查：
```bash
# 查 gateway 进程实际用哪个 python
systemctl cat hermes-gateway | grep Exec
ls -la /proc/$(systemctl show -p MainPID --value hermes-gateway)/exe

# 用 gateway 的 python 验证 certifi
<gateway的python路径> -c "import certifi; print(certifi.where())"
# 输出的路径必须真实存在且可读

# 环境变量覆盖检查（有没有人设过 SSL_CERT_FILE）
systemctl show hermes-gateway -p Environment
env | grep -i ssl
```

---

## 四、防复发建议

1. **版本切换后必查证书**：`<venv>/bin/python -c "import certifi; print(certifi.where())"` 确认路径存在
2. **md0 空间监控**：旧 venv 目录是空间杀手，升级后立即清理旧版本
3. **gateway 重启风暴保护**：1 小时 5 次重启说明有底层故障没解决就被反复 restart，先修根因再重启
4. **start-limit 确认**：`systemctl show hermes-gateway -p Restart -p StartLimitBurst` 了解当前配置
