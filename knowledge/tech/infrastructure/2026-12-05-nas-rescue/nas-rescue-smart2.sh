#!/bin/bash
# =============================================================================
# nas-rescue-smart2.sh — 阶段B补采：双盘 SMART（正确设备名 /dev/sataN）+
#   btrfs 设备统计 + 坏文件 ino 723 定位 + dmesg UNC 增量。
# 100% 只读。唯一写入：报告到 /volume2（不可写退 /tmp）。
# 执行：sudo -i 后  bash /volume2/nas-rescue-smart2.sh
# =============================================================================
set -u
TS=$(date +%Y%m%d-%H%M%S)
if [ -d /volume2 ] && [ -w /volume2 ]; then
    REPORT="/volume2/rescue-smart2-${TS}.txt"
else
    REPORT="/tmp/rescue-smart2-${TS}.txt"
fi
exec > >(tee "$REPORT") 2>&1

_to() {
    if command -v timeout >/dev/null 2>&1; then timeout "$@"; else shift 2; "$@"; fi
}
line() { echo; echo "==================== $1 ===================="; }

echo "##### NAS RESCUE SMART补采  $(date)  host=$(uname -n) EUID=$(id -u) #####"
[ "$(id -u)" -ne 0 ] && echo "[警告] 非 root，smartctl/inode-resolve 可能失败，建议 sudo -i"

SMARTCTL=""; for p in /usr/syno/bin/smartctl /usr/local/sbin/smartctl /usr/sbin/smartctl /sbin/smartctl smartctl; do
    command -v "$p" >/dev/null 2>&1 && { SMARTCTL="$p"; break; }
done
echo "smartctl = ${SMARTCTL:-未找到}"

# ---------- 1. 双盘 SMART（DSM 设备名 /dev/sataN；备选 /dev/sgN） ----------
for d in /dev/sata1 /dev/sata2; do
    [ -e "$d" ] || { echo "$d 不存在，跳过"; continue; }
    line "SMART 概览 $d"
    _to 60 "$SMARTCTL" -H -i "$d" 2>&1 | grep -vE "^$" | head -30
    line "SMART 属性 $d（重点 5/197/198/199/1/7）"
    _to 60 "$SMARTCTL" -A "$d" 2>&1 | head -90
    line "SMART 错误日志 $d"
    _to 60 "$SMARTCTL" -l error "$d" 2>&1 | head -40
done

# ---------- 2. 兜底：Synology 原生工具摘要 ----------
line "syno_hdd_util 摘要（兜底）"
for d in /dev/sata1 /dev/sata2; do
    [ -e "$d" ] || continue
    echo ">>> $d"
    _to 40 syno_hdd_util --smart_get_summary "$d" 2>&1 | head -30
    echo "--- 健康/温度等二级信息（若支持）---"
    _to 40 syno_hdd_util --smart_get_health "$d" 2>&1 | head -20
done

# ---------- 3. btrfs 设备错误计数 + 坏文件定位（纯只读） ----------
line "btrfs device stats（read/write/flush/corruption/generation 错误）"
BTRFS=""; for p in /usr/syno/bin/btrfs /usr/sbin/btrfs /sbin/btrfs btrfs; do
    command -v "$p" >/dev/null 2>&1 && { BTRFS="$p"; break; }
done
echo "btrfs = ${BTRFS:-未找到}"
if [ -n "$BTRFS" ]; then
    _to 30 "$BTRFS" device stats /volume1 2>&1
    _to 30 "$BTRFS" device stats /volume2 2>&1
    echo "--- 定位 ino 723（02:25 读错被纠正的文件），ro 下只读解析 ---"
    _to 60 "$BTRFS" inspect-internal inode-resolve -v 723 /volume1 2>&1 | head -10
fi

# ---------- 4. md2 现状 + dmesg UNC 增量（对比 10:16 基线：I/O err=2） ----------
line "md / 内核错误增量"
grep -E "^md2|^md3" /proc/mdstat
if _to 20 dmesg >/tmp/.rs_dmesg 2>/dev/null; then
    echo "medium error 行数 : $(grep -ic 'medium error' /tmp/.rs_dmesg)   （10:16 基线=0）"
    echo "I/O error 行数    : $(grep -ic 'I/O error' /tmp/.rs_dmesg)   （10:16 基线=2）"
    echo "ata UNC           : $(grep -c 'UNC' /tmp/.rs_dmesg)"
    echo "read unc 扇区     :"
    grep -oE "read unc at [0-9]+" /tmp/.rs_dmesg | sort -u
    echo "--- 10:16 之后新增的 ata/btrfs/md2 错误（若有）---"
    grep -iE "ata2|sata2|cryptvol_1|md2" /tmp/.rs_dmesg | tail -25
    rm -f /tmp/.rs_dmesg
fi

line "磁盘当前 IO 压力快照"
cat /proc/loadavg
ps aux 2>/dev/null | awk 'NR==1 || $8 ~ /D/' | head -10

# ---------- 5. 体量补采：首采被超时跳过的条目 + homes 二级细分（为第一批精选定量） ----------
line "首采缺失条目体量（hermes-data / @appdata 等）"
for n in hermes-data @appdata; do
    if [ -e "/volume1/$n" ]; then
        _to 120 du -sh "/volume1/$n" 2>&1
    else
        echo "/volume1/$n 不存在"
    fi
done

line "homes 二级细分（每个用户目录体量，逐项120s超时）"
_to 30 ls -la /volume1/homes/ 2>&1 | head -30
while IFS= read -r u; do
    [ -z "$u" ] && continue
    _to 120 du -sh "/volume1/homes/$u" 2>&1
done < <(_to 30 ls -A /volume1/homes/ 2>/dev/null)

line "homes 内各用户的三级大目录（限深2，只看大头）"
while IFS= read -r u; do
    [ -z "$u" ] && continue
    echo ">>> /volume1/homes/$u 下级："
    while IFS= read -r sub; do
        [ -z "$sub" ] && continue
        _to 90 du -sh "/volume1/homes/$u/$sub" 2>&1
    done < <(_to 20 ls -A "/volume1/homes/$u" 2>/dev/null)
done < <(_to 30 ls -A /volume1/homes/ 2>/dev/null)

line "photo / books 二级体量（判断能否整目录进第一批）"
for n in photo books; do
    echo ">>> /volume1/$n 下级（仅大头，逐项90s）"
    while IFS= read -r sub; do
        [ -z "$sub" ] && continue
        _to 90 du -sh "/volume1/$n/$sub" 2>&1
    done < <(_to 20 ls -A "/volume1/$n" 2>/dev/null)
done

echo
echo "##### 补采结束，回传：$REPORT #####"
