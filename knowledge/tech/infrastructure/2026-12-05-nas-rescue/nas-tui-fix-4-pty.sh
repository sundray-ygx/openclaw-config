#!/bin/bash
# =============================================================================
# nas-tui-fix-4-pty.sh — TUI 修复④：node-pty 编译链补齐（synogear 路线失败后的替代方案）
# 背景：fix3(1a449a34) 在步骤2 synogear install 卡住，且步骤1清单里无 gcc/make
#       ——本机 DSM synogear 工具集不带编译链，此路不通。
#
# 本脚本两级策略：
#   Plan B（快探，~1 分钟）：npm install --ignore-scripts 先把非编译依赖装齐 + 探测
#        TUI 在缺 node-pty 原生模块时能否起（起不了也只损失终端复用，不影响 --tui 主界面则收官）
#   Plan A（兜底，~10 分钟）：Entware 标准编译链（社区标准，DSM7 官方支持，装 volume2 不吃 rootfs）
#        → opkg install gcc make → 重跑 npm install（带编译）→ pty.node 落位 → 冒烟
#
# 用法：
#   bash nas-tui-fix-4-pty.sh                # DRY-RUN 预演
#   bash nas-tui-fix-4-pty.sh --plan-b       # 只跑 Plan B（ignore-scripts 探测）
#   bash nas-tui-fix-4-pty.sh --plan-a       # Plan B + Entware 全链
#   bash nas-tui-fix-4-pty.sh --execute      # 等价 --plan-a
#
# 前置：先处理卡住的 fix3 进程（见脚本开头 R-1 段，自动清）
# =============================================================================
set -u
HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

MODE="${1:-}"
case "$MODE" in
    --plan-b) PLAN_A=0 ;;
    --plan-a|--execute) PLAN_A=1 ;;
    "") PLAN_A=0; DRY=1 ;;
    *) echo "用法: $0 [--plan-b|--plan-a|--execute]"; exit 2 ;;
esac
[ "${PLAN_A:-0}" = "1" ] && [ -z "${DRY:-}" ] && DRY=0 || DRY="${DRY:-1}"

BODY=/volume2/hermes-agent-v0.19.0
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/tui-fix4-$TS.log"
mkdir -p "$LOGDIR" 2>/dev/null
exec > >(tee "$LOG") 2>&1

echo "=============================================================="
echo "TUI 修复④：node-pty 编译链（Plan B ignore-scripts → Plan A Entware）"
echo "  $(date)  模式: $( [ ${DRY:-1} -eq 1 ] && echo DRY-RUN || ( [ $PLAN_A -eq 1 ] && echo 'PLAN-A 全链' || echo 'PLAN-B 快探' ) )"
echo "=============================================================="

# ---------- R-1 清卡住的 fix3/synogear 进程 ----------
echo "== R-1: 清卡住的 fix3/synogear 进程 =="
pgrep -af "synogear|tui-fix-3" | grep -v grep | head -5
if [ -z "${DRY:-1}" ] || [ "${DRY:-1}" = "0" ]; then
    pkill -f "tui-fix-3" 2>/dev/null && echo "  [OK] fix3 已终止" || echo "  fix3 已不在跑"
    pkill -9 -f "synogear install" 2>/dev/null && echo "  [OK] synogear install 已终止" || echo "  synogear 无残留进程"
    # synogear 半解包的垃圾若占 rootfs，只清已知标志位（不动其他）
    [ -d /usr/syno/bin ] && echo "  rootfs 现状: $(df -h / | tail -1 | awk '{print $4}') 可用"
fi

# ---------- 前置 ----------
echo "== 前置检查 =="
[ -d "$BODY" ] || { echo "[ABORT] 本体 $BODY 不在——先跑 fix1/fix2"; exit 1; }
NODE=/volume1/hermes-data/node-runtime/v24.22.2/bin
[ -x "$NODE/node" ] || { echo "[ABORT] node runtime 不可读"; exit 1; }
export PATH="$NODE:$PATH"
echo "  node $(node -v) ✔  npm $(npm -v) ✔"

# ---------- Plan B：ignore-scripts 快探 ----------
echo
echo "== Plan B: npm install --ignore-scripts（跳过 node-pty 编译）=="
cd "$BODY"
if [ "${DRY:-1}" = "1" ]; then
    echo "  [DRY] 将执行: npm install --ignore-scripts --no-audit --no-fund"
    echo "  [DRY] 然后探 pty.node 是否存在 + hermes --tui 冒烟"
else
    timeout 600 npm install --ignore-scripts --no-audit --no-fund 2>&1 | tail -5
    RC=${PIPESTATUS[0]}
    echo "  npm ignore-scripts rc=$RC"
    if [ $RC -eq 0 ]; then
        PTY="$BODY/node_modules/node-pty/build/Release/pty.node"
        [ -f "$PTY" ] && echo "  [OK] pty.node 存在（可能是残留旧编译物）" || echo "  pty.node 缺失（预期内——ignore-scripts 不编译）"
        echo
        echo "-- 冒烟：hermes --tui 能否进（15s 超时，进交互即 rc=124 视为成功）--"
        timeout 15 /usr/local/bin/hermes --tui </dev/null >/tmp/tui-smoke-b.out 2>&1
        SRC=$?
        if [ $SRC -eq 124 ]; then
            echo "  [OK] --tui 进交互正常（rc=124=超时杀掉，说明界面活着）"
            echo "  >>> Plan B 即收官：TUI 可用，node-pty 缺失只影响终端内嵌复用，需要时再跑 --plan-a"
            exit 0
        else
            echo "  [INFO] rc=$SRC 非 124——看尾部 20 行："
            tail -20 /tmp/tui-smoke-b.out
            echo "  >>> TUI 起不来或缺 pty 硬依赖 → 继续 Plan A"
        fi
    else
        echo "  [WARN] ignore-scripts 都失败（网络/registry 问题）——回传日志"
    fi
fi

# ---------- Plan A：Entware 编译链 ----------
[ "$PLAN_A" -eq 1 ] || { echo; echo ">>> PLAN-B 模式结束。需要编译链时: bash $0 --plan-a"; exit 0; }

echo
echo "== Plan A-1: Entware 安装（根落 volume2，不吃 rootfs）=="
if [ -x /opt/bin/opkg ]; then
    echo "  opkg 已在 ✔ $(/opt/bin/opkg print-architecture 2>/dev/null)"
else
    # /opt 处理：DSM 默认 /opt 可能不存在或为空目录
    if [ -e /opt ] && [ ! -L /opt ]; then
        CNT=$(ls -A /opt 2>/dev/null | wc -l)
        [ "$CNT" -gt 0 ] && { echo "[ABORT] /opt 非空且非软链（$CNT 项）——人工确认后手动处理"; exit 1; }
        rmdir /opt && echo "  空 /opt 已移除（让位软链）"
    fi
    if [ "${DRY:-1}" = "1" ]; then
        echo "  [DRY] 将执行: mkdir /volume2/entware; ln -s → /opt; wget bin.entware.net x64-k3.2 installer | sh"
    else
        mkdir -p /volume2/entware
        ln -sfn /volume2/entware /opt
        echo "  /opt → /volume2/entware ✔（落 volume2，rootfs 零占用）"
        echo "-- 下载 Entware installer（x64-k3.2，内核 4.4 兼容）--"
        timeout 120 wget -qO /tmp/entware-install.sh https://bin.entware.net/x64-k3.2/installer/install.sh || { echo "[FAIL] installer 下载失败——回传日志（可能需代理）"; exit 1; }
        timeout 300 sh /tmp/entware-install.sh 2>&1 | tail -8
        [ -x /opt/bin/opkg ] || { echo "[FAIL] opkg 未落位——回传日志"; exit 1; }
        echo "  [OK] Entware 就位 $(/opt/bin/opkg print-architecture 2>/dev/null)"
    fi
fi

echo
echo "== Plan A-2: opkg install gcc make =="
if [ "${DRY:-1}" = "1" ]; then
    echo "  [DRY] 将执行: opkg update && opkg install gcc make（约 200-400MB 落 /volume2/entware）"
else
    /opt/bin/opkg update 2>&1 | tail -2
    /opt/bin/opkg install gcc make 2>&1 | tail -5
    export PATH="/opt/bin:/opt/sbin:$PATH"
    gcc --version 2>/dev/null | head -1 || { echo "[FAIL] gcc 仍不可用——opkg list | grep gcc 回传判读"; exit 1; }
    make --version 2>/dev/null | head -1 || { echo "[FAIL] make 不可用"; exit 1; }
fi

echo
echo "== Plan A-3: npm install 重跑（带编译 node-pty）=="
cd "$BODY"
if [ "${DRY:-1}" = "1" ]; then
    echo "  [DRY] 将执行: npm install（PATH 前置 /opt/bin，gcc/make 可用）"
else
    timeout 900 npm install --no-audit --no-fund 2>&1 | tail -5
    RC=${PIPESTATUS[0]}
    echo "  npm install rc=$RC"
    PTY="$BODY/node_modules/node-pty/build/Release/pty.node"
    if [ $RC -eq 0 ] && [ -f "$PTY" ]; then
        echo "  [OK] pty.node 编译落位 ✔"
    else
        echo "  [FAIL] pty.node 未落位——tail npm 日志回传:"
        ls -t /root/.npm/_logs/*.log 2>/dev/null | head -1 | xargs tail -30 2>/dev/null
        exit 1
    fi
    echo
    echo "-- 最终冒烟：hermes --tui --"
    timeout 15 /usr/local/bin/hermes --tui </dev/null >/tmp/tui-smoke-a.out 2>&1
    SRC=$?
    [ $SRC -eq 124 ] && echo "  [OK] --tui 进交互 ✔ TUI 收官！" || { echo "  rc=$SRC，尾部："; tail -15 /tmp/tui-smoke-a.out; }
fi

echo
echo "== fix4 完成 $(date) =="
echo "日志: $LOG"
