#!/bin/bash
# ECS new-api failover probe（2026-09-27, NAS小群生成）
# 逻辑: 探活本地new-api, 连续2次失败 → nginx upstream 3000→3100(回落NAS热备) + 飞书红卡
#       恢复成功 → 飞书绿卡提示人工切回(不自动切回, 防抖动)
STATE=/tmp/ecs-newapi-probe.state
NGINX_CONF=""   # >>> 请填入含 3100/3000 的 nginx conf 路径, 如 /etc/nginx/conf.d/api.ygxpro.conf
FEISHU_WEBHOOK=""  # >>> 请填入飞书自定义机器人 webhook 地址
MAIN="127.0.0.1:3000"; BACKUP="127.0.0.1:3100"

[ -f "$STATE" ] || echo "mode:main fails:0" > "$STATE"
MODE=$(grep -o 'mode:[a-z]*' "$STATE" | cut -d: -f2)
CODE=$(timeout 8 curl -s -o /dev/null -w '%{http_code}' --connect-timeout 5 "http://$MAIN/api/status" 2>/dev/null)

send_card(){ [ -n "$FEISHU_WEBHOOK" ] && curl -s -m 10 "$FEISHU_WEBHOOK" -H 'Content-Type: application/json' \
  -d "{\"msg_type\":\"text\",\"content\":{\"text\":\"$1\"}}" >/dev/null; }

switch_nginx(){ # $1 = from_port, $2 = to_port
  [ -z "$NGINX_CONF" ] && { echo "NGINX_CONF not set"; return 1; }
  cp "$NGINX_CONF" "$NGINX_CONF.bak-probe"
  sed -i "s|$1|$2|g" "$NGINX_CONF" && nginx -t && systemctl reload nginx
}

if [ "$CODE" != "200" ]; then
  FAILS=$(( $(grep -o 'fails:[0-9]*' "$STATE" | cut -d: -f2) + 1 ))
  if [ "$FAILS" -ge 2 ] && [ "$MODE" = "main" ]; then
    switch_nginx 3000 3100 && \
      send_card "🚨 ECS new-api 宕机,域名已切回NAS热备(frp:3100)" && \
      echo "mode:backup fails:$FAILS" > "$STATE" || echo "mode:main fails:$FAILS" > "$STATE"
  else
    echo "mode:$MODE fails:$FAILS" > "$STATE"
  fi
else
  if [ "$MODE" = "backup" ]; then
    send_card "✅ ECS new-api 已恢复,请人工切回主: 执行 $0 switchback 或 sed 3100→3000 + nginx reload"
  fi
  echo "mode:$MODE fails:0" > "$STATE"
fi

# 人工切回命令: bash $0 switchback
if [ "${1:-}" = "switchback" ]; then
  switch_nginx 3100 3000 && echo "mode:main fails:0" > "$STATE" && echo "switched back to main"
fi
