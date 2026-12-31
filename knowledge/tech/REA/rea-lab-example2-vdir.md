# REA 实战实例 2：stripped ELF 无符号二进制的标准工作流

> 实测对象：`/usr/bin/vdir`（coreutils ls 的彩色长格式版本）
> 环境：Synology NAS（DSM），REA 6.8.0 + Ghidra 12.1.4_PUBLIC + JDK 21.0.13+9
> 日期：2026-11-09。所有输出均为实跑真实结果（evidence_id 可复核）。

## 背景与目标

逆向工程最常见的真实困境：**目标二进制被 stripped（剥离符号表）**——没有函数名、没有调试信息，IDA/Ghidra 打开只有 `FUN_00xxxxxx` 这样的匿名函数。本实例演示 REA 在无符号场景下的完整决策链。

vdir 正好是典型样本：`file` 显示 stripped，动态符号表只剩 libc 交互必需的 13 个导出（`__progname`、`obstack_*` 等），核心逻辑全部匿名。

## 前置条件

```bash
# REA 严格拒绝软链路径，先解析实体
readlink -f /usr/bin/vdir    # → /usr/bin/vdir（本例非软链）

# 环境变量（NAS 实装遗留，见研究报告第三章）
export PATH=/volume1/hermes-data/node-runtime/v24.22.2/bin:$PATH
export JAVA_HOME=/volume1/hermes-data/rea-tools/jdk-21.0.13+9
export GHIDRA_INSTALL_DIR=/volume1/hermes-data/rea-tools/ghidra_12.1.4_PUBLIC
```

## 第一步：inspect —— 摸清地形

```bash
rea inspect /usr/bin/vdir --json > /tmp/vdir_inspect.json
```

**关键输出解读**：

| 字段 | 实测值 | 含义 |
|---|---|---|
| `subject.digest.sha256` | `4d2f241f…daefa1` | 证据链锚点：后续所有分析都绑定这个文件指纹 |
| `normalized_result.procedure_count` | **697** | Ghidra 自动分析识别出 697 个函数（虽无符号） |
| `normalized_result.string_count` | **487** | 487 个字符串常量——**无符号逆向的第一抓手** |
| `normalized_result.image_base` | `0x100000` | 后续地址换算的基准 |
| `confidence` | `observed` | REA 三级置信度（observed=直接观察事实，非推断） |

**工作流要点**：拿到函数总数和字符串量，就能估算逆向工作量。697 个函数对 coreutils 这种规模属于"中等可控"。

## 第二步：inspect-native-exports —— 找外部交互面

```bash
rea inspect-native-exports /usr/bin/vdir --json > /tmp/vdir_exports.json
```

实测：13 个导出，全是 libc 交互对象（`__progname`/`program_invocation_name`/`obstack_*` 族）。**没有自定义导出** → 确认这是一个纯消费者二进制，入口只有 `main`，攻击面/分析面收敛到一处。

REA 的 `limitations` 字段同时给了纪律性提醒（值得注意的设计——工具会主动告诉你结论的边界）：
> "Rows reproduce the dynamic symbol table; they do not establish that a symbol is reachable, safe to call or loaded at runtime."

即：符号表存在 ≠ 运行时可达。逆向结论永远要区分「静态观察」与「运行时事实」。

## 第三步：decompile 入口 —— 入口 trampoline 定位

stripped 二进制没有 `main` 符号，但**入口点（_start）永远存在**：

```bash
rea decompile /usr/bin/vdir --json > /tmp/vdir_decomp.json
# normalized_result：
```

```c
void processEntry entry(undefined8 param_1, undefined8 param_2)
{
  undefined1 auStack_8 [8];
  __libc_start_main(FUN_00104890, param_2, &stack0x00000008,
                    0, 0, param_1, auStack_8);
  do { } while( true );   // _start 不返回
}
```

**解读**：`__libc_start_main` 的第一个参数 `FUN_00104890` 就是 main 函数地址。这是 stripped ELF 逆向的标准定位手法——不需要符号，C 运行时启动协议（ABI 约定）本身就泄露了 main 的位置。

## 第四步：decompile main —— 拿到核心逻辑伪代码

```bash
rea decompile /usr/bin/vdir --procedure FUN_00104890 --json > /tmp/vdir_func2.json
```

实测伪代码节选（完整 24,647 字符）：

```c
undefined4 FUN_00104890(uint param_1, undefined8 *param_2)
{
  ...
  FUN_001135f0(*param_2);        // 初始化（实为 bindtextdomain 等内联）
  setlocale(6, "");              // LC_ALL 本地化
  DAT_001285f8 = 2;
  FUN_0011c070(FUN_0010dd80);    // 注册核心回调（ls 的排序/格式化引擎）
  ...
  iVar6 = isatty(1);             // ★ 判断 stdout 是否终端
  if (iVar6 == 0) {
    DAT_00129718 = 1;            // 非终端 → 关闭彩色输出
  } else {
    DAT_00129718 = 2;            // 终端 → 开启彩色
    FUN_00114f30(0, 3);
  }
```

**验证成功率**：这段伪代码与 coreutils ls 源码的已知行为完全吻合（`isatty(1)` 控制 `--color=auto` 行为是 ls/vdir 的标志性逻辑）。**无符号 ≠ 无从下手**——反编译伪代码的可读性足以支撑行为级结论。

## 第五步：function 深挖单点 —— 带证据的函数级分析

对重点函数用 `function` 命令（比 decompile 多返回调用关系与数据类型证据）：

```bash
rea function /usr/bin/vdir --procedure FUN_00104890 --json
```

`analysis_profile`（provider/parameters/digest）确保这个函数分析结果可以与之后任何一次分析做 `rea compare`——**增量逆向的基础设施**：今天分析到一半，明天换个会话可以无损续上。

## 常见坑

1. **地址基址混淆**：decompile 输出里的 `FUN_00104890` 含 image_base（0x100000），直接拿 `104890` 当 address 传给 `--address` 会失败。用 `--procedure` 按名字引用最稳。
2. **Ghidra 分析未完成前不返回部分结果**：REA 设计上拒绝在 auto-analysis 完成前服务请求（见 limitations），大文件首次分析耐心等待即可，不要反复重试。
3. **会话是临时工程**：每次 Ghidra 会话的项目数据库是 ephemeral（用完即删），只有 Evidence JSON 是持久产物——**保存证据文件才是保存分析结果**。

## 场景迁移

这套「inspect → exports → 入口定位 → main 反编译 → function 深挖」五步法直接适用于：竞品工具程序、来路不明的二进制安全审计、自研产品无源码存档的旧版本分析（见报告第六章竞品协议逆向）。
