# cospowers 规范与模板目录

> **版本：** 2026-05-18 | 来源：cospowers v0.1.7

---

## 规范文件目录（rules/）

共 35 个规范文件，按 8 个类别组织。这些文件被 code-compliance-check、sysdesign-evaluator、subsystem-evaluator 等 Skill 在运行时读取。

### business/（6 个）— 业务开发规范

| 文件 | 大小 | 内容 |
|------|------|------|
| `01-OPENAPI开发规范.md` | 28KB | OpenAPI 接口设计规范 |
| `02-MySQL开发规范.md` | 15KB | MySQL 数据库开发规范 |
| `API开发规范.md` | 28KB | API 开发通用规范 |
| `I18N_规范.md` | 31KB | 国际化开发规范 |
| `日志规范.md` | 13KB | 日志格式、级别、埋点规范 |
| `错误码规范.md` | 26KB | 错误码定义与使用规范 |

### coding-standards/（7 个）— 编码规范

| 文件 | 大小 | 内容 |
|------|------|------|
| `code-review-checklist.md` | 4KB | 代码评审通用检查清单 |
| `code-review-error-rules.md` | 10KB | 代码评审常见错误规则 |
| `go-checklist.md` | 13KB | Go 语言编码检查清单 |
| `python-checklist-py2-总规范.md` | 26KB | Python 2 编码规范 |
| `python-checklist-py3-总规范.md` | 31KB | Python 3 编码规范 |
| `shell_checklist.md` | 11KB | Shell 脚本检查清单 |
| `通用编码checklist.md` | 24KB | 跨语言通用编码规范 |

### design-methods/（1 个）— 设计方法

| 文件 | 大小 | 内容 |
|------|------|------|
| `RESTful_API格式规范v3.0.md` | 28KB | RESTful API 格式规范 v3.0 |

### design-review/（7 个）— 设计评审 Checklist

| 文件 | 大小 | 被谁使用 | 对应 |
|------|------|---------|------|
| `design-01-doc-writing-standards-checklist.md` | 6KB | sysdesign-evaluator, subsystem-evaluator | M1（文档书写规范） |
| `design-02-tech-requirements-design-checklist.md` | 5KB | sysdesign-evaluator | M2（技术需求设计） |
| `design-03-overall-design-checklist.md` | 11KB | sysdesign-evaluator | M3（总体设计） |
| `design-04-high-level-design-checklist.md` | 13KB | subsystem-evaluator | M4（模块设计） |
| `design-05-i18n-design-checklist.md` | 5KB | sysdesign-evaluator, subsystem-evaluator | M5（国际化） |
| `design-06-never-again-principles-checklist.md` | 10KB | sysdesign-evaluator, subsystem-evaluator | M6（不贰过） |
| `模块设计规范.md` | 1KB | subsystem-evaluator | 模块设计补充 |

### dfx/（3 个）— DFX 基线

| 文件 | 大小 | 被谁使用 | 内容 |
|------|------|---------|------|
| `安全.md` | 16KB | design-spec, subsystem-design-spec | 安全设计基线 |
| `安全需求识别检视表.md` | 7KB | sysdesign-evaluator | 安全需求识别检查 |
| `性能.md` | 9KB | design-spec, subsystem-design-spec | 性能设计基线 |

### process/（2 个）— 流程规范

| 文件 | 大小 | 内容 |
|------|------|------|
| `iteration-entry-checklist.md` | 7KB | 迭代准入检查清单 |
| `iteration-exit-checklist.md` | 10KB | 迭代准出检查清单 |

### requirement-checklists/（5 个）— 需求检视

| 文件 | 大小 | 被谁使用 |
|------|------|---------|
| `ai-native-doc-adaptation-checklist.md` | 8KB | requirement-analysis |
| `user-requirement-dfx-baseline-checklist.md` | 12KB | requirement-analysis |
| `user-requirement-experience-guide-checklist.md` | 9KB | requirement-analysis |
| `user-requirement-planning-principles-checklist.md` | 15KB | requirement-analysis |
| `user-requirement-quality-standard-checklist.md` | 15KB | requirement-analysis |

### testing-standards/（4 个）— 测试规范

| 文件 | 大小 | 被谁使用 |
|------|------|---------|
| `Go单元测试规范.md` | 16KB | test-driven-development, test-code-generator |
| `Python单元测试规范.md` | 12KB | test-driven-development, test-code-generator |
| `单元测试规范.md` | 14KB | test-driven-development |
| `高级代码分析规则.md` | 42KB | requesting-code-review |

---

## 模板文件目录（templates/）

共 11 个顶层模板 + 20 个子模板，按使用阶段组织。

### 文档模板（顶层，11 个）

| 文件 | 大小 | 使用阶段 | 被谁使用 |
|------|------|---------|---------|
| `user-requirement-template.md` | 26KB | 需求分析 | requirement-analysis |
| `system-requirement-template.md` | 22KB | 系统需求 | system-requirement-analysis |
| `system-design-template.md` | 3KB | 系统设计 | design-spec |
| `subsystem-design-template.md` | 3KB | 子系统设计 | subsystem-design-spec |
| `micro-design-template.md` | 17KB | 简单设计 | brainstorming（创新路线） |
| `openapi-template.yaml` | 31KB | API 设计 | design-spec |
| `ipd-story-template.md` | 17KB | IPD 故事 | generate-ipd-story |
| `init-aireq-template.md` | 3KB | 需求初始化 | requirement-analysis |
| `init-subsystem-template.md` | 5KB | 子系统初始化 | subsystem-design-spec |
| `init-sysdesign-template.md` | 6KB | 系统设计初始化 | design-spec |
| `init-sysreq-template.md` | 7KB | 系统需求初始化 | system-requirement-analysis |

### 子系统设计子模板（design/subsystem-design/，12 个）

| 文件 | 内容 |
|------|------|
| `ch02-responsibilities.md` | 职责边界 |
| `ch03-interfaces.md` | 对外接口 |
| `ch04-internal-design.md` | 内部设计（时序图/数据结构） |
| `ch05-exceptions.md` | 异常处理矩阵 |
| `ch06-test-design.md` | 测试设计 |
| `ch07-dfx.md` | DFX 覆盖 |
| `ch08-code-standards.md` | 编码规范 |
| `ch09-deployment.md` | 部署设计 |
| `ch10-summary.md` | 总结 |
| `ch11-appendix.md` | 附录 |
| `ch12-revision-history.md` | 修订记录 |

### 系统设计子模板（design/system-design/，9 个）

| 文件 | 内容 |
|------|------|
| `ch02-system-architecture.md` | 系统架构 |
| `ch03-working-principles.md` | 工作原理 |
| `ch04-design-spec.md` | 设计规格 |
| `ch05-dfx.md` | DFX |
| `ch06-architecture-impact.md` | 架构影响 |
| `ch07-risk.md` | 风险分析 |
| `ch08-deployment.md` | 部署 |
| `ch09-summary.md` | 总结 |
| `ch10-revision-history.md` | 修订记录 |

---

## 规范与模板的关系矩阵

| Skill | 使用的模板 | 使用的规范 | 产生的文档 |
|-------|-----------|-----------|-----------|
| requirement-analysis | user-requirement-template, init-aireq-template | requirement-checklists/* | 1-ai-requirements/ |
| system-requirement-analysis | system-requirement-template, init-sysreq-template | requirement-checklists/*, business/* | 2-system-requirements/ |
| design-spec | system-design-template + 子模板, openapi-template, init-sysdesign-template | design-review/*, dfx/*, design-methods/* | 3-system-design/ |
| subsystem-design-spec | subsystem-design-template + 子模板, init-subsystem-template | design-review/*, dfx/*, coding-standards/* | 4-subsystem-design/ |
| code-compliance-check | — | coding-standards/* | compliance-cache.json |
| test-driven-development | — | testing-standards/* | 测试文件 |
| requesting-code-review | — | testing-standards/高级代码分析规则.md | 评审报告 |
| spec-commit | — | business/*, coding-standards/* | commit message |
