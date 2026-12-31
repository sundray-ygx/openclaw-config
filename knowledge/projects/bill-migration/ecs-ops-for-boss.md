# ECS 侧操作 — Bill_to_Notion 迁移

> NAS 侧已部署完成，需要 ECS 侧执行以下操作完成迁移

---

## 第一步：同步数据文件到 NAS

在 ECS 上执行：

```bash
# 通过 SCP 把 .env 和 database.sqlite 传到 NAS
scp -P 7022 /home/ygx/python/Import_Bill_To_Notion/.env root@127.0.0.1:/opt/bill-to-notion/.env
scp -P 7022 /home/ygx/python/Import_Bill_To_Notion/data/database.sqlite root@127.0.0.1:/opt/bill-to-notion/data/database.sqlite
```

> ⚠️ 注意：ECS 到 NAS 走 frp SSH 通道（端口 7023 映射到 NAS 22222）
> 实际命令：`scp -P 7023 file root@127.0.0.1:/opt/bill-to-notion/...`

或者如果 SCP 不通，可以用 WebDAV：
```bash
curl -T /home/ygx/python/Import_Bill_To_Notion/.env http://aliyun-ygx:password@127.0.0.1:5005/bill-migration/.env
curl -T /home/ygx/python/Import_Bill_To_Notion/data/database.sqlite http://aliyun-ygx:password@127.0.0.1:5005/bill-migration/database.sqlite
```

---

## 第二步：确认 NAS 服务启动

数据文件到位后，通知我在 NAS 上启动服务验证。

或者你直接在 NAS 上执行：
```bash
cd /opt/bill-to-notion && bash start.sh &
curl -I http://127.0.0.1:8000
```

---

## 第三步：修改 ECS nginx 配置

确认 NAS 服务正常后，修改 nginx：

```bash
# 编辑 /etc/nginx/conf.d/bill.conf
# 将 proxy_pass 从 http://127.0.0.1:8000 改为 http://127.0.0.1:8001

sed -i 's|proxy_pass http://127.0.0.1:8000|proxy_pass http://127.0.0.1:8001|' /etc/nginx/conf.d/bill.conf

# 验证并重载
nginx -t && systemctl reload nginx

# 验证外部访问
curl -I https://bill.ygxpro.online
```

---

## 第四步：停止 ECS 本地的 web_service

```bash
# 找到并停止 ECS 上的 bill 服务
ps aux | grep web_service | grep -v grep
kill <pid>

# 确认端口释放
ss -tlnp | grep 8000
```

---

## 第五步：配置 NAS 开机自启（Synology Task Scheduler）

在 NAS 的 DSM 界面操作：
1. **控制面板 → 任务计划 → 新增 → 触发的任务 → 用户自定义脚本**
2. 常规：任务名 `bill-to-notion`，用户 `root`，事件 `开机`
3. 任务设置 → 用户自定义脚本：
   ```bash
   /opt/bill-to-notion/start.sh &
   ```
4. 保存

---

## 回滚方案

如果 NAS 服务异常：
```bash
# 1. 恢复 nginx
sed -i 's|127.0.0.1:8001|127.0.0.1:8000|' /etc/nginx/conf.d/bill.conf
nginx -t && systemctl reload nginx

# 2. 重启 ECS 服务
cd /home/ygx/python/Import_Bill_To_Notion && source .venv/bin/activate
nohup python3.8 -m web_service.main &
```
