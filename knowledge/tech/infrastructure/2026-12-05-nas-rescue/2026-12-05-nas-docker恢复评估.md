# NAS Docker 业务恢复评估（2026-12-05 15:35，ECS 侧推理）

## 0. 现状与关键矛盾

Boss 通报：NAS docker 容器全部停止、docker 服务也停了。
本轮抢救已确认：**volume1（坏盘）ro 只读挂载**。

**关键矛盾（一步步推理）**：
1. DSM 的 Docker 套件（Container Manager）数据根在 `/volume1/@docker/`——镜像层、容器定义、卷全在坏盘上
2. 容器的 bind mount 数据在 `/volume1/docker/`（13 个业务目录，3.5G）——也在坏盘上
3. volume1 现在是 **ro**——docker daemon 需要**读写**它的数据根才能起（写 container 元数据、日志、网络配置等）
4. **结论：坏盘 ro 状态下，Docker 套件无法在原位恢复**——daemon 起来第一步写 @docker 就会失败
5. 唯一出路：**把 docker 数据根迁到 volume2**，让 daemon 指 volume2 重建

## 1. 我们有什么（资产盘点）

| 资产 | 位置 | 状态 |
|---|---|---|
| 7 容器定义基线 | 10-31 案卷 | jellyfin / new-api / iptv-api / vaultwarden / sing-box / newapi-bridge / console-api（+ 可能的 studio） |
| docker-config-export | volume1/hermes-data/docker-config-export（100K，周日 03:45 cron 产物） | **容器配置导出**——有 runbook 价值，但 12-05 是周四，最近一份是 11-29（周日）？需确认内容新鲜度 |
| bind 数据 | /volume1/docker/* | ro 可读——**可以先补拷到 volume2** |
| 镜像 | /volume1/@docker/（plan3 du 超时没盘到体量） | ro 可读——可选：tar 出镜像层；或直接 docker pull 重拉（更干净） |
| 10-31 恢复先例 | skill nas-rootfs-recovery | 「bind 源缺失容器的拉起」五步法 + 禁 latest 钉 digest 原则 |

## 2. 恢复策略对比

### 方案甲：DSM 套件数据根迁移（正路，但动作重）
把 `/volume1/@docker` 迁到 `/volume2/@docker`——DSM 7 的 Container Manager 支持在 GUI 里改位置，但 SSH 下要动 `/var/packages/Docker/etc/dockerd.json`（或 ContainerManager）+ `synoservicectl` 重启套件。
**风险**：ro 坏盘上 @docker 有旧状态（containers.json 引用旧路径），daemon 起来后可能尝试恢复旧容器定义 → bind 源还是 ro 坏盘 → 报错循环。需要清理状态。
**工作量**：中等；**不确定性**：中。

### 方案乙：干净重建（推荐）
不动 @docker 旧数据（留给换盘后考古），在 volume2 起全新 docker 数据根：
1. 补拷 `/volume1/docker/*` bind 数据 → `/volume2/docker/*`（3.5G，坏盘只读安全）
2. 导出 docker-config-export 作参考（100K）
3. 改 daemon 配置指 volume2 数据根（`dockerd.json` 的 data-root 或 DSM 套件配置）
4. 按 10-31 基线逐个 `docker run` 重建 7 容器（钉镜像版本，bind 指 volume2/docker/*）
5. 逐容器验证（端口/日志）
**风险**：低（旧数据零接触）；**工作量**：脚本化后一次跑完；**与换盘路径兼容**：换盘后 volume1 重建，volume2 的 docker 数据根再迁回或保留皆可。

### 方案丙：不修 docker，业务迁 ECS
ECS 没有 jellyfin/iptv 的媒体库挂载条件，vaultwarden 数据在 volume2 有 tar 备份可起 ECS 版，但 sing-box/new-api 与 NAS 内网拓扑耦合。
**结论**：只适合个别容器（如 vaultwarden 应急），不能整体替代。

**推荐：方案乙。**

## 3. 分阶段执行设计（方案乙落地）

### P0 只读盘点（5 分钟，零风险）
- 确认 docker 套件名（Docker vs ContainerManager）与当前状态
- `ls /volume1/@docker` 顶层 + `du` 体量（ro 读安全）
- `ls /volume1/docker/` 13 目录清单与体量
- 导出 docker-config-export 内容清单（容器名+镜像+参数）
- 检查 volume2 剩余空间（当前 ~330G，足够）

### P1 数据迁移（15 分钟）
- 补拷 /volume1/docker/* → /volume2/docker/*（3.5G）
- （可选）导出 /volume1/@docker 的 containers 元数据 json 作参考

### P2 daemon 切换（关键决策点）
DSM 7.2 的 Docker 套件数据根迁移有两条路：
- **路 A（套件层）**：改 `/var/packages/Docker/etc/dockerd.json`（或 ContainerManager 同名文件）的 `data-root` → `synoservicectl --restart pkgctl-Docker`
- **路 B（原生 dockerd）**：`/etc/docker/daemon.json` `{"data-root":"/volume2/@docker"}` → `systemctl restart pkgctl-Docker`（DSM 的 pkgctl 包装会读它）
具体走哪条要 P0 盘出套件形态后定（脚本会探测）。

### P3 容器重建（按优先级，每个独立可跳过）
优先级（沿用 10-31 定版）：
1. **vaultwarden**（密码库，凭据中枢）——数据源：/volume2/RESCUE_FROM_VOL1/data/vaultwarden.tar（204M，双 PASS 已验）
2. **new-api / newapi-bridge**（GLM 网关链路，ECS 侧也依赖）
3. **sing-box**（代理出网）
4. **jellyfin / iptv-api**（媒体，media 在 volume2 有副本）
5. **console-api**（hermes projects 控制台）
6. **studio**（如在基线内）
每容器：钉版本镜像 pull → bind 指 volume2/docker/<name> → start → 日志+端口验证。

### P4 验收与巡检回归
- 7 容器 `docker ps` 全 Up
- 关键端口 curl（vaultwarden 3011?/new-api 3000?/jellyfin 8096——具体以 P0 盘点为准）
- frpc 隧道关联恢复（webdav 5005 断的问题可能与 docker 无关，frpc 是独立二进制——已在跑）

## 4. 决策点（请 Boss 拍板）

- **D1**：方案选乙（干净重建）？甲（迁移旧状态）？还是先只做 P0 盘点再定？
- **D2**：docker 数据根新位置：`/volume2/@docker`（标准位）？
- **D3**：容器重建范围：全部 7 个？还是先 vaultwarden+new-api 链路（业务关键最小集），jellyfin/iptv 等 media 类等换盘后再说？
- **D4**：@docker 旧数据（镜像层，可能 10G+）要不要先 tar 备份到 volume2 再动？（不动它就不需要；纯考古用）

**建议**：先跑 P0 盘点脚本（纯只读），拿着实测数据回来我再定 P2 的 daemon 路线 + 出 P1-P3 完整脚本。盲写 daemon 配置脚本容易踩 DSM 套件形态的坑。
