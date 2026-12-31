# Hermes 升级 v1.0.0 → v1.1.1 可行性评估 + Web 页面管理方案（规划稿）

日期: 2026-12-25 · 状态: 待用户决策，未执行任何变更

## 一、现状盘点（已核实）

| 项 | 现状 |
|---|---|
| 运行中的网关 | launchd `ai.hermes.gateway-1a116a85.plist`，PID 53604，运行自 `/Users/ygx/.hermes-versions/v1.0.0` |
| CLI 入口 | `~/.hermes/bin/hermes` shim → `~/.hermes-versions/current` → `v1.0.0`（hermes-switch 脚本管理） |
| 当前版本 | **v1.0.0 (2026-09-24)**，git 安装，自带 `.venv` |
| 最新版本 | **v1.1.1 (2026-12-24 发布)**，中间有 v1.0.1–v1.0.8 补丁版 + v1.1.0 "Marquee Release"（~2250 个 PR，~810 issues 关闭） |
| HERMES_HOME | `~/.hermes-eval-v100`（active）；另有旧 `~/.hermes`（10 月后未动）和 `~/.hermes-eval`（hermes-src 旧进程残留） |
| 业务使用 | 模型 glm-5.3-flash（glm-proxy / Z.AI key）；飞书平台已接（home: oc_09ce…）；cron 0 任务；kanban.db 存在；插件 browser-browseuse 启用；PM 管理的 node 26.12.1 + pnpm + Python 3.14.9 |
| 旧源码安装 | `~/.hermes-src`（v0.23.x 时代，2026-12-06 后未动）——hermes-switch 里标为 "stable" 但已不是网关实际运行的版本 |
| Webapp | v1.0.0 已内置 `hermes webapp` 命令（当前 config.yaml 未启用 webapp 配置） |

## 二、最新版本新特性（v1.1.0 / v1.1.1，来源：官方 Release Notes）

### 头条特性
1. **可导演的视频生成** — 传人物/产品/场景照片生成视频；参考片段+音频、首尾帧、镜头运动、6 镜头分镜、照片+录音生成数字人。
2. **Hermes Plugin SDK (beta)** — `hermes_sdk` Python 包，一个装饰器把普通函数变成 Hermes 工具；覆盖 hooks、commands、聊天平台、providers。
3. **Computer Use 多步规划** — 一次规划最多 16 个点击/键入再统一执行；测试中办公任务提速 ~17%、成本降 ~19%，绘图任务 337s→132s；Mac 不再需要独立驱动 App；普通聊天即可用。
4. **实时语音对话** — GPT-Live / Grok Voice / Gemini Live / ElevenLabs Realtime；首字延迟 8.8–12.5s → 1.2–2.2s；可语音中途改向/取消任务。
5. **后台预压缩** — 长对话压缩从"卡 10–40 秒"变为后台提前写摘要，切换约 0.1s。
6. **弱网韧性** — 断网中回合最多挂起 6 小时自动续；`/goal` 上限 20 → 250 轮，被阻塞的 goal 在你回复后自动恢复。
7. **多机协同** — `hermes machines add` 按名字登记 SSH 机器，同一聊天内跨机执行命令/改文件；远程 agent 首次触碰本机需卡片确认。
8. **工具级权限** — 对任意工具按 agent 设置 allow/ask/deny，细到单个接收者或动作。
9. **插件自动更新** — 安全更新每日到达，下次对话告知变更。
10. **v1.1.1 关键修复** — Hermes Mobile 登录修复：**移动端 App 必须网关升到 v1.1.1 才能登录**。
11. 其他：Claude Opus/Sonnet 5.6、GPT-6.3 Astra、Gemini Helium、DeepSeek V4.1 Flash 等新模型；Node 26.15.1（修关键 JSON 内存 bug）；磁盘满时 16MB 保护储备；安全加固（git 仓库配置不能再借 Hermes 自动 git 启动程序、密码字段不进上下文等）。

### 解决了什么问题（对应痛点）
- 长对话等待压缩 → 预压缩
- 网络抖动丢失进行中工作 → 6h 断点续传
- Computer use 每步都停下来问模型 → 批量执行
- 移动端/桌面端登录兼容性 → v1.1.1
- 插件依赖过期 → 自动更新
- 多台机器人工 ssh → machines 统一管理

## 三、可行性评估

**结论：可行，风险中等偏低，有既定升级路径和回滚手段。**

有利因素：
- 官方升级通道 `hermes update` 自 v0.21.7 起走 stable 频道，本机版本化安装（`~/.hermes-versions/`）+ hermes-switch 天然支持"新版本并存、随时切回"。
- 本机已有成功升级记录（v0.14→v0.23.6，见 hermes-agent skill 的 upgrade-behind-proxy 参考），关键坑都已记录。
- 业务面窄：0 cron 任务、单飞书平台、单 profile，爆炸半径小。

风险与对策：
| 风险 | 对策 |
|---|---|
| macOS x86_64 无 cryptography 50.x 轮子（老坑） | 升级后核查 `[tool.uv] override-dependencies` 里的 48.0.1 pin 是否仍在；变了就重打 pin + `hermes pm lock` |
| PyPI 直连/代理均会中途卡死 | 用清华镜像 `--index-url https://pypi.tuna.tsinghua.edu.cn/simple` |
| 飞书已迁为平台插件，PM 不健康时网关起不来 | 升级后 `hermes pm repair` → `hermes plugins enable feishu` → 网关日志确认 `✓ feishu connected` |
| PM 残留锁/孤儿进程导致安装超时 | 出现 "dependency lock still held" 时：杀孤儿进程、删 installs/*hash*/locks 与 uv cache 锁后重试 |
| 配置 schema 迁移 | 升级前 tar 快照 HERMES_HOME；升级后 `hermes doctor` 确认只有自动迁移、无新问题 |
| v1.0.0→v1.1.x 跨度大（2250 PR） | 版本目录并存（新装 v1.1.1 目录，不覆盖 v1.0.0），行为回归通过 doctor + chat ping + 飞书收发验证 |

## 四、结合当前业务的应用建议

| 新特性 | 映射到现有用法 |
|---|---|
| 后台预压缩 + 弱网续传 | 飞书长会话不再卡顿/丢工作——直接受益，无需配置 |
| Plugin SDK | 现有自维护工具（如 xiaohongshu-mcp、自写脚本类技能）可逐步改造成正式插件 |
| Computer use 多步规划 | 已装 browser-browseuse 插件的网页操作任务提速；macOS 桌面自动化类技能（macos-computer-use）受益 |
| 工具级权限 | 可对飞书入口的 agent 收紧危险工具（如 terminal 写操作改 ask），替代粗粒度 --yolo 取舍 |
| hermes machines | 本机已有 macos-time-machine-nas-backup、electerm 等 NAS/远程场景技能，可把 NAS 登记为 machine 后在一个聊天里跨机操作 |
| 视频生成/语音 | 按需启用（需相应 provider key），当前无 key，暂缓 |
| Hermes Mobile | 升 v1.1.1 后可装移动 App 远程指挥本机网关（配合 Webapp 认证） |

## 五、Web 页面管理方案（期望项）

**推荐：网关自带 Webapp（官方方案，零额外组件）**
- `hermes webapp` 一条命令：开启 `webapp.enabled` → 构建 bundle → 重启网关 → 打开一次性登录链接，服务地址 `http://127.0.0.1:9120`。
- 与 CLI/桌面端/飞书同一网关进程：同一会话、同一队列，所有客户端看到一致状态。
- 局域网/远程访问：`webapp.host` 改 0.0.0.0（或反代）+ 认证二选一：
  - 本地密码：`hermes webapp password`（scrypt 哈希存储，12h token）
  - 公网 OAuth：`hermes webapp register --public-url https://…`（需 Nous Portal）
- `hermes update` / `hermes webapp` 会自动重建 bundle。

备选：
- **Hermes Desktop App**（mac dmg，v1.1.1 有 arm64+x64 构建）：原生壳，同配置同会话，适合本机日常；不能给"页面管理"提供浏览器入口，可两者并存。
- **API Server + Open WebUI**：面向"当 OpenAI 兼容后端用"的场景，管理功能弱，不如 Webapp，不推荐为主方案。

## 六、执行步骤（决策通过后）

1. **快照**：`tar czf ~/hermes-eval-v100-snapshot-<ts>.tar.gz -C ~ .hermes-eval-v100`
2. **升级 CLI 版本**：在 `~/.hermes-versions/v1.0.0` 内跑 `hermes update`（stable → v1.1.1），或用官方 install.sh 装入新目录 `v1.1.1`（保留 v1.0.0 可回滚；依赖装不动时走清华镜像）。
3. **依赖核查**：cryptography pin、`git diff` pyproject 变更、PM 环境若报 cryptography 构建失败则 patch override + `hermes pm lock` + `hermes pm repair`。
4. **网关切换与验证**：`hermes --version` → `hermes doctor`（确认 schema 自动迁移、无新问题）→ `hermes chat -q "ping"` → 网关重启后飞书收发一条消息确认 `✓ feishu connected`。
5. **hermes-switch**：切换 `current` → v1.1.1（或在 v1.0.0 原地升级则无需切换）。
6. **Webapp 启用**：
   - 仅本机：`hermes webapp`（默认 127.0.0.1:9120，浏览器打开即用）
   - 局域网：`hermes webapp password` 设密码 → config 设 `webapp.host: 0.0.0.0` → 重启网关 → 浏览器访问 `http://<本机IP>:9120`
7. **验收清单**：版本号 = v1.1.1；doctor 无新问题；模型往返；飞书收发；Webapp 登录+发起一轮对话；`hermes webapp --status`。
8. **回滚预案**：网关指向回 v1.0.0 目录（hermes-switch / 改 plist），恢复 HERMES_HOME 快照 tar。

## 七、待决策问题

1. 升级目标：v1.1.1（推荐）/ v1.0.8（保守）/ 暂不升级只开 Webapp
2. Web 管理形态：网关 Webapp（推荐）/ Desktop App / 两者都要
3. Webapp 访问范围：仅本机 / 局域网+密码 / 公网+OAuth
4. 遗留处置：`~/.hermes-src` 旧源码安装保留不动（推荐）/ 一并升级为 v1.1.1 / 清理归档
