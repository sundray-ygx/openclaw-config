# 2026-05-07 阿里云备份同步方案实施

## 背景
阿里云服务器（47.119.177.194）OpenClaw 实例仍在运行，每天凌晨 2:00 通过 WebDAV 推送备份到 NAS `/volume1/aliyun_backup/server-backup/YYYYMMDD/`。需要将增量数据同步到 Hermes，保持一致性。

## 评估结论
- 阿里云备份包含 6 类数据，其中仅 `knowledge/` 和 `memory/` 需要增量同步
- 核心配置（SOUL.md, AGENTS.md, IDENTITY.md）绝不覆盖 — Hermes 版本是融合后的权威版
- 脚本不同步 — Hermes 版本已更新（V10 > V9）
- 阿里云 memory 日志在 04-22 后停止更新，说明活跃度已很低

## 实施内容
1. **同步脚本**: `/root/.hermes/scripts/backup/sync-aliyun-backup.sh`
   - 只增量追加 Hermes 中不存在的文件
   - 已存在文件有差异时只记录不覆盖
   - 进程锁防止并发、幂等性保证（记录已处理日期）

2. **首次执行结果**: 
   - 新增 19 个文件（knowledge 工作文档、技术笔记）
   - 33 个文件有差异（memory 日志，保留 Hermes 版本）
   - 134 个文件相同跳过

3. **定时任务**: `/etc/cron.d/sync-aliyun-backup` — 每天 03:00 执行
4. **同步日志**: `/root/.hermes/memory/sync-aliyun-backup.log`
5. **状态文件**: `/root/.hermes/memory/.sync-aliyun-last`

## 文件变更
- 新增: `/root/.hermes/scripts/backup/sync-aliyun-backup.sh`
- 新增: `/etc/cron.d/sync-aliyun-backup`
- 新增: `/root/.hermes/memory/sync-aliyun-backup.log`
- 新增: `/root/.hermes/memory/.sync-aliyun-last`
- 新增: 19 个 knowledge 文件（从阿里云备份同步）
