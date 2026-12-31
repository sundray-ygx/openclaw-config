"""Exercise direct fact registration and final cumulative validation."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path


PLUGIN = Path(__file__).resolve().parents[1]
SCRIPT = PLUGIN / "skills/cos-overall-design/scripts/validate-evidence-registry.mjs"


class EvidenceBatchTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.registry = self.root / ".cospowers/docs/3-overall-design/internal/evidence-registry.json"
        self.registry.parent.mkdir(parents=True)
        (self.root / "src").mkdir()
        self.assertEqual(self.run_cli("--init")[0], 0)

    def run_cli(self, *args):
        result = subprocess.run(
            ["node", str(SCRIPT), *args], cwd=self.root,
            capture_output=True, text=True, encoding="utf-8",
        )
        return result.returncode, json.loads(result.stdout or result.stderr)

    def read_registry(self):
        return json.loads(self.registry.read_text(encoding="utf-8"))

    def write_registry(self, entries):
        self.registry.write_text(
            json.dumps({"schemaVersion": 1, "entries": entries}, ensure_ascii=False),
            encoding="utf-8",
        )

    def entry(self, number):
        excerpt = f"\tconst value{number} = {number};"
        path = f"src/fact{number}.ts"
        (self.root / path).write_text(excerpt + "\n", encoding="utf-8")
        return {
            "id": f"EV-{number:03d}", "claim": f"现有常量 value{number} 的值是 {number}",
            "source": {"path": path, "locator": f"value{number}", "excerpt": excerpt, "digest": "pending"},
            "verifiedPhase": "trd", "affectedReqs": ["REQ-001"], "risk": "L2",
        }

    def test_failed_batch_preserves_prior_evidence_and_resumes_pending_entries(self):
        self.write_registry([self.entry(1)])
        self.assertEqual(self.run_cli("--refresh-ids", "EV-001")[0], 0)
        self.assertEqual(self.run_cli("--require-ids", "EV-001")[0], 0)
        first = self.read_registry()["entries"][0]

        second, third = self.entry(2), self.entry(3)
        third["source"]["excerpt"] = "wrong excerpt"
        self.write_registry([first, second, third])
        before = self.registry.read_bytes()
        code, failure = self.run_cli("--refresh-ids", "EV-002,EV-003")
        self.assertEqual(code, 1)
        self.assertEqual(failure["invalidIds"], ["EV-003"])
        self.assertEqual(self.registry.read_bytes(), before)

        # A new process recovers the same IDs from Registry, not a candidate file.
        code, report = self.run_cli("--require-ids", "EV-001")
        self.assertEqual(code, 0)
        self.assertEqual(report["freshIds"], ["EV-001"])
        self.assertEqual(report["staleIds"], ["EV-002", "EV-003"])
        restored = self.read_registry()["entries"]
        restored[2]["source"]["excerpt"] = "\tconst value3 = 3;"
        self.write_registry(restored)
        self.assertEqual(self.run_cli("--refresh-ids", "EV-002,EV-003")[0], 0)
        code, report = self.run_cli("--require-ids", "EV-001,EV-002,EV-003")
        self.assertEqual(code, 0)
        self.assertEqual(report["freshIds"], ["EV-001", "EV-002", "EV-003"])
        self.assertEqual(self.read_registry()["entries"][0], first)
        self.assertEqual(list(self.registry.parent.iterdir()), [self.registry])

    def test_next_batch_detects_changed_source_from_prior_batch(self):
        self.write_registry([self.entry(1)])
        self.assertEqual(self.run_cli("--refresh-ids", "EV-001")[0], 0)
        first = self.read_registry()["entries"][0]
        self.write_registry([first, self.entry(2)])
        self.assertEqual(self.run_cli("--refresh-ids", "EV-002")[0], 0)
        self.assertEqual(self.run_cli("--require-ids", "EV-001,EV-002")[0], 0)
        (self.root / "src/fact1.ts").write_text("changed source\n", encoding="utf-8")
        code, report = self.run_cli("--require-ids", "EV-001,EV-002")
        self.assertEqual(code, 1)
        self.assertIn("EV-001", report["staleIds"])
        self.assertIn("EV-002", report["freshIds"])
        self.assertEqual(self.read_registry()["entries"][0], first)

    def test_default_valid_is_not_enough_to_return_pending_evidence(self):
        self.write_registry([self.entry(1)])
        before = self.registry.read_bytes()
        code, report = self.run_cli("--init")
        self.assertEqual(code, 0)
        self.assertFalse(report["initialized"])
        self.assertEqual(report["status"], "valid")
        self.assertEqual(report["staleIds"], ["EV-001"])
        self.assertEqual(self.registry.read_bytes(), before)
        code, report = self.run_cli("--require-ids", "EV-001")
        self.assertEqual(code, 1)
        self.assertIn("EVIDENCE-REF-STALE", {issue["code"] for issue in report["issues"]})
        code, report = self.run_cli("--require-ids", "EV-002")
        self.assertEqual(code, 1)
        self.assertIn("EVIDENCE-REF-MISSING", {issue["code"] for issue in report["issues"]})

    def test_fact_payload_is_registered_without_rewriting_then_validated_together(self):
        facts = []
        for number in (1, 2):
            fact = self.entry(number)
            del fact["id"]
            del fact["verifiedPhase"]
            del fact["source"]["digest"]
            facts.append(fact)
        entries = []
        for number, fact in enumerate(facts, 1):
            entry = json.loads(json.dumps(fact))
            entry.update(id=f"EV-{number:03d}", verifiedPhase="trd")
            entry["source"]["digest"] = "pending"
            entries.append(entry)
            self.write_registry(entries)
        self.assertTrue(all(e["source"]["digest"] == "pending" for e in self.read_registry()["entries"]))
        self.assertEqual(self.run_cli("--refresh-ids", "EV-001,EV-002")[0], 0)
        self.assertEqual(self.run_cli("--require-ids", "EV-001,EV-002")[0], 0)
        for actual, fact in zip(self.read_registry()["entries"], facts):
            del actual["id"]
            del actual["verifiedPhase"]
            del actual["source"]["digest"]
            self.assertEqual(actual, fact)


if __name__ == "__main__":
    unittest.main()
