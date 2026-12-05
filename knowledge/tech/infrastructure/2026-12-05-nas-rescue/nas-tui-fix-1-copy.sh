#!/bin/bash
# =============================================================================
# nas-tui-fix-1-copy.sh — TUI 修复第一步：hermes-agent 本体迁移 volume2（只拷不切）
# 依据 TUI 诊断实锤：本体在 volume1(ro)，npm install 写不进去。
# 本脚本只做拷贝（rsync --sparse），不动软链、不动 gateway——切换动作在 fix-2。
# 用法：
#   bash nas-tui-fix-1-copy.sh              # DRY-RUN
#   bash nas-tui-fix-1-copy.sh --execute    # 真拷（预估 5-8G，120MB/s 限速）
# =============================================================================
set -u
[ "$(uname -n)" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

EXEC=0
case "${1:-}" in --execute) EXEC=1 ;; "") ;; *) echo "[WARN] 忽略参数 $1" ;; esac

SRC=/volume1/hermes-data/hermes-agent-v0.19.0
DST=/volume2/hermes-agent-v0.19.0
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/tui-fix1-copy-$TS.log"
mkdir -p "$LOGDIR" 2>/dev/null
exec > >(tee "$LOG") 2>&1

avail_gi(){ awk -v k="$(df -k /volume2 | awk 'NR==2{print $4}')" 'BEGIN{printf "%.2f", k/1048576}'; }
unc_count(){ dmesg 2>/dev/null | grep -cE 'UNC|critical medium error|blk_update_request: I/O error' || true; }
UNC_BASE=$(unc_count)

echo "=============================================================="
echo "TUI 修复①：本体迁移 volume2  $(date)"
echo "模式: $( [ $EXEC -eq 1 ] && echo '*** 真拷 ***' || echo 'DRY-RUN' )"
echo "源: $SRC (ro 可读)  目标: $DST"
echo "基线: UNC=$UNC_BASE 可用 $(avail_gi) GiB"
echo "=============================================================="

# ---- 前置 ----
echo "== 前置 1：源存在 =="
[ -d "$SRC" ] || { echo "[ABORT] $SRC 不存在"; exit 1; }
echo "  ✔"

echo "== 前置 2：目标位未占用 =="
if [ -e "$DST" ]; then
    echo "[ABORT] $DST 已存在——防覆盖。若确认是上次残留（不完整）请手动删除后重跑。"
    exit 1
fi
echo "  ✔"

echo "== 前置 3：空间 ≥ 15G（本体预估 5-8G + npm install 后翻倍余量）=="
AV=$(avail_gi)
awk -v a="$AV" 'BEGIN{exit !(a>=15)}' || { echo "[ABORT] 空间不足（$AV GiB）"; exit 1; }
echo "  可用 $AV GiB ✔"

echo "== 前置 4：源体量预估 =="
SIZE_EST=$(timeout 60 du -s --apparent-size "$SRC" 2>/dev/null | awk '{print $1}')
echo "  逻辑体量: $((SIZE_EST/1024/1024)) GiB（超时则按 8G 规划）"

if [ $EXEC -eq 0 ]; then
    echo
    echo ">>> DRY-RUN 完成。确认后: bash $0 --execute"
    exit 0
fi

# ---- 拷贝（rsync --sparse 配对 du 核验——LUN 稀疏纪律）----
echo
echo "== rsync 拷贝（--sparse，限速 120M）=="
mkdir -p "$DST"
rsync -aHAX --sparse --numeric-ids --partial --timeout=300 \
      --info=progress2 --human-readable --stats \
      --exclude='@eaDir' --bwlimit=120M \
      "$SRC/" "$DST/"
RC=$?
case $RC in
    0|24) echo "[OK] rsync rc=$RC" ;;
    *) echo "[WARN] rsync rc=$RC——坏盘可能有坏文件。若缺关键文件，切换后 gateway/TUI 会暴露，回传日志判读。" ;;
esac

A=$(unc_count)
echo "[健康] UNC 增量 $((A-UNC_BASE))  [df] $(avail_gi) GiB"

# ---- 完整性核验 ----
echo
echo "== 核验：文件数+体量对照（源 ro 读 vs 目标）=="
SF=$(timeout 60 find "$SRC" -type f 2>/dev/null | wc -l)
DF=$(find "$DST" -type f 2>/dev/null | wc -l)
echo "  源文件数:   $SF"
echo "  目标文件数: $DF"
if [ "$SF" = "$DF" ]; then
    echo "  [OK] 文件数一致"
else
    echo "  [WARN] 文件数差 $((SF-DF))（若 rc=23 属特殊文件/坏文件跳过；差距大则回传日志）"
fi

# ---- venv 关键路径核对 ----
echo
echo "== venv 结构核对（拷贝后 pyvenv.cfg 应仍指 volume1 供体）=="
if [ -f "$DST/venv/pyvenv.cfg" ]; then
    echo "--- $DST/venv/pyvenv.cfg ---"
    cat "$DST/venv/pyvenv.cfg"
    grep -q "cpython-3.11.15" "$DST/venv/pyvenv.cfg" && echo "  [OK] home 指向供体（volume1 只读使用，无需改）" || echo "  [WARN] pyvenv.cfg 无供体路径——回传内容判读"
else
    echo "  [WARN] $DST/venv/pyvenv.cfg 不存在"
fi
ls -la "$DST/venv/bin/python" 2>/dev/null || echo "  [WARN] venv/bin/python 不存在"

echo
echo "== 完成 $(date) =="
echo "下一步（等 Boss 指令）：bash nas-tui-fix-2-switch.sh --execute  （软链切换+gateway restart+npm install）"
exit 0
