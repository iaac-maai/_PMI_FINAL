"""RC14 quantity resolution for one stored IFC file. Read-only: it opens only the file it is given and writes only to stdout.

usage: python -I -B ifc_quantity_resolver.py FILE.ifc
stdout: one JSON line {"schema", "sha256", "units", "tolerance", "elements": {GlobalId: {...}}}

For every element (features and virtual elements excluded) the volume comes from the first source that is valid:
  1. AUTHORED  - exactly one IfcQuantityVolume "NetVolume" above zero, scaled by the file's volume unit.
  2. GEOMETRY  - one IfcExtrudedAreaSolid body with a supported profile: profile area x depth x the extrusion's component
                 normal to the profile, scaled by the file's length unit. The result must agree with the closed-mesh volume
                 of the same element from the IfcOpenShell geometry kernel. Openings (IfcRelVoidsElement) are deducted only
                 when every opening is itself a supported extrusion and the kernel confirms the volume it removes.
  3. PARAMETRIC - no case is supported yet; reported as not applicable.
  4. DECLARED  - not part of this reader (no declared values exist in the file).
Anything else is UNRESOLVED with the reason. Bounding boxes are never used. Gross volume is never given as net volume.
"""
import hashlib
import json
import math
import sys

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.unit as uu

SCHEMA = "pmi-quantity-resolution/1"
REL, ABS = 0.01, 1e-6  # agreement: 1 % of the value or 1e-6 m3, whichever is larger


class Unsupported(Exception):
    def __init__(self, code, text):
        super().__init__(text)
        self.code, self.text = code, text


def tol(v):
    return max(REL * abs(v), ABS)


# ---------- profiles (areas in model length units squared) ----------
def pts2(seq):
    return [(float(p[0]), float(p[1])) for p in seq]


def curve_points(c):
    if c.is_a("IfcPolyline"):
        p = pts2([x.Coordinates for x in c.Points])
        if len(p) < 4 or math.dist(p[0], p[-1]) > 1e-9:
            raise Unsupported("PROFILE_NOT_CLOSED", "the profile outline is not a closed polyline")
        return p[:-1]
    if c.is_a("IfcIndexedPolyCurve"):
        coords = pts2(c.Points.CoordList)
        if c.Segments:
            idx = []
            for s in c.Segments:
                if not s.is_a("IfcLineIndex"):
                    raise Unsupported("PROFILE_HAS_ARCS", "the profile outline has arc segments")
                seg = list(s.wrappedValue if hasattr(s, "wrappedValue") else s[0])
                idx += seg if not idx else seg[1:]
            p = [coords[i - 1] for i in idx]
        else:
            p = coords
        if len(p) < 4 or math.dist(p[0], p[-1]) > 1e-9:
            raise Unsupported("PROFILE_NOT_CLOSED", "the profile outline is not closed")
        return p[:-1]
    raise Unsupported("PROFILE_CURVE_UNSUPPORTED", "profile outline of type " + c.is_a())


def cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def segments_cross(p1, p2, q1, q2):
    d1, d2, d3, d4 = cross(q1, q2, p1), cross(q1, q2, p2), cross(p1, p2, q1), cross(p1, p2, q2)
    return ((d1 > 1e-12 and d2 < -1e-12) or (d1 < -1e-12 and d2 > 1e-12)) and ((d3 > 1e-12 and d4 < -1e-12) or (d3 < -1e-12 and d4 > 1e-12))


def polygon_area(p):
    n = len(p)
    for i in range(n):
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            if segments_cross(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n]):
                raise Unsupported("PROFILE_SELF_INTERSECTING", "the profile outline crosses itself")
    a = abs(sum(p[i][0] * p[(i + 1) % n][1] - p[(i + 1) % n][0] * p[i][1] for i in range(n))) / 2
    if not a > 0:
        raise Unsupported("INVALID_DIMENSIONS", "the profile outline has no area")
    return a


def positive(*vals):
    if not all(v is not None and math.isfinite(v) and v > 0 for v in vals):
        raise Unsupported("INVALID_DIMENSIONS", "a dimension (profile size, depth or scale) is zero, negative or missing")


def profile_area(p):
    if p.ProfileType != "AREA":
        raise Unsupported("PROFILE_NOT_AREA", "the profile is a curve, not an area")
    t = p.is_a()
    if t == "IfcRectangleProfileDef":
        positive(p.XDim, p.YDim)
        return p.XDim * p.YDim, "rectangle %g x %g" % (p.XDim, p.YDim)
    if t == "IfcRoundedRectangleProfileDef":
        positive(p.XDim, p.YDim)
        r = p.RoundingRadius or 0
        if r < 0 or r > min(p.XDim, p.YDim) / 2:
            raise Unsupported("INVALID_DIMENSIONS", "the rounding radius does not fit the rectangle")
        return p.XDim * p.YDim - (4 - math.pi) * r * r, "rounded rectangle %g x %g r %g" % (p.XDim, p.YDim, r)
    if t == "IfcRectangleHollowProfileDef":
        positive(p.XDim, p.YDim, p.WallThickness)
        if (p.InnerFilletRadius or 0) or (p.OuterFilletRadius or 0):
            raise Unsupported("PROFILE_UNSUPPORTED", "hollow rectangle with fillets")
        if p.WallThickness * 2 >= min(p.XDim, p.YDim):
            raise Unsupported("INVALID_DIMENSIONS", "the wall thickness does not fit the rectangle")
        return p.XDim * p.YDim - (p.XDim - 2 * p.WallThickness) * (p.YDim - 2 * p.WallThickness), "hollow rectangle"
    if t == "IfcCircleProfileDef":
        positive(p.Radius)
        return math.pi * p.Radius ** 2, "circle r %g" % p.Radius
    if t == "IfcCircleHollowProfileDef":
        positive(p.Radius, p.WallThickness)
        if p.WallThickness >= p.Radius:
            raise Unsupported("INVALID_DIMENSIONS", "the wall thickness does not fit the circle")
        return math.pi * (p.Radius ** 2 - (p.Radius - p.WallThickness) ** 2), "hollow circle"
    if t in ("IfcArbitraryClosedProfileDef", "IfcArbitraryProfileDefWithVoids"):
        a = polygon_area(curve_points(p.OuterCurve))
        for inner in (p.InnerCurves or []) if t == "IfcArbitraryProfileDefWithVoids" else []:
            a -= polygon_area(curve_points(inner))
        if not a > 0:
            raise Unsupported("INVALID_DIMENSIONS", "the voids remove the whole profile")
        return a, "polygon"
    raise Unsupported("PROFILE_UNSUPPORTED", "profile of type " + t)


# ---------- body: exactly one extruded solid ----------
def solids(items, scale=1.0):
    out = []
    for it in items:
        if it.is_a("IfcMappedItem"):
            op = it.MappingTarget
            s = op.Scale if op.Scale is not None else 1.0
            if op.is_a("IfcCartesianTransformationOperator3DnonUniform"):
                if any(x is not None and abs(x - s) > 1e-12 for x in (op.Scale2, op.Scale3)):
                    raise Unsupported("NON_UNIFORM_SCALE", "the shape is scaled unevenly")
            positive(s)
            out += solids(it.MappingSource.MappedRepresentation.Items, scale * s)
        else:
            out.append((it, scale))
    return out


def body(product):
    rep = product.Representation
    reps = [r for r in (rep.Representations if rep else []) if r.RepresentationIdentifier == "Body"]
    if len(reps) != 1:
        raise Unsupported("NO_BODY", "no single Body shape")
    found = solids(reps[0].Items)
    if len(found) != 1:
        raise Unsupported("SEVERAL_SOLIDS", "the body has %d solids; overlaps cannot be ruled out" % len(found))
    return found[0]


def extrusion_volume(product, L):
    item, scale = body(product)
    if item.is_a() != "IfcExtrudedAreaSolid":
        raise Unsupported("GEOMETRY_UNSUPPORTED", "body of type " + item.is_a())
    positive(item.Depth)
    d = [float(x) for x in item.ExtrudedDirection.DirectionRatios] + [0.0] * (3 - len(item.ExtrudedDirection.DirectionRatios))
    n = math.sqrt(sum(x * x for x in d))
    if not n > 0 or abs(d[2]) / n < 1e-6:
        raise Unsupported("INVALID_DIMENSIONS", "the extrusion runs in the profile plane")
    area, what = profile_area(item.SweptArea)
    cos = abs(d[2]) / n
    v = area * item.Depth * cos * (L * scale) ** 3
    return v, {"profile": what, "depth": item.Depth, "direction_cos": round(cos, 9), "mapped_scale": scale}


# ---------- kernel check: volume of the closed triangle mesh ----------
def kernel_settings(openings):
    s = ifcopenshell.geom.settings()
    s.set("disable-opening-subtractions", not openings)
    s.set("circle-segments", 720)
    return s


def mesh_volume(settings, product):
    try:
        g = ifcopenshell.geom.create_shape(settings, product).geometry
    except Exception:
        return None
    v, f = g.verts, g.faces
    key = {}
    ids = []
    for i in range(0, len(v), 3):
        k = (round(v[i], 6), round(v[i + 1], 6), round(v[i + 2], 6))
        ids.append(key.setdefault(k, len(key)))
    pts = [None] * len(key)
    for k, i in key.items():
        pts[i] = k
    edges = {}
    vol = 0.0
    for i in range(0, len(f), 3):
        a, b, c = ids[f[i]], ids[f[i + 1]], ids[f[i + 2]]
        if a == b or b == c or a == c:
            continue
        for e in ((a, b), (b, c), (c, a)):
            edges[e] = edges.get(e, 0) + 1
        p, q, r = pts[a], pts[b], pts[c]
        vol += (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6
    closed = bool(edges) and all(n == 1 and edges.get((b, a)) == 1 for (a, b), n in edges.items())
    return abs(vol) if closed else None


# ---------- authored ----------
def authored(product, VS):
    # RC15: a quantity may carry its own Unit (IfcQuantityVolume.Unit). That unit overrides the project volume unit for that value. An override that is not a
    # volume unit that ifcopenshell can convert is refused (UNIT_UNSUPPORTED); the value is never read in the project unit by default.
    net, gross, net_m3, bad_unit = [], [], [], False
    for rel in getattr(product, "IsDefinedBy", None) or []:
        q = getattr(rel, "RelatingPropertyDefinition", None)
        if q is not None and q.is_a("IfcElementQuantity"):
            for x in q.Quantities:
                if x.is_a("IfcQuantityVolume") and x.Name == "GrossVolume":
                    gross.append(x.VolumeValue)
                if x.is_a("IfcQuantityVolume") and x.Name == "NetVolume":
                    net.append(x.VolumeValue)
                    unit = getattr(x, "Unit", None)
                    scale = VS
                    if unit is not None:
                        scale = None
                        if unit.is_a("IfcNamedUnit") and getattr(unit, "UnitType", None) == "VOLUMEUNIT":
                            try:
                                scale = uu.get_unit_scale(unit)
                            except Exception:
                                scale = None
                    if scale is None or not (isinstance(scale, (int, float)) and math.isfinite(scale) and scale > 0):
                        bad_unit = True
                        net_m3.append(None)
                    else:
                        v = x.VolumeValue
                        net_m3.append(v * scale if v is not None and math.isfinite(v) else None)
    out = {"net_values": net, "net_values_m3": net_m3, "gross_values": gross, "volume_unit_scale": VS}
    if not net:
        out["status"] = "MISSING"
    elif bad_unit:
        out["status"] = "UNIT_UNSUPPORTED"
    elif len(net) > 1:
        out["status"] = "CONFLICT" if any(abs(v - net_m3[0]) > tol(net_m3[0]) for v in net_m3 if v is not None) else "DUPLICATE"
    elif not (net_m3[0] is not None and net_m3[0] > 0):
        out["status"] = "INVALID"
    else:
        out["status"], out["net_m3"] = "VALID", net_m3[0]
    return out


_PATH = None
_NK = None


def removed_alone(product, opening, gross_volume):
    """Volume the kernel removes from the element when only this opening is applied (the file is re-read; nothing is written)."""
    m = ifcopenshell.open(_PATH)
    p = m.by_guid(product.GlobalId)
    for r in list(getattr(p, "HasOpenings", None) or []):
        if r.RelatedOpeningElement.GlobalId != opening.GlobalId:
            m.remove(r)
    kn = mesh_volume(_NK, p)
    return None if kn is None else gross_volume - kn


def geometry(product, L, gross_k, net_k):
    out = {}
    try:
        ga, info = extrusion_volume(product, L)
    except Unsupported as e:
        return {"status": e.code, "reason": e.text}
    out.update(info, gross_m3=ga)
    kg = mesh_volume(gross_k, product)
    out["kernel_gross_m3"] = kg
    if kg is None:
        return dict(out, status="KERNEL_FAILED", reason="the geometry kernel gave no closed solid")
    if abs(kg - ga) > tol(ga):
        return dict(out, status="CHECK_FAILED", reason="the computed volume and the solid volume differ by more than 1 %")
    opens = [r.RelatedOpeningElement for r in getattr(product, "HasOpenings", None) or []]
    if not opens:
        return dict(out, status="RESOLVED", net_m3=ga, boundary="NET", method="extruded profile x depth; no openings, so net equals gross")
    oa = []
    for o in opens:
        try:
            oa.append({"global_id": o.GlobalId, "volume_m3": extrusion_volume(o, L)[0]})
        except Unsupported as e:
            return dict(out, openings=oa, status="NET_NOT_ESTABLISHED", reason="an opening cannot be measured: " + e.text)
    total = sum(x["volume_m3"] for x in oa)
    # RC15: with more than one opening, each opening is checked on its own: the element is re-read with only that opening, and the kernel must
    # show that this opening cuts the element and removes no more than it contains. One opening that cuts nothing leaves the net not established.
    if len(opens) > 1:
        kg0 = kg
        for o, rec in zip(opens, oa):
            alone = removed_alone(product, o, kg0)
            rec["removed_alone_m3"] = alone
            if alone is None:
                return dict(out, openings=oa, status="NET_NOT_ESTABLISHED", reason="the kernel gave no closed solid with opening " + str(o.GlobalId) + " alone")
            if alone <= ABS:
                return dict(out, openings=oa, status="NET_NOT_ESTABLISHED", reason="opening " + str(o.GlobalId) + " does not cut the element")
            if alone > rec["volume_m3"] + tol(rec["volume_m3"]):
                return dict(out, openings=oa, status="CHECK_FAILED", reason="opening " + str(o.GlobalId) + " removes more than it contains")
    kn = mesh_volume(net_k, product)
    out.update(openings=oa, kernel_net_m3=kn)
    if kn is None:
        return dict(out, status="NET_NOT_ESTABLISHED", reason="the geometry kernel gave no closed solid with the openings cut")
    removed = kg - kn
    out["removed_m3"] = removed
    if removed <= tol(total):
        return dict(out, status="NET_NOT_ESTABLISHED", reason="an opening does not cut the element")
    if abs(removed - total) <= tol(total):
        return dict(out, status="RESOLVED", net_m3=ga - total, boundary="NET", method="extruded profile x depth, minus openings inside the element")
    if removed < total:
        return dict(out, status="RESOLVED", net_m3=ga - removed, boundary="NET", method="extruded profile x depth, minus the part of the openings inside the element (geometry kernel)")
    return dict(out, status="CHECK_FAILED", reason="the kernel removes more than the openings contain")


def main(path):
    with open(path, "rb") as fh:
        digest = hashlib.sha256(fh.read()).hexdigest()
    model = ifcopenshell.open(path)
    L = uu.calculate_unit_scale(model, "LENGTHUNIT")
    VS = uu.calculate_unit_scale(model, "VOLUMEUNIT")
    gk, nk = kernel_settings(False), kernel_settings(True)
    global _PATH, _NK
    _PATH, _NK = path, nk
    elements = {}
    for e in model.by_type("IfcElement"):
        if e.is_a("IfcFeatureElement") or e.is_a("IfcVirtualElement"):
            continue
        a, g = authored(e, VS), geometry(e, L, gk, nk)
        r = {"ifc_class": e.is_a(), "authored": a, "geometry": g, "parametric": {"status": "NOT_APPLICABLE"}}
        if a["status"] == "VALID":
            check = "NOT_CHECKED"
            if g.get("status") == "RESOLVED":
                check = "AGREES" if abs(g["net_m3"] - a["net_m3"]) <= tol(a["net_m3"]) else "DIFFERS"
            r.update(source="AUTHORED", volume_m3=a["net_m3"], boundary="NET", unit="m3", method="authored IFC NetVolume",
                     validation="AUTHORED, " + {"AGREES": "agrees with the geometry", "DIFFERS": "differs from the geometry by more than 1 %",
                                               "NOT_CHECKED": "geometry not measurable"}[check], geometry_check=check)
        elif g.get("status") == "RESOLVED":
            r.update(source="GEOMETRY", volume_m3=g["net_m3"], boundary="NET", unit="m3", method=g["method"],
                     validation="GEOMETRY, agrees with the solid volume from the geometry kernel within 1 %")
        else:
            r.update(source=None, volume_m3=None, reason={"authored": a["status"], "geometry": g.get("status"), "text": g.get("reason")})
            # RC15: an element with no body of its own that is decomposed into parts (for example an IfcStair made of flights and landings) is a
            # container. Its parts carry the quantities; it is never given a volume, and it is not reported as missing one.
            parts = [o for rel in (getattr(e, "IsDecomposedBy", None) or []) for o in (rel.RelatedObjects or [])]
            if g.get("status") == "NO_BODY" and a["status"] != "VALID" and parts:
                r["container"] = {"parts": len(parts), "text": "no body of its own; its %d parts carry the quantities" % len(parts)}
        elements[e.GlobalId] = r
    sys.stdout.write(json.dumps({"schema": SCHEMA, "sha256": digest, "tolerance": {"relative": REL, "absolute_m3": ABS},
                                 "units": {"length_to_m": L, "volume_to_m3": VS}, "elements": elements}) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
