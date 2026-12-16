"""Automatic orchestration: comparison + existing records -> assessment; activity semantics; identity and stale protection."""
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

import ifcopenshell
import ifcopenshell.guid

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import detect_changes  # noqa: E402

from pmi_information_intelligence import orchestrator as o  # noqa: E402
try:  # presentation layer is optional for backend use
    from pmi_information_intelligence.streamlit_panel import rows_for_display  # noqa: E402
except ImportError:
    rows_for_display = None

G = {n: ifcopenshell.guid.new() for n in ("col", "ftg", "wall")}


def write_ifc(path: Path, col_name="C1", with_wall=True, extra=None, volume=1.0):
    import ifcopenshell.api
    f = ifcopenshell.file(schema="IFC4")
    col = f.create_entity("IfcColumn", GlobalId=G["col"], Name=col_name)
    ps = ifcopenshell.api.run("pset.add_pset", f, product=col, name="PSet_Revit_Dimensions")
    ifcopenshell.api.run("pset.edit_pset", f, pset=ps, properties={"Volume": volume})
    f.create_entity("IfcFooting", GlobalId=G["ftg"], Name="F1")
    if with_wall:
        f.create_entity("IfcWall", GlobalId=G["wall"], Name="W1")
    for g, n in (extra or {}).items():
        t, name = n if isinstance(n, tuple) else ("IfcBeam", n)
        f.create_entity(t, GlobalId=g, Name=name)
    f.write(str(path))


def make_project(tmp: Path, label="imported", v1=None, v2=None, with_hashes=True):
    (tmp / "models").mkdir(parents=True, exist_ok=True)
    (tmp / "data").mkdir(exist_ok=True)
    write_ifc(tmp / "models" / "original.ifc", **(v1 or {}))
    write_ifc(tmp / "models" / "revised.ifc", **(v2 or {"col_name": "C1-REV", "volume": 2.0}))
    shutil.copy(REPO / "data" / "baseline_schedule.csv", tmp / "data")
    (tmp / "data" / "models_in_use.json").write_text(json.dumps({"v1": "a.ifc", "v2": "b.ifc", "label": label}))
    doc = detect_changes.compare(tmp / "models" / "original.ifc", tmp / "models" / "revised.ifc")
    if not with_hashes:
        doc.pop("original_sha256"), doc.pop("revised_sha256")
    (tmp / "data" / "changes.json").write_text(json.dumps(doc, default=str))
    return tmp


class Base(unittest.TestCase):
    def setUp(self):
        self._d = tempfile.TemporaryDirectory()
        self.tmp = Path(self._d.name)

    def tearDown(self):
        self._d.cleanup()


class EndToEnd(Base):
    def test_no_manual_json_runs_end_to_end(self):
        env = o.run(make_project(self.tmp))
        self.assertEqual(env["status"], o.OK, env["errors"])
        self.assertEqual(len(env["assessment"]["changed_elements"]), 1)
        self.assertTrue(any(i["riba_stage"] in (3, 4, 5) for i in env["assessment"]["riba_impacts"]))

    def test_registers_absent_not_fabricated(self):
        a = o.run(make_project(self.tmp))["assessment"]
        self.assertEqual(a["affected_milestones"], [])
        self.assertTrue(all(r["approval_status"] == "NOT APPROVED" for r in a["potential_requirements"]))
        self.assertEqual(a["diagnostics"]["time_impact"], "NOT ASSESSED")

    def test_deterministic(self):
        make_project(self.tmp)
        self.assertEqual(o.run(self.tmp)["assessment"]["assessment_identity"], o.run(self.tmp)["assessment"]["assessment_identity"])

    def test_no_changes_valid(self):
        make_project(self.tmp, v2={"col_name": "C1"})
        env = o.run(self.tmp)
        self.assertEqual(env["status"], o.OK, env["errors"])
        self.assertEqual(env["assessment"]["riba_impacts"], [])


class ActivitySemantics(Base):
    def test_type_level_is_potential_never_assigned(self):
        env = o.run(make_project(self.tmp))
        a = env["assessment"]
        assoc = env["activity_associations"]
        self.assertTrue(assoc["potential_type_based"])
        self.assertTrue(all(x["basis"] == o.BASIS_POTENTIAL and "NOT AN ELEMENT-SPECIFIC" in x["status"] for x in assoc["potential_type_based"]))
        self.assertEqual(assoc["explicit"], [])
        self.assertTrue(all(i["activity_id"] is None for i in a["riba_impacts"]))
        self.assertEqual(a["affected_activities"], [])
        self.assertTrue(any(u["kind"] == "REQUIREMENT_ACTIVITY" for u in a["unresolved_mappings"]))

    def test_explicit_record_becomes_assignment(self):
        make_project(self.tmp)
        (self.tmp / "data" / "element_activity_map.json").write_text(json.dumps(
            [{"global_id": G["col"], "activity_id": "A2", "provenance": "site engineer record #1"}]))
        env = o.run(self.tmp)
        self.assertEqual(env["activity_associations"]["explicit"][0]["basis"], o.BASIS_EXPLICIT)
        self.assertEqual({a["activity_id"] for a in env["assessment"]["affected_activities"]}, {"A2"})
        self.assertTrue(any(i["activity_id"] == "A2" for i in env["assessment"]["riba_impacts"]))

    def test_explicit_record_without_provenance_rejected(self):
        make_project(self.tmp)
        (self.tmp / "data" / "element_activity_map.json").write_text(json.dumps([{"global_id": G["col"], "activity_id": "A2"}]))
        env = o.run(self.tmp)
        self.assertEqual(env["activity_associations"]["explicit"], [])
        self.assertTrue(any("rejected" in n for n in env["activity_associations"]["notes"]))

    def test_unmapped_type_is_unresolved(self):
        rail = ifcopenshell.guid.new()
        make_project(self.tmp, v1={"extra": {rail: ("IfcRailing", "R")}}, v2={"col_name": "C1", "extra": {rail: ("IfcRailing", "R-REV")}})
        env = o.run(self.tmp)
        self.assertEqual(env["status"], o.OK, env["errors"])
        self.assertEqual([u["global_id"] for u in env["activity_associations"]["unresolved"]], [rail])
        self.assertEqual(env["activity_associations"]["potential_type_based"], [])

    @unittest.skipIf(rows_for_display is None, "presentation layer not installed")
    def test_panel_rows_label_potential_activity(self):
        env = o.run(make_project(self.tmp))
        rows = rows_for_display(env["assessment"], env["activity_associations"])
        self.assertTrue(all(r["Assigned activity (explicit)"] == "none established" for r in rows["riba"]))
        self.assertTrue(any(r["Potential activity (type-level, not assigned)"] != "none" for r in rows["riba"]))


class Identity(Base):
    def test_stale_on_new_revision(self):
        make_project(self.tmp)
        o.run(self.tmp)
        self.assertEqual(o.load_current(self.tmp)["status"], o.OK)
        write_ifc(self.tmp / "models" / "revised.ifc", col_name="C1-REV2")
        v = o.load_current(self.tmp)
        self.assertEqual(v["status"], o.STALE)
        self.assertNotIn("assessment", v)
        self.assertIn("revised_sha256", v["changed_inputs"])

    def test_stale_on_project_switch(self):
        make_project(self.tmp)
        o.run(self.tmp)
        (self.tmp / "data" / "models_in_use.json").write_text(json.dumps({"label": "other"}))
        self.assertEqual(o.load_current(self.tmp)["status"], o.STALE)

    def test_stale_when_project_record_changes(self):
        make_project(self.tmp)
        o.run(self.tmp)
        p = self.tmp / "data" / "baseline_schedule.csv"
        p.write_text(p.read_text().replace("Foundations", "Foundations (revised)"))
        v = o.load_current(self.tmp)
        self.assertEqual(v["status"], o.STALE)
        self.assertIn("activity_record_sha256", v["changed_inputs"])

    def test_stale_when_explicit_map_added(self):
        make_project(self.tmp)
        o.run(self.tmp)
        (self.tmp / "data" / "element_activity_map.json").write_text("[]")
        self.assertIn("explicit_activity_map_sha256", o.load_current(self.tmp)["changed_inputs"])

    def test_stale_when_engine_changes(self):
        make_project(self.tmp)
        o.run(self.tmp)
        env = json.loads(o._store_path(self.tmp).read_text())
        env["identity"]["engine"]["implementation_sha256"] = "0" * 64
        env["identity"]["fingerprint"] = "tampered"
        o._store_path(self.tmp).write_text(json.dumps(env))
        self.assertEqual(o.load_current(self.tmp)["status"], o.STALE)

    def test_stale_comparison_from_other_pair_rejected(self):
        make_project(self.tmp)
        old = json.loads((self.tmp / "data" / "changes.json").read_text())
        write_ifc(self.tmp / "models" / "revised.ifc", col_name="C1-NEWER")  # a different revised IFC is now loaded
        (self.tmp / "data" / "changes.json").write_text(json.dumps(old))     # comparison of the previous pair remains
        env = o.run(self.tmp)
        self.assertEqual(env["status"], o.FAILED)
        self.assertIn("different revised IFC", " ".join(env["errors"]))
        self.assertIsNone(env["assessment"])

    def test_mismatched_pair_rejected_even_with_fresh_timestamp(self):
        make_project(self.tmp)
        other = make_project(Path(tempfile.mkdtemp()), v2={"col_name": "ZZZ"})
        shutil.copy(other / "data" / "changes.json", self.tmp / "data" / "changes.json")  # newest file, wrong pair
        self.assertEqual(o.run(self.tmp)["status"], o.FAILED)
        shutil.rmtree(other)

    def test_legacy_comparison_without_hashes_is_crosschecked(self):
        env = o.run(make_project(self.tmp, with_hashes=False))
        self.assertEqual(env["status"], o.OK, env["errors"])
        self.assertEqual(env["comparison_binding"]["basis"], "GLOBALID_CROSSCHECK")

    def test_legacy_comparison_of_other_pair_rejected(self):
        make_project(self.tmp, with_hashes=False)
        write_ifc(self.tmp / "models" / "revised.ifc", col_name="C1-REV", extra={ifcopenshell.guid.new(): "NEWBEAM"})
        self.assertEqual(o.run(self.tmp)["status"], o.FAILED)

    def test_missing_baseline_and_invalid_comparison(self):
        make_project(self.tmp)
        (self.tmp / "models" / "original.ifc").unlink()
        self.assertIn("Missing baseline", o.run(self.tmp)["errors"][0])
        make_project(self.tmp)
        (self.tmp / "data" / "changes.json").write_text("{bad")
        self.assertEqual(o.run(self.tmp)["status"], o.FAILED)

    def test_ensure_current_recomputes_after_new_upload(self):
        make_project(self.tmp)
        o.run(self.tmp)
        make_project(self.tmp, v2={"col_name": "C1-REV3"})
        env = o.ensure_current(self.tmp)
        self.assertEqual(env["status"], o.OK)
        self.assertEqual(env["identity"]["revised_sha256"], o.identity(self.tmp)["revised_sha256"])


class ExplicitContext(Base):
    def test_arbitrary_layout_and_missing_project_record(self):
        d = self.tmp
        write_ifc(d / "base_v7.ifc")
        write_ifc(d / "rev_v8.ifc", col_name="C1-REV", volume=2.0)
        doc = detect_changes.compare(d / "base_v7.ifc", d / "rev_v8.ifc")
        (d / "cmp.json").write_text(json.dumps(doc, default=str))
        ctx = o.RevisionContext(project_label="Backend Project 42", baseline_ifc=d / "base_v7.ifc", revised_ifc=d / "rev_v8.ifc",
                                changes_path=d / "cmp.json", store_dir=d / "store", project_id="PRJ-42")
        env = o.run(ctx)  # no activity record supplied: absent, not fabricated
        self.assertEqual(env["status"], o.OK, env["errors"])
        self.assertEqual(env["identity"]["project_id"], "PRJ-42")
        self.assertEqual(env["activity_associations"]["potential_type_based"], [])
        self.assertTrue(all(a is None for a in (i["activity_id"] for i in env["assessment"]["riba_impacts"])))
        self.assertTrue(any("absent" in n for n in env["activity_associations"]["notes"]))
        self.assertEqual(o.load_current(ctx)["status"], o.OK)
        write_ifc(d / "rev_v8.ifc", col_name="OTHER", volume=3.0)
        self.assertEqual(o.assess_active_revision(ctx)["status"], "FAILED")  # stale comparison belongs to the previous revised IFC


class Extraction(Base):
    def test_ifc_evidence_not_fabricated(self):
        env = o.run(make_project(self.tmp))
        row = env["ifc_extraction"]["by_element"][G["col"]]["revised"]
        self.assertEqual(row["status"], "EXTRACTED")
        self.assertEqual(row["materials"], "NOT PRESENT IN IFC")
        self.assertEqual(row["spatial_containment"], "NOT PRESENT IN IFC")
        self.assertEqual(env["ifc_extraction"]["inferred_relationships"], "none")

    def test_real_model_spatial_and_materials_if_available(self):
        src = REPO / "models" / "original.ifc"
        if not src.is_file():
            self.skipTest("models/original.ifc not present")
        from pmi_information_intelligence import ifc_evidence
        m = ifcopenshell.open(str(src))
        els = [e.GlobalId for e in m.by_type("IfcBuildingElement")][:5]
        out = ifc_evidence.extract(src, els)
        self.assertTrue(all(v["status"] == "EXTRACTED" for v in out.values()))
        self.assertTrue(any(isinstance(v["spatial_containment"], list) for v in out.values()))


class BackendInterface(Base):
    def test_backend_import_without_streamlit_and_view_shape(self):
        import subprocess
        code = ("import sys; sys.modules['streamlit']=None; from pmi_information_intelligence import orchestrator as o; "
                "print(callable(o.assess_active_revision))")
        r = subprocess.run([sys.executable, "-c", code], cwd=REPO, capture_output=True, text=True)
        self.assertEqual(r.stdout.strip(), "True", r.stderr)
        make_project(self.tmp)
        v = o.assess_active_revision(self.tmp)
        for k in ("status", "stale", "errors", "project", "revision", "source_evidence", "result", "activity_associations", "unresolved"):
            self.assertIn(k, v)
        self.assertEqual(v["status"], "OK")
        write_ifc(self.tmp / "models" / "revised.ifc", col_name="X")
        self.assertEqual(o.api_view(o.load_current(self.tmp))["stale"], True)


if __name__ == "__main__":
    unittest.main()
