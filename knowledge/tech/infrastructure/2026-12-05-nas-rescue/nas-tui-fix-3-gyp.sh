#!/bin/bash
# =============================================================================
# nas-tui-fix-3-gyp.sh — TUI 修复第三步：synogear 补编译链 + npm install 重跑
# 依据 gyp 诊断实锤：gcc/g++/make 全缺（node-pty 编译失败根因），synogear 可用。
# 动作：
#   1. synogear list 记录工具清单（确认有 gcc/g++/make）
#   2. synogear install（幂等：已装则提示跳过）
#   3. 核验 gcc/g++/make 就位
#   4. 重跑 npm install（volume2 本体目录）
#   5. node-pty 编译产物核验（build/Release/pty.node）
#   6. hermes --tui 冒烟（15s 超时试跑，不进交互）
# 用法：
#   bash nas-tui-fix-3-gyp.sh            # DRY-RUN
#   bash nas-tui-fix-3-gyp.sh --execute  # 真执行
# 说明：synogear 是 DSM 官方机制，装到 /usr/local（rootfs 剩 3.4G 足够）；
#       收官后可选 synogear remove 回收（留给 Boss 决定，脚本不自动 remove）。
# =============================================================================
set -u
[ "$(uname -n)" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

EXEC=0
case "${1:-}" in --execute) EXEC=1 ;; "") ;; *) echo "[WARN] 忽略参数 $1" ;; esac

PKG=/volume2/hermes-agent-v0.19.0
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/tui-fix3-gyp-$TS.log"
mkdir -p "$LOGDIR" 2>/dev/null
exec > >(tee "$LOG") 2>&1

echo "=============================================================="
echo "TUI 修复③：synogear 编译链 + npm install  $(date)"
echo "模式: $( [ $EXEC -eq 1 ] && echo 'EXECUTE' || echo 'DRY-RUN' )"
echo "=============================================================="

echo "== 前置：synogear 命令与 rootfs 空间 =="
command -v synogear >/dev/null || { echo "[ABORT] 无 synogear 命令"; exit 1; }
AVAIL_K=$(df -k / | awk 'NR==2{print $4}')
awk -v k="$AVAIL_K" 'BEGIN{exit !(k>=1048576)}' || { echo "[ABORT] rootfs 可用 <1G，synogear 解包可能撑爆"; exit 1; }
echo "  synogear ✔  rootfs 可用 $((AVAIL_K/1024)) MB ✔"

echo
echo "== 步骤 1：synogear 工具清单（只读）=="
synogear list 2>/dev/null | grep -iE "^(gcc|g\+\+|make|cmake|binutils)" | head -10
synogear list 2>/dev/null | grep -icE "gcc|make" >/dev/null || echo "  [WARN] 清单里未见 gcc/make——synogear 版本可能不带完整工具链，回传日志判读"

if [ $EXEC -eq 0 ]; then
    echo
    echo ">>> DRY-RUN 完成。确认后: bash $0 --execute"
    exit 0
fi

echo
echo "== 步骤 2：synogear install（幂等）=="
if [ -x /usr/local/bin/make ] && [ -x /usr/local/bin/gcc ]; then
    echo "  已解出（/usr/local/bin/make+gcc 在），跳过 install"
else
    synogear install 2>&1 | tail -5
fi

echo
echo "== 步骤 3：工具就位核验 =="
for t in gcc g++ make; do
    P=$(command -v $t || echo "仍缺")
    echo "  $t: $P"
done
command -v make >/dev/null && command -v gcc >/dev/null || {
    echo "[FAIL] make/gcc 仍缺——synogear 不含完整工具链，需转 Entware 方案（回传日志）"
    exit 1
}

echo
echo "== 步骤 4：npm install 重跑（volume2 本体）=="
cd "$PKG" || { echo "[ABORT] cd 失败"; exit 1; }
export PATH="/volume1/hermes-data/node-runtime/v24.22.2/bin:$PATH"
# 只补编译缺的：--no-optional 跳过可选项；node-pty 会重编译
npm install --no-audit --no-fund 2>&1 | tail -12
NRC=${PIPESTATUS[0]}
echo "npm install rc=$NRC"
[ $NRC -ne 0 ] && echo "  [WARN] 仍失败——回传日志（可能 node v24 ABI 或 C++ 版本问题）"

echo
echo "== 步骤 5：node-pty 产物核验 =="
PTY="$PKG/node_modules/node-pty/build/Release/pty.node"
if [ -f "$PTY" ]; then
    echo "  [OK] pty.node 已编译: $(ls -la "$PTY" | awk '{print $5}') bytes"
else
    echo "  [WARN] pty.node 不存在——编译未产出"
fi

echo
echo "== 步骤 6：hermes --tui 冒烟（15s 超时试跑）=="
timeout 15 hermes --tui </dev/null >/tmp/tui-smoke.out 2>&1
SRC=$?
echo "  退出码: $SRC（timeout 杀掉=124 属正常——说明 TUI 进了交互界面没退出）"
echo "  输出尾部:"
tail -5 /tmp/tui-smoke.out | sed 's/^/    /'
grep -q "npm install failed" /tmp/tui-smoke.out && echo "  [FAIL] 仍在报 npm install failed" || echo "  [OK] 无 npm install failed 字样"
rm -f /tmp/tui-smoke.out

echo
echo "== 完成 $(date) =="
echo "最终确认（Boss 手动）：跑 hermes --tui 进界面即收官。"
echo "可选（Boss 决定）：synogear remove  # 回收 /usr/local 工具链空间；TUI 重装依赖时再装回"
exit 0
