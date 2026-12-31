import json
import hashlib
import re
import subprocess
import tempfile
import unittest
from pathlib import Path


PLUGIN_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PLUGIN_ROOT.parents[1]
SKILLS = PLUGIN_ROOT / "skills"
AGENTS = PLUGIN_ROOT / "agents"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def canonical_sha256(value: object) -> str:
    payload = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return "sha256:" + hashlib.sha256(payload.encode("utf-8")).hexdigest()


def frontmatter(path: Path) -> dict[str, str]:
    text = read(path)
    if not text.startswith("---\n"):
        return {}
    result = {}
    for line in text.split("---\n", 2)[1].splitlines():
        if ":" in line:
            key, value = line.split(":", 1)
            result[key.strip()] = value.strip()
    return result


class PluginStructureTests(unittest.TestCase):
    def test_manifest_marketplace_and_config_versions_match(self):
        manifest = json.loads(read(PLUGIN_ROOT / ".claude-plugin" / "plugin.json"))
        config = json.loads(read(PLUGIN_ROOT / "cospowers.config.json"))
        marketplace = json.loads(read(REPO_ROOT / ".claude-plugin" / "marketplace.json"))
        entry = {item["name"]: item for item in marketplace["plugins"]}[manifest["name"]]
        self.assertEqual(manifest["name"], "cospowers-overall-design")
        self.assertEqual(manifest["version"], config["_version"])
        self.assertEqual(manifest["version"], entry["version"])
        self.assertEqual(entry["source"], "./plugins/cospowers-overall-design")
        codex_marketplace = json.loads(read(REPO_ROOT / ".codex-plugin" / "marketplace.json"))
        codex_entry = {item["name"]: item for item in codex_marketplace["plugins"]}[manifest["name"]]
        self.assertEqual(manifest["version"], codex_entry["version"])

    def test_skills_are_discoverable_with_one_user_entry(self):
        expected = {
            "cos-overall-design": True,
            "discover-overall-design-context": False,
            "plan-overall-design": False,
            "coordinate-overall-design-execution": False,
            "coordinate-overall-design-evaluation": False,
            "execute-overall-design": False,
            "repair-overall-design": False,
            "overall-design-evaluator": False,
        }
        found = {}
        for path in SKILLS.glob("*/SKILL.md"):
            meta = frontmatter(path)
            found[meta["name"]] = meta.get("user-invocable", "true") != "false"
        self.assertEqual(found, expected)

    def test_skills_with_dynamic_node_blocks_declare_node_permissions(self):
        dynamic_skills = []
        for path in SKILLS.glob("*/SKILL.md"):
            if re.search(r"```!\n\s*node ", read(path)):
                dynamic_skills.append(path)
                meta = frontmatter(path)
                with self.subTest(path=path):
                    self.assertEqual(meta.get("allowed-tools"), "Read Grep Glob Write Edit Bash(node *)")
                    self.assertEqual(meta.get("allowedCommands"), '"node **/*.mjs*"')
                    self.assertEqual(meta.get("allowedPaths"), '"**"')
        self.assertEqual(
            {path.parent.name for path in dynamic_skills},
            {"cos-overall-design"},
        )

    def test_json_files_parse_and_obsolete_stage_files_are_removed(self):
        for path in PLUGIN_ROOT.rglob("*.json"):
            with self.subTest(path=path):
                json.loads(read(path))
        root = SKILLS / "cos-overall-design"
        for path in (
            root / "templates" / "init-overall-design-template.md",
            root / "references" / "confirmed-scope-contract.md",
            root / "references" / "source-and-design-governance.md",
            SKILLS / "precheck-overall-design",
        ):
            self.assertFalse(path.exists())
        self.assertNotIn("confirmedScopeContract", json.loads(read(PLUGIN_ROOT / "cospowers.config.json"))["rules"])
        self.assertFalse(list(PLUGIN_ROOT.rglob("openai.yaml")))
        codex_manifest = json.loads(read(PLUGIN_ROOT / ".codex-plugin/plugin.json"))
        self.assertEqual(codex_manifest["name"], "cospowers-overall-design")
        claude_manifest = json.loads(read(PLUGIN_ROOT / ".claude-plugin/plugin.json"))
        self.assertEqual(codex_manifest["version"], claude_manifest["version"])
        self.assertEqual(codex_manifest["skills"], "./skills/")

    def test_plugin_description_matches_independent_foreground_execute(self):
        manifest = json.loads(read(PLUGIN_ROOT / ".claude-plugin" / "plugin.json"))
        self.assertIn("foreground", manifest["description"])
        self.assertNotIn("long-running Execute", manifest["description"])

    def test_scripts_take_the_stage_root_from_the_paths_module(self):
        """产物根只能来自 scripts/paths.mjs，活跃脚本不得自行拼接 .cospowers/docs。"""
        offenders = []
        for path in SKILLS.glob("*/scripts/*.mjs"):
            text = read(path)
            if ".cospowers/docs" in text or '".cospowers", "docs"' in text:
                offenders.append(str(path.relative_to(PLUGIN_ROOT)))
        self.assertEqual(offenders, [])

    def test_path_scripts_stay_blocked_without_a_project_root(self):
        """项目根不存在时必须走已定义的阻塞分支，不能退化成未捕获异常。"""
        brief_script = SKILLS / "cos-overall-design" / "scripts" / "validate-design-brief.mjs"
        output_script = SKILLS / "execute-overall-design" / "scripts" / "validate-overall-design-output.mjs"
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            self.assertFalse((root / ".cospowers").exists())

            brief = subprocess.run(
                ["node", str(brief_script), "--tr2", "tr2", "--trd", "trd.md"],
                capture_output=True, text=True, encoding="utf-8", cwd=root,
            )
            self.assertEqual(brief.returncode, 2, brief.stdout + brief.stderr)
            self.assertIsNone(json.loads(brief.stderr)["path"])

            output = subprocess.run(
                ["node", str(output_script), "--brief", "design-brief.md", "--output", "out"],
                capture_output=True, text=True, encoding="utf-8", cwd=root,
            )
            self.assertEqual(output.returncode, 2, output.stdout + output.stderr)
            payload = json.loads(output.stderr)
            self.assertEqual(payload["status"], "blocked")
            self.assertEqual(payload["blockingConditions"][0]["code"], "DESIGN-PROJECT")


class MainFlowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.main = read(SKILLS / "cos-overall-design" / "SKILL.md")

    def test_final_review_keeps_transition_and_directly_edits_formal_artifacts(self):
        contract = "进入评审与收尾后，之前的阶段流程结束。用户明确提出修改时，主流程只澄清本次修改，直接修改正式总体设计产物，展示修改结果并继续等待用户指令；不创建 finding，不修改既有 Evaluation，不重新进入 Plan、Execute 或 Evaluation。"
        self.assertIn("## 评审与收尾", self.main)
        self.assertIn(contract, self.main)
        self.assertIn(contract, read(REPO_ROOT / "docs" / "standards" / "overall-design-stage-flow.md"))
        self.assertIn("加载 `cospowers-module-design:cos-module-design` 进入模块设计", self.main)
        tools = frontmatter(SKILLS / "cos-overall-design" / "SKILL.md").get("allowed-tools", "")
        self.assertIn("Write", tools)
        self.assertIn("Edit", tools)

    def test_main_uses_project_context_without_scope_ledger(self):
        for obsolete in (
            "init-overall-design",
            "discovery-context.md",
            "confirmed-design-scope.md",
            "建立追踪基线",
            "content_revision",
            "evaluation_revision",
        ):
            self.assertNotIn(obsolete, self.main)
        self.assertIn("cospowers-overall-design:discovery", self.main)
        self.assertIn("`internal/project-context.md` 的唯一写者", self.main)
        self.assertIn("文件路径和覆盖摘要", self.main)
        self.assertIn("再完整读取该文件", self.main)
        self.assertIn("`sufficient`", self.main)
        self.assertIn("`partial`", self.main)
        self.assertIn("`blocked`", self.main)
        self.assertIn("不把项目地图内容复制进 TRD", self.main)

    def test_design_brief_baseline_and_decision_gate_are_confirmed_before_plan(self):
        trd = self.main.index("2. **创建、澄清并确认 TRD 与承接基线**")
        baseline = self.main.index("**建立 REQ 承接基线**")
        plan = self.main.index("3. **完整分析并生成 Plan**")
        execute = self.main.index("4. **并发编写总体设计与 OpenAPI**")
        self.assertLess(trd, baseline)
        self.assertLess(baseline, plan)
        self.assertLess(trd, plan)
        self.assertLess(plan, execute)
        self.assertIn("§1 枚举全部目标 `REQ-XXX`", self.main)
        self.assertIn("§2 只记录风险矩阵的确认修订和覆盖范围", self.main)
        self.assertIn("传入上述已绑定绝对路径（包含固定 `planPath`）、当前 `round`", self.main)
        self.assertIn("`planPath = stageRoot/internal/overall-design-plan.md`", self.main)
        self.assertIn("Design Brief 确认后成为 PEV 的前向需求权威", self.main)
        plan_skill = read(SKILLS / "plan-overall-design" / "SKILL.md")
        self.assertIn("skills/plan-overall-design/scripts/selfcheck-overall-design-plan.mjs", plan_skill)
        self.assertIn("不得读取校验器源码", plan_skill)
        self.assertIn("禁止无范围 Read 或完整读取 TRD", plan_skill)
        self.assertNotIn("scripts/check-overall-design-plan.mjs", self.main)
        self.assertNotIn("selfcheck-overall-design-plan.mjs", self.main)
        self.assertIn("| `passed` | Plan 已通过自身确定性校验；更新 Brief §3，完成下述检查点失效后进入 Execute |", self.main)
        self.assertIn("| `revision_required` | Plan 已通过自身确定性校验", self.main)
        self.assertIn("按 `revisionItems.owner` 关闭问题", self.main)
        self.assertIn("Plan 自检的机械错误由原 Plan 在返回前自行关闭", self.main)

    def test_plan_paths_are_bound_once_without_search_fallback(self):
        plan = read(SKILLS / "plan-overall-design" / "SKILL.md")
        flow = read(REPO_ROOT / "docs" / "standards" / "overall-design-stage-flow.md")
        for token in (
            "**绑定 Plan 路径**",
            "只读取 `${CLAUDE_PLUGIN_ROOT}/cospowers.config.json`",
            "overallDesignTemplatePath = ${projectRoot}/<templates.overall-design>",
            "openapiTemplatePath = ${projectRoot}/<templates.openapi>",
            "authoringRulesPath = ${projectRoot}/<rules.authoring>",
            "`outputDir` 唯一绑定为当前 confirmed `trdPath` 所在 `technical-requirements-design/` 的直接父目录",
            "不得使用 Glob、`ls`、递归搜索、同义路径猜测或其他目录兜底",
        ):
            self.assertIn(token, self.main)
        self.assertIn("这些路径必须由主流程预先绑定为绝对路径", plan)
        self.assertIn("不能重新扫描或选择最新输出目录", flow)

    def test_run_output_directory_contains_trd_and_all_formal_deliverables(self):
        for token in (
            "`stageRoot/output/YYYY-MM-DD-<project>/`",
            "本次 TRD 固定放在其 `technical-requirements-design/` 子目录",
            "日期目录属于整套总体设计输出",
            "不得放在 `technical-requirements-design/` 之下",
            "不得把 index、ch02～ch07 或 OpenAPI 写到 `stageRoot/output/` 根目录",
            "不允许再嵌套日期目录",
        ):
            self.assertIn(token, self.main)

    def test_plan_revision_cannot_bypass_confirmed_authority(self):
        flow = read(REPO_ROOT / "docs" / "standards" / "overall-design-stage-flow.md")
        plan = read(SKILLS / "plan-overall-design" / "SKILL.md")
        for token in (
            "`owner: main` 由主流程处理",
            "仓库事实缺口按“核实设计事实”调用 Explore 并登记",
            "需要设计结论时更新并确认 TRD/Brief",
            "只补充证据时在同一 Plan round 重跑 P",
            "设计语义变化时按 Plan round 门槛递增",
        ):
            self.assertIn(token, self.main)
        for token in (
            "revisionItems",
            "RI-NNN",
            "owner: main",
            "problem:",
            "evidence:",
            "affectedRefs:",
            "recommendation:",
        ):
            self.assertIn(token, plan)
        self.assertIn("PEV 修订合同", flow)
        self.assertIn("只补充证据且不改变", flow)
        self.assertIn("改变任何设计语义时，更新并重新确认 TRD/Brief，递增 Plan round", flow)

    def test_grill_with_docs_is_stage_neutral_and_overall_design_preserves_its_policy(self):
        master_skills = REPO_ROOT / "plugins/cospowers-master/skills"
        combined = read(master_skills / "grill-with-docs" / "SKILL.md")
        domain = read(master_skills / "domain-modeling" / "SKILL.md")
        self.assertIn("cospowers-master:grilling", combined)
        self.assertIn("cospowers-master:domain-modeling", combined)
        self.assertIn("必须使用 Skill 工具分别完整加载", combined)
        self.assertIn("完整正文未同时进入当前上下文时不得继续", combined)
        self.assertIn("决定所有者、交互方式、持久化载体和完成条件", combined)
        self.assertIn("是否需要用户确认、是否可以代理决定、是否应交给后续阶段，均由调用方判定", combined)
        for token in ("CONTEXT.md", "ADR", "独立设计树"):
            self.assertIn(token, combined)
        self.assertNotIn("只有一个合规候选", combined)
        self.assertNotIn("多个候选在已检查效果上等价时仍由用户选择", combined)
        confirmation = next(line for line in self.main.splitlines() if "**确认方案**" in line)
        for token in ("未启用 `autorun`", "只有一个合规候选也须确认", "多个候选效果等价", "用户选择", "排除出系统级决定", "明确交给 Plan"):
            self.assertIn(token, confirmation)
        self.assertIn("不另建 `CONTEXT.md`、ADR、独立设计树或其他旁路产物", self.main)
        self.assertIn("不得自行创建", domain)
        self.assertIn("均由调用阶段的决定所有权和门禁规则定义", domain)
        self.assertNotIn("只有会改变目标语义的选择才交给用户", domain)

    def test_input_and_discovery_search_boundaries_are_explicit(self):
        discovery = read(SKILLS / "discover-overall-design-context" / "SKILL.md")
        self.assertIn("不得改拼目录名、扫描同级或递归搜索工作区", self.main)
        self.assertIn("不得搜索其他配置文件", self.main)
        self.assertIn("不创建 TaskCreate、TaskUpdate", self.main)
        self.assertIn('node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"', discovery)
        self.assertIn("不自行向上查找项目根或改拼路径", discovery)

    def test_design_brief_requires_one_primary_disposition_and_safe_table_cells(self):
        template = read(SKILLS / "cos-overall-design" / "templates" / "design-brief-template.md")
        self.assertIn("每行只能填写一个主处置", template)
        self.assertIn("不得用分号拼接多个处置值", template)
        self.assertIn("字面量 `|` 必须转义", template)
        self.assertIn("正文不得出现任何上游阶段简称、上游章节文件名或阶段目录", template)
        self.assertIn("正文不得出现字面 `TR1`、`TR2`", self.main)
        self.assertIn("不得使用 `REQ-001~008` 等范围缩写", template)
        self.assertIn("状态必须精确填写 `confirmed`", template)

    def test_process_evidence_is_truthful_and_deferred_to_evaluator(self):
        closure = next(line for line in self.main.splitlines() if "**补齐正文**" in line)
        for token in ("过程材料如实记录", "不专门追问或伪造", "由 V 判断其适用性"):
            self.assertIn(token, closure)
        self.assertIn("过程信息如实记录", self.main)
        self.assertIn("owner: main", self.main)

    def test_plan_rounds_and_gap_collection_are_explicit(self):
        plan = read(SKILLS / "plan-overall-design" / "SKILL.md")
        self.assertIn("不做独立预检", plan)
        self.assertIn("最后一次性返回所有已发现问题", plan)
        self.assertIn("不为了穷举问题重新审计设计", plan)
        self.assertIn("不向用户提问", plan)
        self.assertIn("进入 Execute", self.main)
        self.assertIn("Plan 文件未处于 `status: valid`", self.main)
        self.assertIn("仅在 P 返回 `passed`、Plan 为 `status: valid` 且修订项全部关闭后执行", self.main)

    def test_design_brief_validation_and_confirmation_gate_exist(self):
        self.assertIn("${CLAUDE_PLUGIN_ROOT}/skills/cos-overall-design/templates/design-brief-template.md", self.main)
        self.assertIn("`templates.trd`", self.main)
        self.assertIn("validate-design-brief.mjs", self.main)
        self.assertIn("--trd <本次架构型或特性型TRD文件>", self.main)
        self.assertIn("将 Design Brief 的 `review_status` 置为精确值 `confirmed`", self.main)
        self.assertIn("§2 的覆盖列逐个枚举全部 `REQ-XXX`", self.main)
        self.assertIn("随后以相同 `--tr2`、`--trd` 参数重跑校验", self.main)
        self.assertEqual(self.main.count("**⛔ 硬关卡"), 3)

    def test_trd_templates_require_risk_applicability_decision_matrix(self):
        template_root = REPO_ROOT / "plugins/cospowers-master/templates/3-overall-design/design/overall-design/technical-requirements-design"
        for filename in ("1-1-架构技术需求设计.md", "1-2-特性技术需求设计.md"):
            template = read(template_root / filename)
            self.assertIn("REQ 风险、适用性与设计决策矩阵", template)
            self.assertIn("每条目标 REQ 至少填写一行", template)
            for column in (
                "风险等级与依据",
                "适用设计维度及裁剪依据",
                "Plan 前必须关闭的系统级决定",
                "已确认结论、处置与依据",
                "可留给 Plan 的落实细节",
                "TRD 精确落点",
            ):
                self.assertIn(column, template)
            self.assertIn("`L1 | L2 | L3`", template)
            self.assertIn("强制为 `L3`", template)

    def test_evaluator_owners_and_round_limit_are_explicit(self):
        for owner in ("owner: main", "owner: execute"):
            self.assertIn(f"`{owner}`", self.main)
        self.assertIn("非阻塞 finding 只作为 advisory", self.main)
        coordinator = read(SKILLS / "coordinate-overall-design-evaluation" / "SKILL.md")
        self.assertIn("固定八分区只用于并发和增量复用", coordinator)
        self.assertIn("12 项 `SYS-*` 检查与 `R1`～`R3` 三条红线", self.main)
        self.assertIn("reuse --round <round>", coordinator)
        self.assertIn("需要设计结论时更新并确认 TRD/Brief，再进入增量 Plan", self.main)
        self.assertIn("Plan round 已为 4 时停止自动恢复", self.main)
        self.assertIn("最多执行三轮设计质量评估", self.main)
        self.assertIn("第 4 轮证据闭环复评", self.main)
        self.assertIn("技术性重试不消耗轮次", self.main)

    def test_main_uses_stage_style(self):
        for removed in ("## Inputs", "## Process", "## Completion", "## Resources", "## Decision authority"):
            self.assertNotIn(removed, self.main)
        self.assertNotIn("<HARD-GATE>", self.main)
        self.assertNotIn("| 主体 | 职责与边界 |", self.main)
        self.assertNotIn("| 产物 | 唯一写者 |", self.main)

    def test_autorun_contract_is_still_loaded(self):
        script = SKILLS / "cos-overall-design" / "scripts" / "read-autorun-override.mjs"
        self.assertIn("read-autorun-override.mjs", self.main)
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / ".cospowers").mkdir()
            config = root / ".cospowers" / "stage-config.json"
            config.write_text('{"autorun": true}', encoding="utf-8")
            output = subprocess.run(["node", str(script)], cwd=root, check=True, capture_output=True, text=True, encoding="utf-8").stdout
            self.assertIn("<OVERRIDE>", output)
            self.assertIn("主流程作为用户决策代理", output)
            config.write_text('{"autorun": false}', encoding="utf-8")
            output = subprocess.run(["node", str(script)], cwd=root, check=True, capture_output=True, text=True, encoding="utf-8").stdout
            self.assertEqual(output, "")
        self.assertIn("主流程提问后收到新的用户消息", self.main)
        self.assertIn("展示问题后立即结束当前回合", self.main)
        self.assertIn("不得视为用户结论", self.main)

    def test_named_coordinators_are_foreground_and_have_declared_leaves(self):
        expected = {
            "discovery": {
                "skill": "discover-overall-design-context",
                "children": {"Explore"},
            },
            "plan": {
                "skill": "plan-overall-design",
                "children": set(),
            },
            "execute": {
                "skill": "execute-overall-design",
                "children": set(),
            },
            "execute-coordinator": {
                "skill": "coordinate-overall-design-execution",
                "children": {"execute"},
            },
            "repair": {
                "skill": "repair-overall-design",
                "children": {"execute"},
            },
            "evaluator": {
                "skill": "overall-design-evaluator",
                "children": set(),
            },
            "evaluation-coordinator": {
                "skill": "coordinate-overall-design-evaluation",
                "children": {"evaluator"},
            },
        }
        for name, contract in expected.items():
            body = read(AGENTS / f"{name}.md")
            with self.subTest(name=name):
                self.assertIn(f"skills: {contract['skill']}", body)
                declared = set()
                if "派发内置 Explore" in body or "调用内置 Explore" in body:
                    declared.add("Explore")
                if "cospowers-overall-design:execute" in body:
                    declared.add("execute")
                if "cospowers-overall-design:evaluator" in body:
                    declared.add("evaluator")
                self.assertEqual(declared, contract["children"])
                caller = read(SKILLS / "coordinate-overall-design-evaluation" / "SKILL.md") if name == "evaluator" else self.main
                self.assertIn(f"cospowers-overall-design:{name}", caller)

        self.assertEqual(
            {path.stem for path in AGENTS.glob("*.md")},
            {
                "discovery",
                "knowledge-search",
                "plan",
                "execute",
                "execute-coordinator",
                "repair",
                "evaluator",
                "evaluation-coordinator",
            },
        )

    def test_all_agent_calls_are_foreground_without_async_recovery(self):
        stage_text = "\n".join(
            [read(path) for path in SKILLS.glob("*/SKILL.md")]
            + [read(path) for path in AGENTS.glob("*.md")]
            + [read(REPO_ROOT / "docs" / "standards" / "overall-design-stage-flow.md")]
        )
        for forbidden in (
            "run_in_background=true",
            "Monitor",
            "TaskOutput",
            ".output",
            "agentId",
            "invocationId",
            "长期 Execute",
            "长期 subagent",
            "原 Execute",
            "`close`",
        ):
            self.assertNotIn(forbidden, stage_text)
        self.assertNotIn("cospowers-overall-design:explore", stage_text)
        self.assertIn('subagent_type="Explore"', stage_text)
        self.assertIn("同一模型回合", stage_text)
        self.assertNotIn("async_launched", stage_text)
        self.assertNotIn("Async agent launched successfully", stage_text)

    def test_every_agent_bounds_turns_and_requires_foreground_explore(self):
        expected_turns = {
            "discovery": 60,
            "plan": 40,
            "execute": 100,
            "execute-coordinator": 60,
            "repair": 60,
            "evaluator": 25,
            "evaluation-coordinator": 60,
        }
        for name, limit in expected_turns.items():
            meta = frontmatter(AGENTS / f"{name}.md")
            with self.subTest(agent=name):
                self.assertEqual(meta.get("maxTurns"), str(limit))
                self.assertEqual(meta.get("background"), "false")

        for name in ("discovery",):
            body = read(AGENTS / f"{name}.md")
            with self.subTest(agent=name):
                self.assertIn("显式传入 `run_in_background: false`", body)
                self.assertNotIn("省略 `run_in_background`", body)
        for path in (SKILLS / "cos-overall-design" / "SKILL.md",):
            with self.subTest(evidence_concurrency=str(path)):
                self.assertIn("最多并发 5 个", read(path))

        for name in (
            "cos-overall-design",
            "discover-overall-design-context",
            "repair-overall-design",
        ):
            body = read(SKILLS / name / "SKILL.md")
            with self.subTest(skill=name):
                self.assertIn("`run_in_background: false`", body)
                self.assertNotIn("省略 `run_in_background`", body)
        self.assertIn("不调度其他 Agent", read(AGENTS / "execute.md"))

        flow = read(REPO_ROOT / "docs" / "standards" / "overall-design-stage-flow.md")
        self.assertIn("内置 Explore 没有本地 Agent 定义", flow)
        self.assertIn("每次调用必须显式传入 `run_in_background: false`", flow)
        self.assertIn("每个命名 agent 声明 `maxTurns`", flow)
        main = read(SKILLS / "cos-overall-design" / "SKILL.md")
        self.assertIn("不使用 Sleep 或轮询", main)
        self.assertIn("不调度其他 Agent", read(AGENTS / "plan.md"))
        self.assertIn("不调用 Explore", read(SKILLS / "plan-overall-design" / "SKILL.md"))

    def test_plan_is_unified_and_coordinator_dispatches_file_owner_executes(self):
        plan = read(SKILLS / "plan-overall-design" / "SKILL.md")
        execute = read(SKILLS / "execute-overall-design" / "SKILL.md")
        coordinator = read(SKILLS / "coordinate-overall-design-execution" / "SKILL.md")
        self.assertIn("规划由本 Plan 统一完成，不委派规划分片", plan)
        self.assertNotIn("plan-shard", plan)
        self.assertIn("八个任务行和空的 `## Work Units` 表", plan)
        self.assertIn("ch02～ch07、唯一 OpenAPI 和 index 各占一行", plan)
        self.assertIn("只能位于该 point 独占的正式文件", plan)
        self.assertIn("index 是唯一汇聚项，直接依赖 ch02～ch07 与 OpenAPI 的全部规划项", plan)
        self.assertIn("每次调用只完成一个封闭任务", execute)
        self.assertIn("只写该 point 的唯一 `ownedPath`", execute)
        self.assertIn('subagent_type="cospowers-overall-design:execute-coordinator"', self.main)
        self.assertNotIn('subagent_type="cospowers-overall-design:execute"', self.main)
        self.assertNotIn("readyPlanItems", self.main)
        self.assertIn("readyPlanItems", coordinator)
        self.assertIn('通过 `Agent` 工具前台调用 `subagent_type="cospowers-overall-design:execute"`', coordinator)
        self.assertIn("一个完整 `readyPlanItem`", coordinator)
        self.assertIn("`targetAnchors`", coordinator)
        self.assertIn("`runtimeBindings` 必须完整", coordinator)
        self.assertIn("不得摘要、改写或追加读取指令", coordinator)
        self.assertNotIn("cospowers-overall-design:writer", execute)
        self.assertIn("Execute 信任 Plan 已完成自身确定性校验", self.main)
        self.assertNotIn("selfcheck-overall-design-plan.mjs", execute)
        for obsolete in ('subagent_type="cospowers-overall-design:integrator"', 'subagent_type="Explore"'):
            self.assertNotIn(obsolete, execute)


class SubskillContractTests(unittest.TestCase):
    def test_plan_checkpoints_and_truncation_recovery_contract(self):
        plan = read(SKILLS / "plan-overall-design" / "SKILL.md")
        main = read(SKILLS / "cos-overall-design" / "SKILL.md")
        skeleton = plan.split("### 3.", 1)[1].split("### 4.", 1)[0]
        self.assertIn("status: building", skeleton)
        self.assertIn("写入成功后才读取 Brief", skeleton)
        self.assertIn("立即调用 Write/Edit 写入 `Work Units`", plan)
        self.assertIn("禁止无范围 Read 或完整读取 TRD", plan)
        self.assertIn("字段未补齐的工作单元", plan)
        self.assertIn("步骤 2 已确定需要全量重建", skeleton)
        for token in ("正常续写或增量修订", "跳过骨架创建", "不清空已有表格"):
            self.assertIn(token, skeleton)
        self.assertIn("首次规划及其续写", plan)
        self.assertIn("已有完整 Plan 的增量规划及其续写", plan)
        impact = plan.split("**Incremental Impact**", 1)[1].split("**Work Units**", 1)[0]
        self.assertNotRegex(impact, r"`round=1`[^\n]*全部")
        self.assertIn("本 Skill 规定的输入或自检阻塞条件", plan.split("## 返回", 1)[1])
        recovery = next(line for line in main.splitlines() if "| 返回不完整或没有合法最终状态 |" in line)
        for token in ("原绑定", "round", "增量信息", "失败原因", "新建一次 P 调用", "有检查点就续写", "新调用仍失败则报告 `blocked`"):
            self.assertIn(token, recovery)
        self.assertIn("不得用 `SendMessage`、resume 或恢复旧实例", main)

    def test_openapi_work_units_persist_before_later_schema_inputs(self):
        plan = read(SKILLS / "plan-overall-design" / "SKILL.md")
        execute = read(SKILLS / "execute-overall-design" / "SKILL.md")
        self.assertIn("每个接口（path + HTTP method）一个 WU", plan)
        self.assertIn("不把多个接口合入一个 WU", plan)
        self.assertIn("接口允许引用后续 schema WU 将定义的 `$ref`", execute)
        self.assertIn("不先读取后续 WU 的权威、EV、模板或规则", execute)
        self.assertIn("全部 WU 写完后统一检查 `$ref` 均可解析", execute)
        self.assertIn("不在开局完整读取模板和规范", execute)
        self.assertIn("不改用 Bash、`sed` 等工具重复取回同一内容", execute)
        self.assertIn("不用 `cut` 或按列截断缩短输入", execute)
        self.assertIn("返回 `blocked`，在 `details` 写明 WU、缺失输入和已写位置", execute)

    def test_discovery_persists_non_authoritative_breadth_map(self):
        body = read(SKILLS / "discover-overall-design-context" / "SKILL.md")
        for token in (
            "收集总体设计上下文",
            "整理信息",
            "补充缺失信息",
            "规范名称、别名、业务域、职责、模块类型、主要技术栈、代码根、主要上下游、架构入口和 API 入口",
            "如果 KB 已覆盖五项必需内容，不调用 Explore",
            "不要包含本次 TR2、REQ 或需求相关的调查方向",
            "Discovery 不读取或调查本次 TR2、REQ、参考要求、候选方案或未来实现链路",
            "只有本 Skill 可以写 `stageRoot/internal/project-context.md`",
            "该文件只供主流程和 Plan 了解项目结构及现有名称",
            "不是正式需求或设计的权威来源，也不是 Evidence Registry 或 Execute 输入",
            "已成功写入且可读",
        ):
            self.assertIn(token, body)
        self.assertNotIn("discovery-context.md", body)
        self.assertNotIn("init", body.lower())
        self.assertIn('subagent_type="Explore"', body)
        self.assertNotIn("cospowers-overall-design:explore", body)
        self.assertIn("不重新委派同一任务", body)
        self.assertIn("不得自行进行开放式代码搜索", body)
        self.assertIn("Plan 只使用 TRD 已引用的 fresh Evidence", body)
        self.assertIn("事实不足时，按 PEV 修订合同返回 `revision_required + owner: main`", body)
        self.assertNotIn("cospowers-overall-design:challenger", body)
        self.assertFalse((AGENTS / "challenger.md").exists())
        self.assertIn("skills: discover-overall-design-context", read(AGENTS / "discovery.md"))
        self.assertIn("只有本 Skill 可以写 `stageRoot/internal/project-context.md`", body)
        self.assertIn("Discovery 不写 `internal/evidence-registry.json`", body)
        self.assertIn("设计未引用的信息只保留在 `internal/project-context.md`", body)
        self.assertIn("相对路径以 `projectRoot` 为基准", body)
        self.assertIn("如果已配置且可以加载 `kb.skill`，直接查询该 Skill", body)
        self.assertIn("如果 `kb.localPath` 可读，读取该路径", body)
        self.assertIn("如果两者都不可用，使用 Explore 收集仓库概览", body)
        self.assertIn("不切换到另一个 KB 来源", body)
        self.assertIn("KB 信息可作为现有系统事实使用", body)
        self.assertIn("KB 与代码冲突时，以代码为准，并记录冲突和双方来源", body)
        self.assertIn("共享组件、API 概览、数据模型入口、已知故障模式或排障信息", body)
        self.assertIn("缺少这些附加内容不算缺失，不为此调用 Explore", body)
        self.assertIn("## KB 附加架构知识", body)

    def test_evidence_registry_distinguishes_behavior_facts_from_navigation(self):
        main = read(SKILLS / "cos-overall-design" / "SKILL.md")
        plan = read(SKILLS / "plan-overall-design" / "SKILL.md")
        evaluator = read(SKILLS / "overall-design-evaluator" / "SKILL.md")
        contract = read(SKILLS / "cos-overall-design" / "references" / "evidence-registry.md")
        for token in (
            "TRD 或正式设计使用影响设计内容的仓库现状行为时",
            "没有被设计使用的事实不登记",
            "仅作为项目地图或写作规划导航的路径、目录、文件名、符号名、测试文件名",
            "只按本轮使用的 TRD 正文实际引用 ID 定向读取 Registry",
            "全部规划项均为 `-` 也合法",
            "用户决定、TRD 目标方案、模板、规则",
            "Discovery 不批量写 Registry",
        ):
            self.assertIn(token, contract)
        citation = next(line for line in main.splitlines() if "**职责边界**" in line)
        for token in ("只登记设计采用的仓库事实", "EV 校验通过后才在 TRD 引用", "未采用线索不登记"):
            self.assertIn(token, citation)
        self.assertIn("Evidence Registry 不完整读取", plan)
        self.assertIn("不调查设计事实", plan)
        self.assertIn("Plan 和 Execute 均只读", contract)
        self.assertIn("不读取 TR2、Design Brief、Plan、Evidence Registry 或源码", evaluator)
        self.assertTrue((SKILLS / "cos-overall-design" / "scripts" / "validate-evidence-registry.mjs").exists())

    def test_plan_uses_closed_inputs_without_helper_artifacts(self):
        plan = read(SKILLS / "plan-overall-design" / "SKILL.md")
        flow = read(REPO_ROOT / "docs" / "standards" / "overall-design-stage-flow.md")
        self.assertFalse((SKILLS / "plan-overall-design" / "scripts" / "prepare-overall-design-plan-input.mjs").exists())
        for token in (
            "按 Brief §1 的顺序分批读取",
            "每批最多 20 条 REQ",
            "写入成功后才读取 Brief",
            "八个任务行和空的 `## Work Units` 表",
            "不得完整读取 OpenAPI 模板",
            "先 Grep 定位，再用带 offset/limit 的 Read",
            "完整读取一次 `projectContextPath`",
            "Evidence Registry 不完整读取",
            "不得在开局批量读取全部输入",
            "不得建立辅助输入包",
        ):
            self.assertIn(token, plan)
        self.assertIn("不建立辅助输入包", flow)

    def test_plan_has_progressive_input_and_later_round_authority_handling(self):
        body = read(SKILLS / "plan-overall-design" / "SKILL.md")
        for token in (
            "§1 是自包含的 REQ 义务",
            "禁止无范围 Read 或完整读取 TRD",
            "不得因旧工具结果被清理而重读完整文件",
            "不调用 Explore",
            "不重新比较方案或核实 TRD 是否正确",
            "不向用户提问",
            "`trdPath`、`briefPath`、`registryPath` 和 `outputDir`",
            "不作为 Execute 输入",
            "用户需求、系统需求",
            "未命中项原样保留",
            "status: valid | revision_required",
            "RI-NNN",
            "owner: main",
            "完整 Plan 写入后，由当前 Plan 自行运行确定性校验",
        ):
            self.assertIn(token, body)
        for obsolete in ("Q-NNN", "needs_user_decision", "awaiting_user_decision"):
            self.assertNotIn(obsolete, body)
        self.assertNotIn("confirmed-design-scope.md", body)
        self.assertNotIn("discovery-context.md", body)
        self.assertNotIn("TR2 目录:", body)

    def test_plan_keeps_execution_handoff_without_persisting_runtime_bindings(self):
        body = read(SKILLS / "plan-overall-design" / "SKILL.md")
        template = read(SKILLS / "plan-overall-design" / "templates" / "overall-design-plan-template.md")
        self.assertIn("(templates/overall-design-plan-template.md)", body)
        main = read(SKILLS / "cos-overall-design" / "SKILL.md")
        for token in (
            "Plan 不记录运行绑定路径",
            "主流程直接把已绑定路径交给 Execute 进度脚本",
            "| 规划项 ID | 关联 REQ | 写作动作 | 权威引用 | 正式产物落点 | 依赖项 | Evidence ID | 完成条件 | 状态 |",
            "| 工作单元 ID | 规划项 ID | 关联 REQ | 写作范围 | 写入位置 | 权威引用 | Evidence ID | 完成条件 |",
            "## Incremental Impact",
            "changedPlanItemIds",
            "invalidatedPlanItemIds",
            "每项使用唯一 `P-NNN`",
            "合计覆盖 Brief §1 的全部 REQ、index、ch02～ch07、唯一 OpenAPI",
            "| Revision ID | Owner | 关联 REQ | 直接影响规划项 |",
            "blocked_by_revision",
            "invalidated_by P-NNN",
            "完整 Plan 写入后，由当前 Plan 自行运行确定性校验",
        ):
            self.assertIn(token, body + template)
        for obsolete_binding in ("confirmed TRD 路径:", "Design Brief 路径:", "Evidence Registry 路径:", "正式输出目录:"):
            self.assertNotIn(obsolete_binding, body)
        self.assertNotIn("`Project Context 路径: internal/project-context.md`", body)
        self.assertIn("任何 round 的同轮重跑都必须携带本轮实际变化", main)
        self.assertIn("后两个字段始终存在，无增量时为空列表", body)
        self.assertIn("不论当前 round", body)
        self.assertIn("不做独立预检", body)
        self.assertIn("不向用户提问", body)
        for removed_section in ("## 章节蓝图", "## OpenAPI 计划", "## REQ 覆盖矩阵", "## Closed Evidence"):
            self.assertNotIn(removed_section, body)
        self.assertNotIn("Design Brief 路径或“首轮尚未创建”", body)
        self.assertFalse((AGENTS / "plan-shard.md").exists())

    def test_execute_selects_rules_from_confirmed_dfx_applicability(self):
        main = read(SKILLS / "cos-overall-design" / "SKILL.md")
        execute = read(SKILLS / "execute-overall-design" / "SKILL.md")
        progress = read(SKILLS / "execute-overall-design" / "scripts" / "manage-execute-progress.mjs")
        for token in (
            "ch06 可以读取任务附带的 DFX `rulePaths`",
            "confirmed TRD / Design Brief > Plan > DFX 规则 > 模板示例",
            "不得从规则直接新增或改变指标、阈值、SLA、保留时长、告警等级、演练频率",
            "其他条目忽略，不写入正文，也不形成修订项",
            "规则与 confirmed 权威不一致时按权威写入",
            "OpenAPI 只读取其 `rulePaths` 中的 API 与 OpenAPI 规范",
        ):
            self.assertIn(token, execute)
        dfx_reference = next(line for line in main.splitlines() if "**DFX 参考**" in line)
        for token in ("与本次 REQ 相关", "设计期条目", "不可读时跳过", "无需逐条处置规则"):
            self.assertIn(token, dfx_reference)
        self.assertNotIn("DFX 规则提出但权威未处置", main)
        for token in ('"安全.md"', '"性能.md"', '"API开发规范.md"', '"OpenAPI文档规范.md"'):
            self.assertIn(token, progress)
        self.assertIn("readOverallDesignPlanForExecution", progress)
        self.assertNotIn("selfcheckOverallDesignPlan", progress)

    def test_plan_rounds_update_only_affected_writing_dag(self):
        main = read(SKILLS / "cos-overall-design" / "SKILL.md")
        plan = read(SKILLS / "plan-overall-design" / "SKILL.md")
        flow = read(REPO_ROOT / "docs" / "standards" / "overall-design-stage-flow.md")

        for token in (
            "`planPath` 不存在时：仅允许 `round=1`",
            "不论当前 round",
            "`round>=2` 但 `planPath` 不存在",
            "changedAuthorityRefs",
            "沿写作依赖更新下游",
            "未命中项原样保留",
            "仅修改格式、状态说明或无关文字不得使 point 失效",
            "静默从头规划",
        ):
            self.assertIn(token, plan)
        self.assertIn("Plan 自检的机械错误由原 Plan 在返回前自行关闭", main)
        self.assertIn("待 Plan 修订的 `revisionItems`", main)
        self.assertIn("Plan 自身修正和技术性 `blocked` 使用同一 round", main)
        self.assertIn("invalidate --points <Brief中累计待处理的失效规划项>", main)
        self.assertIn("不论当前 round，都以 `changedAuthorityRefs` 和 `revisionItems.affectedRefs`", flow)
        self.assertIn("只更新这些项及其写作依赖", flow)

    def test_execute_plan_revision_has_precise_invalidation_refs(self):
        main = read(SKILLS / "cos-overall-design" / "SKILL.md")
        plan = read(SKILLS / "plan-overall-design" / "SKILL.md")
        execute = read(SKILLS / "execute-overall-design" / "SKILL.md")
        flow = read(REPO_ROOT / "docs" / "standards" / "overall-design-stage-flow.md")
        contract = read(SKILLS / "cos-overall-design" / "references" / "pev-revision-contract.md")
        for body in (plan, flow, contract):
            self.assertIn("revisionItems", body)
            self.assertIn("affectedRefs", body)
        self.assertIn("`owner: plan` 的修订项必须给出受影响 P-NNN 或 REQ", plan)
        self.assertIn("消费全部修订项并修正命中的写作闭包", plan)
        self.assertIn("不得把命中项原样保留或仅重跑自检", plan)
        self.assertIn("不得据此修改 TRD/Brief 或要求用户重新决定", plan)
        self.assertIn("changedAuthorityRefs", main)
        self.assertIn("待 Plan 修订的 `revisionItems`", main)
        self.assertIn("Plan round 已为 4 时停止自动恢复", main)
        self.assertIn("已为 4 时停止自动恢复", flow)
        self.assertIn("不调用 round 5", flow)
        contract_link = re.search(r"\[PEV 修订合同\]\(([^)]+)\)", execute)
        self.assertIsNotNone(contract_link)
        self.assertEqual(
            (SKILLS / "execute-overall-design" / contract_link[1]).resolve(),
            (SKILLS / "cos-overall-design" / "references" / "pev-revision-contract.md").resolve(),
        )
        for token in ("返回 `revision_required` 前读取", "非空 `revisionItems`", "除步骤 5 指定的修订合同外", "任务未列出的路径一律不读取"):
            self.assertIn(token, execute)

    def test_repair_coordinator_routes_findings_without_reading_artifacts(self):
        main = read(SKILLS / "cos-overall-design" / "SKILL.md")
        repair = read(SKILLS / "repair-overall-design" / "SKILL.md")
        evaluator = read(SKILLS / "overall-design-evaluator" / "SKILL.md")
        flow = read(REPO_ROOT / "docs" / "standards" / "overall-design-stage-flow.md")
        self.assertIn("cospowers-overall-design:repair", main)
        self.assertIn("主流程不读取正文、不拆组", main)
        self.assertIn("沿用 Evaluator 现有字段", repair)
        self.assertNotIn("repairTargets", evaluator)
        for token in (
            "不完整加载 Plan",
            "定向 Grep Plan",
            "不读取、搜索或修改总体设计",
            "`file` 或单一 `artifactRefs` 已唯一定位",
            "不得读取插件配置、进度文件",
            "禁止用 Read 打开 Plan",
            "repairGroupId",
            "findingIds",
            "sharedCause",
            "同一 `ownedPath`",
            "filesAndLocations",
            "affectedReqs",
            "repairAction",
            "repairItems",
            "最多 8 个位置",
            "`写入位置` 作为 location",
            "`写作范围` 生成 repairAction",
            "`indexImpact`",
            "`required`",
            "不重新执行 Evaluator checklist",
        ):
            self.assertIn(token, repair)
        self.assertIn("主流程不拆分修复任务", flow)
        self.assertIn("统一 Repair", flow)

    def test_repair_template_preserves_item_context_and_return_identity(self):
        template = read(SKILLS / "repair-overall-design" / "templates" / "repair-group.yaml")
        execute = read(SKILLS / "execute-overall-design" / "SKILL.md")
        repair = read(SKILLS / "repair-overall-design" / "SKILL.md")
        # Inspect the flat field sets of the YAML item and bindings, without adding a YAML dependency.
        item = template.split("repairItems:\n", 1)[1].split("dependencyInputs:", 1)[0]
        item_keys = set(re.findall(r"^\s+(?:- )?(\w+):", item, flags=re.M))
        self.assertEqual(item_keys, {
            "repairItemId", "findingId", "problem", "excerpt", "ruleId", "ruleRefs", "locations",
            "authorityRefs", "evidenceIds", "repairAction", "completion",
        })
        declaration = next(line for line in execute.splitlines() if "每个 `repairItems` 项包含" in line)
        self.assertTrue(item_keys.issubset(set(re.findall(r"`(\w+)`", declaration))))
        bindings = template.split("runtimeBindings:\n", 1)[1]
        self.assertEqual(set(re.findall(r"^  (\w+):", bindings, flags=re.M)), {
            "trdPath", "briefPath", "evidenceRegistryPath", "rulePaths",
        })
        # Repair results identify the dispatched group; the input owns the path.
        result = execute.split("repair 返回：", 1)[1].split("```yaml\n", 1)[1].split("```", 1)[0]
        result_keys = set(re.findall(r"^\s*([A-Za-z]\w*):", result, flags=re.M))
        self.assertIn("repairGroupId", result_keys)
        self.assertIn("modifiedLocations", result_keys)
        self.assertNotIn("ownedPath", result_keys)
        self.assertIn("按返回的 `repairGroupId` 找到原派发组的 `ownedPath`", repair)
        self.assertNotIn("每个返回的 `ownedPath`", repair)

    def test_execute_is_a_bounded_author_or_repair_leaf(self):
        execute_root = SKILLS / "execute-overall-design"
        body = read(execute_root / "SKILL.md")
        validator = read(execute_root / "scripts" / "validate-overall-design-output.mjs")
        metadata = frontmatter(execute_root / "SKILL.md")
        for token in (
            "每次调用只完成一个封闭任务",
            "`mode=author`",
            "`mode=repair`",
            "只写该 point 的唯一 `ownedPath`",
            "不读取完整 Plan",
            "不调度其他 Agent",
            "分别定位 `authorityRefs`",
            "以 `evidenceIds` 为唯一过滤条件",
            "不得完整读取两份文件",
            "不运行 Plan、自检、进度、全局输出或 Reviewer 脚本",
            "status: passed | revision_required | blocked",
            "repairGroupId",
            "findingIds",
            "单文件 `repairGroup`",
            "`repairItems`",
            "最多 8 个 `locations`",
            "不得先扫描完整文件",
            "不得对 `ownedPath` 执行无范围 Read",
            "每次 Read 最多 120 行",
            "不完整读取规则文件",
            "逐项修复",
            "completedRepairItemIds",
            "unchanged: true | false",
            "indexImpact: required | none",
            "不创建 TaskCreate、TaskUpdate",
            "原 Plan 未单列某个修复位置不构成问题",
            "返回后立即结束",
        ):
            self.assertIn(token, body)
        self.assertNotIn("author-body", body)
        self.assertNotIn("author-openapi", body)
        self.assertNotIn("每次最多生成并写入一个章节", body)
        self.assertNotIn("完成作者自检", body)
        self.assertIn("不恢复旧 Execute", read(SKILLS / "coordinate-overall-design-execution" / "SKILL.md"))
        self.assertIn("`权威引用` 必须足以让 Execute 定向读取", read(SKILLS / "plan-overall-design" / "SKILL.md"))
        self.assertIsNone(metadata.get("allowed-tools"))
        for token in (
            "DESIGN-OUTPUT-SCOPE",
            "DESIGN-FILE-MISSING",
            "DESIGN-OPENAPI-IDENTITY",
            "DESIGN-REQ-MISSING",
            "DESIGN-INDEX-LINK",
            "DESIGN-TEMPLATE-PLACEHOLDER",
            "DESIGN-PENDING",
        ):
            self.assertIn(token, validator)
        self.assertNotIn("discovery-context.md", body)
        self.assertNotIn("confirmed-design-scope.md", body)
        self.assertNotIn("subagent_type=", body)
        self.assertNotIn("TR2", validator)

    def test_execute_is_the_only_bounded_writing_leaf(self):
        self.assertFalse((SKILLS / "write-overall-design" / "SKILL.md").exists())
        self.assertFalse((SKILLS / "integrate-overall-design" / "SKILL.md").exists())
        self.assertFalse((AGENTS / "writer.md").exists())
        execute = read(AGENTS / "execute.md")
        for token in ("每次只处理一个 author point", "单文件 repair group", "不调度其他 Agent"):
            self.assertIn(token, execute)
        self.assertFalse((AGENTS / "integrator.md").exists())

    def test_execute_progress_resumes_verified_plan_point_checkpoints(self):
        script = SKILLS / "execute-overall-design" / "scripts" / "manage-execute-progress.mjs"
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            stage = root / ".cospowers" / "docs" / "3-overall-design"
            internal = stage / "internal"
            output = stage / "output" / "2026-08-15-demo"
            internal.mkdir(parents=True)
            output.mkdir(parents=True)
            trd = root / "trd.md"
            trd.write_text("# TRD\n", encoding="utf-8")
            (internal / "design-brief.md").write_text(
                "---\nreview_status: confirmed\n---\n# 总体设计简报\n\n"
                "## 1. REQ 与 TRD 承接基线\n\n| REQ ID | 需求设计义务 | TRD 处置方式 | TRD 结论摘要 | TRD 精确落点 |\n"
                "|---|---|---|---|---|\n| REQ-001 | 义务 | 技术决策 | 结论 | TRD §1 |\n\n"
                "## 2. 设计决策门确认\n\n| 权威修订 | 风险与适用性矩阵落点 | 覆盖的 REQ / 设计对象 | 用户确认摘要 | 状态 |\n"
                "|---|---|---|---|---|\n| R1 | TRD §矩阵 | REQ-001 / 流程 | 已确认 | confirmed |\n\n"
                "## 3. Plan 分析记录\n\n## 4. 确认摘要\n",
                encoding="utf-8",
            )
            (internal / "evidence-registry.json").write_text(
                json.dumps({"schemaVersion": 1, "entries": []}, ensure_ascii=False), encoding="utf-8",
            )
            targets = [
                ("ch02-系统总体架构.md#架构", "-"),
                ("ch03-硬件方案.md#硬件", "-"),
                ("ch04-系统工作原理.md#流程", "-"),
                ("ch05-模块设计说明.md#模块", "-"),
                ("ch06-系统DFX特性设计.md#测试锚点", "-"),
                ("billing-calculation-openapi.yaml#/paths/~1calculate/post,billing-calculation-openapi.yaml#/components/schemas/Request,billing-calculation-openapi.yaml#x-sf-field-constraints,billing-calculation-openapi.yaml#x-sf-api-dependencies,billing-calculation-openapi.yaml#x-sf-data-mapping", "-"),
                ("ch07-对软件总体架构的影响.md#影响", "-"),
                ("index.md#1.4", "P-001,P-002,P-003,P-004,P-005,P-006,P-007"),
            ]
            rows = "".join(
                f"| P-{index:03d} | REQ-001 | 写入目标 | TRD §1 | {target} | {dependencies} | - | 内容完整 | valid |\n"
                for index, (target, dependencies) in enumerate(targets, start=1)
            )
            work_units = "".join(
                f"| WU-{index:03d} | P-{index:03d} | REQ-001 | 写入目标 | {target} | TRD §1 | - | 内容完整 |\n"
                for index, (target, _) in enumerate(targets, start=1)
            )
            plan = (
                "---\nround: 1\nstatus: valid\n---\n\n"
                "| 规划项 ID | 关联 REQ | 写作动作 | 权威引用 | 正式产物落点 | 依赖项 | Evidence ID | 完成条件 | 状态 |\n"
                "|---|---|---|---|---|---|---|---|---|\n" + rows +
                "\n## Work Units\n\n| 工作单元 ID | 规划项 ID | 关联 REQ | 写作范围 | 写入位置 | 权威引用 | Evidence ID | 完成条件 |\n"
                "|---|---|---|---|---|---|---|---|\n" + work_units +
                "\n## Revision Items\n\n| Revision ID | Owner | 关联 REQ | 直接影响规划项 | 传递失效规划项 | 证据 | 问题 | 建议动作 |\n"
                "|---|---|---|---|---|---|---|---|\n"
            )
            plan_path = internal / "overall-design-plan.md"
            plan_path.write_text(plan, encoding="utf-8")
            run_args = [
                "--plan", str(plan_path),
                "--trd", str(trd),
                "--brief", str(internal / "design-brief.md"),
                "--registry", str(internal / "evidence-registry.json"),
                "--output", str(output),
            ]

            first = subprocess.run(["node", str(script), "prepare", *run_args], cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(first.returncode, 0, first.stderr)
            first_result = json.loads(first.stdout)
            self.assertEqual(first_result["readyPlanItemIds"], ["P-001", "P-002", "P-003", "P-004", "P-005", "P-006", "P-007"])
            self.assertEqual([item["pointId"] for item in first_result["readyPlanItems"]], ["P-001", "P-002", "P-003", "P-004", "P-005", "P-006", "P-007"])
            self.assertEqual(first_result["readyPlanItems"][0]["ownedPath"], str(output / "ch02-系统总体架构.md"))
            self.assertEqual(first_result["readyPlanItems"][0]["workUnits"][0]["workUnitId"], "WU-001")
            self.assertEqual(first_result["readyPlanItems"][0]["workUnits"][0]["targetAnchors"], ["ch02-系统总体架构.md#架构"])
            self.assertNotIn("runtimeBindings", first_result)
            first_bindings = first_result["readyPlanItems"][0]["runtimeBindings"]
            self.assertEqual(first_bindings["trdPath"], str(trd))
            self.assertEqual(Path(first_bindings["templatePath"]).name, "ch02-系统总体架构.md")
            self.assertEqual([Path(path).name for path in first_bindings["rulePaths"]], ["authoring-rules.md"])
            self.assertNotIn("openapiTemplatePath", first_bindings)
            self.assertNotIn("businessRulesPath", first_bindings)
            self.assertNotIn("dfxRulesPath", first_bindings)
            ch03_file = output / "ch03-硬件方案.md"
            ch03_file.write_text("# 硬件方案\n", encoding="utf-8")
            ch02_file = output / "ch02-系统总体架构.md"
            ch02_file.write_text("# 系统总体架构\n", encoding="utf-8")
            completed = subprocess.run(
                ["node", str(script), "complete", "--points", "P-001,P-002", *run_args], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(completed.returncode, 0, completed.stderr)
            self.assertEqual(json.loads(completed.stdout)["readyPlanItemIds"], ["P-003", "P-004", "P-005", "P-006", "P-007"])
            resumed = subprocess.run(["node", str(script), "prepare", *run_args], cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(resumed.returncode, 0, resumed.stderr)
            resumed_result = json.loads(resumed.stdout)
            self.assertEqual(resumed_result["completedPlanItemIds"], ["P-001", "P-002"])
            # A fresh coordinator needs only the six bound paths: pending payloads
            # retain their complete WUs/bindings, while completed peers stay excluded.
            self.assertEqual(resumed_result["readyPlanItems"], first_result["readyPlanItems"][2:])
            self.assertNotIn("P-008", resumed_result["readyPlanItemIds"])
            premature = subprocess.run(
                ["node", str(script), "complete", "--integration", *run_args], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertNotEqual(premature.returncode, 0)
            self.assertEqual(json.loads(premature.stderr)["code"], "PLAN_ITEMS_PENDING")

            ch02_file.write_text("# 被意外修改\n", encoding="utf-8")
            changed_output = subprocess.run(["node", str(script), "prepare", *run_args], cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(changed_output.returncode, 0, changed_output.stderr)
            changed_output_result = json.loads(changed_output.stdout)
            self.assertEqual(changed_output_result["completedPlanItemIds"], ["P-001", "P-002"])
            self.assertEqual(changed_output_result["changedCompletedArtifactIds"], ["ch02"])
            ch02_file.write_text("# 系统总体架构\n", encoding="utf-8")
            restored = subprocess.run(["node", str(script), "prepare", *run_args], cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(json.loads(restored.stdout)["completedPlanItemIds"], ["P-001", "P-002"])
            self.assertEqual(json.loads(restored.stdout)["changedCompletedArtifactIds"], [])

            plan_path.write_text(plan + "\n", encoding="utf-8")
            plan_changed = subprocess.run(["node", str(script), "prepare", *run_args], cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(plan_changed.returncode, 0, plan_changed.stderr)
            self.assertEqual(json.loads(plan_changed.stdout)["completedPlanItemIds"], ["P-001", "P-002"])

            invalidated = subprocess.run(
                ["node", str(script), "invalidate", "--points", "P-004", *run_args], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(invalidated.returncode, 0, invalidated.stderr)
            invalidated_result = json.loads(invalidated.stdout)
            self.assertEqual(invalidated_result["completedPlanItemIds"], ["P-001", "P-002"])
            self.assertEqual(invalidated_result["invalidatedPlanItemIds"], ["P-004", "P-008"])
            self.assertEqual(invalidated_result["readyPlanItemIds"], ["P-003", "P-004", "P-005", "P-006", "P-007"])

            # Pending Plan revisions cannot alter Execute checkpoints.
            progress_path = internal / "execute-progress.json"
            saved_progress = progress_path.read_bytes()
            pending_ids = set()
            for ids in (["P-001"], ["P-004"]):
                pending_ids.update(ids)
                plan_path.write_text(plan.replace("status: valid", "status: revision_required", 1), encoding="utf-8")
                rejected = subprocess.run(
                    ["node", str(script), "invalidate", "--points", ",".join(sorted(pending_ids)), *run_args],
                    cwd=root, capture_output=True, text=True, encoding="utf-8",
                )
                self.assertNotEqual(rejected.returncode, 0)
                self.assertEqual(json.loads(rejected.stderr)["code"], "PLAN_STATUS")
                self.assertEqual(progress_path.read_bytes(), saved_progress)

            # After P passes, apply both revisions together, preserving unrelated completion.
            plan_path.write_text(plan, encoding="utf-8")
            applied = subprocess.run(
                ["node", str(script), "invalidate", "--points", ",".join(sorted(pending_ids)), *run_args],
                cwd=root, capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(applied.returncode, 0, applied.stderr)
            applied_result = json.loads(applied.stdout)
            self.assertEqual(applied_result["invalidatedPlanItemIds"], ["P-001", "P-004", "P-008"])
            self.assertEqual(applied_result["completedPlanItemIds"], ["P-002"])
            self.assertEqual(ch02_file.read_text(encoding="utf-8"), "# 系统总体架构\n")

        script_body = read(script)
        self.assertIn('command === "invalidate"', script_body)
        self.assertIn("changedCompletedArtifactIds", script_body)
        self.assertNotIn("progress.inputHash", script_body)
        self.assertNotIn("binding.inputHash", script_body)

    def test_standalone_plan_checker_replaced_by_selfcheck(self):
        old_script = SKILLS / "plan-overall-design" / "scripts" / "check-overall-design-plan.mjs"
        self.assertFalse(old_script.exists())
        self.assertTrue((SKILLS / "plan-overall-design" / "scripts" / "selfcheck-overall-design-plan.mjs").exists())

    def test_evidence_registry_validates_only_referenced_design_facts(self):
        script = SKILLS / "cos-overall-design" / "scripts" / "validate-evidence-registry.mjs"
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            internal = root / ".cospowers" / "docs" / "3-overall-design" / "internal"
            trd_dir = root / ".cospowers" / "docs" / "3-overall-design" / "output" / "demo" / "technical-requirements-design"
            internal.mkdir(parents=True)
            trd_dir.mkdir(parents=True)
            source = root / "src" / "quota.ts"
            source.parent.mkdir(parents=True)
            excerpt = "export const quotaOwner = 'quota-service';"
            source.write_text(excerpt + "\n", encoding="utf-8")
            registry = internal / "evidence-registry.json"
            registry.write_text(json.dumps({
                "schemaVersion": 1,
                "entries": [{
                    "id": "EV-001",
                    "claim": "quota-service 是当前配额归属模块",
                    "source": {
                        "path": "src/quota.ts",
                        "locator": "quotaOwner",
                        "excerpt": excerpt,
                        "digest": "sha256:" + hashlib.sha256(excerpt.encode("utf-8")).hexdigest(),
                    },
                    "verifiedPhase": "trd",
                    "affectedReqs": ["REQ-001"],
                    "risk": "L2",
                }],
            }, ensure_ascii=False), encoding="utf-8")
            (trd_dir / "1-2.md").write_text("当前归属已核实 [EV-001]\n", encoding="utf-8")

            valid = subprocess.run(
                ["node", str(script), "--refs-dir", str(trd_dir)],
                cwd=root, capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(valid.returncode, 0, valid.stderr)
            self.assertEqual(json.loads(valid.stdout)["referencedIds"], ["EV-001"])

            source.write_text("export const quotaOwner = 'other-service';\n", encoding="utf-8")
            unreferenced_stale = subprocess.run(
                ["node", str(script)], cwd=root, capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(unreferenced_stale.returncode, 0, unreferenced_stale.stderr)
            self.assertIn("EV-001", json.loads(unreferenced_stale.stdout)["staleIds"])
            referenced_stale = subprocess.run(
                ["node", str(script), "--refs-dir", str(trd_dir)],
                cwd=root, capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(referenced_stale.returncode, 1)
            self.assertIn("EVIDENCE-REF-STALE", referenced_stale.stdout)

    def test_evidence_refresh_reports_all_invalid_excerpts_at_once(self):
        script = SKILLS / "cos-overall-design" / "scripts" / "validate-evidence-registry.mjs"
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            internal = root / ".cospowers" / "docs" / "3-overall-design" / "internal"
            internal.mkdir(parents=True)
            source_dir = root / "src"
            source_dir.mkdir()
            (source_dir / "a.ts").write_text("export const a = 1;\n", encoding="utf-8")
            (source_dir / "b.ts").write_text("export const b = 2;\n", encoding="utf-8")
            (internal / "evidence-registry.json").write_text(json.dumps({
                "schemaVersion": 1,
                "entries": [
                    {
                        "id": "EV-001", "claim": "a", "source": {
                            "path": "src/a.ts", "locator": "a", "excerpt": "export const a = 9;", "digest": "pending",
                        }, "verifiedPhase": "trd", "affectedReqs": ["REQ-001"], "risk": "L1",
                    },
                    {
                        "id": "EV-002", "claim": "b", "source": {
                            "path": "src/b.ts", "locator": "b", "excerpt": "export const b = 9;", "digest": "pending",
                        }, "verifiedPhase": "trd", "affectedReqs": ["REQ-001"], "risk": "L1",
                    },
                ],
            }, ensure_ascii=False), encoding="utf-8")

            failed = subprocess.run(
                ["node", str(script), "--refresh-ids", "EV-001,EV-002"],
                cwd=root, capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(failed.returncode, 1)
            payload = json.loads(failed.stderr)
            self.assertEqual(payload["code"], "EVIDENCE-REFRESH-SOURCE")
            self.assertEqual(payload["invalidIds"], ["EV-001", "EV-002"])

    def test_plan_selfcheck_rejects_leaks_and_unclosed_decisions(self):
        script = SKILLS / "plan-overall-design" / "scripts" / "selfcheck-overall-design-plan.mjs"
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            internal = root / ".cospowers" / "docs" / "3-overall-design" / "internal"
            output = root / ".cospowers" / "docs" / "3-overall-design" / "output" / "2026-08-15-demo"
            internal.mkdir(parents=True)
            output.mkdir(parents=True)
            (root / "trd.md").write_text("# TRD", encoding="utf-8")
            (internal / "design-brief.md").write_text(
                "---\nreview_status: confirmed\n---\n# 总体设计简报\n\n"
                "## 1. REQ 与 TRD 承接基线\n\n| REQ ID | 需求设计义务 | TRD 处置方式 | TRD 结论摘要 | TRD 精确落点 |\n"
                "|---|---|---|---|---|\n| REQ-001 | 义务 | 技术决策 | 结论 | 1-2.2 |\n\n"
                "每条目标 `REQ-XXX` 恰好一行；该占位符不是实际需求 ID。\n\n"
                "## 2. 设计决策门确认\n\n| 权威修订 | 风险与适用性矩阵落点 | 覆盖的 REQ / 设计对象 | 用户确认摘要 | 状态 |\n"
                "|---|---|---|---|---|\n| R1 | TRD §矩阵 | REQ-001 / 计算流程 | 已确认 | confirmed |\n\n"
                "## 3. Plan 分析记录\n\n## 4. 确认摘要\n",
                encoding="utf-8",
            )
            (internal / "evidence-registry.json").write_text(
                json.dumps({"schemaVersion": 1, "entries": []}, ensure_ascii=False),
                encoding="utf-8",
            )
            targets = [
                "index.md#1.4", "ch02-系统总体架构.md#架构", "ch03-硬件方案.md#硬件",
                "ch04-系统工作原理.md#流程", "ch05-模块设计说明.md#模块",
                "ch06-系统DFX特性设计.md#测试锚点", "ch07-对软件总体架构的影响.md#影响",
                "billing-calculation-openapi.yaml#/paths/~1api~1v1~1calculate-quota/post,billing-calculation-openapi.yaml#/components/schemas/CalculateQuotaRequest,billing-calculation-openapi.yaml#x-sf-field-constraints,billing-calculation-openapi.yaml#x-sf-api-dependencies,billing-calculation-openapi.yaml#x-sf-data-mapping",
            ]
            items = "".join(
                f"| P-{i:03d} | REQ-001 | 写入目标锚点 | TRD §1 | {target} | {'P-002,P-003,P-004,P-005,P-006,P-007,P-008' if i == 1 else '-'} | - | 锚点存在且内容完整 | valid |\n"
                for i, target in enumerate(targets, start=1)
            )
            work_units = "".join(
                f"| WU-{i:03d} | P-{i:03d} | REQ-001 | 写入目标锚点 | {targets[i - 1]} | TRD §1 | - | "
                f"{'测试锚点：ch06-系统DFX特性设计.md#测试设计；' if i == 6 else ''}锚点存在且内容完整 |\n"
                for i in range(1, len(targets) + 1)
            )
            plan = (
                "---\nround: 1\nstatus: valid\n---\n\n"
                "| 规划项 ID | 关联 REQ | 写作动作 | 权威引用 | 正式产物落点 | 依赖项 | Evidence ID | 完成条件 | 状态 |\n"
                "|---|---|---|---|---|---|---|---|---|\n" + items +
                "\n## Work Units\n\n| 工作单元 ID | 规划项 ID | 关联 REQ | 写作范围 | 写入位置 | 权威引用 | Evidence ID | 完成条件 |\n"
                "|---|---|---|---|---|---|---|---|\n" + work_units +
                "\n## Revision Items\n\n"
                "| Revision ID | Owner | 关联 REQ | 直接影响规划项 | 传递失效规划项 | 证据 | 问题 | 建议动作 |\n"
                "|---|---|---|---|---|---|---|---|\n"
            )
            (internal / "overall-design-plan.md").write_text(plan, encoding="utf-8")
            check_args = [
                "node", str(script),
                "--plan", str(internal / "overall-design-plan.md"),
                "--brief", str(internal / "design-brief.md"),
                "--registry", str(internal / "evidence-registry.json"),
            ]

            template = read(SKILLS / "plan-overall-design" / "templates" / "overall-design-plan-template.md")
            (internal / "overall-design-plan.md").write_text(template, encoding="utf-8")
            skeleton = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(skeleton.returncode, 1)
            self.assertEqual(json.loads(skeleton.stderr)["code"], "PLAN_STATUS")
            # The template initializes eight owned files, without inventing REQs or authority.
            task_rows = [line for line in template.splitlines() if re.match(r"^\| P-\d{3} \|", line)]
            self.assertEqual(len(task_rows), 8)
            fields = [[cell.strip() for cell in row.strip("|").split("|")] for row in task_rows]
            self.assertTrue(all(len(row) == 9 for row in fields))
            self.assertEqual(len({row[0] for row in fields}), 8)
            self.assertEqual(len({row[4] for row in fields}), 8)
            for row in fields:
                self.assertTrue(row[2])
                self.assertTrue(all(row[i] == "" for i in (1, 3, 6, 7, 8)))
                self.assertEqual(row[5], ",".join(other[0] for other in fields if other[0] != row[0]) if row[4] == "index.md" else "-")

            # REQ assignment and a single saved WU remain resumable building checkpoints.
            assigned = template.replace("<project>", "billing-calculation")
            assigned = re.sub(r"^(\| P-\d{3} \|) \|", r"\1 REQ-001 |", assigned, flags=re.M)
            partial = re.sub(r"^\|(?:---\|){8}\n", lambda m: m[0] + work_units.splitlines(keepends=True)[0], assigned, count=1, flags=re.M)
            for checkpoint in (assigned, partial):
                (internal / "overall-design-plan.md").write_text(checkpoint, encoding="utf-8")
                rejected = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
                self.assertEqual(rejected.returncode, 1)
                self.assertEqual(json.loads(rejected.stderr)["code"], "PLAN_STATUS")
                self.assertEqual(read(internal / "overall-design-plan.md"), checkpoint)

            # A status change alone cannot make incomplete rows executable.
            (internal / "overall-design-plan.md").write_text(partial.replace("status: building", "status: valid"), encoding="utf-8")
            incomplete = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertNotEqual(incomplete.returncode, 0)

            # Complete the same template without changing the final schema.
            filled = re.sub(r"<!--.*?-->", "", template, flags=re.S).split("## Revision Items", 1)[0]
            filled = filled.replace("status: building", "status: valid")
            filled = re.sub(r"^\| P-\d{3} \|.*\n", "", filled, flags=re.M)
            filled = re.sub(r"^\|(?:---\|){9}\n", lambda m: m[0] + items, filled, count=1, flags=re.M)
            filled = re.sub(r"^\|(?:---\|){8}\n", lambda m: m[0] + work_units, filled, count=1, flags=re.M)
            all_points = ",".join(f"P-{i:03d}" for i in range(1, len(targets) + 1))
            filled = filled.replace("| changed | - |", f"| changed | {all_points} |")
            filled = filled.replace("| invalidated | - |", f"| invalidated | {all_points} |")
            (internal / "overall-design-plan.md").write_text(filled, encoding="utf-8")
            template_ok = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(template_ok.returncode, 0, template_ok.stderr)
            self.assertEqual(json.loads(template_ok.stdout)["checkpointStatus"], "valid")
            (internal / "overall-design-plan.md").write_text(plan, encoding="utf-8")

            ok = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(ok.returncode, 0, ok.stderr)
            self.assertIn('"status":"valid"', ok.stdout)
            self.assertIn('"evidenceIds":[]', ok.stdout)

            # A same-round revision may affect one chapter and the dependent index.
            incremental = plan + (
                "\n## Incremental Impact\n\n| 类型 | 规划项 |\n|---|---|\n"
                "| changed | P-004 |\n| invalidated | P-004,P-001 |\n"
            )
            (internal / "overall-design-plan.md").write_text(incremental, encoding="utf-8")
            same_round = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(same_round.returncode, 0, same_round.stderr)
            self.assertEqual(json.loads(same_round.stdout)["checkpointStatus"], "valid")

            # Authority changes can require rewriting without editing Plan task fields.
            authority_only = incremental.replace("| changed | P-004 |", "| changed | - |")
            (internal / "overall-design-plan.md").write_text(authority_only, encoding="utf-8")
            authority_only_result = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(authority_only_result.returncode, 0, authority_only_result.stderr)
            self.assertEqual(json.loads(authority_only_result.stdout)["checkpointStatus"], "valid")

            wrong_target = plan.replace(
                "| WU-002 | P-002 | REQ-001 | 写入目标锚点 | ch02-系统总体架构.md#架构 |",
                "| WU-002 | P-002 | REQ-001 | 写入目标锚点 | ch05-模块设计说明.md#模块 |",
            )
            (internal / "overall-design-plan.md").write_text(wrong_target, encoding="utf-8")
            wrong_target_result = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(wrong_target_result.returncode, 1)
            self.assertEqual(json.loads(wrong_target_result.stderr)["code"], "WORK_UNIT_TARGET")

            multiple_issues = plan.replace(
                "| P-002 | REQ-001 | 写入目标锚点 | TRD §1 | ch02-系统总体架构.md#架构 | - |",
                "| P-002 | REQ-001 | 写入目标锚点 | TRD §1 | ch02-系统总体架构.md#架构 | P-003 |",
            ).replace("测试锚点：ch06-系统DFX特性设计.md#测试设计；", "")
            (internal / "overall-design-plan.md").write_text(multiple_issues, encoding="utf-8")
            aggregated = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(aggregated.returncode, 1)
            aggregated_payload = json.loads(aggregated.stderr)
            self.assertGreaterEqual(aggregated_payload["issueCount"], 2)
            aggregated_codes = {issue["code"] for issue in aggregated_payload["issues"]}
            self.assertIn("DEPENDENCY_SCOPE", aggregated_codes)
            self.assertIn("TEST_COVERAGE", aggregated_codes)

            non_index_dependency = plan.replace(
                "| P-002 | REQ-001 | 写入目标锚点 | TRD §1 | ch02-系统总体架构.md#架构 | - |",
                "| P-002 | REQ-001 | 写入目标锚点 | TRD §1 | ch02-系统总体架构.md#架构 | P-003 |",
            )
            (internal / "overall-design-plan.md").write_text(non_index_dependency, encoding="utf-8")
            dependency_scope = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(dependency_scope.returncode, 1)
            self.assertIn("DEPENDENCY_SCOPE", dependency_scope.stderr)

            misplaced = root / ".cospowers" / "docs" / "3-overall-design" / "output" / "2026-08-29-demo" / "internal" / "overall-design-plan.md"
            misplaced.parent.mkdir(parents=True)
            misplaced.write_text(plan, encoding="utf-8")
            misplaced_args = check_args.copy()
            misplaced_args[misplaced_args.index("--plan") + 1] = str(misplaced)
            misplaced_result = subprocess.run(misplaced_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(misplaced_result.returncode, 1)
            self.assertIn("PLAN_PATH", misplaced_result.stderr)

            missing_test_anchor = plan.replace("测试锚点：ch06-系统DFX特性设计.md#测试设计；", "")
            (internal / "overall-design-plan.md").write_text(missing_test_anchor, encoding="utf-8")
            missing_test = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(missing_test.returncode, 1)
            self.assertIn("TEST_COVERAGE", missing_test.stderr)
            self.assertIn("REQ-001", missing_test.stderr)

            wrong_test_anchor = plan.replace(
                "测试锚点：ch06-系统DFX特性设计.md#测试设计；",
                "测试锚点：ch05-模块设计说明.md#测试设计；",
            )
            (internal / "overall-design-plan.md").write_text(wrong_test_anchor, encoding="utf-8")
            wrong_test = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(wrong_test.returncode, 1)
            self.assertIn("TEST_ANCHOR", wrong_test.stderr)

            (internal / "overall-design-plan.md").write_text(plan, encoding="utf-8")

            human_readable_openapi = plan.replace(
                "billing-calculation-openapi.yaml#/paths/~1api~1v1~1calculate-quota/post,billing-calculation-openapi.yaml#/components/schemas/CalculateQuotaRequest,billing-calculation-openapi.yaml#x-sf-field-constraints,billing-calculation-openapi.yaml#x-sf-api-dependencies,billing-calculation-openapi.yaml#x-sf-data-mapping",
                "billing-calculation-openapi.yaml：paths 定义 /api/v1/calculate-quota；components/schemas 定义 CalculateQuotaRequest；x-sf-field-constraints/x-sf-api-dependencies/x-sf-data-mapping",
                1,
            )
            (internal / "overall-design-plan.md").write_text(human_readable_openapi, encoding="utf-8")
            human_readable_ok = subprocess.run(
                check_args, cwd=root, capture_output=True, text=True, encoding="utf-8"
            )
            self.assertEqual(human_readable_ok.returncode, 0, human_readable_ok.stderr)

            split_openapi_contract = plan.replace(
                "| P-008 | REQ-001 | 写入目标锚点 | TRD §1 | billing-calculation-openapi.yaml#/paths/~1api~1v1~1calculate-quota/post,billing-calculation-openapi.yaml#/components/schemas/CalculateQuotaRequest,billing-calculation-openapi.yaml#x-sf-field-constraints,billing-calculation-openapi.yaml#x-sf-api-dependencies,billing-calculation-openapi.yaml#x-sf-data-mapping |",
                "| P-008 | REQ-001 | 编写端点 /api/v1/calculate-quota 与 schemas Request/Response | TRD §1 | billing-calculation-openapi.yaml（paths、components.schemas、x-sf-field-constraints、x-sf-api-dependencies、x-sf-data-mapping） |",
            )
            (internal / "overall-design-plan.md").write_text(split_openapi_contract, encoding="utf-8")
            split_contract_ok = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(split_contract_ok.returncode, 0, split_contract_ok.stderr)

            legacy_format = plan.replace(
                "P-002,P-003,P-004,P-005,P-006,P-007,P-008",
                "P-002、P-003、P-004、P-005、P-006、P-007、P-008",
                1,
            )
            (internal / "overall-design-plan.md").write_text(legacy_format, encoding="utf-8")
            legacy_ok = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(legacy_ok.returncode, 0, legacy_ok.stderr)

            (internal / "overall-design-plan.md").write_text(plan, encoding="utf-8")

            valid_without_revision_section = plan.split("\n## Revision Items", 1)[0] + "\n"
            (internal / "overall-design-plan.md").write_text(valid_without_revision_section, encoding="utf-8")
            optional_revision = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(optional_revision.returncode, 0, optional_revision.stderr)

            revision_row = "| RI-001 | main | REQ-001 | P-001 | - | TRD 缺少错误状态 | 错误状态不唯一 | 更新并确认 TRD 风险矩阵 REQ-001 行 |\n"
            revision_plan = plan.replace("status: valid", "status: revision_required", 1)
            revision_plan = revision_plan.replace(
                "| P-001 | REQ-001 | 写入目标锚点 | TRD §1 | index.md#1.4 | P-002,P-003,P-004,P-005,P-006,P-007,P-008 | - | 锚点存在且内容完整 | valid |",
                "| P-001 | REQ-001 | 写入目标锚点 | TRD §1 | index.md#1.4 | P-002,P-003,P-004,P-005,P-006,P-007,P-008 | - | 锚点存在且内容完整 | blocked_by_revision |",
            ).replace(
                "| Revision ID | Owner | 关联 REQ | 直接影响规划项 | 传递失效规划项 | 证据 | 问题 | 建议动作 |\n|---|---|---|---|---|---|---|---|\n",
                "| Revision ID | Owner | 关联 REQ | 直接影响规划项 | 传递失效规划项 | 证据 | 问题 | 建议动作 |\n|---|---|---|---|---|---|---|---|\n" + revision_row,
            )
            (internal / "overall-design-plan.md").write_text(revision_plan, encoding="utf-8")
            revision_ok = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(revision_ok.returncode, 0, revision_ok.stderr)
            self.assertIn('"checkpointStatus":"revision_required"', revision_ok.stdout)

            (internal / "overall-design-plan.md").write_text(revision_plan.replace(revision_row, ""), encoding="utf-8")
            orphaned = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(orphaned.returncode, 1)
            self.assertIn("REVISION_ITEMS", orphaned.stderr)

            leaky = plan.replace("---\n\n", "---\n\nTR2 目录: x\n", 1)
            (internal / "overall-design-plan.md").write_text(leaky, encoding="utf-8")
            bad = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(bad.returncode, 1)
            self.assertIn("UPSTREAM_LEAK", bad.stderr)

            unclosed = plan.replace("| TRD §1 | index.md#1.4 |", "| 见 Q-002 | index.md#1.4 |", 1)
            (internal / "overall-design-plan.md").write_text(unclosed, encoding="utf-8")
            bad = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(bad.returncode, 1)
            self.assertIn("OBSOLETE_DECISION_CONTRACT", bad.stderr)

            missing_evidence = plan.replace(
                "| index.md#1.4 | P-002,P-003,P-004,P-005,P-006,P-007,P-008 | - | 锚点存在且内容完整 |",
                "| index.md#1.4 | P-002,P-003,P-004,P-005,P-006,P-007,P-008 | EV-999 | 锚点存在且内容完整 |",
                1,
            ).replace(
                "| WU-001 | P-001 | REQ-001 | 写入目标锚点 | TRD §1 | - | 锚点存在且内容完整 |",
                "| WU-001 | P-001 | REQ-001 | 写入目标锚点 | TRD §1 | EV-999 | 锚点存在且内容完整 |",
                1,
            )
            (internal / "overall-design-plan.md").write_text(missing_evidence, encoding="utf-8")
            bad = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(bad.returncode, 1)
            self.assertIn("EVIDENCE_REGISTRY", bad.stderr)

            redundant = plan + "\n## 章节蓝图\n\n重复摘要\n"
            (internal / "overall-design-plan.md").write_text(redundant, encoding="utf-8")
            bad = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(bad.returncode, 1)
            self.assertIn("REDUNDANT_PLAN_SECTION", bad.stderr)

            no_openapi = plan.replace(
                "billing-calculation-openapi.yaml#/paths/~1api~1v1~1calculate-quota/post,billing-calculation-openapi.yaml#/components/schemas/CalculateQuotaRequest,billing-calculation-openapi.yaml#x-sf-field-constraints,billing-calculation-openapi.yaml#x-sf-api-dependencies,billing-calculation-openapi.yaml#x-sf-data-mapping",
                "billing-calculation-openapi.yaml",
            )
            (internal / "overall-design-plan.md").write_text(no_openapi, encoding="utf-8")
            bad = subprocess.run(check_args, cwd=root, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(bad.returncode, 1)
            self.assertIn("OPENAPI_PLAN", bad.stderr)

    def test_plan_never_explores_code_and_returns_main_revision(self):
        body = read(SKILLS / "plan-overall-design" / "SKILL.md")
        self.assertIn("不规划代码实现", body)
        self.assertIn("`正式产物落点` 只能指向正式章节、OpenAPI 区域或测试设计锚点", body)
        self.assertIn("不要求把全部对象压入某一列", body)
        self.assertIn("不知道代码文件、函数名、测试辅助方法、完整调用链", body)
        self.assertIn("每条目标 REQ 至少由一个工作单元承接测试设计锚点", body)
        self.assertIn("测试锚点：<当前 point 的正式文件>#<精确章节、operation、example 或测试设计位置>", body)
        self.assertIn("除 index 外，`依赖项` 必须写 `-`", body)
        self.assertIn("`planPath` 必须精确等于 `stageRoot/internal/overall-design-plan.md`", body)
        self.assertIn("修复与复验不限制次数", body)
        self.assertIn("一次返回全部可检测问题", body)
        self.assertIn("不探索代码，也不判断核实结果是否改变设计语义", body)
        self.assertIn("`RI-NNN + owner: main`", body)
        self.assertIn("不读取校验器源码", body)
        self.assertIn("全部规划项均为 `-` 也合法", body)
        self.assertNotIn('subagent_type="Explore"', body)
        self.assertNotIn("execute_verify", body)
        self.assertIn("Plan 不记录运行绑定路径", body)
        self.assertIn("只用半角逗号分隔", body)

    def test_overall_design_output_validator_accepts_complete_set_and_rejects_pending(self):
        script = SKILLS / "execute-overall-design" / "scripts" / "validate-overall-design-output.mjs"
        chapter_names = (
            "ch02-系统总体架构.md",
            "ch03-硬件方案.md",
            "ch04-系统工作原理.md",
            "ch05-模块设计说明.md",
            "ch06-系统DFX特性设计.md",
            "ch07-对软件总体架构的影响.md",
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            stage = root / ".cospowers" / "docs" / "3-overall-design"
            internal = stage / "internal"
            output = stage / "output" / "2026-08-14-demo"
            internal.mkdir(parents=True)
            output.mkdir(parents=True)
            (internal / "design-brief.md").write_text(
                "---\nreview_status: confirmed\n---\n# 总体设计简报\n## 1. REQ 与 TRD 承接基线\n| REQ ID | 需求设计义务 | TRD 处置方式 | TRD 结论摘要 | TRD 精确落点 |\n|---|---|---|---|---|\n| REQ-001 | 支持目标能力，边界与异常均已明确 | 技术决策 | 采用方案 A | TRD §1 |\n## 2. 设计决策门确认\n",
                encoding="utf-8",
            )
            index_lines = ["# 总体设计", "REQ-001", *chapter_names, "demo-openapi.yaml"]
            (output / "index.md").write_text("\n".join(index_lines), encoding="utf-8")
            for name in chapter_names:
                (output / name).write_text(f"# {name}\nREQ-001\n", encoding="utf-8")
            (output / "demo-openapi.yaml").write_text(
                "openapi: 3.0.3\ninfo:\n  title: demo\n  version: 1.0.0\n  description: API 摘要\n"
                "paths:\n  /api/v1/calculate-quota:\n    post:\n      summary: 计算额度\n      description: 计算应扣额度\n"
                "      responses:\n        '200':\n          description: 成功\n"
                "x-sf-field-constraints:\n  /api/v1/calculate-quota:\n    - 约束\n"
                "x-sf-api-dependencies:\n  /api/v1/calculate-quota:\n    dependsOn: []\n"
                "x-sf-data-mapping:\n  /api/v1/calculate-quota:\n    quota: 来源\n# REQ-001\n",
                encoding="utf-8",
            )

            valid = subprocess.run(
                ["node", str(script), "--brief", str(internal / "design-brief.md"), "--output", str(output)],
                cwd=root, capture_output=True, text=True, encoding="utf-8"
            )
            self.assertEqual(valid.returncode, 0, valid.stdout + valid.stderr)
            result = json.loads(valid.stdout)
            self.assertEqual(result["status"], "passed")
            self.assertEqual(Path(result["briefPath"]), internal / "design-brief.md")
            self.assertEqual(result["checkedReqCount"], 1)

            (output / chapter_names[0]).write_text("# 系统总体架构\nREQ-001\n[待确认]\n", encoding="utf-8")
            invalid = subprocess.run(
                ["node", str(script), "--brief", str(internal / "design-brief.md"), "--output", str(output)],
                cwd=root, capture_output=True, text=True, encoding="utf-8"
            )
            self.assertEqual(invalid.returncode, 2)
            self.assertIn("DESIGN-PENDING", invalid.stdout)
            invalid_result = json.loads(invalid.stdout)
            self.assertEqual(invalid_result["status"], "revision_required")
            pending = next(item for item in invalid_result["findings"] if item["checkId"] == "DESIGN-PENDING")
            self.assertEqual(pending["owner"], "execute")
            for field in (
                "id", "file", "location", "problem", "repair", "artifactRefs",
                "affectedReqs", "authorityRefs", "evidence",
            ):
                self.assertIn(field, pending)

            blocked = subprocess.run(
                ["node", str(script), "--brief", str(internal / "missing-brief.md"), "--output", str(output)],
                cwd=root, capture_output=True, text=True, encoding="utf-8"
            )
            self.assertEqual(blocked.returncode, 2)
            blocked_result = json.loads(blocked.stderr)
            self.assertEqual(blocked_result["status"], "blocked")
            self.assertEqual(blocked_result["blockingConditions"][0]["code"], "DESIGN-BRIEF")

    def test_execute_routes_semantic_conflicts_to_main(self):
        execute = read(SKILLS / "execute-overall-design" / "SKILL.md")
        main = read(SKILLS / "cos-overall-design" / "SKILL.md")
        self.assertIn(
            "修复要求没有权威中的唯一答案",
            execute,
        )
        self.assertNotIn("发现新设计分叉时返回 `needs_user_decision`", execute)
        execution = main.split("**调用总 E**", 1)[1].split("**校验产物**", 1)[0]
        self.assertIn("`owner: plan` 进入增量 Plan", execution)
        self.assertIn("`owner: main` 修正调用、核实事实或更新并确认 TRD/Brief", execution)
        self.assertIn("精确权威彼此冲突或不能唯一决定目标时返回 `revision_required + owner: main`", execute)

    def test_evaluator_runs_only_original_checks_and_classifies_findings(self):
        body = read(SKILLS / "overall-design-evaluator" / "SKILL.md")
        agent = read(AGENTS / "evaluator.md")
        for token in (
            "2.0 原版检查项",
            "只读取当前 `artifactRefs`",
            "不读取 TR2、Design Brief、Plan、Evidence Registry 或源码",
            "不得新增 PRE、SEM 或其他检查项",
            "`blocking: true, owner: main`",
            "`severity` 只接受 `Critical | Error | Warning | Info`",
            "affectedReqs",
            "不评分",
            "review_task_too_large",
            "DFX 规则只用于检查总体设计/OpenAPI 已经表达的 DFX 方案",
            "正文没有对应设计对象或 DFX 承诺，或已经明确写为“不适用”时跳过",
            "不得推断其是否应该出现",
            "不得复核“不适用”结论",
            "`[建议]` 规则不满足时只能形成非阻塞 advisory",
        ):
            self.assertIn(token, body)
        self.assertNotIn("semantic_residual", body)
        self.assertNotIn("scoped-rereview", body)
        for token in ("worklistPath", "当前任务指定的规则和产物", "resultPath"):
            self.assertIn(token, agent)
        self.assertNotIn("只读取 `worklistPath`", agent)
        result_contract = re.search(r"\[单项结果合同\]\(#([^)]*)\)", body)
        self.assertIsNotNone(result_contract)
        self.assertIn(f"## {result_contract[1]}", body)
        for token in ("内置检查：`ruleId = checkId`", "规则文件检查", "同一 ID 写入 `scannedRuleIds`", "当前 `checkId` 或存在于 `scannedRuleIds`"):
            self.assertIn(token, body)

    def test_coordinator_dispatches_original_check_reviewers_and_script_scores(self):
        main = read(SKILLS / "cos-overall-design" / "SKILL.md")
        coordinator = read(SKILLS / "coordinate-overall-design-evaluation" / "SKILL.md")
        body = read(SKILLS / "overall-design-evaluator" / "SKILL.md")
        partitions = json.loads(read(SKILLS / "overall-design-evaluator" / "references" / "review-partitions.json"))
        script = read(SKILLS / "cos-overall-design" / "scripts" / "finalize-overall-design-evaluation.mjs")
        self.assertEqual(len(partitions["reviews"]), 8)
        assigned = [item for review in partitions["reviews"] for item in review["assignedCheckIds"]]
        expected = {
            "SYS-ARCH-01", "SYS-PERFTEST-01", "SYS-CAPACITY-01", "SYS-CONSISTENCY-01",
            "SYS-DR-01", "SYS-UPGRADE-01", "SYS-CRITICALPAT-01", "SYS-RESILIENCE-01",
            "SYS-INTEGRATION-01", "SYS-DEBUGGABILITY-01", "SYS-MONITORING-01",
            "SYS-COVERAGE-01", "R1", "R2", "R3",
        }
        self.assertEqual(set(assigned), expected)
        self.assertFalse(any(item.startswith(("PRE-", "SEM-")) for item in assigned))
        for token in (
            "最多八条 `pendingReviewers`",
            "为每个 pending 分区前台调用一个",
            "finalize-overall-design-evaluation.mjs",
            "mechanical-review.mjs",
            "manage-check-results.mjs",
            "固定八分区只用于并发和增量复用",
        ):
            self.assertIn(token, coordinator)
        self.assertIn('subagent_type="cospowers-overall-design:evaluation-coordinator"', main)
        self.assertNotIn('subagent_type="cospowers-overall-design:evaluator"', main)
        self.assertIn("主流程读取本次返回的 `reportPath` 指向的本轮最终报告", main)
        self.assertIn("不得新增 PRE、SEM 或其他检查项", body)
        self.assertIn("function calculate", script)
        self.assertIn("PARTITION_OVERLAP", script)

    def test_coordinator_retries_only_one_invalid_check_task(self):
        main = read(SKILLS / "cos-overall-design" / "SKILL.md")
        coordinator = read(SKILLS / "coordinate-overall-design-evaluation" / "SKILL.md")
        body = read(SKILLS / "overall-design-evaluator" / "SKILL.md")
        flow = read(REPO_ROOT / "docs" / "standards" / "overall-design-stage-flow.md")

        for token in (
            "新的 `worklistPath` 新调用该分区一次",
            "合同有效的 task 不重跑",
            "自行代评",
            "每个分区最多两次 Reviewer 调用",
            "位置工作单扩成全文包",
        ):
            self.assertIn(token, coordinator)
        self.assertIn("无效工作单只新调用一次", flow)
        self.assertIn("`unverified` 必须为空", body)
        for obsolete in ("resume_incomplete_shards", "finalize_contract", "continuationAttempt"):
            self.assertNotIn(obsolete, main + body + flow)
        self.assertNotIn("SendMessage", main.split("5. **评估并修复**", 1)[1] + body)
        self.assertIn("不得恢复旧 Reviewer", coordinator)

    def test_review_preparation_emits_only_original_checks(self):
        script = SKILLS / "overall-design-evaluator" / "scripts" / "mechanical-review.mjs"
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            output = root / ".cospowers" / "docs" / "3-overall-design" / "output" / "2026-08-15-demo"
            trd_dir = output / "technical-requirements-design"
            trd_dir.mkdir(parents=True)
            trd = trd_dir / "1-2-特性技术需求设计.md"
            trd.write_text("# TRD\n", encoding="utf-8")
            run = subprocess.run(
                ["node", str(script), "--round", "1", "--trd", str(trd), "--output", str(output)],
                cwd=root, capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(run.returncode, 0, run.stderr)
            payload = json.loads(run.stdout)
            self.assertEqual(payload["status"], "prepared")
            self.assertEqual(len(payload["results"]), 8)
            expected = {
                "SYS-ARCH-01", "SYS-PERFTEST-01", "SYS-CAPACITY-01", "SYS-CONSISTENCY-01",
                "SYS-DR-01", "SYS-UPGRADE-01", "SYS-CRITICALPAT-01", "SYS-RESILIENCE-01",
                "SYS-INTEGRATION-01", "SYS-DEBUGGABILITY-01", "SYS-MONITORING-01",
                "SYS-COVERAGE-01", "R1", "R2", "R3",
            }
            actual = set()
            review_root = root / ".cospowers" / "docs" / "3-overall-design" / "internal" / "evaluation" / "round-1"
            for review_id in range(1, 9):
                prepared = json.loads(read(review_root / f"mechanical-{review_id}.json"))
                actual.update(prepared["assignedCheckIds"])
                self.assertNotIn("mechanicalChecks", prepared)
                self.assertNotIn("semanticResidualRuleIds", prepared["readmap"])
                for task in prepared["readmap"]["checkTasks"]:
                    self.assertEqual(task["taskKind"], "check")
                    self.assertNotIn("evidenceIds", task)
                    self.assertNotIn("registryPath", task)
                    self.assertFalse(task["checkId"].startswith(("PRE-", "SEM-")))
            self.assertEqual(actual, expected)

    def test_all_subagents_do_not_ask_users(self):
        for name in (
            "discover-overall-design-context",
            "plan-overall-design",
            "execute-overall-design",
            "overall-design-evaluator",
        ):
            body = read(SKILLS / name / "SKILL.md")
            with self.subTest(name=name):
                self.assertRegex(body, r"不(?:得)?(?:直接)?(?:向用户)?(?:提问|询问用户)")


class DesignBriefTests(unittest.TestCase):
    def test_template_has_fixed_req_indexed_structure(self):
        template = read(SKILLS / "cos-overall-design" / "templates" / "design-brief-template.md")
        self.assertIn("review_status: pending", template)
        for token in (
            "## 1. REQ 与 TRD 承接基线",
            "## 2. 设计决策门确认",
            "## 3. Plan 分析记录",
            "## 4. 确认摘要",
            "技术决策",
            "既定约束",
            "总体设计直接落实",
            "需求设计义务",
        ):
            self.assertIn(token, template)
        self.assertIn("状态必须精确填写 `confirmed`", template)
        self.assertIn("风险与适用性矩阵落点", template)
        self.assertIn("Plan 不产生用户问题", template)
        self.assertNotIn("decision_required", template)
        self.assertNotIn("[待确认]", template)
        self.assertNotIn("TR1", template)
        self.assertNotIn("TR2", template)
        self.assertIn("必须自包含", template)
        self.assertIn("缺少必要设计结论时返回设计决策门", template)
        self.assertNotIn("未规定，由总体设计决定", template)
        self.assertNotIn("DI-NNNN", template)
        self.assertNotIn("DES-NNNN", template)

    def test_validator_accepts_closed_brief_and_rejects_unresolved_brief(self):
        script = SKILLS / "cos-overall-design" / "scripts" / "validate-design-brief.mjs"
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            tr2 = root / "tr2"
            tr2.mkdir()
            brief = root / "design-brief.md"
            trd = root / "1-2-特性技术需求设计.md"
            (tr2 / "ch03-功能性需求.md").write_text("# TR2\nREQ-001\nREQ-002\n", encoding="utf-8")
            trd.write_text("""# 特性技术需求设计
#### REQ 风险、适用性与设计决策矩阵
| REQ | 设计对象 | 风险等级与依据 | 适用设计维度及裁剪依据 | Plan 前必须关闭的系统级决定 | 已确认结论、处置与依据 | 可留给 Plan 的落实细节 | TRD 精确落点 |
|---|---|---|---|---|---|---|---|
| REQ-001 | 能力 A | L2：内部可逆 | 流程和异常；部署不适用：复用既有单元 | 输入输出与错误契约 | 采用方案 A，依据为兼容现有流程 | 文件、章节和测试位置 | §1 |
| REQ-002 | 能力 B | L1：纯文档落实 | 文案；其他维度不适用：不改变运行语义 | 文案边界 | 遵循既有错误契约 | 排版位置 | §2 |
""", encoding="utf-8")
            brief.write_text(f"""---
review_status: confirmed
---
# 总体设计简报
## 1. REQ 与 TRD 承接基线
| REQ ID | 需求设计义务 | TRD 处置方式 | TRD 结论摘要 | TRD 精确落点 |
|---|---|---|---|---|
| REQ-001 | 完成能力 A 的系统设计，输入输出和异常边界均已明确 | 技术决策 | 采用方案 A | TRD §1 |
| REQ-002 | 完成能力 B 的系统设计；接口文案遵循 confirmed TRD 错误契约，具体排版由 Plan 在该边界内落实 | 总体设计直接落实 | 不产生新的技术取舍 | — |
## 2. 设计决策门确认
| 权威修订 | 风险与适用性矩阵落点 | 覆盖的 REQ / 设计对象 | 用户确认摘要 | 状态 |
|---|---|---|---|---|
| R1 | TRD 风险矩阵全部行 | REQ-001 / 能力 A；REQ-002 / 能力 B | 全部风险与系统语义已确认 | confirmed |
## 3. Plan 分析记录
| Plan 修订 | Plan 路径 | 状态 | Authority gap | 保留规划项 | 失效规划项 | Changed Authority Refs | 结论 |
|---|---|---|---|---|---|---|---|
| P1 | internal/overall-design-plan.md | valid | 无 | P-001 | 无 | 无 | 可执行 |
## 4. 确认摘要
- TRD 路径：output/trd.md
- 覆盖的 REQ：REQ-001、REQ-002
- 风险等级汇总：L1 1 项、L2 1 项
- 用户确认结论：确认
""", encoding="utf-8")
            args = ["node", str(script), "--brief", str(brief), "--tr2", str(tr2), "--trd", str(trd)]
            completed = subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(completed.returncode, 0, completed.stdout + completed.stderr)
            original_trd = read(trd)
            original_brief = read(brief)
            source = tr2 / "ch03-功能性需求.md"
            original_source = read(source)
            source.write_text(original_source + "\n唯一编号（REQ-XXX）\n", encoding="utf-8")
            placeholder = subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(placeholder.returncode, 0, placeholder.stdout + placeholder.stderr)
            self.assertEqual(read(source), original_source + "\n唯一编号（REQ-XXX）\n")

            source.write_text(original_source + "\nREQ-003\n", encoding="utf-8")
            missing = subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
            self.assertNotEqual(missing.returncode, 0)
            self.assertIn("BRIEF-REQ-MISSING", {item["code"] for item in json.loads(missing.stdout)["issues"]})
            source.write_text(original_source, encoding="utf-8")

            for target, content, code in (
                (brief, original_brief.replace("| REQ-002 |", "| REQ-XXX |"), "BRIEF-REQ-ID"),
                (trd, original_trd.replace("| REQ-002 |", "| REQ-XXX |"), "TRD-MATRIX-REQ"),
            ):
                with self.subTest(code=code):
                    target.write_text(content, encoding="utf-8")
                    invalid = subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
                    self.assertNotEqual(invalid.returncode, 0)
                    self.assertIn(code, {item["code"] for item in json.loads(invalid.stdout)["issues"]})
                    brief.write_text(original_brief, encoding="utf-8")
                    trd.write_text(original_trd, encoding="utf-8")
            trd.write_text(original_trd.replace("L1：纯文档落实", "L1"), encoding="utf-8")
            missing_risk_basis = subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
            self.assertNotEqual(missing_risk_basis.returncode, 0)
            self.assertIn("TRD-MATRIX-RISK", missing_risk_basis.stdout)
            trd.write_text(original_trd, encoding="utf-8")
            brief.write_text(read(brief).replace("完成能力 A 的系统设计，输入输出和异常边界均已明确", "参见上游"), encoding="utf-8")
            leaked = subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
            self.assertNotEqual(leaked.returncode, 0)
            self.assertIn("BRIEF-REQ-NOT-SELF-CONTAINED", leaked.stdout)
            brief.write_text(read(brief).replace("参见上游", "完成能力 A 的系统设计，输入输出和异常边界均已明确"), encoding="utf-8")
            brief.write_text(read(brief).replace("具体排版由 Plan 在该边界内落实", "接口文案未规定，由总体设计决定"), encoding="utf-8")
            unresolved_obligation = subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
            self.assertNotEqual(unresolved_obligation.returncode, 0)
            self.assertIn("BRIEF-REQ-UNRESOLVED", unresolved_obligation.stdout)
            brief.write_text(read(brief).replace("接口文案未规定，由总体设计决定", "具体排版由 Plan 在该边界内落实"), encoding="utf-8")
            brief.write_text(read(brief).replace("| confirmed |", "| decision_required |", 1), encoding="utf-8")
            unresolved = subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
            self.assertNotEqual(unresolved.returncode, 0)
            self.assertIn("BRIEF-GATE-STATUS", unresolved.stdout)


class EvaluatorSchemaTests(unittest.TestCase):
    def _write_incremental_fixture(
        self, root: Path, partitions: dict, changed_review_id: int | None = 3, current_contract_shift: bool = True
    ) -> Path:
        evaluation = root / ".cospowers" / "docs" / "3-overall-design" / "internal" / "evaluation"
        result_hashes = {}
        for round_number in (1, 2):
            review_root = evaluation / f"round-{round_number}"
            review_root.mkdir(parents=True, exist_ok=True)
            for partition in partitions["reviews"]:
                review_id = partition["reviewId"]
                base_hash = hashlib.sha256(f"review-{review_id}".encode()).hexdigest()
                current_hash = (
                    hashlib.sha256(f"review-{review_id}-changed".encode()).hexdigest()
                    if round_number == 2 and review_id == changed_review_id else base_hash
                )
                (review_root / f"mechanical-{review_id}.json").write_text(
                    json.dumps({"inputHash": f"sha256:{current_hash}", "readmap": {"checkTasks": []}}),
                    encoding="utf-8",
                )
                if round_number == 1:
                    review = {
                        "scopeId": partition["scopeId"],
                        "reviewId": review_id,
                        "round": 1,
                        "reviewArea": partition["reviewArea"],
                        "assignedCheckIds": partition["assignedCheckIds"],
                        "scannedRuleIds": [f"RULE-{review_id}-01"],
                        "checks": [
                            {"id": check_id, "passed": True, "details": "checked", "evidenceRefs": []}
                            for check_id in partition["assignedCheckIds"]
                        ],
                        "findings": [],
                        "unverified": [],
                    }
                    (review_root / f"review-{review_id}.json").write_text(
                        json.dumps(review, ensure_ascii=False), encoding="utf-8"
                    )
                    result_hashes[str(review_id)] = canonical_sha256(review)
        previous_report = {
            "round": 1,
            "status": "revision_required",
            "mode": "full",
            "reviewExecution": {"resultHashes": result_hashes},
            "redlines": [{} for _ in range(3)],
            "dimensions": [{} for _ in range(5)],
            "findings": [],
        }
        report_text = json.dumps(previous_report)
        (evaluation / "overall-design-evaluation.json").write_text(report_text, encoding="utf-8")
        (evaluation / "round-1" / "evaluation-report.json").write_text(report_text, encoding="utf-8")
        return evaluation

    def test_round_four_is_reserved_but_executable_for_evidence_closure(self):
        script = SKILLS / "cos-overall-design" / "scripts" / "finalize-overall-design-evaluation.mjs"
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / ".cospowers").mkdir()
            prepared = subprocess.run(
                ["node", str(script), "prepare", "--round", "4"], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(prepared.returncode, 0, prepared.stderr)
            payload = json.loads(prepared.stdout)
            self.assertEqual(payload["round"], 4)
            self.assertTrue(all("round-4" in item["resultPath"] for item in payload["reviewPaths"]))

    def test_finalize_script_prepares_reviews_and_builds_report(self):
        script = SKILLS / "cos-overall-design" / "scripts" / "finalize-overall-design-evaluation.mjs"
        partitions = json.loads(read(SKILLS / "overall-design-evaluator" / "references" / "review-partitions.json"))
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / ".cospowers").mkdir()
            prepared = subprocess.run(
                ["node", str(script), "prepare", "--round", "1"], cwd=root,
                check=True, capture_output=True, text=True, encoding="utf-8",
            )
            payload = json.loads(prepared.stdout)
            self.assertEqual(len(payload["reviewPaths"]), 8)
            for partition, item in zip(partitions["reviews"], payload["reviewPaths"]):
                review = {
                    "scopeId": partition["scopeId"],
                    "reviewId": partition["reviewId"],
                    "round": 1,
                    "reviewArea": partition["reviewArea"],
                    "assignedCheckIds": partition["assignedCheckIds"],
                    "scannedRuleIds": [f"RULE-{partition['reviewId']}-01"],
                    "checks": [
                        {"id": check_id, "passed": True, "details": "checked", "evidenceRefs": ["source.md"]}
                        for check_id in partition["assignedCheckIds"]
                    ],
                    "findings": [],
                    "unverified": [],
                }
                Path(item["resultPath"]).write_text(json.dumps(review, ensure_ascii=False), encoding="utf-8")

            finalized = subprocess.run(
                ["node", str(script), "finalize", "--round", "1"], cwd=root,
                check=True, capture_output=True, text=True, encoding="utf-8",
            )
            result = json.loads(finalized.stdout)
            self.assertEqual(result["reportStatus"], "passed")
            self.assertEqual(result["score"], 100)
            report = json.loads(Path(result["reportPath"]).read_text(encoding="utf-8"))
            self.assertNotIn("mechanicalChecks", report)
            self.assertNotIn("semanticGate", report)
            self.assertEqual(len(report["redlines"]), 3)
            self.assertEqual(report["reviewExecution"]["executedReviewIds"], list(range(1, 9)))

            # An ordinary failed check may remain when the total still reaches 90.
            first_path = Path(payload["reviewPaths"][0]["resultPath"])
            ordinary = json.loads(read(first_path))
            check_id = ordinary["checks"][0]["id"]
            ordinary["checks"][0]["passed"] = False
            ordinary["findings"] = [{
                "checkId": check_id, "ruleId": check_id, "severity": "Error",
                "blocking": True, "owner": "execute", "file": "ch02.md", "location": "§2",
                "excerpt": "x", "problem": "missing detail", "evidence": "e", "repair": "r",
                "dimension": "requirements_completeness", "affectedReqs": [],
                "authorityRefs": [], "artifactRefs": [], "ruleRefs": [],
            }] * 2
            first_path.write_text(json.dumps(ordinary), encoding="utf-8")
            # Reset only this temporary fixture's immutable snapshot for the next case.
            (first_path.parent / "evaluation-report.json").unlink()
            accepted = subprocess.run(
                ["node", str(script), "finalize", "--round", "1"], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(accepted.returncode, 0, accepted.stderr)
            self.assertEqual(json.loads(accepted.stdout)["score"], 90)
            self.assertEqual(json.loads(accepted.stdout)["reportStatus"], "passed")
            ordinary["findings"][0]["severity"] = "Critical"
            first_path.write_text(json.dumps(ordinary), encoding="utf-8")
            rejected = subprocess.run(
                ["node", str(script), "finalize", "--round", "1"], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertNotEqual(rejected.returncode, 0)
            self.assertIn("REVIEW_CONTRACT", rejected.stderr)

            review_root = root / ".cospowers" / "docs" / "3-overall-design" / "internal" / "evaluation" / "round-1"
            review1 = json.loads(read(review_root / "review-1.json"))
            review1.pop("checks")
            (review_root / "review-1.json").write_text(json.dumps(review1), encoding="utf-8")
            invalid = subprocess.run(
                ["node", str(script), "finalize", "--round", "1"], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertNotEqual(invalid.returncode, 0)
            self.assertIn("REVIEW_CONTRACT", invalid.stderr)

    def test_reuse_is_adjacent_partitioned_and_contract_safe(self):
        script = SKILLS / "cos-overall-design" / "scripts" / "finalize-overall-design-evaluation.mjs"
        partitions = json.loads(read(SKILLS / "overall-design-evaluator" / "references" / "review-partitions.json"))
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            evaluation = self._write_incremental_fixture(root, partitions)
            for review_id in (3, 4):
                stale = json.loads(read(evaluation / "round-1" / f"review-{review_id}.json"))
                stale["round"] = 2
                (evaluation / "round-2" / f"review-{review_id}.json").write_text(
                    json.dumps(stale, ensure_ascii=False), encoding="utf-8"
                )

            reused = subprocess.run(
                ["node", str(script), "reuse", "--round", "2"],
                cwd=root,
                check=True,
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            payload = json.loads(reused.stdout)
            self.assertEqual(payload["baseRound"], 1)
            self.assertEqual(payload["reusedReviewIds"], [1, 2, 4, 5, 6, 7, 8])
            self.assertEqual(payload["pendingReviewIds"], [3])
            manifest = json.loads(read(evaluation / "round-2" / "review-execution.json"))
            self.assertEqual(manifest["pendingReviewIds"], [3])
            for review_id in payload["reusedReviewIds"]:
                copied = json.loads(read(evaluation / "round-2" / f"review-{review_id}.json"))
                self.assertEqual(copied["round"], 2)
            self.assertFalse((evaluation / "round-2" / "review-3.json").exists())
            self.assertTrue((evaluation / "round-2" / "review-4.json").exists())

            manifest_path = evaluation / "round-2" / "review-execution.json"
            original_manifest = read(manifest_path)
            tampered = json.loads(original_manifest)
            tampered["reusedReviewIds"].append(3)
            tampered["pendingReviewIds"].remove(3)
            manifest_path.write_text(json.dumps(tampered), encoding="utf-8")
            forged = subprocess.run(
                ["node", str(script), "finalize", "--round", "2"], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertNotEqual(forged.returncode, 0)
            self.assertIn("REVIEW_EXECUTION", forged.stderr)

            manifest_path.write_text(original_manifest, encoding="utf-8")
            manifest_path.unlink()
            missing_manifest = subprocess.run(
                ["node", str(script), "finalize", "--round", "2"], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertNotEqual(missing_manifest.returncode, 0)
            self.assertIn("REVIEW_EXECUTION", missing_manifest.stderr)

    def test_first_round_and_missing_base_report_fall_back_to_all_pending(self):
        script = SKILLS / "cos-overall-design" / "scripts" / "finalize-overall-design-evaluation.mjs"
        partitions = json.loads(read(SKILLS / "overall-design-evaluator" / "references" / "review-partitions.json"))
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            evaluation = self._write_incremental_fixture(root, partitions)
            first = subprocess.run(
                ["node", str(script), "reuse", "--round", "1"], cwd=root, check=True,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(json.loads(first.stdout)["pendingReviewIds"], list(range(1, 9)))
            (evaluation / "overall-design-evaluation.json").unlink()
            second = subprocess.run(
                ["node", str(script), "reuse", "--round", "2"], cwd=root, check=True,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(json.loads(second.stdout)["pendingReviewIds"], list(range(1, 9)))

    def test_previous_raw_result_must_match_the_finalized_report(self):
        script = SKILLS / "cos-overall-design" / "scripts" / "finalize-overall-design-evaluation.mjs"
        partitions = json.loads(read(SKILLS / "overall-design-evaluator" / "references" / "review-partitions.json"))
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            evaluation = self._write_incremental_fixture(root, partitions)
            previous = evaluation / "round-1" / "review-1.json"
            changed = json.loads(read(previous))
            changed["checks"][0]["details"] = "late mutation after finalize"
            previous.write_text(json.dumps(changed, ensure_ascii=False), encoding="utf-8")
            reused = subprocess.run(
                ["node", str(script), "reuse", "--round", "2"], cwd=root, check=True,
                capture_output=True, text=True, encoding="utf-8",
            )
            payload = json.loads(reused.stdout)
            self.assertIn(1, payload["pendingReviewIds"])
            self.assertNotIn(1, payload["reusedReviewIds"])

    def test_incremental_finalize_is_idempotent_after_latest_report_advances(self):
        script = SKILLS / "cos-overall-design" / "scripts" / "finalize-overall-design-evaluation.mjs"
        partitions = json.loads(read(SKILLS / "overall-design-evaluator" / "references" / "review-partitions.json"))
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self._write_incremental_fixture(root, partitions, changed_review_id=None, current_contract_shift=False)
            reused = subprocess.run(
                ["node", str(script), "reuse", "--round", "2"], cwd=root, check=True,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(json.loads(reused.stdout)["pendingReviewIds"], [])
            for _ in range(2):
                finalized = subprocess.run(
                    ["node", str(script), "finalize", "--round", "2"], cwd=root,
                    capture_output=True, text=True, encoding="utf-8",
                )
                self.assertEqual(finalized.returncode, 0, finalized.stderr)
                self.assertEqual(json.loads(finalized.stdout)["reportStatus"], "passed")

    def test_schema_covers_original_evaluation_and_revision_owners(self):
        schema = json.loads(read(SKILLS / "overall-design-evaluator" / "references" / "evaluation.schema.json"))
        self.assertEqual(schema["properties"]["mode"], {"const": "full"})
        self.assertEqual(schema["properties"]["round"]["maximum"], 4)
        self.assertNotIn("mechanicalChecks", schema["properties"])
        self.assertNotIn("semanticGate", schema["properties"])
        self.assertEqual(
            set(schema["properties"]["reviewExecution"]["required"]),
            {"strategy", "baseRound", "inputHashes", "resultHashes", "reusedReviewIds", "executedReviewIds"},
        )
        self.assertEqual(set(schema["$defs"]["reviewHashes"]["required"]), {str(i) for i in range(1, 9)})
        self.assertEqual(
            set(schema["$defs"]["finding"]["properties"]["owner"]["enum"]),
            {"main", "execute", None},
        )
        self.assertEqual(set(schema["properties"]["status"]["enum"]), {"passed", "revision_required"})

    def test_only_original_rule_families_and_fixed_checks_remain(self):
        references = SKILLS / "overall-design-evaluator" / "references"
        self.assertFalse((references / "mechanical-checks.md").exists())
        body = read(SKILLS / "overall-design-evaluator" / "SKILL.md")
        self.assertNotIn("semantic_residual", body)
        rules = REPO_ROOT / "plugins/cospowers-master/rules/3-overall-design/rules"
        for relative in (
            "design-review/design-01-doc-writing-standards-checklist.md",
            "design-review/design-02-tech-requirements-design-checklist.md",
            "design-review/design-03-overall-design-checklist.md",
            "design-review/design-05-i18n-design-checklist.md",
            "design-review/design-06-never-again-principles-checklist.md",
            "design-review/模块设计规范.md",
            "business/API开发规范.md",
            "business/OpenAPI文档规范.md",
            "business/错误码规范.md",
            "dfx/安全.md",
            "dfx/性能.md",
        ):
            self.assertTrue((rules / relative).is_file(), relative)

    def test_reviewer_templates_satisfy_task_and_review_contracts(self):
        reviewer = SKILLS / "overall-design-evaluator"
        template_paths = [reviewer / "templates" / name for name in (
            "check-passed.json", "check-failed.json"
        )]
        for path in template_paths:
            self.assertIn(f"(templates/{path.name})", read(reviewer / "SKILL.md"))
        templates = [json.loads(read(path)) for path in template_paths]
        self.assertEqual(len(templates), 2)
        self.assertEqual([item["check"]["passed"] for item in templates], [True, False])
        partitions = json.loads(read(reviewer / "references" / "review-partitions.json"))["reviews"]
        task_validator = (reviewer / "scripts" / "manage-check-results.mjs").as_uri()
        review_validator = reviewer / "scripts" / "validate-review-contract.mjs"
        with tempfile.TemporaryDirectory() as directory:
            for index, result in enumerate(templates):
                with self.subTest(template=index):
                    # Bind example identities to a task, as prepare does in a real run.
                    task = {key: result[key] for key in (
                        "taskId", "reviewId", "round", "checkId", "unitId", "taskKind", "inputHash"
                    )}
                    code = f"""
import {{ validateTaskResult }} from {json.dumps(task_validator)};
import {{ readFileSync }} from 'node:fs';
const {{task, result}} = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify(validateTaskResult(task, result)));
"""
                    checked = subprocess.run(
                        ["node", "--input-type=module", "-e", code],
                        input=json.dumps({"task": task, "result": result}),
                        capture_output=True, text=True, encoding="utf-8",
                    )
                    self.assertEqual(checked.returncode, 0, checked.stderr)
                    self.assertEqual(json.loads(checked.stdout), [])
                    partition = next(p for p in partitions if p["reviewId"] == result["reviewId"])
                    review = {
                        "scopeId": partition["scopeId"], "reviewId": result["reviewId"],
                        "round": result["round"], "reviewArea": partition["reviewArea"],
                        "assignedCheckIds": partition["assignedCheckIds"],
                        "scannedRuleIds": result["scannedRuleIds"],
                        "checks": [result["check"] if check_id == result["checkId"] else {
                            "id": check_id, "passed": True, "details": "ok", "evidenceRefs": []
                        } for check_id in partition["assignedCheckIds"]],
                        "findings": result["findings"], "unverified": result["unverified"],
                    }
                    path = Path(directory) / f"review-{index}.json"
                    path.write_text(json.dumps(review, ensure_ascii=False), encoding="utf-8")
                    checked = subprocess.run(
                        ["node", str(review_validator), "--review", str(path)],
                        capture_output=True, text=True, encoding="utf-8",
                    )
                    self.assertEqual(checked.returncode, 0, checked.stdout + checked.stderr)

    def test_validate_review_contract_catches_format_errors(self):
        script = SKILLS / "overall-design-evaluator" / "scripts" / "validate-review-contract.mjs"
        partitions = json.loads(read(SKILLS / "overall-design-evaluator" / "references" / "review-partitions.json"))
        security = next(p for p in partitions["reviews"] if p["scopeId"] == "EVAL-SECURITY")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            valid = {
                "scopeId": security["scopeId"],
                "reviewId": security["reviewId"],
                "round": 1,
                "reviewArea": security["reviewArea"],
                "assignedCheckIds": security["assignedCheckIds"],
                "scannedRuleIds": ["安全.md#SEC-API-01"],
                "checks": [
                    {"id": check_id, "passed": True, "details": "ok", "evidenceRefs": []}
                    for check_id in security["assignedCheckIds"]
                ],
                "findings": [],
                "unverified": [],
            }
            good = root / "review.json"
            good.write_text(json.dumps(valid, ensure_ascii=False), encoding="utf-8")
            ok = subprocess.run(
                ["node", str(script), "--review", str(good)],
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(ok.returncode, 0, ok.stderr)

            builtin = {
                **valid,
                "scannedRuleIds": [],
                "findings": [{
                    "checkId": security["assignedCheckIds"][0],
                    "ruleId": security["assignedCheckIds"][0],
                    "ruleRefs": [],
                    "severity": "Info", "blocking": False, "owner": None,
                    "file": "ch06.md", "location": "§6.4", "excerpt": "existing design",
                    "problem": "optional improvement", "evidence": "design text",
                    "dimension": "standards_compliance", "repair": "consider improvement",
                    "affectedReqs": [], "authorityRefs": [], "artifactRefs": ["ch06.md#§6.4"],
                }],
            }
            builtin_path = root / "builtin.json"
            builtin_path.write_text(json.dumps(builtin), encoding="utf-8")
            builtin_ok = subprocess.run(
                ["node", str(script), "--review", str(builtin_path)],
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(builtin_ok.returncode, 0, builtin_ok.stdout)

            malformed = dict(valid)
            malformed["checks"] = {"not": "an array"}
            bad = root / "bad.json"
            bad.write_text(json.dumps(malformed), encoding="utf-8")
            failed = subprocess.run(
                ["node", str(script), "--review", str(bad)],
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(failed.returncode, 1)
            self.assertIn("CHECK_FIELD", failed.stdout)

            top_level = root / "top-level.json"
            top_level.write_text("[]", encoding="utf-8")
            failed = subprocess.run(
                ["node", str(script), "--review", str(top_level)],
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(failed.returncode, 1)
            self.assertIn("REVIEW_FIELD", failed.stdout)

            reliability = next(p for p in partitions["reviews"] if p["scopeId"] == "EVAL-RELIABILITY")
            redline = {
                "scopeId": reliability["scopeId"],
                "reviewId": reliability["reviewId"],
                "round": 1,
                "reviewArea": reliability["reviewArea"],
                "assignedCheckIds": reliability["assignedCheckIds"],
                "scannedRuleIds": ["design-rule#R2"],
                "checks": [
                    {"id": check_id, "passed": check_id != "R2", "details": "checked", "evidenceRefs": []}
                    for check_id in reliability["assignedCheckIds"]
                ],
                "findings": [
                    {
                        "checkId": "R2", "ruleId": "design-rule#R2", "severity": "Critical",
                        "ruleRefs": [{"path": str(root / "design-rule.md"), "section": "R2"}],
                        "blocking": True, "owner": "execute", "file": "ch06.md", "location": "§6.2",
                        "excerpt": "blocking evidence", "problem": "redline failed", "evidence": "evidence",
                        "dimension": "architecture_quality", "repair": "repair blocking issue",
                        "affectedReqs": [], "authorityRefs": [], "artifactRefs": ["ch06.md#§6.2"],
                    },
                    {
                        "checkId": "R2", "ruleId": "design-rule#R2", "severity": "Info",
                        "ruleRefs": [{"path": str(root / "design-rule.md"), "section": "R2"}],
                        "blocking": False, "owner": None, "file": "ch06.md", "location": "§6.3",
                        "excerpt": "advisory evidence", "problem": "optional improvement", "evidence": "evidence",
                        "dimension": "architecture_quality", "repair": "consider improvement",
                        "affectedReqs": [], "authorityRefs": [], "artifactRefs": ["ch06.md#§6.3"],
                    },
                ],
                "unverified": [],
            }
            redline_path = root / "redline.json"
            redline_path.write_text(json.dumps(redline, ensure_ascii=False), encoding="utf-8")
            accepted = subprocess.run(
                ["node", str(script), "--review", str(redline_path)],
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(accepted.returncode, 0, accepted.stdout)

            redline["findings"][0]["severity"] = "Error"
            redline_path.write_text(json.dumps(redline, ensure_ascii=False), encoding="utf-8")
            rejected = subprocess.run(
                ["node", str(script), "--review", str(redline_path)],
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(rejected.returncode, 1)
            self.assertIn("FINDING_REDLINE", rejected.stdout)

    def test_required_design_templates_live_in_master_plugin(self):
        templates = REPO_ROOT / "plugins/cospowers-master/templates/3-overall-design"
        self.assertFalse(any((PLUGIN_ROOT / "templates").rglob("*.*")))
        config = json.loads(read(PLUGIN_ROOT / "cospowers.config.json"))
        for path in config["templates"].values():
            self.assertTrue(path.startswith(".cospowers/templates/3-overall-design/"))
        chapters = templates / "design" / "overall-design"
        for number in range(2, 8):
            self.assertTrue(any(chapters.glob(f"ch{number:02d}-*.md")))
        for number in range(8, 12):
            self.assertFalse(any(chapters.glob(f"ch{number:02d}-*.md")))
        self.assertEqual(len(list((chapters / "technical-requirements-design").glob("*.md"))), 3)
        for name in ("overall-design-template.md", "openapi-template.yaml"):
            self.assertTrue((templates / name).exists())
        self.assertTrue((SKILLS / "cos-overall-design" / "templates" / "design-brief-template.md").exists())
        self.assertFalse((templates / "design-brief-template.md").exists())
        index_template = read(templates / "overall-design-template.md")
        self.assertIn("(technical-requirements-design/1-技术需求设计.md)", index_template)
        self.assertNotIn("(design/overall-design/technical-requirements-design/", index_template)
        rules = REPO_ROOT / "plugins/cospowers-master/rules/3-overall-design/rules"
        for directory in ("design-review", "dfx", "business"):
            self.assertTrue((rules / directory).is_dir())
        self.assertTrue((REPO_ROOT / "plugins/cospowers-master/rules/3-overall-design/authoring-rules.md").is_file())
        self.assertTrue((PLUGIN_ROOT / "rules/trd-analysis-method.md").is_file())
        self.assertFalse((PLUGIN_ROOT / "rules/authoring-rules.md").exists())

    def test_module_whitelist_and_ipd_resources_are_absent(self):
        config = json.loads(read(PLUGIN_ROOT / "cospowers.config.json"))
        self.assertNotIn("kb", config)
        self.assertFalse((SKILLS / "cos-overall-design" / "scripts" / "read-module-whitelist.mjs").exists())
        self.assertNotIn("task-spec", config["templates"])
        self.assertNotIn("story-module-matrix", config["templates"])
        self.assertNotIn("workflowMcp", config["integrations"])
        self.assertNotIn("moduleDecomposition", config["integrations"])

    def test_check_tasks_prepare_and_aggregate_back_to_partition(self):
        script = SKILLS / "overall-design-evaluator" / "scripts" / "manage-check-results.mjs"
        partitions = json.loads(read(SKILLS / "overall-design-evaluator" / "references" / "review-partitions.json"))
        partition = next(item for item in partitions["reviews"] if item["scopeId"] == "EVAL-PERFORMANCE")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            review_root = root / ".cospowers" / "docs" / "3-overall-design" / "internal" / "evaluation" / "round-1"
            review_root.mkdir(parents=True)
            (review_root / "review-execution.json").write_text(
                json.dumps({"round": 1, "pendingReviewIds": [partition["reviewId"]]}), encoding="utf-8",
            )
            tasks = [{
                "groupId": partition["scopeId"],
                "unitId": check_id,
                "checkId": check_id,
                "taskKind": "check",
                "responsibility": "执行原版性能检查",
                "ruleRefs": [],
                "authorityRefs": [],
                "artifactRefs": [],
            } for check_id in partition["assignedCheckIds"]]
            input_hash = "sha256:" + ("a" * 64)
            (review_root / f"mechanical-{partition['reviewId']}.json").write_text(json.dumps({
                "scopeId": partition["scopeId"],
                "reviewId": partition["reviewId"],
                "round": 1,
                "reviewArea": partition["reviewArea"],
                "assignedCheckIds": partition["assignedCheckIds"],
                "inputHash": input_hash,
                "readmap": {"checkTasks": tasks},
            }), encoding="utf-8")

            prepared = subprocess.run(
                ["node", str(script), "prepare", "--round", "1"], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(prepared.returncode, 0, prepared.stderr)
            reviewer = json.loads(prepared.stdout)["pendingReviewers"][0]
            pending = json.loads(read(Path(reviewer["worklistPath"])))["tasks"]
            self.assertEqual([task["checkId"] for task in pending], partition["assignedCheckIds"])

            for index, task in enumerate(pending):
                result = {
                    "taskId": task["taskId"],
                    "reviewId": partition["reviewId"],
                    "round": 1,
                    "checkId": task["checkId"],
                    "unitId": task["unitId"],
                    "taskKind": "check",
                    "inputHash": input_hash,
                    "scannedRuleIds": [task["checkId"]],
                    "check": {"id": task["checkId"], "passed": True, "details": task["unitId"], "evidenceRefs": []},
                    "findings": [],
                    "unverified": [],
                }
                Path(task["resultPath"]).write_text(json.dumps(result), encoding="utf-8")
                if index == 0:
                    resumed = subprocess.run(
                        ["node", str(script), "prepare", "--round", "1"], cwd=root,
                        capture_output=True, text=True, encoding="utf-8",
                    )
                    self.assertEqual(json.loads(resumed.stdout)["completedTaskCount"], 1)
                    # A fresh coordinator passes only regenerated coordinates.
                    # Its Reviewer receives just unfinished tasks, with identities intact.
                    resumed_reviewer = json.loads(resumed.stdout)["pendingReviewers"][0]
                    for key in ("groupId", "reviewId", "round", "inputHash", "worklistPath"):
                        self.assertEqual(resumed_reviewer[key], reviewer[key])
                    remaining = json.loads(read(Path(resumed_reviewer["worklistPath"])))
                    self.assertEqual(remaining["tasks"], pending[1:])

                    result["findings"] = [{
                        "checkId": task["checkId"], "ruleId": "unregistered-rule#1",
                        "ruleRefs": [],
                        "severity": "Info", "blocking": False, "owner": None,
                        "file": "ch06.md", "location": "§6.1", "excerpt": "x",
                        "problem": "advisory", "evidence": "e", "dimension": "standards_compliance",
                        "repair": "r", "affectedReqs": [], "authorityRefs": [], "artifactRefs": [],
                    }]
                    Path(task["resultPath"]).write_text(json.dumps(result), encoding="utf-8")
                    rejected = subprocess.run(
                        ["node", str(script), "prepare", "--round", "1"], cwd=root,
                        capture_output=True, text=True, encoding="utf-8",
                    )
                    self.assertEqual(json.loads(rejected.stdout)["completedTaskCount"], 0)
                    result["findings"] = []
                    Path(task["resultPath"]).write_text(json.dumps(result), encoding="utf-8")

            aggregated = subprocess.run(
                ["node", str(script), "aggregate", "--round", "1"], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(aggregated.returncode, 0, aggregated.stderr)
            review = json.loads(read(review_root / f"review-{partition['reviewId']}.json"))
            self.assertEqual([item["id"] for item in review["checks"]], partition["assignedCheckIds"])
            saved_results = {task["resultPath"]: Path(task["resultPath"]).read_bytes() for task in pending}
            # A lost coordinator/Reviewer final message does not reopen valid task results.
            complete_prepare = subprocess.run(
                ["node", str(script), "prepare", "--round", "1"], cwd=root,
                capture_output=True, text=True, encoding="utf-8",
            )
            self.assertEqual(json.loads(complete_prepare.stdout)["pendingReviewers"], [])
            self.assertEqual(json.loads(complete_prepare.stdout)["completedTaskCount"], len(pending))
            for path, contents in saved_results.items():
                self.assertEqual(Path(path).read_bytes(), contents)

    def test_invalid_finding_contracts_remain_pending_and_recover_locally(self):
        reviewer = SKILLS / "overall-design-evaluator"
        script = reviewer / "scripts" / "manage-check-results.mjs"
        partitions = json.loads(read(reviewer / "references" / "review-partitions.json"))["reviews"]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            review_root = root / ".cospowers/docs/3-overall-design/internal/evaluation/round-1"
            review_root.mkdir(parents=True)
            (review_root / "review-execution.json").write_text(json.dumps({
                "round": 1, "pendingReviewIds": [p["reviewId"] for p in partitions],
            }), encoding="utf-8")
            for partition in partitions:
                (review_root / f"mechanical-{partition['reviewId']}.json").write_text(json.dumps({
                    **partition, "round": 1, "inputHash": "sha256:" + "a" * 64,
                    "readmap": {"checkTasks": [{
                        "groupId": partition["scopeId"], "unitId": check_id,
                        "checkId": check_id, "taskKind": "check",
                        "ruleRefs": [], "authorityRefs": [], "artifactRefs": [],
                    } for check_id in partition["assignedCheckIds"]]},
                }), encoding="utf-8")

            def run(mode, expected=0):
                result = subprocess.run(
                    ["node", str(script), mode, "--round", "1"], cwd=root,
                    capture_output=True, text=True, encoding="utf-8",
                )
                self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
                return json.loads(result.stdout if expected == 0 else result.stderr)

            tasks = {}
            originals = {}
            for group in run("prepare")["pendingReviewers"]:
                for task in json.loads(read(Path(group["worklistPath"])))["tasks"]:
                    tasks[task["checkId"]] = task
                    result = {key: task[key] for key in (
                        "taskId", "reviewId", "round", "checkId", "unitId", "taskKind", "inputHash",
                    )}
                    result.update({
                        "scannedRuleIds": [], "findings": [], "unverified": [],
                        "check": {"id": task["checkId"], "passed": True, "details": "ok", "evidenceRefs": []},
                    })
                    path = Path(task["resultPath"])
                    path.write_text(json.dumps(result), encoding="utf-8")
                    originals[path] = path.read_bytes()
            self.assertEqual(run("prepare")["pendingReviewers"], [])
            self.assertEqual(run("aggregate")["status"], "completed")

            cases = [
                ("SYS-INTEGRATION-01", "Critical", True, "FINDING_SEVERITY", "Error"),
                ("SYS-INTEGRATION-01", "Warning", True, "FINDING_SEVERITY", "Error"),
                ("SYS-INTEGRATION-01", "Error", False, "FINDING_ADVISORY", "Warning"),
                ("SYS-INTEGRATION-01", "Critical", False, "FINDING_ADVISORY", "Info"),
                *[(check_id, "Error", True, "FINDING_REDLINE", "Critical") for check_id in ("R1", "R2", "R3")],
            ]
            for check_id, severity, blocking, error_code, corrected_severity in cases:
                with self.subTest(check=check_id, severity=severity):
                    task = tasks[check_id]
                    path = Path(task["resultPath"])
                    result = json.loads(originals[path])
                    result["check"]["passed"] = not blocking
                    result["findings"] = [{
                        "checkId": check_id, "ruleId": check_id, "severity": severity,
                        "blocking": blocking, "owner": "execute" if blocking else None,
                        "file": "ch06.md", "location": "§6.1", "excerpt": "x",
                        "problem": "fixture finding", "evidence": "e", "dimension": "standards_compliance",
                        "repair": "r", "affectedReqs": [], "authorityRefs": [], "artifactRefs": [], "ruleRefs": [],
                    }]
                    path.write_text(json.dumps(result), encoding="utf-8")
                    prepared = run("prepare")
                    self.assertEqual(prepared["completedTaskCount"], len(tasks) - 1)
                    self.assertEqual([p["reviewId"] for p in prepared["pendingReviewers"]], [task["reviewId"]])
                    worklist = json.loads(read(Path(prepared["pendingReviewers"][0]["worklistPath"])))
                    self.assertEqual([t["taskId"] for t in worklist["tasks"]], [task["taskId"]])
                    rejected = run("aggregate", expected=1)
                    self.assertEqual(rejected["code"], "CHECK_RESULTS_INVALID")
                    self.assertEqual(rejected["invalidTaskIds"], [task["taskId"]])
                    self.assertIn(error_code, [issue["code"] for issue in rejected["issues"]])
                    self.assertTrue(all(issue["taskId"] == task["taskId"] and issue["message"] for issue in rejected["issues"]))

                    # Simulate only the owning Reviewer correcting its result.
                    result["findings"][0]["severity"] = corrected_severity
                    path.write_text(json.dumps(result), encoding="utf-8")
                    self.assertEqual(run("prepare")["pendingReviewers"], [])
                    self.assertEqual(run("aggregate")["status"], "completed")
                    for other, contents in originals.items():
                        if other != path:
                            self.assertEqual(other.read_bytes(), contents)
                    path.write_bytes(originals[path])

    def test_openapi_doc_spec_landed_in_template_rules_and_validator(self):
        template = read(REPO_ROOT / "plugins/cospowers-master/templates/3-overall-design/openapi-template.yaml")
        for key in ("x-sf-field-constraints", "x-sf-api-dependencies", "x-sf-data-mapping"):
            self.assertIn(key, template)
        self.assertIn("版本与接口变更", template)
        self.assertIn("接口语义扩展", template)
        self.assertIn("schema 编写要点", template)
        rules_root = REPO_ROOT / "plugins/cospowers-master/rules/3-overall-design"
        spec = read(rules_root / "rules" / "business" / "API开发规范.md")
        self.assertIn("OpenAPI 文档规范", spec)
        self.assertIn("OpenAPI文档规范.md", spec)
        openapi_spec = read(rules_root / "rules" / "business" / "OpenAPI文档规范.md")
        for key in ("x-sf-field-constraints", "x-sf-api-dependencies", "x-sf-data-mapping"):
            self.assertIn(key, openapi_spec)
        self.assertIn("7.4 接口变更", openapi_spec)
        rules = read(rules_root / "authoring-rules.md")
        self.assertIn("OpenAPI 文档规范", rules)
        self.assertIn("x-sf-", rules)
        validator = read(SKILLS / "overall-design-evaluator" / "scripts" / "mechanical-review.mjs")
        self.assertIn("OpenAPI文档规范.md", validator)
        self.assertIn("API开发规范.md", validator)
        self.assertIn("错误码规范.md", validator)
        self.assertFalse((SKILLS / "finishing-overall-design").exists())
        self.assertFalse((SKILLS / "load-route-c-finishing").exists())


if __name__ == "__main__":
    unittest.main()
