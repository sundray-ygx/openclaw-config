# Mac Pro Hermes v1.0.0 → v1.1.1 升级事故与修复复盘报告

> 事件日期：2026-12-25 ~ 2026-12-26
> 受影响主机：ygxdeMacBook-Pro（macOS 15.8 Intel x86_64）
> 事故等级：TUI/CLI 不可用（网关影响待确认）
> 最终状态：**已修复**（hermes v1.1.1 TUI 可用）
> 修复档案目录：NAS `/volume2/hermes-data/knowledge/tech/hermes/mac-pro-hermes/`

---

## 一、背景

Mac Pro 上原装 hermes-agent v1.0.0，2026-12-25 执行升级到 v1.1.1。升级后 `hermes --tui` 启动即崩：

```
Traceback (most recent call last):
  File "<string>", line 132, in <module>
    from hermes_cli.main import main
  File "/Users/ygx/.hermes-versions/v1.0.0/hermes_cli/main.py", line 483, in <module>
    from hermes_cli.config import get_hermes_home
  File "/Users/ygx/.hermes-versions/v1.0.0/hermes_cli/config.py", line 30, in <module>
    import hermes_yaml as yaml
  File "/Users/ygx/.hermes-versions/v1.0.0/hermes_yaml.py", line 11, in <module>
    from ruamel.yaml import YAML
ModuleNotFoundError: No module named 'ruamel'
```

升级评估文档：`2026-12-25_221813-hermes-upgrade-webapp.md`（同目录）。

升级实际状态取证（关键认知）：
- `~/.hermes-versions/current` 软链指向 `v1.0.0` 目录，但该目录内 git 已就地升到 **v1.1.1**（tag 实锤）
- 即：**代码换了，依赖没跟上**——升级流程的 venv/依赖重装阶段失败，留下「代码 v1.1.1 + 依赖残缺」的半残态
- `hermes --version` 之前能跑是因为它在完整 import 链之前提前返回，假象

## 二、根因分析（五层叠加）

### 1. 运行时入口与依赖环境分离（最关键认知）
CLI 入口链：
```
shell alias: hermes → HERMES_HOME=~/.hermes-eval ~/.local/bin/hermes
~/.local/bin/hermes (wrapper) → exec $(readlink current)/.hermes/bin/hermes
.hermes/bin/hermes (launcher) → exec ~/.hermes-eval-v100/tools/python-3.14.9.../python3 -I -c '...'
```
该托管 python（hermes-eval-v100）site-packages 只有 pip，是**裸解释器**；依赖理论上由 `hermes_bootstrap` 机制接管。升级后 bootstrap 链断裂，裸 python 直接触碰 ruamel 缺失。

**修复中误判陷阱**：前期按 `.venv/` 目录修复（uv sync 装进 `v1.0.0/.venv/`），脚本内 `.venv/bin/hermes --version` 验证通过，但用户 shell 的 `hermes` 仍崩——因为 wrapper 走的是 launcher→托管 python 路径，根本不看 `.venv`。最终以 **B 路线兜底**：wrapper 改为直接 `exec .venv/bin/hermes`，绕过断裂的 bootstrap 链。

### 2. Intel Mac 无新轮子
上游 lock 里 `cryptography==50.0.2` 没有 Intel macOS（macosx x86_64）轮子。已在 pyproject 本地 override 固定 48.0.1（直接依赖 + `[tool.uv] override-dependencies` 两处）。

### 3. 清华镜像元数据缺失
4 个包（defusedxml / python-olm / unpaddedbase64 / pilk）在镜像里缺 publish time 元数据，uv sync 拒绝解析。绕过语法（一次一个 flag）：
```bash
uv sync --exclude-newer-package "defusedxml=false" \
  --exclude-newer-package "python-olm=false" \
  --exclude-newer-package "unpaddedbase64=false" \
  --exclude-newer-package "pilk=false"
```

### 4. android split 无兼容轮子
`sherpa-onnx-core==1.13.8` 等对 android 平台解析无轮子。需限定解析平台：`[tool.uv] environments = ["sys_platform == 'darwin' ..."]`。

### 5. environments 键形态三连坑（修复过程主战场）
- 上游 v1.1.1 的 `[tool.uv]` 段**原生**含 `environments = ["python_version >= '3.14'"]`（锁定 3.14-only 解析）
- 手动修复第一次插入 `environments = ["sys_platform == 'darwin'"]` → 同段同名键赋值两次 → TOML `Cannot overwrite a value`（line 687）
- 合并为数组两项 `["sys_platform == 'darwin'", "python_version >= '3.14'"]` → TOML 合法但 uv 拒绝：**environments 数组各项必须是互斥环境**，darwin 与 3.14+ 重叠
- 最终正确形态（单条件 and 合并）：
```toml
environments = ["sys_platform == 'darwin' and python_full_version >= '3.14'"]
```

## 三、修复过程（脚本 5 版迭代）

修复脚本 `fix_hermes_venv.sh`（NAS 侧生成→SFTP→Mac 执行）版本演进与教训：

| 版本 | 死因 | 教训 |
|---|---|---|
| v1（手动 heredoc） | 往已有原生 environments 键的段里再插一个 → TOML 重复键 | 修文件前先 grep 目标键是否已存在 |
| v2 | 「删除误加块」的字面量恰好匹配正确块，把好的删了 | 禁止整块删除式修复；只做保守插入/改写 |
| v3 | `set -e` + 体检 python exit 10 → RC 捕获前脚本被杀 | 预期内非零码要保护；**zsh 的 set -e 行为与 bash 不同** |
| v4 | 残留未用变量 `TARGET_ENV` 引号闭合破坏全文件解析 | 删无用代码 |
| v4.2 | 改标志文件分支（体检 python 正常退出 rc=0，写 /tmp flag，shell `[ -f ]` 判断，zsh/bash 双兼容）| 彻底绕开返回码捕获 |
| v4.3 | environments 终态改为单条件 and 形态（uv 互斥要求） | — |
| v4.4 | 补「parse OK 但 environments 非终态」分支漏写 flag 的 bug | 分支覆盖要穷举所有非终态路径 |

最终成功路径：体检（tomllib 解析+键形态+pin 断言）→ 手术（行级正则定位 [tool.uv] 段 → 重写 environments 为单条件形态，其余键/注释原样保留）→ 写后三断言（env 值/pin 在位/单段头）失败自动还原备份 → uv sync（清华镜像+4 豁免 flag）→ ruamel 导入验证 → --version 验证。

sync 结果：Resolved 283 packages，venv 内 hermes-agent 1.0.6→1.1.1 对齐。

## 四、遗留问题（移交 Mac 侧 agent 收尾）

1. **launcher/bootstrap 链断裂未修**：wrapper 目前是 EMERGENCY OVERRIDE（直接 exec `.venv/bin/hermes`，原文件备份为 `~/.local/bin/hermes.bak-*`）。正规方案应让 `hermes_bootstrap` + 托管 python 路径恢复自洽，或评估 v1.1.1 官方升级路径的预期环境形态。⚠️ 注意 launcher 内有 `hermes-update-pull`/closure repair 机制，修改 wrapper 前确认不会被自动覆盖。
2. **launchd 网关未验证**：`launchctl list | grep hermes`；如未运行按 `ai.hermes.gateway-1a116a85` 标签 kickstart（标签以实际输出为准）。launcher 注释称 gateway 直接走 `~/.hermes-src` 不经 wrapper——需单独确认该路径状态。
3. **uv sync 卸载了 56 个包**（含 lark-oapi 飞书 SDK、boto3、edge-tts、mcp 等）：不在当前环境依赖闭包内被 uv 对齐移除。需实测飞书/MCP 等功能是否受影响；受影响则补装或评估 lock 的 extras。
4. **hermes doctor** 未跑：建议全面体检一次。
5. **B 档正规升级**：以上兜底修复不等于正规升级完成，建议按官方并行目录升级流程重做一次（v1.0.0 目录名与实际版本 v1.1.1 的错位也一并理顺）。

## 五、环境指纹（复现用）

- macOS 15.8 Intel x86_64；uv 0.12.15；系统 python 3.9.6（仅脚本用）；venv python 3.14.9
- pyproject 本地 override：cryptography==48.0.1（注释注明 Intel Mac 无 50.x 轮子）
- uv sync 有效命令见上；UV_DEFAULT_INDEX=清华镜像
- 修复脚本终版：NAS `/volume2/hermes-data/knowledge/tech/hermes/mac-pro-hermes/fix_hermes_venv.sh`（v4.4）
