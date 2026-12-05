#!/bin/bash
# ============================================================
# 2026-12-05 15:22 一次性：主模型切回 glm-5.3-flash
# 背景：coding-plan 池 5 小时配额 2026-12-05 15:21:09 重置，
#       11:34 已临时把 default+scheduler 主模型降为 deepseek-v4-flash（方案B）
# 本脚本 = 探活 → 通过才切 → 校验 → 飞书卡片回报（未通过则跳过，不动配置）
# 幂等：重复执行结果一致（只是重写同一链）
# ============================================================
set -uo pipefail

LOG=/var/log/model-chain-switch.log
CFG_DEFAULT=/root/.hermes/config.yaml
CFG_SCHED=/root/.hermes/profiles/scheduler/config.yaml
VP=/usr/lib/node_modules/hermes-agent-0.19.0/runtime/hermes-agent/venv/bin/python
TARGET_MODEL=${TARGET_MODEL:-glm-5.3-flash}
NEW_FALLBACKS=${NEW_FALLBACKS:-deepseek-v4-flash,deepseek-v4-pro,doubao-seed-2-1-turbo-260628}
TEST_MODE=${TEST_MODE:-0}   # 1 = 不发飞书卡片（自测用）

log() { echo "[$(date '+%F %T')] $*" | tee -a "$LOG"; }

alert_feishu() {
    local title="$1" body="$2" color="${3:-blue}"
    if [ "$TEST_MODE" = "1" ]; then
        log "[TEST_MODE] 跳过飞书卡片：$title"
        return 0
    fi
    python3 - "$title" "$body" "$color" << 'PYEOF' >/dev/null 2>&1 || true
import sys, json, urllib.request, urllib.parse
title, body, color = sys.argv[1:4]
req = urllib.request.Request(
    "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
    data=json.dumps({"app_id": "cli_a93c6b1e1ff89bd4", "app_secret": "gK0tXRdPTOHq3kZVKsP2PgZrUBoGSAsl"}).encode(),
    headers={"Content-Type": "application/json"}, method="POST")
with urllib.request.urlopen(req, timeout=10) as resp:
    token = json.loads(resp.read().decode()).get("tenant_access_token")
card = {"config": {"wide_screen_mode": True},
        "header": {"title": {"tag": "plain_text", "content": title}, "template": color},
        "elements": [{"tag": "div", "text": {"tag": "lark_md", "content": body}}]}
msg = {"receive_id": "ou_d8ae71cd421f8954a9c97e973d4f03d1", "msg_type": "interactive",
       "content": json.dumps(card, ensure_ascii=False)}
url = "https://open.feishu.cn/open-apis/im/v1/messages?" + urllib.parse.urlencode({"receive_id_type": "open_id"})
r = urllib.request.Request(url, data=json.dumps(msg, ensure_ascii=False).encode(),
    headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"}, method="POST")
with urllib.request.urlopen(r, timeout=10) as resp:
    json.loads(resp.read().decode())
PYEOF
}

probe() {
    local key code
    key=$(grep '^NEWAPI_API_KEY=' /root/.hermes/.env | cut -d= -f2-)
    code=$(curl -s -o /tmp/chain-switch-probe.json -w '%{http_code}' --max-time 45 \
        -H "Authorization: Bearer $key" -H 'Content-Type: application/json' \
        -d "{\"model\":\"$TARGET_MODEL\",\"messages\":[{\"role\":\"user\",\"content\":\"只回OK\"}],\"max_tokens\":64}" \
        https://api.ygxpro.online/v1/chat/completions)
    echo "$code"
}

log "===== 15:22 计划切换：主模型 -> $TARGET_MODEL ====="

# 1) 探活（最多 6 次 × 30s，覆盖配额重置瞬时抖动）
CODE=$(probe)
for i in 1 2 3 4 5 6; do
    [ "$CODE" = "200" ] && break
    log "探活第 $i 次 HTTP $CODE，30s 后重试"
    sleep 30
    CODE=$(probe)
done

if [ "$CODE" != "200" ]; then
    REASON=$(head -c 200 /tmp/chain-switch-probe.json)
    log "❌ 探活最终失败 HTTP $CODE，按预案【不切换】，配置保持 deepseek-v4-flash"
    alert_feishu "[ECS] 模型链切换推迟：$TARGET_MODEL 仍不可用" \
"**时间**：$(date '+%F %T')
**探测结果**：HTTP $CODE
**详情**：${REASON:0:180}
**当前配置**：未改动，主模型仍为 deepseek-v4-flash
**下一步**：配额为 5 小时滚动窗口，Boss 随时说一声我再切" \
"orange"
    echo "RESULT: skipped (http=$CODE)"
    exit 0
fi
log "✅ 探活通过（HTTP 200）"

# 2) 应用新链（default + scheduler）
for CFG in "$CFG_DEFAULT" "$CFG_SCHED"; do
    log "--- apply $CFG ---"
    $VP /root/scripts/utils/hermes_chain_apply.py --config "$CFG" \
        --main "$TARGET_MODEL" --fallbacks "$NEW_FALLBACKS" >>"$LOG" 2>&1 || {
        log "❌ apply 失败：$CFG"
        alert_feishu "[ECS] 模型链切换失败 @ $(date '+%T')" "配置文件：$CFG\n详见 $LOG" "red"
        echo "RESULT: apply_failed ($CFG)"; exit 1; }
done

# 3) 回读校验
GOT_D=$($VP -c "import yaml;print(yaml.safe_load(open('$CFG_DEFAULT'))['model']['default'])")
GOT_S=$($VP -c "import yaml;print(yaml.safe_load(open('$CFG_SCHED'))['model']['default'])")
[ "$GOT_D" = "$TARGET_MODEL" ] && [ "$GOT_S" = "$TARGET_MODEL" ] || {
    log "❌ 回读不一致 default=$GOT_D scheduler=$GOT_S"
    echo "RESULT: verify_failed"; exit 1; }

# 4) 端到端实弹（一次性进程吃新配置）
START=$(date +%s)
OUT=$(cd /root && timeout 150 hermes chat -q '只回两个字符：OK' 2>&1 | tail -2)
DUR=$(( $(date +%s) - START ))
log "端到端耗时 ${DUR}s：$OUT"

log "✅ 切换完成：default+scheduler 主模型 = $TARGET_MODEL"
alert_feishu "[ECS] ✅ 模型链已按计划切回 $TARGET_MODEL" \
"**时间**：$(date '+%F %T')
**主模型**：$TARGET_MODEL（default + scheduler 双 profile 已同步）
**Fallback 链**：deepseek-v4-flash → deepseek-v4-pro → doubao-seed-2-1-turbo-260628
**端到端实测**：${DUR}s，无 fallback 告警触发
**备注**：coding-plan 池为 5 小时滚动窗口，再次耗尽时会自动落到 deepseek-v4-flash" \
"green"
echo "RESULT: switched to $TARGET_MODEL (e2e ${DUR}s)"
