"""Test fixtures for the quantity resolver: small synthetic IFC4 files whose volumes can be worked out by hand.
Every element name is the test case; the expected values live in quantity_resolver.test.js, computed there from the
dimensions written here. Synthetic geometry only: no project data.
usage: python -I -B make_quantity_fixtures.py OUT_DIR
"""
import math
import os
import sys

import ifcopenshell
import ifcopenshell.guid

OUT = sys.argv[1]


class Model:
    def __init__(self, length="METRE", prefix=None, volume_prefix=None):
        f = self.f = ifcopenshell.file(schema="IFC4")
        metre = f.create_entity("IfcSIUnit", UnitType="LENGTHUNIT", Name="METRE")
        if length == "FOOT":
            dims = f.create_entity("IfcDimensionalExponents", 1, 0, 0, 0, 0, 0, 0)
            mu = f.create_entity("IfcMeasureWithUnit", f.create_entity("IfcLengthMeasure", 0.3048), metre)
            lu = f.create_entity("IfcConversionBasedUnit", Dimensions=dims, UnitType="LENGTHUNIT", Name="FOOT", ConversionFactor=mu)
        else:
            lu = f.create_entity("IfcSIUnit", UnitType="LENGTHUNIT", Prefix=prefix, Name="METRE")
        vu = f.create_entity("IfcSIUnit", UnitType="VOLUMEUNIT", Prefix=volume_prefix, Name="CUBIC_METRE")
        units = f.create_entity("IfcUnitAssignment", [lu, vu])
        ctx = f.create_entity("IfcGeometricRepresentationContext", ContextType="Model", CoordinateSpaceDimension=3, Precision=1e-5,
                              WorldCoordinateSystem=self.a3())
        self.body = f.create_entity("IfcGeometricRepresentationSubContext", ContextIdentifier="Body", ContextType="Model", ParentContext=ctx,
                                    TargetView="MODEL_VIEW")
        proj = f.create_entity("IfcProject", GlobalId=ifcopenshell.guid.new(), Name="Quantity fixtures", RepresentationContexts=[ctx], UnitsInContext=units)
        site_lp = f.create_entity("IfcLocalPlacement", RelativePlacement=self.a3())
        site = f.create_entity("IfcSite", GlobalId=ifcopenshell.guid.new(), Name="Site", ObjectPlacement=site_lp)
        self.storey_lp = f.create_entity("IfcLocalPlacement", PlacementRelTo=site_lp, RelativePlacement=self.a3())
        self.storey = f.create_entity("IfcBuildingStorey", GlobalId=ifcopenshell.guid.new(), Name="L00", Elevation=0.0, ObjectPlacement=self.storey_lp)
        f.create_entity("IfcRelAggregates", GlobalId=ifcopenshell.guid.new(), RelatingObject=proj, RelatedObjects=[site])
        f.create_entity("IfcRelAggregates", GlobalId=ifcopenshell.guid.new(), RelatingObject=site, RelatedObjects=[self.storey])
        self.material = f.create_entity("IfcMaterial", Name="Concrete C30/37", Category="concrete")
        self.elements = []

    def p3(self, x, y, z):
        return self.f.create_entity("IfcCartesianPoint", (float(x), float(y), float(z)))

    def d(self, *v):
        return self.f.create_entity("IfcDirection", tuple(float(x) for x in v))

    def a3(self, o=(0, 0, 0), axis=None, ref=None):
        return self.f.create_entity("IfcAxis2Placement3D", self.p3(*o), self.d(*axis) if axis else None, self.d(*ref) if ref else None)

    def a2(self, x=0.0, y=0.0):
        return self.f.create_entity("IfcAxis2Placement2D", self.f.create_entity("IfcCartesianPoint", (float(x), float(y))))

    def rect(self, x, y, cx=0.0, cy=0.0):
        return self.f.create_entity("IfcRectangleProfileDef", ProfileType="AREA", Position=self.a2(cx, cy), XDim=float(x), YDim=float(y))

    def poly(self, pts):
        line = self.f.create_entity("IfcPolyline", [self.f.create_entity("IfcCartesianPoint", (float(a), float(b))) for a, b in pts + [pts[0]]])
        return self.f.create_entity("IfcArbitraryClosedProfileDef", ProfileType="AREA", OuterCurve=line)

    def circle(self, r):
        return self.f.create_entity("IfcCircleProfileDef", ProfileType="AREA", Position=self.a2(), Radius=float(r))

    def solid(self, profile, depth, direction=(0, 0, 1), position=None):
        return self.f.create_entity("IfcExtrudedAreaSolid", SweptArea=profile, Position=position or self.a3(), ExtrudedDirection=self.d(*direction), Depth=float(depth))

    def shape(self, items, kind="SweptSolid"):
        rep = self.f.create_entity("IfcShapeRepresentation", ContextOfItems=self.body, RepresentationIdentifier="Body", RepresentationType=kind, Items=items)
        return self.f.create_entity("IfcProductDefinitionShape", Representations=[rep])

    def element(self, cls, name, items, placement=None, kind="SweptSolid"):
        lp = self.f.create_entity("IfcLocalPlacement", PlacementRelTo=self.storey_lp, RelativePlacement=placement or self.a3())
        e = self.f.create_entity(cls, GlobalId=ifcopenshell.guid.new(), Name=name, ObjectPlacement=lp, Representation=self.shape(items, kind))
        self.elements.append(e)
        return e

    def opening(self, host, name, items, origin=(0, 0, 0)):
        lp = self.f.create_entity("IfcLocalPlacement", PlacementRelTo=host.ObjectPlacement, RelativePlacement=self.a3(origin))
        o = self.f.create_entity("IfcOpeningElement", GlobalId=ifcopenshell.guid.new(), Name=name, ObjectPlacement=lp, Representation=self.shape(items))
        self.f.create_entity("IfcRelVoidsElement", GlobalId=ifcopenshell.guid.new(), RelatingBuildingElement=host, RelatedOpeningElement=o)

    def net_volume(self, e, *values, unit=None):
        for v in values:
            q = self.f.create_entity("IfcQuantityVolume", Name="NetVolume", VolumeValue=float(v), Unit=unit)
            qs = self.f.create_entity("IfcElementQuantity", GlobalId=ifcopenshell.guid.new(), Name="Qto_Test", Quantities=[q])
            self.f.create_entity("IfcRelDefinesByProperties", GlobalId=ifcopenshell.guid.new(), RelatedObjects=[e], RelatingPropertyDefinition=qs)

    def write(self, name):
        self.f.create_entity("IfcRelContainedInSpatialStructure", GlobalId=ifcopenshell.guid.new(), RelatedElements=self.elements, RelatingStructure=self.storey)
        self.f.create_entity("IfcRelAssociatesMaterial", GlobalId=ifcopenshell.guid.new(), RelatedObjects=self.elements, RelatingMaterial=self.material)
        self.f.write(os.path.join(OUT, name))


# ---------- metre file ----------
m = Model()
m.element("IfcColumn", "COL_RECT", [m.solid(m.rect(0.3, 0.5), 3.0)])
# beam lying along global X: the solid's own z axis is turned to X
m.element("IfcBeam", "BEAM_RECT", [m.solid(m.rect(0.25, 0.4), 5.0, position=m.a3((0, 0, 3), (1, 0, 0), (0, 1, 0)))])
m.element("IfcSlab", "SLAB_L", [m.solid(m.poly([(0, 0), (6, 0), (6, 2), (2, 2), (2, 4), (0, 4)]), 0.2)])
m.element("IfcFooting", "FOOTING_RECT", [m.solid(m.rect(1.5, 1.5), 0.6)])
t, a = math.radians(10), math.radians(30)
m.element("IfcColumn", "COL_ROTATED", [m.solid(m.rect(0.3, 0.5), 3.0, position=m.a3((0.1, 0.2, 0), (0, math.sin(t), math.cos(t)), (1, 0, 0)))],
          placement=m.a3((5, 5, 0), (0, 0, 1), (math.cos(a), math.sin(a), 0)))
m.element("IfcBeam", "BEAM_SLOPED", [m.solid(m.rect(0.2, 0.5), 5.0, direction=(0, 0.6, 0.8))])
m.element("IfcColumn", "COL_CIRCLE", [m.solid(m.circle(0.2), 3.0)])
s = m.element("IfcSlab", "SLAB_OPENING_FLUSH", [m.solid(m.rect(6, 4), 0.2)], placement=m.a3((20, 0, 0)))
m.opening(s, "O1", [m.solid(m.rect(1, 1), 0.2)], origin=(1, 0.5, 0))
s = m.element("IfcSlab", "SLAB_OPENING_THROUGH", [m.solid(m.rect(6, 4), 0.2)], placement=m.a3((30, 0, 0)))
m.opening(s, "O2", [m.solid(m.rect(1, 2), 1.0)], origin=(-1, 0, -0.4))
s = m.element("IfcSlab", "SLAB_OPENING_MISSES", [m.solid(m.rect(6, 4), 0.2)], placement=m.a3((40, 0, 0)))
m.opening(s, "O3", [m.solid(m.rect(1, 1), 0.2)], origin=(10, 10, 0))
s = m.element("IfcSlab", "SLAB_OPENING_UNSUPPORTED", [m.solid(m.rect(6, 4), 0.2)], placement=m.a3((50, 0, 0)))
pl = m.f.create_entity("IfcPolygonalBoundedHalfSpace", BaseSurface=m.f.create_entity("IfcPlane", m.a3()), AgreementFlag=False, Position=m.a3(),
                       PolygonalBoundary=m.f.create_entity("IfcPolyline", [m.f.create_entity("IfcCartesianPoint", p) for p in [(0., 0.), (1., 0.), (1., 1.), (0., 0.)]]))
m.opening(s, "O4", [pl])
e = m.element("IfcColumn", "AUTH_VALID", [m.solid(m.rect(0.3, 0.5), 3.0)], placement=m.a3((0, 10, 0)))
m.net_volume(e, 0.45)
e = m.element("IfcColumn", "AUTH_DIFFERS", [m.solid(m.rect(0.3, 0.5), 3.0)], placement=m.a3((1, 10, 0)))
m.net_volume(e, 0.6)
e = m.element("IfcColumn", "AUTH_CONFLICT", [m.solid(m.rect(0.3, 0.5), 3.0)], placement=m.a3((2, 10, 0)))
m.net_volume(e, 0.45, 0.5)
e = m.element("IfcColumn", "AUTH_ZERO", [m.solid(m.rect(0.3, 0.5), 3.0)], placement=m.a3((3, 10, 0)))
m.net_volume(e, 0.0)
e = m.element("IfcColumn", "AUTH_ONLY_UNSUPPORTED_GEOMETRY",
              [m.f.create_entity("IfcBooleanClippingResult", "DIFFERENCE", m.solid(m.rect(0.3, 0.5), 3.0), m.f.create_entity("IfcHalfSpaceSolid", m.f.create_entity("IfcPlane", m.a3((0, 0, 2))), False))],
              placement=m.a3((4, 10, 0)), kind="Clipping")
m.net_volume(e, 0.3)
m.element("IfcColumn", "UNSUP_CLIPPED", [m.f.create_entity("IfcBooleanClippingResult", "DIFFERENCE", m.solid(m.rect(0.3, 0.5), 3.0),
                                                            m.f.create_entity("IfcHalfSpaceSolid", m.f.create_entity("IfcPlane", m.a3((0, 0, 2))), False))],
          placement=m.a3((0, 20, 0)), kind="Clipping")
m.element("IfcColumn", "UNSUP_TWO_SOLIDS", [m.solid(m.rect(0.3, 0.5), 3.0), m.solid(m.rect(0.3, 0.5), 3.0, position=m.a3((0.1, 0, 0)))], placement=m.a3((1, 20, 0)))
m.element("IfcSlab", "UNSUP_SELF_INTERSECTING", [m.solid(m.poly([(0, 0), (2, 2), (2, 0), (0, 2)]), 0.2)], placement=m.a3((2, 20, 0)))
m.element("IfcColumn", "INVALID_ZERO_WIDTH", [m.solid(m.rect(0.0, 0.5), 3.0)], placement=m.a3((3, 20, 0)))
m.element("IfcColumn", "INVALID_NEGATIVE_DEPTH", [m.solid(m.rect(0.3, 0.5), -3.0)], placement=m.a3((4, 20, 0)))
m.element("IfcBeam", "INVALID_DIRECTION_IN_PLANE", [m.solid(m.rect(0.3, 0.5), 3.0, direction=(1, 0, 0))], placement=m.a3((5, 20, 0)))
src = m.f.create_entity("IfcRepresentationMap", m.a3(), m.f.create_entity("IfcShapeRepresentation", ContextOfItems=m.body, RepresentationIdentifier="Body",
                                                                                   RepresentationType="SweptSolid", Items=[m.solid(m.rect(0.3, 0.5), 3.0)]))
op = m.f.create_entity("IfcCartesianTransformationOperator3D", LocalOrigin=m.p3(0, 0, 0), Scale=2.0)
m.element("IfcColumn", "MAPPED_SCALE_2", [m.f.create_entity("IfcMappedItem", src, op)], placement=m.a3((6, 20, 0)), kind="MappedRepresentation")
op = m.f.create_entity("IfcCartesianTransformationOperator3DnonUniform", LocalOrigin=m.p3(0, 0, 0), Scale=1.0, Scale2=2.0, Scale3=1.0)
m.element("IfcColumn", "MAPPED_NON_UNIFORM", [m.f.create_entity("IfcMappedItem", src, op)], placement=m.a3((7, 20, 0)), kind="MappedRepresentation")
m.write("metre.ifc")

# ---------- millimetre lengths, cubic millimetre volumes ----------
m = Model(prefix="MILLI", volume_prefix="MILLI")
m.element("IfcColumn", "MM_COL_RECT", [m.solid(m.rect(300, 500), 3000)])
e = m.element("IfcColumn", "MM_AUTH_VALID", [m.solid(m.rect(300, 500), 3000)], placement=m.a3((1000, 0, 0)))
m.net_volume(e, 450000000)
s = m.element("IfcSlab", "MM_SLAB_OPENING_FLUSH", [m.solid(m.rect(6000, 4000), 200)], placement=m.a3((20000, 0, 0)))
m.opening(s, "O1", [m.solid(m.rect(1000, 1000), 200)], origin=(1000, 500, 0))
m.write("millimetre.ifc")

# ---------- feet ----------
m = Model(length="FOOT")
m.element("IfcColumn", "FT_COL_RECT", [m.solid(m.rect(1, 1), 10)])
m.element("IfcFooting", "FT_FOOTING", [m.solid(m.rect(5, 4), 2)], placement=m.a3((10, 0, 0)))
m.write("foot.ifc")

# ---------- RC15: explicit units on a quantity, and several openings in one element (metre file) ----------
m = Model()
cu_mm = m.f.create_entity("IfcSIUnit", UnitType="VOLUMEUNIT", Prefix="MILLI", Name="CUBIC_METRE")  # cubic millimetre, as ifcopenshell reads it
e = m.element("IfcSlab", "UNIT_MM3", [m.solid(m.rect(4, 3), 0.5)])
m.net_volume(e, 6000000000, unit=cu_mm)  # 4 x 3 x 0.5 = 6 m3 = 6e9 mm3
e = m.element("IfcSlab", "UNIT_WRONG_TYPE", [m.solid(m.rect(4, 3), 0.5)], placement=m.a3((10, 0, 0)))
m.net_volume(e, 6, unit=m.f.create_entity("IfcSIUnit", UnitType="LENGTHUNIT", Name="METRE"))  # not a volume unit
e = m.element("IfcSlab", "UNIT_SAME_VALUE_TWO_UNITS", [m.solid(m.rect(4, 3), 0.5)], placement=m.a3((20, 0, 0)))
m.net_volume(e, 6)
m.net_volume(e, 6000000000, unit=cu_mm)  # the same 6 m3 twice, in two units: a duplicate, not a conflict
e = m.element("IfcSlab", "UNIT_TWO_UNITS_CONFLICT", [m.solid(m.rect(4, 3), 0.5)], placement=m.a3((30, 0, 0)))
m.net_volume(e, 6)
m.net_volume(e, 6000, unit=cu_mm)  # 6e-6 m3 against 6 m3
s = m.element("IfcSlab", "OPEN2_BOTH_CUT", [m.solid(m.rect(6, 4), 0.2)], placement=m.a3((0, 20, 0)))
m.opening(s, "A", [m.solid(m.rect(1, 1), 0.2)], origin=(1, 0.5, 0))
m.opening(s, "B", [m.solid(m.rect(2, 1), 0.2)], origin=(-1.5, -1, 0))
s = m.element("IfcSlab", "OPEN2_SECOND_MISSES", [m.solid(m.rect(6, 4), 0.2)], placement=m.a3((20, 20, 0)))
m.opening(s, "A", [m.solid(m.rect(1, 1), 0.2)], origin=(1, 0.5, 0))
m.opening(s, "B", [m.solid(m.rect(1, 1), 0.2)], origin=(10, 10, 0))
s = m.element("IfcSlab", "OPEN2_SECOND_UNSUPPORTED", [m.solid(m.rect(6, 4), 0.2)], placement=m.a3((40, 20, 0)))
m.opening(s, "A", [m.solid(m.rect(1, 1), 0.2)], origin=(1, 0.5, 0))
m.opening(s, "B", [pl])
m.write("rc15.ifc")

# RC15 (own file, so the kernel sees nothing else): a stair with no body of its own, made of two flights (a container), and a stair with no body and no parts (not a container)
m2 = Model()
f1 = m2.element("IfcStairFlight", "FLIGHT_A", [m2.solid(m2.rect(1.2, 3), 0.15)], placement=m2.a3((60, 0, 0)))
f2 = m2.element("IfcStairFlight", "FLIGHT_B", [m2.solid(m2.rect(1.2, 3), 0.15)], placement=m2.a3((60, 10, 0)))
st = m2.f.create_entity("IfcStair", GlobalId=ifcopenshell.guid.new(), Name="STAIR_CONTAINER")
m2.elements.append(st)
m2.f.create_entity("IfcRelAggregates", GlobalId=ifcopenshell.guid.new(), RelatingObject=st, RelatedObjects=[f1, f2])
lone = m2.f.create_entity("IfcStair", GlobalId=ifcopenshell.guid.new(), Name="STAIR_EMPTY")
m2.elements.append(lone)
m2.write("container.ifc")
