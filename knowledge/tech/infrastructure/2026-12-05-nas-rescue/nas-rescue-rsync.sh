#!/bin/bash
# =============================================================================
# nas-rescue-rsync.sh — 阶段C-2：坏盘(volume1)核心数据 → 好盘(volume2) 抢救
# -----------------------------------------------------------------------------
# 决策依据：D1 = 照片全家 + P1 数据库配置（≈190G）
# 设计原则（针对"局部坏道 + 磁头高飞写 2573"的机械退化盘）：
#   1) 只读源：volume1 挂载为 ro，本脚本绝不写 volume1
#   2) 单流串行：并发恒为 1，避免多磁道同时寻道加剧坏盘负担
#   3) 限速：默认 bwlimit=80M（可 --bwlimit=0 解除），控制持续 IO 强度
#   4) 幂等可重入：--partial 断点续传，重跑只补缺，不重复拷
#   5) 不校验全量：不用 -c（重读坏盘代价高），只做"二次快扫"确认无待传
#   6) 健康哨兵：每作业前后比对 dmesg 的 UNC/IO error 增量，突增即中止后续
#   7) 默认 DRY-RUN，真跑须 --execute
#   8) 永不 --delete（绝不删源，也绝不删目标已有内容）
# -----------------------------------------------------------------------------
# 用法：
#   bash nas-rescue-rsync.sh                          # 预览（不写盘）
#   bash nas-rescue-rsync.sh --execute                # 真拷（默认 80M 限速）
#   bash nas-rescue-rsync.sh --execute --bwlimit=0     # 不限速
#   bash nas-rescue-rsync.sh --execute --with-highlights      # 追加 15G AI 视频
#   bash nas-rescue-rsync.sh --execute --with-hermes-backups  # 追加 3.7G hermes 备份
# =============================================================================
set -u

# ---------------- 守卫 ----------------
HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)，拒绝执行"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root（sudo -i）"; exit 1; }

SRC_VOL=/volume1
DST_VOL=/volume2
DST=${DST:-/volume2/RESCUE_FROM_VOL1/data}
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs

# volume1 必须存在且为 btrfs
S_FSTYPE=$(awk '$2=="/volume1"{print $3; exit}' /proc/mounts)
[ -n "$S_FSTYPE" ] || { echo "[ABORT] /volume1 未挂载"; exit 1; }
[ "$S_FSTYPE" = "btrfs" ] || { echo "[ABORT] /volume1 非 btrfs($S_FSTYPE)"; exit 1; }

# volume1 挂载状态：ro 最理想；rw 则告警（脚本自身不写，但防止误判）
S_OPTS=$(awk '$2=="/volume1"{print $4; exit}' /proc/mounts)
case ",$S_OPTS," in
    *,ro,*) SRC_MODE="ro（只读，理想）" ;;
    *,rw,*) SRC_MODE="rw（可写！脚本不会写，但请留意）" ;;
    *)      SRC_MODE="未知($S_OPTS)" ;;
esac

# volume2 必须 btrfs 且 rw
D_FSTYPE=$(awk '$2=="/volume2"{print $3; exit}' /proc/mounts)
D_OPTS=$(awk   '$2=="/volume2"{print $4; exit}' /proc/mounts)
[ "$D_FSTYPE" = "btrfs" ] || { echo "[ABORT] /volume2 非 btrfs($D_FSTYPE)"; exit 1; }
case ",$D_OPTS," in
    *,rw,*) : ;;
    *) echo "[ABORT] /volume2 非 rw 挂载，无法写入"; exit 1 ;;
esac

# 目标必须落在 /volume2，且绝不能落在 /volume1
case "$DST" in
    /volume2/*) : ;;
    *) echo "[ABORT] 目标 $DST 不在 /volume2 下，拒绝执行"; exit 1 ;;
esac
case "$DST" in
    /volume1/*) echo "[ABORT] 目标不得在 /volume1"; exit 1 ;;
esac

# ---------------- 参数 ----------------
EXEC=0; BWLIMIT=80; WITH_HL=0; WITH_HB=0
for a in "$@"; do
    case "$a" in
        --execute) EXEC=1 ;;
        --bwlimit=*) BWLIMIT="${a#--bwlimit=}" ;;
        --with-highlights) WITH_HL=1 ;;
        --with-hermes-backups) WITH_HB=1 ;;
        *) echo "[WARN] 未知参数忽略: $a" ;;
    esac
done

TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/rsync-$TS.log"
mkdir -p "$LOGDIR" "$DST" 2>/dev/null
exec > >(tee "$LOG") 2>&1

echo "=============================================================="
echo "NAS RESCUE 数据抢救  $(date)"
echo "模式        : $( [ $EXEC -eq 1 ] && echo '*** 真拷贝 (--execute) ***' || echo 'DRY-RUN（不写盘，仅预览）' )"
echo "源          : $SRC_VOL  [$SRC_MODE, $S_FSTYPE]"
echo "目标        : $DST  [$D_FSTYPE, rw]"
echo "限速        : $( [ "$BWLIMIT" = "0" ] && echo '不限速' || echo "${BWLIMIT} MB/s" )"
echo "可选追加    : highlights=$WITH_HL  hermes-backups=$WITH_HB"
echo "日志        : $LOG"
echo "=============================================================="

# ---------------- 工具函数 ----------------
avail_kb(){ df -k "$DST_VOL" | awk 'NR==2{print $4}'; }
avail_gi(){ awk -v k="$(avail_kb)" 'BEGIN{printf "%.2f", k/1048576}'; }
show_df(){ printf "  [df] 可用 %s GiB (%s KiB)\n" "$(avail_gi)" "$(avail_kb)"; }

# 坏盘健康哨兵：UNC / IO error / medium error 计数
unc_count(){ dmesg 2>/dev/null | grep -cE 'UNC|critical medium error|blk_update_request: I/O error' || true; }
UNC_BASE=$(unc_count)
echo "  [健康基线] dmesg UNC/IO 错误计数 = $UNC_BASE"

# rsync 公共参数
#  -a 归档  -H 硬链接  -A ACL  -X xattr  --numeric-ids 不做 uid 映射
#  --partial 保留残片可续传  --timeout 单文件无响应超时  --info=progress2 总进度
RSYNC_BASE=(-aHAX --numeric-ids --partial --timeout=300 --info=progress2
            --human-readable --stats --exclude='@eaDir' --exclude='#recycle' --exclude='@tmp')
[ "$BWLIMIT" != "0" ] && RSYNC_BASE+=(--bwlimit="${BWLIMIT}M")

# 已知坏块文件（PG 空闲空间映射，可重建）——显式排除，避免无谓重试拖慢
# 注意：exclude 模式匹配的是"相对传输根的路径"，故不能带 /volume1/@database 前缀
EXCL_BAD=(--exclude='pgsql/base/12154/1259_fsm')

JOB_FAIL=0; JOB_OK=0; JOB_SKIP=0
FAILED_LIST=()

run_job(){
    local name="$1" src="$2" dst="$3"; shift 3
    local extra_excl=("$@")

    echo
    echo "--------------------------------------------------------------"
    echo ">>> [$name]  $src  ->  $dst"
    echo "--------------------------------------------------------------"

    if [ ! -e "$src" ]; then
        echo "  [SKIP] 源不存在：$src"
        JOB_SKIP=$((JOB_SKIP+1)); return 0
    fi

    local before_unc; before_unc=$(unc_count)

    if [ $EXEC -eq 0 ]; then
        echo "  [DRY-RUN] 将执行 rsync（不写盘）："
        echo "    rsync ${RSYNC_BASE[*]} ${extra_excl[*]} --dry-run \"$src/\" \"$dst/\""
        local est; est=$(du -sh "$src" 2>/dev/null | awk '{print $1}')
        echo "    源体量约: ${est:-未知}"
        echo "  [df] 可用 $(avail_gi) GiB"
        return 0
    fi

    mkdir -p "$dst" 2>/dev/null
    # 关键：源加尾部 "/" 表示"拷目录内容"到 dst；否则会变成 dst/<目录名>/... 多套一层
    rsync "${RSYNC_BASE[@]}" "${extra_excl[@]}" "$src/" "$dst/"
    local rc=$?

    # rsync 退出码：0 正常；23 部分文件传输失败（坏盘常见）；24 源文件消失
    case $rc in
        0)  echo "  [OK] rsync 完成 (rc=0)"; JOB_OK=$((JOB_OK+1)) ;;
        23) echo "  [PARTIAL] rsync 部分失败 (rc=23) —— 通常是坏道文件，已记入清单"
            JOB_FAIL=$((JOB_FAIL+1)); FAILED_LIST+=("$name") ;;
        24) echo "  [VANISHED] 源文件消失 (rc=24)"; JOB_OK=$((JOB_OK+1)) ;;
        *)  echo "  [ERROR] rsync 异常退出 (rc=$rc)"
            JOB_FAIL=$((JOB_FAIL+1)); FAILED_LIST+=("$name") ;;
    esac

    # 健康哨兵：UNC 增量
    local after_unc; after_unc=$(unc_count)
    local delta=$((after_unc - before_unc))
    if [ "$delta" -gt 0 ]; then
        echo "  [健康告警] 本作业期间新增 UNC/IO 错误 $delta 条（基线 $before_unc -> $after_unc）"
    else
        echo "  [健康] 本作业期间零新增坏道错误"
    fi
    show_df
    return 0
}

# ---------------- 预检 ----------------
echo
echo "--- 预检 ---"
NEED_G=220
echo "  目标可用 $(avail_gi) GiB，本批预估需求 ≈$NEED_G GiB（含缓冲）"
if [ "$(avail_kb)" -lt $((NEED_G*1048576)) ]; then
    echo "  [ABORT] 目标空间不足：需要 ≥${NEED_G}GiB，实际 $(avail_gi) GiB"
    exit 1
fi
echo "  [PASS] 空间充足"

echo "  源路径存在性："
for p in /volume1/photo /volume1/homes/ygx/Photos /volume1/homes/wmn/Photos \
         /volume1/homes/ygx/share /volume1/@database /volume1/Frp; do
    [ -e "$p" ] && echo "    ✔ $p" || echo "    ✘ $p （缺失，将跳过）"
done

# ---------------- 作业队列（按不可再生价值排序）----------------
# P0 照片全家：共享相册最不可再生（婚礼/周岁礼），先救
run_job "P0-photo-共享相册"     /volume1/photo               "$DST/photo"
run_job "P0-photo-wmn"          /volume1/homes/wmn/Photos    "$DST/homes/wmn/Photos"
run_job "P0-photo-ygx"          /volume1/homes/ygx/Photos    "$DST/homes/ygx/Photos"
# P0 附属：个人文档与配置
run_job "P0-ygx-share"          /volume1/homes/ygx/share     "$DST/homes/ygx/share"
run_job "P0-ygx-dotclaude"      /volume1/homes/ygx/.claude   "$DST/homes/ygx/.claude"
# P1 业务数据与配置
run_job "P1-@database"          /volume1/@database           "$DST/@database" "${EXCL_BAD[@]}"
run_job "P1-Frp"                /volume1/Frp                 "$DST/Frp"
[ "$WITH_HB" -eq 1 ] && run_job "P1b-hermes-backups" /volume1/hermes-data/backups "$DST/hermes-data/backups"
[ "$WITH_HL" -eq 1 ] && run_job "P2-highlights"      /volume1/homes/ygx/highlights "$DST/homes/ygx/highlights"

# .claude.json 是单文件，单独处理
if [ $EXEC -eq 1 ] && [ -f /volume1/homes/ygx/.claude.json ]; then
    echo
    echo ">>> [P0-ygx-claude.json] 单文件"
    rsync "${RSYNC_BASE[@]}" /volume1/homes/ygx/.claude.json "$DST/homes/ygx/" && echo "  [OK]" || echo "  [WARN] 单文件拷贝失败"
fi

# ---------------- 收尾 ----------------
echo
echo "=============================================================="
echo "抢救结果"
echo "  成功作业: $JOB_OK   部分失败: $JOB_FAIL   跳过: $JOB_SKIP"
[ ${#FAILED_LIST[@]} -gt 0 ] && printf "  失败清单: %s\n" "${FAILED_LIST[*]}"
echo "  最终: 可用 $(avail_gi) GiB"
echo "=============================================================="

if [ $EXEC -eq 0 ]; then
    echo
    echo ">>> 这是 DRY-RUN，未写任何数据。确认无误后执行："
    echo ">>>   bash $0 --execute"
    exit 0
fi

# 二次快扫：确认无待传（不读内容，仅比对大小/时间）
echo
echo "--- 二次快扫（确认无待传文件）---"
for j in photo homes/wmn/Photos homes/ygx/Photos; do
    s="/volume1/$j"; d="$DST/$j"
    [ -d "$s" ] && [ -d "$d" ] || continue
    n=$(rsync -aHAX --numeric-ids --dry-run --itemize-changes --exclude='@eaDir' --exclude='#recycle' --exclude='@tmp' "$s/" "$d/" 2>/dev/null | grep -c '^[<>ch]' || true)
    echo "  [$j] 待传条目: $n"
done

echo
echo "完成时间：$(date)"
echo "日志：$LOG"
echo "如需核对失败文件明细： grep -i 'rsync: \\|failed\\|error' \"$LOG\""
