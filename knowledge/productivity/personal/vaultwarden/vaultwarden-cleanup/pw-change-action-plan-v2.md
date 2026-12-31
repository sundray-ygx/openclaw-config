# 密码更换行动计划 v2（2026-10-19 深化版）

> 依据 10-16 全量导出分析（vw_items_full_20261016_175216.json）+ 10-19 关键账户密码分组复核。
> 核心逻辑：优先级不看复用次数，看「这个密码还保护着什么」。

## P0 — 立即换（共 3 个动作）

### 动作 1：vw.ygxpro.online 主密码链（密码#3 组，32 处）⚠️ 全场最紧急

**主密码与以下同密码**：
- github.com（sundray-ygx）
- www.notion.so（全部 Notion 数据）
- accounts.google.com / appleid.apple.com
- portal.aws.amazon.com / console.volcengine.com
- nas.ygxpro.online / QuickConnect / hermes/api/bill.ygxpro.online

**影响面**：任一外围站点泄露 = 直接打开整个密码库，单点崩塌。
**操作**：先改组内其他 31 处，**主密码最后改**；改后 bw CLI/手机/插件全部重新登录；检查 NAS 脚本是否引用主密码。

- [ ] github.com
- [ ] www.notion.so
- [ ] accounts.google.com
- [ ] appleid.apple.com
- [ ] portal.aws.amazon.com
- [ ] console.volcengine.com
- [ ] nas.ygxpro.online / QuickConnect
- [ ] 主密码 vw.ygxpro.online（最后）

### 动作 2：密码#1 组（101 处）高价值子集

覆盖：**工作邮箱 ygx@sundray.com（企业163）、飞书登录、知乎、Gitee、Authing、农业银行**。

**影响面**：工作邮箱=内部系统密码找回总入口；农行=金融风险。

按序：
- [ ] 农业银行
- [ ] 工作邮箱 qiye.163.com（ygx@sundray.com）
- [ ] 飞书 login.feishu.cn
- [ ] OpenAI auth0.openai.com（729480205@qq.com，独立条目，同组密码）
- [ ] gitee.com
- [ ] console.authing.cn
- [ ] zhihu / wolai / xmind 等长尾（可 P2）

### 动作 3：Docker + AWS（密码#4 组 7 处）

hub.docker.com / login.docker.com / portal.aws.amazon.com 同密码。
**影响面**：AWS 沦陷=云资产失窃。

- [ ] portal.aws.amazon.com
- [ ] hub.docker.com + login.docker.com

## P1 — 本周内

- [ ] 密码#2 组（34 处）：sundray 云平台主账号（iaccount/icloud/cloud.sundray 关键几条）
- [ ] 密码#4 剩余：passport.aliyun.com、duo security 管理端

## P2 — 两周内

- [ ] 密码#1/#3/#4 长尾站点（cnki、elecfans、oray、z-library、机场等 40+）
- [ ] 139 条外部弱密码（见 pw-change-checklist.md 附表）
- [ ] 内网 IP 设备（永远可缓）

## 每站通用 SOP

1. 站点改密码，用 Vaultwarden 生成器生成 20 位随机密码
2. 立即更新 Vaultwarden 条目（补全 username/URI）
3. 高价值 6 项（google/apple/github/docker/openai/aliyun）顺手开 TOTP 存进条目
4. 本文件打钩

## 进度追踪

- 每换完一批告知小群 → 小群核对 Vaultwarden password_history 时间戳、更新本文件、出进度报告
- v1 粗版清单见同目录 pw-change-checklist.md（保留作底表）
