# NAS IPTV 部署记录（2026-10-23 终态）

## 架构（两层，Threadfin 已撤）

```
iptv-api (容器, 192.168.0.113:9978)  ──m3u──▶  Jellyfin (host网络, :8096)  ──▶  电视端/播放器
   │ 测速优选/去重/分组                            │ /dev/dri VA-API 硬解(iHD)
   └─ 内置EPG: /epg/epg.gz (XMLTV, 63频道) ◀──XMLTV Path──┘
```

## 关键配置

| 项 | 值 |
|---|---|
| iptv-api 目录 | /volume1/docker/iptv-api/{config,output} |
| m3u 播放列表 | http://192.168.0.113:9978/ 或 /ipv4/m3u |
| EPG (XMLTV gz) | http://192.168.0.113:9978/epg/epg.gz |
| EPG 源 | https://epg.pw/xmltv/epg_CN.xml.gz（e.erw.cc 从 NAS 不可达已弃用） |
| public_domain | 192.168.0.113:9978（决定 m3u 内 tvg-url，改完要等下轮更新重写列表） |
| 更新周期 | 12h/轮，启动时全量测速约 7 分钟 |
| Jellyfin 调谐器 | m3u type → http://127.0.0.1:9978/ipv4/m3u |
| Jellyfin 指南源 | xmltv type → Path 字段（非 Url！） |
| API key | /root/.hermes/knowledge/work/.jellyfin_apikey（600），认证头：`Authorization: MediaBrowser Token="<key>"` |

## 实测有效源（每轮测速波动，14± 条有效 / 118 条展示）

本机运营商源（120.76.248.139 百福广东）最稳；公网散源时好时坏。iptv-api 每 12h 自动淘汰换血。

## 踩坑记录

1. **Jellyfin 12.1 XMLTV provider 的 bug**：body 里写 `Url` 字段 → NullReferenceException 500；正确字段是 `Path`。`validateListings=false` 也绕不过（校验前就崩）。
2. **Jellyfin API key 认证头**：`X-Emby-Token` 无效（401），必须 `Authorization: MediaBrowser Token="..."`。
3. **DB 种 API key 可行**：停容器 → ApiKeys 表插行（DateCreated/DateLastActivity/Name/AccessToken）→ 起容器即生效。备份 .bak-apikey-20261023。
4. **EPG 频道匹配靠 alias.txt**：朴素对比 63% 命中是低估，alias 归一化后实际匹配 63 个频道（CCTV-1综合→CCTV-1 等）。
5. **iptv-api 的 /static/epg.gz 是假 200**：撞上 nginx /stat 路由返回 RTMP 统计页。真路由是 Flask 的 /epg/epg.gz（output/epg/ 无文件时 404）。
6. **Quick Connect**：Initiate 拿 code → 用户界面确认 → secret 5 分钟内要完成 AuthenticateByName 换 token（本次超时没用上，API key 路线更快）。

## 运维

- 加频道：改 config/demo.txt（模板）或 subscribe.txt，等下轮更新
- 手动触发更新：重启 iptv-api 容器
- EPG 源失效：curl 测 epg.txt 里的地址，换可达源后重启
- 电视端：Kodi/Jellyfin app → 服务器 192.168.0.113:8096 →「直播电视」；或直接用 DIY/Plex 型播放器指向 9978 的 m3u+epg.gz
