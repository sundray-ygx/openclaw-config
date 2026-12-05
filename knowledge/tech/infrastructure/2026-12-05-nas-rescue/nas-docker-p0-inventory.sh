#!/bin/bash
# =============================================================================
# nas-docker-p0-inventory.sh — Docker 恢复 P0 只读盘点
# 全程只读，不动任何服务/文件。在 NAS root 下执行：
#   bash nas-docker-p0-inventory.sh 2>&1 | tee /volume2/RESCUE_FROM_VOL1/logs/docker-p0-$(date +%H%M).txt
# =============================================================================
set -u

HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)"; exit 1; }

echo "=============================================================="
echo "Docker P0 只读盘点  $(date)"
echo "=============================================================="

echo "===1 Docker 套件形态（DSM 7.2: ContainerManager 或 Docker）==="
ls -d /var/packages/Docker /var/packages/ContainerManager 2>/dev/null
for pkg in Docker ContainerManager; do
    [ -d "/var/packages/$pkg" ] && {
        echo "--- $pkg 状态 ---"
        synoservicectl --status "pkgctl-$pkg" 2>&1 || systemctl status "pkgctl-$pkg" --no-pager 2>&1 | head -5
        echo "--- $pkg etc 目录 ---"
        ls /var/packages/$pkg/etc/ 2>/dev/null
        [ -f /var/packages/$pkg/etc/dockerd.json ] && cat /var/packages/$pkg/etc/dockerd.json
    }
done

echo
echo "===2 dockerd 进程与 docker CLI==="
ps aux | grep dockerd | grep -v grep || echo "dockerd 无进程"
docker version 2>&1 | head -8 || echo "docker CLI 不可用"
systemctl list-units 2>/dev/null | grep -i docker | head -5

echo
echo "===3 daemon 配置现状==="
[ -f /etc/docker/daemon.json ] && cat /etc/docker/daemon.json || echo "无 /etc/docker/daemon.json"

echo
echo "===4 volume1/@docker 盘点（ro 读安全）==="
ls /volume1/@docker/ 2>/dev/null
echo "--- 体量（顶层，可能慢，30s 超时保护）---"
timeout 30 du -sh /volume1/@docker 2>/dev/null || echo "du 超时（预期内，大目录）"
timeout 20 du -sh /volume1/@docker/* 2>/dev/null | head -10

echo
echo "===5 volume1/docker bind 数据盘点==="
ls /volume1/docker/ 2>/dev/null
timeout 30 du -sh /volume1/docker/* 2>/dev/null

echo
echo "===6 docker-config-export 内容（容器定义参考）==="
ls -la /volume1/hermes-data/docker-config-export/ 2>/dev/null
for f in /volume1/hermes-data/docker-config-export/*.json /volume1/hermes-data/docker-config-export/*.txt; do
    [ -f "$f" ] && { echo "--- $f（头 40 行）---"; head -40 "$f"; }
done

echo
echo "===7 volume2 空间与新位置规划==="
df -h /volume2
ls -d /volume2/docker /volume2/@docker 2>/dev/null || echo "（目标位尚不存在，正常）"

echo
echo "===8 容器数据应急包核对（vaultwarden.tar）==="
ls -la /volume2/RESCUE_FROM_VOL1/data/vaultwarden.tar 2>/dev/null

echo
echo "===9 端口占用现状（哪些业务端口还活着）==="
ss -tlnp 2>/dev/null | grep -E ":(3000|3011|8096|8080|3300|8443|9090)" || echo "无相关业务端口在听"

echo "=============================================================="
echo "P0 盘点完成 $(date)"
echo "=============================================================="
