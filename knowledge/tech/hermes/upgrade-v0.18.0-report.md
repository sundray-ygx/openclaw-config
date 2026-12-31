# 📊 Hermes Agent 升级报告 v0.16.0 → v0.18.0

---

## 一、升级概览

| 项目 | 状态 |
|------|------|
| **原版本** | v0.16.0 (2026.6.5) |
| **新版本** | **v0.18.0** (2026.7.1) |
| **发布日期** | 2026-07-01 |
| **升级跨度** | 跨越 2 个版本（含 v0.17.0 中间版本） |
| **升级方式** | 原地升级（保留 venv，覆盖代码文件） |
| **升级时间** | 2026-07-03 |
| **回滚备份** | ✅ `hermes-agent-0.16.backup` 完整保留 |

---

## 二、升级过程总结

### 问题诊断
- Tarball 安装是 editable 模式，直接 pip 升级只更新元数据不更新代码
- 软链接曾被错误指向不存在的 v0.18 目录，已修复

### 解决方案
1. 从 PyPI 下载 v0.18.0 sdist 源码包
2. rsync 覆盖代码文件（保留 venv 虚拟环境）
3. 重启 gateway 服务
4. 验证版本和功能

---

## 三、v0.18.0 新特性详解

### 🎯 核心能力增强

| 特性 | 说明 | 版本引入 |
|------|------|----------|
| **🤖 MoA (Mixture of Agents)** | 多代理混合架构，可配置多个模型槽位，通过 `/moa` 命令调用多模型协同推理 | v0.17+ |
| **🧠 自学习系统** | 自动从对话中提取技能和模式，持续改进 Agent 表现 | v0.17+ |
| **🗺️ 记忆图谱 (Memory Graph)** | 星图可视化展示学习到的技能和记忆，支持交互式时间线浏览 | v0.17+ |
| **🚀 Journey 旅程系统** | 终端版星图，可播放动画展示学习轨迹 | v0.17+ |

---

### 🐾 AI 宠物系统 (Petdex)

**功能说明：** 集成 [crafter-station/petdex](https://github.com/crafter-station/petdex) 公共动画宠物画廊

```bash
hermes pets list        # 浏览宠物画廊
hermes pets install     # 安装宠物
hermes pets select      # 设置活动宠物
hermes pets show        # 在终端播放动画
```

**应用场景：**
- ✅ 编码陪伴：宠物会根据 Agent 活动状态产生不同动画反应
- ✅ CLI/TUI/Desktop 全平台显示
- ✅ 提升交互趣味性，缓解长时间编码疲劳

---

### 📁 项目/工作区管理

**功能说明：** 支持创建跨目录/仓库的命名工作空间

```bash
hermes project create    # 创建新项目
hermes project use       # 切换活动项目
hermes project add-folder  # 添加目录到项目
hermes project bind-board  # 绑定 Kanban 看板
```

**应用场景：**
- ✅ **多仓库项目**：如前端+后端+文档三个仓库，统一为一个"项目"
- ✅ **任务上下文隔离**：每个项目有独立的工作树和分支约定
- ✅ **看板集成**：项目绑定 Kanban 后自动同步任务状态

---

### 🖥️ 桌面应用 & API 服务

| 功能 | 说明 |
|------|------|
| **Desktop App** | Electron 桌面客户端，完整图形界面 |
| **Serve API** | JSON-RPC/WebSocket 网关，默认端口 9119 |
| **Web Dashboard** | Web 管理仪表盘，配置管理、会话查看 |

**应用场景：**
- ✅ 远程访问：通过 `hermes serve` 暴露 API，远程连接 Hermes
- ✅ 图形化操作：偏好 GUI 的用户可使用桌面应用
- ✅ 团队协作：Dashboard 支持多人查看和管理

---

### 📊 可观测性与安全

#### 🔍 Insights - 智能洞察
```bash
hermes insights --days 30
```
- Token 使用量统计与成本分析
- 工具调用模式分析
- 平台活跃度趋势（CLI/Telegram/Discord 等）

#### 🔒 Security Audit - 供应链安全
```bash
hermes security audit
```
- 基于 OSV.dev 的漏洞扫描
- 覆盖：venv PyPI 包、插件依赖、MCP 服务器
- 及时发现和预警供应链漏洞

---

### 🔌 MCP 协议增强

**新增功能：**
- ✅ **MCP Catalog**：官方 MCP 服务器画廊，一键安装
- ✅ **双向 MCP**：Hermes 既可以作为 MCP 客户端，也可以作为 MCP 服务器暴露对话能力
- ✅ **OAuth 支持**：支持需要认证的 MCP 服务器

**应用场景：**
- 与其他 Agent 系统互操作（Claude Desktop、Cursor 等）
- 企业内部系统集成
- 标准化工具生态

---

### 🖱️ Computer Use 增强

**功能说明：** 计算机控制能力增强，支持 GUI 自动化

```bash
hermes computer-use install    # 安装 cua-driver
hermes computer-use doctor     # 健康检查
```

**支持平台：** macOS、Windows、Linux

**应用场景：**
- 自动化测试
- 重复性 GUI 操作
- 跨应用工作流自动化

---

## 四、其他改进

| 改进项 | 说明 |
|--------|------|
| **性能优化** | FastAPI 0.133 → 0.139，Starlette 1.0 → 1.3，Uvicorn 0.41 → 0.49 |
| **配置迁移** | 自动检测和迁移旧版本配置格式 |
| **TUI 增强** | 新增 `/journey` 命令星图覆盖层 |
| **Cron 稳定** | 任务调度可靠性提升 |

---

## 五、升级执行总结

### ✅ 已完成
1. **版本升级**：v0.16.0 → v0.18.0 代码完整覆盖
2. **依赖更新**：相关 Python 包同步升级
3. **服务验证**：Gateway 正常运行，飞书通信无中断
4. **命令验证**：`hermes --version` 显示正确版本
5. **备份保留**：原版本完整备份，随时可回滚

### ⚠️ 注意事项
1. **目录名保持**：安装目录仍为 `hermes-agent-0.16`（为避免破坏软链接，原地升级）
2. **Python 兼容**：v0.18.0 要求 Python >=3.11，当前 3.11.15 符合要求
3. **配置迁移**：如遇配置警告，运行 `hermes config migrate`

---

## 六、推荐探索路径

```
第 1 天：hermes pets list → 安装一个宠物，体验互动
第 2 天：hermes insights → 查看历史使用统计和成本
第 3 天：hermes journey → 查看记忆图谱可视化
第 1 周：hermes project create → 为当前工作创建项目
第 2 周：hermes moa configure → 配置多代理混合推理
```

---

## 七、回滚方案

如遇严重问题，可执行以下回滚：

```bash
# 停止 gateway
hermes gateway stop

# 恢复代码
mv /usr/local/lib/hermes-agent-0.16 /usr/local/lib/hermes-agent-0.18-broken
mv /usr/local/lib/hermes-agent-0.16.backup /usr/local/lib/hermes-agent-0.16

# 重启服务
hermes gateway start
```

---

**升级状态：** ✅ **成功完成**
**文档归档：** `knowledge/tech/hermes/upgrade-v0.18.0-report.md`
