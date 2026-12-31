# NAS Hermes 升级 v1.0.0 可行性评估与风险应对手册

> 日期: 2026-12-26
> 目标: 将 NAS 上的 Hermes 升级到 **v1.0.0**,复刻 Mac Pro 的"多版本共存 + 软链切换"模型
> 依据: Mac Pro v1.0.0→v1.1.1 升级事故复盘(2026-12-26-mac-pro-upgrade-rca-fix-report.md)+ 12-25 升级评估文档
> 铁律: **禁止就地升级。永远新目录并行安装,验证通过后才切换。**

---

## 一、Mac 事故的七条教训(NAS 升级的防灾清单)

| # | 教训 | NAS 对应动作 |
|---|---|---|
| 1 | **就地升级 = 半残态**:代码 git pull 到新版本,依赖重装失败 → "代码新版+依赖旧版"不可用且不可回滚 | 永远 clone 新 tag 到独立目录,旧目录冻结不动 |
| 2 | **`--version` 通过 ≠ 成功**:它在完整 import 链之前提前返回 | 验证必须打穿 import 链(`python -c "import hermes_yaml, hermes_cli.main"`)+ 实跑 chat + 平台收发一条消息 |
| 3 | **config schema 单向迁移**:新版跑一次就把 HERMES_HOME 的 config 迁到新 schema,旧版从此读不了 → "回滚"名存实亡 | 升级前 tar 快照整个 HERMES_HOME;回滚 = 旧代码 + 恢复快照,**两者缺一不可** |
| 4 | **`uv sync` 不带 extras 会卸掉闭包外的包**(Mac 上丢了 56 个,含飞书 SDK) | sync 永远带全量 extras 清单;装完逐个验证关键 import(lark_oapi 等) |
| 5 | **PM 按真实路径哈希注册环境**,mv 目录会打断注册表 | 版本目录装好后不再改名/移动 |
| 6 | **一个飞书 token 只允许一个 gateway**:token 复制到多环境 = 消息脑裂 | 升级窗口期新旧 gateway 不并存;切换前先停旧再启新 |
| 7 | **launcher/bootstrap 链会被官方升级流程重写** | 升级后第一时间核对自己的人口脚本(wrapper)是否仍指向预期解释器 |

## 二、前置核查清单(执行升级前必须在 NAS 上逐项确认)

> 每一项都影响可行性结论,未确认前不得动手。

| # | 核查项 | 命令/方法 | 判定 |
|---|---|---|---|
| 1 | NAS 当前 hermes 版本与安装方式 | `hermes --version`;找安装目录 | 决定 schema 迁移跨度 |
| 2 | HERMES_HOME 位置与体积 | `echo $HERMES_HOME`;`du -sh` | 快照对象 |
| 3 | **CPU 架构** | `uname -m`(x86_64 / aarch64) | 决定 wheel 可用性 |
| 4 | **Python 版本** | `python3 --version` | v1.0.0 要求 **>=3.11,<3.15**;DSM 自带 python 通常 3.8/3.9,**大概率不满足** |
| 5 | 网络通路 | `curl -sI https://pypi.org` 与镜像站 | 决定下载路线 |
| 6 | 磁盘余量 | `df -h` | 预留 ≥3G(源码+venv+缓存) |
| 7 | 飞书 token 使用方 | 确认 NAS 与 Mac 是否用同一个 bot | **同一个 token = 只能活一个 gateway**,需先定归属 |
| 8 | 现有数据 | sessions/memories/config | 纳入快照 |

## 三、可行性评估(按核查结果分档)

### 关键认知:NAS(Linux)的 wheel 处境远好于 Intel Mac

Mac 事故的核心依赖坑(cryptography 无 macOS x86_64 轮子)**在 Linux 上不存在**——cryptography 各版本都有 manylinux x86_64/aarch64 轮子。若 NAS 是 Docker/Linux 原生环境,**无需打 48.0.1 覆写补丁**,依赖安装难度大幅下降。

### 分档结论

| NAS 形态 | 可行性 | 说明 |
|---|---|---|
| **Docker 可用**(推荐路径) | ★★★★★ | 用官方镜像或自建镜像,python 版本由镜像保证,与 DSM 系统解耦;数据目录 volume 挂载;升级 = 起新容器停旧容器(天然并行目录模型);回滚 = 退回旧镜像 tag |
| 原生安装 + Python ≥3.11 | ★★★★ | 按第四节标准流程走,无 Mac 式轮子坑 |
| 原生安装 + Python <3.11 | ★★ | 先解决 python(qualified 路径:DSM 包管理器装 Python 3.9+ 仍不够,需 pyenv/独立构建或直接转 Docker) |
| Python <3.11 且无法装新版 | ✗ | 不升级,维持现状(功能可用性优先于版本号) |

### 目标版本为什么选 v1.0.0 是合理的

- v1.0.0 是 Mac 已深度验证过的版本(依赖解析、venv 结构、gateway 行为本机全跑通),坑谱完整掌握
- 避开 v1.1.x 的 launcher 重写行为(bootstrap 链变更),NAS 上不必处理那层复杂度
- v1.0.0 已内置 webapp(若 NAS 需要页面管理,同一条命令启用)

## 四、标准升级流程(NAS 执行版)

> 假设原生安装(文件名/路径按 NAS 实际调整;Docker 路径见第五节)

```bash
# 0. 前置核查: 完成第二节 8 项

# 1. 快照 HERMES_HOME(教训#3,必做)
tar czf ~/hermes-home-snapshot-$(date +%Y%m%d-%H%M%S).tar.gz -C ~ <你的HERMES_HOME目录名>

# 2. 并行目录安装(教训#1)
git clone --depth 1 --branch v1.0.0 https://github.com/NousResearch/hermes-agent.git ~/hermes-versions/v1.0.0
#   GitHub 不通时: git clone https://gitclone.com/github.com/NousResearch/hermes-agent.git

# 3. 依赖(教训#4: 全量 extras;清华镜像缺时间戳的包需豁免 flag)
cd ~/hermes-versions/v1.0.0
uv venv --python <python3.11+> .venv
uv pip install -p .venv -e ".[all,acp,audio-io,bedrock,computer-use,doc-extract,edge-tts,feishu,google,trace-upload,vertex,vision,web,youtube]" \
  -i https://pypi.tuna.tsinghua.edu.cn/simple \
  --exclude-newer-package defusedxml=false --exclude-newer-package python-olm=false \
  --exclude-newer-package unpaddedbase64=false --exclude-newer-package pilk=false
#   (Linux 上无需 cryptography 补丁;若 glibc 过老导致装不上再单独评估)

# 4. 打穿 import 链验证(教训#2)
.venv/bin/python -c "import sys; sys.path.insert(0,'.'); import hermes_yaml, ruamel.yaml; from hermes_cli.main import main; print('import chain OK')"
for m in lark_oapi mcp edge_tts cryptography; do .venv/bin/python -c "import $m" && echo "$m OK"; done

# 5. 配置指向(数据 home 用原 home 副本或新 home,勿直接指向生产 home 做试验)
export HERMES_HOME=~/hermes-homes/v100-trial   # 先用副本试,通过后再切正式
cp <快照解出的 config.yaml> .env $HERMES_HOME/ 2>/dev/null

# 6. 功能验证(不接飞书 token,避免与生产 gateway 脑裂——教训#6)
.venv/bin/hermes --version
.venv/bin/hermes doctor
.venv/bin/hermes chat -q "reply: ping-ok" < /dev/null

# 7. 切换生产(选择业务低峰)
#    a. 停旧 gateway   b. 备份并替换入口 shim 指向新目录   c. 起新 gateway
#    d. 日志确认 "✓ feishu connected"   e. 飞书实际收发一条消息

# 8. 观察期 24h 后再清理旧目录(期间保留一键回滚能力)
```

## 五、Docker 路径(若 NAS 支持,优先推荐)

```bash
# 数据目录全部 volume 挂载,镜像 tag 即"版本目录"
docker pull nousresearch/hermes-agent:v1.0.0   # 或官方提供的镜像名,以官方文档为准
# 试运行(不挂飞书 token)
docker run --rm -it -v /volume2/hermes-data/home:/home/agent/.hermes nousresearch/hermes-agent:v1.0.0 --version
# 验证通过 → 停旧容器 → 用 docker compose 切换正式容器
```
回滚 = `docker start 旧容器`(配置若已被新版迁移,先还原 volume 里的快照)。

## 六、验证清单(全部打勾才算升级完成)

- [ ] `--version` 显示 v1.0.0
- [ ] import 链完整(hermes_yaml / ruamel / hermes_cli.main)
- [ ] 关键依赖 import 全绿(lark_oapi / mcp / edge_tts / cryptography)
- [ ] `doctor` 无新增问题(仅可选项警告与已知的 Relay 噪音)
- [ ] `chat -q` 真实模型往返
- [ ] 飞书日志 `✓ feishu connected` + 手机实际收发一条消息
- [ ] (可选)`webapp` 打开并登录成功
- [ ] 24h 观察期:心跳文件持续刷新、无重复消费/脑裂迹象

## 七、回滚预案(与升级同一优先级准备)

| 场景 | 动作 |
|---|---|
| 新版本装不起来 | 删新目录即可,旧环境毫发无损(并行目录的红利) |
| 新版跑了,功能异常 | 停新 gateway → 恢复入口 shim 指向旧目录 → **还原 HERMES_HOME 快照 tar** → 起旧 gateway → 飞书收发验证 |
| schema 已被新版迁移 | 必须连快照一起还原,否则旧版读不了 config(教训#3) |
| 快照忘了做 | 唯一不可回滚的情形——所以它是流程第 1 步,不可跳过 |

## 八、Mac 事故时间线(附,作为反面教材)

12-25 在 Mac 的 v1.0.0 目录内就地升级 → 代码到 v1.1.1、依赖重装失败 → TUI 崩(Ruamel 缺失)+ gateway 被新版接管 + config schema 61 一次性迁移 → v0.23.6 回滚通道永久关闭 → NAS 侧远程诊断 + 5 版脚本修复才恢复,另有 56 个依赖包被 uv sync 静默卸载、三套 gateway 脑裂等次生灾害。NAS 升级流程的每一条防范措施都对应这条时间线上的一个具体错误。
