# 闭环启动确认

## 核心原则

**配置完整则零交互直接执行**。auto-test-claw 期望所有字段已在 `.cospowers/rules/6-tdd-loop/auto-test/config.yaml` 的 `claw:` 段中填写完成，运行时不与用户交互确认。

## 取值规则

每个字段按以下顺序取值：

1. `config.yaml.claw.<field>` 非空 → 使用配置值（忽略命令行同名参数）
2. `config.yaml.claw.<field>` 为空 → 使用命令行 `--<field>` 参数
3. 两者皆空 → 报错终止，提示用户在 `config.yaml` 中补齐

## 配置完整性检查（替代交互确认）

启动前对必填字段做完整性检查：

```bash
# 伪代码：检查必填字段
required_fields = [
  "claw.product",
  "claw.branch",
  "claw.env.ip",
  "claw.env.username",
  "claw.env.password",
  "claw.env.env_version",
  "claw.cases.ids",
]

missing = [f for f in required_fields if config_value(f) is empty and cli_value(f) is empty]

if missing:
  # 报错终止，不交互
  print("配置缺失，请在 .cospowers/rules/6-tdd-loop/auto-test/config.yaml 的 claw: 段中补齐以下字段：")
  for f in missing:
    print(f"  - {f}")
  print("或通过命令行参数传入：")
  print("  --product / --branch / --env-ip / --env-username / --env-password / --env-version / --case-ids")
  exit(1)
```

## 可选的信息展示（不阻塞执行）

配置完整且校验通过后，可向用户**展示一次**最终合并值（不等待确认，不阻塞执行）：

```
claw 路径启动信息（来自 config.yaml + 命令行补齐）：

1. 产品名：{claw.product}
2. 产品仓分支：{claw.branch}
3. workspace 根目录：{claw.workspace_root 或 "自动探测"}
4. 测试环境 IP：{claw.env.ip}
5. 页面登录端口：{claw.env.port}
6. 产品版本号：{claw.env.env_version}
7. 用例 ID/路径：{claw.cases.ids}
8. 最大重试轮数：{strategy.max_rounds}

如需修改，请编辑 .cospowers/rules/6-tdd-loop/auto-test/config.yaml 后重新运行。
```

## 规则

- **不使用 `AskUserQuestion` 等待用户确认**：配置完整即直接执行
- **缺失字段报错终止**：列出缺失字段名和对应命令行参数名，提示用户补齐后重试
- **敏感信息（密码）不打印**：展示信息中只显示"已设置/未设置"
- **workspace_root 探测失败**：报错终止，提示用户在 `config.yaml` 中填写 `claw.workspace_root`
- **首次使用建议**：将所有字段写入 `config.yaml`，后续运行零交互
