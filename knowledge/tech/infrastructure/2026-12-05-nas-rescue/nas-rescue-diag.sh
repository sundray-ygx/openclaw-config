#!/bin/bash
# =============================================================================
# nas-rescue-diag.sh  —  群晖 NAS 存储池损毁 · P0 阶段A：只读诊断
# -----------------------------------------------------------------------------
# 用途：在【不对源卷做任何写操作】的前提下，采集存储拓扑/挂载/SMART/内核错误，
#       供 Hermes 定性（物理坏道 / 文件系统损坏 / 掉电 / 接触不良 / 盘失效）。
#
# 执行方式（二选一）：
#   方式1 SSH：控制面板→终端机和 SNMP→启用SSH；ssh 管理员@NAS，sudo -i，
#          bash /volume2/nas-rescue-diag.sh
#   方式2 任务计划：DSM 控制面板→任务计划→新增→计划的任务→用户定义脚本→
#          用户选 root→任务设置里填：bash /volume2/nas-rescue-diag.sh
#          （运行后到 /volume2 取报告文件）
#
# 本脚本 100% 只读：不挂载/不重挂、不 touch、不 fsck、不修复、不重启。
# 唯一写入：把本报告 tee 到 /volume2/rescue-diag-<时间戳>.txt（若 /volume2
#          不可写则退回 /tmp，tmpfs 内存，当次有效）。
# =============================================================================

set -u

# ---------- 基础 ----------
TS=$(date +%Y%m%d-%H%M%S)
REPORT=""
if [ -d /volume2 ] && [ -w /volume2 ]; then
    REPORT="/volume2/rescue-diag-${TS}.txt"
else
    REPORT="/tmp/rescue-diag-${TS}.txt"
fi

# 同时输出到屏幕和报告
exec > >(tee "$REPORT") 2>&1

# 带超时执行（防坏盘 I/O 卡死整个诊断）；DSM 无 timeout 则裸跑
_to() {
    if command -v timeout >/dev/null 2>&1; then
        timeout "$@"
    else
        shift 2
        "$@"
    fi
}

line() { echo; echo "==================== $1 ===================="; }

echo "############################################################"
echo "# NAS RESCUE 只读诊断报告"
echo "# 时间     : $(date)"
echo "# 主机     : $(uname -n)"
echo "# 执行者   : $(whoami) (EUID=$(id -u))"
echo "# 报告文件 : $REPORT"
if [ "$(id -u)" -ne 0 ]; then
    echo "# [警告] 当前不是 root：fdisk/smartctl/dmesg 等可能采集不全，建议 sudo -i 重跑"
fi
echo "############################################################"

# ---------- 1. 系统版本 ----------
line "1. 系统 / 型号"
[ -f /etc.defaults/VERSION ] && cat /etc.defaults/VERSION
uname -a
uptime
echo "--- loadavg / 内存 ---"
cat /proc/loadavg
free -m 2>/dev/null | head -3
echo "--- 处于 D 状态（不可中断睡眠，多为卡IO）的进程 ---"
ps aux 2>/dev/null | awk 'NR==1 || $8 ~ /D/ {print}' | head -20

# ---------- 2. 磁盘与分区拓扑 ----------
line "2. 磁盘 / 分区拓扑"
echo "--- /proc/partitions ---"
cat /proc/partitions
echo "--- lsblk（若有）---"
command -v lsblk >/dev/null 2>&1 && lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT 2>&1
echo "--- fdisk -l ---"
_to 30 fdisk -l 2>&1 | head -200
echo "--- /sys/block 中的物理盘 ---"
for b in /sys/block/sd* /sys/block/hd* /sys/block/nvme* /sys/block/sg*; do
    [ -e "$b" ] || continue
    n=$(basename "$b")
    case "$n" in sd*|hd*) [ -f "$b/removable" ] && echo "$n removable=$(cat $b/removable) size=$(cat $b/size)" ;;
        nvme*) echo "$n (nvme) size=$(cat $b/size)" ;;
    esac
done

# ---------- 3. md / lvm / btrfs / 挂载 ----------
line "3. RAID(md) / LVM / 文件系统 / 挂载"
echo "--- /proc/mdstat ---"
cat /proc/mdstat
echo "--- mdadm 详情（若有）---"
if command -v mdadm >/dev/null 2>&1; then
    mdadm --detail --scan 2>&1
    for md in /dev/md?; do
        [ -e "$md" ] && { echo ">>> $md"; mdadm --detail "$md" 2>&1 | head -40; }
    done
fi
echo "--- mount 中 volume/md/lvm 相关（注意 rw/ro）---"
mount 2>/dev/null | grep -Ei "volume|/dev/md|/dev/vg|mapper" 
echo "--- df -k（文件系统类型见上方 mount 记录）---"
df -k 2>/dev/null | grep -vE "tmpfs|devtmpfs|debugfs|cgroup" | head -40
echo "--- btrfs 视图（若文件系统为 btrfs，只读命令）---"
if command -v btrfs >/dev/null 2>&1; then
    btrfs filesystem show 2>&1 | head -40
    _to 20 btrfs filesystem usage /volume1 2>&1 | head -30
fi
echo "--- LVM（若有）---"
command -v lvs >/dev/null 2>&1 && { lvs 2>&1; vgs 2>&1; pvs 2>&1; }
echo "--- Synology 存储池元数据目录 /etc/space ---"
ls -la /etc/space/ 2>&1
for f in /etc/space/*; do [ -f "$f" ] && { echo ">>> $f"; head -c 2000 "$f" 2>&1; echo; }; done

# ---------- 4. volume1 / volume2 状态 ----------
line "4. 源卷 volume1 / 目标卷 volume2 状态"
for v in /volume1 /volume2; do
    echo "--- $v ---"
    _to 15 ls -ld "$v" 2>&1
    mnt=$(grep -E "[[:space:]]${v}[[:space:]]" /proc/mounts 2>/dev/null | head -2)
    if [ -n "$mnt" ]; then
        echo "挂载记录: $mnt"
        echo "$mnt" | grep -q "[[:space:]]ro[,.]" && echo ">> 挂载为【只读】" || echo ">> 挂载为【读写 rw】（脚本全程不会写它）"
    else
        echo ">> $v 当前【未挂载】"
    fi
    df -k "$v" 2>&1 | head -3
done
echo "--- volume2 可写性（在目标卷写测试文件，正常）---"
if [ -d /volume2 ]; then
    if ( _to 10 sh -c 'echo ok > /volume2/.rescue_write_test' ) 2>/dev/null; then
        echo "volume2 可写"
        rm -f /volume2/.rescue_write_test
    else
        echo ">> volume2 不可写（请在回报中注明）"
    fi
fi

# ---------- 5. volume1 顶层清单与体量 ----------
line "5. volume1 顶层条目与体量（坏盘上元数据扫描，逐项 90s 超时保护）"
echo "--- 顶层清单 ---"
_to 30 ls -lah /volume1/ 2>&1 | head -100
echo "--- 各条目体量 du（仅读元数据；卡住的条目会被超时跳过，本身就是坏道线索）---"
i=0
while IFS= read -r name; do
    [ -z "$name" ] && continue
    i=$((i+1))
    _to 90 du -sh "/volume1/$name" 2>&1
done < <(_to 30 ls -A /volume1/ 2>/dev/null)
echo "顶层条目数: $i"

# ---------- 6. 全部物理盘 SMART ----------
line "6. 物理盘 SMART（源盘状态决定抢救策略激进程度）"
SMARTCTL=""
for p in /usr/syno/bin/smartctl /usr/local/sbin/smartctl /usr/sbin/smartctl /sbin/smartctl smartctl; do
    if command -v "$p" >/dev/null 2>&1; then SMARTCTL="$p"; break; fi
done
echo "smartctl 路径: ${SMARTCTL:-未找到（Syno SMART 见本节末尾兜底）}"
if [ -n "$SMARTCTL" ]; then
    for d in /dev/sd? /dev/hd?; do
        [ -e "$d" ] || continue
        echo ">>>>>>>>>>>>>>>> $d <<<<<<<<<<<<<<<<"
        _to 40 "$SMARTCTL" -H -i "$d" 2>&1 | grep -vE "^$" | head -25
        echo "--- $d SMART 属性（关注 5/197/198/199/C7 等原始值）---"
        _to 40 "$SMARTCTL" -A "$d" 2>&1 | head -80
    done
    for d in /dev/nvme?n?; do
        [ -e "$d" ] || continue
        echo ">>>>>>>>>>>>>>>> $d (NVMe) <<<<<<<<<<<<<<<<"
        _to 40 "$SMARTCTL" -H -A -d nvme "$d" 2>&1 | head -50
    done
else
    echo "--- 兜底：Synology 原生 syno_hdd_util（输出格式随DSM版本不同，失败可忽略）---"
    for d in /dev/sata? /dev/sd?; do
        [ -e "$d" ] || continue
        echo ">>> $d"
        _to 30 syno_hdd_util --smart_get_summary "$d" 2>&1 | head -30
    done
fi

# ---------- 7. 内核 I/O 错误记录 ----------
line "7. 内核错误日志（medium error / I/O error / ata / reset）"
echo "--- dmesg 关键字统计 ---"
if _to 20 dmesg >/tmp/.rescue_dmesg 2>/dev/null; then
    echo "medium error 行数 : $(grep -ic 'medium error' /tmp/.rescue_dmesg)"
    echo "I/O error 行数    : $(grep -ic 'I/O error' /tmp/.rescue_dmesg)"
    echo "ata/link reset    : $(grep -icE 'ata.*(reset|exception|failed link)' /tmp/.rescue_dmesg)"
    echo "buffer I/O error  : $(grep -ic 'buffer i/o error' /tmp/.rescue_dmesg)"
    echo "--- 相关明细（末 80 行）---"
    grep -iE "medium error|i/o error|ata[0-9]|buffer i/o|end_request|blk_update|md/raid|btrfs.*error|ext4.*error" /tmp/.rescue_dmesg | tail -80
    rm -f /tmp/.rescue_dmesg
else
    echo "dmesg 不可读（非root？），尝试 /var/log/messages"
fi
echo "--- /var/log/messages 中的磁盘错误（末50条）---"
_to 15 sh -c 'grep -iE "medium error|i/o error|ata[0-9].*error|md/raid|btrfs.*(error|corrupt)" /var/log/messages 2>/dev/null | tail -50'
echo "--- /var/log 列表 ---"
ls -la /var/log/ 2>&1 | head -25

# ---------- 8. USB / 外接盘（P1 异地副本预案用） ----------
line "8. USB 与外接设备（为 P1 外接盘预案摸底）"
_to 10 lsusb 2>&1
_to 10 cat /proc/scsi/scsi 2>&1 | head -30

# ---------- 9. 网络（确认 SSH/FileStation 回传通道） ----------
line "9. 网络与服务（仅监听口）"
_to 10 netstat -tlnp 2>/dev/null | grep -E ":22 |:5000|:5005|:5006" 

echo
echo "############################################################"
echo "# 诊断采集结束。请将以下文件完整回传给 Hermes："
echo "#   $REPORT"
echo "# 在 File Station 中位于 /volume2 或 /tmp；或直接 cat 全文复制。"
echo "# 注意：本脚本未对 volume1 做任何写/修复/重启操作。"
echo "############################################################"
