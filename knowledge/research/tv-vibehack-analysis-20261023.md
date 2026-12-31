# tv-vibehack / cleanyourtv 项目分析报告

> 分析日期：2026-10-23 ｜ 源码：github.com/Gathin23/cleanyourtv（原名 tv-vibehack，2026-10-19 改名，旧链接有效）｜ 抓取了 README、Acer 逆向案例、Xiaomi debloat 清单、tools/ 脚本、PROMPT.md、支持机型列表
>
> **两项目关系：同一个项目的两个阶段。** tv-vibehack 是 10月17日爆火推文（740 万浏览）对应的个人项目蓝图；4 天内 200+ 贡献者涌入后于 10月19日更名为 cleanyourtv，成为正式社区版。下文统一分析，差异处单独标注。

---

## 0. 项目演进对比

| 维度 | tv-vibehack（前版） | cleanyourtv（正式版，25.8k stars） |
|---|---|---|
| 定位 | 个人项目/方法论蓝图 | 社区爆款：243 机型 / 69 品牌，TechCrunch 等 187 篇报道 |
| 瘦身方式 | 手写型号 profile 清单 | PROMPT.md 喂给 Claude Code/Codex/Gemini CLI，AI 现场摸包名、先备份、逐项确认 |
| 启动器 | NLRC Home | 同血统 Apple TV 风格 launcher（474KB），主题+模块卡系统 |
| 工具链 | disable/restore 脚本 | 增加纯 Python ADB 客户端 tv.py（adb 二进制被封时可用）、relay.py 端口转发、check.py（检查固件更新撤销项）、一键 restore |
| 手机端 | 无 | 社区 Android App（无电脑可用，约 5 分钟） |
| ADB 接入 | 端口 5555 | 另支持 Wireless debugging 配对（Google TV 常见）、macOS 沙箱 relay |

---

## 1. 项目一句话

**免 root 的 Android TV/Google TV 定制化改造方案**：自研第三方桌面 + ADB 安全瘦身，把广告轰炸的原厂系统变成 0 广告、0 遥测、极简 tvOS 风格界面，且**保证不变砖**。

注意：这不是"破解电视系统"——不解锁、不刷机、不动系统分区，全部通过 ADB（开发者调试接口）实现。

## 2. 解决的问题（项目动机）

| 痛点 | 方案 |
|---|---|
| 广告横幅占屏 70%、付费推广内容 | 禁用推荐服务 + 替换桌面 |
| 50+ 预装臃肿应用吃内存（原厂占 2.5GB RAM，改后 120MB）、后台追踪 | 按型号 profile `pm disable-user` 瘦身（只禁用不卸载，可一键还原） |
| 遥控器赞助商硬键（Netflix/Prime）老人误触进付费墙 | 无障碍服务拦截重定向到机顶盒 HDMI |
| 切 HDMI/有线要钻 4 层菜单 | 程序直通硬件输入口，一键切换 |
| 老录像 MPEG-2 格式新芯片不能播 | ffmpeg 转 H.264 + adb push 到 TV 内置存储，遥控器友好播放器 |

原始动机：给年迈父母做一台"一键到位、无干扰"的电视。

## 3. 应用场景

1. **老人友好电视**：极简桌面 + 误触硬键改为直达机顶盒
2. **去广告去追踪**：全家健康的观感 + 隐私
3. **提升流畅度**：内存从 2.5GB 占用降到 120MB
4. **家庭影音**：U盘/内置存储老视频播放（含 MPEG-2 转码管线）
5. **可逆改造**：`safe_switch.sh` 一键在原厂/定制界面间切换，`restore.sh` 还原全部禁用项

## 4. 技术实现原理（四大支柱）

### 4.1 Fail-safe 零变砖架构（核心创新）

传统瘦身在 Android 9–12 直接禁用原厂桌面（launcherx）。**Android 14 上这样做会变砖**：
- 冷启动时用户存储处于凭证加密（CE）状态，只有 `directBootAware="true"` 的组件能启动
- launcherx 被禁 + 第三方桌面无 directBootAware 标记 → 系统找不到任何 Home Activity → RescueParty 升到 Level 5 → 黑屏锁定

vibehack 的做法：
1. **永不禁用 launcherx**（RescueParty 永远满足）
2. 自研桌面 `com.gathin.tvhome` 所有关键组件声明 `android:directBootAware="true"`，同时注册 HOME intent
3. `HomeKeyService`（无障碍服务）双重拦截：Home 键 <10ms 截获 + 监听 `TYPE_WINDOW_STATE_CHANGED`，原厂桌面一显示就被压到前台
4. `BootReceiver` 同时监听 `ACTION_BOOT_COMPLETED` 和 `ACTION_LOCKED_BOOT_COMPLETED`
5. 兜底：定制桌面被卸载/崩溃，原厂桌面立即接管，用户永不锁死

### 4.2 广告/臃肿应用禁用

- `tools/disable.sh` / `restore.sh`：读型号 profile 清单（每行一个包名），批量 `pm disable-user --user 0`
- **只禁用不卸载**，随时可还原
- examples/ 提供 Acer（Realtek Android 14）和 Xiaomi Mi TV 4A（PatchWall, Android TV 10）两套清单，含遥测（com.miui.tv.analytics 等）、PatchWall 内容行、后台服务逐项注释说明

### 4.3 遥控硬键劫持（免 root）

`AccessibilityService` 声明 `canRequestFilterKeyEvents="true"`，在 `onKeyEvent()` 拦截 `KEYCODE_BUTTON_3`（Netflix 硬键）、`KEYCODE_BUTTON_4`（Prime）、`KEYCODE_PROG_RED/GREEN`，消费事件后转调 `HdmiHelper.launchHdmi2()`，<150ms 切到机顶盒。

### 4.4 HDMI 硬件直通

通过 ADB 查询 TV 输入 ContentProvider（`content://android.media.tv/passthrough`）逆向出 Realtek RTD 芯片的硬件端口 URI：

```java
Uri uri = TvContract.buildChannelUriForPassthroughInput(
    "com.realtek.tv.passthrough/.hdmiinput.HDMITvInputService/HW151519744"); // HDMI 2
context.startActivity(new Intent(Intent.ACTION_VIEW, uri));
```

⚠️ **这部分是芯片强绑定的**：URI 里的服务类名（com.realtek.tv.passthrough）和硬件端口号（HW151519744）每家芯片方案都不同。

### 4.5 媒体库

ffmpeg 转 H.264（`-c:v libx264 -crf 23`）→ `adb push` 到 `/sdcard/Movies/NLRC/` → 内置 D-pad 播放器（◄►±10s、▲▼切集、OK 暂停）。

## 5. 对国内电视（创维）是否生效 —— 逐项适配分析

先说结论：**思路和大部分组件通用，但不是拿来就能用，需要针对性移植。**

| 能力 | 创维生效性 | 说明 |
|---|---|---|
| Fail-safe 桌面替换 | ⚠️ 需改造 | 逻辑通用，但创维非 Google TV，原厂桌面不是 launcherx 而是**酷开桌面（coocaa）**，拦截目标包名、RescueParty 行为都要重新验证；若创维系统有自家 watchdog 更需小心 |
| ADB 瘦身去广告 | ✅ 思路直接适用 | 创维的广告/推荐服务包名不同（com.coocaa.*、com.skyworth.* 系），需先用 `pm list packages` 摸排自己写 profile；"只禁用不卸载可还原"的安全性是通用的 |
| 遥控硬键重映射 | ✅ 机制适用 | 无障碍拦截是 Android 通用机制；创维的硬键 keycode 和对应应用需实测摸排 |
| HDMI 直通 | ❌ **不能直接用** | 项目代码是 Realtek RTD 专用。创维主流用 MStar/MediaTek（MTK）方案，passthrough 服务名和端口 ID 完全不同，需对目标型号逆向（方法可复用：`content://android.media.tv/passthrough` 查询法） |
| 媒体库播放 | ✅ 通用 | 纯应用层 |
| safe_switch 脚本 | ⚠️ 需改包名 | 框架通用，里面的 launcherx/coocaa 引用要换 |

### 创维的两道额外门槛

1. **系统底座**：创维中高端近年在推 Google TV 认证机型 → 适配性最好；大量机型是酷开系统（基于 AOSP 深度魔改）→ 桌面替换逻辑要重写；部分老机型/运营商定制机**锁死 ADB 或无网络调试开关** → 直接没戏
2. **ADB 网络调试**：创维开发者选项路径各异（设置→关于→连按版本号），部分机型网络 ADB 端口非 5555 或需串口先开

### 创维实证案例（cleanyourtv 支持列表，2026-10 抓取）

**国内固件（酷开系统）——修正此前"拿不准"的判断，有成功先例：**

| 机型 | 底盘 | 系统 |
|---|---|---|
| 创维 65A3F（7T641_A3F，MT9633） | MediaTek | Android 13（CCOS 10.01.250328） |
| 酷开 K3 Pro 90P3D Max（8R145_P3DM，RTD2885N） | Realtek | Android 11（Coocaa OS） |
| 创维/酷开 8R40_K5C（rtd285x，1GB） | Realtek | Android 8（国内固件，非 Google TV） |
| 创维 7S60_A5（sky8S34） | — | Coocaa OS / Android 8 |

**海外/代工 Skyworth（Google TV，适配最顺）：** SW-22SA、SWTV-21AE/22AE/24AE/24NA（多为 MTK，Google TV 14）。另有大量 Skyworth 代工第三方品牌（Panasonic、Philips、Karbonn、Motorola、Thomson 等）实证。

不适用：三星 Tizen、LG webOS、Fire TV（非 Android 生态）。

## 6. 前置条件清单（针对创维实操）

**硬性：**
1. 确认系统类型：真 Android TV（设置里可见 Google 服务）vs 酷开系统 vs 运营商定制机
2. TV 端能开启开发者选项 + USB/网络调试（Google TV 机型常见 Wireless debugging 配对路径，cleanyourtv 已覆盖）
3. 电脑与 TV 同网段，`adb connect <TV_IP>:5555` 并在 TV 上确认授权（adb 二进制被网络策略拦截时用项目自带 tv.py 纯 Python 客户端）
4. 记录改造前完整包名清单（`pm list packages -3` + `-s`）作为还原基线——cleanyourtv 的 PROMPT.md 已把"先备份全量包列表+settings+getprop、生成还原脚本"设为强制第一步

**实操路径（cleanyourtv 标准流程）：**
1. 克隆仓库，把 PROMPT.md 喂给 Claude Code/Codex（注明已 clone，AI 会复用 tools/ 和 launcher/，只需改 launcher 的 config.xml）
2. AI 自动：连接 → 摸创维包名 → **逐项问你确认哪些在用** → 备份 → disable-user → 构建/安装 launcher → 截图验证每步
3. 没电脑可用社区 Android App（cleanyour.tv/app）完成同流程
4. 固件 OTA 更新后跑 `tools/check.py` 检查哪些禁用被撤销，`restore.sh` 可一键全还原

**风险点：**
- 创维固件 OTA 更新可能恢复被禁用的包或封堵 ADB（check.py 可复查）
- 酷开系统变砖风险低于预期（已有国内酷开机型成功案例），但仍建议先小步禁用观察
- 禁用输入法等关键服务会导致功能异常（Xiaomi 案例的 com.baidu.input 坑）——逐项确认机制就是为此设计

## 7. 结论

- **定性**：Android TV 免 root 深度定制方案，不是漏洞破解；技术含金量在 fail-safe 架构（Android 14 RescueParty 规避）和芯片级直通逆向
- **两版关系**：cleanyourtv = tv-vibehack 的社区正式版，工具链成熟一个量级（AI 驱动瘦身、备份/还原/check 工具链、手机 App、243 机型支持列表），**直接用 cleanyourtv，不必再看 tv-vibehack**
- **通用性**：方法论 100% 可迁移；fail-safe 桌面替换、瘦身、按键重映射、播放器全可复用；HDMI 直通代码仍是芯片绑定需逆向
- **创维**：可行性比初判高——国内酷开机（65A3F/酷开 K3 Pro 等）已有实证成功案例；标准路径 = 克隆 cleanyourtv + PROMPT.md 喂 Claude Code，AI 现场摸包名逐项确认，全程可逆。HDMI 直通和深度定制仍需对具体型号做逆向。动手前只需确认两点：具体机型在不在支持列表、ADB 开关能不能打开

---

*参考：cleanyourtv README（含 Skyworth 9 机型实证列表）、PROMPT.md（AI 驱动标准流程）、examples/acer-v-pro-32-qled/README.md（Android 14 变砖根因+直通 URI 逆向）、examples/xiaomi-mi-tv-4a/debloat.txt（国产 PatchWall 瘦身样板）、tools/（tv.py / disable.sh / restore.sh / check.py / relay.py）*
