import json
import re
import subprocess
import tempfile
import unittest
from pathlib import Path


PLUGIN = Path(__file__).resolve().parents[1]
REPOSITORY = PLUGIN.parents[1]
SKILLS = PLUGIN / "skills"
AGENTS = PLUGIN / "agents"
MASTER_SKILLS = REPOSITORY / "plugins" / "cospowers-master" / "skills"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def load_json(path: Path):
    return json.loads(read(path))


def frontmatter(text: str) -> dict[str, str]:
    lines = text.splitlines()
    if not lines or lines[0] != "---":
        return {}
    result = {}
    for line in lines[1:]:
        if line == "---":
            break
        if ":" in line:
            key, value = line.split(":", 1)
            result[key.strip()] = value.strip().strip('"')
    return result


class PluginContractTests(unittest.TestCase):
    def test_final_review_is_independent_from_pev(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        contract = "进入最终评审后，之前的阶段流程结束。用户要求修改时，主流程直接修改正式产物，展示修改结果并继续等待用户确认。用户确认后，阶段返回 `completed`。"
        self.assertIn("## 最终评审与收尾", main)
        self.assertIn(contract, main)
        self.assertIn(contract, read(REPOSITORY / "docs" / "standards" / "user-requirements-stage-flow.md"))
        tools = frontmatter(main).get("allowed-tools", "")
        self.assertIn("Write", tools)
        self.assertIn("Edit", tools)

    def test_all_json_files_parse(self):
        for path in sorted(PLUGIN.rglob("*.json")):
            with self.subTest(path=path):
                load_json(path)

    def test_manifest_marketplace_and_config(self):
        manifest = load_json(PLUGIN / ".claude-plugin" / "plugin.json")
        marketplace = load_json(REPOSITORY / ".claude-plugin" / "marketplace.json")
        config = load_json(PLUGIN / "cospowers.config.json")
        self.assertEqual(manifest["name"], "cospowers-requirements")
        entry = {item["name"]: item for item in marketplace["plugins"]}[manifest["name"]]
        self.assertEqual(entry["version"], manifest["version"])
        self.assertEqual(entry["description"], manifest["description"])
        self.assertEqual(config["_version"], manifest["version"])
        codex_manifest = load_json(PLUGIN / ".codex-plugin" / "plugin.json")
        self.assertEqual(codex_manifest["name"], manifest["name"])
        self.assertEqual(codex_manifest["version"], manifest["version"])
        codex_marketplace = load_json(REPOSITORY / ".codex-plugin" / "marketplace.json")
        codex_entry = {item["name"]: item for item in codex_marketplace["plugins"]}[manifest["name"]]
        self.assertEqual(codex_entry["version"], manifest["version"])
        self.assertEqual(
            config["templates"],
            {
                "ai-requirement": ".cospowers/templates/1-user-requirements/user-requirement-template.md",
                "requirement-brief": ".cospowers/templates/1-user-requirements/requirement-brief-template.md",
            },
        )
        self.assertEqual(
            set(config["rules"]),
            {
                "authoring",
                "briefDfxBaseline",
                "authoringChecklists",
                "evaluationChecklists",
            },
        )
        self.assertEqual(
            config["rules"]["briefDfxBaseline"],
            ".cospowers/rules/1-user-requirements/checklists/dfx-baseline.md",
        )
        self.assertEqual(
            set(config["rules"]["authoringChecklists"]),
            {
                ".cospowers/rules/1-user-requirements/checklists/dfx-baseline.md",
                ".cospowers/rules/1-user-requirements/checklists/product-spec-baseline.md",
                ".cospowers/rules/1-user-requirements/checklists/quality-standard.md",
            },
        )
        self.assertEqual(len(config["rules"]["evaluationChecklists"]), 6)
        self.assertNotIn("integrations", config)

    def test_exact_skill_set_and_frontmatter(self):
        expected = {
            "cos-user-requirement",
            "discover-user-requirement-context",
            "prepare-requirement-brief",
            "plan-user-requirements",
            "execute-user-requirements",
            "requirement-evaluator",
        }
        actual = {path.parent.name for path in SKILLS.glob("*/SKILL.md")}
        self.assertEqual(actual, expected)
        for name in expected:
            metadata = frontmatter(read(SKILLS / name / "SKILL.md"))
            self.assertEqual(metadata.get("name"), name)
            self.assertTrue(metadata.get("description"))
        for name in (
            "discover-user-requirement-context",
            "prepare-requirement-brief",
            "plan-user-requirements",
            "execute-user-requirements",
            "requirement-evaluator",
        ):
            self.assertEqual(
                frontmatter(read(SKILLS / name / "SKILL.md")).get("user-invocable"),
                "false",
            )

    def test_main_flow_uses_brief_and_has_no_init(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        for token in (
            "internal/project-context.md",
            "cospowers-requirements:prepare-requirement-brief",
            "requirement-brief.md",
            "cospowers-master:grilling",
            "review_status` 置为 `confirmed",
            "cospowers-system-requirements:cos-system-requirement",
        ):
            self.assertIn(token, main)
        self.assertNotIn("创建并确认 init", main)
        self.assertNotIn("pipelineRouter", main)
        self.assertNotIn("source-register.md", main)
        self.assertNotIn("requirement-atom-trace.md", main)
        self.assertNotIn("internal/efs.md", main)
        self.assertNotIn("询问一次补充材料", main)
        self.assertNotIn("已经问过一次补充材料", main)
        self.assertLessEqual(len(main.splitlines()), 240)

    def test_raw_input_is_persisted_before_discovery(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        collect = main.index("归集原始输入")
        discovery_dispatch = main.index("**建立项目地图**")
        create = main.index("创建需求简报")
        self.assertLess(collect, discovery_dispatch)
        self.assertLess(discovery_dispatch, create)
        self.assertIn("调用命名 agent `cospowers-requirements:discovery`", main)
        self.assertIn("只发送“完整执行预加载的 Discovery Skill。”", main)
        self.assertIn("不得传入需求内容、输入文件内容或需求定向调查方向", main)
        self.assertIn("文件尚未成功写入时不得按正常完成处理", main)
        self.assertIn("input/user-input-NNN.md", main)
        self.assertIn("不原位修改", main)

    def test_named_coordinators_have_only_declared_leaf_agents(self):
        expected = {
            "discovery": {
                "skill": "discover-user-requirement-context",
                "children": {
                    "Agent(Explore)",
                    "Agent(cospowers-requirements:challenger)",
                },
            },
            "plan": {
                "skill": "plan-user-requirements",
                "children": {
                    "Agent(Explore)",
                    "Agent(cospowers-requirements:plan-shard)",
                },
            },
            "execute": {
                "skill": "execute-user-requirements",
                "children": {"Agent(Explore)"},
            },
            "evaluator": {
                "skill": "requirement-evaluator",
                "children": {
                    "Agent(Explore)",
                    "Agent(cospowers-requirements:evaluator-shard)",
                },
            },
        }
        for name, contract in expected.items():
            body = read(AGENTS / f"{name}.md")
            with self.subTest(name=name):
                self.assertIn(f"name: {name}", body)
                self.assertIn(f"skills: {contract['skill']}", body)
                actual_children = set(re.findall(r"Agent\([^)]+\)", body))
                self.assertEqual(actual_children, contract["children"])

    def test_leaf_agents_are_read_only_and_cannot_delegate(self):
        expected = {"plan-shard", "evaluator-shard", "challenger"}
        actual = {path.stem for path in AGENTS.glob("*.md")}
        self.assertTrue(expected.issubset(actual))
        self.assertNotIn("explore", actual)
        for name in expected:
            body = read(AGENTS / f"{name}.md")
            front = body.split("---", 2)[1]
            with self.subTest(name=name):
                self.assertIn("  - Read", front)
                self.assertIn("  - Grep", front)
                self.assertIn("  - Glob", front)
                self.assertNotIn("Agent(", front)
                self.assertNotIn("  - Write", front)
                self.assertNotIn("  - Edit", front)
                self.assertNotIn("  - Bash", front)
                self.assertIn("不", body)

    def test_main_uses_named_coordinators(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        for role in ("discovery", "plan", "execute", "evaluator"):
            with self.subTest(role=role):
                self.assertIn(
                    f"调用命名 agent `cospowers-requirements:{role}`",
                    main,
                )
        self.assertNotIn("general-purpose", main)

    def test_project_context_is_breadth_only(self):
        skill = read(SKILLS / "discover-user-requirement-context" / "SKILL.md")
        for token in (
            "不要读取 `stageRoot/input/`",
            "整体结构、主要模块及职责、模块依赖或上下游、主要技术栈、关键代码或文档入口",
            "KB 五项完整时直接形成地图",
            "只针对缺失维度调用 Explore",
            "所有用于补齐广度缺口的仓库探索必须调用 Explore",
            "不直接执行开放式代码探索",
            "默认不超过 200 行和 20 KB",
            "不得生成 RQ、SD 或 E/F/S",
        ):
            self.assertIn(token, skill)
        self.assertNotIn("本期问题集", skill)
        self.assertIn("internal/project-context.md", skill)

    def test_brief_template_and_prefill_contract(self):
        template = read(
            REPOSITORY / "plugins" / "cospowers-master" / "templates" / "1-user-requirements" / "requirement-brief-template.md"
        )
        prefill = read(SKILLS / "prepare-requirement-brief" / "SKILL.md")
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        for heading in (
            "## 1. 需求概览",
            "## 2. 本次需求",
            "## 3. 现状、参考与决策",
            "## 4. E/F/S",
            "## 5. 外部过程证据",
        ):
            self.assertIn(heading, template)
        self.assertNotIn("## 0. 输入来源", template)
        self.assertIn("本文件以需求为主体", template)
        self.assertIn("来源位置与作用", template)
        self.assertIn("关联 RQ", template)
        for heading in ("### 4.1 Epic", "### 4.2 Feature", "### 4.3 Story"):
            self.assertIn(heading, template)
        self.assertIn("E/F/S 只组织价值层次、用户场景和验收落点", template)
        self.assertIn("业务规则、DFX 和参考采纳边界保留在 RQ 中", template)
        self.assertIn("#### 2.2.2 L0 基线处置清单", template)
        self.assertIn("全部 L0 必须逐条处置", template)
        self.assertIn("验收场景落点必须覆盖正常、异常和边界场景", template)
        self.assertIn("[待确认：尚未提供]", template)
        self.assertIn("[待确认：尚未开展]", template)
        self.assertIn("不是需求语义缺口，也不阻塞 PEV", prefill)
        tr1_template = read(
            REPOSITORY / "plugins" / "cospowers-master" / "templates" / "1-user-requirements" / "user-requirement-template.md"
        )
        self.assertIn("人工结论不得由 AI 生成", tr1_template)
        self.assertNotIn("AI 禁止填写", tr1_template)
        self.assertIn("所有模板占位说明均已替换", tr1_template)
        self.assertNotIn("所有填写位置有占位说明", tr1_template)
        for status in (
            "confirmed",
            "explore_required",
            "decision_required",
            "not_applicable",
            "no_information",
        ):
            self.assertIn(status, template)
        for dimension in (
            "性能",
            "可靠性",
            "安全与合规",
            "易用性",
            "兼容与迁移",
            "可运维性与可观测性",
            "可扩展性与开放性",
            "可测试性",
        ):
            self.assertIn(dimension, template)
        self.assertIn("每条能够独立确认、修改、排除或验收", prefill)
        self.assertIn("深度参考", prefill)
        self.assertIn("不得深挖本次需求", prefill)
        self.assertIn("不得写成已验证事实", prefill)
        self.assertIn("材料本身不自动成为目标权威", prefill)
        self.assertIn("全部未映射候选及其材料位置", prefill)
        self.assertIn("不另建来源台账", prefill)
        self.assertIn("只返回 `completed` 或 `blocked`", prefill)
        brief_section = main[main.index("2. **创建需求简报**"):main.index("3. **澄清并形成 Brief**")]
        self.assertNotIn("needs_user_decision", brief_section)

    def test_grilling_is_owned_by_master_plugin(self):
        grilling = read(MASTER_SKILLS / "grilling" / "SKILL.md")
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        self.assertFalse((SKILLS / "grill-me").exists())
        self.assertFalse((SKILLS / "grilling").exists())
        self.assertEqual(frontmatter(grilling).get("name"), "grilling")
        self.assertIn("cospowers-master:grilling", main)
        for token in (
            "设计决策树",
            "前沿是指所有前置条件已经确定的决策",
            "每轮一次性询问整个前沿",
            "查找事实是你的职责",
            "派遣子代理",
            "决策由用户作出",
            "达成共同理解",
        ):
            self.assertIn(token, grilling)
        for token in (
            "grilling 的提问尺度",
            "直接处理",
            "必须询问",
            "禁止询问",
            "停止条件",
            "不为追求额外完整度继续发散提问",
        ):
            self.assertIn(token, main)
        self.assertIn("4. **展示并确认 E/F/S**", main)
        self.assertIn("紧凑的 E/F/S 整体结构", main)
        self.assertIn("按 Epic、Feature、Story 或 RQ 的 ID 请求查看细节", main)
        self.assertIn("只展开指定范围", main)
        self.assertNotIn("RQ 覆盖率和正常、异常、边界验收覆盖摘要", main)
        self.assertIn("完成修改后重新运行机械校验，通过后再次展示并确认整体结构", main)

    def test_pev_input_and_explore_boundary(self):
        for name in (
            "plan-user-requirements",
            "execute-user-requirements",
            "requirement-evaluator",
        ):
            body = read(SKILLS / name / "SKILL.md")
            self.assertIn("internal/requirement-brief.md", body)
            self.assertIn("input/", body)
            self.assertIn("internal/project-context.md", body)
            self.assertIn("调用 Explore", body)
            self.assertIn('subagent_type="Explore"', body)
            self.assertIn("不得运行前置 Discovery", body)
            self.assertNotIn("source-register.md", body)
            self.assertNotIn("requirement-atom-trace.md", body)
            self.assertNotIn("internal/efs.md", body)
    def test_plan_three_question_rounds_and_fourth_convergence(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        plan = read(SKILLS / "plan-user-requirements" / "SKILL.md")
        self.assertIn("round=1 | 2 | 3 | 4", plan)
        self.assertIn("第 1～3 轮", plan)
        self.assertIn("`round=4` 时不得返回 `needs_user_decision`", plan)
        self.assertIn("needs_user_decision", main)
        self.assertIn("递增 `round`", main)
        self.assertIn("第 4 轮是收敛轮", main)
        self.assertIn("规划分片", plan)
        self.assertIn("2～5 个", plan)
        self.assertIn("output/YYYY-MM-DD-<project>-requirements.md", plan)
        self.assertIn("唯一 TR1 路径", main)
        self.assertIn("同步更新相关 E/F/S", main)
        self.assertIn("efsImpact", plan)
        yaml_example = plan[plan.index("```yaml") + len("```yaml"):plan.index("```", plan.index("```yaml") + len("```yaml"))]
        self.assertRegex(yaml_example, r"(?m)^status: needs_user_decision$")
        self.assertRegex(yaml_example, r"(?m)^round: 1$")
        self.assertRegex(yaml_example, r"(?m)^questions:$")
        self.assertNotRegex(yaml_example, r"(?m)^\s+questions:$")

    def test_plan_rounds_resume_persisted_checkpoint(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        plan = read(SKILLS / "plan-user-requirements" / "SKILL.md")
        flow = read(REPOSITORY / "docs" / "standards" / "user-requirements-stage-flow.md")

        for token in (
            "恢复规划检查点",
            "status: awaiting_user_decision | valid",
            "retainedItemIds",
            "pendingItemIds",
            "不得静默从头规划",
            "不得重新读取或重新探索",
            "只把 `pendingItemIds`",
            "不得把“全量覆盖复核”实现为重新规划或重新探索未受影响范围",
        ):
            self.assertIn(token, plan)
        self.assertIn("新调用从已有规划检查点继续", main)
        self.assertIn("只重算受答案影响的范围及其依赖", main)
        self.assertIn("上一轮规划检查点", flow)
        self.assertIn("增量补充", flow)

    def test_execute_cannot_ask_and_returns_rq_landings(self):
        execute = read(SKILLS / "execute-user-requirements" / "SKILL.md")
        self.assertIn("不得返回 `needs_user_decision`", execute)
        self.assertIn("每个目标 `RQ-NNNN` 的实际 TR1 落点", execute)
        self.assertIn("[待确认：尚未提供]", execute)
        self.assertIn("[待确认：尚未开展]", execute)

    def test_plan_and_execute_avoid_redundant_exploration_and_model_self_check(self):
        plan = read(SKILLS / "plan-user-requirements" / "SKILL.md")
        execute_root = SKILLS / "execute-user-requirements"
        execute = read(execute_root / "SKILL.md")
        validator = read(execute_root / "scripts" / "validate-tr1.mjs")
        metadata = frontmatter(execute)

        self.assertIn("可由 Read 或 Grep 得出唯一结论时直接核实并标记为 `closed`", plan)
        self.assertIn("`execute_verify` 只记录仍需开放式探索的核实任务", plan)
        self.assertIn("不执行目录发现", execute)
        self.assertIn("不重新读取已预加载的本 Skill", execute)
        self.assertIn("自主选择连续写入批次", execute)
        self.assertIn("validate-tr1.mjs", execute)
        self.assertNotIn("执行作者自检", execute)
        self.assertNotIn("每次最多生成并写入一个顶级章节", execute)
        self.assertEqual(metadata.get("allowed-tools"), "Bash(node *)")
        self.assertEqual(metadata.get("allowedCommands"), "node **/*.mjs*")
        self.assertEqual(metadata.get("allowedPaths"), "**")
        for token in (
            "TR1-PATH-SCOPE",
            "TR1-RQ-MISSING",
            "TR1-STORY-MISSING",
            "TR1-SECTION-MISSING",
            "TR1-TEMPLATE-PLACEHOLDER",
            "TR1-PENDING",
        ):
            self.assertIn(token, validator)

    def test_tr1_validator_accepts_current_and_legacy_plan_path_labels(self):
        script = SKILLS / "execute-user-requirements" / "scripts" / "validate-tr1.mjs"
        brief = """---
review_status: confirmed
---
### 2.1 功能与业务需求
| RQ ID | 需求 | 状态 |
|---|---|---|
| RQ-0001 | 用户完成目标行为 | confirmed |
### 2.2 DFX 与横切需求
#### 2.2.1 DFX 目标 RQ
| RQ ID | 需求 | 状态 |
|---|---|---|
#### 2.2.2 L0 基线处置清单
### 4.3 Story
| Story ID | 需求 |
|---|---|
| S-01 | RQ-0001 |
## 5. 外部过程证据
"""
        tr1 = """## 高密度摘要
RQ-0001；S-01
## 文档基本信息
## 1 详细用户需求规格
## 客户验证结论
## 质量需求
## 2 非功能性需求
### 2.1 产品规格汇总
### 2.2 DFX 需求基线
### 2.3 国际化支持
### 2.4 NFV 支持
## XAAS 客户成功相关需求
## 3 附录
## 文档完成自检清单
"""
        with tempfile.TemporaryDirectory() as temp_dir:
            project_root = Path(temp_dir)
            stage_root = project_root / ".cospowers" / "docs" / "1-user-requirements"
            internal = stage_root / "internal"
            output = stage_root / "output"
            internal.mkdir(parents=True)
            output.mkdir()
            (internal / "requirement-brief.md").write_text(brief, encoding="utf-8")
            (output / "2026-08-14-demo-requirements.md").write_text(tr1, encoding="utf-8")

            for label in ("唯一目标 TR1", "TR1 目标路径"):
                with self.subTest(label=label):
                    (internal / "requirements-plan.md").write_text(
                        f"---\nstatus: valid\n---\n- {label}：`output/2026-08-14-demo-requirements.md`；\n",
                        encoding="utf-8",
                    )
                    result = subprocess.run(
                        ["node", str(script)],
                        cwd=project_root,
                        capture_output=True,
                        text=True,
                        encoding="utf-8",
                    )
                    self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_plan_execute_reuse_evidence_handoff(self):
        plan = read(SKILLS / "plan-user-requirements" / "SKILL.md")
        execute = read(SKILLS / "execute-user-requirements" / "SKILL.md")
        for token in ("证据交接表", "closed | execute_verify", "精确路径、符号或章节"):
            self.assertIn(token, plan)
        self.assertIn("不重新做开放式定位", plan)
        self.assertIn("不重新扫描整个输入或仓库", execute)
        self.assertIn("不重新定位或探索同一问题", execute)
        self.assertIn("`execute_verify` 项按交接任务调用 Explore", execute)
        self.assertNotIn("硬关卡 —— 证据交接", plan + execute)

    def test_execute_uses_independent_author_and_repair_invocations(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        execute = read(SKILLS / "execute-user-requirements" / "SKILL.md")
        self.assertIn("`mode=author`", main)
        self.assertIn("`mode=repair`", main)
        self.assertIn("`mode=author | repair`", execute)
        self.assertIn("返回后本次调用结束", main)
        self.assertIn("本次调用随即结束", execute)
        self.assertIn("不重复读取完整 Brief、Plan 或评估报告", execute)
        self.assertNotIn("原 Execute", main)
        self.assertNotIn("原 Execute", execute)
        self.assertNotIn("长期 Execute", main)
        self.assertNotIn("长期 subagent", execute)
        self.assertNotIn("`close`", main)
        self.assertNotIn("`close`", execute)
        self.assertNotIn("invocationId", main + execute)
        self.assertNotIn("`execute_repair`", execute)
        self.assertNotIn("`user_decision`", execute)
        self.assertIn("主流程同时传入本轮完整 findings", execute)

    def test_plan_and_evaluator_shards_have_fixed_handoff_contracts(self):
        plan = read(SKILLS / "plan-user-requirements" / "SKILL.md")
        evaluator = read(SKILLS / "requirement-evaluator" / "SKILL.md")
        plan_shard = read(AGENTS / "plan-shard.md")
        evaluator_shard = read(AGENTS / "evaluator-shard.md")

        for token in (
            "scopeId",
            "assignedItemIds",
            "coveredItemIds",
            "plannedLandings",
            "dependencies",
            "evidenceGaps",
            "conflicts",
        ):
            self.assertIn(token, plan_shard)
        self.assertIn("assignedItemIds` 两两不重叠", plan)
        self.assertIn("coveredItemIds` 等于自身 `assignedItemIds", plan)

        for token in (
            "scopeId",
            "reviewArea",
            "assignedCheckIds",
            "checkedCheckIds",
            "passedCheckIds",
            "findings",
            "unverified",
        ):
            self.assertIn(token, evaluator_shard)
        self.assertNotIn("\nevidence:\n", evaluator_shard)
        self.assertIn("通过项只返回 ID", evaluator_shard)
        self.assertIn("当前实现事实", evaluator)
        for assignment in (
            "`SEM-01～03`、`REQ-AI-06～12`",
            "`REQ-AI-01～05`、`REQ-AI-17～19`、`REQ-AI-31～34`、`R1`",
            "`REQ-AI-13～16`、`REQ-AI-23～30`、`R2`、`R4`",
            "`SEM-04`",
            "`REQ-AI-20～22`、`R3`",
        ):
            self.assertIn(assignment, evaluator)
        self.assertIn("maxTurns: 20", evaluator_shard)
        self.assertIn("达到预算、剩余两个回合", evaluator_shard)
        self.assertIn("action: finalize_contract", evaluator_shard)
        self.assertIn("禁止以“继续读取”“准备汇总”", evaluator_shard)
        self.assertIn("`SEM-01～04`", evaluator)
        self.assertIn("`REQ-AI-01～34`", evaluator)
        self.assertIn("`R1～R4`", evaluator)
        self.assertIn("assignedCheckIds` 两两不重叠且并集等于完整检查集", evaluator)
        self.assertIn("checkedCheckIds` 等于自身 `assignedCheckIds", evaluator)
        self.assertIn("`unverified` 非空时只对其中列出的缺口定向补证或形成 finding", evaluator)
        self.assertIn("不得重新核验", evaluator)

        schema = load_json(SKILLS / "requirement-evaluator" / "references" / "evaluation.schema.json")
        self.assertEqual(schema["$defs"]["semanticCheck"]["required"], ["id", "passed"])
        self.assertEqual(schema["$defs"]["redlineCheck"]["required"], ["id", "passed"])
        self.assertEqual(set(schema["$defs"]["semanticCheck"]["properties"]), {"id", "passed"})
        self.assertEqual(set(schema["$defs"]["redlineCheck"]["properties"]), {"id", "passed"})

    def test_evaluator_is_independent_and_full_each_round(self):
        evaluator = read(SKILLS / "requirement-evaluator" / "SKILL.md")
        for token in (
            "文档之间互相一致不等于正确",
            "每轮均执行全量评估",
            "以 confirmed RQ 为主线",
            "未处置的需求、约束、参考或排除候选",
            "目标设计未被描述成已实现",
            "SEM-02 RQ 链路守恒",
            "评审分片",
            "并发分派五个评审分片",
        ):
            self.assertIn(token, evaluator)
        self.assertNotIn("scoped-rereview", evaluator)

    def test_agent_calls_use_parallel_batches(self):
        scheduling_text = "\n".join(
            [read(path) for path in SKILLS.glob("*/SKILL.md")]
            + [read(path) for path in AGENTS.glob("*.md")]
            + [read(REPOSITORY / "docs" / "standards" / "user-requirements-stage-flow.md")]
        )
        for forbidden in ("Monitor", "TaskOutput", ".output", "agentId", "invocationId"):
            self.assertNotIn(forbidden, scheduling_text)

        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        discovery = read(SKILLS / "discover-user-requirement-context" / "SKILL.md")
        plan = read(SKILLS / "plan-user-requirements" / "SKILL.md")
        execute = read(SKILLS / "execute-user-requirements" / "SKILL.md")
        evaluator = read(SKILLS / "requirement-evaluator" / "SKILL.md")
        discovery_agent = read(AGENTS / "discovery.md")
        prepare_agent = read(AGENTS / "prepare-requirement-brief.md")
        for body in (main, discovery, plan, execute, evaluator):
            self.assertIn("同一模型回合内一次性发出", body)
        self.assertIn("1～5 个 Explore", discovery)
        self.assertIn("不得把结果回收交给主流程", discovery)
        self.assertIn("取得全部 Explore 结果后", discovery)
        self.assertIn("已成功写入且可读时，才能返回 `completed`", discovery)
        self.assertIn("cospowers-requirements:prepare-requirement-brief", main)
        self.assertIn("skills: prepare-requirement-brief", prepare_agent)
        self.assertEqual(
            prepare_agent.split("---", 2)[2].strip(),
            "完整执行预加载的 Brief 预填 Skill。",
        )
        self.assertIn('subagent_type="cospowers-requirements:plan-shard"', plan)
        self.assertIn('subagent_type="cospowers-requirements:evaluator-shard"', evaluator)
        self.assertIn("一次性发出五个 Agent 调用", evaluator)
        self.assertIn("硬关卡 —— 评审分片", evaluator)
        self.assertIn("五个分片未全部形成完整", evaluator)
        self.assertIn("同一轮不得重新委派已完成分片", evaluator)
        self.assertIn("只恢复该分片", evaluator)
        self.assertIn("使用原分片调用返回的 Agent ID 调用 `SendMessage`", evaluator)
        self.assertIn("retainedScopeIds", evaluator)
        self.assertIn("pendingScopeIds", evaluator)
        self.assertIn("  - SendMessage", read(AGENTS / "evaluator.md"))
        self.assertIn("action: resume_incomplete_shards", main)
        self.assertIn("不新建 Evaluator", main)
        self.assertIn("passed` 中的 open Warning 只作终审提示", evaluator)
        self.assertEqual(
            discovery_agent.split("---", 2)[2].strip(),
            "完整执行预加载的 Discovery Skill。",
        )
        self.assertIn("不重新串行执行五个分片的完整检查", evaluator)

    def test_evaluator_report_is_written_once_with_complete_schema_fields(self):
        evaluator = read(SKILLS / "requirement-evaluator" / "SKILL.md")
        self.assertIn('allowed-tools: Bash(node *)', evaluator)
        self.assertIn("每个 finding 都必须含 `suggestedAction`", evaluator)
        self.assertIn("`decisionOptions`、`recommendation` 和 `choiceImpact`", evaluator)
        self.assertIn('validate-requirement-evaluation.mjs" --report', evaluator)
        self.assertIn("不得省略 `--report`", evaluator)
        self.assertIn("不调用 Edit", evaluator)

    def test_csc_native_explore_replaces_plugin_leaf(self):
        stage_text = "\n".join(
            [read(path) for path in SKILLS.glob("*/SKILL.md")]
            + [read(path) for path in AGENTS.glob("*.md")]
            + [read(REPOSITORY / "docs" / "standards" / "user-requirements-stage-flow.md")]
        )
        self.assertFalse((AGENTS / "explore.md").exists())
        self.assertNotIn("cospowers-requirements:explore", stage_text)
        self.assertIn("Agent(Explore)", stage_text)
        self.assertIn('subagent_type="Explore"', stage_text)
        for token in (
            "允许搜索范围或起始线索",
            "停止条件",
            "事实与稳定证据",
            "反向证据",
            "未验证项",
            "不得让 Explore 询问用户",
            "决定需求语义",
        ):
            self.assertIn(token, stage_text)

    def test_requirements_are_primary_and_sources_are_mapped_back(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        plan = read(SKILLS / "plan-user-requirements" / "SKILL.md")
        execute = read(SKILLS / "execute-user-requirements" / "SKILL.md")
        evaluator = read(SKILLS / "requirement-evaluator" / "SKILL.md")
        authoring = read(
            SKILLS / "cos-user-requirement" / "references" / "authoring-rules.md"
        )
        self.assertIn("以 RQ 为主体记录", main)
        self.assertIn("存在尚未处置的未映射候选", main)
        self.assertIn("经用户确认的 RQ 是唯一需求语义权威", plan)
        self.assertIn("以目标 RQ 为主线沿稳定来源位置", execute)
        self.assertIn("以 confirmed RQ 为主线", evaluator)
        self.assertIn("每个目标 `RQ-NNNN` 必须反向绑定", authoring)

    def test_explicit_technical_constraints_survive_the_full_flow(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        prefill = read(SKILLS / "prepare-requirement-brief" / "SKILL.md")
        plan = read(SKILLS / "plan-user-requirements" / "SKILL.md")
        evaluator = read(SKILLS / "requirement-evaluator" / "SKILL.md")
        authoring = read(
            SKILLS / "cos-user-requirement" / "references" / "authoring-rules.md"
        )

        self.assertIn("按原文写入", main)
        self.assertIn("绑定来源位置", prefill)
        self.assertIn("即使包含技术名称", prefill)
        self.assertIn("不得因涉及技术而跳过或泛化", prefill)
        self.assertIn("每个 confirmed 目标 RQ 映射到至少一个", main)
        self.assertIn("落点精确到章节、表格或 Story 区域", plan)
        self.assertIn("原始材料、Brief 和 TR1 之间没有遗漏、弱化", evaluator)
        self.assertIn("包括带有技术名称的约束", authoring)
        self.assertIn("不得因其涉及技术而删除、泛化或替换", authoring)
        self.assertIn("不继续补充实现设计", authoring)

    def test_every_confirmed_rq_has_a_story_and_technical_rq_cannot_be_excluded(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        template = read(
            REPOSITORY
            / "plugins"
            / "cospowers-master"
            / "templates"
            / "1-user-requirements"
            / "requirement-brief-template.md"
        )
        plan = read(SKILLS / "plan-user-requirements" / "SKILL.md")
        evaluator = read(SKILLS / "requirement-evaluator" / "SKILL.md")

        self.assertIn("每个 confirmed 目标 RQ 映射到至少一个", main)
        self.assertIn("每个 confirmed 目标 RQ 必须至少出现在一个 Story", template)
        self.assertIn("每个 confirmed 目标 RQ 均关联至少一个 Story", plan)
        self.assertIn("每个 confirmed 目标 RQ 必须关联至少一个", evaluator)
        self.assertIn("不得因 RQ 偏技术或难以映射 Story 而将其排除", main)
        self.assertIn("补充或调整 E/F/S", main)
        self.assertIn("用户明确决定和原因", plan)
        self.assertIn("没有因 RQ 偏技术或难以映射 Story 而排除", evaluator)

    def test_brief_has_single_deterministic_gate_before_user_confirmation(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        template = read(
            REPOSITORY
            / "plugins"
            / "cospowers-master"
            / "templates"
            / "1-user-requirements"
            / "requirement-brief-template.md"
        )
        validator = read(
            SKILLS
            / "cos-user-requirement"
            / "scripts"
            / "validate-requirement-brief.mjs"
        )
        self.assertIn("validate-requirement-brief.mjs", main)
        self.assertIn("grilling 达到停止条件后，主流程先运行一次 Brief 机械校验", main)
        self.assertIn('```bash\n   node "${CLAUDE_PLUGIN_ROOT}/skills/cos-user-requirement/scripts/validate-requirement-brief.mjs"', main)
        self.assertNotIn("--mode preconfirm", main)
        self.assertNotIn("--mode pev", main)
        self.assertNotIn("const mode", validator)
        for token in (
            "no_information",
            "BRIEF-RQ-STORY",
            "BRIEF-REFERENCE",
            "BRIEF-SD-ID-FORMAT",
            "BRIEF-SD-EMPTY-CELL",
            "BRIEF-EVIDENCE-STATUS",
        ):
            self.assertIn(token, validator)
        self.assertIn("^SD-[0-9]{3}$", main)
        self.assertIn("禁止使用 `SD-0001`", main)
        self.assertIn("覆盖关联 RQ", main)
        self.assertIn("覆盖关联 RQ", template)
        self.assertIn("禁止用 `Write` 整篇覆盖", main)
        self.assertIn("先收齐全部 issues", main)

        baseline = read(
            REPOSITORY
            / "plugins/cospowers-master/rules/1-user-requirements/checklists/dfx-baseline.md"
        )
        l0_rule_ids = []
        for block in re.split(r"(?m)^### ", baseline)[1:]:
            rule = re.match(r"(RULE-[A-Z0-9-]+):", block)
            grade = re.search(r"(?m)^- \*\*等级\*\*：([^\r\n]+)", block)
            if rule and grade and "L0" in grade.group(1):
                l0_rule_ids.append(rule.group(1))
        self.assertEqual(len(l0_rule_ids), 19)
        l0_rows = "\n".join(
            f"| {rule_id} | 基线要求 | 不适用：测试场景不适用 | 用户确认 |  | not_applicable |"
            for rule_id in l0_rule_ids
        )

        valid_brief = f"""---
review_status: confirmed
---
# 需求简报
## 1. 需求概览
| 维度 | 内容 | 来源或依据 | 状态 |
|---|---|---|---|
| 要解决的问题 | 问题 | input/a.md §1 | confirmed |
| 目标用户及职责 | 用户 | input/a.md §1 | confirmed |
| 核心使用场景 | 场景 | input/a.md §1 | confirmed |
| 当前痛点 | 痛点 | input/a.md §1 | confirmed |
| 期望结果 | 结果 | input/a.md §1 | confirmed |
| 成功判定 | 可验收 | input/a.md §1 | confirmed |
| 本次范围 | 功能 A | input/a.md §1 | confirmed |
| 全局排除项 | 不适用：无排除项 | input/a.md §1 | not_applicable |
## 2. 本次需求
### 2.1 功能与业务需求
| RQ ID | 类型 | 本次目标语义 | 来源位置与作用 | 边界、异常与不做事项 | 验收含义 | 状态 |
|---|---|---|---|---|---|---|
| RQ-0001 | 功能 | 完成功能 A | input/a.md §1——目标诉求 | 异常时拒绝 | 结果可观察 | confirmed |
### 2.2 DFX 与横切需求
#### 2.2.1 DFX 目标 RQ
| RQ ID | 维度 | 本次目标要求 | 验收含义 | 来源位置与作用 | 覆盖关联 RQ | 状态 |
|---|---|---|---|---|---|---|
|  | 性能 | 不适用：本次没有性能目标 | 不适用 | 用户确认 |  | not_applicable |
|  | 可靠性 | 不适用：本次没有可靠性目标 | 不适用 | 用户确认 |  | not_applicable |
|  | 安全与合规 | 不适用：本次没有安全目标 | 不适用 | 用户确认 |  | not_applicable |
|  | 易用性 | 功能 A 的结果可理解 | 用户无需猜测即可理解结果 | input/a.md §1 | RQ-0001 | confirmed |
|  | 兼容与迁移 | 不适用：本次没有兼容目标 | 不适用 | 用户确认 |  | not_applicable |
|  | 可运维性与可观测性 | 不适用：本次没有运维目标 | 不适用 | 用户确认 |  | not_applicable |
|  | 可扩展性与开放性 | 不适用：本次没有开放性目标 | 不适用 | 用户确认 |  | not_applicable |
|  | 可测试性 | 不适用：本次没有额外测试目标 | 不适用 | 用户确认 |  | not_applicable |
#### 2.2.2 L0 基线处置清单
| Rule ID | 要求摘要 | 适用性处置 | 依据 | 关联 RQ | 状态 |
|---|---|---|---|---|---|
{l0_rows}
## 3. 现状、参考与决策
### 3.1 已验证的当前事实
| FACT ID | 事实结论 | 代码或文档证据 | 影响的 RQ |
|---|---|---|---|
### 3.2 参考要求与采纳范围
| 关联 RQ | 参考对象与来源位置 | 已验证能力 | 本次采纳范围 | 明确不采纳内容 | 状态 |
|---|---|---|---|---|---|
### 3.3 需求决策
| SD ID | 待决问题 | 已知事实 | 候选及影响 | 用户结论 | 关联 RQ |
|---|---|---|---|---|---|
## 4. E/F/S
### 4.1 Epic
| Epic ID | 名称 | 业务价值 | 范围边界 | 关联 Feature |
|---|---|---|---|---|
| E-01 | Epic | 价值 | 功能 A | F-01 |
### 4.2 Feature
| Feature ID | 所属 Epic | 名称 | 完整价值场景 | 关联 Story |
|---|---|---|---|---|
| F-01 | E-01 | Feature | 完整场景 | S-01 |
### 4.3 Story
| Story ID | 所属 Feature | 角色 | 行为 | 业务价值 | 关联 RQ | 优先级 | 验收场景落点 |
|---|---|---|---|---|---|---|---|
| S-01 | F-01 | 用户 | 使用功能 A | 获得结果 | RQ-0001 | P0 | 正常、异常、边界 |
## 5. 外部过程证据
| 证据类型 | 当前状态 | 内容或路径 |
|---|---|---|
| 客户验证 | [待确认：尚未提供] | 无记录 |
| 协作方共识 | 不适用：无协作方 | 无 |
| 技术评审或预研 | [待确认：尚未开展] | 无记录 |
| 法务或质量证明 | 不适用：无适用证明 | 无 |
## 状态枚举
"""
        with tempfile.TemporaryDirectory() as temp_dir:
            brief_path = Path(temp_dir) / "requirement-brief.md"
            brief_path.write_text(valid_brief, encoding="utf-8")
            result = subprocess.run(
                ["node", str(SKILLS / "cos-user-requirement" / "scripts" / "validate-requirement-brief.mjs"), "--brief", str(brief_path)],
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertEqual(json.loads(result.stdout)["issueCount"], 0)

            missing_l0 = valid_brief.replace(l0_rows.splitlines()[0] + "\n", "")
            brief_path.write_text(missing_l0, encoding="utf-8")
            result = subprocess.run(
                ["node", str(SKILLS / "cos-user-requirement" / "scripts" / "validate-requirement-brief.mjs"), "--brief", str(brief_path)],
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertTrue(any(
                item["code"] == "BRIEF-DFX-L0-MISSING"
                and l0_rule_ids[0] in item["message"]
                for item in json.loads(result.stdout)["issues"]
            ))

            missing_dimension = valid_brief.replace(
                "|  | 可靠性 | 不适用：本次没有可靠性目标 | 不适用 | 用户确认 |  | not_applicable |\n",
                "",
            )
            brief_path.write_text(missing_dimension, encoding="utf-8")
            result = subprocess.run(
                ["node", str(SKILLS / "cos-user-requirement" / "scripts" / "validate-requirement-brief.mjs"), "--brief", str(brief_path)],
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            self.assertNotEqual(result.returncode, 0)
            missing_report = json.loads(result.stdout)
            self.assertTrue(any(
                item["code"] == "BRIEF-DFX-DIMENSION-MISSING"
                and "可靠性" in item["message"]
                for item in missing_report["issues"]
            ))

            duplicated_dimension = valid_brief.replace(
                "|  | 可靠性 | 不适用：本次没有可靠性目标 | 不适用 | 用户确认 |  | not_applicable |",
                "|  | 性能 | 不适用：本次没有可靠性目标 | 不适用 | 用户确认 |  | not_applicable |",
            )
            brief_path.write_text(duplicated_dimension, encoding="utf-8")
            result = subprocess.run(
                ["node", str(SKILLS / "cos-user-requirement" / "scripts" / "validate-requirement-brief.mjs"), "--brief", str(brief_path)],
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            self.assertNotEqual(result.returncode, 0)
            duplicate_report = json.loads(result.stdout)
            self.assertTrue(any(
                item["code"] == "BRIEF-DFX-DIMENSION-DUPLICATE"
                and "性能" in item["message"]
                for item in duplicate_report["issues"]
            ))

            missing_coverage = valid_brief.replace(
                "|  | 易用性 | 功能 A 的结果可理解 | 用户无需猜测即可理解结果 | input/a.md §1 | RQ-0001 | confirmed |",
                "|  | 易用性 | 功能 A 的结果可理解 | 用户无需猜测即可理解结果 | input/a.md §1 |  | confirmed |",
            )
            brief_path.write_text(missing_coverage, encoding="utf-8")
            result = subprocess.run(
                ["node", str(SKILLS / "cos-user-requirement" / "scripts" / "validate-requirement-brief.mjs"), "--brief", str(brief_path)],
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            self.assertNotEqual(result.returncode, 0)
            coverage_report = json.loads(result.stdout)
            coverage_issue = next(item for item in coverage_report["issues"] if item["code"] == "BRIEF-DFX-COVERAGE")
            self.assertEqual(coverage_issue["field"], "覆盖关联 RQ")
            self.assertIsInstance(coverage_issue["line"], int)

            duplicate_rq = valid_brief.replace(
                "|  | 易用性 | 功能 A 的结果可理解 | 用户无需猜测即可理解结果 | input/a.md §1 | RQ-0001 | confirmed |",
                "| RQ-0001 | 易用性 | 功能 A 的结果可理解 | 用户无需猜测即可理解结果 | input/a.md §1 |  | confirmed |",
            )
            brief_path.write_text(duplicate_rq, encoding="utf-8")
            result = subprocess.run(
                ["node", str(SKILLS / "cos-user-requirement" / "scripts" / "validate-requirement-brief.mjs"), "--brief", str(brief_path)],
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            self.assertNotEqual(result.returncode, 0)
            duplicate_rq_report = json.loads(result.stdout)
            duplicate_rq_issue = next(item for item in duplicate_rq_report["issues"] if item["code"] == "BRIEF-RQ-DUPLICATE")
            self.assertEqual(duplicate_rq_issue["id"], "RQ-0001")
            self.assertEqual(duplicate_rq_issue["firstDefinition"]["section"], "§2.1 功能与业务需求")
            self.assertIsInstance(duplicate_rq_issue["line"], int)

            invalid_sd = valid_brief.replace(
                "### 3.3 需求决策\n| SD ID | 待决问题 | 已知事实 | 候选及影响 | 用户结论 | 关联 RQ |\n|---|---|---|---|---|---|\n## 4. E/F/S",
                "### 3.3 需求决策\n| SD ID | 待决问题 | 已知事实 | 候选及影响 | 用户结论 | 关联 RQ |\n|---|---|---|---|---|---|\n| SD-0001 | 选择方案 | 已知事实 | 方案 A 或 B | 选择 A | RQ-0001 |\n## 4. E/F/S",
            )
            brief_path.write_text(invalid_sd, encoding="utf-8")
            result = subprocess.run(
                ["node", str(SKILLS / "cos-user-requirement" / "scripts" / "validate-requirement-brief.mjs"), "--brief", str(brief_path)],
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            self.assertNotEqual(result.returncode, 0)
            sd_report = json.loads(result.stdout)
            sd_issue = next(item for item in sd_report["issues"] if item["code"] == "BRIEF-SD-ID-FORMAT")
            self.assertEqual(sd_issue["actual"], "SD-0001")
            self.assertEqual(sd_issue["expected"], "^SD-[0-9]{3}$")
            self.assertEqual(sd_issue["example"], "SD-001")
            self.assertIsInstance(sd_issue["line"], int)

    def test_checklists_cannot_create_dfx_targets_after_brief_confirmation(self):
        config = load_json(PLUGIN / "cospowers.config.json")
        prefill = read(SKILLS / "prepare-requirement-brief" / "SKILL.md")
        plan = read(SKILLS / "plan-user-requirements" / "SKILL.md")
        execute = read(SKILLS / "execute-user-requirements" / "SKILL.md")
        evaluator = read(SKILLS / "requirement-evaluator" / "SKILL.md")
        self.assertIn("rules.briefDfxBaseline", prefill)
        self.assertIn("全部 L0 Rule ID", prefill)
        self.assertIn("存在尚未处置的未映射候选或 L0 Rule ID", read(
            SKILLS / "cos-user-requirement" / "SKILL.md"
        ))
        self.assertIn("rules.authoringChecklists", plan)
        self.assertIn("rules.authoringChecklists", execute)
        self.assertIn("rules.evaluationChecklists", evaluator)
        self.assertIn("不定义需求语义", plan)
        self.assertIn("不得从 Checklist 示例、L0/L1 基线或模板示例新增目标数字", execute)
        self.assertIn("通用指标不是目标权威", evaluator)
        self.assertNotEqual(
            config["rules"]["authoringChecklists"],
            config["rules"]["evaluationChecklists"],
        )

    def test_quality_gate_allows_only_external_evidence_pending(self):
        gate = read(SKILLS / "requirement-evaluator" / "references" / "quality-gate.md")
        rules = load_json(
            SKILLS / "requirement-evaluator" / "references" / "quality-rules.json"
        )
        self.assertIn("Brief §5", gate)
        r3 = next(item for item in rules["redlines"] if item["id"] == "R3")
        self.assertIn("Brief §5", r3["check"])
        r4 = next(item for item in rules["redlines"] if item["id"] == "R4")
        for token in (
            "QS-003 未穷尽授权来源完成 P0/P1 检视",
            "QS-004 任一 DFX 固定维度未确认适用性",
            "QS-007 任一合规类别未检视",
            "外部过程证据如实记录为尚未提供或尚未开展不触发",
        ):
            self.assertIn(token, r4["check"])
        self.assertIn("不得把“材料未提供”作为三项质量治理的放行理由", read(
            SKILLS / "requirement-evaluator" / "SKILL.md"
        ))

    def test_evaluation_schema_and_rules(self):
        schema = load_json(
            SKILLS / "requirement-evaluator" / "references" / "evaluation.schema.json"
        )
        rules = load_json(
            SKILLS / "requirement-evaluator" / "references" / "quality-rules.json"
        )
        self.assertEqual(len(rules["rules"]), 34)
        self.assertEqual(
            [item["id"] for item in rules["redlines"]],
            ["R1", "R2", "R3", "R4"],
        )
        self.assertEqual(
            schema["properties"]["scan"]["properties"]["requiredRuleCount"]["const"],
            34,
        )
        self.assertEqual(
            {item["id"] for item in rules["rules"]},
            {f"REQ-AI-{index:02d}" for index in range(1, 35)},
        )
        self.assertEqual(
            set(schema["$defs"]["finding"]["properties"]["route"]["enum"]),
            {"execute_repair", "user_decision"},
        )
        finding = schema["$defs"]["finding"]
        for field in (
            "impact",
            "affectedRqs",
            "affectedStories",
            "decisionRefs",
            "affectedArtifacts",
        ):
            self.assertIn(field, finding["required"])

    def test_user_decision_finding_requires_decision_context(self):
        evaluator_root = SKILLS / "requirement-evaluator"
        script = evaluator_root / "scripts" / "validate-requirement-evaluation.mjs"
        report = {
            "status": "failed",
            "score": 70,
            "grade": "C",
            "reviewRounds": [{"round": 1, "mode": "full", "scope": ["TR1"], "verdict": "failed"}],
            "semanticGate": [
                {"id": f"SEM-{index:02d}", "passed": index != 1}
                for index in range(1, 5)
            ],
            "scan": {
                "requiredRuleCount": 34,
                "completedRuleIds": [f"REQ-AI-{index:02d}" for index in range(1, 35)],
            },
            "redlines": [{"id": f"R{index}", "passed": True} for index in range(1, 5)],
            "dimensions": {
                "structure": 70, "dfx": 70, "quality-standard": 70,
                "requirements": 70, "strategy": 70, "handoff": 70, "ai-native": 70,
            },
            "findings": [{
                "id": "ISSUE-001", "ruleId": "SEM-01", "severity": "error",
                "route": "user_decision", "status": "open", "location": "TR1 §2",
                "quotation": "原文", "description": "存在目标分叉", "evidence": "Brief §2",
                "impact": "改变范围", "affectedRqs": ["RQ-0001"], "affectedStories": ["STORY-001"],
                "decisionRefs": [], "affectedArtifacts": ["TR1"], "suggestedAction": "由用户选择",
            }],
        }
        with tempfile.TemporaryDirectory() as temp_dir:
            report_path = Path(temp_dir) / "requirement-evaluation.json"
            report_path.write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
            invalid = subprocess.run(
                ["node", str(script), "--report", str(report_path)],
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertNotEqual(invalid.returncode, 0)
            issues = json.loads(invalid.stdout)["issues"]
            self.assertTrue(any("decisionOptions" in issue for issue in issues))
            self.assertTrue(any("recommendation" in issue for issue in issues))
            self.assertTrue(any("choiceImpact" in issue for issue in issues))

    def test_evaluation_report_is_validated_as_an_exact_complete_set(self):
        evaluator_root = SKILLS / "requirement-evaluator"
        evaluator = read(evaluator_root / "SKILL.md")
        script = evaluator_root / "scripts" / "validate-requirement-evaluation.mjs"
        self.assertIn("evaluation.schema.json", evaluator)
        self.assertIn("validate-requirement-evaluation.mjs", evaluator)
        self.assertTrue(script.exists())

        report = {
            "status": "passed",
            "score": 90,
            "grade": "B",
            "reviewRounds": [
                {"round": 1, "mode": "full", "scope": ["TR1"], "verdict": "passed"}
            ],
            "semanticGate": [
                {"id": f"SEM-{index:02d}", "passed": True}
                for index in range(1, 5)
            ],
            "scan": {
                "requiredRuleCount": 34,
                "completedRuleIds": [f"REQ-AI-{index:02d}" for index in range(1, 35)],
            },
            "redlines": [
                {"id": f"R{index}", "passed": True}
                for index in range(1, 5)
            ],
            "dimensions": {
                "structure": 90,
                "dfx": 90,
                "quality-standard": 90,
                "requirements": 90,
                "strategy": 90,
                "handoff": 90,
                "ai-native": 90,
            },
            "findings": [],
        }

        with tempfile.TemporaryDirectory() as temp_dir:
            report_path = Path(temp_dir) / "requirement-evaluation.json"
            report_path.write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
            valid = subprocess.run(
                ["node", str(script), "--report", str(report_path)],
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            self.assertEqual(valid.returncode, 0, valid.stdout + valid.stderr)

            report["semanticGate"][1]["id"] = "SEM-01"
            report["redlines"][1]["id"] = "R1"
            report_path.write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
            duplicated = subprocess.run(
                ["node", str(script), "--report", str(report_path)],
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            self.assertNotEqual(duplicated.returncode, 0)
            output = json.loads(duplicated.stdout)
            self.assertTrue(any("semanticGate" in issue for issue in output["issues"]))
            self.assertTrue(any("redlines" in issue for issue in output["issues"]))

    def test_pending_exemption_is_classified_by_meaning_location_and_status(self):
        evaluator = read(SKILLS / "requirement-evaluator" / "SKILL.md")
        gate = read(SKILLS / "requirement-evaluator" / "references" / "quality-gate.md")
        rules = load_json(
            SKILLS / "requirement-evaluator" / "references" / "quality-rules.json"
        )
        combined = "\n".join((evaluator, gate))
        for token in (
            "按内容性质判定",
            "落点与 confirmed Brief §5 对应",
            "[待确认：尚未提供]",
            "[待确认：尚未开展]",
            "即使写入 §5",
            "不得豁免",
        ):
            self.assertIn(token, combined)
        r3 = next(item for item in rules["redlines"] if item["id"] == "R3")
        self.assertIn("只有同时满足以下条件才豁免", r3["check"])
        self.assertIn("功能、范围、规则、异常、验收、DFX", r3["check"])
        req_ai_10 = next(item for item in rules["rules"] if item["id"] == "REQ-AI-10")
        self.assertIn("必须形成 finding", req_ai_10["check"])
        self.assertNotIn("无证据数字标记待确认", req_ai_10["check"])

    def test_no_legacy_artifacts_or_references(self):
        root = SKILLS / "cos-user-requirement"
        for path in (
            root / "templates" / "init-aireq-template.md",
            root / "references" / "source-atom-contract.md",
            root / "references" / "efs-contract.md",
            root / "references" / "clarification-protocol.md",
            SKILLS / "requirement-dfx-discovery" / "SKILL.md",
            SKILLS / "requirement-knowledge-discovery" / "SKILL.md",
        ):
            self.assertFalse(path.exists())
        plugin_text = "\n".join(
            read(path)
            for path in PLUGIN.rglob("*")
            if path.is_file()
            and "tests" not in path.parts
            and path.suffix.lower() in {".md", ".json", ".mjs"}
        )
        for token in (
            "init-aireq-template.md",
            "source-register.md",
            "requirement-atom-trace.md",
            "internal/efs.md",
            "sourceAtomContract",
            "efsContract",
            "dfxInitChecklists",
            "pipelineRouter",
        ):
            self.assertNotIn(token, plugin_text)

    def test_autorun_remains_dynamic(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        script = read(
            SKILLS / "cos-user-requirement" / "scripts" / "read-autorun-override.mjs"
        )
        metadata = frontmatter(main)
        self.assertEqual(metadata.get("allowed-tools"), "Read Grep Glob Write Edit Bash(node *)")
        self.assertEqual(metadata.get("allowedCommands"), "node **/*.mjs*")
        self.assertEqual(metadata.get("allowedPaths"), "**")
        self.assertIn("read-autorun-override.mjs", main)
        self.assertIn("autorun 最高优先级运行覆盖规则", script)
        self.assertIn("主流程作为用户决策代理", script)
        self.assertIn("[AUTORUN-SIMULATED]", script)

    def test_main_skill_style(self):
        main = read(SKILLS / "cos-user-requirement" / "SKILL.md")
        self.assertNotIn("**Core principle:**", main)
        self.assertNotIn("<HARD-GATE>", main)
        self.assertNotIn("## Completion", main)
        self.assertNotIn("## Resources", main)
        self.assertGreaterEqual(main.count("**⛔ 硬关卡 ——"), 3)
        self.assertRegex(main, r"(?m)^1\. \*\*[^*]+\*\*$")

    def test_execution_subskills_use_action_oriented_structure(self):
        names = (
            "discover-user-requirement-context",
            "prepare-requirement-brief",
            "plan-user-requirements",
            "execute-user-requirements",
            "requirement-evaluator",
        )
        legacy_sections = (
            "## Outcome",
            "## Input contract",
            "## Decision boundary",
            "## Procedure",
            "## Verification",
            "## Stop conditions",
            "**Core principle:**",
        )
        for name in names:
            body = read(SKILLS / name / "SKILL.md")
            with self.subTest(name=name):
                self.assertIn("## 目标", body)
                self.assertIn("## 返回", body)
                self.assertRegex(body, r"(?m)^1\. \*\*[^*]+\*\* ——")
                for section in legacy_sections:
                    self.assertNotIn(section, body)


if __name__ == "__main__":
    unittest.main()
