#!/bin/bash
# =============================================================================
# volume1-recoverability-diag.sh — /volume1 可恢复性只读评估（hermes 业务恢复后跑）
# 目标：判定 volume1 能否修复+再次投入使用。全程只读，不改任何状态。
# 用法：bash volume1-recoverability-diag.sh   （无参数，纯只读）
# 判读维度：
#   A 盘体健康（SMART）  B 内核 IO 错误证据  C btrfs 文件系统一致性
#   D ro 挂载原因回溯  E 数据可读性抽样  F 剩余数据量与抢救完成度
# =============================================================================
set -u
[ "$(uname -n)" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/volume1-recoverability-$TS.log"
mkdir -p "$LOGDIR" 2>/dev/null
exec > >(tee "$LOG") 2>&1

echo "=============================================================="
echo "/volume1 可恢复性只读评估  $(date)"
echo "=============================================================="

echo "===A 盘体健康（SMART，假设 volume1 = 某块盘，先列出盘映射）==="
echo "--- 卷-盘映射 ---"
ls /dev/md* 2>/dev/null
cat /proc/mdstat 2>/dev/null | head -15
mdadm --detail /dev/md0 2>/dev/null | grep -E "devices|Active|State" | head -5
echo "--- 各盘型号/序列号 ---"
for d in /dev/sd?[a-z]; do
    [ -e "$d" ] || continue
    echo "  $d: $(smartctl -i $d 2>/dev/null | grep -E 'Device Model|Serial Number' | tr '\n' ' ')"
done
echo "--- SMART 健康总览（每盘）---"
for d in /dev/sd?[a-z]; do
    [ -e "$d" ] || continue
    H=$(smartctl -H $d 2>/dev/null | grep -i result)
    echo "  $d: $H"
done

echo
echo "===B 内核 IO 错误证据（volume1 相关，全量 journal 抽样）==="
echo "--- dmesg 里的 btrfs/IO error（最近 200 条中的相关项）---"
dmesg 2>/dev/null | grep -iE "btrfs|I/O error|blk_update|medium error|EXT4-fs error" | tail -30 || echo "  无（或 dmesg 受限）"
echo "--- journalctl btrfs 错误（近 7 天计数）---"
journalctl --since "7 days ago" 2>/dev/null | grep -icE "btrfs.*(error|csum|corrupt)" || echo "  0 / journalctl 不可用"
echo "--- volume1 挂载记录回溯（何时切的 ro）---"
journalctl 2>/dev/null | grep -iE "volume1.*(read-only|ro\b|remount)" | tail -10

echo
echo "===C btrfs 文件系统一致性（只读检查，不写盘）==="
echo "--- 文件系统 UUID/成员 ---"
btrfs filesystem show /volume1 2>/dev/null | head -10
echo "--- 只读 scrub 前的空间统计（不作 scrub，仅 status）---"
btrfs scrub status /volume1 2>/dev/null | head -10 || echo "  无 scrub 历史"
echo "--- volume1 使用量 ---"
df -h /volume1 2>/dev/null
btrfs filesystem usage /volume1 2>/dev/null | head -15

echo
echo "===D ro 挂载参数确认（现在到底怎么挂的）==="
mount | grep volume1
echo "--- /proc/mounts 里的 volume1 条目 ---"
grep volume1 /proc/mounts

echo
echo "===E 数据可读性抽样（ro 盘读 3 个不同区域）==="
for p in "/volume1/hermes-data" "/volume1/docker" "/volume1/photo"; do
    if [ -e "$p" ]; then
        N=$(timeout 20 find "$p" -maxdepth 2 2>/dev/null | wc -l)
        echo "  $p: 可列 $N 项（20s 超时）"
    else
        echo "  $p: 不存在"
    fi
done

echo
echo "===F 剩余数据量（抢救后还剩什么在盘上）==="
echo "--- volume1 顶层目录 ---"
ls /volume1/ 2>/dev/null
echo "--- 大目录体量（du 只读遍历，每目录 30s 超时）---"
for d in /volume1/*/; do
    S=$(timeout 30 du -sh "$d" 2>/dev/null | awk '{print $1}')
    echo "  $d: ${S:-超时/不可读}"
done

echo
echo "===G 评估结论要素采集完成 $(date) ==="
echo "下一步：回传日志给 ECS 小群，出《volume1 可恢复性评估报告》（修 fs vs 换盘重建 vs 退役三选一）。"
exit 0
