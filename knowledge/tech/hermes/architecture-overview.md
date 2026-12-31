# Hermes Agent 运行架构总览

> 梳理日期：2026-09-04  
> 环境：群晖 NAS (Synology DSM) + Docker 部署  
> Hermes 版本：v0.21.0

---

## 一、核心结论（先说答案）

| 问题 | 答案 |
|------|------|
| 当前对话的 Hermes Agent 和宿主机是同一个吗？ | **不是。** 当前 Hermes Agent 跑在 Docker 容器内，宿主机上没有独立的 Hermes 实例 |
| 会话/技能/知识库数据共享吗？ | **部分共享。** 知识库(knowledge)共享读写，projects/scripts共享只读；会话/技能/配置/记忆全部在容器内，不共享 |
| Studio 中的 Hermes Agent 和 Claude Code 在哪运行？ | **都在同一个 Docker 容器内**，由 Studio 主进程通过不同方式拉起（agent-bridge / 子进程） |
| 宿主机上的 Claude Code 什么关系？ | 容器内的 Claude Code 使用宿主 `/root/claude-config` 配置（只读挂载），CLI 二进制在容器内 |

---

## 二、整体架构图

```
┌───────────────────────────────────────────────────────────────────────┐
│                        宿主机 (Synology NAS DSM)                      │
│                                                                       │
│  /root/.hermes/                                                       │
│    ├─ knowledge/   ← 数据卷(加密), 读写     ←─────┐                  │
│    ├─ projects/    ← 数据卷(加密), 只读     ←──┐  │                  │
│    └─ scripts/     ← 系统分区(/dev/md0), 只读 ←┐ │  │                  │
│                                                                       │
│  /root/claude-config/ ← 系统分区, 只读        ←───────────────┐      │
│  /root/claude-config.json ← 系统分区, 只读    ←─────────────┐ │      │
│                                                                       │
│  /volume1/homes/ygx/  ← 用户 home 目录                               │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
                              ▲  ▲  ▲        ▲  ▲
                              │  │  │        │  │
                     Docker volume 挂载       │  │
                              │  │  │        │  │
┌─────────────────────────────┴──┴──┴────────┴──┴──────────────────────┐
│                    Docker 容器: hermes-webui                          │
│                    主机名: enjoysynology                              │
│                    PID 1: Node.js (Studio Web Server)                │
│                                                                       │
│  ┌─────────────────────────────────────────────────────────────────┐  │
│  │  Hermes Studio (Web UI)                                         │  │
│  │  ┌─────────┐  ┌────────────────────────────────────────────┐   │  │
│  │  │ Vue 前端│  │  Koa 后端 (HTTP API + Socket.IO)            │   │  │
│  │  └────┬────┘  └──────────┬──────────────┬──────────────┬───┘   │  │
│  │       │                  │              │              │       │  │
│  │  会话管理           群聊/工作流    设备管理    Coding Agents  │  │
│  │  hermes-web-ui.db                                          │  │
│  │  ~/.hermes-web-ui/                                         │  │
│  └───────────────┬──────────────────┬───────────────────┬──────┘   │
│                  │ agent-bridge     │ coding-agent      │ MCP      │
│                  │ (IPC Socket)     │ (子进程)          │ (stdio)  │
│  ┌───────────────▼────────┐  ┌──────▼──────────┐  ┌────────────┐  │
│  │  Hermes Agent Worker   │  │  Claude Code    │  │  Studio MCP│  │
│  │  (Python 进程)         │  │  (Node.js CLI)  │  │  (4个子进程)│  │
│  │                        │  │                  │  │  api/browser│  │
│  │  数据目录:              │  │  配置:           │  │  /devices/use│  │
│  │  ~/.hermes/            │  │  /root/claude-*  │  │            │  │
│  │  ├─ config.yaml        │  │  (宿主机只读映射) │  │            │  │
│  │  ├─ state.db           │  │                  │  │            │  │
│  │  ├─ skills/ (63个)     │  │  工作目录:       │  │            │  │
│  │  ├─ memories/          │  │  /opt/data/      │  │            │  │
│  │  ├─ cron/              │  │  (WRITE_SAFE_ROOT)│             │  │
│  │  ├─ knowledge/         │  │                  │  │            │  │
│  │  │   (→/root/.hermes/knowledge)               │  │            │  │
│  │  ├─ projects/          │  │                  │  │            │  │
│  │  │   (→/root/.hermes/projects)                │  │            │  │
│  │  └─ scripts/           │  │                  │  │            │  │
│  │      (→/root/.hermes/scripts)                 │  │            │  │
│  └────────────────────────┘  └──────────────────┘  └────────────┘  │
│                                                                       │
│  共享 venv: /opt/hermes/.venv/                                        │
│  Studio 源码: /app/ (TypeScript 构建产物)                             │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
```

---

## 三、进程层级（实际运行时）

```
PID 1  node dist/server/index.js              ← Studio Web UI 主进程
├─ PID 175  python hermes_bridge.py            ← Agent Bridge 主进程
│   └─ PID 3469  python hermes_bridge.py       ← 某个会话的 Worker 进程
│       ├─ mcp_stdio_watchdog → hermes-studio-mcp.mjs api     ← MCP: API
│       ├─ mcp_stdio_watchdog → hermes-studio-mcp.mjs browser ← MCP: 浏览器
│       ├─ mcp_stdio_watchdog → hermes-studio-mcp.mjs devices ← MCP: 设备
│       ├─ mcp_stdio_watchdog → hermes-studio-mcp.mjs use     ← MCP: USE
│       ├─ python hermes_kernel_runner.py      ← Python 执行内核
│       └─ bash (terminal)                     ← 终端会话
│
├─ PID 523  node hermes-studio-mcp.mjs api     ← (另一组 MCP 进程)
├─ PID 530  node hermes-studio-mcp.mjs browser
├─ PID 537  node hermes-studio-mcp.mjs devices
└─ PID 544  node hermes-studio-mcp.mjs use
```

**关键机制：**
- **Agent Bridge** 是 Studio 和 Hermes Agent 之间的桥梁，通过 IPC Socket 通信
- 每个会话有独立的 Worker 进程（隔离性好）
- MCP 工具（api/browser/devices/use）通过 stdio 方式挂到每个 Worker 上
- Claude Code 由 Studio 直接通过 `coding-agent` 模块以子进程方式启动，不走 Agent Bridge

---

## 四、数据共享关系矩阵

| 数据类型 | 容器内路径 | 宿主机来源 | 是否共享 | 权限 |
|----------|-----------|-----------|---------|------|
| 会话记录 | `/home/agent/.hermes/state.db` | 容器内独立 | ❌ 不共享 | rw |
| 技能 (63个) | `/home/agent/.hermes/skills/` | 容器内独立 | ❌ 不共享 | rw |
| 内置记忆 | `/home/agent/.hermes/memories/` | 容器内独立 | ❌ 不共享 | rw |
| 配置文件 | `/home/agent/.hermes/config.yaml` | 容器内独立 | ❌ 不共享 | rw |
| Cron 任务 | `/home/agent/.hermes/cron/` | 容器内独立 | ❌ 不共享 | rw |
| Gateway 配置 | `/home/agent/.hermes/` 下 | 容器内独立 | ❌ 不共享 | rw |
| **知识库** | `/root/.hermes/knowledge/` | 宿主机数据卷 | ✅ 共享 | **rw** |
| **项目跟踪** | `/root/.hermes/projects/` | 宿主机数据卷 | ✅ 共享 | **ro** |
| **脚本库** | `/root/.hermes/scripts/` | 宿主机系统分区 | ✅ 共享 | **ro** |
| Studio 状态 | `/home/agent/.hermes-web-ui/` | 容器内独立 | ❌ 不共享 | rw |
| Claude 配置 | `/root/claude-config/` | 宿主机系统分区 | ✅ 共享 | **ro** |

> **注意：** AGENTS.md 中写的 `/root/.hermes/` 根目录是容器内的路径，不是宿主机的 `/root/.hermes/`。容器内的 `/root/.hermes/` 只有 3 个子目录是从宿主挂载进来的，其他不存在。

---

## 五、容易混淆的几个点

### 1. "宿主机的 Hermes Agent" 实际上不存在
宿主机（群晖 DSM）上没有安装独立的 `hermes` 命令。所有 Hermes 功能都在 Docker 容器内运行。宿主机上只有 **数据目录**（knowledge/projects/scripts）通过 volume 挂载进容器。

### 2. Studio 管理的两个 Agent 是同容器内的两个 runtime
Studio 不是"连接外部的 Hermes 和 Claude"，而是在自己的容器内：
- **Hermes Agent** → 通过 agent-bridge 拉起 Python runtime
- **Claude Code** → 通过 coding-agent 模块拉起 `claude` CLI 子进程

两个 Agent 共用同一个容器文件系统，但数据目录分开。

### 3. memory/ vs memories/ 是两套体系
- **`memories/`**（`MEMORY.md` / `USER.md`）— Hermes 内置记忆工具，跨会话持久化，存在容器内
- **`memory/YYYY-MM-DD.md`** — AGENTS.md 中定义的人工日志体系，基于文件。当前容器内没有 `memory/` 目录，实际日志记录在 `knowledge/` 或 `projects/` 下（AGENTS.md 与部署存在差异）

### 4. 会话数据有两套 DB
- **`state.db`** — Hermes Agent 自身的会话存储（agent-bridge 管理）
- **`hermes-web-ui.db`** — Studio 的会话存储（含 Hermes / Claude / Ekko 三种 Agent 的会话元数据）

两者通过 session id 关联（如 `mtmqwlbjcf69bz` 同时出现在两个 DB 中）。

---

## 六、Profile 隔离机制

当前使用 `default` profile。Hermes 支持多 profile 隔离：
- 每个 profile 有独立的 config、skills、sessions、memory
- Studio 的 `profiles/` 目录只存 token，真正的 profile 数据在 Hermes 自己的 `~/.hermes/profiles/` 下
- 目前只有 `default` 一个 profile 在用

---

## 七、关键路径速查表

| 用途 | 路径 | 位置 |
|------|------|------|
| Hermes 主目录 | `/home/agent/.hermes/` | 容器内 |
| 知识库（共享） | `/home/agent/.hermes/knowledge/` → `/root/.hermes/knowledge/` | 宿主机数据卷 |
| 项目跟踪（共享） | `/root/.hermes/projects/` | 宿主机数据卷(ro) |
| 脚本库（共享） | `/root/.hermes/scripts/` | 宿主机系统分区(ro) |
| Studio 状态 | `/home/agent/.hermes-web-ui/` | 容器内 |
| Claude 配置（共享） | `/root/claude-config/` | 宿主机系统分区(ro) |
| Python venv | `/opt/hermes/.venv/` | 容器内 |
| Studio 源码 | `/app/` | 容器内 |
| 安全写根目录 | `/opt/data/` | 容器内 |
