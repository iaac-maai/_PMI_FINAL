"""Isolated native IFC4 worker with the established IFC2X3 worker contract."""

import argparse
from collections import Counter
from hashlib import sha256
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import time


ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "outputs/dec03_ifc_upload_demo"))

import compare_ifc as established
from ifcopenshell.util import element

from pmi_core.validation.bim import validate_identity


InputError = established.InputError
MAX_FILE = established.MAX_FILE
SCHEMAS = {"IFC2X3", "IFC4"}
PROVENANCE_FIELDS = {
    "PMI_Speckle_Source": {"SpeckleVersionId", "SpeckleSourceFile", "SpeckleSourceSha256"},
    "PMI_Source": {"SpeckleVersionId"},
    "PMI_Computational_Geometry": {"SourcePrototypeFile", "SourcePrototypeSHA256", "SourceSpeckleVersionId"},
}
S4_PINS = {
    "V1": "f142bef80476113fe75dba329df280b086e3d627e174397c38ac27fed7691109",
    "V2": "bb97ad7012741bce0fb72627d82c0a6c989e6ae0a5c3831276b2d0da08319cbc",
}


def detect_schema(data, name):
    if not name.lower().endswith(".ifc") or not data or len(data) > MAX_FILE:
        raise InputError("Choose a nonempty .ifc STEP file up to 12 MiB.")
    if not data.lstrip().startswith(b"ISO-10303-21;") or not data.rstrip().endswith(b"END-ISO-10303-21;"):
        raise InputError("Malformed IFC STEP envelope.")
    declaration = established.SCHEMA.search(data.split(b"ENDSEC;", 1)[0])
    schema = declaration.group(1).decode("ascii", "replace").upper() if declaration else ""
    if schema not in SCHEMAS:
        raise InputError("This worker accepts IFC2X3 or IFC4 STEP files.")
    return schema


def parse_ifc4(data, name):
    start = time.perf_counter()
    if detect_schema(data, name) != "IFC4":
        raise InputError("Expected IFC4.")
    try:
        native = established.ifc.ifcopenshell_wrapper.logger
        logger = native()
        logger.verbosity(native.LOG_WARNING)
        logger.output_format(native.FMT_INMEMORY)
        with TemporaryDirectory(prefix="pmi-native-ifc-") as directory:
            snapshot = Path(directory) / "snapshot.ifc"
            snapshot.write_bytes(data)
            model = established.ifc.open(snapshot, format=".ifc", logger=logger)
        entities = model.by_type("IfcElement")
    except (RuntimeError, ValueError, TypeError) as exc:
        raise InputError(f"IFC parser could not read {name}.") from exc
    diagnostics = [{"severity": item.severity_string, "message": item.message[:300]} for item in logger]
    if model.schema_identifier != "IFC4" or not 1 <= len(entities) <= established.MAX_ELEMENTS:
        raise InputError("Expected IFC4 with one to 1,200 IfcElement occurrences.")
    if any(row["severity"].upper() == "ERROR" or "Overwriting instance" in row["message"] for row in diagnostics):
        raise InputError("IFC parser reported invalid or duplicate STEP records.")
    issues = validate_identity(model)
    if issues:
        raise InputError("Invalid IFC identity: " + ", ".join(sorted({item.code for item in issues})))
    project, = model.by_type("IfcProject")
    metadata = {"name": name, "bytes": len(data), "schema": model.schema_identifier,
                "sha256": sha256(data).hexdigest(), "parse_seconds": established.seconds(start),
                "ifc_project_global_id": project.GlobalId,
                "classes": dict(sorted(Counter(row.is_a() for row in entities).items())),
                "parser_diagnostics": diagnostics}
    return model, entities, metadata


def material_leaf(material):
    return {"name": material.Name, "category": material.Category, "description": material.Description}


def inspect_ifc4(parsed):
    model, entities, report = parsed
    objects = established.inspect_model(model, entities, report)
    for row in entities:
        result = objects[row.GlobalId]
        values = result["values"]
        metadata = {}
        for pset_name, fields in PROVENANCE_FIELDS.items():
            pset = values["properties"].get(pset_name, {})
            if isinstance(pset, dict):
                moved = {field: pset.pop(field) for field in sorted(fields & pset.keys())}
                if moved:
                    metadata[pset_name] = moved
                if not pset:
                    values["properties"].pop(pset_name, None)
        if metadata:
            values["metadata"] = {"export_metadata": values["metadata"], **metadata}
        try:
            association = element.get_material(row)
            if association is not None:
                members = element.get_materials(row)
                values["material"]["constituent_materials"] = sorted(
                    (material_leaf(item) for item in members), key=established.serial
                )
                if association.is_a() not in ("IfcMaterial", "IfcMaterialList", "IfcMaterialLayerSet",
                                               "IfcMaterialLayerSetUsage", "IfcMaterialLayer"):
                    result.setdefault("partial_diagnostics", {})["material_structure"] = (
                        f"{association.is_a()} evidence covers association type and constituent materials. "
                        "Set/profile details are unresolved."
                    )
        except (RuntimeError, TypeError, ValueError, AttributeError) as exc:
            result["channel_errors"]["material"] = str(exc)
    return objects


def row_for(gid, before, after, same):
    observed = after or before
    sides = {"original": before, "revised": after}
    incomplete = {side: {"geometry": row["geometry_error"], **row["channel_errors"]}
                  for side, row in sides.items() if row and (row["geometry_error"] or row["channel_errors"])}
    diagnostics = {side: {**incomplete.get(side, {}), **row.get("partial_diagnostics", {})}
                   for side, row in sides.items()
                   if row and (side in incomplete or row.get("partial_diagnostics"))}
    changes = {}
    if before and after and not same:
        for channel, values in before["values"].items():
            invalid = any(item.get(channel) or
                          (channel == "representation_evidence" and item["geometry"])
                          for item in incomplete.values())
            if not invalid:
                changes[channel] = established.diff(values, after["values"][channel], channel)
        changes["class"] = established.diff(before["class"], after["class"], "class")
        changes = {key: value for key, value in changes.items() if value}
    if not before or not after:
        category = "added" if after else "removed"
    elif changes.keys() - {"metadata"}:
        category = "modified"
    elif diagnostics:
        category = "unresolved"
    elif changes:
        category = "metadata_only"
    else:
        category = "unchanged"
    return {"global_id": gid, "ifc_class": observed["class"], "category": category,
            "original_name": before["name"] if before else None,
            "revised_name": after["name"] if after else None,
            "original_values": before["values"] if before else None,
            "revised_values": after["values"] if after else None,
            "changes": changes, "diagnostics": diagnostics,
            "confidence": "partial comparison" if diagnostics else
                          "byte-identical inputs" if same else "observed IFC and triangulated-body evidence",
            "potential_reviews": established.impact(observed["class"], category in ("modified", "added", "removed"))}


def compare(original_data, revised_data, original_name, revised_name):
    """Return the REV3 shape, with native IFC4 or unchanged IFC2X3 routing."""
    start = time.perf_counter()
    schema = detect_schema(original_data, original_name)
    if schema != detect_schema(revised_data, revised_name):
        raise InputError("Choose two IFC files with the same supported schema.")
    if schema == "IFC2X3":
        return established.compare(original_data, revised_data, original_name, revised_name)

    original = parse_ifc4(original_data, original_name)
    revised = parse_ifc4(revised_data, revised_name)
    old_meta, new_meta = original[2], revised[2]
    same_project = old_meta["ifc_project_global_id"] == new_meta["ifc_project_global_id"]
    registered_pair = {old_meta["sha256"], new_meta["sha256"]} == set(S4_PINS.values())
    if not same_project and not registered_pair:
        raise InputError("IFC4 files have different IfcProject GlobalIds. Revision association is unresolved.")
    old = inspect_ifc4(original)
    same = original_data == revised_data
    if same:
        new = old
        new_meta.update(elements=old_meta["elements"], geometry_failures=old_meta["geometry_failures"],
                        triangles=old_meta["triangles"], geometry_seconds=0, reused_identical_geometry=True)
    else:
        new = inspect_ifc4(revised)
    comparing = time.perf_counter()
    rows = [row_for(gid, old.get(gid), new.get(gid), same) for gid in sorted(old.keys() | new.keys())]
    return {
        "scope": "hypothetical_fixture_only", "real_project_eligible": False, "gate": established.GATE,
        "analysis_scope": "Native IFC4 architectural comparison only", "original": old_meta,
        "revised": new_meta, "identical_bytes": same,
        "revision_association": "registered_s4_byte_pair" if registered_pair else "shared_ifc_project_global_id",
        "counts": dict(Counter(row["category"] for row in rows)),
        "channel_counts": dict(Counter(key for row in rows for key in row["changes"])),
        "rows": rows,
        "times_measured": True,
        "timings": {"comparison_seconds": established.seconds(comparing), "worker_seconds": established.seconds(start)},
        "evidence_sources": {
            "geometry": "IfcOpenShell native IFC4 tessellation with openings; metres",
            "placement": "IFC composed local placements", "properties": "IFC property sets",
            "material": "IFC material associations and constituent material declarations",
            "authored_quantities": "Authored IFC quantity sets; separate from calculated body evidence",
            "representation_evidence": "Traversed extrusion/profile parameters before mapped transforms",
            "metadata": "Known export and version provenance fields, not technical property differences"},
        "limitations": [
            "Mesh equality compares sorted triangles at eight decimal places in metres. Equivalent re-tessellation may differ.",
            "Computed extents and closed-mesh volume are approximate. Uploaded authored quantities are not qualified engineering input.",
            "Body differences may reflect a changed computational overlap allocation. This worker does not infer design intent.",
            "IFC4 complex material association details remain explicitly partial.",
            "Geometry or property failures stay attached to their GlobalId.",
        ],
        "meshes": {side: {key: value["mesh"] for key, value in records.items() if value["mesh"]}
                   for side, records in (("original", old), ("revised", new))},
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("revised", type=Path)
    parser.add_argument("--names", nargs=2)
    args = parser.parse_args(argv)
    files = (args.original, args.revised)
    try:
        if any(path.stat().st_size > MAX_FILE for path in files):
            raise InputError("Choose IFC files up to 12 MiB.")
        report = compare(*(path.read_bytes() for path in files), *(args.names or [p.name for p in files]))
    except (InputError, OSError) as exc:
        print(established.serial({"error": str(exc)}))
        return 2
    print(established.serial(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
