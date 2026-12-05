#!/bin/bash
# =============================================================================
# docker-r22-diag.sh — v2.1 R2 失败后只读取证（1 分钟，零写入，定 v2.2 修复方案用）
# 取证五项：①ro 挂载范围 ②dockerd.json 真实路径 ③服务管理命令 ④服务单元名 ⑤后台 rm 进度
# 用法：bash docker-r22-diag.sh
# =============================================================================
set -u
HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)"; exit 1; }

echo "=============================================================="
echo "docker v2.2 取证（只读）  $(date)"
echo "=============================================================="

echo
echo "== ① ro 挂载范围（软链目录为何 EROFS）=="
mount 2>/dev/null | grep -E "var/packages|/volume[12]|rootfs|/ " | head -8
echo "-- 软链目录逐级可写试探（touch 后立即删，不动其他）--"
for d in /var/packages /var/packages/ContainerManager /var/packages/ContainerManager/var; do
    if touch "$d/.rwtest-v22" 2>/dev/null; then
        echo "  $d 可写"; rm -f "$d/.rwtest-v22"
    else
        echo "  $d 只读 (EROFS)"
    fi
done

echo
echo "== ② dockerd.json / daemon.json 真实路径 =="
for p in /var/packages/ContainerManager/etc/dockerd.json \
         /var/packages/ContainerManager/etc/docker/daemon.json \
         /usr/local/etc/docker/dockerd.json \
         /usr/local/etc/docker/daemon.json \
         /etc/docker/daemon.json \
         /var/packages/ContainerManager/var/docker.json; do
    [ -f "$p" ] && { echo "  找到: $p"; echo "  内容（脱敏前 20 行）:"; head -20 "$p" | sed 's/\("password"\| PASSWORD"\|mirror\)\(.*\)/\1: [REDACTED]/i' ; }
done
echo "-- 全盘搜 dockerd.json（限 var/packages 与 usr/local，深度 5）--"
find /var/packages/ContainerManager/etc /usr/local/etc /etc/docker -maxdepth 4 -name "*docker*.json" -o -maxdepth 4 -name "daemon.json" 2>/dev/null | head -10

echo
echo "== ③ 服务管理命令 =="
for c in synoservicectl systemctl synoservice pkgctl; do
    W=$(command -v $c 2>/dev/null) && echo "  $c → $W" || for p in /usr/syno/bin/$c /usr/local/bin/$c /bin/$c; do
        [ -x "$p" ] && echo "  $c → $p（不在 PATH）" && break
    done
done

echo
echo "== ④ ContainerManager 服务单元名 =="
(systemctl list-unit-files 2>/dev/null | grep -iE "container|docker" | head -5) || echo "  systemctl 不可用"
ls /usr/local/etc/rc.d/ 2>/dev/null | grep -iE "container|docker" | head -3
ls /var/packages/*/scripts/ 2>/dev/null | grep -iE "container" | head -3
echo "-- pkgctl 脚本存在性 --"
ls /var/packages/ContainerManager/scripts/start-stop-status 2>/dev/null && echo "  ✔ DSM 套件标准启停脚本在"

echo
echo "== ⑤ 后台 rm 进度（R1 的 170G 删除）=="
ps -ef 2>/dev/null | grep -E "rm -rf /volume2/@docker" | grep -v grep | head -2 && echo "  rm 仍在跑" || echo "  rm 已结束"
[ -f /volume2/RESCUE_FROM_VOL1/logs/residue-rm-*.log ] 2>/dev/null && tail -3 /volume2/RESCUE_FROM_VOL1/logs/residue-rm-*.log 2>/dev/null
ls -d /volume2/@docker 2>/dev/null && echo "  @docker 目录仍在（删除中或未完）" || echo "  @docker 已删净 ✔"
echo "-- volume2 实时可用空间（对比删除进度）--"
df -h /volume2 | tail -1

echo
echo "== ⑥ dockerd 当前状态与新根 =="
ps -ef | grep -v grep | grep dockerd | head -2 || echo "  dockerd 未跑（预期）"
ls -d /volume2/@docker-v2 2>/dev/null && btrfs subvolume show /volume2/@docker-v2 2>/dev/null | head -3
ls -l /var/packages/ContainerManager/var/docker 2>/dev/null

echo
echo "== 取证完成——回传给 ECS 小群 =="
