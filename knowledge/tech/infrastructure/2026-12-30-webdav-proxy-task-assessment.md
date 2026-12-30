# 可行性评估：webdav.ygxpro.online 反代加固（ECS 侧任务书 20261230）

- 日期：2026-12-30
- 任务书：NAS WebDAV `/aliyun_backup/nas-recovery/ecs-task-webdav-proxy-20261230.md`（Boss 已在 NAS 侧批复方案 B）
- 评估人：ECS 小群（决策门：只读核实 → 本评估 → Boss 批准 → 才执行）
- 结论：**技术可行、风险低、可平滑改造；但任务书前提与 ECS 实测有 5 处实质偏差，不能照抄"新建"，应原地加固现有 conf。** 1 个核心决策点需 Boss 拍板。

## 一、任务书方案要点
复用 443 + wildcard 证书，新增子域 server 块，nginx 经 `127.0.0.1:5006` 回环反代 NAS WebDAV（frps→frpc 隧道），零新增公网端口，不碰 frps/iptables/安全组。

## 二、实测现状（证据）

1. **conf 早已存在且在用**：`/etc/nginx/conf.d/webdav.conf`（2026-05-21，36 行）。
   - 已含 80→443 跳转、443 ssl http2、正式 wildcard 证书、HSTS、`client_max_body_size 0`、WebDAV 方法白名单(其他 405)、X-Real-IP/X-Forwarded-* 头。
   - 现后端：`proxy_pass http://127.0.0.1:5005;`（**HTTP 明文口**）。
   - `proxy_read_timeout 300`（任务书要 3600）；有 `proxy_request_buffering off`，**缺** `proxy_buffering off`/`proxy_http_version 1.1`/`proxy_send_timeout`/独立 access_log。
2. **真实在网流量**：`access.log` 显示 Boss 的 Mac（120.229.59.216）今天 00:10 仍用浏览器访问 `https://webdav.ygxpro.online/`。→ 在用服务，禁止粗暴新建/破坏，只可原地平滑改。
3. **5005 与 5006 后端实测行为一致**（均 frps 监听，Server: Apache，同一 NAS WebDAV）：
   - `GET /` → **404**（Apache 根路径无索引，正常）
   - `PROPFIND /` → **401**（认证强制）；`GET /webdav/ /home/ /aliyun_backup/` → 401
   - 即 5005(HTTP)、5006(HTTPS) 都通，认证行为无差异。
4. **5006 TLS 证书**：`CN=ygx.synology.me`，Let's Encrypt 签发但 **2025-08-24 已过期**（非自签，但过期等价告警）。nginx 反代必须 `proxy_ssl_verify off`；公网用户看到的始终是 ECS 的正式 wildcard 证书，不受此影响。
5. **ECS 正式证书**：`*.ygxpro.online`，有效期 2026-12-23 ~ 2027-03-23，健康，覆盖 webdav 子域。
6. **DNS 已存在**：`webdav.ygxpro.online → 47.119.177.194`（getent + 阿里 DoH 双确认；`dig` 在 ECS 上因出站 53 受限返回空，属假象）。公网直连 `https://webdav.ygxpro.online/` 现已可达（走旧 5005 通道）。
7. **aliyun CLI 无凭据**：二进制在 `/usr/local/bin/aliyun`，但 `/root/.aliyun/config.json` 不存在。遵任务书"不临时找凭据"，且 DNS 已在，步骤 3 **无需动作**。
8. **`/etc/nginx` 非 git 仓库**：commit/push 跳过（回执注明）。
9. 基线：`nginx -t` OK；nginx 1.24.0 active；443/5005/5006 均在监听。

## 三、任务书前提 vs 实测差异表

| # | 任务书声称 | ECS 实测 | 处置 |
|---|---|---|---|
| 1 | "新建" webdav server 块 | conf 5/21 已存在且在用 | **改为原地加固**（先备份 .bak-20261230） |
| 2 | proxy_pass `https://127.0.0.1:5006` | 现网走 `http://127.0.0.1:5005`，两口行为等价 | **核心决策点**（见下） |
| 3 | 步骤 3 加 DNS A 记录 | DNS 早已解析到 EIP | 无需动作 |
| 4 | NAS 5006 是"自签证书" | LE 签发但已过期 | 仍须 proxy_ssl_verify off；公网证书不受影响 |
| 5 | 自证 `GET /` 预期 401 | GET / 实测 404；**PROPFIND /** 才 401 | 判据修正为 PROPFIND→401（两者都贴） |

## 四、核心决策点（需 Boss 拍板）

**后端是否从 5005(HTTP) 切到 5006(HTTPS)？**
- 链路：nginx →(127.0.0.1 本机回环)→ frps →(frp 加密隧道)→ frpc → NAS。nginx↔frps 段本就是本机回环，且 frp 隧道本身加密，5005/5006 在这一段的实际安全差异极小；5006 多一层 NAS Apache TLS，但其证书已过期且 verify off，属"加密不验证身份"。
- 切 5006 的理由：与 NAS 侧 `[webdav] 5006` 隧道登记口径一致；未来若 5005 口下线不受影响；遵任务书（NAS 侧已批方案 B）。实测 PROPFIND→401 全通，风险低。
- 留 5005 的理由：当前在用、零变更、最小改动；功能与认证实测无差异。
- 评估人倾向：**切 5006**（遵已批方案 B + 实测通过），但因属改在用服务，列 Boss 决定。

其余子项（技术上明确更优，默认全做，Boss 可否决）：
- 原地改、不新建；保留现有 80 跳转/HSTS/方法白名单/X-Real-IP/XFF（XFF 是任务书"后续 fail2ban 读 401"的前置）；
- 补齐任务书要求：`proxy_http_version 1.1`、`proxy_read/send_timeout 3600s`、`proxy_buffering off`、独立 `access_log /var/log/nginx/webdav.ygxpro.online.access.log`；
- 不引入 nginx 层 Basic Auth（遵任务书，认证归 NAS）；不加 limit_req（遵任务书）。

## 五、执行计划（批准后）
1. `cp /etc/nginx/conf.d/webdav.conf{,.bak-20261230}`（/etc 用 /tmp 中转：先写 /tmp，diff+全文回读核对，再 cp 覆盖）。
2. 写新 conf 到 /tmp：按决策点选定 5006 或 5005；保留上述加固项与任务书新增项。
3. `nginx -t` 通过后 `systemctl reload nginx`（reload 平滑不断连）。
4. 自证：nginx -t 输出、新 conf 全文、`PROPFIND / →401`（附 GET /→404 说明）、回归 console→200、dc/hermes→200/302、DNS 现状。
5. 结果写 WebDAV 同目录 `ecs-task-webdav-proxy-20261230-result.md`，末尾 `[DONE] <时间>`。

## 六、红线与回滚
- 只动 webdav.conf 一个文件；不碰 frps/iptables/安全组/其他 server 块/证书文件；443 已开放无需任何防火墙改动。
- 回滚（秒级）：`cp webdav.conf.bak-20261230 webdav.conf && systemctl reload nginx`。
