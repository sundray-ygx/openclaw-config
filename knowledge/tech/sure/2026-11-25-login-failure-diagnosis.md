# Sure 理财应用登录故障根因诊断报告（2026-11-25）

## 故障现象
注册后无法登录（422），修复登录后 dashboard/settings-profile/transactions 页 500，仅 /accounts 正常。

## 根因链（三层叠加缺陷，同一注册入口）
1. **users.email 存了明文**（应为密文）→ `find_by(email:)` 永不命中 → 登录恒 422 "invalid credentials"。
2. **password_digest 不匹配** → 即使命中也无法 authenticate。
3. **users.first_name='guoxian'、last_name='yan' 也是明文** → 登录后任何渲染 `Current.user.first_name` 的页面（dashboard:5、profiles/show:19）走 ActiveRecord::Encryption 解密 → `JSON::ParserError: unexpected character: 'guoxian'` → 500。

### 为什么注册会写出明文？
该项目（Sure）将 email/first_name/last_name 声明为 ActiveRecord::Encryption 加密属性，但注册入口在某路径下绕过/丢失了加密写入（典型原因：encryption provider 配置在注册时未生效、或 raw SQL/直写路径），且**没有任何写入侧校验**——密文格式 `{"p":...}` vs 明文的差异静默通过，故障延迟到登录/渲染时才爆。这是确定性 bug，不是环境问题。

## 修复动作（均实测验证）
- email：`User.new.email=x; email_for_database` 生成密文 + raw SQL UPDATE（绕过 dirty 检查）→ find_by 命中 ✅
- password_digest：bcrypt cost=12 直写 + `authenticate_by` 验证 ✅
- first_name/last_name：同模式重写密文，回读 `FN=Yan LN=Guoxian` ✅
- 端到端：LOGIN=302，/ `/settings/profile` /accounts /transactions 全 200 ✅

## 成熟度评估：α/早期（不宜生产使用）
| 维度 | 评价 |
|---|---|
| 核心功能 | 能跑，但注册→登录这条最基础链路存在确定性 bug，说明发布前无端到端回归 |
| 数据完整性 | **致命项**：加密属性无写入侧格式校验，明文脏数据静默落库，错误延迟爆发且报错难懂（JSON::ParserError 与真因相距甚远）|
| 错误处理 | 500 页面无引导；解密失败无降级/自愈；日志栈冗长但根因线索弱 |
| 可观测性 | 日志/追踪（Skylight/PostHog）齐全但无健康检查告警 |
| 运维成本 | rails runner 冷启动 12s+、容器重启清 /tmp、多服务组合（web/worker/pg/redis），排障成本高 |
| 结论 | 架构现代（Rails 8 + AR Encryption），工程品味可以，但**加密数据完整性这类 silent-corruption bug 未被测试覆盖**，距「注册登录可用」的产品化标准仍有差距。自用尝鲜可，托管真实财务数据前需先加固：写入侧密文格式校验 + 注册路径 e2e 测试 + 解密失败降级页。 |

## 教训
排障时「只修报错字段」会漏同类字段：email 修好后 first_name/last_name 同样残留明文。加密列修复应**一次扫描该模型全部 encrypted 属性**。
