# OpenHuman 桌面端连接 NAS Core + Notion 配置指南

> 前提：NAS 上 openhuman-core 已部署运行，FRP 隧道已映射 7788 端口

## 第 1 步：安装桌面端

参考 `windows-desktop-setup.md` 安装 OpenHuman 桌面端，但**不要直接登录**，按以下步骤操作。

## 第 2 步：配置桌面端指向 NAS Core

电脑和 NAS 不在同一局域网，通过阿里云 ECS（47.119.177.194）FRP 隧道访问。

1. 启动 OpenHuman 桌面端
2. 首屏看到 "Sign in! Let's Cook"
3. 点击 **Advanced**（高级设置）
4. 填写：

| 字段 | 值 |
|------|------|
| Core RPC URL | `http://47.119.177.194:7788/rpc` |
| Core Token | `f4e191d489e7cdb2b170c2a8fbeb1505d330ca68480ea82cb1c7ab00c1980303` |

5. 点击 **Test connection** → 应显示 `Connected ✓`
6. 确认保存

## 第 3 步：登录 OpenHuman 账户

连接 NAS core 成功后，正常登录 OpenHuman 账户（Google 等社交登录）。

## 第 4 步：连接 Notion

1. 进入 **Settings**（设置）
2. 找到 **Integrations**（集成）或 **Skills** 标签页
3. 找到 **Notion**，点击 **Connect**
4. 浏览器自动打开 Notion OAuth 页面
5. 登录 Notion → 选择授权的工作区 → 确认权限
6. 回到 OpenHuman，Notion 状态变为 **Connected**

## 第 5 步：验证数据同步

连接成功后：

1. 等待 20 分钟（auto-fetch 首次同步周期）
2. 尝试提问：
   - "我的 Notion 里有哪些内容？"
   - "总结下 Notion 知识库的最新更新"
3. 也可以在 NAS 上验证数据已同步：
   ```bash
   docker exec openhuman-core ls /home/openhuman/.openhuman/wiki/
   docker exec openhuman-core ls /home/openhuman/.openhuman/memory_tree/
   ```

## 第 6 步：关闭桌面端

Notion 连接和 OAuth token 保存在 OpenHuman 后端（非本地），NAS core 会持续自动同步。

- 关掉 Windows 桌面端 → NAS core 每 20 分钟继续 auto-fetch Notion 数据
- 下次打开桌面端 → 自动连接 NAS core，历史数据都在
- 日常交互：打开桌面端 → 直接和 AI 对话，查询你的 Notion 知识库

## 网络架构

```
Windows 电脑
    │ HTTP (公网)
    ▼
阿里云 ECS 47.119.177.194:7788
    │ FRP 隧道转发
    ▼
NAS 127.0.0.1:7788 (openhuman-core Docker)
    │ HTTPS
    ▼
api.tinyhumans.ai (OpenHuman 后端)
    │ OAuth
    ▼
Notion API
```

## 故障排查

| 问题 | 排查 |
|------|------|
| Test connection 失败 | 检查 ECS 安全组是否放行 7788 入站 |
| ECS 侧不通 | 从 NAS 测：`curl http://47.119.177.194:7788/health` → 应返回 `{"ok":true}` |
| 本地不通 | 从 NAS 测：`curl http://localhost:7788/health` |
| FRP 隧道断开 | `systemctl status frpc`，必要时 `systemctl restart frpc` |
| Token 认证失败 | 检查 NAS .env 中的 OPENHUMAN_CORE_TOKEN 和桌面端填写是否一致 |
| Notion 连接后无数据 | 等待 20 分钟 auto-fetch 周期，检查 `docker logs openhuman-core` |
| 同步中断 | `docker restart openhuman-core`，core 会从上次 cursor 继续 |

## NAS Core 管理

```bash
# 查看状态
docker ps --filter name=openhuman-core

# 查看日志
docker logs openhuman-core --tail 50

# 重启
docker restart openhuman-core

# 查看 workspace 数据
docker exec openhuman-core ls -la /home/openhuman/.openhuman/
```
