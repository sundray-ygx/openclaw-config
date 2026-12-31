# IPD Feature 追溯

读取项目根目录下的：

```text
.cospowers/stage-config.json
```

解析根级 `feature` 字段。该字段为非空字符串或数值 ID 时，在 Commit Message 底部写入：

```text
IPD-Feature: <feature>
```

`feature` 不存在、为空或不是字符串/数值时不添加 trailer。不得读取其他追溯文件、搜索 IPD 节点或推断 Feature ID。
