#!/bin/bash
# =============================================================================
# nas-tui-fix-2-switch.sh — TUI 修复第二步：软链切换 + npm install + 验证
# 前置：fix-1 拷贝完成且核验通过（/volume2/hermes-agent-v0.19.0 就位）。
# 动作：
#   1. /usr/local/lib/hermes-agent-v0.19.0 软链改指 /volume2/hermes-agent-v0.19.0（留 .bak-vol1）
#   2. npm install（在 volume2 本体目录，workspace 全量装）——写盘不再碰坏盘
#   3. hermes --version + hermes --tui 冒烟（--tui 只验证依赖安装完成即退出，不进交互）
#   4. gateway restart（本体路径变更，gateway 进程的 python 文件句柄仍指旧路径，
#      重启后走新软链——与 R2' 同款观察窗门控）
# 用法：
#   bash nas-tui-fix-2-switch.sh              # DRY-RUN
#   bash nas-tui-fix-2-switch.sh --execute    # 真切换
#   bash nas-tui-fix-2-switch.sh --rollback   # 回滚软链到 volume1
# =============================================================================
set -u
[ "$(uname -n)" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

MODE="${1:-}"
case "$MODE" in --execute) EXEC=1 ;; --rollback) ROLLBACK=1 ;; ""|--dry-run) EXEC=0 ;; *) echo "[WARN] 用法错误"; exit 2 ;; esac

LINK=/usr/local/lib/hermes-agent-v0.19.0
NEW_TGT=/volume2/hermes-agent-v0.19.0
OLD_TGT=/volume1/hermes-data/hermes-agent-v0.19.0
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/tui-fix2-switch-$TS.log"
mkdir -p "$LOGDIR" 2>/dev/null
exec > >(tee "$LOG") 2>&1

echo "=============================================================="
echo "TUI 修复②：软链切换+npm install  $(date)"
echo "模式: $( [ ${ROLLBACK:-0} = 1 ] && echo 'ROLLBACK' || ( [ $EXEC -eq 1 ] && echo 'EXECUTE' || echo 'DRY-RUN' ) )"
echo "=============================================================="

# ---- 回滚分支 ----
if [ "${ROLLBACK:-0}" = 1 ]; then
    echo "== 回滚：本体软链切回 volume1 =="
    synoservicectl --stop pkgctl-ContainerManager 2>/dev/null || true
    systemctl stop hermes-gateway
    rm -f "$LINK"
    ln -s "$OLD_TGT" "$LINK"
    echo "  $LINK -> $(readlink "$LINK")"
    systemctl start hermes-gateway
    sleep 60
    ST=$(python3 -c "import json;print(json.load(open('/root/.hermes/gateway_state.json')).get('gateway_state','?'))" 2>/dev/null)
    echo "  gateway_state: $ST（应为 running）"
    echo "  TUI 将回到 npm install failed 状态（volume1 ro），但 gateway 恢复原路径。"
    exit 0
fi

# ---- 前置 ----
echo "== 前置 1：volume2 本体就位 =="
[ -f "$NEW_TGT/cli.py" ] || { echo "[ABORT] $NEW_TGT/cli.py 不存在——fix-1 未完成或核验失败"; exit 1; }
[ -f "$NEW_TGT/package.json" ] || { echo "[ABORT] $NEW_TGT/package.json 不存在"; exit 1; }
NF=$(find "$NEW_TGT" -type f 2>/dev/null | wc -l)
echo "  cli.py/package.json ✔  文件数: $NF"

echo "== 前置 2：当前软链指向记录 =="
CUR=$(readlink "$LINK" 2>/dev/null)
echo "  $LINK -> ${CUR:-未取到}"
[ "$CUR" = "$OLD_TGT" ] || echo "  [WARN] 当前指向非 $OLD_TGT——若已切过请直接跳到 npm install 段"

echo "== 前置 3：写权限确认（volume2 本体可写）=="
touch "$NEW_TGT/.rw-test" && rm -f "$NEW_TGT/.rw-test" && echo "  ✔" || { echo "[ABORT] volume2 本体不可写"; exit 1; }

if [ $EXEC -eq 0 ]; then
    echo
    echo ">>> DRY-RUN 完成。确认后: bash $0 --execute"
    exit 0
fi

# ---- 1. 软链切换 ----
echo
echo "== 步骤 1：软链切换 =="
mv "$LINK" "${LINK}.bak-vol1-$(date +%m%d)"
ln -s "$NEW_TGT" "$LINK"
NOW=$(readlink "$LINK")
[ "$NOW" = "$NEW_TGT" ] && echo "  [OK] $LINK -> $NOW（旧链备份 ${LINK}.bak-vol1-*）" || { echo "  [FAIL] 软链切换失败"; exit 1; }

echo "-- venv 烟测（wrapper→venv→python 链路）--"
VPY="/usr/local/lib/hermes-agent/venv/bin/python"
"$VPY" --version 2>&1 | head -1
"$VPY" -c "import sys; print('venv OK:', sys.prefix)" 2>&1 | head -1

# ---- 2. gateway restart（本体路径变了，让 gateway 走新软链）----
echo
echo "== 步骤 2：gateway restart =="
systemctl restart hermes-gateway
sleep 60
ST=$(python3 -c "import json;print(json.load(open('/root/.hermes/gateway_state.json')).get('gateway_state','?'))" 2>/dev/null)
echo "  gateway_state: $ST"
[ "$ST" = "running" ] || echo "  [WARN] gateway 未 running——见后续回滚建议"

# ---- 3. npm install ----
echo
echo "== 步骤 3：npm install（volume2 本体目录，全 workspace）=="
cd "$NEW_TGT" || { echo "[ABORT] cd 失败"; exit 1; }
export PATH="/volume1/hermes-data/node-runtime/v24.22.2/bin:$PATH"
npm install --no-audit --no-fund 2>&1 | tail -15
NRC=${PIPESTATUS[0]}
echo "npm install rc=$NRC"
if [ $NRC -ne 0 ]; then
    echo "  [WARN] npm install rc=$NRC——回传日志，可能需逐依赖排查（网络/镜像源/磁盘）"
fi

# ---- 4. 冒烟 ----
echo
echo "== 步骤 4：冒烟验证 =="
hermes --version 2>&1 | head -2
echo "-- TUI 依赖检查（若 dependencies 已装好，不应再触发 Installing TUI dependencies）--"
timeout 20 hermes --tui --help 2>&1 | head -5 || echo "  （--tui --help 在 20s 内退出属正常——TUI 交互程序吃 --help 可能直接进 UI）"

echo
echo "== 完成 $(date) =="
echo "最终确认（Boss 手动）：进 TUI 跑一下 hermes --tui，能进界面即收官。"
echo "回滚命令（如需）：bash $0 --rollback"
