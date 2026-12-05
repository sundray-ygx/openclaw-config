#!/bin/bash
# =============================================================================
# hermes-tui-diag.sh — hermes --tui npm install failed 只读诊断
# 假设：TUI node_modules 在 volume1 的 hermes-agent 包内（ro），npm install 写不进去。
# 全程只读。在 NAS root 下执行：bash hermes-tui-diag.sh
# =============================================================================
set -u
[ "$(uname -n)" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机"; exit 1; }

echo "=============================================================="
echo "hermes TUI 诊断（只读）  $(date)"
echo "=============================================================="

echo "===1 hermes wrapper 入口内容==="
cat /usr/local/bin/hermes

echo
echo "===2 本体目录与 venv 指向==="
ls -ld /usr/local/lib/hermes-agent /usr/local/lib/hermes-agent-v0.19.0 2>/dev/null
ls /usr/local/lib/hermes-agent-v0.19.0/ 2>/dev/null | head -15

echo
echo "===3 TUI node_modules 现状（本体在哪，node_modules 在哪）==="
find /usr/local/lib/hermes-agent-v0.19.0 -maxdepth 3 -name "node_modules" -type d 2>/dev/null | head -5
for d in $(find /usr/local/lib/hermes-agent-v0.19.0 -maxdepth 3 -name "node_modules" -type d 2>/dev/null | head -3); do
    echo "--- $d ---"
    ls "$d" 2>/dev/null | wc -l | xargs echo "  条目数:"
    # 抽查一个依赖是否完整
    ls "$d" 2>/dev/null | head -3
done

echo
echo "===4 /root/.hermes 下有无 TUI 相关 node_modules==="
find /root/.hermes -maxdepth 2 -name "node_modules" -type d 2>/dev/null | head -5

echo
echo "===5 volume1 挂载参数（ro 实锤）==="
grep "/volume1" /proc/mounts | head -3

echo
echo "===6 npm/node 可用性==="
which node npm 2>/dev/null
node --version 2>/dev/null
npm --version 2>/dev/null

echo
echo "===7 复现 npm install 失败（verbose，指向本体目录试探写权限——只 dry-run）==="
TUI_DIR=""
for cand in /usr/local/lib/hermes-agent-v0.19.0/runtime/hermes-agent /usr/local/lib/hermes-agent-v0.19.0; do
    [ -f "$cand/package.json" ] && TUI_DIR="$cand" && break
done
echo "TUI_DIR=$TUI_DIR"
[ -n "$TUI_DIR" ] && {
    echo "--- 目录写权限测试（touch 试探后即删）---"
    touch "$TUI_DIR/.rw-test" 2>&1 && { echo "  可写 ✔"; rm -f "$TUI_DIR/.rw-test"; } || echo "  不可写（ro）✘"
    echo "--- package.json 头 15 行 ---"
    head -15 "$TUI_DIR/package.json" 2>/dev/null
}

echo
echo "===8 gateway 进程健康（对照组：python 侧正常）==="
python3 -c "import json;d=json.load(open('/root/.hermes/gateway_state.json'));print('gateway:',d.get('gateway_state'),'pid:',d.get('pid'))" 2>/dev/null

echo
echo "===9 磁盘空间（npm 临时目录所在 fs）==="
df -h /tmp /root 2>/dev/null | grep -v Filesystem

echo "=============================================================="
echo "诊断完成——把全部输出发给 ECS 小群"
echo "=============================================================="
