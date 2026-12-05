#!/bin/bash
# r0-forensics.sh — R0 补取证（只读）。在 NAS root 下执行。
# 用法: bash r0-forensics.sh 2>&1 | tee /volume2/RESCUE_FROM_VOL1/logs/r0-forensics-$(date +%H%M).txt
echo "===A gateway-starts.log 尾部 + 时间戳换算==="
tail -20 /root/.hermes/gateway-starts.log
echo "--- 最近 5 个启动时间的可读格式 ---"
tail -5 /root/.hermes/gateway-starts.log | while read ts; do
  echo "$ts  ->  $(date -d @${ts%.*} '+%Y-%m-%d %H:%M:%S' 2>/dev/null)"
done
echo
echo "===B 飞书 WS 连接状态==="
journalctl -u hermes-gateway --since "today" --no-pager 2>/dev/null | grep -iE "lark|feishu|websocket|connected" | tail -10
echo "--- 全部错误/警告（今天）---"
journalctl -u hermes-gateway --since "today" --no-pager 2>/dev/null | grep -iE "error|warn|fail" | grep -v "WARNING tools.mcp_tool" | tail -10
echo
echo "===C frpc 进程==="
ps aux | grep frpc | grep -v grep || echo "frpc 无进程！"
echo "--- frpc 相关容器 ---"
docker ps -a 2>/dev/null | grep -iE "frp|webdav" || echo "无 frp/webdav 容器或 docker 不可用"
echo
echo "===D hermes cron 任务==="
hermes cron list 2>&1 | head -30
echo
echo "===E D状态进程详情==="
ps -o pid,stat,wchan:30,etime,cmd -p 3002 2>/dev/null || echo "PID 3002 已退出"
echo "--- 当前全系统 D 状态进程 ---"
ps aux | awk '$8 ~ /^D/ {print}' | head -5
echo
echo "===F 飞书 app_id 归属（分流门证据，只看前8位）==="
grep -E "^FEISHU_APP_ID=" /root/.hermes/.env 2>/dev/null | cut -c1-22
echo "--- NAS gateway 平台连接（gateway_state.json）---"
cat /root/.hermes/gateway_state.json 2>/dev/null
echo
echo "===取证完成 $(date)==="
