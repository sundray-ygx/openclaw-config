#!/bin/bash
# =============================================================================
# tui-gyp-diag.sh — node-pty 编译失败只读诊断（node-gyp 缺什么）
# 全程只读。bash tui-gyp-diag.sh
# =============================================================================
set -u
[ "$(uname -n)" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机"; exit 1; }

echo "=============================================================="
echo "node-pty/node-gyp 编译环境诊断（只读）  $(date)"
echo "=============================================================="

echo "===1 编译工具链==="
for t in gcc g++ cc make cmake; do
    P=$(command -v $t 2>/dev/null || echo "缺")
    echo "  $t: $P"
done

echo
echo "===2 python 给 node-gyp 用==="
command -v python3 && python3 --version 2>&1 | head -1
command -v python && python --version 2>&1 | head -1

echo
echo "===3 DSM 内置工具包（synogear / semi-Euler）==="
ls /usr/local/bin/ 2>/dev/null | grep -iE "synogear|gcc|make" | head -5
ls /usr/local/etc/synogear* 2>/dev/null || echo "  无 synogear 标记文件"
command -v synogear && echo "  synogear 命令存在（DSM 内置诊断工具集，可临时解出 gcc/make）" || echo "  无 synogear 命令"

echo
echo "===4 Entware/opkg==="
command -v opkg && opkg print-architecture 2>/dev/null | head -2 || echo "  无 opkg（Entware 未装）"
ls /opt/bin/opkg 2>/dev/null || true

echo
echo "===5 npm 完整错误日志尾部（40 行）==="
LOG=$(ls -t /root/.npm/_logs/*debug-0.log 2>/dev/null | head -1)
echo "  日志: $LOG"
[ -n "$LOG" ] && tail -40 "$LOG"

echo
echo "===6 node-pty 需要的完整构建链（node-gyp which 找的程序）==="
echo "  node-gyp v12 依赖: python3 + make + gcc/g++（C++20 部分）"
echo "  内核版本（影响 node-pty ABI 无关，纯用户态）: $(uname -r)"

echo
echo "===7 node/npm 精确版本与 node-gyp 兼容性==="
node --version 2>/dev/null
npm --version 2>/dev/null
echo "  注: node v24 较新，node-pty 1.1.0 官方支持列表可能不含 v24——但报错是工具缺失不是 ABI"

echo "=============================================================="
echo "诊断完成——回传给 ECS 小群"
echo "=============================================================="
