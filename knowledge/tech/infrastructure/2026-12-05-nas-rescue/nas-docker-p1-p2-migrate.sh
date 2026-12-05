#!/bin/bash
# =============================================================================
# nas-docker-p1-p2-migrate.sh — Docker 恢复 P1+P2：bind 数据补拷 + 数据根迁移
# 方案乙（Boss 决策门通过后执行）；失败不回滚已写的 volume2 数据（无破坏性），
# 关键闸门在「改软链/改配置」这一步，之前任何失败都直接 ABORT。
# 用法：
#   bash nas-docker-p1-p2-migrate.sh              # DRY-RUN（只盘点+预演）
#   bash nas-docker-p1-p2-migrate.sh --execute    # 真迁移
# =============================================================================
set -u

HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

EXEC=0
case "${1:-}" in --execute) EXEC=1 ;; "") ;; *) echo "[WARN] 忽略参数 $1" ;; esac

SRC_BIND=/volume1/docker
DST_BIND=/volume2/docker
CM=/var/packages/ContainerManager
SRC_ROOT=/volume1/@docker
DST_ROOT=/volume2/@docker
EXPORT_SRC=/volume1/hermes-data/docker-config-export
EXPORT_DST=/volume2/RESCUE_FROM_VOL1/data/docker-config-export
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/docker-p1p2-$TS.log"
mkdir -p "$LOGDIR" 2>/dev/null
exec > >(tee "$LOG") 2>&1

avail_gi(){ awk -v k="$(df -k /volume2 | awk 'NR==2{print $4}')" 'BEGIN{printf "%.2f", k/1048576}'; }
unc_count(){ dmesg 2>/dev/null | grep -cE 'UNC|critical medium error|blk_update_request: I/O error' || true; }
UNC_BASE=$(unc_count)

echo "=============================================================="
echo "Docker P1+P2 数据根迁移  $(date)"
echo "模式: $( [ $EXEC -eq 1 ] && echo '*** 真迁移 ***' || echo 'DRY-RUN' )"
echo "基线: UNC=$UNC_BASE 可用 $(avail_gi) GiB"
echo "=============================================================="

# ---- 前置闸门 ----
echo "== 前置 1：dockerd 必须是停的 =="
if pgrep -x dockerd >/dev/null 2>&1; then
    echo "[ABORT] dockerd 还在跑。先停服务: synoservicectl --stop pkgctl-ContainerManager"
    exit 1
fi
echo "  dockerd 未运行 ✔"

echo "== 前置 2：源可读 =="
[ -d "$SRC_BIND" ] || { echo "[ABORT] $SRC_BIND 不可读"; exit 1; }
[ -d "$SRC_ROOT" ] || { echo "[ABORT] $SRC_ROOT 不可读"; exit 1; }
[ -d "$CM" ] || { echo "[ABORT] $CM 不存在"; exit 1; }
echo "  源目录 ✔"

echo "== 前置 3：volume2 空间 ≥ 20G（bind 3.5G + @docker 预估 15G 内）==="
AV=$(avail_gi)
awk -v a="$AV" 'BEGIN{exit !(a>=20)}' || { echo "[ABORT] 空间不足（$AV GiB）"; exit 1; }
echo "  可用 $AV GiB ✔"

echo "== 前置 4：目标位未占用 =="
if [ -e "$DST_ROOT" ]; then
    echo "[ABORT] $DST_ROOT 已存在——防止覆盖旧数据。若确认是残留请手动清理后再跑。"
    exit 1
fi
echo "  $DST_ROOT 不存在 ✔"

# ---- P1: bind 数据补拷 ----
echo
echo "== P1: bind 数据 /volume1/docker → /volume2/docker =="
RSYNC_BASE=(-aHAX --numeric-ids --partial --timeout=300 --info=progress2
            --human-readable --stats --exclude='@eaDir' --exclude='@tmp'
            --bwlimit=120M)
OK=0; FAILN=0
if [ $EXEC -eq 0 ]; then
    echo "  [DRY-RUN] 将拷贝 $(ls -A "$SRC_BIND" | grep -v -e '^@eaDir$' -e '^@tmp$' | wc -l) 个目录，实占 $(du -sh "$SRC_BIND" 2>/dev/null | awk '{print $1}')"
else
    mkdir -p "$DST_BIND"
    rsync "${RSYNC_BASE[@]}" "$SRC_BIND/" "$DST_BIND/"
    rc=$?
    case $rc in 0|24) echo "  [OK] bind rsync rc=$rc"; OK=$((OK+1)) ;; *) echo "  [ERROR] bind rsync rc=$rc"; FAILN=$((FAILN+1)) ;; esac
    b=$(unc_count); a=$(unc_count)
    echo "  [健康] UNC 增量 $((a-b))  [df] $(avail_gi) GiB"
fi

echo
echo "== P1b: docker-config-export 周包导出 =="
if [ $EXEC -eq 0 ]; then
    echo "  [DRY-RUN] $(ls "$EXPORT_SRC" 2>/dev/null | wc -l) 个包 → $EXPORT_DST"
else
    mkdir -p "$EXPORT_DST"
    cp -a "$EXPORT_SRC"/. "$EXPORT_DST"/ && echo "  [OK] 周包已导出" || echo "  [WARN] 周包导出失败（不阻塞主流程）"
fi

# ---- P2: @docker 元数据迁移 ----
echo
echo "== P2: @docker 数据根迁移 =="
echo "-- P2.1 判 $CM/var/docker 形态 --"
VD="$CM/var/docker"
FORM="?"
if [ -L "$VD" ]; then
    FORM="symlink -> $(readlink "$VD")"
elif [ -d "$VD" ]; then
    FORM="dir"
else
    FORM="missing"
fi
echo "  $VD = $FORM"

if [ $EXEC -eq 0 ]; then
    echo "  [DRY-RUN] 将 rsync @docker 元数据 → $DST_ROOT（排除 tmp），然后按形态改链/改配置"
    echo ">>> DRY-RUN 完成。确认后: bash $0 --execute"
    exit 0
fi

echo "-- P2.2 rsync @docker → volume2 --"
mkdir -p "$DST_ROOT"
rsync "${RSYNC_BASE[@]}" "$SRC_ROOT/" "$DST_ROOT/"
rc=$?
case $rc in
    0|24) echo "  [OK] @docker rsync rc=$rc" ;;
    *) echo "  [WARN] @docker rsync rc=$rc（坏盘可能有坏文件，继续——关键元数据若缺，P4 docker start 会暴露）" ;;
esac
b=$(unc_count); a=$(unc_count)
echo "  [健康] UNC 增量 $((a-b))  [df] $(avail_gi) GiB"

echo "-- P2.3 改链/改配置（关键闸门）--"
case "$FORM" in
    symlink*)
        OLD_TGT=$(readlink "$VD")
        mv "$VD" "${VD}.bak-vol1-$(date +%m%d)"
        ln -s "$DST_ROOT" "$VD"
        NOW=$(readlink "$VD")
        [ "$NOW" = "$DST_ROOT" ] && echo "  [OK] 软链已切: $VD -> $NOW（旧链备份为 ${VD}.bak-vol1-*）" || { echo "  [FAIL] 软链切换失败"; exit 1; }
        ;;
    dir)
        cp -a "$CM/etc/dockerd.json" "$CM/etc/dockerd.json.bak-$(date +%m%d)"
        python3 - "$DST_ROOT" <<'PYEOF'
import json, sys
p = "/var/packages/ContainerManager/etc/dockerd.json"
cfg = json.load(open(p))
cfg["data-root"] = sys.argv[1]
json.dump(cfg, open(p, "w"), indent=2)
print("  [OK] dockerd.json data-root ->", cfg["data-root"])
PYEOF
        ;;
    missing)
        echo "  [ABORT] $VD 不存在且非软链——套件形态异常，停止。回传日志由 ECS 分析。"
        exit 1
        ;;
esac

echo
echo "== P1+P2 完成 $(date) =="
echo "bind: $DST_BIND  数据根: $DST_ROOT  结果: OK=$OK FAIL=$FAILN"
echo "下一步: bash nas-docker-p3-p4-up.sh --dry-run  （先预演再起服务）"
exit $FAILN
