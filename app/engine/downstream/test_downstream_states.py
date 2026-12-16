import copy
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import downstream_states as ds  # noqa: E402

PID = "DEC03DEMO"
AID = "CMP-" + "a" * 32
BASE = {"revision_id": "REV-0001", "file_sha256": "b" * 64}
REV = {"revision_id": "REV-0002", "file_sha256": "c" * 64}


def good_decl():
    return {
        "declaration_id": "D-1", "revision_id": "REV-0001", "file_sha256": "b" * 64,
        "kind": "activity_identifier", "value": {"activity": "A-01"}, "status": "PROPOSED",
        "provenance": {"source": "test fixture", "author": "Claude 12", "date": "2026-12-13"},
    }


def record():
    rows = [
        {"global_id": "G1", "category": "modified"},
        {"global_id": "G2", "category": "unchanged"},
        {"global_id": "G3", "category": "unresolved"},
    ]
    return {
        "assessment_id": AID, "project_id": PID,
        "baseline": {"revision_id": "REV-0001", "file_sha256": "b" * 64},
        "revised": {"revision_id": "REV-0002", "file_sha256": "c" * 64},
        "execution": {"status": "COMPLETED"},
        "eligibility": {"scope": "hypothetical_fixture_only", "real_project_eligible": False},
        "result": {"rows": rows, "counts": {"modified": 1, "unchanged": 1, "unresolved": 1}},
    }


class Validate(unittest.TestCase):
    def test_get_no_body_accepted(self):
        self.assertEqual(ds.validate_request("GET", None, PID, AID), (PID, AID))

    def test_non_get_refused(self):
        for m in ("POST", "PUT", "DELETE"):
            with self.assertRaises(ds.Refusal) as c:
                ds.validate_request(m, None, PID, AID)
            self.assertEqual(c.exception.status, 405)

    def test_body_refused(self):
        with self.assertRaises(ds.Refusal) as c:
            ds.validate_request("GET", b'{"assessment_id":"x"}', PID, AID)
        self.assertEqual(c.exception.reason_code, "BODY_NOT_ACCEPTED")

    def test_bad_ids_refused(self):
        with self.assertRaises(ds.Refusal):
            ds.validate_request("GET", None, "../etc", AID)
        with self.assertRaises(ds.Refusal):
            ds.validate_request("GET", None, PID, "CMP-XYZ")


class Build(unittest.TestCase):
    def test_sections_and_native_status(self):
        out = ds.build_downstream(record(), PID, AID, BASE, REV)
        rows = out["computed_architectural_changes"]["rows"]
        self.assertEqual([r["native_status"] for r in rows], ["modified", "unchanged", "unresolved"])
        self.assertEqual(out["computed_architectural_changes"]["counts"]["modified"], 1)

    def test_missing_inputs_are_unavailable_not_zero(self):
        out = ds.build_downstream(record(), PID, AID, BASE, REV)
        for key in ("declared_construction_information", "graph_derived_impacts",
                    "computed_scheduling_and_cost_results"):
            self.assertEqual(out[key]["status"], "UNAVAILABLE")
            self.assertTrue(out[key]["reason"])
        self.assertEqual(out["graph_derived_impacts"]["revisions"], ["REV-0001", "REV-0002"])
        self.assertEqual(out["graph_derived_impacts"]["reason"], "no eligible graph bound")

    def test_keyword_prompts_are_labelled_not_impacts(self):
        out = ds.build_downstream(record(), PID, AID, BASE, REV)
        p = out["proposed_construction_review_requirements"]
        self.assertEqual(p["label"], "REVIEW PROMPT, NOT A COMPUTED IMPACT")
        self.assertEqual(p["items"], [])

    def test_valid_declaration_is_checked_and_shown_as_declared(self):
        out = ds.build_downstream(record(), PID, AID, BASE, REV, declarations=[good_decl()])
        self.assertEqual(out["declared_construction_information"]["status"], "DECLARED")
        self.assertEqual(out["declared_construction_information"]["items"][0]["declaration_id"], "D-1")

    def test_invalid_declaration_refuses_whole_set(self):
        bad = good_decl()
        bad["file_sha256"] = "e" * 64
        with self.assertRaises(ds.Refusal) as c:
            ds.build_downstream(record(), PID, AID, BASE, REV, declarations=[good_decl(), bad])
        self.assertEqual(c.exception.reason_code, "DECLARATION_REFUSED")

    def test_declaration_rules(self):
        cases = []
        d = good_decl(); d["status"] = "APPROVED"; cases.append(d)
        d = good_decl(); d["value"] = {"duration": 5}; cases.append(d)
        d = good_decl(); d["provenance"] = {"source": "s", "author": "", "date": "2026-12-13"}; cases.append(d)
        d = good_decl(); del d["provenance"]["date"]; cases.append(d)
        d = good_decl(); d["provenance"]["date"] = "13/12/2026"; cases.append(d)
        d = good_decl(); d["kind"] = "cost_line"; cases.append(d)
        d = good_decl(); d["revision_id"] = "REV-9999"; cases.append(d)
        d = good_decl(); d["extra"] = 1; cases.append(d)
        d = good_decl(); d["value"] = None; cases.append(d)
        for bad in cases:
            with self.subTest(bad=bad):
                with self.assertRaises(ds.Refusal):
                    ds.build_downstream(record(), PID, AID, BASE, REV, declarations=[bad])

    def test_impossible_date_refused(self):
        d = good_decl(); d["provenance"]["date"] = "2026-13-45"
        with self.assertRaises(ds.Refusal) as c:
            ds.build_downstream(record(), PID, AID, BASE, REV, declarations=[d])
        self.assertEqual(c.exception.reason_code, "DECLARATION_REFUSED")

    def test_unhashable_revision_id_refused_as_refusal(self):
        d = good_decl(); d["revision_id"] = ["REV-0001"]
        with self.assertRaises(ds.Refusal) as c:
            ds.build_downstream(record(), PID, AID, BASE, REV, declarations=[d])
        self.assertEqual(c.exception.reason_code, "DECLARATION_REFUSED")

    def test_non_integer_counts_refused(self):
        for bad_val in (1.0, "1", True):
            bad = record()
            bad["result"]["counts"]["modified"] = bad_val
            with self.subTest(v=bad_val):
                with self.assertRaises(ds.Refusal) as c:
                    ds.build_downstream(bad, PID, AID, BASE, REV)
                self.assertEqual(c.exception.reason_code, "STORED_RESULT_INCONSISTENT")

    def test_empty_value_refused(self):
        for empty in ([], {}, "", None):
            d = good_decl(); d["value"] = empty
            with self.subTest(v=empty):
                with self.assertRaises(ds.Refusal):
                    ds.build_downstream(record(), PID, AID, BASE, REV, declarations=[d])

    def test_duplicate_declaration_ids_refused(self):
        with self.assertRaises(ds.Refusal):
            ds.build_downstream(record(), PID, AID, BASE, REV, declarations=[good_decl(), good_decl()])

    def test_empty_declaration_list_refused(self):
        with self.assertRaises(ds.Refusal):
            ds.build_downstream(record(), PID, AID, BASE, REV, declarations=[])

    def test_schedule_cost_unavailable_with_no_bindings(self):
        out = ds.build_downstream(record(), PID, AID, BASE, REV)
        self.assertEqual(out["computed_scheduling_and_cost_results"]["status"], "UNAVAILABLE")

    def test_no_output_on_mismatch(self):
        bad = record()
        bad["revised"]["file_sha256"] = "d" * 64
        with self.assertRaises(ds.Refusal) as c:
            ds.build_downstream(bad, PID, AID, BASE, REV)
        self.assertEqual(c.exception.reason_code, "REVISION_MISMATCH")

    def test_wrong_assessment_refused(self):
        with self.assertRaises(ds.Refusal):
            ds.build_downstream(record(), PID, "CMP-" + "f" * 32, BASE, REV)

    def test_not_completed_refused(self):
        bad = record()
        bad["execution"]["status"] = "RUNNING"
        with self.assertRaises(ds.Refusal):
            ds.build_downstream(bad, PID, AID, BASE, REV)

    def test_inconsistent_counts_refused(self):
        bad = record()
        bad["result"]["counts"]["modified"] = 5
        with self.assertRaises(ds.Refusal) as c:
            ds.build_downstream(bad, PID, AID, BASE, REV)
        self.assertEqual(c.exception.reason_code, "STORED_RESULT_INCONSISTENT")

    def test_duplicate_gid_refused(self):
        bad = record()
        bad["result"]["rows"][1]["global_id"] = "G1"
        with self.assertRaises(ds.Refusal):
            ds.build_downstream(bad, PID, AID, BASE, REV)

    def test_response_repeats_stored_eligibility(self):
        out = ds.build_downstream(record(), PID, AID, BASE, REV)
        self.assertEqual(out["eligibility"], {"scope": "hypothetical_fixture_only", "real_project_eligible": False})

    def test_missing_eligibility_refused(self):
        bad = record()
        del bad["eligibility"]
        with self.assertRaises(ds.Refusal) as c:
            ds.build_downstream(bad, PID, AID, BASE, REV)
        self.assertEqual(c.exception.reason_code, "ELIGIBILITY_NOT_EXPECTED")

    def test_wrong_scope_or_real_eligibility_refused(self):
        for key, val in (("scope", "real_project"), ("real_project_eligible", True)):
            bad = record()
            bad["eligibility"][key] = val
            with self.assertRaises(ds.Refusal):
                ds.build_downstream(bad, PID, AID, BASE, REV)

    def test_unvalidated_bindings_refused(self):
        for kw in ({"graph_binding": [{"g": 1}]}, {"timed_engine": [{"t": 1}]}):
            with self.assertRaises(ds.Refusal) as c:
                ds.build_downstream(record(), PID, AID, BASE, REV, **kw)
            self.assertEqual(c.exception.reason_code, "UNVALIDATED_BINDING_NOT_ACCEPTED")

    def test_input_not_mutated(self):
        rec = record()
        before = copy.deepcopy(rec)
        ds.build_downstream(rec, PID, AID, BASE, REV)
        self.assertEqual(rec, before)


if __name__ == "__main__":
    unittest.main()
