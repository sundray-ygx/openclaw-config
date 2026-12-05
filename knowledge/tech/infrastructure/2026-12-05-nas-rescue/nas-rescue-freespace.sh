#!/bin/bash
# =============================================================================
# nas-rescue-freespace.sh — 阶段C-1：volume2 腾空间（杠杆①清回收站 + 杠杆②删10-30快照）
# -----------------------------------------------------------------------------
# 安全设计：
#   · 默认 DRY-RUN，只打印将删什么 + 当前 df，不做任何删除
#   · 真正删除必须显式加 --execute
#   · 删除目标为【硬编码白名单】，脚本拒绝任何白名单外路径
#   · 只操作 /volume2（好盘 sata1）；对 /volume1 零动作
#   · 每步执行后打印 df，达到目标空闲立即停止，不连带多删
#   · 不执行 btrfs balance（抢救期避免额外 IO）
#
# 执行方式（sudo -i 后）：
#   1) 先看：   bash /volume2/nas-rescue-freespace.sh
#   2) 再真删： bash /volume2/nas-rescue-freespace.sh --execute
# =============================================================================

set -u

# ---------- 守卫 1：主机 ----------
HOST=$(uname -n)
if [ "$HOST" != "enjoysynology" ]; then
    echo "[ABORT] 当前主机不是 NAS（$HOST），拒绝执行"
    exit 1
fi

# ---------- 守卫 2：root ----------
if [ "$(id -u)" -ne 0 ]; then
    echo "[ABORT] 需 root 权限，请先 sudo -i"
    exit 1
fi

# ---------- 守卫 3：volume2 必须挂载为 rw，且文件系统为 btrfs ----------
# 注意：/proc/mounts 字段顺序为  device mountpoint fstype options dump pass
#       第 3 列=fstype，第 4 列=options。btrfs 是"类型"不是"选项"，必须分开取。
VOL=/volume2
VOL_FSTYPE=$(awk '$2=="/volume2"{print $3; exit}' /proc/mounts)
VOL_OPTS=$(awk   '$2=="/volume2"{print $4; exit}' /proc/mounts)

if [ -z "$VOL_FSTYPE" ]; then
    echo "[ABORT] $VOL 未挂载（/proc/mounts 无记录），拒绝执行"
    exit 1
fi

case ",$VOL_OPTS," in
    *,rw,*) : ;;
    *) echo "[ABORT] $VOL 未以 rw 挂载（opts=$VOL_OPTS），拒绝执行"; exit 1 ;;
esac

if [ "$VOL_FSTYPE" != "btrfs" ]; then
    echo "[ABORT] $VOL 文件系统是 $VOL_FSTYPE，不是 btrfs，脚本按 btrfs 设计，拒绝执行"
    exit 1
fi

# ---------- 模式 ----------
EXEC=0
if [ "${1:-}" = "--execute" ]; then EXEC=1; fi

TS=$(date +%Y%m%d-%H%M%S)
LOG="/volume2/rescue-freespace-${TS}.log"

TARGET_KB=272629760   # 目标可用 260 GiB（放完 194G 核心数据后留 ~60G 缓冲）

# ---------- 白名单（唯一允许删除的目标） ----------
RECYCLES=(
    "/volume2/百度云/#recycle"
    "/volume2/media/#recycle"
)
SNAPS=(
    "/volume2/@sharesnap/media/GMT+08-2026.10.30-19.59.14"
    "/volume2/@sharesnap/百度云/GMT+08-2026.10.30-19.59.15"
    "/volume2/@sharesnap/迅雷/GMT+08-2026.10.30-19.59.17"
    "/volume2/@sharesnap/surveillance/GMT+08-2026.10.30-19.59.18"
)

# ---------- 工具函数 ----------
exec > >(tee "$LOG") 2>&1

avail_kb() { df -k "$VOL" 2>/dev/null | awk 'NR==2{print $4}'; }
gib()      { awk -v k="$1" 'BEGIN{printf "%.1f", k/1048576}'; }
show_df()  { local a; a=$(avail_kb); echo "  [df] 可用 $(gib "$a") GiB ($a KiB)"; }
reached()  { local a; a=$(avail_kb); [ "${a:-0}" -ge "$TARGET_KB" ]; }

BTRFS=""
for p in /usr/syno/bin/btrfs /usr/sbin/btrfs /sbin/btrfs btrfs; do
    command -v "$p" >/dev/null 2>&1 && { BTRFS="$p"; break; }
done

# 白名单校验：路径必须以 /volume2/ 开头且在给定白名单数组内
in_whitelist() {
    local target="$1"; shift
    local w
    for w in "$@"; do [ "$w" = "$target" ] && return 0; done
    return 1
}

echo "=============================================================="
echo "NAS RESCUE 腾空间  $(date)"
echo "模式        : $([ $EXEC -eq 1 ] && echo '*** 真删除 (--execute) ***' || echo 'DRY-RUN（不删除，仅预览）')"
echo "目标可用    : $(gib "$TARGET_KB") GiB ($TARGET_KB KiB)"
echo "日志        : $LOG"
echo "白名单目标  : 回收站 ${#RECYCLES[@]} 个 + 快照 ${#SNAPS[@]} 个"
echo "=============================================================="
echo
echo "--- 起始状态 ---"
show_df

# ---------- 步骤 1：清回收站（逐目录） ----------
echo
echo "==================== 步骤1：清空 volume2 回收站 ===================="
for d in "${RECYCLES[@]}"; do
    # 白名单二次校验
    if ! in_whitelist "$d" "${RECYCLES[@]}"; then
        echo "[SKIP] 非白名单路径：$d"; continue
    fi
    case "$d" in
        /volume2/*) : ;;
        *) echo "[ABORT] 路径既不在 /volume2 下：$d"; exit 1 ;;
    esac
    if [ ! -d "$d" ]; then
        echo "[SKIP] 不存在：$d"; continue
    fi
    sz=$(du -sh "$d" 2>/dev/null | awk '{print $1}')
    cnt=$(find "$d" -mindepth 1 -maxdepth 1 2>/dev/null | wc -l)
    if [ $EXEC -eq 1 ]; then
        echo "[DELETE] $d  (体量约 $sz, 顶层项 $cnt) —— 删除其中内容，保留目录本身"
        # 只删目录内容，保留 #recycle 目录结构
        find "$d" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>>"${LOG}.err"
        echo "[DONE] $d"
    else
        echo "[DRY-RUN] 将清空：$d  (体量约 $sz, 顶层项 $cnt)"
    fi
    show_df
    if reached; then echo "[STOP] 已达标，跳过后续步骤"; break; fi
done

# ---------- 步骤 2：删 10-30 快照 ----------
if ! reached; then
    echo
    echo "==================== 步骤2：删除 2026-10-30 快照子卷 ===================="
    if [ -z "$BTRFS" ]; then
        echo "[SKIP] 未找到 btrfs 工具"
    else
        for s in "${SNAPS[@]}"; do
            if ! in_whitelist "$s" "${SNAPS[@]}"; then
                echo "[SKIP] 非白名单路径：$s"; continue
            fi
            case "$s" in
                /volume2/@sharesnap/*) : ;;
                *) echo "[ABORT] 路径异常：$s"; exit 1 ;;
            esac
            if [ ! -d "$s" ]; then
                echo "[SKIP] 不存在（可能已删）：$s"; continue
            fi
            # 确认确实是子卷
            if ! "$BTRFS" subvolume show "$s" >/dev/null 2>&1; then
                echo "[SKIP] 不是 btrfs 子卷，拒绝删除：$s"; continue
            fi
            if [ $EXEC -eq 1 ]; then
                echo "[DELETE] btrfs subvolume delete $s"
                "$BTRFS" subvolume delete "$s" 2>>"${LOG}.err" && echo "[DONE] $s" || echo "[FAIL] $s（详见 ${LOG}.err）"
            else
                echo "[DRY-RUN] 将删除快照子卷：$s"
            fi
            show_df
            if reached; then echo "[STOP] 已达标，跳过后续快照"; break; fi
        done
    fi
fi

# ---------- 收尾 ----------
echo
echo "==================== 结果 ===================="
show_df
if reached; then
    echo "✅ 已达目标可用空间（>= $(gib "$TARGET_KB") GiB），可以开始阶段C-2 抢救拷贝。"
else
    A=$(avail_kb)
    echo "⚠️ 仍未达标：可用 $(gib "$A") GiB < 目标 $(gib "$TARGET_KB") GiB。"
    echo "   下一步可选：杠杆③ 清理 surveillance 旧监控录像（213G，最可再生）——需另行授权。"
    echo "   media 知识充电 / 个人资料 一律未动。"
fi
if [ -s "${LOG}.err" ]; then
    echo
    echo "--- 删除过程中的报错（末20行）---"
    tail -20 "${LOG}.err"
    rm -f "${LOG}.err"
fi
echo
echo "完成时间：$(date)"
echo "日志：$LOG"
if [ $EXEC -eq 0 ]; then
    echo
    echo ">>> 这是 DRY-RUN，未删除任何东西。确认无误后执行："
    echo ">>>   bash /volume2/nas-rescue-freespace.sh --execute"
fi
