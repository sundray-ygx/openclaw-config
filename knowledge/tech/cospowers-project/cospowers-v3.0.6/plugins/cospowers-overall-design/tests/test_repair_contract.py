import copy
import json
import subprocess
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / "skills/repair-overall-design/scripts/validate-repair-contract.mjs"


class RepairContractTests(unittest.TestCase):
    def setUp(self):
        self.root = "D:/project/.cospowers/docs/3-overall-design/output/run"
        self.file = self.root + "/ch04-系统工作原理.md"
        self.finding = {"id": "F-001", "problem": "缺少错误分支", "excerpt": "正常流程",
                        "checkId": "SYS-CONSISTENCY-01", "ruleId": "design-03#1.2",
                        "ruleRefs": [{"path": "D:/project/rules/design-03.md", "section": "§1.2"}]}
        self.group = {
            "repairGroupId": "RG-001", "findingIds": ["F-001"], "sharedCause": "错误分支遗漏",
            "ownedPath": self.file, "filesAndLocations": [{"file": self.file, "locations": ["§4.2"]}],
            "affectedReqs": ["REQ-001"], "repairAction": "补齐错误分支",
            "repairItems": [{
                "repairItemId": "RI-001", "findingId": "F-001", "problem": self.finding["problem"],
                "excerpt": self.finding["excerpt"], "ruleId": self.finding["ruleId"],
                "ruleRefs": self.finding["ruleRefs"],
                "locations": ["§4.2"], "authorityRefs": ["TRD §3.2"], "evidenceIds": [],
                "repairAction": "按已确认流程补齐错误分支", "completion": "正常和错误分支均有说明",
            }],
            "dependencyInputs": [], "runtimeBindings": {
                "trdPath": self.root + "/technical-requirements-design/1-2-特性技术需求设计.md",
                "briefPath": "D:/project/internal/design-brief.md",
                "evidenceRegistryPath": "D:/project/internal/evidence-registry.json",
                "rulePaths": [ref["path"] for ref in self.finding["ruleRefs"]],
            },
        }
        self.result = {
            "status": "passed", "mode": "repair", "repairGroupId": "RG-001", "findingIds": ["F-001"],
            "completedRepairItemIds": ["RI-001"], "modifiedLocations": [self.file + "#§4.2"],
            "unchanged": False, "indexImpact": "none", "indexImpactReason": "未改变导航和摘要",
            "revisionItems": [], "advisories": [], "details": "错误分支已补齐",
        }

    def payload(self, mode):
        data = {"outputDir": self.root, "groups": [copy.deepcopy(self.group)]}
        data["findings" if mode == "dispatch" else "results"] = [copy.deepcopy(self.finding if mode == "dispatch" else self.result)]
        return data

    def run_validator(self, mode, data, code=None):
        result = subprocess.run(["node", str(SCRIPT), mode], input=json.dumps(data, ensure_ascii=False),
                                capture_output=True, encoding="utf-8")
        output = json.loads(result.stdout)
        self.assertEqual(result.stderr, "")
        self.assertEqual(output["issueCount"], len(output["issues"]))
        if code is None:
            self.assertEqual(result.returncode, 0, output)
            self.assertEqual(output["status"], "valid")
        else:
            self.assertEqual(result.returncode, 1, output)
            self.assertEqual(output["status"], "invalid")
            self.assertIn(code, {item["code"] for item in output["issues"]}, output)
        return output

    def test_valid_dispatch_and_results_without_returned_owned_path(self):
        self.run_validator("dispatch", self.payload("dispatch"))
        self.run_validator("results", self.payload("results"))
        self.assertNotIn("ownedPath", self.result)

    def test_file_input_matches_stdin_and_preserves_payload(self):
        self.finding["excerpt"] = '中文 "引号"\n\tD:\\project\\file\n$HOME `echo`'
        self.group["repairItems"][0]["excerpt"] = self.finding["excerpt"]
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "校验 载荷.json"
            for mode in ("dispatch", "results"):
                for invalid in (False, True):
                    with self.subTest(mode=mode, invalid=invalid):
                        data = self.payload(mode)
                        if invalid:
                            del data["groups"][0]["ownedPath"]
                        raw = "\ufeff" + json.dumps(data, ensure_ascii=False)
                        source.write_text(raw, encoding="utf-8")
                        before = source.read_bytes()
                        result = subprocess.run(["node", str(SCRIPT), mode, "--input", str(source)],
                                                capture_output=True, encoding="utf-8")
                        stdin = subprocess.run(["node", str(SCRIPT), mode],
                                               input=json.dumps(data, ensure_ascii=False),
                                               capture_output=True, encoding="utf-8")
                        self.assertEqual(result.stderr, "")
                        self.assertEqual(result.returncode, stdin.returncode)
                        self.assertEqual(json.loads(result.stdout), json.loads(stdin.stdout))
                        self.assertEqual(source.read_bytes(), before)

    def test_file_input_errors_are_structured(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "invalid.json"
            source.write_text("{broken", encoding="utf-8")
            for args in (["--input", str(source)], ["--input", str(source) + ".missing"],
                         ["--input"], ["--unknown", str(source)]):
                with self.subTest(args=args):
                    result = subprocess.run(["node", str(SCRIPT), "dispatch", *args],
                                            capture_output=True, encoding="utf-8")
                    self.assertEqual(result.returncode, 1)
                    self.assertEqual(result.stderr, "")
                    output = json.loads(result.stdout)
                    self.assertEqual(output["status"], "invalid")
                    self.assertEqual(output["issues"][0]["code"], "INPUT")


    def test_unchanged_and_partial_nonpassed_results_are_valid(self):
        for status in ["passed", "blocked", "revision_required"]:
            with self.subTest(status=status):
                data = self.payload("results")
                result = data["results"][0]
                result.update(status=status, unchanged=True, modifiedLocations=[])
                if status != "passed":
                    result["completedRepairItemIds"] = []
                if status == "revision_required":
                    result["revisionItems"] = [{"id": "RI-002", "owner": "main", "problem": "缺少规则路径",
                                                "evidence": "调用未提供", "affectedRefs": ["F-001"],
                                                "recommendation": "补齐路径"}]
                self.run_validator("results", data)
        partial = self.payload("results")
        partial["results"][0].update(status="blocked", completedRepairItemIds=[])
        self.run_validator("results", partial)

    def test_dispatch_collects_all_errors(self):
        data = self.payload("dispatch")
        group = data["groups"][0]
        del group["runtimeBindings"]["briefPath"]
        group["runtimeBindings"]["rulePaths"] = []
        item = group["repairItems"][0]
        item["problem"] = "改写后的另一问题"
        item["locations"] = [f"§4.{i}" for i in range(9)]
        output = self.run_validator("dispatch", data, "PATH")
        self.assertTrue({"PATH", "RULE_PATH", "SOURCE", "ITEM_SIZE", "COVERAGE"}.issubset({i["code"] for i in output["issues"]}))

    def test_dispatch_rejects_wrong_ids_and_cross_file_payloads(self):
        cases = [
            (lambda d: d["groups"][0]["repairItems"][0].update(findingId="F-unknown"), "FINDING"),
            (lambda d: d["groups"].append(copy.deepcopy(d["groups"][0])), "DUPLICATE"),
            (lambda d: d["groups"][0]["repairItems"].append(copy.deepcopy(d["groups"][0]["repairItems"][0])), "DUPLICATE"),
            (lambda d: d["groups"][0]["filesAndLocations"][0].update(file=self.root + "/ch05-模块设计说明.md"), "SCOPE"),
            (lambda d: d["groups"][0]["repairItems"][0].update(locations=["ch05-模块设计说明.md#§5.1"]), "SCOPE"),
            (lambda d: d["groups"][0].update(ownedPath=self.root + "/../ch04-系统工作原理.md"), "SCOPE"),
            (lambda d: d["groups"][0].update(ownedPath=self.root + "-other/ch04-系统工作原理.md"), "SCOPE"),
            (lambda d: d["groups"][0].update(ownedPath=self.root + "/technical-requirements-design/trd.md"), "SCOPE"),
            (lambda d: d["groups"][0].update(dependencyInputs=[self.file + "#§4.1"]), "DEPENDENCY"),
            (lambda d: d["groups"][0]["repairItems"][0]["ruleRefs"][0].update(section="§9.9"), "SOURCE"),
            (lambda d: d["groups"][0]["repairItems"][0]["ruleRefs"][0].update(section=""), "RULE_REFS"),
            (lambda d: d["groups"][0]["runtimeBindings"]["rulePaths"].append("D:/project/rules/unrelated.md"), "RULE_PATH"),
        ]
        for i, (mutate, code) in enumerate(cases):
            with self.subTest(case=i):
                data = self.payload("dispatch")
                mutate(data)
                self.run_validator("dispatch", data, code)

    def test_results_reject_missing_completion_unknown_ids_and_bad_status(self):
        cases = [
            ({"repairGroupId": "RG-unknown"}, "GROUP_ID"),
            ({"findingIds": ["F-other"]}, "FINDING"),
            ({"completedRepairItemIds": []}, "COMPLETION"),
            ({"completedRepairItemIds": ["RI-other"]}, "ITEM_ID"),
            ({"completedRepairItemIds": ["RI-001", "RI-001"]}, "DUPLICATE"),
            ({"modifiedLocations": [self.root + "/ch05-模块设计说明.md#§5.1"]}, "SCOPE"),
            ({"modifiedLocations": ["ch04-系统工作原理.md#§4.2"]}, "LOCATION"),
            ({"modifiedLocations": [self.file]}, "LOCATION"),
            ({"unchanged": True}, "UNCHANGED"),
            ({"modifiedLocations": []}, "UNCHANGED"),
            ({"status": "completed"}, "STATUS"),
            ({"status": "revision_required", "revisionItems": []}, "STATUS"),
            ({"revisionItems": [{}]}, "STATUS"),
        ]
        for patch, code in cases:
            with self.subTest(patch=patch):
                data = self.payload("results")
                data["results"][0].update(patch)
                self.run_validator("results", data, code)
        missing = self.payload("results")
        missing["results"] = []
        self.run_validator("results", missing, "RESULT_MISSING")

    def test_optional_source_fields_and_index_dependency_coordinates(self):
        data = self.payload("dispatch")
        for key in ["excerpt", "ruleId", "ruleRefs"]:
            del data["findings"][0][key]
        group = data["groups"][0]
        group["repairItems"][0].update(excerpt="", ruleId="", ruleRefs=[])
        group["runtimeBindings"]["rulePaths"] = []
        self.run_validator("dispatch", data)
        group["ownedPath"] = self.root + "/index.md"
        group["filesAndLocations"][0]["file"] = group["ownedPath"]
        group["dependencyInputs"] = [self.file + "#§4.2"]
        self.run_validator("dispatch", data)

    def test_windows_path_equivalence_and_posix_paths(self):
        data = self.payload("results")
        data["results"][0]["modifiedLocations"] = [self.file.replace("/", "\\").replace("D:", "d:") + "#§4.2"]
        self.run_validator("results", data)
        posix = json.loads(json.dumps(data).replace("D:/project", "/tmp/project"))
        posix["results"][0]["modifiedLocations"] = [self.file.replace("D:/project", "/tmp/project") + "#§4.2"]
        self.run_validator("results", posix)

    def test_symlink_escape_is_rejected_without_modifying_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            outside = root / "outside.md"
            outside.write_text("must not change", encoding="utf-8")
            link = output / "ch04-系统工作原理.md"
            try:
                link.symlink_to(outside)
            except OSError:
                self.skipTest("Symlink creation is not permitted")
            data = self.payload("dispatch")
            data["outputDir"] = str(output)
            data["groups"][0]["ownedPath"] = str(link)
            data["groups"][0]["filesAndLocations"][0]["file"] = str(link)
            self.run_validator("dispatch", data, "SCOPE")
            self.assertEqual(outside.read_text(encoding="utf-8"), "must not change")
            self.assertEqual(set(output.iterdir()), {link})

    def test_invalid_input_and_mode_return_structured_errors(self):
        for data in [None, [], {"groups": [None]}, {"outputDir": self.root, "groups": [{"repairItems": [None]}]}]:
            with self.subTest(data=data):
                self.run_validator("dispatch", data, "INPUT" if not isinstance(data, dict) else "FIELD")
        self.run_validator("unknown", {}, "MODE")
        result = subprocess.run(["node", str(SCRIPT), "dispatch"], input="{broken", capture_output=True, encoding="utf-8")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(json.loads(result.stdout)["issues"][0]["code"], "INPUT")

    def test_rule_refs_survive_check_aggregation_report_and_repair(self):
        skills = SCRIPT.parents[2]
        manager = skills / "overall-design-evaluator/scripts/manage-check-results.mjs"
        finalizer = skills / "cos-overall-design/scripts/finalize-overall-design-evaluation.mjs"
        partitions = json.loads((skills / "overall-design-evaluator/references/review-partitions.json").read_text(encoding="utf-8"))["reviews"]
        template = json.loads((skills / "overall-design-evaluator/templates/check-failed.json").read_text(encoding="utf-8"))
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / ".cospowers/docs/3-overall-design/output/run"
            output.mkdir(parents=True)
            rule = root / "规则 空格.md"
            rule.write_text("## §1.2\n规则依据", encoding="utf-8")
            refs = [{"path": str(rule), "section": "§1.2"}]
            artifact = str(output / "ch04-系统工作原理.md")
            review_root = root / ".cospowers/docs/3-overall-design/internal/evaluation/round-1"

            def run(script, mode):
                result = subprocess.run(["node", str(script), mode, "--round", "1"], cwd=root,
                                        capture_output=True, encoding="utf-8")
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                return json.loads(result.stdout)

            run(finalizer, "prepare")
            for part in partitions:
                tasks = [{"groupId": part["scopeId"], "unitId": check, "checkId": check,
                          "taskKind": "check", "responsibility": "test",
                          "ruleRefs": [{"path": str(rule)}] if i == 0 else [],
                          "authorityRefs": [], "artifactRefs": []}
                         for i, check in enumerate(part["assignedCheckIds"])]
                mechanical = {**part, "round": 1, "inputHash": "sha256:" + "a" * 64,
                              "readmap": {"rulePaths": [str(rule)], "checkTasks": tasks}}
                (review_root / f"mechanical-{part['reviewId']}.json").write_text(json.dumps(mechanical), encoding="utf-8")
            run(finalizer, "reuse")
            prepared = run(manager, "prepare")
            for reviewer in prepared["pendingReviewers"]:
                tasks = json.loads(Path(reviewer["worklistPath"]).read_text(encoding="utf-8"))["tasks"]
                for task in tasks:
                    result = {key: task[key] for key in ("taskId", "reviewId", "round", "checkId", "unitId", "taskKind", "inputHash")}
                    result.update(scannedRuleIds=[], check={"id": task["checkId"], "passed": True, "details": "ok", "evidenceRefs": []}, findings=[], unverified=[])
                    if task["checkId"] == "SYS-CONSISTENCY-01":
                        # The second task uses a rule supplied to the partition, not just its first task.
                        self.assertEqual(task["ruleRefs"], [])
                        finding = {**template["findings"][0], "ruleId": "规则#1.2", "ruleRefs": refs,
                                   "file": artifact, "location": "§4.2", "artifactRefs": [artifact + "#§4.2"],
                                   "evidence": "纯判断依据，不含任何规则路径"}
                        result["findings"] = [finding]
                        result["scannedRuleIds"] = [finding["ruleId"]]
                        result["check"]["passed"] = False
                        selected = copy.deepcopy(result)
                        selected_path = Path(task["resultPath"])
                    Path(task["resultPath"]).write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
            self.assertEqual(run(manager, "prepare")["completedTaskCount"], 15)
            stale = copy.deepcopy(selected)
            del stale["findings"][0]["ruleRefs"]
            selected_path.write_text(json.dumps(stale), encoding="utf-8")
            self.assertEqual(run(manager, "prepare")["completedTaskCount"], 14)
            selected_path.write_text(json.dumps(selected), encoding="utf-8")
            run(manager, "aggregate")
            partition_result = json.loads((review_root / "review-1.json").read_text(encoding="utf-8"))
            self.assertEqual(partition_result["findings"][0]["ruleRefs"], refs)
            report = json.loads(Path(run(finalizer, "finalize")["reportPath"]).read_text(encoding="utf-8"))
            finding = report["findings"][0]
            self.assertEqual(finding["ruleRefs"], refs)
            self.assertEqual(finding["evidence"], "纯判断依据，不含任何规则路径")
            data = self.payload("dispatch")
            data.update(outputDir=str(output), findings=[finding])
            group = data["groups"][0]
            group.update(ownedPath=artifact, findingIds=[finding["id"]], filesAndLocations=[{"file": artifact, "locations": ["§4.2"]}])
            group["repairItems"][0].update({key: finding[key] for key in ("problem", "excerpt", "ruleId", "ruleRefs")})
            group["repairItems"][0]["findingId"] = finding["id"]
            group["runtimeBindings"] = {"trdPath": str(root / "trd.md"), "briefPath": str(root / "brief.md"),
                                        "evidenceRegistryPath": str(root / "registry.json"), "rulePaths": [str(rule)]}
            self.run_validator("dispatch", data)

    def test_reviewer_rejects_missing_malformed_and_unassigned_rule_refs(self):
        module = SCRIPT.parents[2] / "overall-design-evaluator/scripts/manage-check-results.mjs"
        result = json.loads((module.parent.parent / "templates/check-failed.json").read_text(encoding="utf-8"))
        task = {key: result[key] for key in ("taskId", "reviewId", "round", "checkId", "unitId", "taskKind", "inputHash")}
        rule = "D:/project/rules/design-03.md"
        task["allowedRulePaths"] = [rule]
        result["scannedRuleIds"] = ["design-03#1.2"]
        result["findings"][0].update(ruleId="design-03#1.2", ruleRefs=[{"path": rule, "section": "§1.2"}])
        code = f"import {{validateTaskResult}} from {json.dumps(module.as_uri())}; import {{readFileSync}} from 'node:fs'; const d=JSON.parse(readFileSync(0,'utf8')); console.log(JSON.stringify(validateTaskResult(d.task,d.result)));"
        cases = [None, [], [{"path": "relative.md", "section": "§1.2"}], [{"path": rule, "section": ""}],
                 [{"path": "D:/outside.md", "section": "§1.2"}],
                 [{"path": rule, "section": "§1.2"}, {"path": rule, "section": "§1.2"}]]
        for refs in [result["findings"][0]["ruleRefs"], *cases]:
            with self.subTest(refs=refs):
                candidate = copy.deepcopy(result)
                candidate["findings"][0]["ruleRefs"] = refs
                checked = subprocess.run(["node", "--input-type=module", "-e", code],
                                         input=json.dumps({"task": task, "result": candidate}), capture_output=True, encoding="utf-8")
                self.assertEqual(checked.returncode, 0, checked.stderr)
                issues = json.loads(checked.stdout)
                if refs in cases:
                    self.assertIn("FINDING_RULE_REFS", {issue["code"] for issue in issues})
                else:
                    self.assertEqual(issues, [])


if __name__ == "__main__":
    unittest.main()
