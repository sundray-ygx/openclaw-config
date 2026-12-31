#### FFmpeg 长时进程处理

**日期:** 2026-03-21
**来源:** 监控视频剪辑任务踩坑
**标签:** #ffmpeg #视频处理 #进程管理
**严重程度:** 🟡 中

##### 问题描述

在 NAS 上使用 ffmpeg 转码监控视频时，多个后台进程被 SIGTERM/SIGKILL 终止，导致输出文件不完整（1.3M vs 预期 6M）。

##### 原因分析

1. **编码速度慢:** HEVC→H.264 转码在 NAS 上约 0.05x 实时速度，15 秒片段需 5-10 分钟
2. **超时设置不足:** exec 默认 yieldMs=10000，长时任务需要显式设置 timeout
3. **进程轮询间隔:** 频繁 poll 会增加终止风险，建议使用更长 timeout
4. **资源竞争:** 同时运行多个 ffmpeg 进程可能导致资源不足被系统终止

##### 解决方案

```bash
# 正确做法：单任务 + 长超时
/opt/bin/ffmpeg -i input.mp4 -ss 00:05:00 -t 00:00:15 \
  -c:v libx264 -crf 23 -preset medium \
  -c:a aac -b:a 128k -y output.mp4

# 执行时设置足够超时（300 秒）
exec(command, timeout=300)

# 轮询时使用长 timeout 避免频繁检查
process(action=poll, sessionId=xxx, timeout=180000)
```

##### 验证步骤

1. 编码完成后立即检查文件大小
2. 用 ffmpeg -i 验证视频时长是否正确
3. 异常小文件（<2M for 15s 1080p）说明编码不完整

##### 预防措施

1. **串行处理:** 避免同时运行多个 ffmpeg 进程
2. **充足超时:** 单任务 timeout 至少 300 秒
3. **轮询间隔:** poll timeout 设置 180000ms (3 分钟)
4. **输出验证:** 完成后验证文件大小和时长
5. **断点续做:** 失败时删除不完整文件重新处理
