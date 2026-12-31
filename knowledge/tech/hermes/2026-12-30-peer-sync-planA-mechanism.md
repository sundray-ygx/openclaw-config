# Hermes 三机对等同步方案A（peer-sync v5）机制全解

> 定版 2026-12-30。NAS/ECS/Mac Pro 三台主机对等共享同一 GitHub 私有仓库，
> 取代旧「hub 推送 + 客户端单向拉取」模型。本文是机制总纲，实施细节见
> `references/peer-sync-v5.md` 与 ECS 侧 `references/peer-sync-planA-ecs-assessment-2026-12-30.md`。

## 一、要解决的问题（旧方案三大痛点）

旧模型：NAS（hub）每日 03:00 rsync→commit→push；ECS/Mac（spoke）每日定时 pull。

1. **spoke 产出回不去**：ECS 上新建的 skill、写下的知识，只能等人工搬，换机即丢失（历史上就丢过 25 个自创技能，后来靠一次性补推救回）。
2. **rsync --delete 误删本地改动**：hub 侧镜像会无条件覆盖，某台机器上正在改的文件随时可能被同步掉。
3. **knowledge/memory 根本没同步**：git 里存的是软链 blob（120000 指针），三台的 knowledge 各自孤立；memory 目录更是从未入过库。

## 二、核心思路（推理链）

- **要双向同步 → 选 git 而非 rsync**：git 天生有版本、有冲突检测、有回滚；rsync 只会单向覆盖。
- **要避免冲突地狱 → 用「路径所有权」消灭双写**：冲突的根本原因是两台机器改同一个文件。把内容按 owner 分区（owners.txt 登记），每条路径只有一个权威编辑端，git 层面就不存在并发写。
- **要防止垃圾/敏感文件入库 → 白名单制 gitignore**：`/*` 全拒 + `!` 反选放行，从根上杜绝 `git add -A` 卷入 .env、sessions.db（旧方案曾因此把 auth.json 等泄上 GitHub，后用 filter-repo 全历史抹除）。
- **要防 live 树 churn 卡死 pull → commit-then-rebase**：先提交本地快照再变基，树永远干净；rebase 冲突不自动合并，abort + critical 告警卡，人工裁决。
- **要防一端把另一端的官方包 skill 洗掉 → 双向保护 + 删除权单边**：官方包 skill 两端安装时都 exclude；删除（--delete）只允许 owner 端做，消费端只增不改删。

## 三、仓库内容（白名单，六类）

| 分区 | owner | 说明 |
|---|---|---|
| `skills/` | nas | 全部 skills，官方包 skill 双向保护 |
| `knowledge/` | shared-append | 全局知识库（702M 实量入库），追加分账 |
| `scripts/` | nas | 脚本库（含同步脚本自身，自我分发） |
| `memory/hosts/<主机>/` | 各主机 | 每台机器的 memory 镜像（排除 *.log/*.db*） |
| 根 `SOUL.md`/`MEMORY.md`/`AGENTS.md` | nas | 每日从 live 镜像进仓库 |
| `owners.txt`/`README.md` | nas | 所有权登记簿 + 架构说明 |

敏感物（.env*、auth.json、config.yaml、*.db、sessions）永不入库；裸库在 NAS
`/volume2/hermes-data/hermes-config-git.git`（561M），volume1 旧库保留作回滚锚。

## 四、每端每日自动流程（v5 脚本，NAS 03:00 / ECS·Mac 04:40 错峰）

```
1. flock 并发锁
2. fetch + 分叉预检（HEAD 层面双方都有独占提交 → 中止 + critical 卡）
3. 镜像：live 根文件、live memory → memory/hosts/<host>/
4. git add -A → secret 扫描（8 种 key 模式，命中即中止+告警）
   → commit 本地快照
5. 若远端有新提交 → rebase（冲突 → --abort + critical 卡，人工裁决）
6. 大文件检测（>50M 警告卡，>100M 拦截）→ push
```

客户端（ECS/Mac）额外有两步：**install**（仓库 → live：skills 带官方包保护、
knowledge/scripts 镜像下发）和 **pushback**（live → 仓库：非官方 skills +
knowledge 追加 + memory 镜像）。NAS 侧工作树即 live（软链保活老路径），无需搬运。

部署即分发：客户端 `install-peer.sh --install` 一次装好 cron 与脚本，脚本本身随仓库走，升级自动跟随。

## 五、安全与回滚设计

- 告警分级：secret 拦截/分叉=redeem critical 卡；大文件=warning；成功=info 卡
- 失败去重：同因第 2 次静默、第 3 次升级，防飞书刷屏
- 三重回滚锚：改写前 mirror 备份、volume1 旧裸库、各客户端部署前快照
- 历史清洗：filter-repo 抹除 89 条敏感路径（166 commits），GitHub 已强推覆盖

## 六、应用场景

1. **知识/技能资产随人走**：任一台机器新积累的 skill、knowledge、memory，最迟次日出现在全部机器，换机、重装零损失（实测：ECS 部署当天回灌 928 个文件）。
2. **双向协作开发**：NAS 改脚本、ECS 写知识，路径不重叠即永无冲突；真实冲突（同文件双改）走人工裁决，2026-12-30 已实战验证一次并收敛。
3. **备份即同步**：GitHub 天然异地备份，推送成功卡即备份回执，无需单独备份管线（旧 A2 拉取管线已停用）。
4. **配置一致性**：SOUL/MEMORY/AGENTS 人格与偏好文件 hub 单源，三机行为统一。
5. **新机快速 onboard**：一条 clone + 一条 --install 即获得全部资产与同步能力。

## 七、现状与节奏

- NAS：全量首推 + rebase 演练完成，03:00 cron 运行中
- ECS：2026-12-30 部署完成（`/root/hermes-config-wt`，cron 04:40），试点观察至 2027-01-06
- Mac Pro：01-06 验收后同法部署（`HOST_NAME=macpro`）
- 运行纪律：任一主机新建 skill 须在 owners.txt 登记归属
