# Hermes 数据共享优化 - 宿主机操作手册

> 方案：B（完整持久化）
> 生成时间：2026-09-04
> 操作位置：群晖 NAS 宿主机（SSH 登录后）
> 预估时间：30 分钟
> 风险等级：中（涉及容器重启和数据迁移，已备份）

---

## 一、前置准备

### 1.1 备份确认（已完成）

容器内数据已备份到 knowledge 目录（持久化）：

```bash
# 备份文件位于（容器内路径）：
/root/.hermes/knowledge/tech/hermes/backup/
  ├─ hermes-home-backup-20260904-175340.tar.gz   (24.8 MB)  ← Hermes 核心数据
  ├─ opt-data-backup-20260904-175340.tar.gz       (3.1 MB)   ← WRITE_SAFE_ROOT 数据
  └─ hermes-web-ui-backup-20260904-175340.tar.gz  (2.5 MB)   ← Studio 状态

# 对应宿主路径（knowledge 是共享的）：
/volume1/@syno/hermes-data/knowledge/tech/hermes/backup/
```

### 1.2 确认当前容器信息

```bash
# 查看容器名和状态
docker ps | grep hermes

# 查看当前挂载配置
docker inspect hermes-webui | jq '.[0].Mounts'
```

---

## 二、操作步骤（按顺序执行）

### 步骤 1：在宿主机准备 hermes-home 目录

**目标：** 将 Hermes 核心数据从容器 volume 迁移到宿主机 hermes-data 目录。

```bash
# 进入 hermes-data 目录（knowledge/projects 的上级目录）
cd /volume1/@syno/hermes-data/

# 检查目录结构
ls -la
# 应该能看到 knowledge/ projects/ 等目录

# 创建 hermes-home 目录（放 Hermes 主目录数据）
mkdir -p hermes-home

# 创建 hermes-web-ui 目录（放 Studio 状态数据）
mkdir -p hermes-web-ui
```

### 步骤 2：从备份恢复数据到宿主机

```bash
cd /volume1/@syno/hermes-data/

# 解压 Hermes 主目录备份到 hermes-home/
tar -xzf knowledge/tech/hermes/backup/hermes-home-backup-20260904-175340.tar.gz -C hermes-home/

# 解压 Studio 数据备份到 hermes-web-ui/
tar -xzf knowledge/tech/hermes/backup/hermes-web-ui-backup-20260904-175340.tar.gz -C hermes-web-ui/

# 解压 /opt/data 备份（可选，lazy-packages 可以重新下载）
tar -xzf knowledge/tech/hermes/backup/opt-data-backup-20260904-175340.tar.gz -C hermes-home/

# 验证
ls -la hermes-home/
ls -la hermes-web-ui/
```

### 步骤 3：处理 knowledge/projects/scripts 软链

容器内的 `knowledge/`、`projects/`、`scripts/` 是软链，指向 `/root/.hermes/` 下的对应目录。
迁移后需要在新的 `hermes-home/` 里也建立同样的软链结构，或者直接用挂载覆盖。

**推荐方案：** 直接通过 docker volume 挂载覆盖，不需要软链。

```bash
# 检查 hermes-home/ 里是否有软链
ls -la /volume1/@syno/hermes-data/hermes-home/ | grep lrwx

# 如果有 knowledge/projects/scripts 软链，删除它们（挂载会覆盖）
cd /volume1/@syno/hermes-data/hermes-home/
rm -f knowledge projects scripts
```

### 步骤 4：停止当前容器

```bash
docker stop hermes-webui
```

### 步骤 5：修改容器挂载配置

**先确认当前的 docker 启动方式：**

```bash
# 查看容器详细信息
docker inspect hermes-webui | jq '.[0].Config.Env'
docker inspect hermes-webui | jq '.[0].Mounts'
```

**有两种方式修改：**

#### 方式 A：docker-compose（推荐，如果之前是用 compose 启动的）

找到 docker-compose.yml 文件，修改 volumes 和 environment 部分。

```yaml
services:
  hermes-webui:
    # ... 其他配置保持不变 ...
    
    volumes:
      # ===== 修改前 =====
      # - <docker volume>:/home/agent/.hermes
      # - <docker volume>:/home/agent/.hermes-web-ui
      # - /volume1/@syno/hermes-data/knowledge:/root/.hermes/knowledge:rw
      # - /volume1/@syno/hermes-data/projects:/root/.hermes/projects:ro
      # - /root/.hermes/scripts:/root/.hermes/scripts:ro
      # - /root/claude-config:/root/claude-config:ro
      # - /root/claude-config.json:/root/claude-config.json:ro
      
      # ===== 修改后 =====
      # 1. Hermes 主目录整体挂载到宿主机
      - /volume1/@syno/hermes-data/hermes-home:/home/agent/.hermes:rw
      
      # 2. Studio 状态目录挂载到宿主机
      - /volume1/@syno/hermes-data/hermes-web-ui:/home/agent/.hermes-web-ui:rw
      
      # 3. knowledge 直接挂到 hermes-home 下（替换原来的 /root/.hermes/knowledge）
      - /volume1/@syno/hermes-data/knowledge:/home/agent/.hermes/knowledge:rw
      
      # 4. projects 改为读写
      - /volume1/@syno/hermes-data/projects:/home/agent/.hermes/projects:rw
      
      # 5. scripts 改为读写（可选，不需要可以不挂或保持 ro）
      - /root/.hermes/scripts:/home/agent/.hermes/scripts:rw
      
      # 6. Claude 配置改为读写
      - /root/claude-config:/root/claude-config:rw
      - /root/claude-config.json:/root/claude-config.json:rw
      
      # 7. 宿主项目目录挂载（Claude Code 工作区）
      - /volume1/@syno/hermes-data/projects:/projects:rw
      
      # 8. /opt/data 保留（WRITE_SAFE_ROOT，懒安装包存放）
      # 如果原来有挂载 /opt/data，保持不变
      
    environment:
      # ... 其他环境变量保持不变 ...
      
      # 5. 修改 WRITE_SAFE_ROOT，放宽到整个 hermes home
      - HERMES_WRITE_SAFE_ROOT=/home/agent/.hermes
      
      # 6. 设置 Claude Code 工作目录（可选）
      - CLAUDE_WORKSPACE=/projects
```

然后重新创建容器：

```bash
docker compose up -d --force-recreate
```

#### 方式 B：docker run 命令（如果是用 docker run 启动的）

```bash
# 先获取当前配置（导出参考）
docker inspect hermes-webui > /tmp/hermes-config-backup.json

# 删除旧容器
docker rm hermes-webui

# 使用新参数启动（替换原有参数中的 volume 部分）
docker run -d   --name hermes-webui   --restart unless-stopped   -p 6060:6060   -p 8651:8651   -p 56121:56121   -e PORT=6060   -e HERMES_HOME=/home/agent/.hermes   -e HERMES_WRITE_SAFE_ROOT=/home/agent/.hermes   -e HERMES_WEB_UI_MANAGED_GATEWAY=1   -e HERMES_ALLOW_ROOT_GATEWAY=1   -v /volume1/@syno/hermes-data/hermes-home:/home/agent/.hermes:rw   -v /volume1/@syno/hermes-data/hermes-web-ui:/home/agent/.hermes-web-ui:rw   -v /volume1/@syno/hermes-data/knowledge:/home/agent/.hermes/knowledge:rw   -v /volume1/@syno/hermes-data/projects:/home/agent/.hermes/projects:rw   -v /root/.hermes/scripts:/home/agent/.hermes/scripts:rw   -v /root/claude-config:/root/claude-config:rw   -v /root/claude-config.json:/root/claude-config.json:rw   -v /volume1/@syno/hermes-data/projects:/projects:rw   -v /volume1/homes/ygx:/volume1/homes/ygx:rw   <你的镜像名>
```

> ⚠️ **重要：** 上面的 docker run 命令只是示例，必须基于你原来的启动命令修改。
> 建议用 `docker inspect` 导出原配置，逐项对照修改。

### 步骤 6：启动容器并验证

```bash
# 等待容器启动
docker logs -f hermes-webui --tail 50

# 确认健康状态
curl -s http://localhost:6060/api/health | jq .
```

---

## 三、验证清单

容器启动后，逐一验证：

| # | 验证项 | 验证方法 | 预期结果 |
|---|--------|---------|---------|
| 1 | Hermes 会话保留 | 打开 Studio，查看历史会话 | 原有会话都在 |
| 2 | 技能保留 | 查看技能列表 | 63 个技能都在 |
| 3 | 配置保留 | 查看设置页面 | 模型/Provider 配置不变 |
| 4 | knowledge 可写 | 在对话中用 write_file 写 knowledge 目录 | ✅ 成功，不报错 |
| 5 | projects 可写 | 在容器内 touch 一个测试文件 | ✅ 成功 |
| 6 | Claude 配置可写 | 打开 Claude Code 会话，修改设置 | 设置被保存 |
| 7 | Claude 可访问 projects | Claude Code 中 ls /projects | 能看到项目列表 |
| 8 | Cron 任务保留 | 查看定时任务列表 | 任务都在 |
| 9 | 新建会话持久化 | 新建会话，重启容器，会话还在 | ✅ 持久化 |

---

## 四、回滚方案

如果出现问题，按以下步骤回滚：

### 4.1 快速回滚（恢复原容器）

```bash
# 停止新容器
docker stop hermes-webui

# 如果是 compose：
docker compose down

# 恢复原来的 docker-compose.yml 配置
# （你应该先备份了原配置）

# 重新启动
docker compose up -d
```

### 4.2 数据回滚

如果新挂载的目录数据有问题：

```bash
# 停止容器
docker stop hermes-webui

# 从备份恢复
cd /volume1/@syno/hermes-data/
rm -rf hermes-home/ hermes-web-ui/
mkdir hermes-home hermes-web-ui

tar -xzf knowledge/tech/hermes/backup/hermes-home-backup-20260904-175340.tar.gz -C hermes-home/
tar -xzf knowledge/tech/hermes/backup/hermes-web-ui-backup-20260904-175340.tar.gz -C hermes-web-ui/

# 重启容器
docker start hermes-webui
```

---

## 五、注意事项

1. **务必先备份原 docker 配置** — `docker inspect hermes-webui > hermes-config-backup.json`
2. **knowledge/projects 不要拷两份** — 它们已经在 hermes-data/ 下了，通过挂载直接引用
3. **软链问题** — 原 hermes-home 备份里的 knowledge/projects/scripts 是软链，恢复到宿主后需要删除，改用直接挂载
4. **权限问题** — 容器内是 root 用户运行，宿主机上的目录权限要确保可写
5. **HERMES_WRITE_SAFE_ROOT 修改后** — write_file 工具的写入范围放宽到整个 hermes home，包括 knowledge
6. **scripts 目录** — 原来在 `/root/.hermes/scripts`（系统分区，只读），改读写后要注意不要误删重要脚本

---

## 六、改动前后对比

| 项目 | 改动前 | 改动后 |
|------|--------|--------|
| Hermes 主目录 | 容器独立 volume | 宿主机 hermes-data/hermes-home |
| Studio 状态 | 容器独立 volume | 宿主机 hermes-data/hermes-web-ui |
| knowledge 写入 | 受 WRITE_SAFE_ROOT 限制 | 自由读写 |
| projects 权限 | ro（只读） | rw（读写） |
| scripts 权限 | ro（只读） | rw（读写） |
| Claude 配置 | ro 挂载 | rw 挂载 |
| Claude 工作区 | /opt/data（受限） | /projects（宿主项目目录） |
| 会话持久化 | 容器 volume | 宿主机目录 ✅ |
| 技能持久化 | 容器 volume | 宿主机目录 ✅ |
| 容器可重建性 | ❌ 数据会丢 | ✅ 可随时重建 |
