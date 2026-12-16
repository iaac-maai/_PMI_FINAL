"""Reads what the programme needs from one IFC file: class, storey, materials, authored NetVolume and GlobalId of every element. Read-only; nothing is estimated.
usage: python -I -B ifc_readiness.py FILE.ifc
stdout: one JSON line {"sha256", "project", "storeys", "duplicate_global_ids", "elements": [{"global_id", "ifc_class", "name", "storey", "materials", "net_volumes"}]}"""
import hashlib
import json
import sys
from collections import Counter

import ifcopenshell
import ifcopenshell.util.element as util

path = sys.argv[1]
with open(path, "rb") as fh:
    digest = hashlib.sha256(fh.read()).hexdigest()
model = ifcopenshell.open(path)


def volumes(e):
    out = []
    for rel in getattr(e, "IsDefinedBy", None) or []:
        q = getattr(rel, "RelatingPropertyDefinition", None)
        if q is not None and q.is_a("IfcElementQuantity"):
            out += [x.VolumeValue for x in q.Quantities if x.is_a("IfcQuantityVolume") and x.Name == "NetVolume"]
    return out


def storey(e):
    place = util.get_container(e, ifc_class="IfcBuildingStorey")
    return place.Name if place else None


elements = [{"global_id": e.GlobalId, "ifc_class": e.is_a(), "name": e.Name, "storey": storey(e), "net_volumes": volumes(e),
             "materials": [{"name": m.Name, "category": getattr(m, "Category", None)} for m in util.get_materials(e)]}
            for e in model.by_type("IfcElement") if not e.is_a("IfcFeatureElement") and not e.is_a("IfcVirtualElement")]
ids = Counter(r.GlobalId for r in model.by_type("IfcRoot"))
project = model.by_type("IfcProject")
sys.stdout.write(json.dumps({"sha256": digest, "project": project[0].Name if project else None,
                             "storeys": [{"name": s.Name, "elevation": s.Elevation} for s in model.by_type("IfcBuildingStorey")],
                             "duplicate_global_ids": [g for g, n in ids.items() if n > 1], "elements": elements}) + "\n")
