#!/bin/bash
# =============================================================================
# nas-docker-rebuild-v2.sh — Docker 重建终版（Boss 12-05 晚定稿·方案乙）
# 变更：①P1P2 全量拷贝终止（170G 止损）②清理残留 ③全新数据根 ④pull 重建 5 核心容器
# 五容器（hermes 相关业务，Boss 定版）：newapi / newapi-bridge / vaultwarden / firecrawl-build / sing-box
# 其余容器（jellyfin/iptv-api 等）待 volume1 可恢复性评估后再决策是否重拷。
#
# 用法：
#   bash nas-docker-rebuild-v2.sh              # DRY-RUN（全流程预演，零写动作）
#   bash nas-docker-rebuild-v2.sh --execute    # 真执行
#   bash nas-docker-rebuild-v2.sh --rollback   # 回滚：数据根切回 volume1（.bak 链）
#
# 依据（前序案卷）：
#   - P1 已完成：/volume2/docker bind 数据 3.58G（21 目录）就位
#   - P1b 已完成：docker-config-export 周包
#   - P2.1 已判定：var/docker = symlink → /volume1/@docker（P2.3 改链分支）
#   - daemon.json：storage-driver=btrfs + registry-mirrors（国内源）
# =============================================================================
set -u
HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

MODE="${1:-}"
case "$MODE" in --execute) EXEC=1 ;; --rollback) ROLLBACK=1 ;; ""|--dry-run) EXEC=0 ;; *) echo "[WARN] 用法错误"; exit 2 ;; esac

CM=/var/packages/ContainerManager
VD="$CM/var/docker"                     # 数据根软链位
SRC_ROOT=/volume1/@docker               # ro 源（只读提取，零写入）
BIND_SRC=/volume1/docker                # ro bind 源
BIND_DST=/volume2/docker                # bind 已拷目标（P1 产物）
NEW_ROOT=/volume2/@docker-v2            # 全新数据根
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/docker-rebuild-v2-$TS.log"
mkdir -p "$LOGDIR" 2>/dev/null
exec > >(tee "$LOG") 2>&1

echo "=============================================================="
echo "Docker 重建终版 v2  $(date)  模式: $( [ ${ROLLBACK:-0} = 1 ] && echo ROLLBACK || ( [ $EXEC -eq 1 ] && echo EXECUTE || echo DRY-RUN ) )"
echo "  ①终止 P1P2 rsync ②清理残留 ③全新数据根 ④pull 重建 5 核心容器"
echo "=============================================================="

KEEP="newapi newapi-bridge vaultwarden firecrawl-build sing-box"

# ---------- R0 终止 rsync（--execute 才动手；dry-run 只列出） ----------
echo "== R0: P1P2 rsync 终止 =="
pgrep -af "rsync" | grep -v "grep" | head -5
if [ $EXEC -eq 1 ]; then
    pkill -f "rsync.*@docker" 2>/dev/null && echo "  [OK] rsync @docker 已终止" || echo "  rsync 已不在跑（可能自然结束）"
    sleep 2
else
    echo "  [DRY] 将执行: pkill -f 'rsync.*@docker'"
fi

# ---------- 回滚分支 ----------
if [ "${ROLLBACK:-0}" = 1 ]; then
    echo "== 回滚：数据根切回 volume1 =="
    BAK=$(ls -d ${VD}.bak-vol1-* 2>/dev/null | head -1)
    [ -z "$BAK" ] && { echo "[ABORT] 无 .bak-vol1-* 备份链"; exit 1; }
    synoservicectl --stop pkgctl-ContainerManager 2>/dev/null
    rm -f "$VD"; ln -s "$BAK" "$VD"
    echo "  $VD -> $(readlink "$VD")"
    synoservicectl --start pkgctl-ContainerManager; sleep 10
    pgrep -x dockerd >/dev/null && echo "  [OK] dockerd 已起（volume1 旧根）" || echo "  [FAIL] dockerd 未起"
    exit 0
fi

# ---------- 前置检查 ----------
echo "== 前置：环境检查 =="
[ -d "$SRC_ROOT/containers" ] || { echo "[ABORT] ro 源 $SRC_ROOT/containers 不可读"; exit 1; }
[ -d "$BIND_DST" ] && echo "  bind 目标 ✔ $BIND_DST ($(du -sh $BIND_DST 2>/dev/null | awk '{print $1}'))" || echo "  [WARN] $BIND_DST 不存在——bind 数据将跳过挂载"
AVAIL=$(df -BG --output=avail /volume2 | tail -1 | tr -dc '0-9')
[ "$AVAIL" -ge 30 ] || { echo "[ABORT] volume2 可用 ${AVAIL}G < 30G"; exit 1; }
echo "  volume2 可用 ${AVAIL}G ✔  ro 源可读 ✔"

# ---------- R1 清理残留 @docker ----------
echo "== R1: 残留 /volume2/@docker 清理 =="
if [ -d /volume2/@docker ]; then
    LOGIC=$(du -s --apparent-size /volume2/@docker 2>/dev/null | awk '{print $1}')
    DISK=$(du -s /volume2/@docker 2>/dev/null | awk '{print $1}')
    echo "  残留体量: 逻辑 $(($LOGIC/1048576))G / 实占 $(($DISK/1048576))G"
    echo "  [DEL-dryrun] rm -rf /volume2/@docker  ($((($DISK/1048576)+1))G 可回收)"
    [ $EXEC -eq 1 ] && rm -rf /volume2/@docker && echo "  [OK] 残留已清理" || true
else
    echo "  无残留（可能已被清理）"
fi
# 新数据根如果之前建过半截也清掉（幂等重跑）
if [ -d "$NEW_ROOT" ] && [ $EXEC -eq 1 ]; then
    pgrep -x dockerd >/dev/null && { echo "[ABORT] dockerd 在跑，先 --rollback 或手动 stop 再重建"; exit 1; }
    echo "  [OK] 清理旧半截 $NEW_ROOT"; rm -rf "$NEW_ROOT"
fi

# ---------- R2 全新数据根 + 起服务 ----------
echo "== R2: 全新数据根 =="
echo "  [PLAN] $VD → $NEW_ROOT（btrfs 子卷，同卷保证 driver 兼容）"
if [ $EXEC -eq 1 ]; then
    synoservicectl --stop pkgctl-ContainerManager 2>/dev/null
    # 旧链备份（幂等：已备份过则不覆盖）
    if [ ! "$(ls -d ${VD}.bak-vol1-* 2>/dev/null | head -1)" ]; then
        mv "$VD" "${VD}.bak-vol1-$TS" && echo "  [OK] 旧链备份 → ${VD}.bak-vol1-$TS"
    else
        rm -f "$VD"; echo "  旧链备份已存在，直接移除现链"
    fi
    btrfs subvolume create "$NEW_ROOT" || { echo "[ABORT] btrfs 子卷创建失败"; exit 1; }
    ln -s "$NEW_ROOT" "$VD"
    echo "  $VD -> $(readlink "$VD") ✔"
    mkdir -p "$NEW_ROOT/containers" "$NEW_ROOT/btrfs"
    cp -a /etc/docker/daemon.json "$NEW_ROOT/daemon.json.bak" 2>/dev/null || true
    synoservicectl --start pkgctl-ContainerManager
    for i in $(seq 1 12); do
        sleep 5; pgrep -x dockerd >/dev/null 2>&1 && break
        [ $i -eq 12 ] && { echo "[FAIL] dockerd 60s 未起——回传日志"; exit 1; }
    done
    echo "  dockerd 已起 (pid=$(pgrep -x dockerd))"
    docker info 2>/dev/null | grep -E "Docker Root Dir|Storage Driver|Registry Mirrors" -A1 | head -8
else
    echo "  [DRY] 将执行: 停服务 → 备份旧链 → btrfs subvolume create $NEW_ROOT → 软链 → 起服务"
fi

# ---------- R3 提取 5 容器原启动参数（ro 只读） ----------
echo
echo "== R3: 从 volume1 ro 源提取容器启动参数（零写入）=="
mkdir -p /volume2/RESCUE_FROM_VOL1/rebuild-specs
SPEC=/volume2/RESCUE_FROM_VOL1/rebuild-specs
for k in $KEEP; do
    FOUND=""
    for CD in "$SRC_ROOT"/containers/*/; do
        [ -f "$CD/config.v2.json" ] || continue
        NAME=$(grep -o '"Name":"[^"]*"' "$CD/config.v2.json" 2>/dev/null | head -1 | sed 's/"Name":"//;s/"//;s|^/||')
        [ "$NAME" = "$k" ] || continue
        FOUND="$CD"
        echo "  [$k] → ${CD##*containers/}"
        # 提取关键字段：镜像、bind 挂载、端口、env 文件引用、restart 策略
        grep -o '"Image":"[^"]*"' "$CD/config.v2.json" | head -1
        grep -o '"Binds":\[[^]]*\]' "$CD/config.v2.json" | head -1 | cut -c1-200
        grep -o '"PortBindings":{[^}]*}' "$CD/hostconfig.v2.json" 2>/dev/null | cut -c1-150
        grep -o '"RestartPolicy":{"Name":"[^"]*"' "$CD/hostconfig.v2.json" 2>/dev/null | head -1
        break
    done
    [ -z "$FOUND" ] && echo "  [$k] [MISS] 容器清单里没有——回传日志确认名字"
done
# 完整 spec 导出（供我 ECS 侧判读生成 docker run 精确命令）
if [ $EXEC -eq 1 ]; then
    for CD in "$SRC_ROOT"/containers/*/; do
        [ -f "$CD/config.v2.json" ] || continue
        NAME=$(grep -o '"Name":"[^"]*"' "$CD/config.v2.json" | head -1 | sed 's/"Name":"//;s/"//;s|^/||')
        case " $KEEP " in *" $NAME "*)
            cp "$CD/config.v2.json" "$SPEC/$NAME.config.v2.json" 2>/dev/null
            cp "$CD/hostconfig.v2.json" "$SPEC/$NAME.hostconfig.v2.json" 2>/dev/null
            ;; esac
    done
    echo "  [OK] 完整 spec 已导出 → $SPEC/（回传我生成精确 run 命令）"
fi

# ---------- R4 镜像 pull（列原镜像名供参照） ----------
echo
echo "== R4: 镜像准备 =="
echo "-- 原镜像参照（repositories.json 里的 5 容器镜像）--"
RJ="$SRC_ROOT/image/btrfs/repositories.json"
[ -f "$RJ" ] && python3 -c "
import json,sys
try:
    d=json.load(open('$RJ'))
    repos=d.get('Repositories') or {}
    names=set()
    for repo in repos.values():
        for tag in repo.keys(): names.add(tag)
    keep=('$KEEP').split()
    for n in sorted(names):
        if any(k in n for k in keep): print('  ', n)
except Exception as e: print('  解析失败:', e)
" 2>/dev/null || echo "  repositories.json 不可解析——用 config.v2.json 里的 Image 字段"
echo "-- bind 数据核对 --"
for k in $KEEP; do
    [ -d "$BIND_DST/$k" ] && echo "  $BIND_DST/$k ✔ $(du -sh $BIND_DST/$k 2>/dev/null | awk '{print $1}')" || echo "  $BIND_DST/$k 不在（bind 目录名可能不同，回传 docker/ 顶层清单）"
done

if [ $EXEC -eq 0 ]; then
    echo
    echo ">>> DRY-RUN 完成。全流程：终止rsync→清残留→建新根→提参数→列镜像。"
    echo ">>> 确认后: bash $0 --execute   （R4 后的 pull+run 由我按 spec 生成精确命令）"
    exit 0
fi

# ---------- R5 pull 镜像（--execute 且 spec 已知镜像名） ----------
echo
echo "== R5: docker pull（逐个，失败不阻断）=="
# 镜像名从 spec 提取；pull 失败不退出——回传日志由我判读换源
for k in $KEEP; do
    SF="$SPEC/$k.config.v2.json"
    [ -f "$SF" ] || continue
    IMG=$(grep -o '"Image":"[^"]*"' "$SF" | head -1 | sed 's/"Image":"//;s/"//')
    [ -z "$IMG" ] && continue
    echo "-- pull $IMG （容器 $k）--"
    timeout 300 docker pull "$IMG" 2>&1 | tail -2
    echo "  pull rc=$? （非 0 不阻断，回传日志看哪个镜像失败）"
done

echo
echo "== R5+ 阶段完成 $(date) =="
echo "此阶段验收点：dockerd 活 + docker info 正常 + 5 spec 导出 + pull 结果回传。"
echo "容器 run 重建命令由 ECS 小群按 spec 生成（确保端口/env/bind 与原版一致），下一脚本交付。"
exit 0
