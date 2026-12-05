#!/bin/bash
# =============================================================================
# nas-rescue-hermes-data.sh — 阶段C-4：volume1/hermes-data 独份数据补拷
# ------------------------------------------------------------------
# 背景：主批+extra 拷了 backups/state-db-backups，但 knowledge(683M)/
#       projects(862M)/notion-mirror(4.3G)/memory(27M)/studio-data(21M)/
#       cron-live(2.9M)/scripts(2.4M) 只存在于 volume1 本体（坏盘）。
#       2026-12-05 14:05 审计确认，Boss 批准 D1 补拷。
# 设计：沿用主批全部守卫；secrets 目录只记录文件名清单（不拷内容）。
# 用法：
#   bash nas-rescue-hermes-data.sh              # DRY-RUN（默认，不写盘）
#   bash nas-rescue-hermes-data.sh --execute    # 真拷（120MB/s 限速）
# =============================================================================
set -u

HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)，拒绝执行"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root（sudo -i）"; exit 1; }

EXEC=0
case "${1:-}" in --execute) EXEC=1 ;; "") ;; *) echo "[WARN] 未知参数忽略: $1" ;; esac

SRC=/volume1/hermes-data
DST=${DST:-/volume2/RESCUE_FROM_VOL1/data/hermes-data}
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/hermes-data-$TS.log"
mkdir -p "$LOGDIR" "$DST" 2>/dev/null
exec > >(tee "$LOG") 2>&1

avail_gi(){ awk -v k="$(df -k /volume2 | awk 'NR==2{print $4}')" 'BEGIN{printf "%.2f", k/1048576}'; }
unc_count(){ dmesg 2>/dev/null | grep -cE 'UNC|critical medium error|blk_update_request: I/O error' || true; }
# 守卫：volume1 btrfs 已挂载；健康基线（先取 fstype 再打横幅——v2 修 unbound 顺序 bug）
S_FSTYPE=$(awk '$2=="/volume1"{print $3; exit}' /proc/mounts)
[ "${S_FSTYPE:-}" = "btrfs" ] || { echo "[ABORT] /volume1 非 btrfs 或未挂载（fstype=${S_FSTYPE:-未取到}）"; exit 1; }
UNC_BASE=$(unc_count)
echo "=============================================================="
echo "NAS RESCUE C-4 hermes-data 补拷  $(date)"
echo "模式     : $( [ $EXEC -eq 1 ] && echo '*** 真拷贝 ***' || echo 'DRY-RUN（不写盘）' )"
echo "源       : $SRC [$S_FSTYPE]"
echo "目标     : $DST"
echo "限速     : 120 MB/s"
echo "日志     : $LOG"
echo "健康基线 : dmesg UNC/IO = $UNC_BASE | 可用 $(avail_gi) GiB"
echo "=============================================================="

RSYNC_BASE=(-aHAX --numeric-ids --partial --timeout=300 --info=progress2
            --human-readable --stats --exclude='@eaDir' --exclude='#recycle'
            --exclude='@tmp' --bwlimit=120M)

OK=0; FAILN=0; SKIP=0; FAILED=()

copy_one(){
    local tag="$1" src="$2" dst="$3"
    echo
    echo "---- [$tag] $src -> $dst ----"
    if [ ! -e "$src" ]; then echo "  [SKIP] 源不存在"; SKIP=$((SKIP+1)); return 0; fi
    local b; b=$(unc_count)
    if [ $EXEC -eq 0 ]; then
        echo "  [DRY-RUN] rsync ... \"$src/\" \"$dst/\""
        echo "    实占: $(du -sh "$src" 2>/dev/null | awk '{print $1}')  逻辑: $(du -sh --apparent-size "$src" 2>/dev/null | awk '{print $1}')"
        return 0
    fi
    mkdir -p "$(dirname "$dst")" 2>/dev/null
    rsync "${RSYNC_BASE[@]}" "$src/" "$dst/"
    local rc=$?
    case $rc in
        0|24) echo "  [OK] rc=$rc"; OK=$((OK+1)) ;;
        23)   echo "  [PARTIAL] rc=23"; FAILN=$((FAILN+1)); FAILED+=("$tag") ;;
        *)    echo "  [ERROR] rc=$rc"; FAILN=$((FAILN+1)); FAILED+=("$tag") ;;
    esac
    local a; a=$(unc_count); local d=$((a-b))
    [ "$d" -gt 0 ] && echo "  [健康告警] 新增 UNC/IO $d 条" || echo "  [健康] 零新增坏道错误"
    echo "  [df] 可用 $(avail_gi) GiB"
}

# ---- secrets 特殊处理：只记文件名清单，绝不拷内容 ----
echo
echo "---- [H6-secrets清单] 只记录文件名（脱敏），不拷内容 ----"
if [ -d "$SRC/secrets" ]; then
    ls -la "$SRC/secrets" | sed 's/ [0-9]* [A-Z][a-z][a-z] .* [0-9][0-9]:[0-9][0-9] / [元数据略] /' 
    echo "  [注] secrets 内容不拷贝不外传；volume1 ro 保留原件。若需迁移走 Bitwarden 流程。"
else
    echo "  [SKIP] $SRC/secrets 不存在"
fi

# ---- 作业队列（按价值排序）----
copy_one "H1-knowledge"        "$SRC/knowledge"     "$DST/knowledge"
copy_one "H2-projects"         "$SRC/projects"      "$DST/projects"
copy_one "H3-notion-mirror"    "$SRC/notion-mirror" "$DST/notion-mirror"
copy_one "H4-memory"           "$SRC/memory"        "$DST/memory"
copy_one "H5a-studio-data"     "$SRC/studio-data"   "$DST/studio-data"
copy_one "H5b-cron-live"       "$SRC/cron-live"     "$DST/cron-live"
copy_one "H5c-scripts"         "$SRC/scripts"       "$DST/scripts"

echo
echo "=============================================================="
echo "补拷结果: 成功=$OK 失败=$FAILN 跳过=$SKIP"
[ ${#FAILED[@]} -gt 0 ] && printf "  失败: %s\n" "${FAILED[*]}"
echo "  最终可用: $(avail_gi) GiB"
echo "=============================================================="

if [ $EXEC -eq 0 ]; then
    echo ">>> DRY-RUN 完成，未写数据。确认后： bash $0 --execute"
    exit 0
fi

echo
echo "完成时间：$(date)"
echo "日志：$LOG"
