# CC Remote Manager - 伪终端管理控制端

一个基于 Node.js 的远程终端管理系统，通过 WebSocket 实时推送终端输出，提供 Web UI 进行会话管理。

## 功能特性

- **PTY 会话管理**：创建、切换、终止伪终端会话
- **实时输出推送**：通过 WebSocket 实时推送终端输出
- **日志记录**：自动记录终端快照到日志文件
- **429 限流恢复**：自动检测并恢复 API 限流状态

## 技术栈

- **后端**：Node.js + Express + node-pty + WebSocket
- **前端**：原生 HTML/CSS/JS + xterm.js
- **终端**：NMC Power Shell (PowerShell with nmc-shell.ps1)

## 快速开始

### 安装依赖

```bash
npm install
```

### 启动服务

```bash
bash deploy.sh
```

服务将在 `http://localhost:3344` 启动。

### 访问 Web UI

```
http://localhost:3344/index.html
```

## 项目结构

```
cc_remote_ctrl/
├── server.js          # 主服务文件
├── public/
│   └── index.html     # 前端页面
├── deploy.sh          # 部署脚本
├── config.json        # 配置文件
├── CLAUDE.md          # Claude Code 规则
└── logs/              # 日志目录
```

## API 接口

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/sessions` | 创建会话 |
| GET | `/api/sessions` | 列出所有会话 |
| GET | `/api/sessions/:id` | 获取会话详情 |
| GET | `/api/sessions/:id/output` | 获取输出历史 |
| POST | `/api/sessions/:id/input` | 发送输入 |
| DELETE | `/api/sessions/:id` | 终止会话 |
| GET | `/api/settings` | 获取设置 |
| POST | `/api/settings` | 更新设置 |

## WebSocket 消息

### 客户端发送

| 类型 | 说明 |
|------|------|
| `subscribe` | 订阅会话输出 |
| `unsubscribe` | 取消订阅 |
| `input` | 发送输入 |
| `resize` | 调整终端大小 |
| `snapshot_response` | 返回屏幕快照 |

### 服务端推送

| 类型 | 说明 |
|------|------|
| `output` | 终端输出 |
| `status_change` | 状态变化 |
| `snapshot_request` | 请求屏幕快照 |

## 部署规则

详见 [CLAUDE.md](./CLAUDE.md)：
1. 编译和部署必须使用 `deploy.sh`
2. 每次修改完代码，都要执行 `deploy.sh`

## 版本

- v1.0 - 初始版本
