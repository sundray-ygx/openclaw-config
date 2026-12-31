#### 飞书消息卡片格式规范

**日期:** 2026-03-20
**来源:** 用户反馈 + 飞书官方文档
**标签:** #feishu #markdown #card #format

##### 背景

用户反馈每日反思报告的 ASCII 框线格式在飞书卡片中显示效果差，需要改为飞书原生支持的 Markdown 语法。

##### 飞书卡片语法限制

**不支持的语法：**
- 一二三级标题（`#`、`##`、`###`）会导致卡片显示异常
- ASCII 框线（`┌─│└` 等）渲染效果差

**支持的语法：**
- 四级/五级标题（`####`、`#####`）
- 加粗（`**文本**`）可替代小标题效果
- 分割线（`---`）
- 无序列表（`- 项目`）
- 彩色文本（`<font color='green'>文本</font>`）

##### 推荐报告格式

```markdown
#### 📝 报告标题 | YYYY-MM-DD

---

**一、区块标题**

- 列表项 1
- 列表项 2

---

<font color='neutral'>📁 详情路径</font>
<font color='green'>✅ 状态信息</font>
```

##### 关键要点

1. 始终使用 `####` 四级标题作为主标题
2. 用 `**加粗**` 替代小标题，不用 `###`
3. 用 `---` 分割线替代 ASCII 框线
4. 状态栏用 `<font color>` 着色提升可读性
5. 避免复杂表格，用列表替代

##### 颜色枚举

`neutral`, `blue`, `turquoise`, `lime`, `orange`, `violet`, `wathet`, `green`, `yellow`, `red`, `purple`, `carmine`

##### 参考

- `/root/.openclaw/extensions/openclaw-lark/skills/feishu-channel-rules/references/markdown-syntax.md`
- `/root/.openclaw/workspace/reflections/daily-reflection-prompt.md`
