#!/bin/bash
# =============================================================================
# nas-r2-symlink-cutover.sh — R2' 六链切换 volume2 + gateway restart 门控
# Boss 已批（2026-12-05 15:22）：六链全切 + 现在执行。
# 前置：nas-r2-tools-scripts.sh --execute 已完成（tools/scripts 落 volume2）。
# 失败自动回滚软链。
# 用法：
#   bash nas-r2-symlink-cutover.sh              # DRY-RUN（只检查不切）
#   bash nas-r2-symlink-cutover.sh --execute    # 真切 + restart + 90s 观察窗
# =============================================================================
set -u

HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

EXEC=0
case "${1:-}" in --execute) EXEC=1 ;; "") ;; *) echo "[WARN] 忽略参数 $1" ;; esac

V2=/volume2/RESCUE_FROM_VOL1/data/hermes-data
H=/root/.hermes
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/r2-cutover-$TS.log"
mkdir -p "$LOGDIR" 2>/dev/null
exec > >(tee "$LOG") 2>&1

echo "=============================================================="
echo "R2' 六链切换 volume2 + gateway restart  $(date)"
echo "模式: $( [ $EXEC -eq 1 ] && echo '*** 真切 ***' || echo 'DRY-RUN（只检查）' )"
echo "=============================================================="

# ---- 前置检查 ----
echo "== 前置 1：volume2 七目录齐全且非空 =="
FAILPRE=0
for d in cron-live knowledge memory projects scripts tools; do
    n=$(ls "$V2/$d" 2>/dev/null | wc -l)
    if [ "$n" -gt 0 ]; then echo "  OK $d ($n 项)"; else echo "  [MISS] $V2/$d 空/不存在"; FAILPRE=1; fi
done
[ $FAILPRE -eq 1 ] && { echo "[ABORT] volume2 副本不全。先跑 nas-r2-tools-scripts.sh --execute 并验收。"; exit 1; }

echo "== 前置 2：gateway 当前状态 =="
systemctl is-active hermes-gateway || true
OLD_PID=$(systemctl show -p MainPID --value hermes-gateway 2>/dev/null)
echo "  MainPID=$OLD_PID"

echo "== 前置 3：记录六链现状（回滚依据）==="
declare -A OLD
for pair in "cron:cron-live" "knowledge:knowledge" "memory:memory" "projects:projects" "scripts:scripts" "tools:tools"; do
    link="${pair%%:*}"; tgt="${pair##*:}"
    cur=$(readlink "$H/$link" 2>/dev/null || echo "(非软链)")
    OLD[$link]="$cur"
    echo "  $link -> $cur"
done

if [ $EXEC -eq 0 ]; then
    echo
    echo ">>> DRY-RUN 完成：前置全过。真切执行: bash $0 --execute"
    exit 0
fi

# ---- 切换 ----
echo
echo "== 停 gateway =="
systemctl stop hermes-gateway
sleep 3
systemctl is-active hermes-gateway >/dev/null 2>&1 && { echo "[ABORT] gateway 未停干净"; exit 1; }
echo "  已停止"

echo "== 切六链 =="
CUT=0
for pair in "cron:cron-live" "knowledge:knowledge" "memory:memory" "projects:projects" "scripts:scripts" "tools:tools"; do
    link="${pair%%:*}"; tgt="${pair##*:}"
    rm -rf "$H/$link" 2>/dev/null   # 先删壳（防 docker 空目录挡软链——skill 坑位）
    ln -sfn "$V2/$tgt" "$H/$link"
    now=$(readlink "$H/$link")
    if [ "$now" = "$V2/$tgt" ]; then echo "  OK $link -> $now"; CUT=$((CUT+1)); else echo "  [FAIL] $link -> $now"; fi
done
echo "  切换成功 $CUT/6"

rollback(){
    echo
    echo "== [ROLLBACK] 恢复原软链 =="
    for pair in "cron:cron-live" "knowledge:knowledge" "memory:memory" "projects:projects" "scripts:scripts" "tools:tools"; do
        link="${pair%%:*}"; tgt="${pair##*:}"
        old="${OLD[$link]}"
        rm -rf "$H/$link" 2>/dev/null
        ln -sfn "$old" "$H/$link" 2>/dev/null
        echo "  $link -> $old"
    done
    systemctl start hermes-gateway
    echo "gateway 已按原链重启。请把本日志回传 ECS 小群分析。"
}

if [ $CUT -ne 6 ]; then rollback; exit 1; fi

# ---- restart + 90s 观察窗 ----
echo
echo "== 启动 gateway + 90s 观察窗 =="
systemctl start hermes-gateway
sleep 90

NEW_PID=$(systemctl show -p MainPID --value hermes-gateway 2>/dev/null)
STATE=$(python3 -c "import json;print(json.load(open('/root/.hermes/gateway_state.json')).get('gateway_state','?'))" 2>/dev/null || echo "read-fail")
ACTIVE=$(systemctl is-active hermes-gateway 2>/dev/null)
echo "  MainPID: $OLD_PID -> $NEW_PID"
echo "  gateway_state: $STATE"
echo "  systemctl: $ACTIVE"

FATAL=$(journalctl -u hermes-gateway --since "-2 min" --no-pager 2>/dev/null | grep -ciE "traceback|fatal|critical" || true)
echo "  近2分钟 fatal/traceback: $FATAL 条"

if [ "$ACTIVE" = "active" ] && [ "$STATE" = "running" ] && [ "$NEW_PID" != "0" ] && [ "$FATAL" -eq 0 ]; then
    echo
    echo "=============================================================="
    echo "[SUCCESS] 六链切换完成，gateway 复活健康。$(date)"
    echo "  新数据路径: $V2"
    echo "=============================================================="
    exit 0
else
    echo
    echo "[WARN] 观察窗指标未全绿（active=$ACTIVE state=$STATE fatal=$FATAL）"
    echo "软链保持新指向，gateway 保持运行。请回传本日志由 ECS 侧判读，勿盲目回滚。"
    exit 2
fi
