# NAS 自托管扩展实装操作手册（四项目）

> 日期：2026-11-12 ｜ 依据：awesome-selfhosted 清单选型 + NAS 资源约束（2核/5GB RAM/余量1T）
> 部署根目录：`/volume1/docker/<name>/` ｜ 数据卷统一落 docker 目录，与现有容器（jellyfin/newapi/vaultwarden）规范一致
> 内存预算：四项目合计目标 <900MB，装一个验一个，超限即停

## 0. 现状基线（实装前实测）

- 已用端口：80/443/3000/3011/3012/3200/5000/5001/5005/5006/5432/6690/8000/8081/8096/9978/22222/33304
- 内存：used 2GB / available 2GB（装前基线，装后逐一对比）
- 本次端口分配：**8080**(Stirling-PDF) **3001**(Uptime-Kuma) **8082**(ShellHub SSH) **8083**(ShellHub Web) **6800**(SiYuan)

## 1. A — Stirling-PDF（PDF 工具箱）

**解决什么问题**：本地全功能 PDF 处理（合并/拆分/OCR/转换/签名/压缩），替代在线 PDF 工具（隐私风险 + 上传大文件慢）。应用场景：13B402 租单处理、office-doc 解析产物加工、文档归档前压缩。
**许可证**：Apache-2.0 ｜ **资源**：~256MB RAM

```bash
mkdir -p /volume1/docker/stirling-pdf/{config,customFiles,logs,tessdata}
cat > /volume1/docker/stirling-pdf/docker-compose.yml <<'EOF'
services:
  stirling-pdf:
    image: stirlingtools/stirling-pdf:latest
    container_name: stirling-pdf
    restart: unless-stopped
    ports:
      - "8080:8080"
    volumes:
      - ./config:/configs
      - ./customFiles:/customFiles/
      - ./logs:/logs/
      - ./tessdata:/usr/share/tesseract-ocr/5/tessdata
    environment:
      - DISABLE_ADDITIONAL_FEATURES=false
      - LANGS=zh_CN
    mem_limit: 512m
    healthcheck:
      test: ["CMD-SHELL", "curl -f http://localhost:8080/ || exit 1"]
      interval: 30s
      timeout: 15s
      retries: 3
EOF
cd /volume1/docker/stirling-pdf && sudo docker compose up -d
```
**验证**：`curl -s -o /dev/null -w '%{http_code}' http://localhost:8080` = 200；浏览器访问 `http://<NAS-IP>:8080`；实跑一次 PDF 合并。
**回滚**：`sudo docker compose down && rm -rf /volume1/docker/stirling-pdf`

## 2. D — Uptime-Kuma（拨测监控/状态页）

**解决什么问题**：现有链路（frp 回环/WebDAV/new-api 网关/Jellyfin）全靠被动 cron 告警，故障靠人发现。Kuma 主动拨测，秒级发现 502/断链，通知走飞书可对接现有卡片链路。应用场景：新-api 网关 502 预警、frps 隧道断连检测、备份通道 WebDAV 健康监测。
**许可证**：MIT ｜ **资源**：~100MB RAM

```bash
mkdir -p /volume1/docker/uptime-kuma
cat > /volume1/docker/uptime-kuma/docker-compose.yml <<'EOF'
services:
  uptime-kuma:
    image: louislam/uptime-kuma:1
    container_name: uptime-kuma
    restart: unless-stopped
    ports:
      - "3001:3001"
    volumes:
      - ./data:/app/data
    mem_limit: 256m
EOF
cd /volume1/docker/uptime-kuma && sudo docker compose up -d
```
**初始化**：浏览器 `http://<NAS-IP>:3001` 创建管理员账号 → 添加监控项（建议首批：new-api 网关、NAS WebDAV、Jellyfin、frps 回环端口）→ 通知设置选「Webhook」对接飞书机器人（与 feishu-alert-ops 链路一致）。
**回滚**：`sudo docker compose down && rm -rf /volume1/docker/uptime-kuma`

## 3. C — ShellHub（Web SSH 网关）

**解决什么问题**：浏览器直接 SSH 到 NAS，免客户端；应急价值最高——gateway/ssh 出问题时 Web SSH 是最后通道。替代方案对比：Termix（更全但 ~400MB 偏重）、Sshwifty（轻但功能弱）。选 ShellHub：Apache-2.0、资源适中、原生支持密钥管理。
**许可证**：Apache-2.0 ｜ **资源**：~150MB RAM

```bash
mkdir -p /volume1/docker/shellhub
cat > /volume1/docker/shellhub/docker-compose.yml <<'EOF'
services:
  shellhub:
    image: shellhubio/shellhub:latest
    container_name: shellhub
    restart: unless-stopped
    ports:
      - "8082:8080"   # SSH 网关
      - "8083:80"     # Web UI
    volumes:
      - /:/host:ro    # 只读挂载宿主，SSHD 模式必需
    environment:
      - SHELLHUB_ENCRYPTOR_ENABLED=false
    mem_limit: 256m
EOF
cd /volume1/docker/shellhub && sudo docker compose up -d
```
**初始化**：浏览器 `http://<NAS-IP>:8083` 注册管理员 → 添加设备（本机 NAS）→ 浏览器内开 SSH 会话验证。
**安全注**：只暴露内网端口，如需外网走现有 frp/ZeroTier 隧道，不直接暴露公网。
**回滚**：`sudo docker compose down && rm -rf /volume1/docker/shellhub`

## 4. B — SiYuan 思源笔记（本地优先知识库）

**解决什么问题**：知识库（hermes-data/knowledge）目前只有文件系统形态，缺 Web 端浏览/编辑。SiYuan 数据落本地 markdown 文件，与现有体系同构。应用场景：手机/外部设备访问知识库、临时记录与 hermes-data 双向同步。
**许可证**：AGPL-3.0 ｜ **资源**：~300MB RAM（四项中最高，最后装，超预算则降级为「文档不实装」）

```bash
mkdir -p /volume1/docker/siyuan/workspace
cat > /volume1/docker/siyuan/docker-compose.yml <<'EOF'
services:
  siyuan:
    image: b3log/siyuan:latest
    container_name: siyuan
    restart: unless-stopped
    ports:
      - "6800:6800"
    volumes:
      - ./workspace:/home/siyuan/workspace
    environment:
      - TZ=Asia/Shanghai
    user: "1000:1000"
    command: ['--workspace=/home/siyuan/workspace/','--accessAuthCode=<生成后填入>']
    mem_limit: 512m
EOF
cd /volume1/docker/siyuan && sudo docker compose up -d
```
**验证**：浏览器 `http://<NAS-IP>:6800` 输入授权码 → 新建笔记本 → 实测 `docker stats siyuan` 内存占用。
**回滚**：`sudo docker compose down && rm -rf /volume1/docker/siyuan`

## 5. 验收与报告

每装完一个：记录 `docker stats` 内存/CPU → 功能冒烟测试 → 写入实装报告（最后统一落 `knowledge/tech/nas-selfhost-expansion/`）。四项目全部完成后输出资源对比基线。
