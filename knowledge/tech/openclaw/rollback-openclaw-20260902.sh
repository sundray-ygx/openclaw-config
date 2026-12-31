#!/bin/bash
# OpenClaw 回滚脚本：从 2026.8.1 回滚到 2026.7.1-2
# 日期：2026-09-02
# 用法：bash rollback-openclaw-20260902.sh

set -e

BACKUP_DIR="/root/openclaw-backups"
TARGET_VERSION="2026.7.1-2"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BROKEN_DIR="$HOME/.openclaw.broken-$TIMESTAMP"

echo "=========================================="
echo " OpenClaw 回滚脚本"
echo " 从 2026.8.x → $TARGET_VERSION"
echo "=========================================="
echo ""

# ========== 阶段 0：前置检查 ==========
echo "【阶段 0/6】前置检查..."

# 检查备份文件
BACKUP_FILE=$(ls -t $BACKUP_DIR/openclaw-20260901_*.tar.gz 2>/dev/null | head -1)
if [ -z "$BACKUP_FILE" ]; then
    echo "❌ 未找到 20260901 的备份文件！"
    ls -la $BACKUP_DIR/
    exit 1
fi
echo "✅ 找到备份文件: $BACKUP_FILE"

# 验证 tar 包完整性
if ! tar -tzf "$BACKUP_FILE" > /dev/null 2>&1; then
    echo "❌ 备份文件损坏，无法读取！"
    exit 1
fi
echo "✅ 备份文件完整性验证通过"

# 检查当前版本
CURRENT_VER=$(openclaw --version 2>/dev/null || echo "unknown")
echo "📌 当前版本: $CURRENT_VER"

# 确认 Node 版本
NODE_VER=$(node --version)
echo "📌 Node.js 版本: $NODE_VER"

echo ""
read -p "⚠️  确认开始回滚？升级后新会话将丢失。(y/N) " -n 1 -r
echo
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "已取消。"
    exit 0
fi
echo ""

# ========== 阶段 1：停止服务 ==========
echo "【阶段 1/6】停止 Gateway 服务..."
systemctl --user stop openclaw-gateway
sleep 2

# 确认已停止
if systemctl --user is-active --quiet openclaw-gateway; then
    echo "❌ Gateway 仍在运行，强制停止..."
    systemctl --user kill -s SIGKILL openclaw-gateway
    sleep 2
fi
echo "✅ Gateway 已停止"

# 保存故障日志
echo "📝 保存故障现场日志..."
journalctl --user -u openclaw-gateway --since "2026-09-01" > "$BACKUP_DIR/gateway-error-$TIMESTAMP.log" 2>/dev/null || true
cp ~/.openclaw/openclaw.json "$BACKUP_DIR/openclaw.json.broken-$TIMESTAMP" 2>/dev/null || true
echo "✅ 故障日志已保存到 $BACKUP_DIR/"

echo ""

# ========== 阶段 2：重命名当前目录 ==========
echo "【阶段 2/6】重命名当前 .openclaw 目录..."
mv ~/.openclaw "$BROKEN_DIR"
echo "✅ 已重命名为: $BROKEN_DIR"
echo "   (回滚成功后可删除，失败可恢复)"
echo ""

# ========== 阶段 3：从备份恢复 ==========
echo "【阶段 3/6】从备份恢复 .openclaw 目录..."
tar -xzf "$BACKUP_FILE" -C ~/
echo "✅ 备份恢复完成"

# 验证
if [ ! -f ~/.openclaw/openclaw.json ]; then
    echo "❌ 恢复失败，openclaw.json 不存在！"
    echo "正在回退操作..."
    rm -rf ~/.openclaw
    mv "$BROKEN_DIR" ~/.openclaw
    exit 1
fi
echo "✅ 配置文件验证通过"
echo ""

# ========== 阶段 4：安装旧版本 ==========
echo "【阶段 4/6】安装 OpenClaw $TARGET_VERSION ..."
echo "   (内存受限环境，可能需要 3-8 分钟)"

npm cache clean --force 2>/dev/null || true

if ! NODE_OPTIONS="--max-old-space-size=1024" npm install -g openclaw@$TARGET_VERSION; then
    echo ""
    echo "⚠️  指定版本安装失败，尝试 2026.7.x 最新版本..."
    echo "   正在查询可用版本..."
    
    # 查询 7 月可用版本
    AVAILABLE=$(npm view openclaw versions --json 2>/dev/null | grep "2026.7" | tail -1 | tr -d '", ')
    if [ -n "$AVAILABLE" ]; then
        echo "   尝试版本: $AVAILABLE"
        NODE_OPTIONS="--max-old-space-size=1024" npm install -g openclaw@$AVAILABLE
        TARGET_VERSION=$AVAILABLE
    else
        echo "❌ 无法找到 2026.7.x 版本，请手动检查 npm 仓库"
        echo "正在回退操作..."
        rm -rf ~/.openclaw
        mv "$BROKEN_DIR" ~/.openclaw
        exit 1
    fi
fi

# 验证版本
NEW_VER=$(openclaw --version 2>/dev/null || echo "unknown")
echo "✅ 安装完成，当前版本: $NEW_VER"
echo ""

# ========== 阶段 5：启动服务 ==========
echo "【阶段 5/6】启动 Gateway 服务..."
systemctl --user start openclaw-gateway
sleep 5

# 检查状态
if systemctl --user is-active --quiet openclaw-gateway; then
    echo "✅ Gateway 启动成功"
else
    echo "❌ Gateway 启动失败！"
    echo "   查看错误日志："
    systemctl --user status openclaw-gateway --no-pager -l
    echo ""
    echo "   如无法解决，可手动回退："
    echo "   systemctl --user stop openclaw-gateway"
    echo "   rm -rf ~/.openclaw"
    echo "   mv $BROKEN_DIR ~/.openclaw"
    echo "   npm install -g openclaw@$CURRENT_VER"
    echo "   systemctl --user start openclaw-gateway"
    exit 1
fi

echo ""

# ========== 阶段 6：功能验证 ==========
echo "【阶段 6/6】功能验证..."
echo ""

echo "  1. 版本号:      $(openclaw --version)"
echo "  2. 服务状态:    $(systemctl --user is-active openclaw-gateway)"
echo "  3. 插件列表:"
openclaw plugins list 2>/dev/null | sed 's/^/     /' || echo "     (无法获取)"
echo "  4. Cron 任务:"
openclaw cron list 2>/dev/null | head -5 | sed 's/^/     /' || echo "     (无法获取)"

echo ""
echo "=========================================="
echo " 🎉 回滚完成！"
echo "=========================================="
echo ""
echo "  回滚前版本: $CURRENT_VER"
echo "  回滚后版本: $NEW_VER"
echo "  故障目录:   $BROKEN_DIR"
echo "  故障日志:   $BACKUP_DIR/gateway-error-$TIMESTAMP.log"
echo ""
echo "  ⚠️  请手动验证："
echo "     1. 飞书发消息测试机器人回复"
echo "     2. TUI 连接正常"
echo "     3. 历史会话可读"
echo ""
echo "  确认没问题后，3 天后可删除故障目录："
echo "  rm -rf $BROKEN_DIR"
echo ""

# 记录日志
echo "$(date '+%Y-%m-%d %H:%M:%S') - 回滚完成: $CURRENT_VER → $NEW_VER" >> "$BACKUP_DIR/rollback.log"
