# REA 实战实例 1：Go 二进制零执行体检（dockerd 完整案例）

> 实测对象：Synology ContainerManager 的 `/usr/local/bin/dockerd`（实体 /var/packages/ContainerManager/target/usr/bin/dockerd，71,711,256 字节）
> 环境：REA 6.8.0 + Ghidra 12.1.4_PUBLIC + JDK 21.0.13+9（NAS 实装）
> 日期：2026-11-09。全部实跑，Evidence 可复核。

## 场景定义：零执行安全审计

拿到一个不透明的二进制（自研遗留产物、第三方交付物、镜像内组件），**不运行它**就能回答：

- 它是什么编译器/什么版本构建的？
- 它静态链接了哪些第三方库？有没有已知有漏洞的老版本？
- 构建参数里暴露了什么内部信息（路径、宏定义、定制标记）？

这是供应链安全审计的标准问题。传统做法是 strings + hexdump 人肉翻，REA 把它变成**一条命令 + 结构化证据**。

## 第一步：inspect-go-binary —— 秒级构建体检

```bash
rea inspect-go-binary /var/packages/ContainerManager/target/usr/bin/dockerd --json
```

⚠️ 坑：REA 严格拒绝软链路径。`/usr/local/bin/dockerd` 是软链，必须 `readlink -f` 解析实体后再传入。

实测返回的 `build_info.module_text`（Go buildinfo 嵌入段，58,470,608 字节偏移处）：

| 字段 | 实测值 | 安全解读 |
|---|---|---|
| go_version | **go1.20.4** | 2023 年发布的 Go——距当前版本落后多轮安全修复，供应链评估的红旗信号 |
| dockerversion.Version | **24.0.2**（GitCommit bd0a34d） | Docker 引擎版本事实，与官方对账可定位已知 CVE |
| BuildTime | 2025-06-20T00:57:53Z | Synology 定制构建时间 |
| ldflags | `-extldflags -static` | **完全静态链接** → glibc 漏洞不适用，但 Go 标准库漏洞全内置 |
| build tags | `netgo,osusergo,static_build,apparmor,...` | 启用了 apparmor 支持；devicemapper 被排除 |
| CGO_ENABLED | **1** + `CGO_CFLAGS=-DSYNOPLAT_F_X86_64 -include /usr/syno/include/platformconfig.h -DSYNO_ENVIRONMENT` | **Synology 深度定制的铁证**：非上游原版二进制，含 Syno 专有补丁 |

**关键工作流价值**：整个体检 ~3 秒、零执行、输出结构化。对比人工 strings 翻找 71MB 二进制，效率差三个数量级；且 Evidence 机制把「dockerd sha256=1c10d35e… → 结论」绑定成可审计链条——审计报告可以直接引用 evidence_id。

**诚实性边界**（REA 主动声明）：`Embedded build metadata is observed file content, not proof of compiler identity, dependency authenticity or runtime behavior`——嵌入元数据可伪造，观察≠运行时证明。做合规结论时要区分证据等级。

## 第二步：analyze —— Ghidra 全量分析（大文件耗时预期）

```bash
rea analyze /var/packages/ContainerManager/target/usr/bin/dockerd --format json
```

实测过程（进度来自 ghidra.log）：

```
11:50  启动 AnalyzeHeadless（-Xmx2G，临时工程 rea-project，readOnly）
11:53  GoTypeManager: Discovered 1719 unindexed Go types
11:53  Found 33474 Go types
11:53  GolangSymbolAnalyzer: Go version 1.20.4
12:10  Go symbol analyzer: scheduling closure function fixup / gcWriteBarrier flag fixup
12:20  ⚠ provider_timeout —— 1800 秒（30 分钟）startup deadline 耗尽
```

**实测结果：30 分钟超时未完成**（71MB Go 二进制、33,474 Go types 对 2GB 堆的 Ghidra 是真实大目标）。REA 的失败方式本身值得学习——返回结构化错误而非挂死：

```json
{"error":"Analysis failed","code":"provider_timeout","category":"timeout",
 "retryable":true,
 "remediation":{
   "action":"use update_analysis_settings with setting ghidra.startup_timeout_ms ...,
   "alt":"REA_GHIDRA_DISABLED_ANALYZERS 可跳过昂贵 analyzer 换取降级覆盖"}}
```

**给 Agent/自动化的三条启示**：
1. 大文件 analyze 必须按长跑任务处理（后台执行 + 轮询/通知），同步调用会撞超时——这也是 MCP 模式里 Agent 默认只用 inspect 热工具的原因
2. 超时是可重试的（`retryable:true`），且 REA 给出两条明确路径：调大 `REA_GHIDRA_STARTUP_TIMEOUT_MS`（>1800000）或 `REA_GHIDRA_DISABLED_ANALYZERS` 跳过 Go 符号修复等昂贵 analyzer 换取降级覆盖
3. **inspect 秒级 vs analyze 分钟级甚至超时**——工具选型时先问自己要「元数据」还是要「伪代码」，多数供应链审计问题 inspect 已够用

> 注：本次实测止步于超时（12:20），30 分钟内 Ghidra 已完成类型发现与 Go 符号调度（33,474 types），卡在 closure fixup 阶段。如需完整伪代码，按 remediation 调参重跑即可；本手册以审计（inspect 层）为主要交付，不再消耗 40 分钟重跑。

## 场景迁移

- **镜像/套件供应链审计**：对 NAS 上每个 ContainerManager 套件组件跑 inspect-go-binary，输出依赖版本清单对比 CVE 库
- **自研 Go 服务归档检查**：服务器上发现不明 Go 二进制时，3 秒定性
- **竞品交付物分析**：竞品的 Linux Agent/守护程序若是 Go 编译，同法可得构建指纹与依赖面（见报告第六章）
