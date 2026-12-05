#!/bin/bash
# =============================================================================
# nas-rescue-postcheck.sh — 腾空间后只读诊断 + 强制事务提交
# -----------------------------------------------------------------------------
# 目的：删回收站/快照后 df 未如预期上涨，判断是「btrfs 延迟回收」还是「块被别处引用」
# 性质：只读为主；仅执行 sync / btrfs filesystem sync（非破坏性，仅刷盘提交事务）
# 不做：不删除、不改快照、不 balance、不碰 /volume1
# 用法：bash nas-rescue-postcheck.sh
# =============================================================================
set -u

HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)"; exit 1; }

VOL=/volume2
FSTYPE=$(awk '$2=="/volume2"{print $3; exit}' /proc/mounts)
[ "$FSTYPE" = "btrfs" ] || { echo "[ABORT] $VOL 不是 btrfs($FSTYPE)"; exit 1; }

show_df() {
    df -k "$VOL" | awk 'NR==1{print "  "$0} NR==2{printf "  %s  used=%s avail_kb=%s  avail=%.2f GiB\n",$6,$3,$4,$4/1048576}'
}

echo "=============================================================="
echo "NAS RESCUE 腾空间后诊断  $(date)"
echo "=============================================================="

echo
echo "--- 1. 当前 df ---"
show_df

echo
echo "--- 2. btrfs 空间账（关键：unallocated 与 free_estimated 是否远大于 df avail）---"
btrfs filesystem usage "$VOL" 2>&1 | head -25
echo
echo "  [解读] 若 'Free (estimated)' 远大于 df avail → 延迟回收，sync 后会补回"
echo "  [解读] 若两者接近 → 块确实还被别处引用（另有快照/子卷）"

echo
echo "--- 3. 剩余快照子卷（若为 0，说明 10-30 那批已全删）---"
n=$(btrfs subvolume list "$VOL" 2>/dev/null | grep -c '@sharesnap' || true)
echo "  @sharesnap 子卷数量: $n"
btrfs subvolume list "$VOL" 2>/dev/null | grep '@sharesnap' | sed 's/^/    /' || echo "    (无)"

echo
echo "--- 4. 回收站目录现状（应为空/仅剩少量）---"
for d in "/volume2/百度云/#recycle" "/volume2/media/#recycle"; do
    if [ -d "$d" ]; then
        echo "  [$d]"
        du -sh "$d" 2>/dev/null | sed 's/^/    /'
        cnt=$(ls -A "$d" 2>/dev/null | wc -l)
        echo "    顶层剩余条目: $cnt"
    else
        echo "  [$d] 不存在"
    fi
done

echo
echo "--- 5. 强制事务提交（非破坏性，仅刷盘）---"
sync
btrfs filesystem sync "$VOL" 2>&1 | sed 's/^/  /'
echo "  sync 完成"
sleep 5
show_df

echo
echo "--- 6. 等 20 秒复查（btrfs 异步回收常需时间）---"
sleep 20
show_df

echo
echo "=============================================================="
echo "诊断完成。把上面 1/2/3/5/6 段发回。"
echo "=============================================================="
