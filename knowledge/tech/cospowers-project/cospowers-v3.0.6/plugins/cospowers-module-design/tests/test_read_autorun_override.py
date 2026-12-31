import os
import subprocess
import tempfile
import unittest
from pathlib import Path


PLUGIN_ROOT = Path(__file__).resolve().parents[1]
AUTORUN = PLUGIN_ROOT / "skills" / "cos-module-design" / "scripts" / "read-autorun-override.mjs"


def create_workspace(base: Path) -> tuple[Path, Path]:
    project_root = base / "project"
    outside_root = base / "outside-root"
    outside = outside_root / "work"
    (project_root / ".cospowers").mkdir(parents=True)
    (outside_root / ".cospowers").mkdir(parents=True)
    (outside_root / ".cospowers" / "stage-config.json").write_text(
        '{"autorun": false}',
        encoding="utf-8",
    )
    outside.mkdir()
    return project_root, outside


class ReadAutorunOverrideTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.project_root, self.outside = create_workspace(Path(self.temp.name))

    def run_script(self, *, cwd: Path, environment: dict[str, str] | None = None):
        env = dict(os.environ) if environment is None else environment
        return subprocess.run(
            ["node", str(AUTORUN)],
            cwd=cwd,
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
        )

    def test_explicit_project_root_is_used_outside_project_cwd(self):
        config = self.project_root / ".cospowers" / "stage-config.json"
        config.write_text('{"autorun": true}', encoding="utf-8")
        environment = dict(os.environ)
        result = subprocess.run(
            ["node", str(AUTORUN), str(self.project_root.resolve())],
            cwd=self.outside,
            env=environment,
            capture_output=True,
            text=True,
            encoding="utf-8",
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("<OVERRIDE>", result.stdout)

    def test_project_environment_is_used_without_shell_expansion(self):
        config = self.project_root / ".cospowers" / "stage-config.json"
        config.write_text('{"autorun": true}', encoding="utf-8")
        environment = {**os.environ, "CLAUDE_PROJECT_DIR": str(self.project_root.resolve())}
        result = self.run_script(cwd=self.outside, environment=environment)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("<OVERRIDE>", result.stdout)

    def test_project_cwd_is_last_fallback_without_environment(self):
        config = self.project_root / ".cospowers" / "stage-config.json"
        config.write_text('{"autorun": true}', encoding="utf-8")
        environment = dict(os.environ)
        environment.pop("CLAUDE_PROJECT_DIR", None)
        result = self.run_script(cwd=self.project_root, environment=environment)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("<OVERRIDE>", result.stdout)


if __name__ == "__main__":
    unittest.main()
