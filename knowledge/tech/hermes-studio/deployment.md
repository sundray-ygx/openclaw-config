# Hermes Studio 部署与运维手册

> 部署日期：2026-09-04 ｜ 版本：hermes-web-ui v0.7.16 ｜ 位置：NAS (/root/hermes-studio)

## 一、部署架构

```
用户浏览器
   │ https://hermes.ygxpro.online (443, Let's Encrypt *.ygxpro.online)
   ▼
ECS (47.119.177.194) nginx 反向代理 (nginx/1.24.0)
   │ proxy_pass → 127.0.0.1:8648
   ▼
frps (ECS, 端口7000控制) ←── frpc (NAS, /volume1/Frp/frpc.toml, systemd: frpc.service)
   │ 隧道 [hermes-studio]: NAS 8648 → ECS 8648
   ▼
NAS Docker 容器 hermes-studio (network_mode: host, 监听 0.0.0.0:8648)
```

## 二、文件清单（NAS /root/hermes-studio/）

| 文件 | 用途 |
|------|------|
| docker-compose.yml | 主编排（host 网络、挂载、环境变量） |
| .env | ANTHROPIC_AUTH_TOKEN（600 权限，compose 变量替换用） |
| claude-prep.sh | 容器启动前准备 Claude Code 环境（seed 配置 + 软链） |
| sync-init-data.sh | 宿主 ~/.hermes → Studio data/ 单向同步（可重复执行） |
| ecs-nginx-config.conf | ECS 端 nginx 配置参考（实际以 ECS 上已配置为准） |
| data/ | Studio 的 .hermes（独立于宿主 /root/.hermes） |
| studio-data/ | Studio 自身状态（日志 server.log、设备身份等） |

## 三、挂载映射（容器内视角）

| 宿主 | 容器 | 说明 |
|------|------|------|
| ./data | /home/agent/.hermes | Studio 的 Hermes 数据 |
| ./studio-data | /home/agent/.hermes-web-ui | Studio 状态 |
| /volume1/homes/ygx | /volume1/homes/ygx | 同路径挂载，Claude 配置里的绝对路径直接生效 |
| /usr/local/node-v22.19.0-linux-x64 | /usr/local/node-v22 (ro) | Claude Code 二进制 |
| /root/.claude → /root/claude-config (ro) | 启动时复制到 /root/.claude（可写副本） |
| /root/.claude.json → /root/claude-config.json (ro) | 复制到 /root/.claude.json |
| /root/.hermes/knowledge 等 | data/ 内符号链接 | knowledge/scripts/projects 只读共享 |
| /volume1/hermes-data/knowledge | /root/.hermes/knowledge (rw) | 知识库真身（2026-09-04 补挂载，修复断链） |
| /volume1/hermes-data/projects | /root/.hermes/projects (ro) | 宿主生产项目（只读参考） |
| /root/.hermes/scripts | /root/.hermes/scripts (ro) | 宿主 cron 脚本（只读参考） |

> 挂载说明：data/ 内的 knowledge/projects/scripts 是指向 /root/.hermes/* 的 symlink，
> 目标路径由上述三个 bind mount 提供真身。若宿主 AGENTS.md 修改路径约定，需同步调整挂载。

## 四、Claude Code 接入（A2 方案，已验证 ✅)

- 容器内 `claude` 2.1.232 可用，冒烟测试通过（走宿主 model-proxy → zai glm-5）
- 关键：`network_mode: host` 使容器内 127.0.0.1:3456 = 宿主 model-proxy
- 环境变量 `ANTHROPIC_AUTH_TOKEN`（来自 .env）+ `ANTHROPIC_BASE_URL=http://127.0.0.1:3456`
  必须由 compose 注入 —— **非交互模式(-p)下 Claude Code 不读 settings.json 的 env 段**
- 凭据/插件随容器重建自动重新 seed（claude-prep.sh 幂等）
- 容器内 /root/.claude 是副本，运行时写入（session/telemetry）不回写宿主

## 五、日常运维

```bash
# 状态
docker ps --filter name=hermes-studio
curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8648/

# 重启
cd /root/hermes-studio && docker compose up -d --force-recreate

# 日志
docker logs hermes-studio --tail 50
tail -f studio-data/logs/server.log

# 更新镜像
docker pull ekkoye8888/hermes-web-ui:latest
cd /root/hermes-studio && docker compose up -d --force-recreate

# 同步宿主新增 Skill/配置到 Studio（单向）
/root/hermes-studio/sync-init-data.sh
```

## 六、已知问题

1. **Studio 内置 Hermes v0.21.0 忽略 `auth_type`/`headers`**：
   - zai(coding/paas/v4) 和 volcengine(coding/v3) 的 /models 探测 401
   - 处置：在 Studio 模型管理界面重新录入这两个 provider（见下方 C1 指引）
2. **frpc 日志缺失**：frpc.toml 的 `log.to` INI 语法在 frpc 0.60 下未生效，排障用 `systemctl status frpc` + 外网探活
3. **宿主 TUI 与 Studio 双环境**：数据单向初始化，各自独立演进（主从策略 D1）

## 七、主从策略（D1，已定）

- **Studio 为主**：交互使用、新 Skill、新工作流、新 Cron
- **宿主 TUI 保留**：存量 17 个 cron 任务（含 gateway/飞书推送链路）暂不迁移
- 迁移 cron 前提：jobs.json 格式已验证互通，但任务内 workdir=/root/.hermes、
  脚本绝对路径、飞书推送依赖需逐条改写为容器路径后才可迁移
- OpenClaw（ECS）：暂不接入（2026-09-04 决策）

## 八、ECS 端配置（备忘）

- nginx: hermes.ygxpro.online → 127.0.0.1:8648（含 WebSocket upgrade 头、超时 3600s）
- frps 需允许 8648 端口
- 证书：Let's Encrypt 通配符 *.ygxpro.online
