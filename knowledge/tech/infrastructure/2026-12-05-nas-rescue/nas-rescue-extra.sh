#!/bin/bash
# =============================================================================
# nas-rescue-extra.sh — 阶段C-3：D 级"独一份"数据补拷（约 31G）
# -----------------------------------------------------------------------------
# 背景：主批 189G（照片全家+P1）跑完后，仍有 7 项"独一份"数据未救。
#       其中最关键是 images/vaultwarden.tar（204M，Vaultwarden 密码库唯一备份）。
# 设计：与 nas-rescue-rsync.sh 同源同纪律——源只读、单流、限速、幂等、永不 --delete
# 额外守卫：若检测到主批 rsync 仍在运行，拒绝执行（避免两个 rsync 抢坏盘磁头）
# 用法：
#   bash nas-rescue-extra.sh                    # 预览
#   bash nas-rescue-extra.sh --execute          # 真拷（120MB/s）
#   bash nas-rescue-extra.sh --execute --with-iscsi   # 追加 @iSCSI 9.3G
# =============================================================================
set -u

HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)，拒绝执行"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root（sudo -i）"; exit 1; }

DST=${DST:-/volume2/RESCUE_FROM_VOL1/data}
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs

S_FSTYPE=$(awk '$2=="/volume1"{print $3; exit}' /proc/mounts)
[ "$S_FSTYPE" = "btrfs" ] || { echo "[ABORT] /volume1 非 btrfs($S_FSTYPE)"; exit 1; }
S_OPTS=$(awk '$2=="/volume1"{print $4; exit}' /proc/mounts)

D_FSTYPE=$(awk '$2=="/volume2"{print $3; exit}' /proc/mounts)
D_OPTS=$(awk   '$2=="/volume2"{print $4; exit}' /proc/mounts)
[ "$D_FSTYPE" = "btrfs" ] || { echo "[ABORT] /volume2 非 btrfs($D_FSTYPE)"; exit 1; }
case ",$D_OPTS," in *,rw,*) : ;; *) echo "[ABORT] /volume2 非 rw"; exit 1 ;; esac

case "$DST" in /volume2/*) : ;; *) echo "[ABORT] 目标不在 /volume2"; exit 1 ;; esac
case "$DST" in /volume1/*) echo "[ABORT] 目标不得在 /volume1"; exit 1 ;; esac

# ---- 守卫：主批未跑完不许开始 ----
if pgrep -f 'nas-rescue-rsync\.sh' >/dev/null 2>&1; then
    echo "[ABORT] 主批 nas-rescue-rsync.sh 仍在运行，请等它结束再补拷"
    echo "        查看进度： tail -30 \$(ls -t $LOGDIR/rsync-*.log | head -1)"
    exit 1
fi
# 也检测是否有 rsync 进程在跑（防手工另开）
RUNNING=$(pgrep -x rsync 2>/dev/null | wc -l)
[ "$RUNNING" -eq 0 ] || { echo "[ABORT] 检测到 $RUNNING 个 rsync 进程在跑，拒绝并发执行"; exit 1; }

EXEC=0; BWLIMIT=120; WITH_ISCSI=0
for a in "$@"; do
    case "$a" in
        --execute) EXEC=1 ;;
        --bwlimit=*) BWLIMIT="${a#--bwlimit=}" ;;
        --with-iscsi) WITH_ISCSI=1 ;;
        *) echo "[WARN] 未知参数忽略: $a" ;;
    esac
done

TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/extra-$TS.log"
mkdir -p "$LOGDIR" "$DST" 2>/dev/null
exec > >(tee "$LOG") 2>&1

echo "=============================================================="
echo "NAS RESCUE D级补拷  $(date)"
echo "模式     : $( [ $EXEC -eq 1 ] && echo '*** 真拷贝 ***' || echo 'DRY-RUN（不写盘）' )"
echo "源       : /volume1 [$S_FSTYPE]"
echo "目标     : $DST"
echo "限速     : $([ "$BWLIMIT" = "0" ] && echo 不限速 || echo "${BWLIMIT} MB/s")"
echo "iSCSI    : $([ $WITH_ISCSI -eq 1 ] && echo 纳入 || echo 跳过)"
echo "日志     : $LOG"
echo "=============================================================="

avail_gi(){ awk -v k="$(df -k /volume2 | awk 'NR==2{print $4}')" 'BEGIN{printf "%.2f", k/1048576}'; }
unc_count(){ dmesg 2>/dev/null | grep -cE 'UNC|critical medium error|blk_update_request: I/O error' || true; }
UNC_BASE=$(unc_count)
echo "  [健康基线] dmesg UNC/IO = $UNC_BASE"
echo "  [空间] 可用 $(avail_gi) GiB"

RSYNC_BASE=(-aHAX --numeric-ids --partial --timeout=300 --info=progress2
            --human-readable --stats --exclude='@eaDir' --exclude='#recycle' --exclude='@tmp')
[ "$BWLIMIT" != "0" ] && RSYNC_BASE+=(--bwlimit="${BWLIMIT}M")

OK=0; FAILN=0; SKIP=0; FAILED=()

copy_one(){
    local tag="$1" src="$2" dst="$3"
    echo
    echo "---- [$tag] $src  ->  $dst ----"
    if [ ! -e "$src" ]; then echo "  [SKIP] 源不存在"; SKIP=$((SKIP+1)); return 0; fi
    local b; b=$(unc_count)
    if [ $EXEC -eq 0 ]; then
        echo "  [DRY-RUN] rsync ${RSYNC_BASE[*]} \"$src\" \"$dst\""
        echo "  体量: $(du -sh "$src" 2>/dev/null | awk '{print $1}')"
        return 0
    fi
    mkdir -p "$(dirname "$dst")" 2>/dev/null
    # 目录源加尾斜杠；文件源原样
    if [ -d "$src" ]; then
        rsync "${RSYNC_BASE[@]}" "$src/" "$dst/"
    else
        rsync "${RSYNC_BASE[@]}" "$src" "$dst"
    fi
    local rc=$?
    case $rc in
        0|24) echo "  [OK] rc=$rc"; OK=$((OK+1)) ;;
        23)   echo "  [PARTIAL] rc=23 部分失败（坏道文件）"; FAILN=$((FAILN+1)); FAILED+=("$tag") ;;
        *)    echo "  [ERROR] rc=$rc"; FAILN=$((FAILN+1)); FAILED+=("$tag") ;;
    esac
    local a; a=$(unc_count); local d=$((a-b))
    [ "$d" -gt 0 ] && echo "  [健康告警] 新增 UNC/IO $d 条" || echo "  [健康] 零新增坏道错误"
    echo "  [df] 可用 $(avail_gi) GiB"
    return 0
}

echo
echo "--- 预检 ---"
for p in /volume1/images/vaultwarden.tar /volume1/@GuestImage /volume1/@openclaw \
         /volume1/backups /volume1/claude-data /volume1/hermes-data/state-db-backups; do
    [ -e "$p" ] && echo "  ✔ $p" || echo "  ✘ $p （缺失，将跳过）"
done

# ---- 作业队列：vaultwarden 第一（唯一且最小最关键）----
copy_one "D1-vaultwarden密码库"  /volume1/images/vaultwarden.tar      "$DST/images/vaultwarden.tar"
copy_one "D2-访客照片"           /volume1/@GuestImage                 "$DST/@GuestImage"
copy_one "D3-NAS侧openclaw"      /volume1/@openclaw                   "$DST/@openclaw"
copy_one "D4-DSM配置备份"        /volume1/backups                     "$DST/backups"
copy_one "D5-claude数据"         /volume1/claude-data                 "$DST/claude-data"
copy_one "D6-历史state备份"      /volume1/hermes-data/state-db-backups "$DST/hermes-data/state-db-backups"
[ "$WITH_ISCSI" -eq 1 ] && copy_one "D7-iSCSI LUN" /volume1/@iSCSI    "$DST/@iSCSI"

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
echo "--- 校验 vaultwarden.tar 完整性（最关键项）---"
if [ -f "$DST/images/vaultwarden.tar" ]; then
    s1=$(stat -c %s /volume1/images/vaultwarden.tar 2>/dev/null || echo 0)
    s2=$(stat -c %s "$DST/images/vaultwarden.tar" 2>/dev/null || echo 0)
    echo "  源大小=$s1  目标大小=$s2"
    [ "$s1" = "$s2" ] && [ "$s1" -gt 0 ] && echo "  [PASS] 大小一致" || echo "  [FAIL] 大小不一致，需重拷"
    tar -tf "$DST/images/vaultwarden.tar" >/dev/null 2>&1 && echo "  [PASS] tar 可读（结构完整）" || echo "  [WARN] tar 读取异常"
else
    echo "  [FAIL] 目标不存在！"
fi

echo
echo "完成时间：$(date)"
echo "日志：$LOG"
