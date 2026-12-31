# 统一域名访问 + 服务迁移 整合方案

> 版本: v1.0 | 日期: 2026-05-16 | 状态: 待决策

---

## 一、现状全景

### ECS (47.119.177.194)

| 服务 | 端口 | 状态 | 类型 |
|------|------|------|------|
| Nginx | 80/443 | ✅ 运行 | 反向代理，仅配了 vw.ygxpro.online |
| frps | 7000/7500/8080 | ✅ 运行 | FRP 服务端 |
| sing-box (Docker) | 1080/9090 | ✅ 运行 | 网络代理 |
| OpenClaw Gateway | 18789 | ✅ 运行 | AI 助手网关，占 ~500MB |
| OpenClaw TUI | - | ✅ 运行 | AI 助手终端，占 ~525MB |
| bill-import | 8000 | ✅ 运行 | Notion 账单导入 (Python 3.8) |
| sshd | 23456 | ✅ 运行 | SSH |
| certbot/acme.sh | - | ✅ 运行 | SSL 续期 |
| searxng (Docker) | - | ❌ 已停止 | 搜索引擎 |
| hbrclient | 34129 | ✅ 运行 | 阿里云备份 |

### NAS (192.168.0.113)

| 服务 | 端口 | 状态 | 类型 |
|------|------|------|------|
| DSM 管理后台 | 5000/5001 | ✅ 运行 | 含 Photos/Drive/Files/Audio/Surveillance |
| Vaultwarden | 3011/3012 | ✅ 运行 | Docker 密码管理 |
| sing-box | 1080 | ✅ 运行 | Docker 代理（与 ECS 重复） |
| 阿里云盘 WebDAV | 9080 | ✅ 运行 | 套件 |
| WebDAV Server | 5005/5006 | ✅ 运行 | 套件 |
| Synology Drive | 6690 | ✅ 运行 | 套件 |
| SSH | 22222 | ✅ 运行 | 已加固 |
| PostgreSQL | 5432 | ✅ 运行 | Hermes 用 |

### FRP 隧道 (NAS→ECS)

| 隧道 | 本地→ECS | 状态 | 备注 |
|------|---------|------|------|
| vaultwarden | 3011→3011 | ✅ | |
| vaultwarden-ws | 3012→3012 | ✅ | |
| nas | 5000→5000 | ✅ | 未接域名 |
| aliyunpan | 9080→9080 | ✅ | 未接域名 |
| webdav | 5005→5005 | ✅ | 未接域名 |
| ssh2 | 22222→7023 | ✅ | SSH 专用 |
| jellyfin | 8096→8096 | ❌ 无用 | NAS 上无 Jellyfin |

---

## 二、发现的问题（必须处理）

### 🔴 高风险

| # | 问题 | 修复方案 |
|---|------|---------|
| H1 | FRP 管理后台 (7500) 暴露在 0.0.0.0，弱密码 qwer1234，无 token | 绑定 127.0.0.1 + 设 token + 改密码 |
| H2 | FRP 无 token 验证，任何人可注册代理 | 设置 token |
| H3 | certbot renewal 配置无效，SSL 续期可能失败 | 修复 renewal 配置 |
| H4 | 磁盘 79%（8.2G 剩余） | 清理停止容器、旧备份、trae-cn-server |

### 🟡 中风险

| # | 问题 | 修复方案 |
|---|------|---------|
| M1 | 内存 1.6G/1.8G，OpenClaw 占 ~1GB | 评估是否升级 ECS 规格 |
| M2 | 停止的 Docker 容器占用空间 | 清理 searxng/hello-world 等 |
| M3 | ECS sing-box 与 NAS sing-box 重复 | 评估是否保留 ECS 的 |

---

## 三、服务迁移评估

### 迁移矩阵

| 服务 | 来源 | 迁移目标 | 迁移难度 | 建议 | 理由 |
|------|------|---------|---------|------|------|
| **bill-import** | ECS:8000 | NAS Docker | ⭐ 低 | ✅ 迁移 | Python Web 服务，NAS 资源更充裕，释放 ECS 内存 |
| **sing-box** | ECS Docker | 停用 ECS 的 | ⭐ 低 | ✅ 停用 ECS 的 | NAS 已有 sing-box，ECS 的重复且浪费资源 |
| **searxng** | ECS Docker(停) | NAS Docker | ⭐⭐ 中 | ⚠️ 可选 | 如需隐私搜索引擎，可在 NAS 用 Docker 部署 |
| **OpenClaw** | ECS | 保留 ECS | - | ❌ 不迁移 | Boss 明确保留，且依赖 ECS 公网环境 |
| **Nginx** | ECS | 保留 ECS | - | ❌ 不迁移 | 公网网关角色 |
| **frps** | ECS | 保留 ECS | - | ❌ 不迁移 | 服务端必须在公网 |
| **certbot** | ECS | 保留 ECS | - | ❌ 不迁移 | 证书与 Nginx 在一起 |

### bill-import 迁移方案

**当前**: ECS Python 3.8，端口 8000，systemd 服务 `bill-import`
**目标**: NAS Docker 容器

步骤：
1. 从 ECS 复制 bill-import 项目代码
2. NAS 上创建 Docker 容器（Python 3.8/3.11 基础镜像）
3. frpc.toml 新增隧道 `bill-import: local:8000→remote:8000`
4. ECS Nginx 新增 `bill.ygxpro.online` 反代到 8000
5. 验证通过后停用 ECS 的 bill-import 服务

---

## 四、统一域名方案

### 4.1 域名规划

| 二级域名 | 指向服务 | 隧道 | 优先级 |
|----------|---------|------|--------|
| **console.ygxpro.online** | 服务导航首页 | Nginx 直接 serve 静态文件 | P0 |
| **vw.ygxpro.online** | Vaultwarden | 3011/3012（已有） | P0 |
| **nas.ygxpro.online** | DSM 管理后台 | 5000（已有） | P0 |
| **bill.ygxpro.online** | 账单导入 | 8000（新增） | P1 |
| **pan.ygxpro.online** | 阿里云盘 WebDAV | 9080（已有） | P1 |
| **webdav.ygxpro.online** | NAS WebDAV | 5005（已有） | P2 |

> SSH(7023) 走 IP 直连，不开域名。
> Drive 同步(6690) 走客户端协议，不需要 Web 域名。
> sing-box 纯局域网用，不对外。
> searxng 待定，如需要再加 `search.ygxpro.online`。

### 4.2 最终架构

```
                    ┌──────────────────────────────────────────┐
                    │          用户浏览器 / 手机 App            │
                    └─────────────────┬────────────────────────┘
                                      │ HTTPS (*.ygxpro.online)
                    ┌─────────────────▼────────────────────────┐
                    │     阿里云 ECS (47.119.177.194)           │
                    │                                           │
                    │  ┌─────────────────────────────────┐     │
                    │  │  Nginx (443/80)                  │     │
                    │  │  ├── console  → /srv/console/    │     │
                    │  │  ├── vw       → :3011/:3012     │     │
                    │  │  ├── nas      → :5000           │     │
                    │  │  ├── bill     → :8000           │     │
                    │  │  ├── pan      → :9080           │     │
                    │  │  └── webdav   → :5005           │     │
                    │  └─────────────────────────────────┘     │
                    │                                           │
                    │  frps (:7000, token验证, 管理127.0.0.1)   │
                    │  Let's Encrypt (通配符证书 *.ygxpro.online)│
                    │  OpenClaw (18789, 保留)                    │
                    └─────────────────┬────────────────────────┘
                                      │ FRP TCP 隧道
                    ┌─────────────────▼────────────────────────┐
                    │     NAS (192.168.0.113)                   │
                    │                                           │
                    │  Docker:                                  │
                    │  ├── Vaultwarden  :3011/:3012             │
                    │  ├── bill-import  :8000  (迁移后)         │
                    │  └── sing-box     :1080 (局域网)          │
                    │                                           │
                    │  套件:                                    │
                    │  ├── DSM         :5001                    │
                    │  ├── 阿里云盘     :9080                    │
                    │  └── WebDAV      :5005                     │
                    └──────────────────────────────────────────┘
```

### 4.3 SSL 方案

**方案 A（推荐）: 通配符证书**
- 申请 `*.ygxpro.online` 通配符证书
- 需使用 DNS 验证（手动或 DNS API 自动）
- 一张证书覆盖所有子域名
- 续期时需要更新 DNS TXT 记录

**方案 B: 逐域名单独证书**
- 每个新子域名单独 certbot 申请
- 使用 webroot 验证（Nginx 已有 /usr/share/nginx/html）
- 自动化更简单，但管理多张证书

> 鉴于 certbot renewal 已有问题（H3），建议使用 acme.sh + DNS API 实现通配符证书全自动续期。

---

## 五、首页技术方案

### 5.1 技术选型

| 维度 | 方案 | 说明 |
|------|------|------|
| **设计系统** | Linear Dark | 暗色极简，紫色调，开发者风格 |
| **技术栈** | 单文件 HTML + CSS + JS | 自包含，Nginx 直接 serve，无需构建 |
| **字体** | Inter (Google Fonts CDN) | Linear 风格标配 |
| **图标** | 内联 SVG | 无外部依赖，加载快 |
| **布局** | CSS Grid + Flexbox | 响应式，手机端适配 |
| **状态检测** | JS fetch + favicon API | 轻量级服务在线状态检测 |
| **仪表盘预留** | Widget 区域 + API 接口预留 | 后续对接数据源 |

### 5.2 页面模块

```
┌──────────────────────────────────────────────────────┐
│  Header: console.ygxpro.online                       │
│  副标题: 个人服务导航                                  │
├──────────────────────────────────────────────────────┤
│                                                      │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐              │
│  │ 🔐 VW   │  │ 📦 NAS  │  │ 💰 Bill │              │
│  │ 密码管理 │  │ 文件管理 │  │ 账单导入 │              │
│  │ ● 在线  │  │ ● 在线  │  │ ● 在线  │              │
│  └─────────┘  └─────────┘  └─────────┘              │
│                                                      │
│  ┌─────────┐  ┌─────────┐                           │
│  │ ☁️ Pan  │  │ 📁 DAV  │                           │
│  │ 阿里云盘 │  │ WebDAV  │                           │
│  │ ● 在线  │  │ ● 在线  │                           │
│  └─────────┘  └─────────┘                           │
│                                                      │
├──────────────────────────────────────────────────────┤
│  Dashboard (预留区)                                   │
│  ┌──────────────┐  ┌──────────────┐                  │
│  │  待办事项     │  │  系统状态     │                  │
│  │  (API 预留)  │  │  (API 预留)  │                  │
│  └──────────────┘  └──────────────┘                  │
├──────────────────────────────────────────────────────┤
│  Footer: © 2026 ygxpro.online                        │
└──────────────────────────────────────────────────────┘
```

### 5.3 交付物

- 单个 HTML 文件: `/srv/console/index.html`
- 部署在 ECS Nginx，console.ygxpro.online 直接 serve
- 后续如需动态数据，通过 NAS 上的 API（Hermes cron 输出等）注入

---

## 六、执行计划（按阶段）

### 阶段 0: 安全加固（ECS 侧，OpenClaw 执行）

**优先级: 立即执行，不依赖其他阶段**

| 步骤 | 操作 | 产出 |
|------|------|------|
| 0.1 | frps 设置 token 验证 | frps.toml 新增 token |
| 0.2 | FRP 管理后台绑定 127.0.0.1 | frps.toml 修改 bind |
| 0.3 | FRP 管理后台改密码 | frps.toml 修改密码 |
| 0.4 | NAS frpc.toml 新增对应 token | 保持连接正常 |
| 0.5 | 修复 certbot renewal 配置 | 验证续期正常 |
| 0.6 | 清理停止的 Docker 容器 | 释放空间 |
| 0.7 | 清理 trae-cn-server（如不用） | 释放 577M |
| 0.8 | 清理旧备份 /root/openclaw-backups/20260324 | 释放空间 |

**产出**: ECS 安全加固文档（给 OpenClaw 执行）

### 阶段 1: bill-import 迁移（NAS 侧 + ECS 侧）

**优先级: P1，阶段 0 完成后执行**

| 步骤 | 操作位置 | 操作 |
|------|---------|------|
| 1.1 | ECS (OpenClaw) | 导出 bill-import 项目代码 + 依赖清单 |
| 1.2 | NAS | 创建 Docker 容器部署 bill-import |
| 1.3 | NAS | frpc.toml 新增 bill-import 隧道 |
| 1.4 | ECS (OpenClaw) | Nginx 新增 bill.ygxpro.online 反代 |
| 1.5 | NAS | 验证连通性 |
| 1.6 | ECS (OpenClaw) | 停用原 bill-import systemd 服务 |

### 阶段 2: SSL 通配符证书（ECS 侧）

**优先级: P0，域名统一的前提**

| 步骤 | 操作位置 | 操作 |
|------|---------|------|
| 2.1 | ECS (OpenClaw) | 安装/配置 acme.sh + DNS API |
| 2.2 | ECS (OpenClaw) | 申请 `*.ygxpro.online` 通配符证书 |
| 2.3 | ECS (OpenClaw) | 配置自动续期 + nginx reload hook |
| 2.4 | ECS (OpenClaw) | 将 vw.ygxpro.online 切换到新通配符证书 |

### 阶段 3: DNS + Nginx 配置（ECS 侧）

**优先级: P0，依赖阶段 2**

| 步骤 | 操作位置 | 操作 |
|------|---------|------|
| 3.1 | DNS | 配置 `*.ygxpro.online` 或各子域名 A 记录 → 47.119.177.194 |
| 3.2 | ECS (OpenClaw) | 创建各子域名 Nginx server block |
| 3.3 | ECS (OpenClaw) | 部署 console 首页静态文件到 /srv/console/ |
| 3.4 | NAS | frpc.toml 删除 jellyfin 无用隧道 |
| 3.5 | NAS | 重启 frpc 服务 |

### 阶段 4: 首页设计与部署

**优先级: P0，可与阶段 2/3 并行**

| 步骤 | 操作位置 | 操作 |
|------|---------|------|
| 4.1 | NAS | 基于 Linear 设计系统设计首页（HTML） |
| 4.2 | Boss | 审稿 → 反馈 → 迭代 |
| 4.3 | ECS (OpenClaw) | 部署到 /srv/console/index.html |
| 4.4 | 全局 | 验证所有域名链接可达 |

### 阶段 5: ECS 清理（收尾）

**优先级: P2，所有迁移完成后**

| 步骤 | 操作位置 | 操作 |
|------|---------|------|
| 5.1 | ECS (OpenClaw) | 停用并删除 ECS sing-box 容器 |
| 5.2 | ECS (OpenClaw) | 删除 searxng 容器 |
| 5.3 | ECS (OpenClaw) | 清理 clawdbot 旧项目 |
| 5.4 | ECS (OpenClaw) | 清理旧域名 ygxpro.xyz 证书残留 |

---

## 七、执行方式

| 操作位置 | 执行方式 | 说明 |
|---------|---------|------|
| NAS | 小群直接执行 | 终端操作、Docker、文件编辑 |
| ECS | 生成 .md 文档给 OpenClaw | Boss 转交执行 |
| DNS | Boss 在域名管理后台操作 | 或提供 API 给 OpenClaw |

---

## 八、待决策事项

| # | 决策项 | 选项 | 建议 |
|---|--------|------|------|
| D1 | 阶段 0 安全加固是否立即执行？ | 是/否 | **建议立即**，FRP 管理后台暴露是高危 |
| D2 | bill-import 是否迁移到 NAS？ | 迁移/保留 | **建议迁移**，释放 ECS 内存 |
| D3 | ECS sing-box 是否停用？ | 停用/保留 | **建议停用**，NAS 已有，重复浪费 |
| D4 | searxng 是否需要在 NAS 上部署？ | 需要/不需要 | 取决于你是否用隐私搜索 |
| D5 | SSL 方案选 A（通配符）还是 B（逐个）？ | A/B | **建议 A**，一证管理 |
| D6 | DNS 用通配符 `*` 还是逐个配置子域名？ | 通配符/逐个 | 通配符更简单，但阿里云 DNS 可能有限制 |
| D7 | trae-cn-server (577M) 是否清理？ | 清理/保留 | 如不用就清理 |
| D8 | 首页设计是否先出草图审稿？ | 出草图/直接出终稿 | **建议先出草图** |
| D9 | 阶段执行顺序是否同意？ | 同意/调整 | 按阶段 0→2→3→4→1→5 |
