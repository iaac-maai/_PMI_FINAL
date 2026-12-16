"use strict";
// IFC element -> activity -> reference mapping. Documented rule table; every rule is PROPOSED and pending engineering approval.
// Classes: direct (the activity record itself names a catalogue code), inferred (documented rule), unmatched (no rule/reference), unavailable (information the pipeline does not hold).
// No GlobalId relationship is created here: GlobalIds only come from the existing activity register.
const RULES = [
  { id: "R-COL", categories: ["column"], ifc: ["IfcColumn"], activity_type: "POUR", bcca: ["COL-CONC"], bedec_family: "column", basis: "BCCA activity key COL-CONC; ITeC element_family column / role concrete_placement" },
  { id: "R-BEAM", categories: ["beam"], ifc: ["IfcBeam"], activity_type: "POUR", bcca: ["BEAM-CONC"], bedec_family: "beam", basis: "BCCA BEAM-CONC; ITeC beam / concrete_placement" },
  { id: "R-SLAB", categories: ["slab"], ifc: ["IfcSlab"], activity_type: "POUR", bcca: ["SLAB-CONC"], bedec_family: "slab", basis: "BCCA SLAB-CONC; ITeC slab / concrete_placement" },
  { id: "R-WALL", categories: ["wall"], ifc: ["IfcWall", "IfcWallStandardCase"], activity_type: "POUR", bcca: ["WALL-CONC"], bedec_family: "wall", basis: "BCCA WALL-CONC; ITeC wall / concrete_placement" },
  { id: "R-FOOT", categories: ["footing", "foundation"], ifc: ["IfcFooting"], activity_type: "POUR", bcca: ["FND-CONC-PAD", "FND-CONC-STRIP"], bedec_family: "foundation_pad_strip", basis: "BCCA pad/strip keys; pad vs strip cannot be told from IFC class alone, so both are candidates" },
  { id: "R-STAIR", categories: ["stair"], ifc: ["IfcStair", "IfcStairFlight"], activity_type: "POUR", bcca: [], bedec_family: "stair", basis: "No BCCA activity key; ITeC stair items exist (stair m2 basis unresolved)" },
];
const UNAVAILABLE_ACTIVITY_TYPES = [
  { type: "FORM", reason: "formwork area is not extracted by the importer" },
  { type: "REBAR", reason: "reinforcement mass is not derivable from IFC geometry; a bar schedule is required" },
  { type: "CURE", reason: "no quantity basis; curing items are partly recovered in the reference library" },
  { type: "STRIP", reason: "formwork removal depends on formwork area and a striking criterion not held by the pipeline" },
];
function ruleFor(activity) {
  const cat = String(activity.element_category || "").toLowerCase(), ifc = activity.ifc_class || null;
  return RULES.find(function (r) { return r.categories.indexOf(cat) >= 0 || (ifc && r.ifc.indexOf(ifc) >= 0); }) || null;
}
function mapActivity(activity, refs) {
  refs = refs || {};
  const out = { activity_id: activity.activity_id, activity_type: null, mapping_class: "unmatched", rule_id: null, rule_status: "PROPOSED_PENDING_APPROVAL", candidates: [], notes: [], global_id_relationships: "taken unchanged from the activity register; none created here" };
  const rule = ruleFor(activity);
  if (!rule) { out.notes.push("NO_RULE_FOR_ELEMENT_CATEGORY"); return out; }
  out.activity_type = rule.activity_type; out.rule_id = rule.id; out.rule_basis = rule.basis;
  const bcca = (refs.bcca && refs.bcca.references || []).filter(function (r) { return rule.bcca.indexOf(r.activity_key) >= 0; });
  const bedec = (refs.bedec && refs.bedec.references || []).filter(function (r) { return r.element_family === rule.bedec_family && r.role === "concrete_placement"; });
  const fixture = (refs.fixture && refs.fixture.references || []).filter(function (r) { return r.element_family === rule.bedec_family || rule.bcca.indexOf(r.activity_key) >= 0; });
  bcca.forEach(function (r) { out.candidates.push({ source: r.source, reference_id: r.reference_id, code: r.code, role: r.role, unit: r.unit, match_basis: "rule " + rule.id + " via activity key" }); });
  bedec.forEach(function (r) { out.candidates.push({ source: r.source, reference_id: r.code, code: r.code, unit: r.unit, match_basis: "rule " + rule.id + " via element family; strength/exposure variant not selected" }); });
  fixture.forEach(function (r) { out.candidates.push({ source: r.source, reference_id: r.reference_id || r.code, code: r.code, unit: r.unit, match_basis: "rule " + rule.id }); });
  if (activity.catalogue_code && out.candidates.some(function (c) { return c.code === activity.catalogue_code; })) { out.mapping_class = "direct"; out.candidates = out.candidates.filter(function (c) { return c.code === activity.catalogue_code; }); out.notes.push("activity record names the catalogue code"); }
  else if (out.candidates.length) out.mapping_class = "inferred";
  else out.notes.push("RULE_MATCHED_NO_REFERENCE_AVAILABLE");
  if (out.candidates.length > 1 && out.mapping_class === "inferred") out.notes.push("AMBIGUOUS_CANDIDATES: " + out.candidates.length + " reference records; scenarios use a declared selection");
  out.unavailable_activity_types = UNAVAILABLE_ACTIVITY_TYPES;
  return out;
}
module.exports = { RULES: RULES, UNAVAILABLE_ACTIVITY_TYPES: UNAVAILABLE_ACTIVITY_TYPES, mapActivity: mapActivity, ruleFor: ruleFor };
