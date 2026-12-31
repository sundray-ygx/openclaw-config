# ECS 安全加固执行文档 — OpenClaw 执行

> 优先级: 🔴 立即执行 | 预计影响: FRP 隧道短暂中断 5-10 秒
> 前置条件: Boss 需先在 NAS 侧执行 frpc.toml 修改（步骤 0）

## 影响评估

| 操作 | 影响 | 时长 |
|------|------|------|
| frps 加 token | 所有 FRP 隧道短暂断开（Vaultwarden/NAS/SSH 等） | ~5-10秒 |
| 管理后台绑定 127.0.0.1 | 失去公网直接访问 FRP 管理面板 | 永久 |
| 改管理后台密码 | 管理面板登录密码变更 | - |
| certbot 修复 | 不影响当前证书 | - |
| 清理停止容器/旧文件 | 无业务影响 | - |

## 执行顺序

**重要**: 必须严格按顺序执行，先完成步骤 0（NAS 侧），再执行步骤 1-6（ECS 侧）。

---

### 步骤 0: NAS 侧 — frpc 添加 token（Boss/小群执行）

NAS 上修改 `/volume1/Frp/frpc.toml`，在 `[common]` 段新增一行：

```toml
[common]
server_addr = "47.119.177.194"
server_port = 7000
auth.token = "Ygx2026!Frp#Token"

[ssh2]
...（其余不变）
```

**注意**: 修改后暂不重启 frpc，等 ECS 侧 frps 也改完后再一起重启。

### 步骤 1: ECS 侧 — 备份当前配置

```bash
# 备份 frps 配置
cp /root/frp_0.60.0_linux_amd64/frps.toml /root/frp_0.60.0_linux_amd64/frps.toml.bak.20260516

# 查看当前 frps 配置
cat /root/frp_0.60.0_linux_amd64/frps.toml
```

### 步骤 2: ECS 侧 — 修改 frps.toml

找到 frps 配置文件，修改以下内容：

```toml
# frps.toml — 安全加固版本

bindPort = 7000
vhostHTTPPort = 8080

# 安全加固: 设置 token（与 NAS frpc 保持一致）
auth.token = "Ygx2026!Frp#Token"

# 安全加固: 管理后台绑定本地 + 改密码
webServer.addr = "127.0.0.1"
webServer.port = 7500
webServer.user = "admin"
webServer.password = "Ygx2026!Frps@Admin"
```

**注意**: 请先 `cat` 当前 frps.toml 确认现有配置格式（可能是 INI 格式也可能是 TOML 格式），根据实际格式调整上述配置的写法：
- 如果是 TOML 格式（以 `bindPort` 或 `bind_port` 开头），按上面写法
- 如果是 INI 格式（以 `[common]` 开头），则用：

```ini
[common]
bind_port = 7000
vhost_http_port = 8080
auth_token = Ygx2026!Frp#Token
dashboard_addr = 127.0.0.1
dashboard_port = 7500
dashboard_user = admin
dashboard_pwd = Ygx2026!Frps@Admin
```

### 步骤 3: ECS 侧 — 重启 frps

```bash
# 先验证配置语法
/root/frp_0.60.0_linux_amd64/frps verify -c /root/frp_0.60.0_linux_amd64/frps.toml 2>/dev/null || echo "verify 命令不可用，继续"

# 重启 frps
systemctl restart frps

# 立即检查状态
systemctl status frps
sleep 2
systemctl status frps
```

**此时所有 FRP 隧道会断开**，因为 frps 现在要求 token，但 frpc 还没重启。这是预期的。

### 步骤 4: NAS 侧 — 重启 frpc（Boss/小群执行）

NAS 上执行：
```bash
systemctl restart frpc
systemctl status frpc
```

frpc 带 token 重连 frps，所有隧道应在 5-10 秒内恢复。

### 步骤 5: ECS 侧 — 验证隧道恢复

```bash
# 检查 FRP 隧道（通过本地管理后台，因为已绑定 127.0.0.1）
curl -s -u admin:'Ygx2026!Frps@Admin' http://127.0.0.1:7500/api/proxy/tcp 2>/dev/null | python3 -m json.tool 2>/dev/null | head -50

# 或直接测试各端口
echo "=== Vaultwarden (3011) ==="
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3011

echo "=== NAS DSM (5000) ==="
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:5000

echo "=== Aliyunpan (9080) ==="
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:9080

echo "=== WebDAV (5005) ==="
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:5005

echo "=== SSH (7023) ==="
timeout 3 bash -c 'echo | nc 127.0.0.1 7023' && echo "OK" || echo "FAIL"
```

### 步骤 6: ECS 侧 — 修复 certbot renewal

```bash
# 查看当前 renewal 配置问题
cat /etc/letsencrypt/renewal/vw.ygxpro.online.conf

# 尝试 dry-run 续期
certbot renew --dry-run 2>&1

# 如果报错，重新生成 renewal 配置
# 方法: 强制重新申请（不会影响当前证书）
certbot certonly --webroot -w /usr/share/nginx/html -d vw.ygxpro.online --force-renewal

# 验证续期配置
certbot certificates
certbot renew --dry-run
```

### 步骤 7: ECS 侧 — 清理磁盘

```bash
# 7.1 清理停止的 Docker 容器
docker rm searxng naughty_cannon beautiful_archimedes serene_shamir 2>/dev/null
echo "已清理停止的容器"

# 7.2 清理无用 Docker 镜像
docker image prune -f
echo "已清理无用镜像"

# 7.3 清理 trae-cn-server（确认不再使用后）
rm -rf /root/.trae-cn-server
echo "已清理 trae-cn-server (577M)"

# 7.4 清理旧备份
rm -rf /root/openclaw-backups/20260324
echo "已清理旧备份 (26M)"

# 7.5 清理旧域名证书残留
rm -f /usr/local/nginx/cert/ygxpro.xyz.pem /usr/local/nginx/cert/ygxpro.xyz.key 2>/dev/null
echo "已清理旧域名证书"

# 7.6 清理 pip 缓存和 __pycache__
find /root -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null
pip cache purge 2>/dev/null || pip3 cache purge 2>/dev/null
echo "已清理 Python 缓存"

# 7.7 检查清理后磁盘
df -h /
```

### 步骤 8: 验证所有服务正常

```bash
# 最终检查
echo "=== 磁盘 ==="
df -h /

echo "=== 内存 ==="
free -h

echo "=== Nginx ==="
systemctl status nginx | head -5
curl -sI https://vw.ygxpro.online | head -5

echo "=== frps ==="
systemctl status frps | head -5

echo "=== OpenClaw ==="
systemctl status openclaw-gateway | head -5

echo "=== bill-import ==="
systemctl status bill-import | head -5
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8000

echo "=== Docker ==="
docker ps

echo "=== SSH ==="
systemctl status sshd | head -5
```

---

## 执行检查清单

完成后请确认以下项目：

- [ ] frps 已设置 token，frpc 已配置相同 token
- [ ] FRP 管理后台仅绑定 127.0.0.1
- [ ] FRP 管理后台密码已更改
- [ ] 所有 FRP 隧道恢复正常（Vaultwarden/NAS/SSH/WebDAV 等）
- [ ] certbot renewal dry-run 通过
- [ ] 停止的 Docker 容器已清理
- [ ] trae-cn-server 已删除
- [ ] 旧备份已清理
- [ ] 磁盘使用率下降到合理水平
- [ ] 所有原有服务（Nginx/frps/OpenClaw/bill-import）运行正常

## 如遇问题回滚

```bash
# 恢复 frps 原配置
cp /root/frp_0.60.0_linux_amd64/frps.toml.bak.20260516 /root/frp_0.60.0_linux_amd64/frps.toml
systemctl restart frps

# NAS 侧回滚 frpc（Boss/小群执行）
# 删除 auth.token 行，重启 frpc
```
