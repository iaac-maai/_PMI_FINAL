// Viewer binding and geometry checks (A3, fail closed). Pure functions only: the module's imports are stripped and the
// remaining code runs in a sandbox, so no WebGL, DOM or network is needed. Rendering is checked in the browser (Claude 7).
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "js", "viewer.js"), "utf8")
  .replace(/^import .*$/mg, "")
  .replace(/^export /mg, "");
const ctx = {
  window: {}, document: { dispatchEvent: () => {} }, CustomEvent: function () {},
  String, Number, Array, Object, Math, JSON, Error, console, TextDecoder, crypto: {}, setInterval, clearInterval
};
vm.createContext(ctx);
vm.runInContext(src + "\n;__api = { validateBinding, validateExtraction, maxVertexDisplacement, DISPLACEMENT_TEXT, LABEL };", ctx);
const V = ctx.__api;

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + (detail !== undefined ? " :: " + JSON.stringify(detail) : "")); }
}

const PIN_BASE_IFC = "07e2ee3771b0525e2ce325fa41b63ad476240c4b49f7acbcf3eab9841aac9dca";
const PIN_REV_IFC = "1afb5a4f5d9145fc94c9b9cd1b090ba6c20a2f4eac1b95749e17111c13a05ff7";
const PIN_BASE_GEO = "7f079e6c756df4ae0053eeea6f4761931f2535351a2b2c450491ec87ffe9e3cb";
const PIN_REV_GEO = "1bbbaecf0ac15d2cdf9b18152ff52527570ae27ffd1135690a648e818c6beac1";
const PIN_SUMMARY = "b76f6124905be83befbe49df460a0724f6da9a77c9369435f175f73c0898e6eb";

function goodReply() {
  return { status: "ok", display_permitted: true, binding: {
    scope: "controlled_synthetic_invented_project", display: "visualization_only", project_global_id: "0STO4akPrJMfr9CvOv6O2I",
    pair: { baseline: { source_sha256: PIN_BASE_IFC }, revised: { source_sha256: PIN_REV_IFC } },
    geometry: { baseline_sha256: PIN_BASE_GEO, revised_sha256: PIN_REV_GEO },
    extraction_summary_sha256: PIN_SUMMARY, a3_binding: "ACCEPTED", parent_link_ruling: "ACCEPTED" } };
}
function mutate(fn) { const r = goodReply(); fn(r.binding, r); return r; }

check("binding: a complete accepted reply validates", V.validateBinding(goodReply()).ok === true);
check("binding: null reply refuses", V.validateBinding(null).ok === false);
check("binding: non-ok status refuses", V.validateBinding(mutate((b, r) => { r.status = "error"; })).ok === false);
check("binding: missing binding refuses", V.validateBinding({ status: "ok" }).ok === false);
check("binding: wrong scope refuses", V.validateBinding(mutate((b) => { b.scope = "real_project"; })).ok === false);
check("binding: wrong display class refuses", V.validateBinding(mutate((b) => { b.display = "engineering"; })).ok === false);
check("binding: wrong project refuses", V.validateBinding(mutate((b) => { b.project_global_id = "OTHER"; })).ok === false);
check("binding: wrong baseline IFC identity refuses", V.validateBinding(mutate((b) => { b.pair.baseline.source_sha256 = "0".repeat(64); })).ok === false);
check("binding: wrong revised IFC identity refuses", V.validateBinding(mutate((b) => { b.pair.revised.source_sha256 = "0".repeat(64); })).ok === false);
check("binding: wrong geometry identity refuses", V.validateBinding(mutate((b) => { b.geometry.revised_sha256 = "0".repeat(64); })).ok === false);
check("binding: wrong extraction summary identity refuses", V.validateBinding(mutate((b) => { b.extraction_summary_sha256 = "0".repeat(64); })).ok === false);
check("binding: top-level display_permitted false refuses (not read as authorization)", V.validateBinding(mutate((b, r) => { r.display_permitted = false; })).ok === false);
check("binding: top-level display_permitted missing refuses", V.validateBinding(mutate((b, r) => { delete r.display_permitted; })).ok === false);
check("binding: display_permitted only inside binding (wrong place) refuses", V.validateBinding(mutate((b, r) => { delete r.display_permitted; b.display_permitted = true; })).ok === false);
check("binding: A3 not accepted refuses", V.validateBinding(mutate((b) => { b.a3_binding = "PENDING"; })).ok === false);
check("binding: missing A3 field refuses", V.validateBinding(mutate((b) => { delete b.a3_binding; })).ok === false);
check("binding: parent-link not accepted refuses", V.validateBinding(mutate((b) => { b.parent_link_ruling = "PENDING"; })).ok === false);

function goodDoc(role, verts) {
  return { scope: "visualization_only_not_engineering", source_sha256: role === "baseline" ? PIN_BASE_IFC : PIN_REV_IFC,
    source_global_project_id: "0STO4akPrJMfr9CvOv6O2I",
    elements: [{ global_id: "3nVKJIXkDN9Qt2gbxofvH2", ifc_class: "IfcColumn", name: "c1",
      vertices: verts, faces: Array.from({ length: 12 }, (_, i) => [i % 8, (i + 1) % 8, (i + 2) % 8]) }] };
}
const BASE_V = [[-0.2000005, -0.2, 0], [0.2000005, 0.2, 0], [0.2000005, -0.2, 0], [-0.2000005, 0.2, 0],
  [-0.2000005, -0.2, 3], [0.2000005, -0.2, 3], [0.2000005, 0.2, 3], [-0.2000005, 0.2, 3]];
const REV_V = BASE_V.map((p, i) => (i === 3 ? [-0.2000007, 0.2, 0] : p));

check("geometry: a well-formed baseline document validates", V.validateExtraction(goodDoc("baseline", BASE_V), "baseline").ok === true);
check("geometry: a document for the other role's IFC identity refuses", V.validateExtraction(goodDoc("baseline", BASE_V), "revised").ok === false);
check("geometry: wrong scope refuses", (() => { const d = goodDoc("baseline", BASE_V); d.scope = "engineering"; return V.validateExtraction(d, "baseline").ok === false; })());
check("geometry: a face index out of range refuses", (() => { const d = goodDoc("baseline", BASE_V); d.elements[0].faces[0] = [0, 1, 9]; return V.validateExtraction(d, "baseline").ok === false; })());
check("geometry: seven vertices refuse", V.validateExtraction(goodDoc("baseline", BASE_V.slice(1)), "baseline").ok === false);

const disp = V.maxVertexDisplacement(BASE_V, REV_V);
check("displacement: the fourth vertex differs by 0.0000002 m", Math.abs(disp - 0.0000002) < 1e-12, disp);
const APPROVED = "The two registered IFC files differ in one vertex position by approximately 0.0000002 m (0.2 " + String.fromCharCode(181) + "m). This difference is not expected to be visually distinguishable at ordinary model-viewing scale. The models are displayed without geometric exaggeration. Their derivation relationship has not been independently established. This visualization does not establish an engineering change classification or qualified computational assessment.";
check("displacement: the text is exactly the lead's amended wording", V.DISPLACEMENT_TEXT === APPROVED);
check("displacement: no engineering change classification in the wording", !/Numerically negligible/i.test(V.DISPLACEMENT_TEXT) && !/change classification of/i.test(V.DISPLACEMENT_TEXT.replace(/does not establish an engineering change classification/, "")));
check("display: no code constant gates display (the binding route decides)", !/VIEWER_DISPLAY/.test(src));
check("display: a permitted reply is the only route to drawing (display_permitted false refuses)", V.validateBinding(mutate((b, r) => { r.display_permitted = false; })).ok === false);

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
