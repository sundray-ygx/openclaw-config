# 千流 CI 配置说明

## 配置文件

配置文件路径（按操作系统）：

| 操作系统 | 路径 |
|---------|------|
| Windows | `C:\Users\<用户名>\.qianliu\config.json` |
| macOS | `~/.qianliu/config.json` |
| Linux | `~/.qianliu/config.json` |

## 配置文件内容

```json
{
  "ipd": {
    "token": "your-ipd-token"
  }
}
```

## 如何获取 Token

1. 打开 [ipd.sangfor.com](http://ipd.sangfor.com)
2. 右上角个人头像 → 复制用户 token

详细图文说明：[千流平台token认证获取入口指南](https://wiki.sangfor.com/x/oIFYDw)