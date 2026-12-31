# ECS 侧 FRP 服务端 KeepAlive 配置指导

## 背景

NAS 通过 FRP 客户端连接阿里云 ECS 上的 FRP 服务端（frps），建立内网穿透隧道。
NAS 侧已完成以下配置：
- **sshd**: `ClientAliveInterval 60` + `ClientAliveCountMax 120`（空闲2小时才断开）
- **frpc**: `transport.heartbeatInterval = 10` + `transport.heartbeatTimeout = 90`

为确保整条链路稳定，ECS 侧的 frps 也需要配置对应的心跳参数。

## 操作步骤

### 1. 找到 frps 配置文件

```bash
# 查找 frps 配置文件位置
find / -name "frps.toml" -o -name "frps.ini" 2>/dev/null

# 或者查看 frps 进程的启动参数
ps aux | grep frps
```

假设配置文件路径为 `/etc/frp/frps.toml`（根据实际路径调整）。

### 2. 修改 frps.toml

在配置文件中添加传输层心跳参数：

```toml
# 在文件顶层（不要放在任何 [section] 下面）添加：

transport.heartbeatTimeout = 90
```

> **说明：**
> - frps 只需配 `heartbeatTimeout`（服务端不主动发心跳，只检测客户端心跳）
> - 值 90 秒与 NAS 侧 frpc 的 `heartbeatTimeout = 90` 对应
> - frpc 的 `heartbeatInterval = 10` 每10秒发心跳，90秒超时 = 连续9次未收到心跳才断开

完整示例：

```toml
bindPort = 7000

# 传输层心跳超时（与 frpc 对应）
transport.heartbeatTimeout = 90

# 如果有其他配置（如 dashboard、auth.token 等），保持不变
```

### 3. 重启 frps 服务

```bash
# 方式一：systemd（推荐）
sudo systemctl restart frps
sudo systemctl status frps

# 方式二：如果不是 systemd 管理的
# 先找到进程并 kill，再重新启动
kill $(pgrep frps)
/path/to/frps -c /path/to/frps.toml &
```

### 4. 验证

```bash
# 确认 frps 正常运行
sudo systemctl status frps

# 查看 frps 日志，确认 NAS 的 frpc 已重新连接
journalctl -u frps --no-pager -n 20

# 或者查看 frps 的 log 文件（如果配了）
tail -50 /var/log/frps.log  # 路径根据实际配置调整
```

## 可选：ECS 侧 SSH KeepAlive

如果 ECS 本机的 sshd 也没配 KeepAlive，建议也加上（防止直连 ECS 时也断）：

```bash
# /etc/ssh/sshd_config 追加：
ClientAliveInterval 60
ClientAliveCountMax 120

# 重启 sshd
sudo systemctl restart sshd
```

## 配置对照表

| 位置 | 配置项 | 值 | 作用 |
|------|--------|-----|------|
| NAS sshd | ClientAliveInterval | 60 | 每60秒向SSH客户端发心跳 |
| NAS sshd | ClientAliveCountMax | 120 | 120次无响应才断（=2小时） |
| NAS frpc | transport.heartbeatInterval | 10 | 每10秒向frps发心跳 |
| NAS frpc | transport.heartbeatTimeout | 90 | 90秒未收到frps心跳则重连 |
| ECS frps | transport.heartbeatTimeout | 90 | 90秒未收到frpc心跳则断开 |

## 注意事项

- 修改 frps 配置后必须重启才能生效（frps 不支持热加载）
- NAS 侧 frpc 已在重启后会自动重连，无需额外操作
- 如果 ECS 有安全组限制，确认端口 7000（frps bindPort）和 7023（SSH 映射）的入站规则正常
