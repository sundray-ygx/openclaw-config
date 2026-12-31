# NAS 自托管扩展实装报告（四项目）

> 日期：2026-11-12 ｜ 选型依据：awesome-selfhosted 清单（报告见 `../awesome-selfhosted/`）+ NAS 资源约束
> 操作手册：`expansion-playbook-20261112.md` ｜ 全部 Docker Compose 部署，数据卷落 `/volume1/docker/<name>/`

## 1. 部署结果总览（实测）

| 项目 | 端口 | 内存占用 | 状态 | 验收 |
|---|---|---|---|---|
| Stirling-PDF | 8080 | **420MB**（limit 512m，贴线） | healthy | 合并 API 实跑 200，产出 19.7KB 合法 PDF |
| Uptime-Kuma | 3001 | **104MB** | Up | HTTP 302→初始化页正常 |
| ShellHub（server+ui+postgres+redis 四容器） | 8082(SSH)/8083(Web) | **~153MB** | 全部 healthy | WebUI 200，API healthcheck 200 |
| SiYuan | 6800 | **46MB** | Up | check-auth 200（授权码 `sq-2026-siyuan`） |
| **合计** | — | **~723MB** | — | 系统内存 available 保持 ~2GB，可控 |

## 2. 各项目价值与使用入口

### Stirling-PDF（Apache-2.0，96k★）
- **解决**：PDF 本地处理（合并/拆分/OCR/签名/压缩），替代在线工具的隐私风险。
- **入口**：`http://<NAS-IP>:8080`，默认账号 `admin` / `stirling`（**首登后立即改密**）。
- **API 已验证**：`POST /api/v1/general/merge-pdfs`（Bearer token 登录 `/api/v1/auth/login`，JSON 体）。
- **注意**：启动期内存冲到 496MB，稳定后 ~420MB；LibreOffice 内置（txt→pdf 转换已实测可用）。

### Uptime-Kuma（MIT）
- **解决**：frp 隧道/new-api 网关/WebDAV 等链路的主动拨测，502/断连秒级发现（此前全靠被动 cron 告警）。
- **入口**：`http://<NAS-IP>:3001`，首次访问创建管理员。
- **建议首批监控项**：new-api 网关(3011)、NAS WebDAV、Jellyfin(8096)、ShellHub(8083)、SiYuan(6800)；通知走 Webhook 对接飞书（feishu-alert-ops 链路）。

### ShellHub（Apache-2.0）
- **解决**：浏览器 Web SSH 网关，免客户端应急排障（gateway/sshd 故障时的最后通道）。
- **入口**：`http://<NAS-IP>:8083`；SSH 网关端口 8082。
- **部署形态**：官方多容器（server/ui/postgres:18/valkey），密钥三件套已生成并 600 权限落 `/volume1/docker/shellhub/`。
- **安全**：仅内网端口，外网走 frp/ZeroTier，勿直接暴露。

### SiYuan 思源笔记（AGPL-3.0）
- **解决**：知识库的 Web 端浏览/编辑，数据落本地文件与 hermes-data 同构。
- **入口**：`http://<NAS-IP>:6800`，授权码 `sq-2026-siyuan`。
- **部署坑**（实测三连）：①`user: 1000` 与镜像 entrypoint 冲突（自建组无权限），去掉；②新版镜像入口是 `kernel`，须显式 `serve` 子命令；③**v3+ 固定端口 6806（kernel）+35010（HTTPS）**，挂 `/siyuan/workspace`，宿主 6800→容器 6806 映射。

## 3. 实装过程坑（复用价值）

1. **Docker Hub 拉取慢**（非墙死）：compose up 后 200s+ 无输出属正常，等 background 通知勿重复发起（stirling 首拉 ~5 分钟）。
2. **Bind mount 目录必须预建**：uptime-kuma `./data` 未建直接失败（`Bind mount failed`），先 mkdir+chown 再 up。
3. **compose 镜像源 `restart: unless-stopped` 已统一**，NAS 重启后自动拉起。
4. **端口规划**：避开 NAS 已占 22 段/80 段，新项目统一 6800-8083 高位段。

## 4. 资源基线对比（装前 vs 装后）

| 指标 | 装前 | 装后 |
|---|---|---|
| 内存 available | ~2.0GB | ~2.0GB（新容器合计 723MB，置换出部分 buff/cache） |
| 容器数 | 8 | 15（+4 项目共 7 容器） |
| 负载 load1 | 0.57 | 未显著变化（四项目 CPU 均 <2%） |

**结论**：四项目总内存 ~723MB，在 5GB 机型可承受范围内；Stirling-PDF 是大头（420MB），如后续内存吃紧第一个裁它。

## 5. 回滚手册

```bash
# 单项目回滚（数据一并删除，慎用）
cd /volume1/docker/<name> && sudo docker compose down && sudo rm -rf /volume1/docker/<name>
# ShellHub 为多 compose：-f docker-compose.yml -f docker-compose.postgres.yml down
```
