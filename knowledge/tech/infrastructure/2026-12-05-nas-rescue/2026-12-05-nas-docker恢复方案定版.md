# NAS Docker 恢复方案定版（2026-12-05 15:40，P0 盘点回传后更新）

## P0 盘点关键结论

| 项 | 事实 |
|---|---|
| 套件 | **ContainerManager**（DSM 7.2），pkgctl-ContainerManager.service loaded，active(exited) |
| dockerd | **无进程**（与 Boss 观察一致），docker CLI 24.0.2 可用 |
| 数据根 | dockerd.json `data-root=/var/packages/ContainerManager/var/docker`（标准 DSM 形态——此路径通常是**软链→/volume1/@docker**，P1 待实锤） |
| storage-driver | btrfs（volume1/volume2 都是 btrfs，迁移无格式问题） |
| @docker | 顶层结构齐全（containers/image/volumes/network…），du 超时（大目录，预期内）——镜像层可能 10G+ |
| bind 数据 | **21 个业务目录 3.5G** 全可读：jellyfin 977M、movieclaw 532M、siyuan 461M、firecrawl-build 1.4G、newapi 57M、xiaomusic 102M、vaultwarden 7.5M、iptv-api 18M、uptime-kuma 4.1M… |
| 容器定义参考 | docker-config-export 周包最新 **11-29**（4 个 tar.gz，24K）——含 compose/run 参数快照 |
| vaultwarden 应急包 | P0 第 8 段空 = `/volume2/RESCUE_FROM_VOL1/data/vaultwarden.tar` 不在——**实际在 `data/images/vaultwarden.tar`**（extra 脚本 D1 落点） |
| 端口 | 无业务端口在听（全停实锤） |
| volume2 | 329G 可用，充足 |

## 业务容器全集（bind 目录 + 套件 config 双交叉）

套件 etc 下 18 个业务 config：movieclaw/calibre-web(?)不在此/hermes-studio/iptv-api/jellyfin/newapi-bridge/new-api/sing-box/siyuan/stirling-pdf/uptime-kuma/vaultwarden/xiaomusic + projects-console*
bind 目录 21 个：上表 + threadfin/qbittorrent/nas-tools/v2ray/xiaoya/openhuman/alpine/ZeroTier/iptv-epg/sure/firecrawl-build

**≈15-18 个容器**，比 10-31 基线（7 个）多——10 月底后 Boss 又加了不少业务。

## 恢复架构（方案乙定稿）

```
步骤链：
P1  bind 数据补拷     /volume1/docker/* → /volume2/docker/*   （3.5G，~2 分钟）
P2  数据根迁移        判 var/docker 形态：
                       软链 → mv 旧链 + ln -s /volume2/@docker
                       实体 → 改 dockerd.json data-root=/volume2/@docker
                    + 把 /volume1/@docker 的 containers/image/volumes/network 元数据
                       rsync 到 /volume2/@docker（容器定义/镜像层幸存即免 pull）
P3  起服务            synoservicectl --restart pkgctl-ContainerManager
P4  容器拉起          docker start（老容器定义若完整）或按 config 重建（对照 docker-config-export）
P5  验收              docker ps 全 Up + 端口 curl + frpc/隧道回归
```

**核心价值**：@docker 元数据幸存（ro 可读），containers/*.json 里存着每个容器的完整配置——daemon 换数据根后旧容器定义可直接 `docker start`，不必 18 个容器逐个手写 run 命令。bind 数据指到 volume2 新拷后即闭环。

## 决策点（Boss 拍板）

- **D-A**：走「元数据迁移+docker start」路线（保留全部旧容器定义，最快）✅ 建议
- **D-B**：bind 补拷范围：全部 21 目录（3.5G）还是精选业务关键 12 个（≈2.2G，排除 firecrawl-build 1.4G/alpine/nas-tools 等）？建议全拷（量小）
- **D-C**：docker-config-export 4 个周包（~92K）也顺手拷出来做重建参考
- **D-D**：执行节奏：P1+P2 一个脚本（先 dry-run 过目）→ P3+P4 第二个脚本 → 分两次上传执行

已确认待办修正：vaultwarden 密码库应急包实际路径 = `/volume2/RESCUE_FROM_VOL1/data/images/vaultwarden.tar`（204M 双 PASS）。
