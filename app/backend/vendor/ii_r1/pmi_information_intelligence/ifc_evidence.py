"""Read-only IFC evidence for the changed elements: material associations, quantities/properties, spatial containment and
explicit IFC relationships. Only what the IFC states is returned; anything absent is reported as NOT PRESENT IN IFC and
anything that cannot be read as EXTRACTION UNAVAILABLE. Nothing is inferred (no contact, adjacency or support relationships)."""
from __future__ import annotations

NOT_PRESENT = "NOT PRESENT IN IFC"
UNAVAILABLE = "EXTRACTION UNAVAILABLE"


def _spatial(el, util):
    chain, cur, seen = [], util.get_container(el), set()
    while cur is not None and cur.id() not in seen:
        seen.add(cur.id())
        chain.append({"ifc_type": cur.is_a(), "name": getattr(cur, "Name", None), "global_id": getattr(cur, "GlobalId", None)})
        parent = util.get_aggregate(cur) if hasattr(util, "get_aggregate") else None
        cur = parent
    return chain


def _quantities_properties(el, util):
    q, p = {}, {}
    for name, props in util.get_psets(el).items():
        clean = {k: v for k, v in props.items() if k != "id"}
        (q if name.startswith("Qto_") or "Quantit" in name or name.startswith("BaseQuantities") else p)[name] = clean
    return q, p


def extract(ifc_path, global_ids) -> dict:
    """{global_id: evidence} for one IFC file. Never raises: returns {"_error": ...} markers instead."""
    try:
        import ifcopenshell
        import ifcopenshell.util.element as util
        model = ifcopenshell.open(str(ifc_path))
    except Exception as exc:  # noqa: BLE001
        return {g: {"status": UNAVAILABLE, "reason": f"{type(exc).__name__}: {exc}"} for g in global_ids}
    out = {}
    for g in global_ids:
        try:
            el = model.by_guid(g)
        except Exception:  # noqa: BLE001
            out[g] = {"status": NOT_PRESENT, "reason": "GlobalId not found in this IFC revision"}
            continue
        try:
            q, p = _quantities_properties(el, util)
            mats = sorted({m.Name for m in util.get_materials(el) if getattr(m, "Name", None)})
            spatial = _spatial(el, util)
            rel = []
            for r in getattr(el, "ConnectedTo", None) or []:
                other = getattr(r, "RelatedElement", None)
                if other is not None:
                    rel.append({"kind": "IfcRelConnectsElements (explicit, as authored)", "global_id": other.GlobalId})
            out[g] = {"status": "EXTRACTED", "ifc_type": el.is_a(),
                      "materials": mats if mats else NOT_PRESENT,
                      "quantities": q if q else NOT_PRESENT,
                      "properties": p if p else NOT_PRESENT,
                      "spatial_containment": spatial if spatial else NOT_PRESENT,
                      "explicit_connections": rel if rel else NOT_PRESENT}
        except Exception as exc:  # noqa: BLE001
            out[g] = {"status": UNAVAILABLE, "reason": f"{type(exc).__name__}: {exc}"}
    return out
