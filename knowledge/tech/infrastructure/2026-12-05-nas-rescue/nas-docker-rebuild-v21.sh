#!/bin/bash
# =============================================================================
# nas-docker-rebuild-v21.sh — Docker 重建 v2.1（修复 DSM 无 pgrep/pkill + R1 异步化）
# 相比 v2(62645746) 的变更：
#   ①pgrep/pkill → ps -ef|grep + kill（DSM 精简环境无 procps 的 pgrep）
#   ②R1 残留清理异步化：du 盘账 + rm -rf 全部落后台（nohup+日志），不再阻塞主线
#     ——@docker 残留与 @docker-v2 新根互不相干，无串行必要；170G 删除需 10-20 分钟
#   ③新增 R1'：识别"半删状态"幂等续删（v2 execute 中断后的残留是删了一半的目录，直接续删）
#   ④R0 判定改为 ps 口径，kill 前先列 PID 让 Boss 日志里看得见
# 其余 R2-R5 逻辑与 v2 一致（KEEP 五容器/新根 btrfs 子卷/spec 导出/pull 300s）
#
# 用法：
#   bash nas-docker-rebuild-v21.sh              # DRY-RUN
#   bash nas-docker-rebuild-v21.sh --execute    # 真执行
#   bash nas-docker-rebuild-v21.sh --rollback   # 数据根切回 volume1
# =============================================================================
set -u
HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

MODE="${1:-}"
case "$MODE" in --execute) EXEC=1 ;; --rollback) ROLLBACK=1 ;; ""|--dry-run) EXEC=0 ;; *) echo "[WARN] 用法错误"; exit 2 ;; esac

CM=/var/packages/ContainerManager
VD="$CM/var/docker"
SRC_ROOT=/volume1/@docker
BIND_DST=/volume2/docker
NEW_ROOT=/volume2/@docker-v2
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/docker-rebuild-v21-$TS.log"
mkdir -p "$LOGDIR" 2>/dev/null
exec > >(tee "$LOG") 2>&1

echo "=============================================================="
echo "Docker 重建 v2.1  $(date)  模式: $( [ ${ROLLBACK:-0} = 1 ] && echo ROLLBACK || ( [ $EXEC -eq 1 ] && echo EXECUTE || echo DRY-RUN ) )"
echo "  v2 修复版：ps/kill 替代 pgrep/pkill；R1 残留清理异步化（不再阻塞）"
echo "=============================================================="

KEEP="newapi newapi-bridge vaultwarden firecrawl-build sing-box"

# DSM 无 pgrep——ps+grep 替代
LIST_RSYNC() {
    ps -ef 2>/dev/null | grep -E "rsync" | grep -vE "grep|LIST_RSYNC" | head -5
}

# ---------- R0 终止 P1P2 rsync ----------
echo "== R0: P1P2 rsync 终止（ps 口径）=="
RSYNC_PIDS=$(LIST_RSYNC | awk '{print $2}' | tr '\n' ' ')
if [ -n "$RSYNC_PIDS" ]; then
    echo "  在跑的 rsync 进程（PID 列表）："
    LIST_RSYNC | sed 's/^/    /'
    if [ $EXEC -eq 1 ]; then
        for pid in $RSYNC_PIDS; do
            # 双保险：只杀命令行里含 @docker 的 rsync，避免误伤无关 rsync
            CMDLINE=$(cat /proc/$pid/cmdline 2>/dev/null | tr '\0' ' ')
            case "$CMDLINE" in
                *@docker*)
                    kill "$pid" 2>/dev/null && echo "  [OK] 已 kill $pid（@docker rsync）"
                    ;;
                *)
                    echo "  [SKIP] $pid 命令行不含 @docker，不杀（$CMDLINE）"
                    ;;
            esac
        done
        sleep 2
        LEFT=$(LIST_RSYNC | grep -c "@docker")
        [ "$LEFT" = "0" ] && echo "  [OK] @docker rsync 已全部终止" || echo "  [WARN] 仍有 $LEFT 条 @docker rsync——回传日志"
    else
        echo "  [DRY] 将按 PID 逐个 kill（仅命令行含 @docker 的）"
    fi
else
    echo "  无 rsync 进程（P1P2 已结束或已被之前的 v2 执行终止）"
fi

# ---------- 回滚分支 ----------
if [ "${ROLLBACK:-0}" = "1" ]; then
    echo "== 回滚：数据根切回 volume1 =="
    BAK=$(ls -d ${VD}.bak-vol1-* 2>/dev/null | head -1)
    [ -z "$BAK" ] && { echo "[ABORT] 无 .bak-vol1-* 备份链"; exit 1; }
    synoservicectl --stop pkgctl-ContainerManager 2>/dev/null
    rm -f "$VD"; ln -s "$BAK" "$VD"
    echo "  $VD -> $(readlink "$VD")"
    synoservicectl --start pkgctl-ContainerManager; sleep 10
    ps -ef | grep -v grep | grep -q dockerd && echo "  [OK] dockerd 已起（volume1 旧根）" || echo "  [FAIL] dockerd 未起"
    exit 0
fi

# ---------- 前置检查 ----------
echo "== 前置：环境检查 =="
[ -d "$SRC_ROOT/containers" ] || { echo "[ABORT] ro 源 $SRC_ROOT/containers 不可读"; exit 1; }
[ -d "$BIND_DST" ] && echo "  bind 目标 ✔ $BIND_DST ($(du -sh $BIND_DST 2>/dev/null | awk '{print $1}'))" || echo "  [WARN] $BIND_DST 不存在——bind 数据将跳过"
AVAIL=$(df -BG --output=avail /volume2 | tail -1 | tr -dc '0-9')
[ "$AVAIL" -ge 30 ] || { echo "[ABORT] volume2 可用 ${AVAIL}G < 30G"; exit 1; }
echo "  volume2 可用 ${AVAIL}G ✔  ro 源可读 ✔"

# ---------- R1 残留清理（异步化） ----------
echo "== R1: 残留 /volume2/@docker 清理（异步，不阻塞主线）=="
if [ -d /volume2/@docker ]; then
    if [ $EXEC -eq 1 ]; then
        # 盘账后台跑（170G du 要几分钟，不等它）
        nohup sh -c "du -s --apparent-size /volume2/@docker > $LOGDIR/residue-size-$TS.txt 2>&1; du -s /volume2/@docker >> $LOGDIR/residue-size-$TS.txt 2>&1" >/dev/null 2>&1 &
        echo "  [BG] 盘账已后台（结果稍后看 $LOGDIR/residue-size-$TS.txt）"
        # 删除后台跑（170G 百万文件 10-20 分钟）
        nohup rm -rf /volume2/@docker > "$LOGDIR/residue-rm-$TS.log" 2>&1 &
        RMPID=$!
        echo "  [BG] rm -rf 已后台 pid=$RMPID（日志 $LOGDIR/residue-rm-$TS.log）"
        echo "  >>> 主线继续 R2，无需等删除完成；删除结束日志里会有记录"
    else
        echo "  [DRY] 将后台执行: du 盘账 → rm -rf /volume2/@docker（预计回收 ~170G，10-20 分钟）"
    fi
else
    echo "  无 @docker 残留（可能已删完或从未落盘）"
fi
# 半截新根清理（v2 中断可能留下；幂等）
if [ -d "$NEW_ROOT" ]; then
    if ps -ef | grep -v grep | grep -q dockerd; then
        echo "  [WARN] dockerd 在跑且 $NEW_ROOT 存在——若这是活动根请 --rollback；跳过清理"
    else
        [ $EXEC -eq 1 ] && { echo "  [OK] 清理旧半截新根"; rm -rf "$NEW_ROOT"; } || echo "  [DRY] 将清理旧半截 $NEW_ROOT"
    fi
fi

# ---------- R2 全新数据根 + 起服务 ----------
echo "== R2: 全新数据根 =="
if [ $EXEC -eq 1 ]; then
    synoservicectl --stop pkgctl-ContainerManager 2>/dev/null
    sleep 3
    if [ ! "$(ls -d ${VD}.bak-vol1-* 2>/dev/null | head -1)" ]; then
        [ -e "$VD" ] || [ -L "$VD" ] && mv "$VD" "${VD}.bak-vol1-$TS" && echo "  [OK] 旧链备份 → ${VD}.bak-vol1-$TS"
    else
        [ -L "$VD" ] || [ -e "$VD" ] && rm -f "$VD" && echo "  旧链备份已存在，移除现链"
    fi
    btrfs subvolume create "$NEW_ROOT" || { echo "[ABORT] btrfs 子卷创建失败"; exit 1; }
    ln -s "$NEW_ROOT" "$VD"
    echo "  $VD -> $(readlink "$VD") ✔"
    mkdir -p "$NEW_ROOT/containers" "$NEW_ROOT/btrfs"
    synoservicectl --start pkgctl-ContainerManager
    for i in $(seq 1 12); do
        sleep 5
        ps -ef | grep -v grep | grep -q dockerd && break
        [ $i -eq 12 ] && { echo "[FAIL] dockerd 60s 未起——回传日志"; exit 1; }
    done
    echo "  dockerd 已起（ps 口径）✔"
    docker info 2>/dev/null | grep -E "Docker Root Dir|Storage Driver|Registry" -A1 | head -8
else
    echo "  [DRY] 将执行: 停服务 → 备份旧链(.bak-vol1 幂等) → btrfs subvolume create $NEW_ROOT → 软链 → 起服务(60s 内判活 ps 口径)"
fi

# ---------- R3 提取 5 容器启动参数（ro 只读） ----------
echo
echo "== R3: 从 volume1 ro 源提取容器启动参数 =="
SPEC=/volume2/RESCUE_FROM_VOL1/rebuild-specs
mkdir -p "$SPEC"
for k in $KEEP; do
    FOUND=""
    for CD in "$SRC_ROOT"/containers/*/; do
        [ -f "$CD/config.v2.json" ] || continue
        NAME=$(grep -o '"Name":"[^"]*"' "$CD/config.v2.json" 2>/dev/null | head -1 | sed 's/"Name":"//;s/"//;s|^/||')
        [ "$NAME" = "$k" ] || continue
        FOUND="$CD"
        echo "  [$k] → ${CD##*containers/}"
        grep -o '"Image":"[^"]*"' "$CD/config.v2.json" | head -1
        grep -o '"Binds":\[[^]]*\]' "$CD/config.v2.json" | head -1 | cut -c1-200
        grep -o '"RestartPolicy":{"Name":"[^"]*"' "$CD/hostconfig.v2.json" 2>/dev/null | head -1
        break
    done
    [ -z "$FOUND" ] && echo "  [$k] [MISS] 清单里没有——回传日志确认名字"
done
if [ $EXEC -eq 1 ]; then
    for CD in "$SRC_ROOT"/containers/*/; do
        [ -f "$CD/config.v2.json" ] || continue
        NAME=$(grep -o '"Name":"[^"]*"' "$CD/config.v2.json" | head -1 | sed 's/"Name":"//;s/"//;s|^/||')
        case " $KEEP " in *" $NAME "*)
            cp "$CD/config.v2.json" "$SPEC/$NAME.config.v2.json" 2>/dev/null
            cp "$CD/hostconfig.v2.json" "$SPEC/$NAME.hostconfig.v2.json" 2>/dev/null
            ;; esac
    done
    echo "  [OK] spec 导出 → $SPEC/（回传我生成精确 run 命令）"
fi

# ---------- R4 镜像参照 + bind 核对 ----------
echo
echo "== R4: 镜像参照与 bind 核对 =="
RJ="$SRC_ROOT/image/btrfs/repositories.json"
[ -f "$RJ" ] && python3 -c "
import json
try:
    d=json.load(open('$RJ'))
    repos=d.get('Repositories') or {}
    names=set()
    for repo in repos.values():
        for tag in repo.keys(): names.add(tag)
    for n in sorted(names):
        if any(k in n for k in ('$KEEP').split()): print('  ', n)
except Exception as e: print('  解析失败:', e)
" 2>/dev/null || echo "  repositories.json 不可解析——用 config.v2.json 的 Image 字段"
echo "-- bind 核对 --"
for k in $KEEP; do
    [ -d "$BIND_DST/$k" ] && echo "  $BIND_DST/$k ✔ $(du -sh $BIND_DST/$k 2>/dev/null | awk '{print $1}')" || echo "  $BIND_DST/$k 不在（bind 目录名可能不同，回传 $BIND_DST 顶层清单）"
done

if [ $EXEC -eq 0 ]; then
    echo
    echo ">>> DRY-RUN 完成。确认后: bash $0 --execute"
    exit 0
fi

# ---------- R5 pull ----------
echo
echo "== R5: docker pull（逐个 300s，失败不阻断）=="
for k in $KEEP; do
    SF="$SPEC/$k.config.v2.json"
    [ -f "$SF" ] || continue
    IMG=$(grep -o '"Image":"[^"]*"' "$SF" | head -1 | sed 's/"Image":"//;s/"//')
    [ -z "$IMG" ] && continue
    echo "-- pull $IMG（容器 $k）--"
    timeout 300 docker pull "$IMG" 2>&1 | tail -2
    echo "  pull rc=$?（非 0 不阻断）"
done

echo
echo "== R5+ 完成 $(date) =="
echo "验收点：dockerd 活 + docker info 正常 + 5 spec 导出 + pull 结果回传。"
echo "后台删除完成度稍后查：cat $LOGDIR/residue-rm-$TS.log（无输出=干净删完）"
echo "容器 run 重建命令由 ECS 按 spec 生成，下一脚本交付。"
exit 0
