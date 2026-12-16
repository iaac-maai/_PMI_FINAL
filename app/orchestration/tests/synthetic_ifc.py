"""SYNTHETIC IFC4 pair + comparison output + activity record for the real R1 integration tests. Not a project model."""
import csv, hashlib, json, os, uuid
import ifcopenshell, ifcopenshell.api, ifcopenshell.guid

def gid(tag):
    return ifcopenshell.guid.compress(uuid.uuid5(uuid.NAMESPACE_DNS, "synthetic-pmi-" + tag).hex)

GIDS = {k: gid(k) for k in ("COL-1", "BEM-1", "SLB-1", "WAL-1", "COL-2")}
CLASSES = {"COL-1": "IfcColumn", "BEM-1": "IfcBeam", "SLB-1": "IfcSlab", "WAL-1": "IfcWall", "COL-2": "IfcColumn"}


def _build(path, names):
    f = ifcopenshell.api.run("project.create_file", version="IFC4")
    proj = ifcopenshell.api.run("root.create_entity", f, ifc_class="IfcProject", name="SYNTHETIC")
    ifcopenshell.api.run("unit.assign_unit", f)
    site = ifcopenshell.api.run("root.create_entity", f, ifc_class="IfcSite", name="S")
    bld = ifcopenshell.api.run("root.create_entity", f, ifc_class="IfcBuilding", name="B")
    sto = ifcopenshell.api.run("root.create_entity", f, ifc_class="IfcBuildingStorey", name="L1")
    ifcopenshell.api.run("aggregate.assign_object", f, products=[site], relating_object=proj)
    ifcopenshell.api.run("aggregate.assign_object", f, products=[bld], relating_object=site)
    ifcopenshell.api.run("aggregate.assign_object", f, products=[sto], relating_object=bld)
    for tag, name in names.items():
        e = ifcopenshell.api.run("root.create_entity", f, ifc_class=CLASSES[tag], name=name)
        e.GlobalId = GIDS[tag]
        ifcopenshell.api.run("spatial.assign_container", f, products=[e], relating_structure=sto)
    f.write(str(path))
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def make_case(d):
    d = str(d); os.makedirs(d, exist_ok=True)
    base = {"COL-1": "Col 1", "BEM-1": "Beam 1", "SLB-1": "Slab 1", "WAL-1": "Wall 1"}
    rev = {"COL-1": "Col 1", "BEM-1": "Beam 1 (revised)", "SLB-1": "Slab 1", "WAL-1": "Wall 1 (revised)", "COL-2": "Col 2"}
    bsha = _build(os.path.join(d, "baseline.ifc"), base); rsha = _build(os.path.join(d, "revised.ifc"), rev)
    ch = [{"global_id": GIDS["BEM-1"], "ifc_type": "IfcBeam", "status": "MODIFIED", "change_types": ["geometry"], "summary": "SYNTHETIC modification",
           "element": "Beam 1", "old_name": "Beam 1", "new_name": "Beam 1 (revised)", "geometry_changed": True, "details": {}},
          {"global_id": GIDS["COL-2"], "ifc_type": "IfcColumn", "status": "ADDED", "change_types": ["attribute"], "summary": "SYNTHETIC addition",
           "element": "Col 2", "old_name": None, "new_name": "Col 2", "geometry_changed": False, "details": {}},
          {"global_id": GIDS["WAL-1"], "ifc_type": "IfcWall", "status": "MODIFIED", "change_types": ["attribute"], "summary": "SYNTHETIC modification (unsupported class)",
           "element": "Wall 1", "old_name": "Wall 1", "new_name": "Wall 1 (revised)", "geometry_changed": False, "details": {}}]
    json.dump({"original_model": "baseline.ifc", "revised_model": "revised.ifc", "original_sha256": bsha, "revised_sha256": rsha,
               "method": "SYNTHETIC test comparison output (not a comparison engine run)", "generated": "SYNTHETIC", "changes": ch},
              open(os.path.join(d, "changes.json"), "w"), indent=1)
    with open(os.path.join(d, "activities.csv"), "w", newline="") as fh:
        w = csv.writer(fh); w.writerow(["id", "activity", "predecessors", "quantity_types"])
        w.writerow(["A", "Synthetic foundations", "", "IfcFooting"]); w.writerow(["B", "Synthetic beams", "A", "IfcBeam"])
        w.writerow(["C", "Synthetic columns", "A", "IfcColumn"]); w.writerow(["D", "Synthetic slab", "B;C", "IfcSlab"])
    json.dump([{"global_id": GIDS["BEM-1"], "activity_id": "B", "provenance": "SYNTHETIC explicit element-activity record"}],
              open(os.path.join(d, "explicit_map.json"), "w"))
    return {"baseline_ifc": os.path.join(d, "baseline.ifc"), "revised_ifc": os.path.join(d, "revised.ifc"),
            "changes_path": os.path.join(d, "changes.json"), "activity_record": os.path.join(d, "activities.csv"),
            "explicit_map": os.path.join(d, "explicit_map.json")}
