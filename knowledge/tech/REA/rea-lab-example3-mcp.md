# REA 实战实例 3：接入 Claude Code（MCP）—— 逆向从人工到 Agent 自动化

> 环境：Synology NAS，REA 6.8.0，Claude Code CLI（GLM-4.6 后端）
> 日期：2026-11-09。全部实跑真实记录。

## 为什么这是"工程化落地"的终态

前两个实例是**人驱动 REA**：人敲命令、人读 JSON、人做下一步决策。实例 3 把决策权交给 Agent：

```
人工模式：  你 → rea 命令 → 读输出 → 想下一步 → 再敲命令
Agent模式： 你说目标 → Agent 自主选工具 → 自主解读 → 自主迭代 → 给你结论
```

REA 的 177 个命令对人类是负担（记不住），对 Agent 恰好是富工具箱——但 177 个全暴露给 Agent 会撑爆上下文。REA 的解法（研究报告第三章的"三层上下文预算"）在 MCP 模式下自动生效：**默认只暴露 4 个热工具，按任务动态扩容**。

## 第一步：MCP 服务健康自检

```bash
rea mcp doctor
```

实测输出：
```
healthy: true
adapter: production-stdio
server:
  name: rea
  version: 6.8.0
  protocol_version: 2025-11-25
inventory:
  tools:
    expected: 229
    observed: 229
    missing: []
    duplicates: []
  prompts:
    expected: 6
```

注意 inventory 是 **229 个工具**（CLI 命令 177 个 + 变体/prompt 端点）——这就是为什么需要上下文预算机制。

## 第二步：一条命令注册进 Claude Code

```bash
rea mcp add --agent claude-code
# ✓ Registered rea as MCP server
#   Agents: Claude Code
```

验证：

```bash
claude mcp list
# rea: npx -y rea-agents@6.8.0 mcp - ✔ Connected
```

注册的本质：Claude Code 配置里多了一个 stdio MCP server，启动时拉起 `rea mcp` 子进程，工具以 `mcp__rea__<tool>` 命名空间注入。

**坑提示**：`rea mcp add` 默认注册的命令是 `npx -y rea-agents@6.8.0 mcp`——NAS 上已全局安装则直接可用；离线环境需改用本地路径（`--command` 参数覆盖）。

## 第三步：实弹验证 —— 自然语言任务实测

给 Claude Code 的完整提示只有一句：

> "Use rea MCP tools only for inspection (no decompile): 1) run mcp__rea__inspect_go_binary on /usr/local/bin/containerd 2) summarize in <=5 lines Chinese: compiler version, main module deps."

Agent 实际做了什么（从回复回推）：

1. **自主处理软链**：发现 `/usr/local/bin/containerd` 是符号链接，自己 `readlink -f` 解析到 `/volume1/@appstore/ContainerManager/usr/bin/containerd`（这个坑我们人工踩过——REA 严格拒绝软链，Agent 自己绕过去了）
2. **调用 `mcp__rea__inspect_go_binary`**：拿到构建元数据 + sha256 `275c11b1…`
3. **自主续接第二工具**：调用 `mcp__rea__inspect_analysis_view` 分页拉全 120 个依赖（它知道 inspect 只给概要，view 拿明细）
4. **遵守约束**：我要求"不做 decompile"，它全程没碰反编译
5. **产出带证据链的结论**：

> 1. 编译器版本：**go1.20.4**（ELF x86_64，文件 55,427,656 字节）
> 2. 主模块：github.com/containerd/containerd (devel)
> 3. 依赖共 **120 个**，无 replace 项（unparsed_lines=0）
> 4. 核心依赖：OCI 生态（runc v1.1.5、image-spec v1.1.0-rc2）、grpc v1.53.0、otel v1.14.0
> 5. 另含 Kubernetes 组件（k8s.io/api v0.26.2）、Prometheus client v1.14.0
> *局限：以上为内嵌构建元数据的观察结果，不证明运行时行为。*

最后一句"局限"声明是 REA 的 Evidence 机制透过 Agent 透传的——**工具的诚实性约束了 Agent 的结论边界**，这是纯 LLM 分析做不到的。

## 第四步：权限与安全配置

Claude Code 侧最小授权（项目 `.claude/settings.local.json`）：

```json
{ "permissions": { "allow": ["mcp__rea__*"] } }
```

REA 侧的设计保障：
- **只读优先**：绝大多数 inspect/decompile 命令零副作用（临时 Ghidra 工程、用后即删）
- **危险动作显式化**：`install-adb-package` 等少数写操作需要显式参数
- **证据可审计**：Agent 的每个结论可回溯到 evidence_id → 输入文件 sha256

## 成本与适用边界

| 维度 | 实测观察 |
|---|---|
| 工具调用延迟 | inspect 类秒级；decompile 首次含 Ghidra 分析，小文件 ~30s，大文件分钟级 |
| 上下文消耗 | 默认 4 热工具；扩展工具按需加载（`--filter-output` 可再裁剪） |
| 适用 | 安全审计、依赖体检（供应链）、竞品软件分析、固件预检 |
| 不适用 | 需要百万行级全量反编译汇总的任务（上下文装不下，应人工分批） |

## 场景迁移：与 Hermes 的对接路径

本 NAS 的 Hermes Agent 同样支持 MCP（native-mcp client）。对接方式与 Claude Code 同构：在 Hermes config.yaml 注册 `rea mcp` 为 stdio server，Agent 会话即可获得同样的 `mcp__rea__*` 工具族。潜在日常场景：

- cron 定时对 NAS 上新装套件做 Go/Rust 依赖体检（供应链监控）
- 飞书推送「二进制体检周报」
- 竞品样本投喂 → 自动出分析卡（见报告第六章）
