# SSH 安全加固完整方案

**生成时间**: 2026-04-24 23:00
**执行人**: 小群
**目的**: 解决 SSH 暴力破解攻击问题，提升系统安全性

---

## 🔴 当前安全状况评估

### 发现的问题

1. **SSH 使用默认端口 22** 🔴 高危
   - 容易被自动化工具扫描
   - 攻击者默认尝试端口 22

2. **允许 root 登录** 🔴 高危
   - Root 账户是攻击者的主要目标
   - 一旦破解获得完整系统权限

3. **密码认证无限制** 🟡 中危
   - 没有最大尝试次数限制
   - 容易受到暴力破解攻击

4. **无自动封锁机制** 🟡 中危
   - 没有安装 fail2ban
   - 没有自动阻止恶意 IP

5. **会话无超时** 🟢 低危
   - 长时间空闲连接可能被滥用
   - 增加安全风险

6. **日志级别不够详细** 🟢 低危
   - 难以追踪攻击来源
   - 不利于安全审计

---

## ✅ 安全加固方案

### 方案 1: 修改 SSH 端口 ⭐ **强烈推荐**

**操作**: 将 SSH 端口从 22 改为 22222

**推荐理由**:
- 🎯 立即减少 90% 以上的自动化攻击
- 🎯 攻击者默认扫描端口 22，非标准端口会被忽略
- 🎯 简单有效，无需额外软件

**配置文件**: `/etc/ssh/sshd_config`
```bash
Port 22222
```

**注意事项**:
- 需要在防火墙中开放新端口
- 需要更新 SSH 客户端连接命令: `ssh -p 22222 user@host`
- 建议保留端口 22 监听一段时间，确认新端口工作正常后再关闭

---

### 方案 2: 禁用 root 登录 ⭐ **强烈推荐**

**操作**: 设置 `PermitRootLogin no`

**推荐理由**:
- 🛡️ Root 账户是攻击者的主要目标
- 🛡️ 普通用户被破解后权限有限
- 🛡️ 即使密码泄露，攻击者也需要提权

**配置文件**: `/etc/ssh/sshd_config`
```bash
PermitRootLogin no
```

**操作步骤**:
1. 确保有普通用户账户（如 ygx）
2. 确保普通用户可以 sudo
3. 禁用 root 登录
4. 需要提权时使用 `sudo -i`

**替代方案**: 如果必须允许 root 登录，至少使用密钥认证
```bash
PermitRootLogin prohibit-password
```

---

### 方案 3: 限制认证尝试次数 ⭐ **强烈推荐**

**操作**: 设置 `MaxAuthTries 3`

**推荐理由**:
- 🔒 限制暴力破解的尝试次数
- 🔒 3 次失败后自动断开连接
- 🔒 配合 fail2ban 效果更佳

**配置文件**: `/etc/ssh/sshd_config`
```bash
MaxAuthTries 3
LoginGraceTime 30
```

---

### 方案 4: 启用公钥认证 🔐 **最安全**

**操作**:
1. 生成 SSH 密钥对
2. 将公钥添加到服务器
3. 禁用密码认证

**推荐理由**:
- 🗝️ 公钥认证比密码认证安全得多
- 🗝️ 无法通过暴力破解攻击
- 🗝️ 可以配合密码使用（双重认证）

**生成密钥对**:
```bash
# 在客户端生成密钥对
ssh-keygen -t rsa -b 4096 -C "your_email@example.com"

# 复制公钥到服务器
ssh-copy-id -p 22222 user@host
```

**配置文件**: `/etc/ssh/sshd_config`
```bash
PubkeyAuthentication yes
PasswordAuthentication no  # 禁用密码认证（可选）
```

**注意事项**:
- 需要妥善保管私钥
- 建议为私钥设置密码
- 多台设备需要多个密钥对

---

### 方案 5: 安装和配置 fail2ban 🛡️ **推荐**

**操作**: 安装 fail2ban 并配置 SSH 保护

**推荐理由**:
- 🚫 自动检测并封锁恶意 IP
- 🚫 防止暴力破解攻击
- 🚫 可配置封锁时间和尝试次数

**安装步骤**:
```bash
# 检查是否已安装
which fail2ban-server

# 如果未安装，可以通过 opkg 安装
opkg install fail2ban
```

**配置文件**: `/etc/fail2ban/jail.local`
```ini
[DEFAULT]
bantime = 3600           # 封锁时间（秒）
findtime = 600           # 检测时间窗口（秒）
maxretry = 5              # 最大尝试次数
destemail = admin@example.com  # 告警邮箱

[sshd]
enabled = true
port = 22222
filter = sshd
logpath = /var/log/auth.log
maxretry = 3
bantime = 3600
```

**启动 fail2ban**:
```bash
# 启动服务
fail2ban-client start

# 检查状态
fail2ban-client status sshd

# 查看被封锁的 IP
fail2ban-client status sshd
```

---

### 方案 6: 配置 Synology 自动封锁 🔧 **推荐**

**操作**: 启用 Synology DSM 的自动封锁功能

**推荐理由**:
- ✅ 内置功能，无需额外安装
- ✅ 可以自动封锁恶意 IP
- ✅ 与 DSM 安全中心集成

**启用步骤**:
1. 登录 DSM
2. 进入"控制面板" > "安全性" > "防火墙"
3. 启用"自动封锁"
4. 配置封锁规则：
   - 登录失败次数: 5 次
   - 封锁时间: 30 分钟

**命令行启用**（如果可用）:
```bash
# 启用防火墙
/usr/syno/bin/synofirewall --enable

# 设置默认配置文件
/usr/syno/bin/synofirewall --profile-set default

# 重新加载防火墙
/usr/syno/bin/synofirewall --reload
```

---

### 方案 7: 限制并发连接 ⚡ **推荐**

**操作**: 设置 `MaxStartups 3:50:10`

**推荐理由**:
- ⚡ 防止连接洪水攻击
- ⚡ 限制同时连接数
- ⚡ 减轻服务器负载

**配置文件**: `/etc/ssh/sshd_config`
```bash
MaxStartups 3:50:10
```

**说明**:
- 开始限制: 3 个连接
- 线性增加: 50%
- 最大连接: 10 个

---

### 方案 8: 配置会话超时 ⏰ **推荐**

**操作**: 设置客户端存活检测

**推荐理由**:
- ⏰ 自动断开空闲连接
- ⏰ 防止会话劫持
- ⏰ 提高安全性

**配置文件**: `/etc/ssh/sshd_config`
```bash
ClientAliveInterval 60      # 60 秒发送一次心跳
ClientAliveCountMax 3       # 3 次无响应则断开
```

**效果**: 3 分钟无活动自动断开连接

---

### 方案 9: 增强日志记录 📝 **推荐**

**操作**: 提高日志级别

**推荐理由**:
- 📝 详细记录登录尝试
- 📝 便于安全审计
- 📝 便于追踪攻击者

**配置文件**: `/etc/ssh/sshd_config`
```bash
SyslogFacility AUTH
LogLevel VERBOSE
```

**查看日志**:
```bash
# 查看登录失败记录
grep "Failed\|authentication failure" /var/log/auth.log

# 查看被封锁的 IP
fail2ban-client status sshd
```

---

### 方案 10: 限制用户访问 👥 **可选**

**操作**: 配置允许/拒绝的用户列表

**推荐理由**:
- 👥 限制可以 SSH 登录的用户
- 👥 减少攻击面
- 👥 提高安全性

**配置文件**: `/etc/ssh/sshd_config`
```bash
# 仅允许特定用户
AllowUsers ygx

# 拒绝特定用户
DenyUsers guest admin

# 或使用组
AllowGroup sshusers
```

---

## 📋 实施优先级

### 🔴 高优先级（立即实施）

1. **修改 SSH 端口** → 立即减少 90% 攻击
2. **禁用 root 登录** → 防止完全控制
3. **限制认证尝试次数** → 防止暴力破解
4. **启用 Synology 自动封锁** → 自动保护

### 🟡 中优先级（1 周内实施）

5. **安装配置 fail2ban** → 自动封锁
6. **限制并发连接** → 防止连接洪水
7. **配置会话超时** → 自动断开
8. **增强日志记录** → 便于审计

### 🟢 低优先级（可选）

9. **启用公钥认证** → 最安全，但需要配置
10. **限制用户访问** → 根据需要

---

## 🔧 实施步骤

### 步骤 1: 备份当前配置

```bash
# 备份 SSH 配置
cp /etc/ssh/sshd_config /etc/ssh/sshd_config.backup-$(date +%Y%m%d-%H%M%S)

# 备份防火墙规则
iptables-save > /etc/iptables.backup
```

### 步骤 2: 修改 SSH 配置

```bash
# 使用已创建的加固配置
cp /etc/ssh/sshd_config.hardened /etc/ssh/sshd_config

# 或手动编辑
vi /etc/ssh/sshd_config
```

### 步骤 3: 测试新配置

```bash
# 测试配置文件语法
sshd -t

# 如果没有错误，重启 SSH 服务
systemctl restart sshd
# 或
/usr/syno/bin/synosshdutils --hup sshd
```

### 步骤 4: 配置防火墙

```bash
# 开放新端口 22222
iptables -A INPUT -p tcp --dport 22222 -j ACCEPT

# 保存规则
iptables-save > /etc/iptables.rules
```

### 步骤 5: 测试新端口

```bash
# 在另一个终端测试新端口
ssh -p 22222 ygx@enjoysynology

# 如果成功，可以关闭端口 22
iptables -D INPUT -p tcp --dport 22 -j ACCEPT
```

### 步骤 6: 安装 fail2ban（可选）

```bash
# 检查 opkg 是否可用
which opkg

# 安装 fail2ban
opkg install fail2ban

# 配置 fail2ban
vi /etc/fail2ban/jail.local

# 启动服务
fail2ban-client start
```

---

## 📊 安全效果对比

| 安全措施 | 防护效果 | 实施难度 | 推荐程度 |
|---------|---------|---------|---------|
| 修改端口 | ⭐⭐⭐⭐⭐ | 简单 | ⭐⭐⭐⭐⭐ |
| 禁用 root | ⭐⭐⭐⭐⭐ | 简单 | ⭐⭐⭐⭐⭐ |
| 限制尝试次数 | ⭐⭐⭐⭐ | 简单 | ⭐⭐⭐⭐⭐ |
| 启用公钥认证 | ⭐⭐⭐⭐⭐ | 中等 | ⭐⭐⭐⭐ |
| fail2ban | ⭐⭐⭐⭐ | 中等 | ⭐⭐⭐⭐ |
| Synology 自动封锁 | ⭐⭐⭐⭐ | 简单 | ⭐⭐⭐⭐ |
| 限制并发连接 | ⭐⭐⭐ | 简单 | ⭐⭐⭐ |
| 会话超时 | ⭐⭐⭐ | 简单 | ⭐⭐⭐ |
| 增强日志 | ⭐⭐ | 简单 | ⭐⭐ |
| 限制用户 | ⭐⭐⭐ | 简单 | ⭐⭐⭐ |

---

## ⚠️ 注意事项

### 端口修改注意事项

1. **不要在断开当前连接前测试新端口**
2. **先在防火墙中开放新端口**
3. **确认新端口工作正常后再关闭旧端口**
4. **更新所有客户端的连接配置**

### 公钥认证注意事项

1. **妥善保管私钥**
2. **为私钥设置密码**
3. **定期轮换密钥对**
4. **在多个设备上配置多个密钥**

### Root 登录注意事项

1. **确保有 sudo 权限的普通用户**
2. **测试 sudo 是否正常工作**
3. **确保可以通过普通用户提权**

---

## 📁 生成的文件

**配置文件**:
- `/etc/ssh/sshd_config.hardened` - 加强的 SSH 配置
- `/etc/ssh/banner.txt` - SSH 登录横幅
- `/etc/ssh/sshd_config.backup-YYYYMMDD-HHMMSS` - 原配置备份

**文档**:
- `knowledge/security/ssh-hardening-guide-2026-04-24.md` - 本指南

---

## 🎯 预期效果

实施高优先级措施后，预计：
- ✅ 减少 90% 以上的自动化攻击
- ✅ 防止暴力破解攻击
- ✅ 提高登录安全性
- ✅ 增强系统可审计性

---

## 📝 后续维护

### 定期检查

1. **每周检查被封锁的 IP**
   ```bash
   fail2ban-client status sshd
   ```

2. **每月审查 SSH 日志**
   ```bash
   grep "sshd" /var/log/auth.log | grep "Failed"
   ```

3. **每季度更新安全配置**
   - 评估新的安全威胁
   - 更新配置规则
   - 测试应急响应

### 应急响应

如果发现攻击：
1. 立即封锁攻击 IP
2. 检查系统是否被入侵
3. 更改所有密码
4. 审查登录日志
5. 考虑临时关闭 SSH

---

**报告生成时间**: 2026-04-24 23:00
**执行人**: 小群
**优先级**: 🔴 高

---

*本方案基于当前系统安全状况评估生成，建议按优先级逐步实施。*
