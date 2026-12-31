import json
from pathlib import Path
import subprocess
import unittest


SKILLS = Path(__file__).resolve().parents[1] / "skills"


class EvaluationGateTests(unittest.TestCase):
    def test_score_threshold_and_critical_gate(self):
        script = (SKILLS / "cos-overall-design/scripts/finalize-overall-design-evaluation.mjs").as_uri()
        partitions = json.loads((SKILLS / "overall-design-evaluator/references/review-partitions.json").read_text(encoding="utf-8"))
        cases = [
            ([], 100, "passed"),
            # Two ordinary errors deduct 40 * 25% = 10: exactly 90 still passes.
            ([{"severity": "Error", "dimension": "requirements_completeness", "blocking": True}] * 2, 90, "passed"),
            ([{"severity": "Error", "dimension": "technical_feasibility", "blocking": True}] * 2, 88, "revision_required"),
            # A Critical in a low-weight dimension must fail even above 90.
            ([{"severity": "Critical", "dimension": "architecture_quality", "blocking": True}], 96, "revision_required"),
        ]
        code = f"""
import {{ calculate }} from {json.dumps(script)};
import {{ readFileSync }} from 'node:fs';
const p = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify(calculate(p.partitions, p.checks, p.findings)));
"""
        for findings, score, status in cases:
            with self.subTest(score=score, status=status):
                checks = [{"id": "R1" if any(f["severity"] == "Critical" for f in findings) else "SYS-CONSISTENCY-01", "passed": not findings}]
                result = subprocess.run(
                    ["node", "--input-type=module", "-e", code],
                    input=json.dumps({"partitions": partitions, "checks": checks, "findings": findings}),
                    text=True, encoding="utf-8", capture_output=True, check=True,
                )
                report = json.loads(result.stdout)
                self.assertEqual(report["score"], score)
                self.assertEqual(report["status"], status)


if __name__ == "__main__":
    unittest.main()
