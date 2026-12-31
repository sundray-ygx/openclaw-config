# 容器会话迁移导出清单

> 导出时间: 20260904-203703
> 来源: Studio 容器 Hermes Agent (v0.21.0)
> 数量: 3 个会话, 54 个技能

## 会话列表

| ID | 标题 | 模型 | 消息数 | 文件 |
|----|------|------|--------|------|
| mtmqwlbjcf69 | 当前使用的hermes agent跟宿主机使用的hermes | doubao-seed-2-0-pro-260215 | 118 | mtmqwlbjcf69_当前使用的hermes_agent跟宿主机使用的hermes….json |
| mtmn18j4asz9 | 搜索历史会话或技能，查找NAS巡检相关的会话或技能，需要针对 | doubao-seed-2-0-pro-260215 | 60 | mtmn18j4asz9_搜索历史会话或技能，查找NAS巡检相关的会话或技能，需要针对当前的NAS系统上业务运行情况做一次….json |
| 96948c77-ac3 | 查看当前工作任务 | doubao-seed-2-0-pro-260215 | 4 | 96948c77-ac3_查看当前工作任务.json |

## 迁移方式

### 方式一：整体导入（简单粗暴）
直接用 state.db 替换宿主的 state.db
⚠️ 会覆盖宿主所有会话，谨慎使用

### 方式二：按需手动迁移（推荐）
1. 在宿主 hermes 中新建对应会话
2. 从 JSON 文件中复制关键内容
3. 重要的会话才迁，不重要的丢了也无所谓

### 方式三：用 hermes 命令导入（如有 import 功能）
查看 hermes session --help 看有没有 import 子命令

## 文件说明

- `state.db` / `state.db-wal` / `state.db-shm` — 完整 SQLite 数据库
- `*.json` — 单个会话的可读导出（预览用）
- `skills-list.json` — 技能列表（名称 + 描述）
