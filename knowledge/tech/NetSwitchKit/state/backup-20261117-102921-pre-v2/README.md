# NetSwitchKit：双网卡内外网自动分工 + 跨机键鼠守护

> **一句话**：一块网卡只上外网，一块网卡只走内网，由 Windows 的网络策略强制保证、每
> 分钟自动复核；两块网卡频繁断连时，键鼠共享和路由都不需要人工干预。

**当前状态（本机 THINKBOOK，2026-11-16 17:27 验收）**：`status` verdict = **OK**（broken 0，
warn 0）；两个守护任务已安装并在跑（心跳 ≤1 分钟）；旧方案 `NetGuard-*` 任务已全部注销。

---

## 1. 它解决什么

| 症状 | 以前怎么办 | 现在 |
|---|---|---|
| 锁屏/待机唤醒后默认路由跑到有线，上不了外网 | 手工跑脚本切回来 | 守护每分钟复核，发现偏差立刻纠正（典型 1 分钟内） |
| USB 有线网卡断一下，内网路由就没了 | 手工重跑脚本 | 网卡回来即自动补路由，断链期间不乱改 |
| 键鼠共享（Mouse without Borders）断连要手动重连 | 手动点重连 | 服务 + 进程双层看护，冷却期内自动拉起/重启 |
| 换一台电脑要重写一遍脚本 | — | 只改 `config\netswitch.json` 一个文件，脚本不动 |

## 2. 两个角色，三条不变式

脚本不关心"有线还是无线"，只关心两个角色：

- **uplink**：上外网的出口（本机是无线 `WLAN 2`）。
- **corporate**：走内网的出口（本机是 USB 有线网卡 `ASIX AX88772C`）。

任何时刻都应成立：

1. **默认路由只可能来自 uplink**；corporate 在语义层面被禁止安装默认路由
   （`IgnoreDefaultRoutes = Enabled`），而不是靠"发现就删"。
2. **corporate 只承载声明的内网网段**，本机是 11 条 `/16`，全部指向 `192.168.168.1`。
3. **uplink 连续不可用满 3 分钟**，才允许 corporate 临时接管上网；uplink 一恢复立刻收回。

## 3. 五分钟上手

```bat
cd /d %USERPROFILE%\Tools\NetSwitchKit

rem 1) 看一眼现在是什么状态（不需要管理员）
status.cmd

rem 2) 照现有配置装到本机（需要管理员，会弹 UAC）
install.cmd

rem 3) 装完再验一次，verdict 应为 OK
status.cmd
```

换一台机器时，中间多两步：先 `probe` 拿到本机建议配置，填进
`config\netswitch.json`，再 `install`。完整步骤见 `docs\02-交付操作指南.md` 第 3 节（6 步）。

## 4. 六个命令

| 命令 | 需要管理员 | 做什么 |
|---|---|---|
| `probe` | 是（部分信息） | 只读探测：网卡、地址、路由、持久路由重复项、USB 供电、键鼠会话，并打印可直接粘贴的配置段 |
| `status` | 否（任务详情需管理员才完整） | 逐项体检，最后给 verdict：`OK` / `WARN` / `FAIL`（退出码 0 / 1 / 2） |
| `apply` | 是 | 立刻执行一次策略，不等到下一分钟。这就是"切回来"按钮 |
| `install` | 是 | 校验配置 → 电源/服务加固 → 注册两个计划任务 → 注销旧任务 → 用心跳证明任务真的跑起来了 |
| `uninstall` | 是 | 注销任务、复位开关、清去抖标记；**保留**持久路由（那是业务配置） |
| `test -Scenario uplink-down` | 是 | 演练：模拟"uplink 掉线 3 分钟 → corporate 接管 → uplink 恢复 → 交还" |

四个 `.cmd` 都是自提权包装，双击即可；加 `quiet` 参数可免去"按任意键继续"。
命令行方式：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\NetSwitch.ps1 status
```

## 5. 目录结构

```
NetSwitchKit\
├─ config\
│  ├─ netswitch.json           ← 本机事实（唯一需要改的文件，必须是 UTF-8）
│  └─ netswitch.example.json   ← 角色互换的样例（有线走外网、无线走内网）
├─ scripts\
│  ├─ NetSwitch.ps1            ← 单一入口：probe/status/apply/install/uninstall/test
│  └─ lib\NetSwitch.Common.ps1 ← 公共函数（网卡解析、日志、原生命令封装等）
├─ install.cmd  uninstall.cmd  status.cmd  apply.cmd
├─ docs\                        ← 四份说明（见第 7 节）
├─ logs\netswitch.log           ← 有变化才写；超 1 MB 轮转为 .old
└─ state\                       ← 心跳、状态签名、去抖时间戳（不要放同步盘）
```

## 6. 本机已验证的结果

`status` 的输出（2026-11-16 17:27）：

```
corporate NIC    OK   ASIX AX88772C ...  192.168.168.4  ifIndex 9
uplink           OK   WLAN 2  10.24.64.146  default -> 10.24.79.254
metric           OK   10/Disabled
default isolate  OK   IgnoreDefaultRoutes=Enabled, corporate has no default route
corporate routes OK   11/11 via 192.168.168.1
network guard    OK   heartbeat 0 min ago
session guard    OK   heartbeat 1 min ago
task network     OK   NetSwitch-Network
task session     OK   NetSwitch-Session lastResult=0
input session    OK   192.168.168.4 -> 192.168.168.3:15101
peer reachable   OK   192.168.168.3:15101 tcp open

verdict: OK   (broken 0, warn 0)
```

另一条更容易看懂的证据：安装完成后守护每分钟都在跑，但 `logs\netswitch.log` 里
**一行都没有新增**——因为"没有偏差就不写"，这正是幂等守护该有的样子。

## 7. 文档索引

| 文档 | 回答什么问题 |
|---|---|
| `docs\01-方案概述.md` | 方案的价值、原理、适用与不适用范围、关键取舍。**先读这份** |
| `docs\02-交付操作指南.md` | 怎么在一台新机器上从零落地，以及本机验收、升级、回滚路径 |
| `docs\03-配置说明.md` | `netswitch.json` 逐字段手册，含三种典型形态 |
| `docs\04-排障与注意事项.md` | 日志怎么读、12 个真实踩过的坑、症状→排查路径、已知边界 |

历史记录：`%USERPROFILE%\Tools\netguard\README.md` 是旧方案的完整记录（含本次故障
的原始证据 `netguard.log`）。旧目录**保留**，作为对照与回滚手段。

## 8. 边界（设计如此，不是 bug）

- **只维护静态路由**。内网如果依赖动态路由协议，本方案不覆盖。
- **两块网卡必须在不同网段**。本方案的模型是"两个不同出口"，同网段场景不成立。
- **uplink 网段不对时只记录、不改设置**：corporate 的地址不在 `addressPrefix` 上时报
  `address=out-of-subnet` 后返回，不强行加路由（否则是制造黑洞）。
- **不碰本工具没声明的网卡**，包括第三方 VPN（本机 aTrust 的 `以太网 4`）。
- **被控 PC 不做任何安装**，只在 `status` 里报告 `192.168.168.3:15101` 是否可达。
- **不替代键鼠软件本身的配置**：MWB 的连接配对仍需先在界面上完成一次。

## 9. 动手前请确认

- 工具放在**本地固定路径**（如 `%USERPROFILE%\Tools\NetSwitchKit`）。SYSTEM 任务看不到
  映射的网络盘，也常常读不到 OneDrive 占位文件。
- `config\netswitch.json` 必须是 **UTF-8 无 BOM**；存成 ANSI 中文会乱码。
- `scripts\*.ps1` **只用 ASCII**。PowerShell 5.1 用 ANSI（本机 GBK）解码无 BOM 脚本，
  脚本里写中文会变成语法错误——中文只允许出现在配置和文档里。
- 演练 `test -Scenario uplink-down` 会让外网**短暂走有线**（几秒到十几秒），别在重要
  会议或大下载时做。
