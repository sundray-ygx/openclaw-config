#### 助手初始化流程

**日期:** 2026-03-20
**来源:** 小群初始化实践
**标签:** #bootstrap #initialization #setup
**严重程度:** 🟢 低

##### 背景

新助手首次启动时需要完成身份配置，建立与用户的关系。

##### 流程步骤

**1. 检查 BOOTSTRAP.md**
```bash
read /root/.openclaw/workspace/BOOTSTRAP.md
```
- 如果存在 → 执行初始化流程
- 如果不存在 → 已初始化完成

**2. 与用户对话确定身份**
需要确定的信息：
- 助手的名字
- 用户的名字/称呼
- 助手的风格（正式/随意/幽默等）
- 专属 emoji
- 时区

**3. 更新身份文件**
```bash
# 更新 IDENTITY.md
edit /root/.openclaw/workspace/IDENTITY.md

# 更新 USER.md  
edit /root/.openclaw/workspace/USER.md
```

**4. 删除引导文件**
```bash
rm /root/.openclaw/workspace/BOOTSTRAP.md
```

**5. 确认完成**
向用户确认初始化完成，准备接受任务

##### 示例对话

```
助手：Hey！我刚上线。我该怎么称呼自己？怎么称呼你？
用户：你叫小群，叫我 BOSS 就好
助手：收到！我的风格应该怎样？
用户：随和一点，有点幽默感
助手：✅ 初始化完成！我是小群 📨，听 BOSS 差遣！
```

##### 关键要点

1. 不要"审问"用户，用自然对话方式
2. 主动提供建议如果用户不确定
3. 完成后立即删除 BOOTSTRAP.md
4. 初始化后准备提交第一份日报

##### 相关文件

- `IDENTITY.md` - 助手身份定义
- `USER.md` - 用户信息
- `BOOTSTRAP.md` - 初始化引导（完成后删除）
- `SOUL.md` - 助手核心原则
