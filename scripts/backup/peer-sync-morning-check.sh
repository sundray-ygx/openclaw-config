#!/bin/bash
# 一次性晨检：方案A peer-sync 首夜（2026-12-31 04:40）结果 → 飞书卡片，发完自清理
# 依据: knowledge/tech/infrastructure/2026-12-30-对等同步方案A-ECS部署可行性评估.md §9
LOG=/var/log/hermes-peer-sync.log
MARK=/var/log/.peer-sync-morning-check-done
[ -f "$MARK" ] && exit 0

if tail -30 "$LOG" 2>/dev/null | grep -q 'push 完成'; then
    LAST=$(grep 'push 完成' "$LOG" | tail -1)
    /root/.hermes/scripts/alert.sh green "[ECS] peer-sync 首夜成功" "**04:40 cron 正常**\n$LAST"
    RC=0
else
    TAIL=$(tail -15 "$LOG" 2>/dev/null || echo "(日志为空)")
    /root/.hermes/scripts/alert.sh error "[ECS] peer-sync 首夜异常" "**04:40 未见成功 push，需人工核查**\n日志尾部:\n\`\`\`\n$TAIL\n\`\`\`"
    RC=1
fi

touch "$MARK"
# 自清理（脚本与 cron 条目，一次性任务不留残余）
rm -f /etc/cron.d/peer-sync-morning-check "$0"
exit $RC
