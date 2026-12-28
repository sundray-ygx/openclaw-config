# 评估：dc.ygxpro.online 承接 Hermes Webapp（/hermes/ 子路径反代）

日期: 2026-12-28 | 任务书来源: aliyun_backup/nas-recovery/ecs-task-dc-hermes-webapp-20261228.md
结论: **可行，按任务书执行无技术障碍**。改动面 = dc.conf 443 块插 1 个 location，回滚秒级。

## 一、逐项核实（任务书 vs 实况）

| # | 任务书声称 | 实测 | 判定 |
|---|-----------|------|------|
| 1 | server 块定位 grep | 唯一命中 /etc/nginx/conf.d/dc.conf | ✅ |
| 2 | $connection_upgrade map | 已有 00-ws-map.conf（00- 前缀最先加载，''→close，符合 11-17 note 事故教训）| ✅ 复用，不补 |
| 3 | 插入点 /api/ 之前 | dc.conf L45 location /api/，其前为 location /(L35) | ✅ 位置明确 |
| 4 | NAS frpc 未重启、9120 未上线 | ECS 侧 ss 无 9120 监听，与背景一致 | ✅ 预期 502 |
| 5 | frps 正常 | pid 2343043 自 Jun11 运行，NAS frpc 连接 ESTAB | ✅ 隧道注册即时生效 |
| 6 | TLS | 通配符证书 *.ygxpro.online 覆盖 dc 子域 | ✅ |
| 7 | proxy_pass 无尾斜杠全路径透传 | nginx 规则确认：无 URI 部分不改写路径，/hermes/xxx 原样透传 | ✅ 写法正确 |

## 二、差异与观察点（不阻塞）

1. **map 分支写法**：任务书模板 `'' '';` vs 现库 `'' close;`——语义等同，close 是 11-17 事故后的定版写法，复用现库。
2. **9120 绑定地址**：任务书称"remote_port 9120 在 ECS 侧是 127.0.0.1:9120"。实测 frps.toml **未配 proxyBindAddr**，frp 默认 remote port 绑 0.0.0.0——即隧道上线后 9120 实际监听全网卡，并非仅回环。公网是否可达取决于 ECS 安全组：9120 **不在** 11-13 定版放行清单（80/443/23456/7000/7023）→ 默认 deny，公网不可达。实际效果=任务书意图成立，但机制是"安全组挡"而非"只绑回环"。不阻塞；建议隧道上线后 `ss -tlnp | grep 9120` + EIP 自环取证，归档备查。
3. **任务书"只动一个 server 块"**：dc.conf 里 dc.ygxpro.online 实有两个 server 块（80 重定向 + 443 主配置），只在 443 块插入。80 块无需动。语义无冲突。

## 三、风险评估

- 影响面：/hermes/ 与现有 / /api/ /socket.io/ 前缀无重叠，nginx location 独立匹配，不劫持现有流量；主站 / 仍走 3346。
- 失效模式：隧道未上线期间 /hermes/ 502，其他路径不受影响。
- 回滚：改前 .bak-20261228 备份，cp 回滚 + reload，秒级。
- WS 兜底：Upgrade+map Connection 写法符合 note 事故教训（非 WS 请求 Connection=close，POST 不挂）。

## 四、执行计划（批准后）

1. cp dc.conf → dc.conf.bak-20261228-hermes-webapp
2. /tmp 中转改（patch 拒写 /etc，走中转+cp）→ diff + 全文回读核对（幻字教训）
3. cp 覆盖 → nginx -t → nginx -s reload（热加载不断连接）
4. 自证四项回执：nginx -t、grep location 输出、curl /hermes/（预期502）、curl 主站（预期200）
5. 附加：记录 9120 绑定观察项，待 NAS 侧 frpc 重启后取证

## 五、决策点

- D1: 批准按任务书执行（步骤 1-4）→ **已批**（Boss 2026-12-28）
- D2: reload 方式确认（nginx -s reload 热加载）→ **已批**
- D3: 观察点 2（9120 公网暴露机制=安全组挡，非回环绑定）接受"上线后只读取证归档"处置 → **已批**

## 六、执行回执（2026-12-28）

| 步骤 | 结果 |
|------|------|
| 备份 | dc.conf.bak-20261228-hermes-webapp（2532B，cp -a 保留属性）|
| /tmp 中转 patch | 43a44,59 插入 17 行，diff 干净无幻字，关键行 grep 计数 5/5 |
| nginx -t（覆盖前+后各一次）| syntax ok / test successful |
| reload | nginx -s reload 成功，master pid 1574340 未变（热加载）|
| curl /hermes/ | **502** = 预期（NAS frpc 未重启，9120 隧道未上线）|
| curl 主站 / | **200** = 主站不受影响 ✅ |

回滚方式：`cp dc.conf.bak-20261228-hermes-webapp dc.conf && nginx -s reload`

## 七、待办（NAS 侧 frpc 重启后）

~~1. ECS 侧取证（观察点2）~~ → **已完成（2026-12-28）**：9120 绑 `*:9120`（0.0.0.0，非回环）但 EIP 47.119.177.194 自环 9120 不可达 = 安全组 deny 封死公网，机制坐实，无暴露面风险。
~~2. curl /hermes/ 应转 200/302（登录门）~~ → 已完成，见 fix 附录。
3. Hermes 侧三项全验：静态资源/WS/会话 → 部分完成（登录页 200、WS 握手 401=端点活未授权，会话验证需 Boss 登录）。

## 八、修正附录（ecs-task-dc-hermes-webapp-fix-20261228.md，2026-12-28 执行）

原任务书红线「禁尾斜杠」被 NAS 源码取证推翻（gateway 契约=上游收裸路径，前缀仅走 header），修正任务书为准。

| 项 | 结果 |
|----|------|
| 改动 | 仅 L46 一行：`proxy_pass http://127.0.0.1:9120;` → `...9120/;`（剥 /hermes 前缀）|
| 备份 | dc.conf.bak-20261228-fix-prefix |
| 修正前实况 | 302 → `next=%2Fhermes%2Fhermes%2F` 双前缀死循环（当场复现任务书根因）|
| nginx -t | 前后各一次全过 |
| /hermes/ | 302 → `login?next=%2Fhermes%2F` **单前缀自洽** ✅ |
| 登录页跟随 302 | 200 ✅ |
| /hermes/api/ws 握手 | 401 = WS 端点活、等鉴权 ✅（路径透传正确）|
| 主站 / 回归 | 200 ✅ |
| /api/health 回归 | 404（该路径上游无此路由，属数字中心 API 正常响应，未受影响）|

回滚：`cp dc.conf.bak-20261228-fix-prefix dc.conf && nginx -s reload`

剩余：Boss 浏览器登录 dc.ygxpro.online/hermes/ 做会话级终验。
