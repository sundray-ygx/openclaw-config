# OpenHuman Windows 桌面版安装指南

> 版本：v0.54.0（2026-05-19） | 更新日期：2026-05-25

## 一、系统要求

| 项目 | 要求 | 说明 |
|------|------|------|
| 系统 | Windows 10 x64 | 不支持 32 位 |
| 内存 | 最低 4GB，建议 16GB（大数据量场景） | 日常 4GB 足够 |
| 磁盘 | ~200MB 安装包 + workspace 数据 | workspace 随使用增长 |
| 网络 | 需访问 api.tinyhumans.ai | 国内可能需要梯子 |

## 二、安装方式

### 方式 A：PowerShell 一键安装（推荐）

1. 右键「开始」菜单 → **Windows PowerShell（管理员）**

2. 运行：

```powershell
irm https://raw.githubusercontent.com/tinyhumansai/openhuman/main/scripts/install.ps1 | iex
```

3. 脚本自动完成：检测架构 → 下载 MSI（~189MB）→ 验证 SHA256 → UAC 提权 → 安装

4. 从 **开始菜单** 搜索 OpenHuman 启动

> 若 PowerShell 提示执行策略限制，先运行：
> ```powershell
> Set-ExecutionPolicy RemoteSigned -Scope CurrentUser
> ```

### 方式 B：手动下载安装

1. 打开 https://github.com/tinyhumansai/openhuman/releases/latest

2. 下载任一：
   - `OpenHuman_0.54.0_x64_en-US.msi`（189MB）— 推荐
   - `OpenHuman_0.54.0_x64-setup.exe`（139MB）

3. 双击安装

4. 默认路径：`C:\Program Files\OpenHuman\OpenHuman.exe`

## 三、首次启动配置

### 第 1 步：登录

- 首屏 "Sign in! Let's Cook"
- 支持社交账号登录（Google 等）
- 登录仅创建 OpenHuman 账户，不自动获取数据

### 第 2 步：连接数据源（可选，分步来）

- 建议先连 **Gmail** + **Calendar**，最实用
- 每个连接需单独 OAuth 授权
- 连接后 auto-fetch 每 20 分钟自动拉取数据到本地 Memory Tree

### 第 3 步：试玩

等 Gmail 同步完成（首次约 20 分钟），试试：

- "过去 12 小时有什么重要的事？"
- "我今天有什么待办？"
- "总结下这周的关键决策"

## 四、费用说明

| 模式 | 说明 |
|------|------|
| 免费使用 | 开源软件本身免费，登录即用 |
| 托管服务 | 默认用 OpenHuman 后端做模型路由/搜索/OAuth 代理，LLM 调用产生 token 费用 |
| 自带模型 | 设置里可切换自带 API Key（OpenAI/Anthropic）或本地 Ollama |
| 核心功能 | Memory Tree、Obsidian Wiki、本地数据存储完全免费 |

## 五、注意事项

1. **网络**：后端 `api.tinyhumans.ai` 在美国，国内直连有延迟，建议开梯子
2. **Windows Defender**：首次安装可能触发 SmartScreen 拦截，点"仍要运行"
3. **权限**：首次启动弹出辅助功能、麦克风等权限请求，按需授权
4. **数据位置**：workspace 默认 `%USERPROFILE%\.openhuman\`（SQLite + Obsidian Wiki）
5. **卸载**：Settings → Apps → Installed apps → OpenHuman

## 六、OpenHuman 是什么

开源个人 AI 超级助手（27k+ ⭐，GPL-3.0），核心特性：

- **Memory Tree + Obsidian Wiki**：本地 SQLite 知识库，自动压缩索引所有数据
- **118+ 第三方集成**：Gmail/Notion/GitHub/Slack/Calendar 等，一键 OAuth
- **Auto-fetch**：每 20 分钟自动拉取所有连接账号最新数据
- **TokenJuice 压缩**：自动压缩 token，降低成本最高 80%
- **Model Routing**：自动路由到合适的 LLM

GitHub：https://github.com/tinyhumansai/openhuman
官网：https://tinyhumans.ai/openhuman
文档：https://tinyhumans.gitbook.io/openhuman/

## 七、后续：NAS Docker 部署评估

当前 NAS（DS220+，2核/5.6G RAM）资源紧张，暂不部署 headless core。桌面端体验后，若确认价值再评估 NAS 部署 + 与 Hermes 融合方案。

Docker 镜像：`ghcr.io/tinyhumansai/openhuman-core:latest`
详见 NAS 部署评估报告（知识库 tech/openhuman/）。
