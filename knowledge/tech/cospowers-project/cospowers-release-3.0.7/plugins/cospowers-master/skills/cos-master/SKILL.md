---
name: cos-master
description: 当用户要启动或继续一条需求流水线、说"开始一条需求""跑下一阶段""续跑"，或输入 /cos-master <需求原文或需求文档路径> [-sop <id>] [-f <feature>] 时使用；用户要改某个已完成（done）阶段发布的成果（如"系统需求文档少了一条""总设里的接口改成分页"）时也用它，以 /cos-master -revise <阶段> <改动要求> 调用——阶段按用户说的是哪份产物来定，定不了先问用户，不默认最后一个阶段；改代码、改配置这类不指向阶段产物的要求不算。一个命令同时立项与推进：接收需求原文或文本格式需求文档路径，状态文件缺失时按所选 SOP（-sop 或 stage-config.json 的 default）自动创建 .cospowers/<feature>/stage-state.json（显式 -f none 使用遗留路径） 并推进；已存在时读取状态（SOP 以状态文件为准），然后每次推进一个阶段：定位下一阶段、调用其入口 Skill、成功后更新状态；不产出需求、设计、任务计划或业务代码。
allowed-tools: Bash(node *)
allowedCommands: "node **/*.mjs*"
allowedPaths: "**"
---

# 主控调度

```!
node "${CLAUDE_PLUGIN_ROOT}/scripts/pilot.mjs" <<'COS_ARGS_END'
$ARGUMENTS
COS_ARGS_END
```

支持 `-f <id>`、`--feature <id>`、`--feature=<id>`。未指定时从需求文件名或原文派生；项目已有遗留流程状态（`.cospowers/stage-state.json`）且没有选中特性时不派生，需求照旧交给遗留流程，要另开特性必须显式 -f；单特性可续跑，多特性必须显式选择，即使已有指针也列出并要求 -f。新需求与隐式选中特性不同需明确选择；显式 -f 覆盖派生名。`--feature none` 强制遗留模式。

特性文档位于 `.cospowers/<id>/docs`，状态位于同一工作区，目录位置固定。独立插件按显式参数、COSPOWERS_FEATURE、指针、遗留模式解析。共享 stage 1 不特性化，立项复制源需求留档（之后只读，续跑带同名需求文档而内容不同会阻塞），旧目录不迁移。

按 pilot 输出的特性值调用入口与状态命令；后续重新调用 cos-master 也必须携带同一 -f，不能靠可能变化的指针继续。
