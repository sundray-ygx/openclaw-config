# R0 NAS 只读盘点二轮探测脚本（2026-12-05，补 R0 首轮被 TUI 管道符号吃掉的命令）
# 全部只读。在 NAS root 下整段粘贴执行。
echo "===①b hermes 本体在位性==="
ls -ld /usr/local/lib/hermes-agent-v0.19.0 2>&1
cat /usr/local/bin/hermes 2>/dev/null
echo "--- hermes --version（不加管道，直接跑）---"
hermes --version 2>&1 | head -5
echo
echo "===②b venv 死活==="
ls -la /volume1/hermes-data/hermes-agent-v0.19.0/venv/bin/ 2>/dev/null | head -10
echo "--- venv python 试跑 ---"
/volume1/hermes-data/hermes-agent-v0.19.0/venv/bin/python3 --version 2>&1
echo
echo "===④b systemd 单元内容==="
systemctl cat hermes-gateway 2>/dev/null
echo "--- 单元状态 ---"
systemctl status hermes-gateway --no-pager 2>&1 | head -12
echo
echo "===⑤b 谁在写 channel_directory.json（活进程侦查）==="
ps aux | grep -iE "hermes|gateway" | grep -v grep
echo "--- 最近 5 分钟内新增/修改的 .hermes 文件 ---"
find /root/.hermes -maxdepth 1 -mmin -5 -type f 2>/dev/null
echo "--- ~/.hermes 完整一级（含软链识别）---"
ls -la /root/.hermes 2>/dev/null
echo
echo "===⑥ .env 与模型链快照==="
grep -E "^[A-Z_]+=" /root/.hermes/.env 2>/dev/null | sed 's/=.*/=[REDACTED]/'
grep -E "^model:|^  default|^provider|fallback" /root/.hermes/config.yaml 2>/dev/null | head -8
