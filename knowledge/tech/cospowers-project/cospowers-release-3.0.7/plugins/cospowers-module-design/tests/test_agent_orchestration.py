import json
import re
import unittest
from pathlib import Path


PLUGIN_ROOT = Path(__file__).resolve().parents[1]
AGENTS = PLUGIN_ROOT / "agents"
MAIN_SKILL = PLUGIN_ROOT / "skills" / "cos-module-design" / "SKILL.md"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def frontmatter(path: Path) -> str:
    body = read(path)
    if not body.startswith("---\n"):
        return ""
    return body.split("---\n", 2)[1]


def list_field(path: Path, field: str) -> tuple[str, ...]:
    lines = frontmatter(path).splitlines()
    prefix = f"{field}:"
    for index, line in enumerate(lines):
        if not line.startswith(prefix):
            continue
        inline = line[len(prefix):].strip()
        if inline:
            return (inline,)
        values = []
        for child in lines[index + 1:]:
            if child and not child[0].isspace():
                break
            match = re.match(r"\s*-\s*(.+?)\s*$", child)
            if match:
                values.append(match.group(1))
        return tuple(values)
    return ()


class AgentOrchestrationTests(unittest.TestCase):
    def agent(self, name: str) -> Path:
        path = AGENTS / f"{name}.md"
        self.assertTrue(path.is_file(), f"missing Agent definition: {path}")
        return path

    def test_exact_agent_file_set(self):
        self.assertEqual(
            {path.stem for path in AGENTS.glob("*.md")},
            {
                "discovery",
                "plan",
                "execute",
                "writer",
                "database",
                "fmea",
                "evaluator",
                "cross-evaluator",
            },
        )

    def test_coordinators_and_specialists_map_to_existing_skills(self):
        expected = {
            "discovery": "discover-module-design-context",
            "plan": "plan-module-design",
            "execute": "execute-module-design",
            "database": "design-module-database",
            "fmea": "analyze-module-fmea",
            "evaluator": "module-design-evaluator",
            "cross-evaluator": "cross-design-evaluator",
        }
        for agent_name, skill_name in expected.items():
            with self.subTest(agent=agent_name):
                self.assertEqual(list_field(self.agent(agent_name), "skills"), (skill_name,))
                self.assertTrue(
                    (PLUGIN_ROOT / "skills" / skill_name / "SKILL.md").is_file(),
                    f"Agent {agent_name} maps to missing Skill {skill_name}",
                )

        self.assertEqual(list_field(self.agent("writer"), "skills"), ())

    def test_agents_inherit_default_tools(self):
        for name in (
            "discovery",
            "plan",
            "execute",
            "writer",
            "database",
            "fmea",
            "evaluator",
            "cross-evaluator",
        ):
            with self.subTest(agent=name):
                self.assertEqual(list_field(self.agent(name), "tools"), ())

    def test_execute_loads_writer_protocol_and_writer_task_is_self_contained(self):
        execute_skill = read(PLUGIN_ROOT / "skills" / "execute-module-design" / "SKILL.md")
        self.assertIn("writer-protocol.md", execute_skill)
        self.assertRegex(execute_skill, r"(?s)完整读取.{0,160}writer-protocol\.md")

        writer = read(self.agent("writer"))
        self.assertIn("自包含", writer)
        self.assertIn("任务", writer)

    def test_formal_output_agents_receive_frozen_output_run_id(self):
        for name in ("plan", "execute", "writer", "database", "fmea", "evaluator", "cross-evaluator"):
            with self.subTest(agent=name):
                self.assertIn("outputRunId", read(self.agent(name)))
        self.assertNotIn("outputRunId", read(self.agent("discovery")))

    def test_main_uses_qualified_agent_names_not_internal_skill_ids(self):
        main = read(MAIN_SKILL)
        main_body = main.split("---\n", 2)[2]
        self.assertEqual(list_field(MAIN_SKILL, "allowed-tools"), ("Bash(node *)",))
        for agent_name in ("discovery", "plan", "execute", "evaluator", "cross-evaluator"):
            agent_id = f"cospowers-module-design:{agent_name}"
            with self.subTest(agent=agent_name):
                self.assertRegex(
                    main_body,
                    rf"(?m)^[^\n]*(?:调用|委派|启动|调度|交给)[^\n]*{re.escape(agent_id)}[^\n]*$",
                    f"Main workflow does not invoke {agent_id}",
                )

        internal_skill_ids = (
            "discover-module-design-context",
            "plan-module-design",
            "execute-module-design",
            "design-module-database",
            "analyze-module-fmea",
            "module-design-evaluator",
            "cross-design-evaluator",
        )
        for skill_id in internal_skill_ids:
            with self.subTest(obsolete_dispatch_target=skill_id):
                self.assertNotIn(f"cospowers-module-design:{skill_id}", main_body)

        self.assertNotIn("${CLAUDE_PROJECT_DIR}", main_body)

        self.assertNotRegex(
            main_body,
            r"(?:subagent|Agent)[^\n]*(?:加载|调用|委派)[^\n]*Skill",
        )

    def test_config_keeps_skill_evaluator_ids(self):
        config = json.loads(read(PLUGIN_ROOT / "cospowers.config.json"))
        self.assertEqual(
            config["evaluators"],
            {
                "module-design": "cospowers-module-design:module-design-evaluator",
                "cross-design": "cospowers-module-design:cross-design-evaluator",
            },
        )


if __name__ == "__main__":
    unittest.main()
