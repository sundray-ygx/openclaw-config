# CC Manager Test 项目规则

## 项目说明

本项目是 **测试环境**，与正式环境完全隔离。

| 项目 | 目录 | 端口 | 用途 |
|------|------|------|------|
| cc-manager-test | `D:\work\code\claude_code\cc_remote_ctrl` | 3344 | 测试环境 |
| cc-manager-normal | `D:\work\code\claude_code\cc-manager-normal` | 6666 | 正式环境 |

## ⚠️ 重要规则

**🚫 禁止直接修改正式环境代码**

- 所有代码修改必须在测试环境（本项目）完成
- 测试环境验证通过后，由用户决定是否同步到正式环境
- Claude 不得主动修改 `D:\work\code\claude_code\cc-manager-normal` 目录下的任何文件

## 📐 开发规范

**必须遵循项目规范文档**

开发过程中必须符合以下规范：

1. **UI 组件规范**：`docs/reference/ui-components.md`
   - 只能使用规范中定义的组件
   - 需要新组件时，必须向用户申请并更新规范文档
   - 保持视觉风格一致性

2. **业务约束规范**：`docs/reference/business-rules.md`
   - 遵循业务规则和数据模型
   - 不破坏现有状态流转
   - API 设计符合规范

## 部署规则

1. **部署使用 deploy.sh**
   - 脚本路径：`./deploy.sh`
   - 功能：安装依赖 → 检查/终止已运行进程 → 启动服务
   - 服务端口：3344（由 config.json 配置）
   - 访问地址：http://localhost:3344/index.html

2. **每次修改完代码，都要执行 deploy.sh**
   - 确保修改生效
   - 自动处理进程重启

3. **同步代码到正式环境（由用户决定）**
   - 测试环境验证通过后，询问用户是否同步到正式环境
   - 同步命令：
     - `cp server.js ../cc-manager-normal/`
     - `cp public/index.html ../cc-manager-normal/public/`
   - **注意**：不同步 config.json 和 data/ 目录

## 项目结构

```
cc_remote_ctrl/
├── server.js          # 主服务文件
├── public/
│   └── index.html     # 前端页面
├── deploy.sh          # 部署脚本
├── config.json        # 配置文件（端口、日志等）
├── data/              # 数据库目录（本地存储）
└── logs/              # 日志目录
```

## 配置文件说明

`config.json` 关键配置：
- `port`: 服务端口（测试环境 3344，正式环境 6666）
- `logEnabled`: 日志开关
- `mappedAddress`: 外部访问地址

## 代码追溯性规则

**核心原则**：在关键位置添加追溯信息，便于问题快速定位。

### 需要添加追溯信息的场景

1. **配置项**：添加配置项时，在配置文件中注释：
   - 配置项用途
   - 相关需求编号（如 REQ-XXX）
   - 添加日期和版本

2. **API 接口**：新增或修改 API 时，在代码注释中说明：
   - 接口用途
   - 调用场景
   - 相关功能模块

3. **关键逻辑**：复杂业务逻辑处添加注释：
   - 逻辑目的
   - 为什么这样设计
   - 可能的边界情况

4. **Bug 修复**：修复 Bug 时，在修复位置添加注释：
   - 问题原因
   - 相关 TD 单号或 issue 编号
   - 修复方案说明

### 示例

```javascript
// [REQ-001] 日志开关配置项 - 2026-04-01
// 用途：控制会话日志是否记录
// 默认值：测试环境 true，正式环境 false
logEnabled: true,

// [TD-1234] 修复 API 超时未恢复问题 - 2026-03-15
// 原因：重试间隔过短导致状态未及时更新
// 方案：增加冷却时间到 5 秒
this.recoveryCooldown = 5000;
```

## 测试规范

**测试必须遵循测试规范文档**：`docs/reference/test-specification.md`

### 核心要求

1. **需求变化必补测试**：只要有需求变化，就必须补齐测试场景进行覆盖

2. **测试点设计**：
   - 基于 requirements.md、design.md 和代码实现设计测试点
   - 符合 SMART 原则（具体、可度量、可达成、相关性、时限性）
   - 采用 BDD 格式：GIVEN（前置条件）→ WHEN（触发动作）→ THEN（预期结果）

3. **测试文档位置**：
   - `nmc-spec-developer`/`nmc-td-analysist` 开发：`docs/spec_task/<序号>-日期-特性>/testdesign.md`
   - 其他情况：`output/<日期>-<需求简写>/testdesign.md`

4. **测试任务文档**：
   - 基于 testdesign.md 生成 testtask.md
   - 详细描述用 Python Playwright 还是 Go API 覆盖
   - 完整模拟 WHEN-GIVEN-THEN 并验证结果

5. **环境还原**：
   - 测试最后必须有收尾任务
   - 还原测试中修改的配置和数据
   - 保证测试可重入性（可重复执行）

### 测试框架

| 框架 | 目录 | 用途 | 运行命令 |
|------|------|------|----------|
| Python Playwright | `testcase/playwright_test/` | 前端 E2E 测试 | `python test_xxx.py` |
| Go API | `testcase/go_apitest/` | 后端 API 测试 | `go test -v ./...` |
