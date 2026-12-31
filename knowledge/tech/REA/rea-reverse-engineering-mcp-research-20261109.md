# REA (Reverse Engineer Anything) 深度研究报告

> 调研日期：2026-11-09 ｜ 版本基线：rea-agents v6.8.0 ｜ 结论：**已在 NAS 实装并全链路实测通过**

## 一、项目概况

- **仓库**：https://github.com/morluto/rea （官网 https://rea.tools ，npm 包 `rea-agents`，MIT 协议）
- **体量**：42 万+ star、105k fork、368 贡献者、6350+ commits，TypeScript 90%+，发布节奏快（39 releases）
- **一句话定位**：一个 MCP 服务，把逆向工程的全套工具（反编译器、动态调试、运行时观测）统一暴露给 AI Agent——"看到喜欢的功能，弄清它的工作原理，深入到二进制层面"

## 二、解决什么问题

1. **传统逆向工具碎片化**：Hopper/Ghidra/IDA/JEB 各自为战，目标格式繁杂（ELF/PE/Mach-O/APK/固件/ASAR/.NET/BEAM/WASM…）。REA 用一个 MCP server + CLI 统一封装，把"开六个工具查一个功能"变成"问一个一个问题"。
2. **AI Agent 缺逆向工具**：Agent 想理解无源码应用时没有可靠入口。REA 通过 MCP 注册进 Claude Code/Codex/Cursor/Gemini CLI 等，附带工作流 skill。
3. **上下文预算问题**（核心创新）：完整分析证据可达数百 MB。REA 三层控制：
   - 热/冷工具目录：默认只暴露 4 个热工具，其余经 `discover_tools` 检索加载（`src/server/ProgressiveToolCatalog.ts`）
   - 紧凑输入 schema：`REA_MCP_INPUT_SCHEMA_PROFILE=compact`（预算 13KB，因部分模型函数调用 schema 有 ~13.7KB 上限）
   - Retained Evidence + 视图投影：大结果落盘，`analysis_view` 按 summary/items/pseudocode 分页投影，334MB 结果可压缩成 ~10KB 摘要

## 三、技术实现原理

### 架构（分层，见 docs/architecture/architecture.mermaid）
```
CLI 适配器 (src/cli.ts) ─┐
                         ├─→ 组合根 src/composition/binary.ts（唯一装配点，两入口共享同一套 provider/生命周期/Evidence 语义）
MCP 适配器 (src/main.ts) ─┘        │
                              应用层 src/application/binary/（BinarySession、ProviderRouter、SnapshotCache）
                                   │
                              领域层 src/domain/（纯函数：Evidence schema、快照、格式声明）
```
- **Provider 抽象**：深分析后端统一为 AnalysisProvider（Hopper=Unix socket 桥、Ghidra=headless Java 桥 `bridge/ghidra/ReaGhidraBridge.java`、IDA=适配 ida-pro-mcp、Kuna），确定性排序选择、无 fallback。辅助后端：objdump/rizin/gdb（`src/composition/auxiliaryAnalysisProviders.ts`）。
- **Evidence 证据链**（灵魂设计，`src/domain/evidence.ts`）：每条结果 = strict Zod 记录，含 evidence_id（canonical JSON digest，防篡改）、subject sha256、provider、confidence 三级、authority 五级、limitations/unknowns。结论永远带证据与已知限制。
- **会话/快照**：BinarySession 是每个 target 的不可变 deep binding；快照绑定 target digest，可导入重放、可校验（mismatch 即拒绝）。
- **工具规模**：102 个 MCP 注册模块、百级工具家族（原生反编译/格式读取/固件/Android/动态调试/浏览器/pcap/sqlite/证据管理）。

### 实测验证（NAS，2026-11-09）
| 测试 | 结果 |
|---|---|
| `rea inspect-go-binary /volume1/@appstore/ContainerManager/usr/bin/dockerd` | ✅ 读出 Go 1.20.4、Docker 24.0.2、完整 ldflags/CGO 标志、Synology 定制编译参数，带 sha256 |
| `rea analyze /usr/bin/vdir --provider ghidra` | ✅ Ghidra headless 完成段表/函数/字符串清点 |
| `rea decompile /usr/bin/vdir 0x106160` | ✅ 返回入口函数 C 伪代码 + 全参数 analysis_profile Evidence |

## 四、应用场景（含竞品协议逆向专题）

原生二进制逆向（伪代码/汇编/调用图）、Go/Rust 元数据、ELF/PE 静态诊断（加固、证书、导入）、JavaScript/Electron 应用还原、Web/浏览器 CDP 观测、Android APK（JADX/签名校验/adb）、.NET/IL2CPP/PyInstaller、固件提取（Binwalk/UF2/DeviceTree）、pcap/SQLite/信号解码、GPU 代码对象（CUDA/PTX）、模型工件（GGUF/safetensors）、WASM/EVM、Frida 插桩、进程行为捕获，以及 **RL environments**（录制 web 会话→API 转工具→导出 AgentEnv 可训练环境）。官方案例：还原 Windows 计算器 % 键逻辑、Chrome 恐龙游戏速度规则、DX-Ball 声音定位公式（3205 用例全过、63 函数字节完全复现）。

### 4.1 专题：竞品协议逆向 —— 结合当前产品现状

> 本章为 Boss 定版重点场景（2026-11-09 批复），结合公司产品现状展开。

**产品现状与竞争格局**（锚点：《智算网络场景与交付-内部培训手册》、SONiC NS6820 测试方案）：
- 产品线：SONiC NS6820 智算交换机、NMC 管理平台
- 竞争格局：NVIDIA Spectrum-X / Arista / Cisco（AI 参考架构线），华为、新华三、锐捷、中兴（国产线），博通/盛科（芯片层）
- **核心痛点（手册原文）**：「上游 GPU 和网卡的行为决定了网络需求。NVIDIA GPU + ConnectX 网卡的 RoCE 行为、NCCL 的通信模式，是交换机设计的输入条件。华为昇腾、寒武纪等国产算力平台在协议实现上存在差异，产品通用性需要考虑这些差异」
- 现有竞品情报方式：公开技术文档、白皮书、POC 测试用例（"锐捷一本通、RDMA 通关秘籍"式材料）——**全部依赖对方愿意公开的部分**

**REA 补齐的三个逆向能力面**：

| 能力面 | REA 命令链 | 竞品情报价值 |
|---|---|---|
| **固件面** | `inspect-firmware-regions`（签名候选）→ `extract-firmware`（提取+溯源）→ `analyze`/`decompile` | 竞品交换机固件里的私有协议实现：发现协议（如私有 LLDP TLV）、RoCE 非标行为、PFC 策略参数——正是手册里说的「协议实现差异」的直接证据源 |
| **管理平面** | `inspect-pcap-capture`（端点/TLS SNI/协议分布）+ `inspect-web-network-capture`（HAR/mitmproxy/SAZ） | 竞品 NMC 类管理平台的 REST/RPC/gRPC 接口面：对账我们的 NMC 互操作兼容缺口 |
| **环境重建** | `capture-web-network-capture` → `environment-build`/`environment-serve`/`environment-compare` | **REA 独有卖点**：把竞品管理面 API 录制成可回放的确定性环境（Environment Bundle），无需真实竞品设备即可持续做互操作回归测试；`environment-compare` 还能用探针验证重建保真度 |

**互操作适配工作流（RoCE 场景示例）**：
1. 拿竞品驱动/daemon 二进制（授权样本或公开固件包）→ `inspect-go-binary`/`inspect-rust-binary` 定性
2. `decompile` RoCE/PFC 相关函数 → 对照 RFC 与公开文档，定位非标行为（如 PFC 死锁规避策略、ECN 标记阈值、私有握手报文字段）
3. 结论回写测试方案：SONiC 侧适配矩阵新增「竞品 X 私有行为 Y」用例
4. 全程 Evidence 链：每个结论绑定输入 sha256 + evidence_id，可审计、可复核——避免「口头臆测竞品行为」进设计文档

**合规红线（必须先行，此章所有操作的前置条件）**：
- ✅ 允许：互操作性开发（各国著作权法普遍的逆向例外）、自有产品兼容性验证、授权安全研究、公开材料分析
- ❌ 禁止：直接抄袭代码/协议实现、绕过技术保护措施、逆向产物用于复制竞品功能对外销售
- 公司层面：涉及竞品实物固件的提取分析需过法务审批；本手册不构成法律意见
- REA 的证据链机制反而是合规资产：结论可溯源（输入指纹+分析参数+置信度），审计时能证明「结论来自静态观察而非抄袭」

## 五、如何应用（落地指南）

```bash
# Agent 接入（Claude Code/Codex/Cursor 等）
npx rea-agents setup        # 多选 agent → 审批配置 → 重启 agent

# 或全局 CLI
npm install -g rea-agents && rea --help
```
- **原生深分析需 provider**：Ghidra（免费，REA 只认 12.1.4）/ Hopper / IDA / Kuna；`GHIDRA_INSTALL_DIR` + JDK 21
- **选 provider**：`rea capabilities --json`；多引擎时 `--provider ghidra` 或 `REA_ANALYSIS_PROVIDER`
- **典型用法**：`rea analyze <二进制> --json` → `rea decompile <路径> <地址>` → 大结果用 `rea inspect-analysis-view` 分页投影
- **Prompt 模式**：直接描述目标，如 "Understand how search works in the Notes app, show me the evidence, and build a similar feature for my project"；另有 6 种引导式 MCP prompt（investigate_feature / trace_crash / verify_reconstruction 等）

### 本 NAS 落地状态
- `rea-agents` v6.8.0 已全局安装（Node 24.22.2 达标），源码在 `/volume1/hermes-data/rea-src`
- 工具链：`/volume1/hermes-data/rea-tools/`（jdk-21.0.13+9、ghidra_12.1.4_PUBLIC）
- 使用前置环境变量：
  ```bash
  export JAVA_HOME=/volume1/hermes-data/rea-tools/jdk-21.0.13+9
  export PATH=$JAVA_HOME/bin:$PATH
  export GHIDRA_INSTALL_DIR=/volume1/hermes-data/rea-tools/ghidra_12.1.4_PUBLIC
  ```
- 实测坑：python zipfile 解压丢可执行位，需 `chmod +x support/analyzeHeadless` 和 `Ghidra/Features/Decompiler/os/linux_x86_64/decompile`；`rea doctor` 显示 host unsupported（Synology 非 apt/dnf/pacman 系）但不影响实际使用

## 六、限制与合规

- 商业工具（IDA/Hopper/JEB）须合法持有授权；REA 只做编排
- 仅限合法研究/教育/互操作/软件保存/自有或授权软件分析；明确禁止绕过 DRM/授权/反作弊（DISCLAIMER.md）
- 静态分析零执行零上传，运行时捕获以当前用户权限真实运行目标——只在授权目标上做
- 平台依赖：部分能力限 Linux x64；大量能力需调用方自备外部工具（JADX+JDK、adb、tshark、pwntools 等）

## 七、工程化落地实战（四个真实实例，2026-11-09 全部实跑）

> 应 Boss 要求从抽象场景落到可复现操作。四份详细实战手册与本章同目录：
> - **实例 1**：`rea-lab-example1-dockerd.md` —— Go 二进制零执行体检（供应链审计）
> - **实例 2**：`rea-lab-example2-vdir.md` —— stripped ELF 无符号五步工作流
> - **实例 3**：`rea-lab-example3-mcp.md` —— 接入 Claude Code，逆向从人工到 Agent 自动化
> - **实例 4**：`rea-lab-example4-source-recovery.md` —— Agent 端到端自动恢复二进制源码（行为 100% 等价验证）

### 7.1 实例速览

**实例 1（dockerd 体检）核心发现**：3 秒读出 Synology 定制铁证——`CGO_CFLAGS=-DSYNOPLAT_F_X86_64 -include /usr/syno/include/platformconfig.h`、Docker 24.0.2 / Go 1.20.4（落后多轮安全修复，供应链红旗）、完全静态链接 + apparmor tag。零执行、全结构化、evidence_id 可审计。另实测 Ghidra 全量分析 71MB/33,474 Go types 超时（30 分钟 deadline），摸清了大文件边界与两条 remediation 路径（见实例1文档）。

**实例 2（vdir 无符号）核心方法**：stripped 二进制标准五步法——
```
inspect（697 函数/487 字符串摸底）
→ inspect-native-exports（13 个 libc 交互导出，确认无自定义导出）
→ decompile 入口（__libc_start_main 第一个参数 = main 地址，ABI 约定泄露位置）
→ decompile main（isatty(1) 彩色输出逻辑，与 coreutils 已知行为吻合，验证反编译质量）
→ function 深挖（带 analysis_profile，可 rea compare 增量续接）
```

**实例 3（MCP 接入）核心验证**：`rea mcp add --agent claude-code` 一条命令注册（229 工具，doctor 全绿）。实弹任务只给一句自然语言指令，Claude Code 自主完成：软链解析（自己踩过我们踩过的坑）→ inspect_go_binary → inspect_analysis_view 分页拉全 120 依赖 → 输出带"局限"声明的中文结论。**REA 的 Evidence 诚实性约束透过 Agent 透传**——这是纯 LLM 分析做不到的。

**实例 4（端到端源码还原）核心成果**：自编 stripped 静态 demo（CRC32+FNV-1a 校验工具，真实源码在手可对照），Claude Code 单轮自主完成二进制→可编译 C 源码：识别 3 个用户函数与全局数据布局、逆推被 GCC 向量化的 CRC 表初始化、标注多项式 0xEDB88320 与 FNV 常量、每函数带地址注释。**还原源码编译后与原二进制 6/6 黑盒用例行为完全等价**（含空文件/不存在/usage 全部错误路径）。最有价值：Agent 主动指出原实现 CRC 跨块合并不符合标准 CRC-32（经 zlib 三方对比证实）——忠实还原行为而非"顺手修正"，且比原作者更懂这段代码。实验产物（源码/二进制/还原码/编译品）归档 `lab-example4/` 可复现。

### 7.2 场景 → 命令速查表

| 你要做的事 | 首选命令链 |
|---|---|
| 不明二进制定性（Go/Rust） | `inspect-go-binary` / `inspect-rust-binary` → 秒级 |
| 无符号 ELF 行为分析 | 实例 2 五步法 |
| 固件包内容盘点 | `inspect-firmware-regions` → `extract-firmware` |
| APK 依赖/签名审计 | `inspect-android-package` → `inspect-apk-signature` |
| 竞品管理面 API 重建 | pcap/HAR 录制 → `environment-build` → `environment-serve`（见 4.1） |
| 接入 AI Agent | `rea mcp doctor` → `rea mcp add --agent claude-code` |
| 端到端源码还原 | `claude -p "恢复 /path/二进制 源码" --allowedTools "mcp__rea__*,Read,Write"`（见实例 4，配合行为验证闭环） |
| 版本间差异比对 | `compare` / `compare-application-versions` |
| 大结果分页读取 | `inspect-analysis-view`（summary/items/pseudocode 三档投影） |

### 7.3 实操坑清单（NAS 实测沉淀）

1. REA 严格拒绝软链路径 → 一律 `readlink -f` 后传实体
2. python zipfile 解压丢可执行位 → `chmod +x` analyzeHeadless 与 decompile
3. 大文件 analyze 是分钟级长跑 → 后台执行+轮询，勿同步等待
4. 死代理 127.0.0.1:1080 → 下载依赖须 `curl --proxy ""`
5. Ghidra 只认 12.1.4（硬编码版本策略），装错版本 provider_unavailable
6. 会话 Ghidra 工程用后即删 → **保存 Evidence JSON 才是保存分析结果**
7. 大文件（>50MB）Ghidra 默认 30 分钟超时（`provider_timeout`）→ 调大 `REA_GHIDRA_STARTUP_TIMEOUT_MS` 或用 `REA_GHIDRA_DISABLED_ANALYZERS` 降级覆盖；多数审计场景 inspect 层已够用
8. 版本升级后 `rea doctor` 先跑一遍 inventory 对账（expected vs observed 工具数）再接 Agent
9. NAS `/tmp` 挂载 noexec → 编译产物放 /tmp 会 Permission denied，测试目录用 /root 下
10. NAS 无 gcc → 编译借道 alpine 容器（`docker run alpine apk add gcc musl-dev`），musl 静态产物宿主机直接可跑
11. `claude -p` 默认 endpoint 403 → 须 `ANTHROPIC_BASE_URL=https://open.bigmodel.cn/api/anthropic IS_SANDBOX=1`（GLM 网关）
