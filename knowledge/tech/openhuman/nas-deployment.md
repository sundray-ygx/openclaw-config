# OpenHuman NAS 部署文档

> 部署日期：2026-05-25 | 版本：v0.54.0 | 目标：连接 Notion，自动同步知识库

## 部署架构

```
Windows 桌面端 (一次性)
    │ HTTP (公网)
    ▼
阿里云 ECS 47.119.177.194:7788
    │ FRP 隧道转发
    ▼
NAS Docker: openhuman-core (24/7)
    ├── Memory Tree (SQLite)
    ├── Obsidian Wiki (.md)
    ├── auto-fetch 每 20 分钟同步 Notion
    └── Token: OPENHUMAN_CORE_TOKEN (见 .env)
```

FRP 映射已配置（`frpc.toml` 中 `[openhuman-core]`），ECS 公网 7788 → NAS 127.0.0.1:7788。

## 文件位置

| 文件 | 路径 |
|------|------|
| docker-compose.yml | `/volume1/docker/openhuman/docker-compose.yml` |
| .env（含 Token） | `/volume1/docker/openhuman/.env` |
| 数据卷（named volume） | `openhuman-workspace` → `/home/openhuman/.openhuman` |
| Windows 安装指南 | `knowledge/tech/openhuman/windows-desktop-setup.md` |
| Windows 连接 NAS 指南 | `knowledge/tech/openhuman/windows-connect-nas-core.md` |

## 容器信息

| 项 | 值 |
|----|-----|
| 镜像 | `ghcr.io/tinyhumansai/openhuman-core:v0.54.0` |
| 容器名 | `openhuman-core` |
| 端口 | 7788 |
| 内存限制 | 1GB |
| 实际占用 | ~6.4MB（空闲） |
| 重启策略 | unless-stopped |
| 健康检查 | `curl http://localhost:7788/health`（30s 间隔） |

## 常用命令

```bash
# 查看状态
docker ps --filter name=openhuman-core
curl -fsS http://localhost:7788/health

# 查看日志
docker logs openhuman-core --tail 100

# 重启
docker restart openhuman-core

# 查看资源占用
docker stats openhuman-core --no-stream

# 查看 workspace 数据
docker exec openhuman-core ls -la /home/openhuman/.openhuman/
docker exec openhuman-core ls /home/openhuman/.openhuman/wiki/      # Obsidian Wiki
docker exec openhuman-core ls /home/openhuman/.openhuman/memory_tree/ # Memory Tree
```

## 注意事项

1. **NAS 内核不支持 CPU CFS**：docker-compose.yml 中不能设置 `cpus` 限制，已移除
2. **镜像锁定 v0.54.0**：不跟 latest，避免 beta 版本不稳定
3. **OAuth 通过 OpenHuman 后端代理**：Notion token 存在后端非本地，headless core 通过后端中转访问
4. **数据安全**：Memory Tree（SQLite）和 Wiki（.md）存在 NAS Docker named volume 中，btrfs RAID1 保护
5. **与 Hermes 共存**：当前独立运行，未来可考虑将 wiki/ 目录挂载到 Hermes knowledge/ 下

## 待办

- [ ] Boss 完成 Windows 桌面端安装 + 连接 NAS core + Notion OAuth
- [ ] 验证 auto-fetch 同步 Notion 数据
- [ ] 监控一周资源占用
- [ ] 评估 OpenHuman wiki/ 与 Hermes knowledge/ 融合方案
