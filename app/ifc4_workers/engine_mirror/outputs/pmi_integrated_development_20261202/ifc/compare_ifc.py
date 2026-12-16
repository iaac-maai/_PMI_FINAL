"""Local IFC2X3 architectural comparison. No planning integration."""

import argparse
from collections import Counter
from hashlib import sha256
import json
import math
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import time

import ifcopenshell as ifc
import ifcopenshell.geom
from ifcopenshell.util import element, placement, shape, unit


MAX_FILE = 12 * 1024 * 1024
MAX_ELEMENTS = 1200
MAX_TRIANGLES = 220000
SCHEMA = re.compile(rb"FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'", re.I)
ID = re.compile(r"[0-3][0-9A-Za-z_$]{21}\Z")
IDENTITY = ("Name", "Description", "ObjectType", "Tag")
GATE = "Architectural comparison available — engineering qualification required before construction scheduling."


class InputError(ValueError):
    pass


def seconds(start):
    return round(time.perf_counter() - start, 4)


def normalize(value):
    if isinstance(value, ifc.entity_instance):
        return value.wrappedValue if not value.id() else {"entity": value.is_a(), "name": getattr(value, "Name", None)}
    if isinstance(value, dict):
        return {k: normalize(v) for k, v in value.items() if k != "id"}
    if isinstance(value, (tuple, list)):
        return [normalize(v) for v in value]
    return value


def material_record(value, scale):
    if value is None:
        return None
    result = {"entity": value.is_a()}
    for key in ("Name", "LayerSetName", "LayerSetDirection", "DirectionSense", "LayerThickness",
                "OffsetFromReferenceLine", "IsVentilated"):
        field = getattr(value, key, None)
        if field is not None:
            result[key] = round(field * scale, 9) if key in ("LayerThickness", "OffsetFromReferenceLine") else field
    for key in ("Material", "ForLayerSet"):
        child = getattr(value, key, None)
        if child is not None:
            result[key] = material_record(child, scale)
    for key in ("MaterialLayers", "Materials"):
        children = getattr(value, key, None)
        if children:
            rows = [material_record(child, scale) for child in children]
            result[key] = rows if key == "MaterialLayers" else sorted(rows, key=serial)
    return result


def serial(value):
    return json.dumps(value, ensure_ascii=True, sort_keys=True, separators=(",", ":"), allow_nan=False)


def parse_model(data, name):
    start = time.perf_counter()
    if not name.lower().endswith(".ifc") or not data or len(data) > MAX_FILE:
        raise InputError("Choose a nonempty .ifc STEP file up to 12 MiB.")
    if not data.lstrip().startswith(b"ISO-10303-21;") or not data.rstrip().endswith(b"END-ISO-10303-21;"):
        raise InputError("Malformed IFC STEP envelope.")
    header = data.split(b"ENDSEC;", 1)[0]
    declaration = SCHEMA.search(header)
    if not declaration:
        raise InputError("Missing or malformed FILE_SCHEMA declaration.")
    if declaration.group(1).upper() != b"IFC2X3":
        raise InputError("Unsupported schema. This workspace accepts IFC2X3.")
    try:
        parser_type = ifc.ifcopenshell_wrapper.logger
        logger = parser_type()
        logger.verbosity(parser_type.LOG_WARNING)
        logger.output_format(parser_type.FMT_INMEMORY)
        with TemporaryDirectory(prefix="pmi-ifc-parser-") as directory:
            snapshot = Path(directory) / "snapshot.ifc"
            snapshot.write_bytes(data)
            model = ifc.open(snapshot, format=".ifc", logger=logger)
        entities = model.by_type("IfcElement")
        roots = model.by_type("IfcRoot")
    except (RuntimeError, ValueError, TypeError) as exc:
        raise InputError(f"IFC parser could not read {name}.") from exc
    diagnostics = [{"severity": item.severity_string, "message": item.message[:300]} for item in logger]
    if model.schema_identifier != "IFC2X3" or len(model.by_type("IfcProject")) != 1 or not entities:
        raise InputError("Expected IFC2X3 with one IfcProject and at least one IfcElement.")
    if any(row["severity"].lower() == "error" or "Overwriting instance" in row["message"] for row in diagnostics):
        raise InputError("IFC parser reported invalid or duplicate STEP records.")
    valid = [row.GlobalId for row in roots]
    if len(set(valid)) != len(valid):
        raise InputError("Duplicate IFC GlobalIds. Comparison requires unique identities.")
    if len(entities) > MAX_ELEMENTS or any(not ID.fullmatch(row.GlobalId or "") for row in entities):
        raise InputError("Element count exceeds the limit or an element has an invalid GlobalId.")
    return model, entities, {"name": name, "bytes": len(data), "schema": model.schema_identifier,
                             "sha256": sha256(data).hexdigest(), "parse_seconds": seconds(start),
                             "classes": dict(sorted(Counter(row.is_a() for row in entities).items())),
                             "parser_diagnostics": diagnostics}


def tuple_chunks(items, size):
    return list(zip(*(items[i::size] for i in range(size)), strict=True))


def rounded(value):
    return round(float(value), 8) or 0


def body_data(mesh):
    verts = tuple_chunks(mesh.geometry.verts, 3)
    faces = tuple_chunks(mesh.geometry.faces, 3)
    if not verts or not faces or not all(math.isfinite(coord) for point in verts for coord in point):
        raise ValueError("No finite triangulated body.")
    points = [tuple(map(rounded, p)) for p in verts]
    triangles = sorted(tuple(sorted(points[i] for i in tri)) for tri in faces)
    signature = sha256(serial(triangles).encode()).hexdigest()
    edges = Counter(tuple(sorted((points[a], points[b]))) for a, b, c in faces for a, b in ((a, b), (b, c), (c, a)))
    volume = rounded(shape.get_volume(mesh.geometry)) if all(n == 2 for n in edges.values()) else None
    dims = {"body_axis_" + axis + "_m": rounded(max(p[i] for p in points) - min(p[i] for p in points))
            for i, axis in enumerate("xyz")}
    dims["mesh_volume_m3"] = volume
    matrix = shape.get_shape_matrix(mesh)
    world = [[rounded(sum(matrix[i, j] * p[j] for j in range(3)) + matrix[i, 3]) for i in range(3)] for p in verts]
    return signature, dims, {"vertices": world, "faces": faces}


def profiles(model, row, scale):
    rep = row.Representation
    solids = [] if rep is None else [x for x in model.traverse(rep) if x.is_a("IfcExtrudedAreaSolid")]
    return sorted([{"depth_m": rounded(solid.Depth * scale), "profile": solid.SweptArea.is_a(),
                    **{key + "_m": rounded(getattr(solid.SweptArea, key) * scale)
                       for key in ("XDim", "YDim", "Radius") if getattr(solid.SweptArea, key, None) is not None}}
                   for solid in solids], key=serial)


def inspect_model(model, entities, metadata):
    scale = unit.calculate_unit_scale(model)
    if not math.isfinite(scale) or scale <= 0:
        raise InputError("Invalid IFC length unit.")
    settings = ifc.geom.settings()
    settings.set("use-world-coords", False)
    settings.set("weld-vertices", True)
    objects = {}
    triangles = 0
    geometry_seconds = 0
    for row in entities:
        start = time.perf_counter()
        mesh = None
        error = None
        signature, computed = None, {}
        try:
            if not row.Representation:
                raise ValueError("No IFC representation.")
            mesh_shape = ifc.geom.create_shape(settings, row)
            signature, computed, mesh = body_data(mesh_shape)
        except (RuntimeError, AttributeError, IndexError, ValueError) as exc:
            error = str(exc)[:240] or "IfcOpenShell tessellation failed."
        geometry_seconds += time.perf_counter() - start
        if mesh:
            triangles += len(mesh["faces"])
            if triangles > MAX_TRIANGLES:
                raise InputError("Model exceeds the browser mesh triangle limit.")
        values = {key: {} for key in ("attributes", "properties", "authored_quantities", "material",
                                       "placement", "geometry", "representation_evidence", "metadata")}
        channel_errors = {}
        values["attributes"] = {key: getattr(row, key, None) for key in IDENTITY}
        try:
            prop = normalize(element.get_psets(row, psets_only=True))
            values["metadata"] = prop.pop("Pset_ExportMetadata", {})
            values["properties"] = prop
        except (RuntimeError, TypeError, ValueError, AttributeError) as exc:
            channel_errors["properties"] = str(exc)
        try:
            values["authored_quantities"] = normalize(element.get_psets(row, qtos_only=True))
            for key in ("OverallWidth", "OverallHeight"):
                field = getattr(row, key, None)
                if field is not None:
                    values["authored_quantities"][key + "_m"] = rounded(field * scale)
        except (RuntimeError, TypeError, ValueError, AttributeError) as exc:
            channel_errors["authored_quantities"] = str(exc)
        try:
            values["material"] = material_record(element.get_material(row), scale)
        except (RuntimeError, TypeError, ValueError, AttributeError) as exc:
            channel_errors["material"] = str(exc)
        try:
            pos = row.ObjectPlacement
            if pos is not None:
                if not pos.is_a("IfcLocalPlacement"):
                    raise ValueError(f"Unsupported placement {pos.is_a()}.")
                matrix = placement.get_local_placement(pos)
                values["placement"] = [[rounded(val * scale if i < 3 and j == 3 else val)
                                         for j, val in enumerate(line)] for i, line in enumerate(matrix)]
        except (RuntimeError, TypeError, ValueError, AttributeError, RecursionError) as exc:
            channel_errors["placement"] = str(exc)
        try:
            values["representation_evidence"] = profiles(model, row, scale)
        except (RuntimeError, TypeError, ValueError, AttributeError) as exc:
            channel_errors["representation_evidence"] = str(exc)
        values["geometry"] = {"mesh_digest": signature, **computed}
        objects[row.GlobalId] = {"class": row.is_a(), "name": row.Name, "values": values,
                                "mesh": mesh, "geometry_error": error, "channel_errors": channel_errors}
    metadata.update(geometry_seconds=round(geometry_seconds, 4), triangles=triangles, elements=len(entities),
                    geometry_failures=sum(bool(row["geometry_error"]) for row in objects.values()))
    return objects


def diff(old, new, key=""):
    if isinstance(old, dict) and isinstance(new, dict):
        return [change for child in sorted(old.keys() | new.keys())
                for change in diff(old.get(child), new.get(child), f"{key}.{child}".strip("."))]
    if old == new:
        return []
    result = {"field": key, "original": old, "revised": new}
    if type(old) in (int, float) and type(new) in (int, float):
        result["difference"] = round(new - old, 9)
        if old:
            result["percent"] = round((new - old) / abs(old) * 100, 5)
    return [result]


def impact(ifc_class, changes):
    if not changes:
        return []
    if "Slab" in ifc_class:
        return ["Review concrete, formwork, reinforcement and construction method."]
    if "Footing" in ifc_class:
        return ["Review excavation, concrete and reinforcement."]
    if "Window" in ifc_class:
        return ["Review opening, glazing and installation."]
    if "Door" in ifc_class:
        return ["Review specification, fire performance and procurement."]
    if "Wall" in ifc_class:
        return ["Review materials, thermal and environmental assumptions."]
    return ["Review architectural scope and affected engineering inputs."]


def compare(original_data, revised_data, original_name, revised_name):
    start = time.perf_counter()
    old_m, old_e, old_meta = parse_model(original_data, original_name)
    new_m, new_e, new_meta = parse_model(revised_data, revised_name)
    old = inspect_model(old_m, old_e, old_meta)
    same = original_data == revised_data
    if same:
        new = old
        new_meta.update(elements=old_meta["elements"], geometry_failures=old_meta["geometry_failures"],
                        triangles=old_meta["triangles"], geometry_seconds=0, reused_identical_geometry=True)
    else:
        new = inspect_model(new_m, new_e, new_meta)
    comparing = time.perf_counter()
    rows = []
    for gid in sorted(old.keys() | new.keys()):
        before, after = old.get(gid), new.get(gid)
        observed = after or before
        issues = {side: {"geometry": record["geometry_error"], **record["channel_errors"]}
                  for side, record in zip(("original", "revised"), (before, after), strict=True)
                  if record and (record["geometry_error"] or record["channel_errors"])}
        changes = {}
        if before and after:
            for channel, values in before["values"].items():
                if not same and any((channel in ("geometry", "representation_evidence") and item["geometry"]) or item.get(channel)
                                    for item in issues.values()):
                    continue
                changes[channel] = diff(values, after["values"][channel], channel)
            changes["class"] = diff(before["class"], after["class"], "class")
            changes = {key: val for key, val in changes.items() if val}
        if not before or not after:
            category = "added" if after else "removed"
        elif changes:
            category = "metadata_only" if changes.keys() <= {"metadata"} else "modified"
        elif issues and not same:
            category = "unresolved"
        else:
            category = "unchanged"
        rows.append({"global_id": gid, "ifc_class": observed["class"], "category": category,
                     "original_name": before["name"] if before else None,
                     "revised_name": after["name"] if after else None,
                     "original_values": before["values"] if before else None,
                     "revised_values": after["values"] if after else None,
                     "changes": changes, "diagnostics": issues,
                     "confidence": "byte-identical inputs" if same else "partial comparison" if issues else "observed IFC and triangulated-body evidence",
                     "potential_reviews": impact(observed["class"], changes or category in ("added", "removed"))})
    counts = dict(Counter(row["category"] for row in rows))
    channels = dict(Counter(key for row in rows for key in row["changes"]))
    meshes = {side: {key: val["mesh"] for key, val in model.items() if val["mesh"]}
              for side, model in (("original", old), ("revised", new))}
    return {"scope": "hypothetical_fixture_only", "real_project_eligible": False,
            "analysis_scope": "IFC2X3 architectural comparison only", "gate": GATE, "original": old_meta,
            "revised": new_meta, "identical_bytes": same, "counts": counts, "channel_counts": channels,
            "rows": rows, "timings": {"comparison_seconds": seconds(comparing), "worker_seconds": seconds(start)},
            "evidence_sources": {"geometry": "IfcOpenShell local tessellation with openings; metres",
                                 "placement": "IFC composed local placements",
                                 "properties": "IFC property sets", "material": "IFC material associations",
                                 "authored_quantities": "IFC quantity sets and authored OverallWidth/Height",
                                 "representation_evidence": "Traversed extrusion/profile parameters before mapped transforms"},
            "limitations": ["Mesh equality compares sorted triangles at eight decimal places in metres. Equivalent re-tessellation may differ.",
                            "Computed extents and closed-mesh volume are approximate. Authored quantities are separate.",
                            "Material association coverage is IFC2X3 material, list and layer set usage.",
                            "Geometry or property failures stay attached to their GlobalId."], "meshes": meshes}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("revised", type=Path)
    parser.add_argument("--names", nargs=2)
    args = parser.parse_args()
    try:
        paths = (args.original, args.revised)
        if any(path.stat().st_size > MAX_FILE for path in paths):
            raise InputError("Choose IFC files up to 12 MiB.")
        result = compare(*(path.read_bytes() for path in paths), *(args.names or [p.name for p in paths]))
    except (InputError, OSError) as exc:
        print(serial({"error": str(exc)}))
        return 2
    print(serial(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
