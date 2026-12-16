"""Controlled validation of pmi_information_intelligence on synthetic, non-protected fixtures.
Run: python -m unittest discover -s tests/information_intelligence -v   (or: python -m pytest tests/information_intelligence)"""
import copy
import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from jsonschema import Draft202012Validator  # noqa: E402
from pmi_information_intelligence import InputValidationError, assess  # noqa: E402
from pmi_information_intelligence.contracts import load_schema  # noqa: E402
from pmi_information_intelligence.validation import validate_output  # noqa: E402

EX = ROOT / "examples" / "information_intelligence"
BASE = json.loads((EX / "example_input.json").read_text(encoding="utf-8"))


def fresh():
    return copy.deepcopy(BASE)


def reqs_of(out, gid=None, rtype=None):
    return [r for r in out["potential_requirements"]
            if (gid is None or r["global_id"] == gid) and (rtype is None or r["requirement_type"] == rtype)]


class InformationIntelligenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = assess(fresh())

    # 1
    def test_01_one_column_several_requirements(self):
        types = {r["requirement_type"] for r in reqs_of(self.out, "SYN-COL-01")}
        self.assertGreaterEqual(len(types), 5)
        self.assertTrue({"FORMWORK_ASSESSMENT", "REINFORCEMENT_DETAILING", "CONCRETE_QUANTITY_ASSESSMENT"} <= types)

    # 2
    def test_02_several_elements_one_activity(self):
        act = next(a for a in self.out["affected_activities"] if a["activity_id"] == "ACT-FRAME")
        self.assertTrue({"SYN-COL-01", "SYN-COL-02", "SYN-BEAM-01", "SYN-SLAB-01"} <= set(act["element_ids"]))

    # 3
    def test_03_one_requirement_multiple_activities(self):
        r = reqs_of(self.out, "SYN-COL-01", "REINFORCEMENT_DETAILING")[0]
        acts = {x["target_id"] for x in self.out["relationships"]
                if x["kind"] == "REQUIREMENT_ACTIVITY" and x["source_id"] == r["requirement_id"]}
        self.assertEqual(acts, {"ACT-FRAME", "ACT-REBAR"})

    def _prog(self, aid):
        return next(p for p in self.out["progress_implications"] if p["activity_id"] == aid)

    # 4-7
    def test_04_not_started(self):
        p = self._prog("ACT-FORM")
        self.assertEqual((p["progress_status"], p["further_assessment_required"]), ("NOT_STARTED", False))

    def test_05_in_progress(self):
        p = self._prog("ACT-FRAME")
        self.assertEqual((p["progress_status"], p["further_assessment_required"]), ("IN_PROGRESS", True))

    def test_06_completed_requires_further_assessment_not_rework(self):
        p = self._prog("ACT-FTG")
        self.assertTrue(p["further_assessment_required"])
        self.assertFalse(p["rework_asserted"])
        self.assertTrue(all(not q["rework_asserted"] for q in self.out["progress_implications"]))

    def test_07_unknown_progress_and_missing_record(self):
        self.assertIsNone(self._prog("ACT-INSP")["further_assessment_required"])
        self.assertEqual(self._prog("ACT-INSP")["state"], "INPUT REQUIRED")
        missing = self._prog("ACT-REBAR")  # no progress record at all
        self.assertFalse(missing["progress_record_present"])
        self.assertIn("progress_record", missing["missing_information"])

    # 8
    def test_08_multiple_riba_stages(self):
        r = reqs_of(self.out, "SYN-COL-01", "FORMWORK_ASSESSMENT")[0]
        stages = {i["riba_stage"] for i in self.out["riba_impacts"] if i["requirement_id"] == r["requirement_id"]}
        self.assertEqual(stages, {4, 5})
        self.assertTrue(all(i["riba_stage_name"] for i in self.out["riba_impacts"]))

    # 9
    def test_09_milestones(self):
        ms = {m["milestone_id"]: m for m in self.out["affected_milestones"]}
        self.assertEqual(set(ms), {"MS-FRAME", "MS-FOUND"})  # MS-FIT has no affected activity
        self.assertEqual(ms["MS-FRAME"]["affected_via_activities"], ["ACT-FRAME", "ACT-REBAR"])
        self.assertEqual(ms["MS-FRAME"]["time_impact"], "NOT ASSESSED")

    # 10
    def test_10_stakeholder_responsibility(self):
        r = reqs_of(self.out, "SYN-COL-01", "FORMWORK_ASSESSMENT")[0]
        s = next(x for x in self.out["stakeholder_responsibilities"] if x["requirement_id"] == r["requirement_id"])
        self.assertEqual(s["responsible_stakeholders"], ["STK-CON"])
        self.assertFalse(s["access_control_enforced"])
        # project manager has no explicit assignment -> never responsible/approver by title
        self.assertTrue(all("STK-PM" not in x["responsible_stakeholders"] + x["approval_authorities"]
                            for x in self.out["stakeholder_responsibilities"]))

    # 11
    def test_11_unsupported_ifc_element(self):
        e = next(x for x in self.out["changed_elements"] if x["global_id"] == "SYN-WALL-01")
        self.assertEqual(e["support_state"], "UNSUPPORTED")
        self.assertEqual(reqs_of(self.out, "SYN-WALL-01"), [])
        self.assertTrue(any(u["kind"] == "ELEMENT_UNSUPPORTED" and u["global_id"] == "SYN-WALL-01" for u in self.out["unresolved_mappings"]))

    # 12
    def test_12_missing_activity_mapping(self):
        u = [x for x in self.out["unresolved_mappings"] if x["kind"] == "REQUIREMENT_ACTIVITY" and x["global_id"] == "SYN-COL-03"]
        self.assertEqual(len(u), len(reqs_of(self.out, "SYN-COL-03")))
        self.assertTrue(all(x["state"] == "MAPPING UNRESOLVED" for x in u))
        self.assertTrue(any(i["activity_id"] is None and "MAPPING UNRESOLVED" in " ".join(i["unresolved_conditions"])
                            for i in self.out["riba_impacts"]))

    # 13
    def test_13_missing_engineering_information(self):
        d = fresh()
        d["construction_requirements"] = []
        d["changed_elements"] = [{"global_id": "X1", "ifc_type": "IfcColumn", "change_classification": "DIRECT_MODIFICATION",
                                  "baseline_identity": "b"}]  # no change channels supplied
        out = assess(d)
        self.assertEqual(out["potential_requirements"], [])
        self.assertTrue(any(u["state"] == "INPUT REQUIRED" and u["kind"] == "NO_RULE_MATCH" for u in out["unresolved_mappings"]))
        attr = next(u for u in self.out["unresolved_mappings"] if u["global_id"] == "SYN-COL-04")
        self.assertEqual(attr["state"], "NOT ASSESSED")  # attribute-only: not zero impact, not assessed

    # 14
    def test_14_duplicate_relationship_handling(self):
        self.assertGreater(self.out["diagnostics"]["duplicate_relationships_suppressed"], 0)
        ids = [r["relationship_id"] for r in self.out["relationships"]]
        self.assertEqual(len(ids), len(set(ids)))
        keys = [(r["kind"], r["source_id"], r["target_id"]) for r in self.out["relationships"]]
        self.assertEqual(len(keys), len(set(keys)))
        d = fresh(); d["activity_register"][0]["activity_id"] = "ACT-FRAME"
        with self.assertRaises(InputValidationError):  # duplicate entity ids are rejected, not merged
            assess(d)

    # 15
    def test_15_invalid_input_rejected(self):
        cases = []
        d = fresh(); del d["model_revision"]; cases.append(d)
        d = fresh(); d["changed_elements"][0]["change_classification"] = "MAYBE"; cases.append(d)
        d = fresh(); d["construction_progress"][0]["status"] = "DONE"; cases.append(d)
        d = fresh(); d["construction_progress"][0]["activity_id"] = "NOPE"; cases.append(d)
        d = fresh(); d["riba_configuration"]["activity_stage_map"][0]["stages"] = [9]; cases.append(d)
        d = fresh(); d["construction_requirements"][1]["approved_by"] = "STK-GHOST"; cases.append(d)
        d = fresh(); d["milestone_register"][0]["dependent_activity_ids"] = ["NOPE"]; cases.append(d)
        d = fresh(); d["extra"] = 1; cases.append(d)
        for c in cases:
            with self.assertRaises(InputValidationError):
                assess(c)
        proc = subprocess.run([sys.executable, "-m", "pmi_information_intelligence.cli", str(EX / "example_input.json").replace("example_input", "missing")],
                              cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(proc.returncode, 3)

    # 16
    def test_16_deterministic_and_matches_expected(self):
        a, b = json.dumps(assess(fresh()), sort_keys=True), json.dumps(assess(fresh()), sort_keys=True)
        self.assertEqual(a, b)
        shuffled = fresh(); shuffled["changed_elements"].reverse(); shuffled["activity_register"].reverse()
        self.assertEqual(json.dumps(assess(shuffled), sort_keys=True), a)
        expected = json.loads((EX / "expected_output.json").read_text(encoding="utf-8"))
        self.assertEqual(json.loads(json.dumps(self.out)), expected)

    # 17
    def test_17_no_automatic_approval(self):
        derived = [r for r in self.out["potential_requirements"] if r["derived_by_rules"] and not r["manual_confirmation"]]
        self.assertTrue(derived)
        self.assertTrue(all(r["requirement_status"] == "RULE_DERIVED_POTENTIAL" and r["approval_status"] == "NOT APPROVED" for r in derived))
        approved = [r for r in self.out["potential_requirements"] if r["requirement_status"] == "APPROVED"]
        self.assertEqual([r.get("manual_requirement_id") for r in approved], ["MAN-REQ-002"])  # only the explicitly approved one
        self.assertNotIn(approved[0]["requirement_id"], [o["requirement_id"] for o in self.out["outstanding_approvals"]])
        merged = reqs_of(self.out, "SYN-COL-01", "REINFORCEMENT_DETAILING")[0]
        self.assertEqual(merged["requirement_status"], "MANUALLY_CONFIRMED")
        self.assertTrue(merged["derived_by_rules"])  # rule provenance retained after merge

    # 18
    def test_18_no_numeric_delay_cost_inference(self):
        banned = ("days", "delay", "cost", "carbon", "duration", "percent", "probability", "risk_score")
        def walk(o, path=""):
            if isinstance(o, dict):
                for k, v in o.items():
                    if any(b in k.lower() for b in banned):
                        self.assertNotIsInstance(v, (int, float), path + "/" + k)
                    walk(v, path + "/" + k)
            elif isinstance(o, list):
                for i in o: walk(i, path)
        walk(self.out)
        self.assertEqual(self.out["diagnostics"]["time_impact"], "NOT ASSESSED")
        self.assertTrue(all(a["duration_impact"] == "NOT ASSESSED" for a in self.out["affected_activities"]))

    # 19
    def test_19_json_schema_validation(self):
        Draft202012Validator.check_schema(load_schema("input"))
        Draft202012Validator.check_schema(load_schema("output"))
        self.assertEqual(validate_output(self.out), [])
        self.assertEqual(Draft202012Validator(load_schema("input")).is_valid(BASE), True)
        broken = copy.deepcopy(self.out); del broken["limitations"]
        self.assertNotEqual(validate_output(broken), [])
        self.assertEqual(set(self.out["evidence_status"]), {"evidence_maturity", "computational_qualification",
                                                            "operational_availability", "display_release_permission"})

    # 20
    def test_20_unresolved_states_preserved(self):
        states = {u["state"] for u in self.out["unresolved_mappings"]}
        self.assertTrue({"MAPPING UNRESOLVED", "UNSUPPORTED", "NOT ASSESSED"} <= states)
        corr = next(e for e in self.out["changed_elements"] if e["global_id"] == "SYN-SLAB-02")
        self.assertEqual(corr["change_classification"], "UNRESOLVED_CORRESPONDENCE")
        self.assertEqual(corr["requirement_ids"], [])
        for e in self.out["changed_elements"]:  # identity/evidence fields preserved
            for k in ("global_id", "ifc_type", "baseline_identity", "revision_identity", "source_evidence", "assumptions", "qualification_status"):
                self.assertIn(k, e)

    # extra: interface checks
    def test_cli_roundtrip_and_changes_adapter(self):
        proc = subprocess.run([sys.executable, "-m", "pmi_information_intelligence.cli", str(EX / "example_input.json")],
                              cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(json.loads(proc.stdout), json.loads((EX / "expected_output.json").read_text(encoding="utf-8")))
        from pmi_information_intelligence.element_mapping import from_changes_json
        conv = from_changes_json({"original_model": "o.ifc", "revised_model": "r.ifc", "changes": [
            {"global_id": "G1", "ifc_type": "IfcFooting", "status": "MODIFIED", "change_types": ["geometry"]},
            {"global_id": "G2", "ifc_type": "IfcBeam", "status": "DELETED", "change_types": ["deleted"]},
            {"global_id": "G3", "ifc_type": "IfcColumn", "status": "WEIRD", "change_types": []}]})
        self.assertEqual([c["change_classification"] for c in conv], ["DIRECT_MODIFICATION", "REMOVED", "UNRESOLVED_CORRESPONDENCE"])


class IntegrationExampleTests(unittest.TestCase):
    """Existing comparison output (changes.json shape) + manually supplied registers -> Information Intelligence."""
    CH, REG = EX / "synthetic_changes.json", EX / "synthetic_project_registers.json"

    def _run(self, *extra):
        return subprocess.run([sys.executable, "-m", "pmi_information_intelligence.cli", "--changes", str(self.CH),
                               "--registers", str(self.REG), *extra], cwd=ROOT, capture_output=True, text=True)

    def test_integration_example_reproduces_expected_output(self):
        p = self._run()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(json.loads(p.stdout), json.loads((EX / "integration_expected_output.json").read_text(encoding="utf-8")))

    def test_origin_is_distinguishable(self):
        out = json.loads(self._run().stdout)
        origins = {(r["requirement_origin"], r["requirement_status"]) for r in out["potential_requirements"]}
        self.assertIn(("RULE_DERIVED", "RULE_DERIVED_POTENTIAL"), origins)
        self.assertIn(("RULE_DERIVED_AND_MANUAL", "MANUALLY_CONFIRMED"), origins)
        self.assertEqual(validate_output(out), [])

    def test_converter_preserves_provenance_and_unresolved_conditions(self):
        out = json.loads(self._run().stdout)
        src = json.loads(self.CH.read_text(encoding="utf-8"))
        by = {e["global_id"]: e for e in out["changed_elements"]}
        col = by["SYN-COL-01"]
        self.assertEqual(col["source_record"]["comparison_status"], "MODIFIED")
        self.assertEqual(col["source_record"]["generated"], src["generated"])
        self.assertEqual(col["baseline_identity"], "SYN-MODEL-V1.ifc:SYN-COL-01")
        self.assertEqual(col["source_evidence"], ["EV-CHANGES-JSON"])
        self.assertEqual(by["SYN-WALL-01"]["support_state"], "UNSUPPORTED")
        self.assertTrue(any(u["kind"] == "NO_RULE_MATCH" and u["global_id"] == "SYN-FTG-01" and u["state"] == "NOT ASSESSED"
                            for u in out["unresolved_mappings"]))  # attribute-only rename: not zero impact
        from pmi_information_intelligence.element_mapping import from_changes_json
        odd = from_changes_json({"original_model": "o", "revised_model": "r", "changes": [{"global_id": "G", "ifc_type": "IfcSlab", "status": "WEIRD", "change_types": ["bogus"]}]})[0]
        self.assertEqual((odd["change_classification"], odd["change_channels"]), ("UNRESOLVED_CORRESPONDENCE", []))

    def test_missing_registers_argument_fails_cleanly(self):
        p = subprocess.run([sys.executable, "-m", "pmi_information_intelligence.cli", "--changes", str(self.CH)], cwd=ROOT, capture_output=True, text=True)
        self.assertNotEqual(p.returncode, 0)


@unittest.skipUnless((ROOT / "data" / "changes.json").is_file(), "existing data/changes.json not present")
class RealComparisonOutputTests(unittest.TestCase):
    """EXISTING repository comparison output (data/changes.json, midterm test case) with deliberately EMPTY registers:
    nothing downstream is fabricated, so every requirement must remain unresolved."""

    def _out(self):
        p = subprocess.run([sys.executable, "-m", "pmi_information_intelligence.cli", "--changes", "data/changes.json",
                            "--registers", str(EX / "real_changes_empty_registers.json")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        return json.loads(p.stdout)

    def test_real_output_maps_without_fabrication(self):
        out = self._out()
        self.assertEqual(validate_output(out), [])
        self.assertEqual(len(out["changed_elements"]), 12)
        support = [e["support_state"] for e in out["changed_elements"]]
        self.assertEqual((support.count("SUPPORTED"), support.count("UNSUPPORTED")), (9, 3))  # 7 footings + 2 slabs
        self.assertEqual(out["affected_activities"], [])
        self.assertEqual([r for r in out["relationships"] if r["kind"] == "REQUIREMENT_ACTIVITY"], [])
        n = len(out["potential_requirements"])
        self.assertGreater(n, 0)
        self.assertEqual(sum(u["kind"] == "REQUIREMENT_ACTIVITY" for u in out["unresolved_mappings"]), n)
        self.assertTrue(all(r["requirement_origin"] == "RULE_DERIVED" for r in out["potential_requirements"]))
        e0 = out["changed_elements"][0]
        self.assertIn("details", e0["source_record"])
        self.assertTrue(e0["baseline_identity"].startswith("original.ifc:"))

    def test_matches_recorded_expected_output_when_source_unchanged(self):
        import hashlib
        h = hashlib.sha256((ROOT / "data" / "changes.json").read_bytes()).hexdigest()
        if h != "51e16aa33f7656fef43f696ff47f9680d6b96520b29d278d51093e6c2ebab140":
            self.skipTest("data/changes.json differs from the recorded fixture hash")
        self.assertEqual(self._out(), json.loads((EX / "real_changes_expected_output.json").read_text(encoding="utf-8")))


if __name__ == "__main__":
    unittest.main()
