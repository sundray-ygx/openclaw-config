#!/bin/bash
# =============================================================================
# nas-docker-rebuild-v22.sh — Docker 重建 v2.2（取证后精准修复版·方案Y）
# v2.1 R2 失败根因（取证实锤）：
#   ①/var/packages/ContainerManager/var 目录 ro（EROFS）——软链 mv/ln 永远不可能成功
#   ②synoservicectl 不存在，DSM7.2 用 /bin/systemctl
#   ③dockerd.json 真实路径 = /var/packages/ContainerManager/etc/dockerd.json
#     （etc 目录可写——rwtest 试探已证），其 data-root 指那个 ro 软链
#   ④服务单元：pkgctl-ContainerManager.service (enabled) + pkg-ContainerManager-dockerd.service
#   ⑤新根 /volume2/@docker-v2 btrfs 子卷已建好（v2.1 的 btrfs create 成功）
#   ⑥dockerd.json 含 proxies http-proxy 127.0.0.1:1080——sing-box 未起时宿主无此代理，
#     docker pull 会被死代理拖住 → v2.2 顺带移除 proxies（原值记录可回滚）
#
# v2.2 动作序列：
#   D1 备份 dockerd.json → .bak-v22（可回滚）
#   D2 python 改 json：data-root → /volume2/@docker-v2；删除 proxies 字段（原值入日志）
#   D3 systemctl start pkgctl-ContainerManager（ps 口径判活 dockerd 60s）
#   D4 docker info 验 data-root 生效
#   D5 R3 spec 提取（ro 源 config.v2.json）→ rebuild-specs/
#   D6 R4 镜像参照 + bind 核对
#   D7 R5 docker pull 五容器镜像（300s 逐个，失败不阻断）
#
# 用法：
#   bash nas-docker-rebuild-v22.sh              # DRY-RUN
#   bash nas-docker-rebuild-v22.sh --execute    # 真执行
#   bash nas-docker-rebuild-v22.sh --rollback   # 还原 dockerd.json + 停服务
# =============================================================================
set -u
HOST=$(uname -n)
[ "$HOST" = "enjoysynology" ] || { echo "[ABORT] 非 NAS 主机($HOST)"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "[ABORT] 需 root"; exit 1; }

MODE="${1:-}"
case "$MODE" in --execute) EXEC=1 ;; --rollback) ROLLBACK=1 ;; ""|--dry-run) EXEC=0 ;; *) echo "[WARN] 用法错误"; exit 2 ;; esac

DJ=/var/packages/ContainerManager/etc/dockerd.json
NEW_ROOT=/volume2/@docker-v2
SRC_ROOT=/volume1/@docker
BIND_DST=/volume2/docker
SPEC=/volume2/RESCUE_FROM_VOL1/rebuild-specs
LOGDIR=/volume2/RESCUE_FROM_VOL1/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG="$LOGDIR/docker-rebuild-v22-$TS.log"
mkdir -p "$LOGDIR" "$SPEC" 2>/dev/null
exec > >(tee "$LOG") 2>&1

echo "=============================================================="
echo "Docker 重建 v2.2（方案Y：改 dockerd.json data-root）  $(date)"
echo "模式: $( [ "${ROLLBACK:-0}" = 1 ] && echo ROLLBACK || ( [ $EXEC -eq 1 ] && echo EXECUTE || echo DRY-RUN ) )"
echo "=============================================================="

KEEP="newapi newapi-bridge vaultwarden firecrawl-build sing-box"

# ---------- 回滚分支 ----------
if [ "${ROLLBACK:-0}" = "1" ]; then
    echo "== 回滚：还原 dockerd.json =="
    BAK=$(ls ${DJ}.bak-v22* 2>/dev/null | head -1)
    [ -z "$BAK" ] && { echo "[ABORT] 无 .bak-v22 备份"; exit 1; }
    systemctl stop pkgctl-ContainerManager 2>/dev/null
    cp -a "$BAK" "$DJ" && echo "  [OK] 已还原 $DJ ← $BAK"
    systemctl start pkgctl-ContainerManager 2>/dev/null
    echo "  回滚完成（dockerd 回到原 data-root）"
    exit 0
fi

# ---------- 前置 ----------
echo "== 前置 =="
[ -f "$DJ" ] || { echo "[ABORT] dockerd.json 不在: $DJ"; exit 1; }
# etc 目录可写确认（v2.1 栽在 var ro——v2.2 写 etc 前先证可写）
if touch "$(dirname $DJ)/.rwtest-v22" 2>/dev/null; then
    rm -f "$(dirname $DJ)/.rwtest-v22"; echo "  etc 目录可写 ✔"
else
    echo "[ABORT] etc 目录也 ro——方案Y 不可行，回传日志"; exit 1
fi
[ -d "$NEW_ROOT" ] || { echo "[ABORT] 新根 $NEW_ROOT 不在（v2.1 已建）——先查子卷"; exit 1; }
btrfs subvolume show "$NEW_ROOT" >/dev/null 2>&1 && echo "  新根 btrfs 子卷 ✔ $NEW_ROOT"
[ -d "$SRC_ROOT/containers" ] || { echo "[ABORT] ro 源不可读"; exit 1; }
AVAIL=$(df -BG --output=avail /volume2 | tail -1 | tr -dc '0-9')
[ "$AVAIL" -ge 30 ] || { echo "[ABORT] volume2 仅 ${AVAIL}G"; exit 1; }
echo "  volume2 可用 ${AVAIL}G ✔"
echo "-- dockerd.json 完整内容（mirror/proxy 非凭据，全量记录入日志）--"
cat "$DJ"

# ---------- D1+D2 改 dockerd.json ----------
echo
echo "== D1+D2: 备份并修改 dockerd.json =="
if [ ! -f "${DJ}.bak-v22" ]; then
    [ $EXEC -eq 1 ] && cp -a "$DJ" "${DJ}.bak-v22" && echo "  [OK] 备份 → ${DJ}.bak-v22"
else
    echo "  备份已存在（幂等）"
fi
if [ $EXEC -eq 1 ]; then
    python3 - "$DJ" <<'PYEOF'
import json, sys
p = sys.argv[1]
d = json.load(open(p))
old_root = d.get("data-root", "?")
old_proxies = d.pop("proxies", None)
d["data-root"] = "/volume2/@docker-v2"
json.dump(d, open(p, "w"), indent=2, ensure_ascii=False)
print("  旧 data-root:", old_root)
print("  旧 proxies:", old_proxies, "（已移除，pull 直连国内 mirror）")
print("  新 data-root: /volume2/@docker-v2 ✔")
PYEOF
    echo "-- 修改后 json --"; cat "$DJ"
else
    echo "  [DRY] 将 python 改 json：data-root→/volume2/@docker-v2，移除 proxies（原值入日志）"
fi

# ---------- D3 起服务（systemctl） ----------
echo
echo "== D3: systemctl 起 ContainerManager =="
if [ $EXEC -eq 1 ]; then
    /bin/systemctl start pkgctl-ContainerManager 2>&1 | head -3
    for i in $(seq 1 12); do
        sleep 5
        ps -ef | grep -v grep | grep -q dockerd && break
        [ $i -eq 12 ] && { echo "[FAIL] dockerd 60s 未起——journalctl -u pkgctl-ContainerManager 尾部回传:"; /bin/systemctl status pkgctl-ContainerManager 2>&1 | tail -10; exit 1; }
    done
    echo "  dockerd 已起 ✔（ps 口径）"
else
    echo "  [DRY] 将 /bin/systemctl start pkgctl-ContainerManager + 60s dockerd 判活"
fi

# ---------- D4 验证 data-root 生效 ----------
echo
echo "== D4: docker info 验证 =="
if [ $EXEC -eq 1 ]; then
    docker info 2>/dev/null | grep -E "Docker Root Dir|Storage Driver|Registry" -A1 | head -8
    DR=$(docker info 2>/dev/null | grep "Docker Root Dir" | awk '{print $NF}')
    [ "$DR" = "$NEW_ROOT" ] && echo "  [OK] data-root 生效 ✔" || { echo "[FAIL] data-root 未生效（实际: $DR）——回传日志"; exit 1; }
else
    echo "  [DRY] 将验 docker info Docker Root Dir = /volume2/@docker-v2"
fi

# ---------- D5 spec 提取 ----------
echo
echo "== D5: ro 源提 5 容器启动参数 =="
for k in $KEEP; do
    FOUND=""
    for CD in "$SRC_ROOT"/containers/*/; do
        [ -f "$CD/config.v2.json" ] || continue
        NAME=$(grep -o '"Name":"[^"]*"' "$CD/config.v2.json" 2>/dev/null | head -1 | sed 's/"Name":"//;s/"//;s|^/||')
        [ "$NAME" = "$k" ] || continue
        FOUND=1
        echo "  [$k] → ${CD##*containers/}"
        grep -o '"Image":"[^"]*"' "$CD/config.v2.json" | head -1
        grep -o '"Binds":\[[^]]*\]' "$CD/config.v2.json" | head -1 | cut -c1-200
        break
    done
    [ -z "$FOUND" ] && echo "  [$k] [MISS] 清单里没有——回传确认"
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
    echo "  [OK] spec → $SPEC/"
fi

# ---------- D6 镜像参照 + bind ----------
echo
echo "== D6: 镜像参照与 bind 核对 =="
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
" 2>/dev/null || echo "  repositories.json 不可解析"
for k in $KEEP; do
    [ -d "$BIND_DST/$k" ] && echo "  bind $k ✔ $(du -sh $BIND_DST/$k 2>/dev/null | awk '{print $1}')" || echo "  bind $k 目录不在（名字可能不同，回传 $BIND_DST 清单）"
done

[ $EXEC -eq 0 ] && { echo; echo ">>> DRY-RUN 完成。确认后: bash $0 --execute"; exit 0; }

# ---------- D7 pull ----------
echo
echo "== D7: docker pull（逐个 300s，失败不阻断）=="
for k in $KEEP; do
    SF="$SPEC/$k.config.v2.json"
    [ -f "$SF" ] || continue
    IMG=$(grep -o '"Image":"[^"]*"' "$SF" | head -1 | sed 's/"Image":"//;s/"//')
    [ -z "$IMG" ] && continue
    echo "-- pull $IMG（$k）--"
    timeout 300 docker pull "$IMG" 2>&1 | tail -2
    echo "  rc=$?（非 0 不阻断）"
done

echo
echo "== v2.2 完成 $(date) =="
echo "验收点：dockerd 活 + data-root=/volume2/@docker-v2 + 5 spec + pull 结果回传"
echo "下一脚本：ECS 按 spec 生成精确 docker run 重建 5 容器"
echo "后台残留删除仍进行中属正常（volume2 空间持续回升）"
exit 0
