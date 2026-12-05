#!/bin/bash
# =============================================================================
# nas-docker-p3-p4-up.sh — Docker 恢复 P3+P4：起服务 + 容器拉起
# 前置：P1+P2 迁移完成（/volume2/@docker 就位、var/docker 链已切）。
# 用法：
#   bash nas-docker-p3-p4-up.sh              # DRY-RUN（只预演）
#   bash nas-docker-p3-p4-up.sh --execute    # 真起服务
#   bash nas-docker-p3-p4-up.sh --rollback   # 回滚到 volume1 旧数据根
# =============================================================================
set -u

HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

MODE="${1:-}"
case "$MODE" in --execute) EXEC=1 ;; --rollback) ROLLBACK=1 ;; ""|--dry-run) EXEC=0 ;; *) echo "[WARN] 用法错误"; exit 2 ;; esac

CM=/var/packages/ContainerManager
VD="$CM/var/docker"
DST_ROOT=/volume2/@docker
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/docker-p3p4-$TS.log"
mkdir -p "$LOGDIR" 2>/dev/null
exec > >(tee "$LOG") 2>&1

echo "=============================================================="
echo "Docker P3+P4 起服务+容器拉起  $(date)  模式: $( [ ${ROLLBACK:-0} = 1 ] && echo 'ROLLBACK' || ( [ $EXEC -eq 1 ] && echo 'EXECUTE' || echo 'DRY-RUN' ) )"
echo "=============================================================="

# ---- 回滚分支 ----
if [ "${ROLLBACK:-0}" = 1 ]; then
    echo "== 回滚：数据根切回 volume1 =="
    BAK=$(ls -d ${VD}.bak-vol1-* 2>/dev/null | head -1)
    [ -z "$BAK" ] && { echo "[ABORT] 无 .bak-vol1-* 备份链可回滚"; exit 1; }
    synoservicectl --stop pkgctl-ContainerManager 2>/dev/null
    rm -f "$VD"
    ln -s "$BAK" "$VD" 2>/dev/null || { cp -a "$BAK" "$VD" 2>/dev/null; }
    echo "  $VD -> $(readlink "$VD" 2>/dev/null || echo "$BAK(copy)")"
    synoservicectl --start pkgctl-ContainerManager
    sleep 10
    pgrep -x dockerd >/dev/null && echo "  [OK] dockerd 已起（旧数据根）" || echo "  [FAIL] dockerd 未起"
    exit 0
fi

# ---- 前置 ----
echo "== 前置：P2 就位检查 =="
[ -d "$DST_ROOT/containers" ] || { echo "[ABORT] $DST_ROOT/containers 不存在——P1+P2 未完成"; exit 1; }
NOW=$(readlink "$VD" 2>/dev/null)
[ "$NOW" = "$DST_ROOT" ] || { echo "[ABORT] $VD 当前指向 $NOW，不是 volume2 数据根——P2.3 未完成"; exit 1; }
echo "  数据根链 ✔  containers 目录 ✔"

echo "== 迁移元数据里的容器清单 =="
N=$(ls "$DST_ROOT/containers" 2>/dev/null | wc -l)
echo "  containers/: $N 个"
ls "$DST_ROOT/containers" 2>/dev/null | head -20

if [ $EXEC -eq 0 ]; then
    echo
    echo ">>> DRY-RUN 完成。确认后: bash $0 --execute"
    exit 0
fi

# ---- P3: 起服务 ----
echo
echo "== P3: 启动 ContainerManager =="
synoservicectl --start pkgctl-ContainerManager
for i in $(seq 1 12); do
    sleep 5
    pgrep -x dockerd >/dev/null 2>&1 && break
    [ $i -eq 12 ] && { echo "[FAIL] dockerd 60s 未起——回传日志分析"; exit 1; }
done
echo "  dockerd 已起 (pid=$(pgrep -x dockerd))"
docker info 2>/dev/null | grep -E "Docker Root Dir|Storage Driver" | head -3

echo
echo "== P4: 容器拉起（只起 5 个 hermes 相关业务容器——2026-12-05 Boss 三次定版）=="
echo "  依据：new-api(hermes 模型网关)、newapi-bridge(new-api 配套桥接)、vaultwarden(凭据库)、"
echo "        firecrawl-build(hermes 抓取依赖)、sing-box(代理出口——hermes 外网依赖)。"
echo "  其余容器（jellyfin/iptv-api 等）暂不拉起，留 ps -a 待 Boss 逐个决定。"
KEEP="newapi newapi-bridge vaultwarden firecrawl-build sing-box"
docker ps -a --format '{{.Names}}\t{{.Status}}' 2>/dev/null | head -25

echo "-- 逐个启动（按依赖序：vaultwarden→newapi→newapi-bridge→firecrawl-build→sing-box）--"
for k in $KEEP; do
    CID=$(docker ps -aq --filter "name=^/?$k$" 2>/dev/null)
    if [ -n "$CID" ]; then
        docker start "$CID" >/dev/null 2>&1 && echo "  [OK] $k ($CID)" || echo "  [FAIL] $k ($CID)——回传日志看原因"
    else
        echo "  [MISS] $k——容器清单里没有（可能名字带前缀），全列表见上面 ps -a"
    fi
done
sleep 8
echo
echo "-- 启动后状态（应见 5 个 Up）--"
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}' 2>/dev/null | head -25

echo
echo "== P3+P4 完成 $(date) =="
echo "验证要点：docker ps 见 5 容器 Up；业务端口在听（ss -tlnp）；其余容器留在 ps -a 待 Boss 逐个决定。"
echo "可选清理（Boss 批准后跑）：docker image prune -a -f  && docker builder prune -f  # 清未被 5 容器引用的镜像与构建缓存"
