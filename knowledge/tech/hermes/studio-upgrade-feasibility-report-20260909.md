# Hermes Studio 升级可行性评估报告（v0.7.16 → v0.7.18）

> 评估日期：2026-09-09 | 评估人：小群 | 状态：待 Boss 决策
> 结论先行：**建议升级，风险低，回滚秒级，宿主消息通道零影响**

---

## 一、版本路线与跨距

| 项 | 现状 |
|----|------|
| 当前镜像 | ekkoye8888/hermes-web-ui:**latest**（da8db05e，7天前拉取 = v0.7.16，09-02 发布） |
| 目标版本 | npm latest = **v0.7.18**（09-06 发布）；中间还有 v0.7.17（09-04） |
| 跨距 | 2 个小版本，4 天发布间隔，节奏很快（约每 2-3 天一版） |
| 容器内置 Hermes | v0.21.0（2026.8.31），与宿主备用版本同版 |
| 部署方式 | docker run（rebuild-container.sh）+ host 网络 + 8648 端口 |

⚠️ 不确定项：Docker Hub API 从 NAS 超时 3 次，Hub 上 `latest` 是否已推 0.7.18 **未在线确认**，需实际 pull 验证（可能仍停在 0.7.16）。

## 二、新版本特性详解（v0.7.17 + v0.7.18，按对我们的价值分级）

### ⭐⭐⭐⭐ 高价值（直接相关）

| 特性 | 版本 | 解决的问题 / 应用场景 |
|------|------|----------------------|
| **Coding Agent MCP 隔离与清理** | 0.7.18 | 启动失败的 MCP Runtime 自动隔离、已删除服务自动清理；Studio 管理的 MCP 明确 Node 模式 → **容器内 Claude Code 的 MCP 使用更稳**，坏 MCP 不再拖垮整个 Agent |
| **Skills 路径保留字符编码修复** | 0.7.17 | 我们技能库大量中文/分类路径（devops/creative 等），此修复消除路径特殊字符导致的技能加载失败 |
| **空环境变量值跨行解析修复** | 0.7.18 | 环境变量为空时下一行配置被误读为模型地址/密钥 → 与我们 rebuild 脚本 env 注入方式直接相关，属于防御性修复 |
| **TTS 启动时恢复 active provider** | 0.7.17 | Boss 配置了 TTS，修复重启后 provider 状态丢失 |
| **统一 Coding Agent Skills/MCP 视图 + 设置导航** | 0.7.17 | Studio 内管理 CC 的技能和 MCP 更顺手 |

### ⭐⭐ 中价值（看使用情况）

| 特性 | 版本 | 说明 |
|------|------|------|
| **OpenCode Coding Agent 接入** | 0.7.18 | 新增第三个 coding agent 运行时（会话续接/流式工具调用/群聊），多 Agent 协作选项+1 |
| **群聊云中继（远程 Agent）** | 0.7.18 | 流式顺序、断线重连、摘要恢复改善 → 若用手机 App 远程参与群聊收益明显 |
| **会话分类 + 统一操作菜单** | 0.7.18 | 会话多之后管理体验提升 |
| **图片发送前预览 / 工作区 Markdown 预览** | 0.7.18 | 交互细节改善 |
| **Ekko 重复工具失败恢复 + 超大工具输出截断** | 0.7.17/18 | 稳定性 |

### ⚪ 低价值（我们用不上）

- Windows 解压回退、桌面 tray 修复、购买入口、Grok agent 系列修复、手机单次定位/日历/提醒（除非 Boss 用 HStudio Android 移动端，则后两项有价值）

## 三、当前业务现状盘点（升级影响面）

| 组件 | 位置 | 升级是否影响 |
|------|------|-------------|
| 飞书/Telegram 消息通道 | 宿主 systemd gateway | ❌ 零影响（不在容器内） |
| Cron 任务（租金/巡检等） | 宿主 | ❌ 零影响 |
| 宿主 Hermes v0.19.0 TUI | /volume1/hermes-data | ❌ 零影响 |
| 共享 state.db（schema 26）+ config.yaml（v27） | 策略 A 直挂 | ⚠️ 见风险 R1 |
| Studio 自身状态 | studio-data 22MB（独立挂载） | ⚠️ 见风险 R5 |
| 容器内 Claude Code | A2 挂载 + claude-prep.sh | ⚠️ 见风险 R4 |
| 外网访问 | frp → ECS nginx → 8648 | ✅ 端口不变，仅重启窗口瞬断 |
| 磁盘 | / 47%，/volume1 40% | ✅ 充裕（新镜像 +4.3GB 在 /volume1） |

## 四、风险评估矩阵

| # | 风险 | 概率 | 影响 | 等级 | 缓解措施 |
|---|------|------|------|------|---------|
| R1 | 新镜像内置 Hermes 升级 → 共享 state.db/config.yaml 被迁移，宿主 v0.19 读不了 | 低 | 高 | 🟡 中低 | 0.7.18 发布同期 runtime tag 仍是 hermes-0.21.0（09-03），内置 Hermes 大概率未动。启动后先验 schema_version=26 再用会话；升级前备份 state.db+config.yaml |
| R2 | 新镜像入口变化，rebuild 脚本硬编码的 `node dist/server/index.js` 失效 | 低 | 中 | 🟢 低 | 失败表现=容器起不来，秒级回滚旧镜像 ID；新镜像的 ENTRYPOINT 可先 inspect 确认 |
| R3 | Docker Hub 拉取慢/失败（API 已实测超时） | 中高 | 低 | 🟡 中 | 只影响操作时长不影响业务；可配镜像加速器或耐心重试；4.3GB 预留 10-40 分钟 |
| R4 | 新 Studio 与容器 CC（claude-prep.sh 流程）不兼容 | 低 | 中 | 🟢 低 | 宿主 CC 完全不受影响；失败则回滚镜像，claude-prep 机制本身版本无关 |
| R5 | studio-data 内 hermes-web-ui.db 被 schema 迁移，回滚后旧版读不了 | 低 | 低 | 🟢 低 | 升级前 tar 备份这 22MB 目录即可 |
| R6 | Hub latest 实际仍是 0.7.16，pull 后无变化 | 中 | 无 | 🟢 无 | pull 后看镜像创建日期即可判断，等于白验一次 |

**总体风险评级：低**。核心原因：消息通道和 cron 全在宿主，容器升级的爆炸半径仅限"Studio 网页会话暂时不可用"；镜像化部署天然支持秒级回滚。

## 五、升级方案

### 策略选择

| 方案 | 描述 | 推荐度 |
|------|------|--------|
| **A: 一步到位 0.7.16 → 0.7.18**（推荐） | pull 新镜像 → 旧镜像打 tag → 重跑 rebuild-container.sh → 验证 | ⭐⭐⭐⭐⭐ 镜像化部署无分步意义，回滚兜底够硬 |
| B: 暂缓等 0.7.19 | 发布节奏 2-3 天/版，等无意义 | ⭐⭐ |
| C: 不升 | 错过 MCP 隔离、skills 路径修复等实际收益 | ⭐ |

### 执行步骤（预计 15-40 分钟，大头是 pull）

```bash
# 0. 备份三件套（<1分钟）
cp /root/.hermes/state.db /root/.hermes/state.db.pre-studio-0.7.18.backup
cp /root/.hermes/config.yaml /root/.hermes/config.yaml.pre-studio-0.7.18.backup
tar cf /volume1/hermes-data/studio-data.pre-0.7.18.tar -C /volume1/hermes-data studio-data

# 1. 旧镜像打回滚 tag（关键！latest 移动后旧 ID 就是回滚锚点）
docker tag da8db05ea5f5 ekkoye8888/hermes-web-ui:rollback-v0.7.16

# 2. 拉新镜像（NAS 上可能慢，重试即可）
docker pull ekkoye8888/hermes-web-ui:latest
docker images ekkoye8888/hermes-web-ui   # 确认 latest 指向新 ID、创建日期 ≈ 09-06
#   → 若创建日期仍是 7 days ago = Hub 未更新，到此为止，等下次

# 3. 重建容器（现有脚本，无需改动）
bash /root/hermes-studio/rebuild-container.sh

# 4. 验证清单（全部通过才算完成）
docker logs hermes-studio 2>&1 | head -20        # ① 版本横幅显示 v0.7.18 + claude-prep 正常输出
curl -s -o /dev/null -w '%{http_code}' localhost:8648   # ② 200
docker exec hermes-studio hermes --version | head -1    # ③ 内置 Hermes 仍 0.21.0
python3 -c "import sqlite3; print(sqlite3.connect('/root/.hermes/state.db').execute('SELECT version FROM schema_version LIMIT 1').fetchone()[0])"  # ④ schema 仍 =26
grep _config_version /root/.hermes/config.yaml   # ⑤ 仍 =27
# ⑥ WebUI 打开 Studio 会话正常、技能列表完整
# ⑦ 容器内 CC 冒烟（Studio 里发一条消息给 Claude Code）
# ⑧ 外网 frp 链路打开一次

# 5. 出问题回滚（<1分钟）
docker tag ekkoye8888/hermes-web-ui:rollback-v0.7.16 ekkoye8888/hermes-web-ui:latest
bash /root/hermes-studio/rebuild-container.sh
#   若 studio-data 有迁移问题：tar xf 备份覆盖回去再 rebuild
```

### 时间窗建议

任意无 Studio 使用需求的时间即可。容器重启 ~20s，**不碰宿主 gateway**，与飞书/cron 完全解耦。今日租金 cron 在 13/16/25/27 号，无冲突。

## 六、优化建议（部分与升级无关，独立成立）

1. **镜像 tag 固定**：rebuild 脚本改用版本 tag（如 `:0.7.18`）而非 `:latest` —— 本次评估的根本痛点就是"latest 到底动了什么说不清"。若 Hub 无版本 tag，至少记录 image ID。
2. **升级前后把 schema_version/config_version 检查固化进 rebuild 流程**：策略 A 共享数据下，容器侧 Hermes 变化会波及宿主，两行检查成本极低。
3. **studio-data 定期备份**：22MB 很小，可纳入月度巡检脚本（每月 1 号已有巡检 cron，可加一行 tar）。
4. **长期观察项**：Studio 正在走向"分离式 Hermes Runtime"（runtime 单独发布），未来镜像升级和 Hermes 升级解耦，对策略 A 共享架构是利好——升级镜像不再意味着动 Hermes。

## 七、收益总结

**直接解决**：skills 中文路径加载隐患、MCP 坏实例拖垮 Agent、TTS provider 状态丢失、env 解析边界 bug。
**新增能力**：OpenCode 第三个 agent 运行时、群聊云中继（手机远程场景）、会话分类管理、图片预览。
**不升级的机会成本**：MCP 隔离和 skills 路径修复对当前容器 CC 使用是实打实的稳定性收益，且发布节奏快，版本落后只会越拉越远。

## 八、决策点（请 Boss 拍板）

1. **升不升**：我的建议是升（低风险 + 秒级回滚 + 收益具体）
2. **何时执行**：现在 / 今晚 / 其他时间窗
3. **优化项 1-3 是否顺手做**（tag 固定 + 检查固化 + studio-data 备份巡检）
4. **若 Hub latest 仍是 0.7.16**：到此为止等下次，还是配镜像加速器深挖？
