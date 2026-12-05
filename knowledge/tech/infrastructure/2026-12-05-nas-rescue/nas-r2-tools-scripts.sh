#!/bin/bash
# =============================================================================
# nas-r2-tools-scripts.sh — R2' 前置：补拷 tools+scripts 到 volume2（六链全切的依赖）
# 只读 volume1 + 写 volume2 新目录，不动现有软链，不碰 gateway。
# 用法：
#   bash nas-r2-tools-scripts.sh              # DRY-RUN
#   bash nas-r2-tools-scripts.sh --execute    # 真拷（tools 1.4G + scripts 2.4M）
# =============================================================================
set -u

HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

EXEC=0
case "${1:-}" in --execute) EXEC=1 ;; "") ;; *) echo "[WARN] 忽略参数 $1" ;; esac

SRC=/volume1/hermes-data
DST=${DST:-/volume2/RESCUE_FROM_VOL1/data/hermes-data}
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/r2-pre-tools-scripts-$TS.log"
mkdir -p "$LOGDIR" 2>/dev/null
exec > >(tee "$LOG") 2>&1

# 守卫与函数（定义先于引用——C-4 v2 教训）
S_FSTYPE=$(awk '$2=="/volume1"{print $3; exit}' /proc/mounts)
[ "${S_FSTYPE:-}" = "btrfs" ] || { echo "[ABORT] /volume1 非 btrfs"; exit 1; }
avail_gi(){ awk -v k="$(df -k /volume2 | awk 'NR==2{print $4}')" 'BEGIN{printf "%.2f", k/1048576}'; }
unc_count(){ dmesg 2>/dev/null | grep -cE 'UNC|critical medium error|blk_update_request: I/O error' || true; }
UNC_BASE=$(unc_count)

echo "=============================================================="
echo "R2' 前置补拷 tools+scripts  $(date)"
echo "模式: $( [ $EXEC -eq 1 ] && echo '*** 真拷 ***' || echo 'DRY-RUN' )"
echo "目标: $DST"
echo "基线: UNC=$UNC_BASE 可用 $(avail_gi) GiB"
echo "=============================================================="

RSYNC_BASE=(-aHAX --numeric-ids --partial --timeout=300 --info=progress2
            --human-readable --stats --exclude='@eaDir' --exclude='#recycle'
            --exclude='@tmp' --bwlimit=120M)

OK=0; FAILN=0
copy_one(){
    local tag="$1" src="$2" dst="$3"
    echo "---- [$tag] $src -> $dst ----"
    [ -e "$src" ] || { echo "  [SKIP] 源不存在"; return 0; }
    local b; b=$(unc_count)
    if [ $EXEC -eq 0 ]; then
        echo "  [DRY-RUN] 实占 $(du -sh "$src" 2>/dev/null | awk '{print $1}') / 逻辑 $(du -sh --apparent-size "$src" 2>/dev/null | awk '{print $1}')"
        return 0
    fi
    mkdir -p "$(dirname "$dst")" 2>/dev/null
    rsync "${RSYNC_BASE[@]}" "$src/" "$dst/"
    local rc=$?
    case $rc in
        0|24) echo "  [OK] rc=$rc"; OK=$((OK+1)) ;;
        *) echo "  [ERROR] rc=$rc"; FAILN=$((FAILN+1)) ;;
    esac
    local a; a=$(unc_count); [ $((a-b)) -gt 0 ] && echo "  [健康告警] 新增 $((a-b)) 条" || echo "  [健康] 零新增"
    echo "  [df] $(avail_gi) GiB"
}

copy_one "T1-tools"   "$SRC/tools"   "$DST/tools"
copy_one "T2-scripts" "$SRC/scripts" "$DST/scripts"

echo "=============================================================="
echo "结果: 成功=$OK 失败=$FAILN   可用: $(avail_gi) GiB"
echo "=============================================================="
[ $EXEC -eq 0 ] && echo ">>> DRY-RUN 完成。确认后: bash $0 --execute"
exit $FAILN
