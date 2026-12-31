import json
import re
import subprocess
import tempfile
import unittest
from pathlib import Path


PLUGIN_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PLUGIN_ROOT.parents[1]
PATHS_MODULE = PLUGIN_ROOT / "scripts/paths.mjs"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def frontmatter(path: Path) -> dict[str, str]:
    text = read(path)
    if not text.startswith("---\n"):
        return {}
    return {
        line.split(":", 1)[0].strip(): line.split(":", 1)[1].strip()
        for line in text.split("---\n", 2)[1].splitlines()
        if ":" in line
    }


def dag_field_declarations(body: str) -> list[tuple[str, ...]]:
    declarations = []
    for line in body.splitlines():
        stripped = line.strip().strip("`")
        if re.match(r"^node_id\s*,", stripped):
            declarations.append(tuple(field.strip(" `") for field in stripped.split(",")))
        elif stripped.startswith("|"):
            fields = tuple(field.strip(" `") for field in stripped.strip("|").split("|"))
            if fields and fields[0] == "node_id":
                declarations.append(fields)
    return declarations


class ContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.main = read(PLUGIN_ROOT / "skills/cos-module-design/SKILL.md")
        cls.plan = read(PLUGIN_ROOT / "skills/plan-module-design/SKILL.md")
        cls.execute = read(PLUGIN_ROOT / "skills/execute-module-design/SKILL.md")
        cls.evaluator = read(PLUGIN_ROOT / "skills/module-design-evaluator/SKILL.md")
        cls.cross = read(PLUGIN_ROOT / "skills/cross-design-evaluator/SKILL.md")
        cls.discovery = read(PLUGIN_ROOT / "skills/discover-module-design-context/SKILL.md")
        cls.database = read(PLUGIN_ROOT / "skills/design-module-database/SKILL.md")
        cls.fmea = read(PLUGIN_ROOT / "skills/analyze-module-fmea/SKILL.md")
        cls.fmea_schema = json.loads(read(
            PLUGIN_ROOT / "skills/analyze-module-fmea/references/fmea-result.schema.json"
        ))
        cls.mechanical = read(PLUGIN_ROOT / "skills/module-design-evaluator/references/mechanical-checks.md")
        cls.writer_protocol = read(PLUGIN_ROOT / "skills/execute-module-design/references/writer-protocol.md")
        cls.governance = read(PLUGIN_ROOT / "skills/cos-module-design/references/source-and-design-governance.md")
        cls.decomposition = read(
                    PLUGIN_ROOT / "skills/cos-module-design/references/evidence-module-decomposition-protocol.md"
                )
        cls.master_governance = read(
            REPO_ROOT / "plugins/cospowers-master/rules/4-module-design/source-and-design-governance.md"
        )
        cls.authoring = read(PLUGIN_ROOT / "skills/cos-module-design/references/authoring-rules.md")
        cls.option = read(REPO_ROOT / "plugins/cospowers-master/templates/4-module-design/design/module-design/模块方案选型.md")
        cls.flow = read(REPO_ROOT / "docs/standards/module-design-stage-flow.md")
        cls.user_manual = read(REPO_ROOT / "plugins/cospowers-master/USER_MANUAL.md")

    def test_plugin_structure_and_eight_skills(self):
        manifest = json.loads(read(PLUGIN_ROOT / ".claude-plugin/plugin.json"))
        config = json.loads(read(PLUGIN_ROOT / "cospowers.config.json"))
        self.assertEqual(manifest["version"], config["_version"])
        skills = {frontmatter(p)["name"]: frontmatter(p).get("user-invocable", "true")
                  for p in (PLUGIN_ROOT / "skills").glob("*/SKILL.md")}
        self.assertEqual(len(skills), 8)
        self.assertEqual(skills["cos-module-design"], "true")
        self.assertTrue(all(v == "false" for k, v in skills.items() if k != "cos-module-design"))
        self.assertFalse((PLUGIN_ROOT / "skills/load-mode-a-finishing").exists())
        self.assertFalse((PLUGIN_ROOT / "skills/finishing-module-design").exists())
        self.assertFalse(list(PLUGIN_ROOT.rglob("openai.yaml")))
        codex_manifest = json.loads(read(PLUGIN_ROOT / ".codex-plugin/plugin.json"))
        self.assertEqual(codex_manifest["name"], manifest["name"])
        self.assertEqual(codex_manifest["version"], manifest["version"])
        self.assertEqual(codex_manifest["skills"], "./skills/")
        # 阶段插件不携带 doc-version hook（盖印 hook 由 cospowers-master 独占）。
        self.assertFalse((PLUGIN_ROOT / "hooks").exists())
        self.assertNotIn("hooks", codex_manifest)

    def test_manifest_marketplace_and_config_metadata_match(self):
        manifest = json.loads(read(PLUGIN_ROOT / ".claude-plugin/plugin.json"))
        config = json.loads(read(PLUGIN_ROOT / "cospowers.config.json"))
        self.assertEqual(config["_version"], manifest["version"])
        for marketplace_path in (
            REPO_ROOT / ".claude-plugin/marketplace.json",
            REPO_ROOT / ".codex-plugin/marketplace.json",
        ):
            with self.subTest(marketplace=marketplace_path):
                marketplace = json.loads(read(marketplace_path))
                entry = {item["name"]: item for item in marketplace["plugins"]}[manifest["name"]]
                self.assertEqual(entry["version"], manifest["version"])
                self.assertEqual(entry["source"], "./plugins/cospowers-module-design")
                descriptions = f"{manifest.get('description', '')} {entry.get('description', '')}"
                self.assertIn("TR3", descriptions)
                self.assertIn("OpenAPI", descriptions)

    def test_entry_supports_overall_design_and_evidence_modes(self):
        self.assertIn("承接总体设计阶段或者用户提供的文档", self.main)
        for token in (
            "input_mode=overall_design",
            "input_mode=evidence",
            "module-design-scope.md",
            "2-system-requirements/output",
            "用户输入",
            "一个有效来源",
            "询问用户",
            "autorun=true",
        ):
            self.assertIn(token, self.main)
        self.assertIn("不读取 OpenAPI 正文", self.main)
        self.assertIn("不得自行选择", self.main)
        self.assertNotIn("Mode A", self.main)
        self.assertNotIn("read-mode-a-input", self.main)
        self.assertNotIn("pipeline-router", self.main)

    def test_explicit_external_tr3_is_read_only_and_not_name_constrained(self):
        combined = self.main + self.discovery + self.flow
        for token in ("位于 `projectRoot` 之外", "不要求目录名", "只读"):
            self.assertIn(token, combined)
        self.assertIn("相对路径按 `projectRoot` 解析", combined)

    def test_evidence_scope_reuse_is_path_set_based(self):
        combined = self.main + self.flow
        for token in ("复用", "source_refs", "不检测同一路径"):
            self.assertIn(token, combined)
        self.assertNotRegex(combined, r"source[_ -]?(?:hash|digest)|SHA-?256")

    def test_main_reads_minimal_tr3_context_and_discovery_owns_detailed_extraction(self):
        for bootstrap_constraint in ("启动约束", "不得自行推断", "未列出的启动脚本"):
            self.assertIn(bootstrap_constraint, self.main)
        self.assertIn("§2.3 模块划分", self.main)
        self.assertIn("§5. 模块设计说明", self.main)
        self.assertIn("不读取 OpenAPI 正文", self.main)
        for obsolete_checklist_item in (
            "架构总览 ——",
            "模块静态结构 ——",
            "系统数据架构 ——",
            "系统级 DFX 方案 ——",
            "OpenAPI 规格 ——",
        ):
            self.assertNotIn(obsolete_checklist_item, self.main)

        for detailed_source in (
            "系统架构图",
            "模块依赖关系",
            "模块静态结构",
            "系统数据架构",
            "ch06-系统DFX特性设计.md",
            "端点定义",
            "错误码",
            "schema 类型约束",
        ):
            self.assertNotIn(detailed_source, self.main)

        for discovery_responsibility in (
            "§2.2",
            "§2.3",
            "§2.4",
            "§5.2",
            "§5.3",
            "§5.4",
            "ch06-系统DFX特性设计.md",
            "OpenAPI",
            "OpenAPI",
        ):
            self.assertIn(discovery_responsibility, self.discovery)
        for discovery_detail in (
            "架构",
            "职责",
            "依赖",
            "静态结构",
            "数据",
            "DFX",
            "operation",
            "错误码",
            "schema",
        ):
            self.assertIn(discovery_detail, self.discovery)

        self.assertIn("requiredModules = moduleDesignTargets", self.main)

    def test_discovery_reads_authority_sources_progressively(self):
        overall = self.discovery.split("- **`inputMode=overall_design`：**", 1)[1].split(
            "- **`inputMode=evidence`：**", 1
        )[0]
        evidence = self.discovery.split("- **`inputMode=evidence`：**", 1)[1].split(
            "init 已存在时", 1
        )[0]

        overall_skeleton = "先读取绑定 `index.md` 的目录、章节标题、链接和可定位信息"
        overall_detail = "按当前 QID 和问题域分批读取总体设计"
        self.assertIn("形成本轮输入骨架", overall)
        self.assertIn(overall_skeleton, overall)
        self.assertIn(overall_detail, overall)
        self.assertLess(overall.index(overall_skeleton), overall.index(overall_detail))

        evidence_skeleton = "先读取范围文件和每个 `source_ref` 的入口骨架"
        evidence_detail = "按当前 QID 和问题域分段读取范围文件列出的"
        for token in ("标题、章节、表格标题和可定位范围", evidence_skeleton, evidence_detail):
            self.assertIn(token, evidence)
        self.assertLess(evidence.index(evidence_skeleton), evidence.index(evidence_detail))

    def test_all_target_modules_select_design_modes_before_discovery_and_init(self):
        config = json.loads(read(PLUGIN_ROOT / "cospowers.config.json"))
        self.assertNotIn("DESIGN_MODE", config.get("env", {}))
        self.assertNotIn("moduleDesign.defaultMode", self.main + self.flow + self.user_manual)
        self.assertIn("`designModes`", self.user_manual)
        self.assertIn("module-design-scope.md", self.user_manual)
        for token in (
            "read-autorun-override.mjs",
            "## 模块设计深度选择",
            "所有目标模块采用完整模块设计",
            "所有目标模块采用精简模块设计",
            "为不同目标模块分别绑定不同的设计深度",
            "下一次提问中列出全部 `moduleDesignTargets`",
            "仅重新询问缺失或非法的模块",
            "autorun=false",
            "autorun=true",
            "默认所有模块采用完整模块设计",
            "完整模块设计",
            "精简模块设计",
            "detail",
            "brief",
            "`designModes`",
        ):
            self.assertIn(token, self.main)
        self.assertNotIn("不从项目的 `.cospowers/stage-config.json` 读取", self.main)
        target_selection = self.main.index("用户已指定模块时")
        mode_selection = self.main.index("## 模块设计深度选择")
        discovery = self.main.index("## Discovery 与背景情况简报")
        init = self.main.index("### 预填并完善背景情况简报")
        self.assertLess(target_selection, mode_selection)
        self.assertLess(mode_selection, discovery)
        self.assertLess(discovery, init)
        for token in (
            "确认全部 `moduleDesignTargets` 后、委派任一模块 Discovery 前",
            "三种选择",
            "处理任一目标模块前重新读取",
        ):
            self.assertIn(token, self.flow)
        self.assertIn("cospowers-master:grill-with-docs", self.main)
        self.assertIn("围绕 Init §0～§8", self.main)
        self.assertIn("按依赖分轮", self.main)
        self.assertIn("当前 frontier 问题每批展示 3～5 个", self.main)
        self.assertIn("依赖尚未关闭的问题留到后续轮次", self.main)
        self.assertIn("收到本批回答后一次性写回 init", self.main)
        self.assertIn("frontier 清空后请求用户明确批准 init", self.main)
        self.assertIn("`autorun=true` 可用稳定证据自动补全并记录代理批准依据，不得覆盖用户内容", self.main)
        self.assertNotIn("grill-me", self.main)

    def test_design_modes_are_persisted_without_changing_target_array_shape(self):
        for body in (self.main, self.flow):
            with self.subTest(body=body[:40]):
                self.assertIn("`moduleDesignTargets` 始终保持", body)
                self.assertIn("模块名字符串数组", body)
                self.assertIn("`designModes`", body)
                self.assertIn("键集合必须与 `moduleDesignTargets` 严格相等", body)
                self.assertIn("每个值只能是 `detail | brief`", body)
                self.assertIn("不得缺失", body)
                self.assertIn("不得包含额外模块", body)
        self.assertIn("requiredModules = moduleDesignTargets", self.main)

    def test_scope_persists_and_restores_design_modes_in_both_input_modes(self):
        overall = self.main.split("### 总体设计分支", 1)[1].split("### 无总体设计分支", 1)[0]
        evidence = self.main.split("### 无总体设计分支", 1)[1].split("无 TR3 时的权威顺序", 1)[0]
        for branch in (overall, evidence):
            with self.subTest(branch=branch[:40]):
                self.assertIn("module-design-scope.md", branch)
                self.assertIn("`input_mode`", branch)
                self.assertIn("`tr3Root`", branch)
                self.assertIn("`designModes`", branch)
                self.assertIn("原子覆盖", branch)
        for body in (self.main, self.flow):
            with self.subTest(body=body[:40]):
                self.assertIn("`input_mode` 必须是 `overall_design | evidence`", body)
                self.assertIn("`tr3Root` 在 overall-design 时保存当前规范化绝对目录", body)
                self.assertIn("在 evidence 时固定为空", body)
                self.assertIn("上下文恢复", body)
                self.assertIn("重新读取", body)
                self.assertIn("`designModes` 不完整", body)
                self.assertIn("不得进入 Discovery", body)
                self.assertIn("范围身份未变化时保留已有合法 `designModes`", body)
                self.assertIn("范围身份变化时清除旧映射并重新选择", body)
        self.assertIn("当前绑定的 `tr3Root`", self.main)
        self.assertIn("不得反向覆盖", self.main)

    def test_design_mode_change_invalidates_only_affected_module_and_downstream_gates(self):
        for body in (self.governance, self.master_governance, self.flow):
            with self.subTest(body=body[:40]):
                self.assertIn("`designModes[module]` 变化", body)
                self.assertIn("该模块从方案批准起失效", body)
                self.assertIn("重建 Plan", body)
                self.assertIn("重跑 Execute", body)
                self.assertIn("Verify", body)
                self.assertIn("Cross 与最终评审失效", body)
                self.assertIn("其他模块正文不自动失效", body)
                self.assertIn("旧模式专属产物不得参与当前门禁或最终展示", body)
                self.assertIn("Brief 不得消费旧 FMEA 结果", body)
        self.assertIn("`designModes[module]` 必须与当前模块方案的 `design_mode` 一致", self.main)
        self.assertIn("映射变化或二者冲突时", self.main)
        self.assertIn("重新批准该模块方案并重跑该模块 PEV", self.main)
        self.assertIn("Cross 与最终评审失效", self.main)
        self.assertIn("Brief 不得生成该 JSON 或独立 FMEA", self.mechanical)
        self.assertIn("Brief 不要求独立 FMEA", self.evaluator)
        for token in (
            "从每个已批准模块方案读取当前 `design_mode`",
            "其值必须与范围文件的 `designModes[module]` 一致",
            "按每个模块的当前 `design_mode` 建立读取白名单",
        ):
            self.assertIn(token, self.cross)
        self.assertEqual(self.governance, self.master_governance)

    def test_scope_confirmation_distinguishes_modules_and_design_targets(self):
        overall = self.main.split("### 总体设计分支", 1)[1].split("### 无总体设计分支", 1)[0]
        evidence = self.main.split("### 无总体设计分支", 1)[1].split("无 TR3 时的权威顺序", 1)[0]

        self.assertIn("识别出的全部正式模块 `modules`", overall)
        self.assertIn("本阶段真正需要执行模块概要设计的子集 `moduleDesignTargets`", overall)
        self.assertEqual(self.flow.count("分别展示两个集合的模块总数与名称"), 2)
        for branch in (overall, evidence):
            with self.subTest(branch=branch[:20]):
                self.assertIn("`modules`", branch)
                self.assertIn("`moduleDesignTargets`", branch)
                self.assertIn("模块总数与名称", branch)
                self.assertIn("一次性确认", branch)

    def test_evidence_decomposition_protocol_is_bound_and_nonempty(self):
        protocol_ref = "references/evidence-module-decomposition-protocol.md"
        evidence = self.main.split("### 无总体设计分支", 1)[1].split(
            "无 TR3 时的权威顺序", 1
        )[0]

        self.assertIn(protocol_ref, evidence)
        for token in (
            "仅用于 `input_mode=evidence`",
            "`modules`",
            "`moduleDesignTargets`",
            "职责目标、数据生命周期及部署/所有权边界一致时默认合并",
            "目录、包、类、进程、技术分层或搜索命中不能单独构成模块边界",
        ):
            self.assertIn(token, self.decomposition)

    def test_discovery_uses_explicit_project_root_and_optional_tr3(self):
        for token in (
            "projectRoot=<当前项目绝对路径>",
            "module=<目标模块>",
            "tr3Root=<总体设计输出目录绝对路径或空>",
            "module-design-scope.md",
            "不得自行扫描",
            "不得读取历史模块设计",
            "discovery-context.md",
        ):
            self.assertIn(token, self.discovery)
        self.assertIn("当前项目目录", self.discovery)
        self.assertIn("`partial`", self.discovery)
        self.assertNotIn("从 `tr3Root` 的固定父级链反推", self.discovery)
        self.assertNotIn("仅从传入的 `tr3Root` 反向校验并推导目标项目根", self.discovery)
        self.assertNotIn("从当前工作区向上定位最近的 `.cospowers/`", self.discovery)
        self.assertIn("只写", self.discovery)
        self.assertIn("## 上游绑定", self.discovery)
        self.assertIn("`kb.skill` → `kb.localPath` → 代码仓库", self.discovery)
        self.assertIn("`kb.localPath` 相对项目根目录进行解析", self.discovery)
        self.assertIn("选定 KB 来源方式之后不再切换其他 KB 方式", self.discovery)
        self.assertIn("KB 线索", self.discovery)
        self.assertIn("inputMode", self.discovery)
        self.assertIn("sourceRefs", self.discovery)
        self.assertIn("不适用", self.discovery)
        self.assertNotIn("Mode A", self.discovery)
        self.assertNotIn("环境中的 `cosknow:kb-search`", self.discovery)

    def test_init_and_option_templates_are_preserved_and_bound(self):
        init = read(REPO_ROOT / "plugins/cospowers-master/templates/4-module-design/init-module-design-template.md")
        index = read(REPO_ROOT / "plugins/cospowers-master/templates/4-module-design/module-design-template.md")
        for section in range(9):
            self.assertIn(f"§{section}", init)
        self.assertIn("需求跟踪", index)
        for field in ("design_mode", "input_mode", "tr3_design_ref", "openapi_ref", "source_refs", "approval"):
            self.assertIn(field, self.option)
        self.assertIn("当前值（由主流程填入）", self.option)
        self.assertIn("overall_design", self.option)
        self.assertIn("evidence", self.option)
        self.assertIn("不适用", self.option)
        self.assertNotRegex(self.option, r"plan_version|fingerprint|content_revision|contentRevision")

    def test_plan_execute_and_specialists_use_unified_bound_inputs(self):
        simple_skills = (self.plan, self.execute, self.database, self.fmea)
        for body in simple_skills:
            self.assertIn("`projectRoot`、`stageRoot`、`module`、`outputRunId` 与 `tr3Root`", body)
            self.assertIn("tr3Root` 可为空", body)
            self.assertNotIn("从 `tr3Root` 的固定父级链反推", body)
            self.assertNotIn("ModuleRunContext", body)
            self.assertNotRegex(body, r"(?<![-\w])context\.")

    def test_evaluators_use_unified_bound_inputs(self):
        self.assertIn("`projectRoot`、`stageRoot`、`module`、`outputRunId`、`tr3Root` 与 `mode=full | scoped-rereview`", self.evaluator)
        self.assertIn("tr3Root` 可为空", self.evaluator)
        self.assertIn("不接收上一轮报告作为额外调用参数", self.evaluator)
        self.assertNotIn("后者可附上一轮报告", self.evaluator)
        self.assertNotIn("ModuleRunContext", self.evaluator)
        self.assertNotRegex(self.evaluator, r"(?<![-\w])context\.")
        self.assertIn("triggerModule", self.cross)
        self.assertIn("projectRoot", self.cross)
        self.assertIn("outputRunId", self.cross)
        self.assertIn("requiredModules", self.cross)
        self.assertIn("currentEvaluationResults", self.cross)
        self.assertNotIn("ModuleRunContext", self.cross)
        self.assertNotIn("contexts", self.cross)

        for label, agent in (("Plan", "plan"), ("Execute", "execute")):
            self.assertRegex(
                self.main,
                rf"委派 {label} 给 `cospowers-module-design:{agent}`[^\n]*`projectRoot`、`stageRoot`、`module`、`outputRunId` 与可空 `tr3Root`",
            )
        self.assertRegex(
            self.main,
            r"委派 Module Evaluator 给 `cospowers-module-design:evaluator`[^\n]*`projectRoot`、`stageRoot`、`module`、`outputRunId`、可空 `tr3Root` 与 `mode=full \| scoped-rereview`",
        )
        self.assertIn("每个模块只有在当前 `outputRunId` 下的方案被本次用户批准或 autorun 代理批准后", self.main)

    def test_internal_skills_validate_mode_aware_sources_and_optional_openapi(self):
        bodies = (
            ("plan", self.plan),
            ("execute", self.execute),
            ("evaluator", self.evaluator),
            ("cross", self.cross),
            ("database", self.database),
            ("fmea", self.fmea),
        )
        for name, body in bodies:
            with self.subTest(skill=name):
                self.assertIn("openapi_ref", body)
                self.assertIn("input_mode", body)
                self.assertIn("source_refs", body)
                self.assertIn("不适用", body)
                self.assertNotIn("tr3Root/<project>-openapi.yaml", body)

    def test_each_pev_writer_validates_complete_mode_bound_sources(self):
        for name, body in (
            ("plan", self.plan),
            ("execute", self.execute),
            ("database", self.database),
            ("fmea", self.fmea),
        ):
            with self.subTest(skill=name):
                for token in (
                    "规范化且可读的非空 `tr3Root`",
                    "精确 `tr3_design_ref`",
                    "包含该 `tr3_design_ref`",
                    "非空且当前全部可读的 `source_refs`",
                    "范围文件已确认",
                    "`module` 同时属于 `modules` 和 `moduleDesignTargets`",
                    "范围文件、Discovery 与方案",
                    "完整一致",
                ):
                    self.assertIn(token, body)

    def test_writer_protocol_allows_bound_external_reads_but_stage_local_writes(self):
        for token in (
            "写入目标必须位于本次 `stageRoot`",
            "只读 `inputs` 可以位于 `stageRoot` 之外",
            "已批准的 `source_refs`",
            "绑定的 `tr3Root`",
            "插件模板和规则",
            "始终只读",
        ):
            self.assertIn(token, self.writer_protocol)
        self.assertNotIn("输入或目标越出本次阶段根", self.writer_protocol)

    def test_output_run_id_is_frozen_and_propagated(self):
        for token in (
            "outputRunId = YYYY-MM-DD-<project>",
            "Asia/Shanghai",
            "任务启动时",
            "basename(projectRoot)",
            "同一次任务",
            "不得重新计算",
        ):
            self.assertIn(token, self.main + self.flow)

        consumers = {
            "plan": self.plan,
            "execute": self.execute,
            "database": self.database,
            "fmea": self.fmea,
            "evaluator": self.evaluator,
            "cross": self.cross,
            "writer protocol": self.writer_protocol,
        }
        for name, body in consumers.items():
            with self.subTest(consumer=name):
                self.assertIn("outputRunId", body)

        self.assertIn("所有 required module 使用同一 `outputRunId`", self.cross)
        self.assertIn("旧 `output/<module>/`", self.plan + self.flow)

    def test_plan_and_database_enforce_output_run_boundary(self):
        for token in (
            "非空单级目录名",
            "不得包含路径分隔符、`.`、`..` 或父目录跳转",
            "必须仍位于 `stageRoot/output/`",
            "Plan 原样保存该值，不自行生成或替换",
        ):
            self.assertIn(token, self.plan)

        self.assertIn("调用值必须与 Plan 一致", self.database)
        self.assertIn("output/<outputRunId>/<module>/database-design.md", self.database)

    def test_fmea_internal_result_is_bound_to_current_output_run(self):
        self.assertIn("outputRunId", self.fmea_schema["required"])
        self.assertEqual(self.fmea_schema["properties"]["outputRunId"]["type"], "string")
        self.assertIn("把调用值写入 `outputRunId`", self.fmea)
        self.assertIn("FMEA 节点的 `completion` 必须校验 JSON `outputRunId` 等于当前绑定", self.plan)
        self.assertIn("FMEA JSON 的 `outputRunId` 等于当前调用值和 Plan 绑定", self.execute)
        self.assertIn("`outputRunId` 等于当前调用值和 Plan 绑定", self.mechanical)

    def test_fmea_precedes_ch05_and_is_integrated(self):
        for token in (
            "ch05 的 depends_on 必须包含 FMEA 节点",
            "inputs 必须包含 `internal/<module>/module-fmea-result.json`",
            "completion 必须要求正文 Ch.5.2.5 集成该 FMEA 正式内容",
            "DFX(ch05) 节点必须依赖该 FMEA 节点且其 inputs 含该 FMEA JSON 路径",
        ):
            self.assertIn(token, self.plan)

        for token in (
            "ch05(DFX) 节点的 depends_on 未包含 FMEA 节点",
            "其 inputs 未含 internal/<module>/module-fmea-result.json",
            "返回 blocked，不调度任何写者",
            "FMEA 节点必须先于 ch05 完成",
            "未集成不得返回 `completed`",
        ):
            self.assertIn(token, self.execute)

        for token in (
            "ch05 节点的 `depends_on` 必须包含 FMEA 节点",
            "`inputs` 必须包含 `internal/<module>/module-fmea-result.json`",
            "`completion` 必须要求正文 `Ch.5.2.5` 集成该 FMEA 正式内容",
            "任一缺失均返回 `blocked`",
            "FMEA 节点完成后才允许调度 ch05 Writer",
        ):
            self.assertIn(token, self.flow)

    def test_canonical_stage_root_and_file_layout(self):
        layout_tokens = (
            "internalRoot = stageRoot/internal/<module>",
            "outputRunId = YYYY-MM-DD-<project>",
            "outputRoot = stageRoot/output/<outputRunId>/<module>",
            "input/init-<module>-module.md",
            "internal/<module>/discovery-context.md",
            "internal/<module>/module-design-plan.md",
            "internal/<module>/database-result.json",
            "internal/<module>/module-fmea-result.json",
            "internal/<module>/module-design-evaluation.json",
            "internal/<module>/cross-design-evaluation.json",
            "output/<outputRunId>/<module>/index.md",
            "output/<outputRunId>/<module>/module-design-brief.md",
        )
        for token in layout_tokens:
            self.assertIn(token, self.flow)
        for token in (
            "internalRoot = stageRoot/internal/<module>",
            "outputRunId = YYYY-MM-DD-<project>",
            "outputRoot = stageRoot/output/<outputRunId>/<module>",
            "internal/<module>/module-design-plan.md",
        ):
            self.assertIn(token, self.main)
        # 阶段根由 paths.mjs 解析后填入布局块，产物根的默认值只能出现在 paths.mjs 里。
        for body in (self.flow, self.main):
            with self.subTest(body=body[:24]):
                self.assertIn('node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"', body)
                self.assertIn("三个绝对路径", body)
                self.assertIn("stageRoot = 由 paths.mjs 解析出的本阶段产物根", body)
                self.assertNotIn(".cospowers/docs/4-module-design", body)
        self.assertNotIn("固定文件布局如下", self.main)
        self.assertNotIn("outputRoot = stageRoot/output/<basename(tr3Root)>/<module>", self.main + self.flow)
        self.assertNotIn("output/<basename(tr3Root)>/<module>/", self.main + self.flow)
        self.assertIn("只读历史参考", self.main + self.flow)
        self.assertNotIn("output/YYYY-MM-DD-<project>/<module>/module-design-plan.md", self.main + self.flow)
        runtime_docs = "\n".join(
            read(path)
            for path in PLUGIN_ROOT.rglob("*.md")
            if "tests" not in path.parts
        )
        for obsolete in (
            "从 `tr3Root` 固定推导这些目录",
            "output/<basename(tr3Root)>/<module>",
            "outputRoot = stageRoot/output/<module>",
        ):
            self.assertNotIn(obsolete, runtime_docs)

    def test_artifact_root_is_parsed_only_by_the_paths_module(self):
        """默认产物根只能出现在 paths.mjs 里，其他 Skill、Agent 和脚本不得自行拼装。"""
        offenders = []
        for path in list(PLUGIN_ROOT.rglob("*.md")) + list(PLUGIN_ROOT.rglob("*.mjs")):
            if "tests" in path.parts or path == PATHS_MODULE:
                continue
            text = read(path)
            if ".cospowers/docs" in text or '".cospowers", "docs"' in text:
                offenders.append(str(path.relative_to(PLUGIN_ROOT)))
        self.assertEqual(offenders, [])

    def test_paths_module_resolves_the_stage_root_from_docs_root(self):
        """配置缺失用默认根，配置合法用自定义根，非法值与坏配置回落默认根。"""
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp)
            (project / ".cospowers").mkdir()
            config = project / ".cospowers" / "cospowers.config.json"
            default_stage = project / ".cospowers" / "docs" / "4-module-design"

            def resolved() -> dict:
                completed = subprocess.run(
                    ["node", str(PATHS_MODULE), "--project-root", str(project)],
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                )
                self.assertEqual(completed.returncode, 0, completed.stderr)
                return json.loads(completed.stdout)

            paths = resolved()
            self.assertEqual(Path(paths["projectRoot"]), project)
            self.assertEqual(Path(paths["docsRoot"]), project / ".cospowers" / "docs")
            self.assertEqual(Path(paths["stageRoot"]), default_stage)

            config.write_text('{"paths": {"docsRoot": "artifacts/cospowers"}}', encoding="utf-8")
            paths = resolved()
            self.assertEqual(Path(paths["docsRoot"]), project / "artifacts" / "cospowers")
            self.assertEqual(
                Path(paths["stageRoot"]), project / "artifacts" / "cospowers" / "4-module-design"
            )

            for docs_root in ("", "../outside", "/absolute", "C:/escape", "artifacts//cospowers",
                              "artifacts/cospowers/", ".", " artifacts/cospowers", "${ROOT}/docs"):
                with self.subTest(docsRoot=docs_root):
                    config.write_text(json.dumps({"paths": {"docsRoot": docs_root}}), encoding="utf-8")
                    self.assertEqual(Path(resolved()["stageRoot"]), default_stage)

            config.write_text("{", encoding="utf-8")
            self.assertEqual(Path(resolved()["stageRoot"]), default_stage)

    def test_entry_dispatches_stage_root_and_children_consume_it(self):
        """下发阶段根只是声明，子 Skill 必须真的用收到的值，并且不再推导产物根。"""
        self.assertIn("不自行向上查找项目根或改拼路径", self.main)
        for token in (
            "只传 `projectRoot=<当前项目绝对路径>`、`stageRoot=<本阶段产物根绝对路径>`",
            "传 `projectRoot`、`stageRoot`、`outputRunId`、`triggerModule`、可空 `tr3Root`",
        ):
            self.assertIn(token, self.main)
        for name, body in (
            ("discovery", self.discovery),
            ("plan", self.plan),
            ("execute", self.execute),
            ("evaluator", self.evaluator),
            ("cross", self.cross),
            ("database", self.database),
            ("fmea", self.fmea),
        ):
            with self.subTest(skill=name):
                self.assertIn("`stageRoot`", body)
                self.assertNotIn("<projectRoot>/.cospowers/docs", body)
        # 项目侧配置、规则和模板不随 docsRoot 迁移，仍按 projectRoot 定位。
        for body, token in (
            (self.discovery, "<projectRoot>/.cospowers/cospowers.config.json"),
            (self.plan, "<projectRoot>/.cospowers/rules/4-module-design/authoring-rules.md"),
            (self.database, "<projectRoot>/.cospowers/templates/4-module-design/"),
        ):
            self.assertIn(token, body)

    def test_formal_output_conditions_and_no_legacy_formal_files(self):
        bodies = (self.main, self.plan, self.execute, self.evaluator, self.cross,
                  read(PLUGIN_ROOT / "skills/design-module-database/SKILL.md"),
                  read(PLUGIN_ROOT / "skills/analyze-module-fmea/SKILL.md"))
        combined = "\n".join(bodies)
        for token in ("index.md", "module-design-brief.md", "仅 detail", "不生成独立 FMEA"):
            self.assertIn(token, combined)
        for unauthorized_name in ("plan.md", "evaluation-report.md", "fmea.md"):
            self.assertIn(f"`{unauthorized_name}`", self.execute)
        for body in (self.plan, self.execute):
            for unauthorized_chapter in ("`ch06*`", "`ch07*`"):
                with self.subTest(body=body, unauthorized_chapter=unauthorized_chapter):
                    self.assertIn(unauthorized_chapter, body)
        for chapter in (
            "ch02-模块职责和边界.md",
            "ch03-对外接口.md",
            "ch04-内部设计.md",
            "ch05-DFX特性设计.md",
        ):
            self.assertIn(chapter, self.plan)
        self.assertIn("单个章节独占一个文件", self.execute)
        self.assertIn("module-design-brief.md` 的 Writer 汇总为一个文件", self.execute)

    def test_module_scheduling_state_and_output_isolation(self):
        for token in (
            "按 `moduleDesignTargets` 稳定顺序调度目标模块",
            "设计完成的模块按稳定顺序标记为已设计",
            "`autorun=true`：一次性循环处理全部 `moduleDesignTargets`",
            "全部模块 Verify 通过后执行一次 Cross 门禁",
            "完成一个模块的完整设计后",
            "展示 `moduleDesignTargets` 全表",
            "已设计",
            "未设计",
            "完成，退出",
            "进入收尾，展示当前状态",
            "非最后模块不得委派 Cross",
            "不得进入用户最终评审",
            "不得读取 `workflow.driveMode`",
            "最后一个待设计模块 Verify 通过后触发一次 Cross 门禁",
            "每个模块的产物输出到对应模块的 `internalRoot`、`outputRoot` 目录下，不同模块不得混用",
        ):
            self.assertIn(token, self.main)

    def test_plan_is_static_structural_dag(self):
        fields = ("node_id", "scope", "depends_on", "inputs", "owned_paths", "writer", "completion")
        declarations = dag_field_declarations(self.plan)
        self.assertEqual(declarations, [fields])
        for declaration in declarations:
            self.assertNotIn("output", declaration)
            self.assertNotIn("integration_target", declaration)
        for token in ("依赖存在", "无环", "输出所有权", "冲突", "静态 DAG"):
            self.assertIn(token, self.plan)
        for invariant in ("node_id` 在本 Plan 内唯一", "depends_on` 只能引用已声明节点", "每个最终输出只能有一个", "汇聚节点输入齐全"):
            self.assertIn(invariant, self.plan)
        self.assertNotIn("| pending |", self.plan)
        self.assertNotIn("| running |", self.plan)
        self.assertNotIn("| completed |", self.plan)

    def test_execute_parallel_queue_barriers_and_direct_file_ownership(self):
        for token in ("动态就绪队列", "阶段屏障", "最多 5", "单一写者", "传递后继闭包", "失败只阻断", "needs_user_decision", "停止新调度", "排空"):
            self.assertIn(token, self.execute)
        self.assertIn("owned_paths", self.execute)
        self.assertIn("projectRoot + stageRoot + module + outputRunId + optional tr3Root", self.execute)

    def test_runtime_has_no_fragment_or_integrator_contracts(self):
        runtime_suffixes = {".md", ".json", ".mjs", ".js", ".yaml", ".yml", ".toml"}
        paths = [
            path
            for path in PLUGIN_ROOT.rglob("*")
            if path.is_file()
            and "tests" not in path.parts
            and path.suffix.lower() in runtime_suffixes
        ]
        paths.append(REPO_ROOT / "docs/standards/module-design-stage-flow.md")
        runtime = "\n".join(read(path) for path in paths if path.exists())
        for obsolete in (
            "execute-fragments",
            "integration_target",
            "临时分片",
            "临时片段",
            "唯一集成者",
            "唯一 integrator",
        ):
            self.assertNotIn(obsolete, runtime)

    def test_execute_repairs_use_only_call_local_findings(self):
        self.assertRegex(self.execute, r"首次[^\n]*`projectRoot \+ stageRoot \+ module \+ outputRunId \+ optional tr3Root`")
        self.assertIn("callLocalRepairFindings", self.execute)
        self.assertRegex(self.execute, r"source\s*=\s*module\s*\|\s*cross")
        self.assertRegex(
            self.main,
            r"Module Evaluator[^\n]*本次[^\n]*直接返回[^\n]*callLocalRepairFindings",
        )
        self.assertRegex(
            self.main,
            r"(?:Cross|source=cross)(?=[^\n]*finding)(?=[^\n]*repairOwners)(?=[^\n]*(?:每个|各)[^\n]*Owner)(?=[^\n]*(?:原样|不变))[^\n]*",
        )
        self.assertRegex(
            self.main,
            r"任一(?=[^\n]*user_decision)(?=[^\n]*(?:全部|所有))(?=[^\n]*(?:execute_repair|execute repair))(?=[^\n]*(?:停止|失效|作废))[^\n]*",
        )
        self.assertRegex(self.main, r"user_decision[^\n]*(?:重新批准|重建 Plan)[^\n]*重新评估")
        for name, body in (("main", self.main), ("execute", self.execute)):
            with self.subTest(no_repair_fill_from_disk=name):
                self.assertRegex(
                    body,
                    r"不得[^\n]*(?:磁盘|module-design-evaluation\.json|cross-design-evaluation\.json)[^\n]*补齐",
                )
                self.assertRegex(
                    body,
                    r"不得[^\n]*历史返回值[^\n]*补齐",
                )
        self.assertRegex(
            self.execute,
            r"新(?:的)? Execute[^\n]*(?:静态 )?Plan[^\n]*(?:已验证产物|通过完成条件校验的现有产物)[^\n]*重建",
        )

    def test_module_and_cross_verify_round_limits_are_explicit(self):
        for token in (
            "单调累计的 `moduleVerifyRound`",
            "单调累计的 `crossVerifyRound`",
            "Module Evaluator 最多执行三轮有效评估",
            "Cross Evaluator 最多执行三轮有效评估",
            "不因开始新的 Verify 修复链或 Cross 前的 required module 重评而重置",
        ):
            self.assertIn(token, self.main)

        self.assertEqual(self.main.count("首次评估计第一轮"), 2)
        self.assertEqual(self.main.count("第三轮仍 `failed` 时停止自动修复"), 2)
        self.assertEqual(self.main.count("`blocked` 不消耗轮次"), 2)

        module_start = self.main.index("`moduleVerifyRound`")
        cross_start = self.main.index("`crossVerifyRound`")
        module_repair = self.main[module_start:cross_start]
        cross_repair = self.main[cross_start:self.main.index("## 评审与收尾")]
        self.assertLess(
            module_repair.index("第三轮仍 `failed` 时停止自动修复"),
            module_repair.index("按 Owner 启动新的 Execute"),
        )
        self.assertLess(
            cross_repair.index("第三轮仍 `failed` 时停止自动修复"),
            cross_repair.index("对每个 `repairOwners` 中的 Owner"),
        )

    def test_verify_mechanical_gate_and_call_local_reports(self):
        for token in ("十一项机械门", "不得启动并行质量评审分片", "本次调用", "历史报告", "不得携带持久化正文修订状态", "直接向调度方返回同一个结构化结果", "不得扫描评估目录", "审计副本", "internal/<module>/module-design-evaluation.json", "不得把报告写到正式输出目录"):
            self.assertIn(token, self.evaluator)
        self.assertIn("不得创建 `internal/<module>/evaluation/` 子目录", self.evaluator)
        self.assertLess(self.evaluator.index("先执行十一项机械门"), self.evaluator.index("并发 2～5 个只读评审分片"))
        schema = json.loads(read(PLUGIN_ROOT / "skills/module-design-evaluator/references/evaluation.schema.json"))
        self.assertNotIn("contentRevision", schema["properties"])
        self.assertNotIn("contentRevision", json.dumps(schema))

    def test_evaluator_warning_only_findings_are_non_blocking(self):
        passed_line = next(line for line in self.evaluator.splitlines() if line.startswith("- `passed`"))
        for token in (
            "机械门、语义门、规则、红线全部通过",
            "score >= 80",
            "grade 为 A 或 B",
            "open Warning 可以保留在 findings 中作为非阻塞 advisory",
            "不因 Warning 单独返回 `failed`",
        ):
            self.assertIn(token, passed_line)
        self.assertNotIn("每条 finding 标记 `execute_repair` 或 `user_decision`", self.evaluator)
        self.assertRegex(self.main, r"Module Evaluator[^\n]*本次 `failed` 时")

    def test_evaluator_blocking_findings_remain_failed(self):
        failed_line = next(line for line in self.evaluator.splitlines() if line.startswith("- `failed`"))
        for token in (
            "存在 open 的 Critical/Error finding",
            "语义门/红线/机械门失败",
        ):
            self.assertIn(token, failed_line)
        self.assertNotIn("Warning", failed_line)

    def test_cross_current_reapproval_parallel_gate_and_source_block(self):
        for token in ("§5.4", "§2.3", "本次调用重新批准", "并行重评", "非最后模块", "不得委派 Cross", "不得进入用户最终评审", "不得读取 `workflow.driveMode`", "返回 `blocked`", "读取任一文件之前", "全部 required module 本次批准完成后", "只有全部本次返回值均为 `passed`"):
            self.assertIn(token, self.cross + self.main)
        steps = ("一次性推导 required module 集合", "本次调用重新批准", "使用同一输入绑定重评", "一次性并行委派各模块 Evaluator", "才委派 Cross")
        for step in steps:
            self.assertIn(step, self.main)
        positions = [self.main.index(step) for step in steps]
        self.assertEqual(positions, sorted(positions))
        schema = json.loads(read(PLUGIN_ROOT / "skills/cross-design-evaluator/references/cross-evaluation.schema.json"))
        self.assertNotIn("moduleRevisions", json.dumps(schema))
        for token in ("无缺失、无重复、无额外模块", "Module Evaluation schema", "模块身份", "全部为本次 `passed`"):
            self.assertIn(token, self.cross)

    def test_cross_uses_two_phase_binding_then_body_read_gate(self):
        for token in (
            "第一阶段（读取绑定前）",
            "从可空 `tr3Root` 推导预期 `input_mode`",
            "只读取当前范围文件、模块方案和 Discovery 的绑定字段",
            "不得读取正式正文或历史报告",
            "第二阶段（读取正文前）",
        ):
            self.assertIn(token, self.cross)
        positions = [
            self.cross.index("第一阶段（读取绑定前）"),
            self.cross.index("只读取当前范围文件、模块方案和 Discovery 的绑定字段"),
            self.cross.index("第二阶段（读取正文前）"),
        ]
        self.assertEqual(positions, sorted(positions))

    def test_source_binding_and_scope_invalidation(self):
        combined = self.main + self.cross + self.governance + self.flow
        for token in (
            "input_mode=overall_design",
            "input_mode=evidence",
            "同一非空 `tr3Root`",
            "完整一致",
            "source_refs",
            "moduleDesignTargets",
            "重建 Plan",
            "重跑 Execute",
            "重新批准",
            "重评",
            "重跑 Cross",
        ):
            self.assertIn(token, combined)
        self.assertIn("仅 `moduleDesignTargets` 变化", combined)

    def test_final_review_keeps_its_gate_and_directly_edits_formal_artifacts(self):
        contract = "进入最终评审后，之前的阶段流程结束。用户要求修改时，主流程只澄清本次修改，直接修改正式产物，展示修改结果并继续等待用户最终批准；不创建 finding，不修改既有 Evaluation，不重新执行 Plan、Execute、Verify 或 Cross。用户最终批准后，阶段返回 `completed`。"
        self.assertIn("## 评审与收尾", self.main)
        self.assertIn(contract, self.main)
        self.assertIn(contract, self.flow)
        self.assertIn("明确请求用户最终批准", self.main)
        self.assertIn("init 或方案批准不得替代最终评审", self.main)
        tools = frontmatter(PLUGIN_ROOT / "skills/cos-module-design/SKILL.md").get("allowed-tools", "")
        self.assertIn("Write", tools)
        self.assertIn("Edit", tools)

    def test_no_ledger_revision_or_stale_runtime_references(self):
        self.assertFalse((PLUGIN_ROOT / "skills/cos-module-design/references/confirmed-scope-contract.md").exists())
        config = json.loads(read(PLUGIN_ROOT / "cospowers.config.json"))
        self.assertNotIn("confirmedScopeContract", config.get("rules", {}))
        runtime_suffixes = {".md", ".json", ".mjs", ".js", ".yaml", ".yml", ".toml"}
        paths = [p for p in PLUGIN_ROOT.rglob("*") if p.is_file() and "tests" not in p.parts and p.suffix.lower() in runtime_suffixes]
        paths.append(REPO_ROOT / "docs/standards/module-design-stage-flow.md")
        paths.append(REPO_ROOT / ".claude-plugin/marketplace.json")
        runtime = "\n".join(read(p) for p in paths if p.exists())
        for stale in ("confirmed-module-scope.md", "confirmed-scope-contract.md", "review_status", "content_revision", "validation_status", "evaluation_revision", "contentRevision", "moduleRevisions"):
            self.assertNotIn(stale, runtime)
        self.assertIn("module-design-scope.md", runtime)
        self.assertNotRegex(runtime, r"source[_ -]?(?:hash|digest)|SHA-?256")

    def test_json_files_parse_and_stage_flow_is_ledgerless(self):
        for path in PLUGIN_ROOT.rglob("*.json"):
            with self.subTest(path=path):
                json.loads(read(path))
        for token in ("projectRoot + stageRoot + module + outputRunId + optional tr3Root", "静态 DAG", "动态就绪队列", "阶段屏障", "Cross"):
            self.assertIn(token, self.flow)
        self.assertNotIn("confirmed-module-scope.md", self.flow)
        self.assertNotIn("content_revision", self.flow)

    def test_fmea_and_evaluator_schema_contracts(self):
        fmea = json.loads(read(PLUGIN_ROOT / "skills/analyze-module-fmea/references/fmea-result.schema.json"))
        columns = fmea["properties"]["rows"]["items"]["properties"]["columns"]
        self.assertEqual((columns["minItems"], columns["maxItems"]), (17, 17))
        evaluation = json.loads(read(PLUGIN_ROOT / "skills/module-design-evaluator/references/evaluation.schema.json"))
        checks = evaluation["properties"]["mechanicalChecks"]
        self.assertEqual((checks["minItems"], checks["maxItems"], len(checks["allOf"])), (11, 11, 11))
        self.assertEqual(len(evaluation["properties"]["semanticGate"]["allOf"]), 5)
        self.assertEqual(len(evaluation["properties"]["redlines"]["allOf"]), 3)
        self.assertEqual(set(evaluation["$defs"]["finding"]["properties"]["route"]["enum"]), {"execute_repair", "user_decision"})

    def test_cross_schema_findings_have_routes_and_upstream_refs(self):
        schema = json.loads(read(PLUGIN_ROOT / "skills/cross-design-evaluator/references/cross-evaluation.schema.json"))
        finding = schema["$defs"]["finding"]
        self.assertIn("route", finding["required"])
        self.assertIn("upstreamRefs", finding["required"])
        self.assertEqual(set(finding["properties"]["route"]["enum"]), {"execute_repair", "user_decision"})
        self.assertIn("internal/<triggerModule>/cross-design-evaluation.json", self.cross)
        self.assertIn("不得创建 `internal/<module>/evaluation/` 子目录", self.cross)
        self.assertIn("不得把报告写到正式输出目录", self.cross)

    def test_specialist_internal_results_use_canonical_derived_paths(self):
        self.assertIn("internal/<module>/database-result.json", self.database)
        self.assertIn("output/<outputRunId>/<module>/database-design.md", self.database)
        self.assertIn("internal/<module>/module-fmea-result.json", self.fmea)
        self.assertNotIn("internal/<module>/database/", self.database)
        self.assertNotIn("internal/<module>/fmea/", self.fmea)
        self.assertNotIn("output/<basename(tr3Root)>", self.database + self.fmea)

    def test_each_writer_uses_only_its_canonical_target(self):
        contracts = (
            (self.discovery, "internal/<module>/discovery-context.md"),
            (self.plan, "internal/<module>/module-design-plan.md"),
            (self.execute, "output/<outputRunId>/<module>/"),
            (self.database, "output/<outputRunId>/<module>/database-design.md"),
            (self.database, "internal/<module>/database-result.json"),
            (self.fmea, "internal/<module>/module-fmea-result.json"),
            (self.evaluator, "internal/<module>/module-design-evaluation.json"),
            (self.cross, "internal/<triggerModule>/cross-design-evaluation.json"),
        )
        for body, canonical in contracts:
            with self.subTest(canonical=canonical):
                self.assertIn(canonical, body)
        self.assertIn("只写", self.database)
        self.assertIn("只写", self.fmea)
        self.assertIn("原子覆盖", self.evaluator)
        self.assertIn("原子覆盖", self.cross)

    def test_templates_are_packaged_without_placeholder_design_ids(self):
        chapters = REPO_ROOT / "plugins/cospowers-master/templates/4-module-design/design/module-design"
        for number in range(2, 6):
            self.assertTrue(any(chapters.glob(f"ch{number:02d}-*.md")))
        self.assertTrue((chapters / "数据库设计模板.md").exists())
        combined = "\n".join(read(p) for p in chapters.rglob("*.md"))
        self.assertNotIn("DES-NNNN", combined)


if __name__ == "__main__":
    unittest.main()
