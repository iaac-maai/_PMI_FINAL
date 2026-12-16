// Node tests for the pure core of js/cmp_viewer.js (no browser, no three.js).
// The module's import lines are stripped and its exports are read through a sandbox.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const src = fs.readFileSync(path.join(__dirname, "..", "js", "cmp_viewer.js"), "utf8")
  .replace(/^import .*$/mg, "")
  .replace(/^export /mg, "");
const sandbox = { console: console, Math: Math, Float32Array: Float32Array };
vm.createContext(sandbox);
vm.runInContext(src + "\n;__api = { validateMeshPayload, prepareScene, legend, visibleItems, CATEGORY_COLOR, CATEGORIES };", sandbox);
const api = sandbox.__api;

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name); }
}

const expect = { assessment_id: "CMP-0123", project_id: "P-DEMO-01", side: "baseline", revision_id: "REV-0001" };
const tri = { vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] };
function payload(over) {
  return Object.assign({ schema: "pmi-ifc-mesh/1", assessment_id: "CMP-0123", project_id: "P-DEMO-01", side: "baseline",
    revision_id: "REV-0001", units: "m", meshes: { "Ab1": tri } }, over || {});
}

check("valid payload accepted", api.validateMeshPayload(payload(), expect).ok === true);
check("other assessment refused", api.validateMeshPayload(payload({ assessment_id: "CMP-9" }), expect).ok === false);
check("other project refused", api.validateMeshPayload(payload({ project_id: "P-X" }), expect).ok === false);
check("other side refused", api.validateMeshPayload(payload({ side: "revised" }), expect).ok === false);
check("other revision refused", api.validateMeshPayload(payload({ revision_id: "REV-0002" }), expect).ok === false);
check("non-metre units refused", api.validateMeshPayload(payload({ units: "mm" }), expect).ok === false);
check("face index out of range refused", api.validateMeshPayload(payload({ meshes: { "Ab1": { vertices: tri.vertices, faces: [[0, 1, 9]] } } }), expect).ok === false);
check("non-finite vertex refused", api.validateMeshPayload(payload({ meshes: { "Ab1": { vertices: [[0, NaN, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] } } }), expect).ok === false);
check("missing mesh map refused", api.validateMeshPayload({ schema: "pmi-ifc-mesh/1", assessment_id: "CMP-0123", project_id: "P-DEMO-01", side: "baseline", revision_id: "REV-0001", units: "m" }, expect).ok === false);

const rows = [
  { global_id: "Ab1", ifc_class: "IfcWall", category: "modified" },
  { global_id: "ab1", ifc_class: "IfcWall", category: "unchanged" },
  { global_id: "Cd2", ifc_class: "IfcDoor", category: "added" },
  { global_id: "Ef3", ifc_class: "IfcSlab", category: "removed" },
  { global_id: "Gh4", ifc_class: "IfcBeam", category: "unresolved" }
];
const meshes = {
  baseline: { meshes: { "Ab1": tri, "ab1": tri, "Ef3": tri } },
  revised: { meshes: { "Ab1": tri, "ab1": tri, "Cd2": tri } }
};
const scene = api.prepareScene(rows, meshes);

check("GlobalIds are case-sensitive (Ab1 and ab1 are separate)", scene.byGlobalId["Ab1"] !== scene.byGlobalId["ab1"]);
check("added element is not drawn on baseline", scene.baseline.every((i) => i.globalId !== "Cd2"));
check("added element is drawn on revised", scene.revised.some((i) => i.globalId === "Cd2"));
check("removed element is drawn on baseline only", scene.baseline.some((i) => i.globalId === "Ef3") && scene.revised.every((i) => i.globalId !== "Ef3"));
check("colour comes from the record category", scene.byGlobalId["Ab1"].color === api.CATEGORY_COLOR.modified);
check("unresolved element without mesh is listed, not drawn", scene.unresolved.some((u) => u.globalId === "Gh4") && scene.revised.every((i) => i.globalId !== "Gh4"));
check("added element is not reported as missing a baseline", !scene.unresolved.some((u) => u.globalId === "Cd2"));
check("unresolved element reports both missing sides", scene.unresolved.find((u) => u.globalId === "Gh4").missing.length === 2);
check("no mesh invented for Gh4", !scene.byGlobalId["Gh4"].mesh && scene.baseline.every((i) => i.globalId !== "Gh4"));

const leg = api.legend(rows);
check("legend lists all six categories", leg.length === 6);
check("legend shows a count when present", leg.find((l) => l.category === "modified").text === "1");
check("legend shows not present for an absent class", leg.find((l) => l.category === "metadata_only").text === "not present in this pair");

const all = scene.baseline.concat(scene.revised);
check("dim keeps unchanged elements", api.visibleItems(scene, "baseline", "dim").some((i) => i.category === "unchanged"));
check("hide removes unchanged elements", api.visibleItems(scene, "baseline", "hide").every((i) => i.category !== "unchanged"));
check("show keeps unchanged elements", api.visibleItems(scene, "baseline", "show").some((i) => i.category === "unchanged"));
check("visible items do not add new elements", api.visibleItems(scene, "revised", "show").length === scene.revised.length && all.length >= 0);

console.log(pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
