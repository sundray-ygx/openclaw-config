# ECS → NAS WebDAV 同步失败修复指令

> 生成：2026-09-10，NAS 侧 Hermes（小群）诊断后的 ECS 侧执行指令
> 现象：ECS 同步脚本报 `WebDAV 服务不可达 (HTTP 000)`，目标 `http://47.119.177.194:5005`

---

## 一、NAS 侧已验证事实（无需重复检查）

| 检查项 | 结果 |
|--------|------|
| NAS WebDAV 套件 (5005/5006) | ✅ running，httpd 监听中 |
| frpc（NAS 侧，`/volume1/Frp/frpc.toml`） | ✅ 运行中，`[webdav-http]` 隧道：local 5005 → remote 5005 |
| ECS 安全组 5005 | ✅ 放行 |
| **从外部公网访问 `47.119.177.194:5005`** | ✅ PROPFIND 返回 **401**（WebDAV 正常认证质询） |

结论：**frps、隧道、安全组、NAS WebDAV 全部正常**。故障只出现在「ECS 内部 → 自身公网 IP」这个路径上。

## 二、根因假设（按可能性排序）

1. **阿里云 hairpin NAT 限制（最可能）**：ECS 公网 IP 是 NAT 映射不绑网卡，ECS 内部访问自己的公网 IP 会被网关丢弃 → curl 无法建连 → HTTP 000。frps 监听 ECS 本机 0.0.0.0:5005，改用 `127.0.0.1:5005` 可走同一隧道。
2. **http_proxy 环境变量劫持 curl**（次要）：ECS 上若配置了代理，curl 走代理失败同样报 000。

## 三、执行步骤（OpenClaw 在 ECS 上执行）

### 步骤 1：诊断（区分根因）

```bash
# 1a. 回环地址测试（预期：返回 401，HTTP 码任意非 000 即为通）
curl -s -o /dev/null -w "loopback: %{http_code}\n" --connect-timeout 5 \
  -X PROPFIND -H "Depth: 0" -u "用户名:密码" http://127.0.0.1:5005/

# 1b. 公网 IP 绕过代理测试
curl -s -o /dev/null -w "public-noproxy: %{http_code}\n" --connect-timeout 5 --noproxy '*' \
  -X PROPFIND -H "Depth: 0" -u "用户名:密码" http://47.119.177.194:5005/

# 1c. 公网 IP 默认方式（复现原始故障）
curl -s -o /dev/null -w "public-default: %{http_code}\n" --connect-timeout 5 \
  -X PROPFIND -H "Depth: 0" -u "用户名:密码" http://47.119.177.194:5005/

# 1d. 检查代理环境变量
env | grep -i proxy
```

> 凭据用同步脚本里现有的 WebDAV 用户名密码（grep 脚本配置可得）。

### 步骤 2：按结果修复

| 结果组合 | 根因 | 修复动作 |
|----------|------|----------|
| 1a=401/207，1b=000 | **hairpin NAT** | 修改同步脚本：WebDAV 地址 `http://47.119.177.194:5005` → `http://127.0.0.1:5005` |
| 1a=401，1b=401，1c=000 | **代理劫持** | 脚本 curl 加 `--noproxy '*'`，或设 `export NO_PROXY=47.119.177.194,127.0.0.1` |
| 1a=000 | 隧道/服务异常 | 停止，回报结果给 Boss，不要自行改动 |

脚本定位方法：`grep -rl "5005" /root/.openclaw/ 2>/dev/null; grep -rl "47.119.177.194" /root/.openclaw/ /opt 2>/dev/null`

### 步骤 3：验证

```bash
# 重新触发同步（用脚本原有入口），确认退出码 0 且无 "HTTP 000" 报错
```

## 四、回报格式

执行完成后按此格式回报给 Boss（转给 NAS 侧小群归档）：

```
[ECS WebDAV修复]
- 诊断结果: 1a=XXX 1b=XXX 1c=XXX, proxy_env=有/无
- 根因: hairpin / proxy / 其他
- 修改文件: <脚本绝对路径>
- 修改内容: <diff 摘要>
- 验证: 同步重跑 成功/失败, 退出码=X
```
