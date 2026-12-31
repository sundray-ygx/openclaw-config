# 宿主机 hermes 任务无响应 - 诊断报告 (2026-09-22 深夜)

## 现状
- gateway 进程活着（23:45 启动，feishu websocket connected，143 targets）
- 但 17:15 以来收到 **0 条**飞书消息
- 21:23 实证发送方向也是坏的（certifi 路径错误仍未修复）

## 09-22 时间线
| 时间 | 事件 |
|------|------|
| 09:09 | Boss 飞书任务 → 正常处理（583.9s，21 API调用，送达✅）|
| 17:15 | SIGTERM 重启 #1 |
| 17:27 | SIGTERM 重启 #2 |
| 21:07 | SIGTERM 重启 #3 |
| 21:10 | SIGTERM 重启 #4（启动4秒即被杀）|
| 21:23 | SIGTERM 重启 #5，发送失败：certifi 路径 STILL broken |
| 23:24 | 重启 #6 |
| 23:45 | 重启 #7（当前进程）|

17:15 之后：零 inbound message。

## 根因

### 1. certifi TLS 证书路径损坏（09-05 已诊断，17天未修）
```
OSError: invalid path: /usr/local/lib/hermes-agent/venv/lib/python3.13/
         site-packages/certifi/cacert.pem
```
安装位置已迁移到 `/volume1/hermes-data/hermes-agent-v0.21.0`，
但 venv 仍引用旧路径 `/usr/local/lib/hermes-agent/venv`。
即使消息进来，回复也发不出去。

### 2. gateway 反复重启 → websocket 断连窗口消息全丢
飞书 websocket 模式不缓存离线消息。
7 次 SIGTERM（17:15~23:45）期间发的消息全部丢失。
重启来源待查（cron/脚本/人为）。

## 修复（宿主机执行）

```bash
# 1. 修 certifi（一次到位）
ls /volume1/hermes-data/hermes-agent-v0.21.0/venv/lib/python3.13/site-packages/certifi/cacert.pem
# 若存在：
ln -sfn /volume1/hermes-data/hermes-agent-v0.21.0/venv /usr/local/lib/hermes-agent/venv
# 或直接在正确 venv 里重装 certifi

# 2. 验证
/usr/local/lib/hermes-agent/venv/bin/python -c "import certifi; print(certifi.where())"
# 输出路径必须真实存在

# 3. 查重启来源
journalctl -u hermes-gateway --since "17:00" | grep -E "Started|Stopped|systemd"
last | head

# 4. 修完后发一条测试消息验证双向（收+发）
```
