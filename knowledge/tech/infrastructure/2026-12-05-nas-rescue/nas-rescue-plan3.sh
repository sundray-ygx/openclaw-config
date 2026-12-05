#!/bin/bash
# =============================================================================
# nas-rescue-plan3.sh — 阶段C前置：为“删 volume2 腾空间 + volume1 精选”取证
#   1) volume2 顶层/共享目录体量  2) volume2 btrfs 子卷与快照（删文件能否释放空间）
#   3) volume2 大目录二级细分（判定可删项）  4) volume1 images/highlights/@iSCSI/hermes-data 定性
#   5) 回收站/共享文件夹清单  6) dmesg 错误增量基线
# 100% 只读：du/ls/btrfs list-show/synoshare，无任何删除/写入/挂载动作。
# 唯一写入：报告 /volume2（不可写退 /tmp）。
# 执行：sudo -i 后 bash /volume2/nas-rescue-plan3.sh
# =============================================================================
set -u
TS=$(date +%Y%m%d-%H%M%S)
if [ -d /volume2 ] && [ -w /volume2 ]; then
    REPORT="/volume2/rescue-plan3-${TS}.txt"
else
    REPORT="/tmp/rescue-plan3-${TS}.txt"
fi
exec > >(tee "$REPORT") 2>&1

_to() {
    if command -v timeout >/dev/null 2>&1; then timeout "$@"; else shift 2; "$@"; fi
}
line() { echo; echo "==================== $1 ===================="; }

echo "##### NAS RESCUE 规划取证(plan3)  $(date)  host=$(uname -n) EUID=$(id -u) #####"

BTRFS=""; for p in /usr/syno/bin/btrfs /usr/sbin/btrfs /sbin/btrfs btrfs; do
    command -v "$p" >/dev/null 2>&1 && { BTRFS="$p"; break; }
done

# ---------- 1. volume2 顶层清单 + 体量 ----------
line "volume2 顶层清单"
_to 30 ls -lah /volume2/ 2>&1 | head -80
line "volume2 顶层各条目体量（逐项120s超时）"
while IFS= read -r n; do
    [ -z "$n" ] && continue
    _to 120 du -sh "/volume2/$n" 2>&1
done < <(_to 30 ls -A /volume2/ 2>/dev/null)

# ---------- 2. volume2 btrfs 子卷 / 快照（决定删除后空间是否真的释放） ----------
line "volume2 btrfs 子卷与快照列表"
if [ -n "$BTRFS" ]; then
    _to 60 "$BTRFS" subvolume list /volume2 2>&1 | head -120
    echo "--- 子卷数量统计 ---"
    _to 60 "$BTRFS" subvolume list /volume2 2>/dev/null | wc -l
    echo "--- qgroup 占用（若开了 quota，可看各子卷/快照占用）---"
    _to 30 "$BTRFS" qgroup show -h /volume2 2>&1 | head -60
    echo "--- volume2 文件占用与释放预估 ---"
    _to 30 "$BTRFS" filesystem usage /volume2 2>&1 | head -30
else
    echo "btrfs 工具未找到"
fi
echo "--- 查找 DSM 快照目录痕迹 ---"
_to 20 ls -lah /volume2/#snapshot /volume2/@snapshot /volume2/@sharesnap 2>&1 | head -30
_to 20 ls -lah "/volume2/@appdata" 2>&1 | head -30

# ---------- 3. volume2 大目录二级细分（可删项判定） ----------
for n in media surveillance 迅雷 百度云 个人资料; do
    line "volume2/$n 二级体量（逐项90s）"
    if [ -e "/volume2/$n" ]; then
        _to 30 ls -lah "/volume2/$n" 2>&1 | head -40
        while IFS= read -r sub; do
            [ -z "$sub" ] && continue
            _to 90 du -sh "/volume2/$n/$sub" 2>&1
        done < <(_to 20 ls -A "/volume2/$n" 2>/dev/null)
    else
        echo "/volume2/$n 不存在（可能是 @appdata/ContainerManager 映射的共享）"
    fi
done

# 共享文件夹真实落点（DSM 共享可能在 @appdata/ContainerManager/all_shares）
line "ContainerManager all_shares 下的卷归属与体量"
AS="/volume1/@appdata/ContainerManager/all_shares"
[ -d "$AS" ] || AS="/volume2/@appdata/ContainerManager/all_shares"
for n in media surveillance 迅雷 百度云 个人资料; do
    if [ -e "/volume2/@appdata/ContainerManager/all_shares/$n" ]; then
        echo ">>> volume2 侧共享: $n"
        _to 90 du -sh "/volume2/@appdata/ContainerManager/all_shares/$n" 2>&1
    fi
done

# ---------- 4. volume1 待定性大目录（只读 ls 结构，不全量 du） ----------
line "volume1/images 顶层结构（判断是图片库还是镜像，前60项）"
_to 30 ls -lah /volume1/images/ 2>&1 | head -60
line "volume1/homes/ygx/highlights 结构（判断是否 AI 生成可重建）"
_to 30 ls -lah /volume1/homes/ygx/highlights/ 2>&1 | head -40
line "volume1/@iSCSI 内容（LUN 文件）"
_to 30 ls -lah /volume1/@iSCSI/ 2>&1 | head -30
line "volume1/hermes-data 一级体量（长超时240s）"
while IFS= read -r sub; do
    [ -z "$sub" ] && continue
    _to 240 du -sh "/volume1/hermes-data/$sub" 2>&1
done < <(_to 20 ls -A /volume1/hermes-data/ 2>/dev/null)

# ---------- 5. 回收站与共享文件夹清单 ----------
line "两卷回收站（#recycle 占用，可清空腾空间，属删除候选）"
for v in /volume1 /volume2; do
    echo ">>> $v/#recycle"
    [ -e "$v/#recycle" ] && _to 120 du -sh "$v/#recycle" 2>&1 || echo "  无回收站目录"
done
line "DSM 共享文件夹清单与所在卷"
for c in /usr/syno/sbin/synoshare /usr/sbin/synoshare synoshare; do
    if command -v "$c" >/dev/null 2>&1; then
        _to 20 "$c" --enum 2>&1 | head -60
        break
    fi
done
echo "--- smb 共享配置卷路径（备份视角）---"
_to 15 sh -c 'grep -iE "path|comment" /etc/samba/smb.share.conf 2>/dev/null | head -60'

# ---------- 6. 当前空间与错误基线 ----------
line "空间与内核错误基线"
df -k /volume1 /volume2 2>&1
if _to 20 dmesg >/tmp/.p3_dmesg 2>/dev/null; then
    echo "I/O error 行数 : $(grep -ic 'I/O error' /tmp/.p3_dmesg)  （10:41 基线=2）"
    echo "ata UNC       : $(grep -c 'UNC' /tmp/.p3_dmesg)"
    echo "--- 若有新增 UNC 扇区（去重）---"
    grep -oE "read unc at [0-9]+" /tmp/.p3_dmesg | sort -u
    rm -f /tmp/.p3_dmesg
fi
cat /proc/loadavg

echo
echo "##### plan3 取证结束，回传：$REPORT #####"
