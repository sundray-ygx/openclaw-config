# Hermes 数据统一 - 宿主机操作手册（策略A）

> 策略：以宿主为准，容器直接挂载宿主 `/root/.hermes/`
> 生成时间：2026-09-04
> 操作位置：群晖 NAS 宿主机（SSH root 用户）
> 预估时间：20 分钟

---

## 一、目标

将 Studio 容器的 Hermes 数据目录从 `/root/hermes-studio/data/` 改为直接挂载宿主机的 `/root/.hermes/`，实现：
- ✅ 宿主 hermes CLI 和 Studio 里的 hermes 共用同一份数据
- ✅ sessions / skills / config / cron / memory 全部共享
- ✅ knowledge / projects / scripts 保持共享（本来就是）
- ✅ 两边体验完全一致

---

## 二、前置准备

### 2.1 确认宿主 Hermes 状态

```bash
# 1. 查看宿主机 hermes 版本
hermes --version
# 或
which hermes
uv run hermes --version

# 2. 查看宿主 /root/.hermes/ 目录结构
ls -la /root/.hermes/

# 3. 确认 knowledge/projects/scripts 的形式（是软链还是真实目录）
ls -la /root/.hermes/ | grep -E 'knowledge|projects|scripts'

# 4. 备份宿主 hermes 数据
tar -czf /root/hermes-backup-$(date +%Y%m%d-%H%M%S).tar.gz -C /root .hermes
```

### 2.2 确认容器会话导出文件

容器内的会话数据已经导出到 knowledge 目录（共享的），在宿主机上可以直接访问：

```bash
# 导出文件位置
ls -la /volume1/@syno/hermes-data/knowledge/tech/hermes/session-export-*/

# 包含：
# - state.db           容器完整数据库
# - *.json             单会话可读导出
# - skills-list.json   技能列表
# - README.md          说明
```

---

## 三、操作步骤

### 步骤 1：停止 Studio 容器

```bash
docker stop hermes-webui
```

### 步骤 2：备份容器 hermes 数据（以防万一）

```bash
# 备份当前容器数据目录
tar -czf /root/hermes-studio-data-backup-$(date +%Y%m%d-%H%M%S).tar.gz     -C /root/hermes-studio data

# 确认备份
ls -lh /root/hermes-studio-data-backup-*.tar.gz
```

### 步骤 3：修改容器挂载配置

**找到你的 docker-compose.yml 或启动脚本，修改以下内容：**

#### 3.1 修改 volumes

把原来的：
```yaml
volumes:
  - /root/hermes-studio/data:/home/agent/.hermes:rw
  # ... 其他挂载 ...
```

改为：
```yaml
volumes:
  # Hermes 主目录 — 直接挂载宿主的 /root/.hermes/
  - /root/.hermes:/home/agent/.hermes:rw
  
  # 下面这些 knowledge/projects/scripts 可以删掉了
  # （因为 /root/.hermes/ 里已经有了，直接挂载整个目录就包含了）
  # ⚠️ 但注意：如果宿主 /root/.hermes/ 里的 knowledge/projects 是软链，
  #   软链指向 /volume1/@syno/hermes-data/...，在容器里可能解析不到
  #   这种情况下需要单独挂载覆盖
  
  # Studio 状态目录保持不变（或也可以迁到 /root/.hermes-web-ui）
  - /root/hermes-studio/studio-data:/home/agent/.hermes-web-ui:rw
  
  # Claude 配置保持不变
  - /root/.claude:/root/claude-config:rw
  - /root/claude-config.json:/root/claude-config.json:rw
  
  # 项目目录保持不变
  - /volume1/@syno/hermes-data/projects:/projects:rw
```

#### 3.2 关于 knowledge/projects/scripts 的处理

**关键问题：** 宿主 `/root/.hermes/` 里的 knowledge/projects/scripts 是什么形式？

**情况 A：是真实目录（不是软链）**
→ 不需要额外处理，挂载整个 `/root/.hermes` 就包含了

**情况 B：是软链，指向 `/volume1/@syno/hermes-data/...`**
→ 需要单独挂载，覆盖掉软链：

```yaml
volumes:
  - /root/.hermes:/home/agent/.hermes:rw
  # 单独挂载覆盖软链（如果宿主上是软链的话）
  - /volume1/@syno/hermes-data/knowledge:/home/agent/.hermes/knowledge:rw
  - /volume1/@syno/hermes-data/projects:/home/agent/.hermes/projects:rw
  - /root/.hermes/scripts:/home/agent/.hermes/scripts:rw
```

> 💡 **建议**：先检查一下宿主 /root/.hermes/ 里这三个是什么形式，再决定要不要单独挂载。

### 步骤 4：修改环境变量

```yaml
environment:
  # 保持 HERMES_HOME=/home/agent/.hermes 不变（因为挂载点没变）
  - HERMES_HOME=/home/agent/.hermes
  
  # WRITE_SAFE_ROOT 保持 unset（方案B已经改了）
  # 或者显式设为 /home/agent/.hermes
  - HERMES_WRITE_SAFE_ROOT=/home/agent/.hermes
```

### 步骤 5：重建并启动容器

```bash
# 如果是 docker-compose
docker compose up -d --force-recreate

# 如果是 docker run
docker rm hermes-webui
docker run -d --name hermes-webui ...（其他参数不变，只改 volume）
```

### 步骤 6：验证

```bash
# 等容器启动
docker logs -f hermes-webui --tail 30

# 验证挂载是否正确
docker exec hermes-webui ls -la /home/agent/.hermes/

# 验证能看到宿主的会话和技能
docker exec hermes-webui ls /home/agent/.hermes/skills/ | head -10
```

---

## 四、版本不一致时的应对方案

### 4.1 风险说明

如果宿主 hermes 版本和容器版本不一致，可能导致：
- state.db 数据库 schema 不兼容 → 打不开或报 schema error
- 配置文件格式不同 → 配置丢失或报错
- 技能格式差异 → 部分技能加载失败

### 4.2 预防措施

**方案一：版本锁定（推荐长期方案）**

统一两边的版本，以容器版本为准：

```bash
# 在宿主机上安装和容器相同版本的 hermes
# 容器版本是 v0.21.0
# 可以在宿主机上用 uv 安装指定版本
uv tool install hermes-agent==0.21.0
```

**方案二：单向写入 + 只读（最稳妥）**

- 宿主 hermes 只用来读数据和跑 cron
- Studio 里的 hermes 负责日常交互（写入）
- 宿主版本低一点没关系，只要不写入 state.db 就行

**方案三：定期同步 + 备份**

- 以容器版本为准（通常更新）
- 宿主 hermes 只在容器不运行时使用
- 两边各自备份，互不干扰

### 4.3 如果启动后报错说 schema 不兼容

```bash
# 1. 先停容器
docker stop hermes-webui

# 2. 备份当前宿主 state.db
cp /root/.hermes/state.db /root/.hermes/state.db.backup-pre-migration

# 3. 让容器的 hermes 自动迁移 schema
# （hermes 启动时通常会自动迁移数据库）
# 如果自动迁移失败，手动迁移：
docker exec hermes-webui hermes db migrate

# 4. 如果还是不行，回滚
docker stop hermes-webui
cp /root/.hermes/state.db.backup-pre-migration /root/.hermes/state.db
# 然后把挂载改回去
```

### 4.4 版本不一致时的最佳实践

| 场景 | 建议 |
|------|------|
| 宿主版本 ≥ 容器版本 | 安全，直接用 |
| 宿主版本 < 容器版本，且宿主不常用 | 以容器为准，宿主 hermes 少用或不用 |
| 两边都频繁用 | 统一版本（升级宿主或降级容器） |
| 版本差很多（跨大版本） | 先备份，再让新版本自动迁移 schema |

---

## 五、验证清单

容器启动后，逐一确认：

| # | 验证项 | 验证方法 | 预期 |
|---|--------|---------|------|
| 1 | 挂载正确 | `docker exec hermes-webui ls /home/agent/.hermes/` | 能看到宿主的文件 |
| 2 | 会话一致 | Studio 里看会话列表 | 和宿主 hermes 会话一致 |
| 3 | 技能一致 | Studio 里看技能列表 | 和宿主一致 |
| 4 | 配置一致 | 看设置页面 | 和宿主 config.yaml 一致 |
| 5 | knowledge 可写 | 新建会话，用 write_file 写 knowledge | ✅ 成功 |
| 6 | cron 任务 | 看定时任务列表 | 和宿主一致 |
| 7 | 新建会话持久化 | 新建会话，重启容器，还在 | ✅ 持久化 |
| 8 | 宿主 hermes CLI 可用 | 宿主机 `hermes list` | 能看到新会话 |

---

## 六、回滚方案

如果出问题，1 分钟内回滚：

```bash
# 1. 停容器
docker stop hermes-webui

# 2. 改回原来的挂载配置
# （把 /root/.hermes 改回 /root/hermes-studio/data）

# 3. 重启
docker compose up -d --force-recreate
# 或
docker start hermes-webui  # 如果没删容器

# 4. 宿主数据完好无损（因为我们没有删宿主的东西）
```

---

## 七、改动前后对比

| 项目 | 改动前 | 改动后 |
|------|--------|--------|
| 宿主 Hermes 数据 | /root/.hermes/（独立） | /root/.hermes/（唯一数据源） ✅ |
| 容器 Hermes 数据 | /root/hermes-studio/data/（独立） | 直接挂载 /root/.hermes/ ✅ |
| 会话共享 | ❌ 两套 | ✅ 一套 |
| 技能共享 | ❌ 两套 | ✅ 一套 |
| 配置共享 | ❌ 两套 | ✅ 一套 |
| knowledge 共享 | ✅ 一套 | ✅ 不变 |
| 容器可重建 | ✅（但数据独立） | ✅（数据在宿主） |
| 版本要求 | 无所谓 | ⚠️ 建议两边版本一致 |
