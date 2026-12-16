"""Reads storey, class and authored NetVolume of every contained element from one IFC file. Read-only; nothing is estimated.
usage: python -I -B ifc_storeys.py FILE.ifc
stdout: one JSON line {"sha256", "storeys": [{"name", "elevation"}], "elements": {GlobalId: {"ifc_class", "storey", "net_volume_m3"}}}"""
import hashlib
import json
import sys

import ifcopenshell

path = sys.argv[1]
with open(path, "rb") as fh:
    digest = hashlib.sha256(fh.read()).hexdigest()
model = ifcopenshell.open(path)
storeys = [{"name": s.Name, "elevation": s.Elevation} for s in model.by_type("IfcBuildingStorey")]
volumes = {}
for rel in model.by_type("IfcRelDefinesByProperties"):
    qto = rel.RelatingPropertyDefinition
    if not qto.is_a("IfcElementQuantity"):
        continue
    for q in qto.Quantities:
        if q.is_a("IfcQuantityVolume") and q.Name == "NetVolume":
            for e in rel.RelatedObjects:
                volumes.setdefault(e.GlobalId, []).append(q.VolumeValue)
elements = {}
for rel in model.by_type("IfcRelContainedInSpatialStructure"):
    place = rel.RelatingStructure
    for e in rel.RelatedElements:
        v = volumes.get(e.GlobalId, [])
        elements[e.GlobalId] = {"ifc_class": e.is_a(), "storey": place.Name if place.is_a("IfcBuildingStorey") else None,
                                "net_volume_m3": v[0] if len(v) == 1 else None}
# Parts of a contained element (a flight of a stair) take the storey of the whole. Elements without any storey stay in the list, unplaced.
def part(e):
    up = next((r.RelatingObject for r in getattr(e, "Decomposes", None) or [] if r.is_a("IfcRelAggregates")), None)
    return None if up is None else elements[up.GlobalId]["storey"] if up.GlobalId in elements else part(up)


for e in model.by_type("IfcElement"):
    if e.GlobalId not in elements and not e.is_a("IfcFeatureElement"):
        v = volumes.get(e.GlobalId, [])
        elements[e.GlobalId] = {"ifc_class": e.is_a(), "storey": part(e), "net_volume_m3": v[0] if len(v) == 1 else None}
sys.stdout.write(json.dumps({"sha256": digest, "storeys": storeys, "elements": elements}) + "\n")
