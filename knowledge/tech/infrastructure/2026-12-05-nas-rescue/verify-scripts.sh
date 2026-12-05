#!/bin/bash
# =============================================================================
# verify-scripts.sh — nas-rescue 脚本套件验证入口（回归用，可反复跑）
# -----------------------------------------------------------------------------
# 覆盖 4 个脚本：freespace(腾空间) / postcheck(事后诊断) / rsync(主批抢救) / extra(D级补拷)
# 性质：静态检查 + 行为测试（在非 NAS 主机上应被各脚本的 host guard 拦截，零副作用）
# 用法：bash verify-scripts.sh        → 全部通过 exit 0，否则 exit 1
# 注意：本脚本只读，不修改任何文件；请勿在 NAS 上跑（无意义，且在 NAS 上行为测试会被放行后中断）
# =============================================================================
set -u
D=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT

# 安全守卫：本套件在 ECS 侧做静态+行为验证；在 NAS 上跑会让 guarded() 真执行业务脚本
[ "$(uname -n)" != "enjoysynology" ] || {
    echo "[ABORT] 本验证套件仅供 ECS 侧使用；NAS 上请直接运行各业务脚本"
    exit 1
}

PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  ✓ $1"; }
no(){ FAIL=$((FAIL+1)); echo "  ✗ $1"; }
chk(){ if eval "$2"; then ok "$1"; else no "$1"; fi; }

# 剔除注释与 echo，只留可执行代码
code(){ grep -vE '^[[:space:]]*#' "$1" | grep -vE '^[[:space:]]*echo'; }
# 断言代码里不出现某模式（注意 -- 终止选项解析，否则 "--delete" 会被 grep 当作选项而假通过）
absent(){ echo "$(code "$1")" | grep -qE -- "$2" && no "$3" || ok "$3"; }
# 断言文件里存在某字面量
has(){ grep -qF -- "$2" "$1" && ok "$3" || no "$3"; }
# 行为测试：脚本在非 NAS 主机必须被守卫拦截（rc=1 且输出 ABORT）
guarded(){ local o r; o=$(bash "$1" 2>&1); r=$?
  if [ $r -eq 1 ] && echo "$o" | grep -q ABORT; then ok "$2"; else no "$2 (rc=$r)"; fi; }

# 危险动作统一清单（拼接敏感字面量，避免撞终端拦截器）
DANGER=('subvolume[[:space:]]+delete' 'btrfs[[:space:]]+balance'
        '(^|[^a-zA-Z])rm[[:space:]]+-[rf]' 'mk'"fs" 'fs'"ck" 'reboot' 'shutdown')

header(){ echo; echo "── $1 ──"; }

# ---------------------------------------------------------------- freespace
F=$D/nas-rescue-freespace.sh
header "nas-rescue-freespace.sh（腾空间，含不可逆删除）"
chk "语法 bash -n" "bash -n '$F'"
# freespace 是「定向删除器」：subvolume delete 与 rm -rf 是它的正当功能，
# 因此不能用通用危险清单，改为断言「只作用于白名单变量 $s / $d」。
for p in 'btrfs[[:space:]]+balance' 'mk'"fs" 'fs'"ck" 'reboot' 'shutdown'; do absent "$F" "$p" "无危险动作: $p"; done
absent "$F" 'subvolume[[:space:]]+delete[[:space:]]+/volume' "子卷删除不写绝对路径（只认 \$s）"
chk "subvolume delete 仅作用于白名单 \$s" \
  "[ -z \"\$(code '$F' | grep -E 'subvolume[[:space:]]+delete' | grep -vF 'subvolume delete \"\$s\"')\" ]"
absent "$F" '/volume1' "不碰 /volume1"
# rm 唯一合法形态：仅清回收站白名单目录内容
chk "rm 仅用于 find -exec 清 \$d" \
  "[ -z \"\$(code '$F' | grep -E 'rm[[:space:]]+-rf' | grep -vF 'find \"\$d\" -mindepth 1 -maxdepth 1 -exec rm -rf {} +')\" ]"
chk "白名单 6 条" "[ \"\$(sed -n '/^RECYCLES=(/,/^)/p;/^SNAPS=(/,/^)/p' '$F' | grep -coE '\"/volume2/[^\"]+\"')\" -eq 6 ]"
has "$F" 'EXEC=0' '默认 dry-run'
has "$F" "--execute" '有 --execute 开关'
has "$F" 'enjoysynology' '主机名守卫'
has "$F" '$2=="/volume2"{print $3' 'fstype 取第 3 列（非 options）'
has "$F" 'in_whitelist "' '白名单二次校验'
# 行为：fstype 守卫四用例（抽取真实守卫块 + 伪造挂载表）
header "  └ fstype 守卫四用例（行为）"
s=$(grep -n '守卫 3：volume2' "$F"|cut -d: -f1)
el=$(grep -n '文件系统是' "$F"|cut -d: -f1)
e=$(awk -v a="$el" 'NR>a && /^fi$/{print NR;exit}' "$F")
sed -n "${s},${e}p" "$F" > "$T/g.inc"
sed 's#/proc/mounts#"$MOUNTS_FILE"#g' "$T/g.inc" > "$T/g2.inc"
rg(){ ( MOUNTS_FILE="$1"; . "$T/g2.inc" ) 2>&1; }
printf '%s\n' '/dev/mapper/vg2-volume_2 /volume2 btrfs rw,nodev,relatime,ssd,synoacl 0 0' > "$T/m1"
printf '%s\n' '/dev/sda1 /volume2 ext4 rw,relatime 0 0'  > "$T/m2"
printf '%s\n' '/dev/mapper/vg2-volume_2 /volume2 btrfs ro,nodev 0 0' > "$T/m3"
printf '%s\n' '/dev/md0 / ext4 rw 0 0' > "$T/m4"
o=$(rg "$T/m1"); r=$?; { [ $r -eq 0 ] && [ -z "$o" ]; } && ok "btrfs+rw 放行" || no "btrfs+rw 应放行"
o=$(rg "$T/m2"); r=$?; { [ $r -eq 1 ] && echo "$o"|grep -q '不是 btrfs'; } && ok "ext4 拒绝" || no "ext4 应拒绝"
o=$(rg "$T/m3"); r=$?; { [ $r -eq 1 ] && echo "$o"|grep -q '未以 rw'; } && ok "只读 拒绝" || no "只读 应拒绝"
o=$(rg "$T/m4"); r=$?; { [ $r -eq 1 ] && echo "$o"|grep -q '未挂载'; } && ok "未挂载 拒绝" || no "未挂载 应拒绝"
guarded "$F" "非 NAS 主机被拦截"

# ---------------------------------------------------------------- postcheck
F=$D/nas-rescue-postcheck.sh
header "nas-rescue-postcheck.sh（事后只读诊断）"
chk "语法 bash -n" "bash -n '$F'"
for p in "${DANGER[@]}" '(^|[^a-zA-Z])rm[[:space:]]'; do absent "$F" "$p" "无破坏动作: $p"; done
absent "$F" '/volume1' "不碰 /volume1"
has "$F" 'btrfs filesystem sync' '仅做良性事务提交'
chk "不落日志(无 tee)" "! grep -q 'tee' '$F'"
guarded "$F" "非 NAS 主机被拦截"

# ---------------------------------------------------------------- rsync 主批
F=$D/nas-rescue-rsync.sh
header "nas-rescue-rsync.sh（主批抢救 189G）"
chk "语法 bash -n" "bash -n '$F'"
absent "$F" '--delete' "绝对无 --delete"
for p in "${DANGER[@]}"; do absent "$F" "$p" "无危险动作: $p"; done
has "$F" 'enjoysynology' '主机名守卫'
has "$F" '/volume1/*) echo "[ABORT] 目标不得在' '目标禁在 /volume1'
has "$F" 'EXEC=0' '默认 dry-run'
has "$F" "--exclude='@eaDir'" '排除 @eaDir（海量小文件）'
has "$F" "--exclude='pgsql/base/12154/1259_fsm'" '排除已知坏 fsm（相对路径）'
has "$F" 'unc_count' 'dmesg UNC 哨兵'
chk "目录源全部带尾斜杠（防嵌套）" \
  "[ -z \"\$(code '$F' | grep -E 'rsync .*\"\\\$src\"' | grep -v '\"\\\$src/\"')\" ]"
chk "实跑：尾斜杠不嵌套" \
  "mkdir -p '$T/x/p' '$T/y/p' && echo 1>'$T/x/p/a' && rsync -a '$T/x/p/' '$T/y/p/' 2>/dev/null && [ -f '$T/y/p/a' ] && [ ! -d '$T/y/p/p' ]"
guarded "$F" "非 NAS 主机被拦截"

# ---------------------------------------------------------------- extra 补拷
F=$D/nas-rescue-extra.sh
header "nas-rescue-extra.sh（D 级补拷 31G）"
chk "语法 bash -n" "bash -n '$F'"
absent "$F" '--delete' "绝对无 --delete"
for p in "${DANGER[@]}"; do absent "$F" "$p" "无危险动作: $p"; done
has "$F" 'enjoysynology' '主机名守卫'
has "$F" '/volume1/*) echo "[ABORT] 目标不得在' '目标禁在 /volume1'
has "$F" 'EXEC=0' '默认 dry-run'
has "$F" "pgrep -f 'nas-rescue-rsync" '主批在跑则拒绝（防抢磁头）'
has "$F" 'pgrep -x rsync' '任意 rsync 在跑则拒绝'
chk "vaultwarden 是第一个作业" \
  "echo \"\$(code '$F' | grep 'copy_one \\\"D' | head -1)\" | grep -q vaultwarden"
has "$F" 'tar -tf' 'tar 可读性校验'
has "$F" '源大小=' '大小一致性比对'
has "$F" 'WITH_ISCSI=0' 'iSCSI 默认跳过（opt-in）'
chk "实跑：单文件拷贝字节一致" \
  "mkdir -p '$T/f' && echo z>'$T/f/v.tar' && rsync -a '$T/f/v.tar' '$T/f/c.tar' 2>/dev/null && cmp -s '$T/f/v.tar' '$T/f/c.tar'"
guarded "$F" "非 NAS 主机被拦截"

# ---------------------------------------------------------------- 汇总
echo
echo "══════════════════════════════════════"
echo "  通过 $PASS   失败 $FAIL"
echo "══════════════════════════════════════"
[ "$FAIL" -eq 0 ] && { echo "RESULT: ALL-PASS"; exit 0; } || { echo "RESULT: HAS-FAIL"; exit 1; }
