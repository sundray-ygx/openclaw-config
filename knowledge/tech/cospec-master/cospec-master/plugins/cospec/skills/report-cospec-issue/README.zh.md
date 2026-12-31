# report-cospec-issue

`report-cospec-issue` 通过 Codex 内置浏览器，将用户确认的 Cospec Bug 或改进建议提交到固定的 IT GitLab 项目。

## 使用前提

用户需要连接 aTrust，并且当前 Codex 环境能够使用内置浏览器。Skill 不需要 GitLab Token、Chrome 扩展或额外服务。

首次使用或 GitLab 会话过期时，内置浏览器会进入 IDTrust 登录页。用户自行完成一次 SSO 后，Skill 返回新建 Issue 页面继续处理。SSO 会话过期后需要重新登录。

## 调用方式

首版只支持显式调用：

```text
使用 $report-cospec-issue 提交这个 Cospec 报错，截图已经附上。
使用 $report-cospec-issue 把这个交互建议反馈给维护者。
```

固定目标为：

```text
http://itgitlab.sangfor.com/ai-native/cospec/-/issues/new
```

Skill 不接受临时更换目标仓库，也不参与产品规划、客户反馈分析或代码修复。

## 提交流程

Skill 会把当前对话整理成 `[Bug]` 或 `[Improvement]` 草稿，并检查用户明确提供的 PNG、JPEG 或 WebP 截图。随后打开内置浏览器确认 GitLab 登录态，展示完整标题、正文、保密状态、附件和 HTTP 风险。

只有用户针对当前预览回复以下字面值后，Skill 才会开始上传附件并创建 Issue：

```text
确认提交 Issue
```

`继续`、`确认`、`提交吧` 或完成 SSO 都不代表最终提交授权。草稿或附件变化后需要重新预览和确认。

创建成功后，Skill 返回 Issue 编号和链接。上传或创建结果不明确时不会自动重试，避免生成重复 Issue。

## 截图限制

最多上传 5 张截图，单张不超过 5 MiB，总计不超过 15 MiB。只读取当前请求中明确提供的文件，不扫描桌面、下载目录或仓库。

截图包含 Token、Cookie、密码、私钥、客户数据或其他敏感信息时，必须先脱敏。Skill 不会自动修改原始截图。

## 已知边界

目标 GitLab 当前使用 HTTP。aTrust 提供内网访问路径，但不等于应用层端到端 TLS；提交预览会明确提示该风险。

内置浏览器能力不可用时，Skill 只返回可供手动提交的标题、正文和附件清单，不会切换到 Chrome、API Token 或其他写入方案。
