# 容器 vs 宿主机 Claude/Hermes 配置一致性报告

> 生成时间：2026-09-23
> 结论速览：Hermes 配置**完全同一份**；Claude 配置**同源分叉**（A3 薄同步机制，配置一致、会话数据独立）

---

## 一、总体拓扑

```
宿主机 (Synology DSM)
│
├─ /root/.hermes/ ═══════════ bind mount (rw) ══════╗
│   config.yaml / .env / auth.json                   ║
│   skills/ cron/ memories/ AGENTS.md SOUL.md        ║
│                                                    ▼
│   [宿主 hermes v0.19.0]              容器 /home/agent/.hermes/
│   systemd: hermes-gateway            [容器 hermes v0.21.0]
│   CLI: hermes（rollback 可切）        Studio agent-bridge worker
│
├─ /root/.claude/ ══════ bind mount (ro, seed) ═════╗
│   settings.json .env CLAUDE.md plugins/            ║
│                                                    ▼
│   [宿主 claude CLI]                  容器 /root/claude-seed/
│   直接用本目录                        │
│                                      │ claude-prep.sh (启动时复制)
│                                      ▼
│                            /home/agent/.claude (主) + /root/.claude (辅)
│                                      │
│                                      ▼
│                            [容器 claude 2.1.278] Studio coding-agent
│
└─ /volume1/homes/ygx/.claude/  ← 独立第4份（宿主用户级，基本不用）
```

---

## 二、Hermes：完全同一份 ✅

| 维度 | 宿主 | 容器 | 一致性 |
|------|------|------|--------|
| 配置 config.yaml | `/root/.hermes/config.yaml` | 同一文件（bind mount）| ✅ md5 7a57dd55 |
| 密钥 .env | 同上 | 同一文件 | ✅ md5 b7740a95 |
| 认证 auth.json | 同上 | 同一文件 | ✅ |
| 技能 skills/ (54+) | 同上 | 同一目录 | ✅ |
| cron jobs.json (26个) | 同上 | 同一文件 | ✅ |
| 内置记忆 memories/ | 同上 | 同一目录 | ✅ |
| 知识库 knowledge/ | `/volume1/@syno/hermes-data/knowledge` | 同一挂载 | ✅ |
| AGENTS.md / SOUL.md | 同一份 | 同一份 | ✅ |
| **运行时版本** | **v0.19.0**（默认，rollback 可切 v0.21.0）| **v0.21.0** | ⚠️ 不同 |
| gateway 进程 | 有（systemd 常驻）| 无 | 结构性差异 |
| 会话存储 state.db | 同一文件（共享）| 同一文件 | ✅ |

**唯一实质差异 = 运行时版本。** 数据/配置/技能/cron 零差异，任意一边写入另一边立即可见。

---

## 三、Claude Code：同源分叉（3+1 份）⚠️

### 3.1 四份配置的关系

| # | 路径 | 角色 | 网络路径 | 版本 |
|---|------|------|---------|------|
| 1 | 宿主 `/root/.claude` | **唯一配置源**（你 SSH 直接用）| new-api 直连（settings.json: 172.17.0.1:3000）| 待宿主确认 |
| 2 | 容器 `/root/claude-seed` | #1 的只读 bind mount | — | — |
| 3 | 容器 `/home/agent/.claude` | Studio Claude 实际用（主）| **Studio 代理**（launch.sh 注入 env：127.0.0.1:8648/claude-code-proxy，可切 zai/volcengine/new-api）| **2.1.278** |
| 4 | `/volume1/homes/ygx/.claude` | 宿主用户级（独立，基本不用）| — | — |

### 3.2 同步机制（A3 薄同步，claude-prep.sh）

```
容器每次启动：
  1. 从 seed(#2) 整体复制 → /home/agent/.claude(#3主) 和 /root/.claude(辅)
  2. 抢救保留会话数据：projects/sessions/history.jsonl/file-history 等
     （旧目录的数据搬回来，不被宿主覆盖）
  3. .claude.json（项目信任列表）也复制，免重复信任
```

**含义：**
- 宿主改了 settings.json/CLAUDE.md/plugins → **容器下次重启时生效**
- 容器内改配置 → 只活到下次重启（被 seed 覆盖）
- 会话数据双向独立，永不同步

### 3.3 当前一致性快照（2026-09-23 00:10）

| 项目 | 宿主 #1 | 容器 #3 | 状态 |
|------|---------|---------|------|
| settings.json | md5 8d9eeb38 (2060B) | md5 63f0d281 (2061B) | ⚠️ 差 1 字节（文件末尾换行），实质内容相同 |
| model / BASE_URL / permissions / plugins | glm-5.3-flash @ 172.17.0.1:3000 | 相同 | ✅ |
| CLAUDE.md | md5 6196fe69 | 同 | ✅ |
| .env API key | sk-0Ie7...erEx2j | 同一把 | ✅ |
| projects/ | 7 个 | 8 个（多 `-home-agent--claude`）| ⚠️ 独立演化（符合设计）|
| history.jsonl | 117.7KB | 118.2KB | ⚠️ 独立演化（符合设计）|
| **实际出口** | new-api 直连 | Studio 代理（env 注入覆盖）| ⚠️ 结构性差异 |

### 3.4 关键洞察：Studio 里 Claude 的真实出口

Studio 拉起 Claude 时，launch.sh 注入的 env **优先级高于 settings.json**：
```
ANTHROPIC_BASE_URL=http://127.0.0.1:8648/api/claude-code-proxy/<base64>
  → base64 解码 = provider/model/api_mode/上游地址
  → 已见通道：custom:zai(glm-5.3-flash)、custom:volcengine(doubao-pro)、custom:new-api
```
即：**Studio 的 Claude 用哪个上游由 Studio 界面选的通道决定**，settings.json 的 new-api 配置只是兜底默认。宿主 CLI 则始终直连 new-api。

---

## 四、差异清单与风险评级

| # | 差异 | 影响 | 风险 |
|---|------|------|------|
| 1 | Hermes 运行时版本：容器 v0.21.0 vs 宿主 v0.19.0 | 共享 state.db/schema 由高版本写入后，v0.19 读一般兼容（SQLite 向后兼容），但新字段/新行为可能静默忽略；cron 语义差异 | 🟡 中 |
| 2 | Claude 版本：容器 2.1.278（9-20 自升级）vs 宿主未知 | 功能/配置格式演进不一致 | 🟡 中（建议宿主机 `claude --version` 确认）|
| 3 | Claude 配置单向同步：宿主改 → 容器重启生效；容器改 → 重启丢失 | 在容器内改 Claude 配置会被覆盖 | 🟡 中（有明确的机制约定即可）|
| 4 | 会话数据独立：宿主和容器的 Claude 会话/历史不互通 | 预期行为（设计如此），跨端查历史不方便 | 🟢 低 |
| 5 | 网络出口不同：宿主直连 new-api；Studio Claude 走 8648 代理 | Studio 通道选择灵活；但 new-api 网关故障时两边同时挂（今晚 502 事件实证）| 🟡 中 |
| 6 | settings.json 尾部换行差异 | 无影响 | 🟢 低 |
| 7 | 第4份 `/volume1/homes/ygx/.claude` 闲置 | 占空间、偶尔困惑 | 🟢 低 |

---

## 五、修复建议（按优先级）

### 高优先级

**R1. Hermes 版本对齐：宿主升到 v0.21.0 或确认降级风险**
- 现状：共享 state.db 主要由宿主 v0.19 gateway 写入（cron 高频），容器 v0.21 偶发写入
- 建议：等 v0.21 在宿主侧稳定（certifi 修好后）执行 `hermes-rollback switch`，或反向把 Studio 镜像降到 v0.19
- 修复 certifi 软链（v0.21 切换前置条件）：
  ```bash
  ln -sfn /volume1/hermes-data/hermes-agent-v0.21.0/venv /usr/local/lib/hermes-agent/venv
  /volume1/hermes-data/hermes-agent-v0.21.0/venv/bin/python -c "import certifi; print(certifi.where())"
  ```

**R2. new-api 单点依赖缓解（今晚 502 事故复盘项）**
- 宿主 Claude、宿主 hermes cron、Studio Claude(new-api通道) 全走 172.17.0.1:3000
- 建议：hermes cron 的 fallback 链已有 zai 直连（config.yaml fallback_providers）；给宿主 Claude 的 settings.json 增加 fallback 说明文档；关键 cron 失败告警改走 zai 直连推送

### 中优先级

**R3. 确认宿主 Claude 版本并对齐**
```bash
# 宿主机执行
claude --version
# 若低于 2.1.278：claude update（二进制挂载为只读时需先在宿主升级，容器自动跟随）
```
- claude-prep.sh 注释已说明：二进制来自只读挂载的宿主 claude-code 包，**随宿主升级自动跟随** → 宿主升级即两端对齐

**R4. 文档化"配置单向流"约定**
- 在 CLAUDE.md 或知识库明确：Claude 配置只在宿主 `/root/.claude` 改，容器内只读使用
- 避免"容器内改配置→重启丢失"的困惑（本次报告即为此目的）

### 低优先级

**R5. 清理闲置的第4份配置**
- `/volume1/homes/ygx/.claude` 确认无用后归档删除（先 Boss 确认）

**R6. 可选：seed 同步改为定时而非仅启动时**
- 若希望"宿主改配置→容器几分钟内生效"，可加 cron 定时跑 claude-prep.sh
- 当前"重启生效"已够用，不建议增加复杂度

---

## 六、一句话总结

**Hermes 两边是同一个大脑（完全共享），只是跑在不同版本的躯干上；Claude 两边是同一个基因（seed 复制），长成了两套记忆（会话独立），且容器侧的大脑出口由 Studio 代理控制。**
