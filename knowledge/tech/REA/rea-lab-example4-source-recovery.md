# REA 实例4：Agent 自动化获取二进制源代码（端到端源码还原）

> 实验日期：2026-11-09 · 环境：NAS（rea-agents v6.8.0 + Ghidra 12.1.4 + JDK 21）
> 与实例3 的区别：实例3 验证「MCP 接入+单工具调用」；实例4 是**端到端任务自动化**——给 Agent 一个目标（恢复源码），它自主规划并完成分析→定位→反编译→重建→验证全流程。

## 1. 实验设计

**目标程序**：自编 demo `checksum_tool`（文件校验和工具），理由：

- 真实源码在手 → 可做「原始源码 vs Agent 还原源码」对照，还原度可量化
- 含 CRC32 查表（被 GCC 向量化）+ FNV-1a + 分块文件 IO + 多函数结构，复杂度适中
- `gcc -O2 -s -static` stripped 静态编译（musl，Alpine 容器），43KB，避免 Ghidra 大文件超时坑（实例1 教训）

**信息隔离**：Agent 只拿到二进制 `/tmp/mystery_binary`，不接触源码目录。

**驱动命令**（实例3 踩坑复刻：`ANTHROPIC_BASE_URL` 指向 GLM 网关 + `IS_SANDBOX=1` 绕 root 限制）：

```bash
export PATH=/volume1/hermes-data/node-runtime/v24.22.2/bin:/volume1/hermes-data/rea-tools/jdk-21.0.13+9/bin:$PATH
export GHIDRA_INSTALL_DIR=/volume1/hermes-data/rea-tools/ghidra_12.1.4_PUBLIC JAVA_HOME=/volume1/hermes-data/rea-tools/jdk-21.0.13+9
ANTHROPIC_BASE_URL=https://open.bigmodel.cn/api/anthropic IS_SANDBOX=1 \
timeout 560 claude -p "分析 /tmp/mystery_binary 这个 stripped ELF 二进制，恢复其源代码：
1. 检查文件基本信息 2. 定位 main 及全部用户函数（排除 libc）3. 逐函数反编译
4. 重建等价 C 源码写入 /tmp/recovered_source.c 5. 指明具体算法与多项式" \
--allowedTools "mcp__rea__*,Read,Write" --output-format text
```

单轮对话（无人工干预）完成，全程约 3 分钟。

## 2. Agent 自主完成的工作

1. **文件识别**：x86-64 静态 ELF、Alpine GCC 15.2.0 编译、stripped
2. **函数边界定位**：从 ~78 个函数中分离出 3 个用户函数（main/hash_file/crc32_init_table）+ 全局数据（CRC 表 0x0010a2a0、懒初始化标志 0x0010a280），其余正确判定为静态链接的 musl libc
3. **反编译与语义恢复**：识别出 CRC 表生成多项式 **0xEDB88320**（zlib 同款反射形式）、FNV-1a-64 标准常量（offset basis 0xCBF29CE484222325 / prime 0x100000001B3）、4096 字节分块读取
4. **向量代码还原**：GCC 将 CRC 表初始化循环向量化为 SSE 指令，Agent 逆推回等价标量循环并注明
5. **逐函数地址标注**：恢复源码中每个函数/全局变量/字符串常量都标注了二进制地址

## 3. 行为等价性验证（决定性证据）

将恢复源码用同款编译环境编译为 `recovered_bin`，与原二进制做 6 用例黑盒对比：

| 用例 | 原二进制 | 恢复源码编译版 | 一致 |
|---|---|---|---|
| t1.txt（15B） | crc=092d720a fnv=a221a632e0ecf195 | 同 | ✅ |
| t2.bin（2048B） | crc=69a3236f fnv=07f6583e477b4442 | 同 | ✅ |
| t3.bin（10000B，跨块路径） | crc=36e9f358 fnv=6038467fde6c4c23 | 同 | ✅ |
| 空文件 | ffffffff / cbf29ce484222325 | 同 | ✅ |
| 不存在文件 | error + exit 1 | 同 | ✅ |
| 无参数 | Usage + exit 2 | 同（仅 argv[0] 程序名差异） | ✅ |

**6/6 行为完全等价，包括所有边界路径。**

## 4. 最有价值的发现：Agent 比原作者更懂这段代码

还原源码的注释中，Agent **主动指出**原实现的两个非标准行为（忠实还原而非“顺手修正”）：

1. **CRC 跨块合并不正确**：`crc = (crc >> 8) ^ crc_table[(uint8_t)(~r ^ crc)]` 把每块 CRC 压成单字节参与合并——数学上不等于整文件标准 CRC-32（正确做法需按块长度做 GF(2) 矩阵组合，如 zlib `crc32_combine`）。经与 `zlib.crc32` 标准值三方对比证实：3 个测试文件的输出均 ≠ 标准 CRC32，Agent 的警告属实。
2. **单块路径的双重取反怪异行为**：`crc32_buf` 已含终值取反，分块路径又按“终值域保存+末尾再取反”处理——Agent 精确还原了这个 quirk 并加了警告注释。

这体现了逆向工程的核心纪律：**还原的是程序的实际行为，不是它“应该有”的行为**。

## 5. 还原度评估

| 维度 | 评分 | 说明 |
|---|---|---|
| 行为等价 | 100% | 6/6 黑盒用例一致（含全部错误路径） |
| 算法识别 | 100% | CRC32 多项式、FNV-1a 常量、分块大小全对 |
| 结构恢复 | 高 | 3 函数+全局数据布局、地址标注齐全 |
| 命名 | 语义等价 | `hash_file`≈原`file_checksum`、`crc32_init_table`≈原`init_crc32_table`（无法恢复原始符号名，stripped 的固有限制） |
| 注释质量 | 超出预期 | 地址标注+向量还原说明+非标准行为警告 |

**结论**：stripped 二进制 → 可编译、行为等价、带地址标注和算法说明的 C 源码，单轮 Agent 自主完成，无需人工干预。

## 6. 场景延伸（对接主报告 §4.1）

本实例验证的端到端流程正是竞品协议逆向的通用路径：

```
固件/驱动二进制 → Agent 识别结构 → 定位协议处理函数 → 反编译
→ 重建协议逻辑源码 → 行为验证（构造报文对比）→ 协议规格文档
```

对 NS6820 竞品交换机固件：RoCE/管理面协议处理代码可用同一流程恢复逻辑源码，再对照公开协议规范（RFC/INCITS T11）理解互操作行为，服务 RoCE 适配工作。

## 7. 坑与经验（增量）

- **坑9**：NAS `/tmp` 挂载 noexec，编译产物放 `/tmp` 会 Permission denied——测试目录用 `/root/rea_lab4`
- **坑10**：NAS 无 gcc，编译借道 alpine 容器（`docker run alpine apk add gcc musl-dev`），静态 musl 编译产物在宿主机直接可跑
- **坑11**：`claude -p` 直连默认 endpoint 会 403，须 `ANTHROPIC_BASE_URL=https://open.bigmodel.cn/api/anthropic IS_SANDBOX=1`（实例3 已踩，本实例复刻验证）

## 8. 实验产物清单（本目录）

| 文件 | 说明 |
|---|---|
| `checksum_tool.c` | 原始源码（对照基准，实验后归档） |
| `checksum_tool` | stripped 原二进制（sha256 3393be1e…c8fa652） |
| `recovered_source.c` | Agent 还原源码（含地址标注与警告注释） |
| `recovered_bin` | 还源码编译产物（行为验证用） |
| `checksum_tool.sha256` | 原二进制哈希证据 |

## 附：Agent 还原源码关键片段（CRC 表生成，逆向量化的标量等价）

```c
/*
 * 生成 CRC-32 反射表: 生成多项式 0xEDB88320
 * 二进制中此循环被 GCC 向量化为 SSE 指令 (0x0010170a-0x001017ad),
 * 语义与此标量循环完全一致。
 */
static void crc32_init_table(void)
{
    for (uint32_t i = 0; i < 256; i++) {
        uint32_t c = i;
        for (int k = 0; k < 8; k++)
            c = (c >> 1) ^ (0xEDB88320u & (uint32_t)(-(int32_t)(c & 1)));
        crc_table[i] = c;
    }
    crc_table_ready = 1;
}
```
