# 宿主机 Hermes 安装修复 - 操作手册

> 根因：宿主机 `/tmp/hermes-v021` editable 源码不完整（缺 `agent/thinking_timeout_guidance.py` 等新增文件），
> 且与 pip 版 v0.19 共存，导致 `hermes` 命令报 `No module named 'agent.thinking_timeout_guidance'`
> 生成时间：2026-09-05
> 操作位置：群晖 NAS 宿主机（SSH root）

---

## 一、根因诊断

```
容器内官方 v0.21.0 (/opt/hermes)          宿主机
├─ agent/                                  ├─ pip 版 hermes-agent v0.19（旧）
│  ├─ conversation_loop.py (import 新模块)  ├─ uv editable 版 → /tmp/hermes-v021
│  └─ thinking_timeout_guidance.py ←存在    │   ├─ agent/conversation_loop.py (v0.21, import 新模块)
                                           │   └─ agent/thinking_timeout_guidance.py ←【缺失】
                                           └→ import 时报 No module named
```

`/tmp/hermes-v021` 是不完全拷贝（拷贝时漏文件或容器运行中拷贝导致），且放在 `/tmp` 下重启会丢。

---

## 二、修复步骤

### 步骤 1：诊断确认（先跑，确认问题）

```bash
# 确认双版本共存
which -a hermes
pip show hermes-agent 2>/dev/null | head -3
uv tool list 2>/dev/null

# 确认缺文件
ls /tmp/hermes-v021/agent/thinking_timeout_guidance.py 2>&1
# 预期: No such file or directory

# 看版本
hermes --version 2>&1 | head -3
```

### 步骤 2：清理旧安装（pip 版 v0.19 + 坏的 editable 版）

```bash
# 2.1 卸载 pip 版
pip uninstall hermes-agent -y

# 2.2 卸载 uv editable 版
uv tool uninstall hermes-agent
# (如果报 not installed, 无所谓, 继续下一步)

# 2.3 清理残留
rm -rf /tmp/hermes-v021
```

### 步骤 3：全新安装 v0.21.0（非 editable，官方 PyPI 版）

```bash
# 用 uv tool 安装官方发布版（推荐，干净）
uv tool install hermes-agent==0.21.0

# 验证
hermes --version
# 预期: 0.21.0

# 验证关键模块
python3 -c "import agent.thinking_timeout_guidance; print('module OK')"
# ⚠️ uv tool 安装的在独立 venv 里，这个命令要用:
uv tool run --from hermes-agent hermes --version

# 验证从任意目录调用
cd / && hermes --version
```

### 步骤 4：验证与容器版本一致

```bash
hermes --version
# 预期: 0.21.0 — 与容器内 /opt/hermes 一致
```

### 步骤 5：执行数据统一（策略A挂载）

宿主 hermes 修好后，继续执行策略A：

```bash
# 5.1 检查宿主 /root/.hermes/ 结构（确认软链形式）
ls -la /root/.hermes/

# 5.2 停容器
docker stop hermes-webui

# 5.3 修改 compose，将 /home/agent/.hermes 的挂载源改为 /root/.hermes
#     保留这些子挂载（覆盖宿主目录里的软链）：
#     - /volume1/@syno/hermes-data/knowledge:/home/agent/.hermes/knowledge:rw
#     - /volume1/@syno/hermes-data/projects:/home/agent/.hermes/projects:rw
#     - /root/.hermes/scripts:/home/agent/hermes/scripts:rw   ← 注意去掉这条，见下
```

> ⚠️ **注意**：挂 `/root/.hermes` 后，容器内的 scripts 会直接看到宿主 `/root/.hermes/scripts`，
> 不需要再单独挂载。同理 knowledge/projects 也通过子挂载覆盖（宿主源里的软链在容器内不可解析）。

最终的 volumes 应为：

```yaml
volumes:
  # 主目录：宿主 hermes 数据（唯一数据源）
  - /root/.hermes:/home/agent/.hermes:rw
  # 覆盖子目录挂载（宿主内是软链，容器内解析不了，用真实路径单独挂）
  - /volume1/@syno/hermes-data/knowledge:/home/agent/.hermes/knowledge:rw
  - /volume1/@syno/hermes-data/projects:/home/agent/.hermes/projects:rw
  # Studio 状态（保持现有）
  - /root/hermes-studio/studio-data:/home/agent/.hermes-web-ui:rw
  # Claude 配置（保持现有）
  - /root/.claude:/root/claude-config:rw
  - /root/claude-config.json:/root/claude-config.json:rw
  # Claude 工作区
  - /volume1/@syno/hermes-data/projects:/projects:rw
```

```bash
# 5.4 重建容器
docker compose up -d --force-recreate
```

### 步骤 6：验证

```bash
# 容器侧
docker exec hermes-webui ls /home/agent/.hermes/skills/ | head -5
docker exec hermes-webui ls /home/agent/.hermes/knowledge/ | head -5

# 宿主侧同一份数据
ls /root/.hermes/skills/ | head -5
ls /root/.hermes/knowledge/ | head -5   # 或软链目标

# 两边输出应一致
```

---

## 三、版本不一致时的长期保障

既然宿主修好后两边都是 v0.21.0，后续保持一致的做法：

| 场景 | 做法 |
|------|------|
| 升级容器 | 容器镜像升级后，同步升级宿主：`uv tool install --upgrade hermes-agent`，保持版本号一致 |
| 宿主版本先升级 | 容器侧滞后升级，期间宿主少写 state.db（只读为主） |
| schema 不兼容报错 | hermes 启动会自动迁移 schema；失败时回滚：用 `state.db.backup-*` 恢复，再降级安装 |

**数据安全底线**：每月备份 `/root/.hermes/state.db`（hermes 会话数据）：
```bash
cp /root/.hermes/state.db /root/.hermes/state.db.bak-$(date +%Y%m%d)
```

---

## 四、回滚方案

```bash
# 任何一步失败：
# 1. 停容器
docker stop hermes-webui
# 2. 恢复原 volumes（/root/hermes-studio/data:/home/agent/.hermes）
# 3. 重启
docker compose up -d --force-recreate
# 宿主侧：uv tool install hermes-agent==0.19.0 回退版本
```
