#!/bin/bash
# r2-verify.sh — R2' 切换后健康复核（只读，30 秒）。在 NAS root 下执行：
#   bash r2-verify.sh
echo "===1 gateway 当前状态（切换后 20+ 分钟）==="
systemctl is-active hermes-gateway
ps -o pid,etime,rss,stat -p $(systemctl show -p MainPID --value hermes-gateway 2>/dev/null) 2>/dev/null | tail -1
echo
echo "===2 gateway_state.json==="
python3 -c "import json;d=json.load(open('/root/.hermes/gateway_state.json'));print('state:',d.get('gateway_state'),'| pid:',d.get('pid'))" 2>/dev/null || cat /root/.hermes/gateway_state.json 2>/dev/null | head -3
echo
echo "===3 那 2 条 fatal 的原文（15:22-15:25 窗口）==="
journalctl -u hermes-gateway --since "15:22" --until "15:25" --no-pager 2>/dev/null | grep -iE "fatal|traceback|critical" | head -6
echo
echo "===4 六链最终指向==="
ls -la /root/.hermes/ | grep -E "^l" | grep -E "cron|knowledge|memory|projects|scripts|tools"
echo
echo "===5 volume2 数据目录写入测试（gateway 已在写？mtime 对比）==="
ls -ld /volume2/RESCUE_FROM_VOL1/data/hermes-data/memory 2>/dev/null | awk '{print "memory 目录 mtime:", $6, $7, $8}'
find /volume2/RESCUE_FROM_VOL1/data/hermes-data/ -newer /volume2/RESCUE_FROM_VOL1/logs/r2-cutover-20261205-152403.log -type f 2>/dev/null | head -5
echo "（上面若列出切换后新产生的文件=gateway 已在新路径写入 ✔）"
echo
echo "===6 近 30 分钟 journal 错误扫描（排除 stop 噪声）==="
journalctl -u hermes-gateway --since "-30 min" --no-pager 2>/dev/null | grep -iE "error|fatal|traceback" | grep -vE "exited|cgroup|killing" | head -6
echo "（空=干净）"
echo
echo "===7 飞书 WS==="
journalctl -u hermes-gateway --since "-30 min" --no-pager 2>/dev/null | grep -iE "lark|feishu|wss" | tail -3
