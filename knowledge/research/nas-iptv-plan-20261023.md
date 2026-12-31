# NAS 内网 IPTV 方案评估与落地执行方案（方案 B）

> 日期：2026-10-23 ｜ 环境：DS220+（J4025 双核 2.0G / 6GB RAM / DSM），Docker 24，有线 ovs_eth0（192.168.0.113），/dev/dri 硬解可用，磁盘剩 1.1T
> 决策：方案 B = IPTV-API（出源）+ Threadfin（清洗+EPG）+ 复用现有 Jellyfin 容器做全端统一入口

---

## 1. 环境可行性评估

| 检查项 | 实测结果 | 结论 |
|---|---|---|
| Docker | 24.0.2 正常运行，已有 7 个容器 | ✅ |
| CPU | J4025 双核，支持 UHD600 核显 | ✅ IPTV 转码轻负载完全够 |
| 内存 | 6GB，已用 3GB，可用 2.5GB+ | ✅ 三个 IPTV 容器合计 <500MB |
| 硬解 | /dev/dri/card0 + renderD128 存在 | ✅ UHD600 可硬解 H.264/HEVC，Jellyfin 转码无压力 |
| 网络 | 有线 ovs_eth0（Open vSwitch） | ✅ 组播前提满足；注意 ovs 桥接下组播需确认 igmp-snooping 配置 |
| 磁盘 | /volume1 剩 1.1T | ✅ |
| Jellyfin | **已有容器在跑**（host 网络，jellyfin/jellyfin:latest，config 在 /volume1/docker/jellyfin） | ✅ 直接复用，不新开容器。注意 host 网络模式可直连 Threadfin |

**结论：方案 B 完全可行，且只需新增 2 个容器（iptv-api、threadfin），Jellyfin 复用。**

## 2. 架构

```
[运营商光猫 IPTV 组播/公开 M3U 订阅]
            │ (组播 udp://@ 或 http 直播源)
            ▼
┌─────────────────────────────┐
│ iptv-api (Docker, :9978)    │  自动抓取公开源 + 测速排序 + 定时更新
│ → 输出测速后的 result.m3u    │
└─────────────────────────────┘
            ▼
┌─────────────────────────────┐
│ Threadfin (Docker, :34400)  │  频道清洗(改名/去重/排序) + XMLTV EPG 自动抓取
│ → 输出 http://NAS:34400/... │
└─────────────────────────────┘
            ▼
┌─────────────────────────────┐
│ Jellyfin (已有, host 网络)   │  "直播"入口：填 Threadfin M3U + EPG
└─────────────────────────────┘
     ▼            ▼           ▼
   电视/盒子    手机 App     平板/电脑
  (Jellyfin 客户端统一访问)
```

备选直连：电视端 Kodi/VLC 也可以直接填 Threadfin 的 M3U，不走 Jellyfin。

## 3. 落地执行步骤（Boss 决策后执行）

### Phase 1：部署 iptv-api（出源层）

```bash
# /volume1/docker/iptv-api/
docker run -d --name iptv-api \
  -p 9978:8000 \
  -v /volume1/docker/iptv-api/config:/iptv-api/config \
  -v /volume1/docker/iptv-api/output:/iptv-api/output \
  --restart unless-stopped \
  guovern/iptv-api:latest
```

配置要点（config/config.py）：
- `update_interval = 12`（12 小时自动测速更新，解决"公开源过期"坑）
- `speed_test_timeout`、`ipv_type = "ipv4"`
- 如有运营商组播源：加入 `multicast` 配置；纯公开源则开 `subscribe_urls`
- 产出 `output/result.m3u`（测速排序后的可用源）

### Phase 2：部署 Threadfin（清洗 + EPG 层）

```bash
docker run -d --name threadfin \
  -p 34400:34400 -p 1900:1900/udp \
  -v /volume1/docker/threadfin/conf:/home/threadfin/conf \
  --restart unless-stopped \
  threadfin/threadfin:latest
```

WebUI `http://192.168.0.113:34400/web`（首次设置密码）：
1. M3U 源填 `http://192.168.0.113:9978/m3u`（iptv-api 产出）
2. XMLTV EPG 源填公开 EPG（如 epg.pw 的 xmltv.gz）→ Settings 里设自动同步间隔（解决"EPG 比频道更难"坑）
3. 频道清洗：改中文名、去重复频道、排序、禁用不可用频道
4. 输出 token 化的 M3U/XEPG 链接

### Phase 3：接入 Jellyfin（复用现有容器）

Jellyfin WebUI → 直播 → 电视头调谐器 → "M3U Tuner"：
- M3U 地址：Threadfin 输出链接
- XMLTV 地址：Threadfin 的 EPG 链接
- 打开"启用硬件加速转码"（核显 /dev/dri 已在容器可见性内确认；如容器没挂 devices 需补挂——当前 jellyfin 容器 host 网络但 **Devices 为空**，若需转码要 `docker update` 或重建容器补 `--device /dev/dri`）

### Phase 4：电视端

- 电视装 Jellyfin 客户端（或 Kodi + Jellyfin 插件 / VLC 直填 Threadfin M3U）
- 全端用同一 Jellyfin 账号，直播与媒体库统一入口

### Phase 5：验证

1. iptv-api 面板看测速后可用源数量（>50 即健康）
2. Threadfin 里逐频道预览播放
3. Jellyfin 直播页换台、EPG 节目单显示
4. 电视端实机播放 30 分钟观察卡顿

## 4. 关键坑位与对策（落地时逐条执行）

| 坑 | 对策 |
|---|---|
| 公开源不稳定、会过期 | iptv-api 设 12h 自动测速更新，绝不手动存静态 M3U |
| EPG 比频道更难 | Threadfin 设自动抓取 + 独立同步间隔；EPG 源失效时频道还能看，只是没节目单 |
| 组播必须有线 | NAS 本身有线 ✅；若引运营商组播，光猫到 NAS 全程有线，且确认交换机/ovs 开 igmp-snooping |
| 别开外网访问 | 三个服务全部只绑 LAN；不建 frp/端口映射；Jellyfin 若已有外网需求单独评估（直播链接含 token 勿外泄） |
| 合规性 | 只用自有宽带合规来源（运营商 IPTV）或公开测试源，不对内网外分发 |
| Jellyfin 转码 | 当前 jellyfin 容器未挂 /dev/dri，需要转码时重建容器补 `--device /dev/dri`（现有 host 网络模式反而简化了 Threadfin 互联） |
| ovs 桥接组播 | DSM 的 Open vSwitch 有时过滤组播，若组播源黑屏优先查 ovs igmp 配置和光猫 IGMP Proxy |

## 5. 资源占用预估

| 容器 | CPU | 内存 |
|---|---|---|
| iptv-api（闲时） | ~0 | ~100MB（测速时短时冲高） |
| threadfin | ~0 | ~80MB |
| jellyfin（已有，增量） | 转码时 1 核内 | +200~500MB |

对现有服务（new-api、vaultwarden、sing-box 等）影响可忽略。
