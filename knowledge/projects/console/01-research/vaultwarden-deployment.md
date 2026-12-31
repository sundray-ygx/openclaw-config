# Vaultwarden 部署状态

## 更新时间：2026-05-13

## 架构

```
iPhone Bitwarden App
    ↓ HTTPS (Let's Encrypt 证书)
ECS (47.119.177.194) Nginx :443
    ↓ 反代 localhost:3011 (API) + localhost:3012 (WebSocket)
    ↓ TCP via frp 隧道
NAS Vaultwarden (HTTP 模式, :3011 + :3012)
```

## 域名

- **域名**: `vw.ygxpro.online`
- **DNS**: A 记录 → 47.119.177.194 ✅
- **ICP 备案**: ❌ 未完成（2026-05-13 提交）
- **状态**: 阿里云 WAF 拦截未备案域名的 HTTP/HTTPS 请求（Server: Beaver, 403）

## NAS 侧配置

### Vaultwarden 容器
- **镜像**: vaultwarden/server:latest (v1.30.5)
- **模式**: HTTP（无 TLS）
- **端口映射**: 3011→80 (API), 3012→3012 (WebSocket)
- **环境变量**: `WEBSOCKET_ENABLED=true`, `ROCKET_PORT=80`
- **数据卷**: `/volume1/docker/vaultwarden/data:/data`
- **重启策略**: unless-stopped
- **状态**: ✅ 运行中，健康

### frp 隧道 (frpc)
- **配置**: `/volume1/Frp/frpc.toml`
- **服务**: `frpc.service` (systemd)
- **ECS**: 47.119.177.194:7000
- **代理规则**:
  - `vaultwarden`: local:3011 → remote:3011 ✅
  - `vaultwarden-ws`: local:3012 → remote:3012 ✅
- **备份**: `/volume1/Frp/frpc.toml.bak.20260513`

## ECS 侧配置

### Nginx
- **版本**: 1.20.1
- **配置**: `/etc/nginx/conf.d/vaultwarden.conf`
- **反代**: 443 → localhost:3011 (API) + localhost:3012 (WebSocket)
- **HTTP→HTTPS**: 自动 301 重定向

### SSL 证书
- **CA**: Let's Encrypt (R12)
- **域名**: vw.ygxpro.online
- **路径**: `/etc/letsencrypt/live/vw.ygxpro.online/`
- **有效期**: 2026-05-13 ~ 2026-08-11
- **自动续期**: crontab `0 3 * * * certbot renew --quiet --deploy-hook 'nginx -s reload'`

### Certbot
- **模式**: webroot
- **Webroot**: /usr/share/nginx/html

## 连通性矩阵

| 源 → 目标 | 结果 |
|-----------|------|
| NAS → 127.0.0.1:3011 | ✅ 200 |
| NAS → 127.0.0.1:3012 (WS) | ✅ 401 |
| NAS → 47.119.177.194:3011 | ✅ 200 |
| NAS → 47.119.177.194:3012 (WS) | ✅ 401 |
| NAS → https://47.119.177.194 | ✅ 200 (IP直连) |
| NAS → https://vw.ygxpro.online | ❌ RST (ICP拦截) |
| NAS → http://vw.ygxpro.online | ❌ 403 Beaver (ICP拦截) |

## 备案完成后操作

1. **验证域名可达**:
   ```bash
   curl -sI https://vw.ygxpro.online
   curl -sk -H "Upgrade: websocket" https://vw.ygxpro.online/notifications/hub
   ```

2. **iPhone Bitwarden 配置**:
   - 下载 Bitwarden App
   - 登录页 → 自托管环境
   - 服务器 URL: `https://vw.ygxpro.online`
   - 注册账号 → 登录使用

3. **如需更新 Vaultwarden 镜像**:
   ```bash
   docker stop vaultwarden && docker rm vaultwarden
   docker pull vaultwarden/server:latest
   # 用相同参数重建容器
   ```
