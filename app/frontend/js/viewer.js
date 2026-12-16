// Visualization-only viewer for the extracted R05 synthetic column geometry (lead decisions 2026-12-13).
// Not an engineering result. No quantities, no change classification, no R05 values.
// Display is driven by the binding route: geometry is drawn only when the validated binding reports display_permitted true.
import * as THREE from "three";
// This file lives in js/, so the vendor folder (at the app root) is one level up.
import { OrbitControls } from "../vendor/three-0.170.0/OrbitControls.js";

const DASH = String.fromCharCode(8212);
export const LABEL = "VISUALIZATION ONLY " + DASH + " geometry extracted from the controlled synthetic IFC fixtures. Not an R05 engineering result. Not qualified computation.";
// Wording fixed by Claude 5 (2026-12-13). The perceptibility clause is withheld until the lead rules on it.
// Perceptibility wording as accepted in the lead's grant for the R05 jury visualization (2026-12-13).
// MU is the micro sign (U+00B5), written as a code so the source stays ASCII.
const MU = String.fromCharCode(181);
export const DISPLACEMENT_TEXT = "The two registered IFC files differ in one vertex position by approximately 0.0000002 m (0.2 " + MU + "m). This difference is not expected to be visually distinguishable at ordinary model-viewing scale. The models are displayed without geometric exaggeration. Their derivation relationship has not been independently established. This visualization does not establish an engineering change classification or qualified computational assessment.";
const BINDING_URL = "v1/viz/r05/binding";
const SUMMARY_SHA256 = "b76f6124905be83befbe49df460a0724f6da9a77c9369435f175f73c0898e6eb";
const SUMMARY_FILE = "fixtures/viz_r05/extraction_summary.json";
const RECHECK_MS = 30000;
const SCOPE = "visualization_only_not_engineering";
// source: the IFC fixture pins (identity inside each geometry file); geometrySha256: the bytes of each fetched geometry file.
const PINS = {
  baseline: { file: "fixtures/viz_r05/baseline_geometry.json", sha256: "07e2ee3771b0525e2ce325fa41b63ad476240c4b49f7acbcf3eab9841aac9dca",
    geometrySha256: "7f079e6c756df4ae0053eeea6f4761931f2535351a2b2c450491ec87ffe9e3cb", label: "baseline.ifc" },
  revised: { file: "fixtures/viz_r05/revised_geometry.json", sha256: "1afb5a4f5d9145fc94c9b9cd1b090ba6c20a2f4eac1b95749e17111c13a05ff7",
    geometrySha256: "1bbbaecf0ac15d2cdf9b18152ff52527570ae27ffd1135690a648e818c6beac1", label: "revised.ifc" }
};

// SHA-256 hex of fetched bytes (Web Crypto; available on loopback origins).
async function sha256Bytes(buf) {
  const d = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const PROJECT_ID = "0STO4akPrJMfr9CvOv6O2I";
const COLORS = { baseline: 0x4f8f6f, revised: 0x2f5bea };

// A3 binding (fail closed). The backend must confirm the exact model pair, the geometry identities, the summary identity,
// and that the A3 binding and the parent-link ruling are both accepted. Any other value, or a missing field, refuses display.
// The field names below are the viewer's expected contract; a mismatch is a refusal, never a pass.
export function validateBinding(reply) {
  const fail = (reason) => ({ ok: false, reason: reason });
  if (!reply || typeof reply !== "object") return fail("binding reply is not an object");
  if (reply.status !== "ok") return fail("binding status is not ok");
  const b = reply.binding;
  if (!b || typeof b !== "object") return fail("binding missing");
  if (b.scope !== "controlled_synthetic_invented_project") return fail("binding scope is not the controlled synthetic scope");
  if (b.display !== "visualization_only") return fail("binding display class is not visualization_only");
  if (b.project_global_id !== PROJECT_ID) return fail("binding project does not match");
  if (!b.pair || !b.pair.baseline || !b.pair.revised) return fail("binding pair missing");
  if (b.pair.baseline.source_sha256 !== PINS.baseline.sha256 || b.pair.revised.source_sha256 !== PINS.revised.sha256)
    return fail("binding IFC identities do not match the intended pair");
  if (!b.geometry || b.geometry.baseline_sha256 !== PINS.baseline.geometrySha256 || b.geometry.revised_sha256 !== PINS.revised.geometrySha256)
    return fail("binding geometry identities do not match");
  if (b.extraction_summary_sha256 !== SUMMARY_SHA256) return fail("binding extraction summary identity does not match");
  // The binding route does not grant display by itself. Its display_permitted flag sits at the top level of the reply and must be true.
  if (reply.display_permitted !== true) return fail("the binding reply does not permit display (display_permitted is not true)");
  if (b.a3_binding !== "ACCEPTED") return fail("A3 binding is not accepted");
  if (b.parent_link_ruling !== "ACCEPTED") return fail("parent-link ruling is not accepted");
  return { ok: true, reason: "", binding: b };
}

// Pure checks (no rendering): used before any geometry is built. Fails closed.
export function validateExtraction(doc, role) {
  if (!doc || typeof doc !== "object") return { ok: false, reason: "no document" };
  if (doc.scope !== SCOPE) return { ok: false, reason: "scope is not visualization-only" };
  if (doc.source_sha256 !== PINS[role].sha256) return { ok: false, reason: "source sha256 does not match the registered fixture" };
  if (doc.source_global_project_id !== PROJECT_ID) return { ok: false, reason: "project GlobalId does not match" };
  if (!Array.isArray(doc.elements) || doc.elements.length !== 1) return { ok: false, reason: "expected one element" };
  const el = doc.elements[0];
  if (!el || typeof el.global_id !== "string" || !Array.isArray(el.vertices) || !Array.isArray(el.faces)) return { ok: false, reason: "element malformed" };
  if (el.vertices.length !== 8 || !el.vertices.every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)))
    return { ok: false, reason: "vertices malformed" };
  if (el.faces.length !== 12 || !el.faces.every((f) => Array.isArray(f) && f.length === 3 && f.every((i) => Number.isInteger(i) && i >= 0 && i < 8)))
    return { ok: false, reason: "faces malformed" };
  return { ok: true, reason: "", element: el };
}

// Largest single-coordinate difference between two validated vertex lists (metres).
export function maxVertexDisplacement(a, b) {
  let max = 0;
  for (let i = 0; i < a.length; i++) for (let k = 0; k < 3; k++) max = Math.max(max, Math.abs(a[i][k] - b[i][k]));
  return max;
}

function buildMesh(el, role) {
  const pos = new Float32Array(el.vertices.flat());
  const idx = new Uint32Array(el.faces.flat());
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: COLORS[role], transparent: true, opacity: role === "revised" ? 0.85 : 1, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData = { role, global_id: el.global_id, ifc_class: el.ifc_class || "IfcColumn", name: el.name || "" };
  return mesh;
}

// Reads the backend binding. Any failure to reach, parse or validate it refuses display.
async function fetchBinding() {
  let res;
  try { res = await fetch(BINDING_URL, { cache: "no-store", credentials: "same-origin" }); }
  catch (e) { throw new Error("binding route not reachable"); }
  if (!res.ok) {
    // A 409 whose JSON body says display is not permitted is the held state, shown as held rather than as a fault.
    let body = null;
    if (res.status === 409) { try { body = await res.json(); } catch (e) { body = null; } }
    const err = new Error("binding route returned HTTP " + res.status);
    err.notPermitted = !!(body && body.display_permitted !== true);
    throw err;
  }
  let reply = null;
  try { reply = await res.json(); } catch (e) { throw new Error("binding reply is not valid JSON"); }
  const v = validateBinding(reply);
  if (!v.ok) {
    const err = new Error(v.reason);
    // A reply that is otherwise well formed but does not permit display is shown as held, not as an identity failure.
    err.notPermitted = !!(reply && reply.display_permitted !== true);
    throw err;
  }
  return v.binding;
}

let session = null; // the live viewer session: { alive, timer, clear }. Replaced on every mount.

// The extraction summary is fetched and its bytes hashed against the pin, the same as the geometry files.
async function checkSummary() {
  const res = await fetch(SUMMARY_FILE, { cache: "no-store" });
  if (!res.ok) throw new Error("extraction summary not served (HTTP " + res.status + ")");
  const bytes = await res.arrayBuffer();
  if ((await sha256Bytes(bytes)) !== SUMMARY_SHA256) throw new Error("extraction summary bytes do not match the registered identity");
}

async function loadValidated(role) {
  const res = await fetch(PINS[role].file, { cache: "no-store" });
  if (!res.ok) throw new Error(role + ": geometry not served (HTTP " + res.status + ")");
  const bytes = await res.arrayBuffer();
  // Fail closed: the fetched bytes must match the geometry file pin before anything is parsed or drawn.
  if ((await sha256Bytes(bytes)) !== PINS[role].geometrySha256) throw new Error(role + ": geometry file bytes do not match the registered identity");
  const doc = JSON.parse(new TextDecoder("utf-8").decode(bytes));
  const v = validateExtraction(doc, role);
  if (!v.ok) throw new Error(role + ": " + v.reason);
  return { doc, element: v.element };
}

function heldMessage(container) {
  container.innerHTML = '<p class="warning" role="status"><strong>Model view unavailable.</strong> The binding route does not permit display. No geometry is shown. ' + LABEL + "</p>";
}

// Mounts the viewer into #model-viewer. Fails closed: no geometry is drawn unless display is open AND both identities validate.
function refuse(container, message) {
  container.innerHTML = '<p class="warning" role="alert">No model shown: ' + escapeHtml(message) + ".</p>";
}

function endSession() {
  if (!session) return;
  session.alive = false;
  clearInterval(session.timer);
  if (session.clear) session.clear();
  session = null;
}

export async function mount(container) {
  if (!container) return;
  endSession(); // a new mount replaces any earlier drawing
  container.innerHTML = '<p class="note" role="status">Checking the binding and geometry identities...</p>';
  let base, rev;
  try {
    // Display is driven by the binding route: fetchBinding() returns only a binding whose display_permitted is true.
    await fetchBinding();
    await checkSummary();
    base = await loadValidated("baseline");
    rev = await loadValidated("revised");
  } catch (e) {
    if (e.notPermitted) heldMessage(container);
    else refuse(container, e.message);
    return;
  }
  const mine = { alive: true, timer: null, clear: null };
  session = mine;
  // Re-check the binding while the model is shown. If it stops validating, drawn geometry is cleared and the view refuses.
  mine.timer = setInterval(async () => {
    try { await fetchBinding(); }
    catch (e) {
      if (session !== mine) return;
      endSession();
      refuse(container, "the binding is no longer valid (" + e.message + ")");
    }
  }, RECHECK_MS);
  const disp = maxVertexDisplacement(base.element.vertices, rev.element.vertices);
  container.innerHTML =
    '<p class="warning" role="note"><strong>' + escapeHtml(LABEL) + "</strong></p>" +
    '<div class="viewer-controls">' +
    '<button type="button" class="btn" data-view="baseline" aria-pressed="true">Baseline</button>' +
    '<button type="button" class="btn" data-view="revised" aria-pressed="false">Revised</button>' +
    '<button type="button" class="btn" data-view="side" aria-pressed="false">Side by side (offset for viewing only)</button>' +
    '<button type="button" class="btn" data-view="fit">Fit to view</button></div>' +
    '<div class="viewer-stage" style="height:420px;position:relative"></div>' +
    '<p id="viewer-readout" class="note" role="status" aria-live="polite">Select an element to see its IFC GlobalId.</p>' +
    '<table class="status"><thead><tr><th>Version</th><th>Source file</th><th>SHA-256</th><th>Elements</th></tr></thead><tbody>' +
    "<tr><td>Baseline</td><td>" + escapeHtml(PINS.baseline.label) + "</td><td><code>" + escapeHtml(base.doc.source_sha256) + "</code></td><td>" + base.doc.elements.length + "</td></tr>" +
    "<tr><td>Revised</td><td>" + escapeHtml(PINS.revised.label) + "</td><td><code>" + escapeHtml(rev.doc.source_sha256) + "</code></td><td>" + rev.doc.elements.length + "</td></tr></tbody></table>" +
    '<p class="note">IfcProject GlobalId ' + escapeHtml(PROJECT_ID) + ". " + escapeHtml(DISPLACEMENT_TEXT) +
    " Changed vertex: fourth vertex (index 3, zero-based). Measured maximum coordinate difference: " + disp.toFixed(7) + " m.</p>";
  const stage = container.querySelector(".viewer-stage");
  const readout = container.querySelector("#viewer-readout");
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf6f7f9);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 200);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(-4, -6, 8); scene.add(sun);
  const grid = new THREE.GridHelper(8, 16, 0xcfd5de, 0xe3e7ee); grid.rotation.x = Math.PI / 2; scene.add(grid);

  const meshes = { baseline: buildMesh(base.element, "baseline"), revised: buildMesh(rev.element, "revised") };
  // Side-by-side offsets the revised model by 2 m for viewing only. Positions are labelled and never used as geometry.
  meshes.revised.position.x = 0;
  scene.add(meshes.baseline, meshes.revised);
  // Clears drawn geometry and stops the render loop. Used when the binding stops validating or the viewer is replaced.
  mine.clear = function () {
    [meshes.baseline, meshes.revised].forEach((m) => { scene.remove(m); m.geometry.dispose(); m.material.dispose(); });
    renderer.dispose();
    if (renderer.domElement && renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
  };
  let view = "baseline";
  function applyView(v) {
    view = v;
    meshes.baseline.visible = v === "baseline" || v === "side";
    meshes.revised.visible = v === "revised" || v === "side";
    meshes.revised.position.x = v === "side" ? 2 : 0;
    container.querySelectorAll("[data-view]").forEach((b) => {
      const on = b.getAttribute("data-view") === v;
      if (b.getAttribute("data-view") !== "fit") b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    fit();
  }
  function fit() {
    const box = new THREE.Box3();
    if (meshes.baseline.visible) box.expandByObject(meshes.baseline);
    if (meshes.revised.visible) box.expandByObject(meshes.revised);
    const c = box.getCenter(new THREE.Vector3()); const size = box.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z, 0.5);
    controls.target.copy(c);
    camera.position.set(c.x + r * 1.6, c.y - r * 2.2, c.z + r * 1.1);
    camera.near = r / 100; camera.far = r * 100; camera.updateProjectionMatrix();
    controls.update();
  }
  container.addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest("[data-view]");
    if (!b) return;
    const v = b.getAttribute("data-view");
    if (v === "fit") fit(); else applyView(v);
  });
  const ray = new THREE.Raycaster(); const ptr = new THREE.Vector2();
  renderer.domElement.addEventListener("click", (ev) => {
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    const hit = ray.intersectObjects([meshes.baseline, meshes.revised].filter((m) => m.visible), false)[0];
    if (!hit) { readout.textContent = "No element under the pointer."; return; }
    const u = hit.object.userData;
    readout.textContent = "Element: " + u.ifc_class + " " + u.name + ", IFC GlobalId " + u.global_id + ", version " + u.role +
      " (identifier only; no assessment)";
  });
  function resize() {
    if (session !== mine || !mine.alive) return;
    const w = stage.clientWidth || 600; const h = stage.clientHeight || 420;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize);
  resize();
  applyView("baseline");
  (function loop() {
    if (session !== mine || !mine.alive) return;
    controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop);
  })();
}

function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

window.PMIViewer = { mount: mount, validateExtraction: validateExtraction, validateBinding: validateBinding, maxVertexDisplacement: maxVertexDisplacement };
document.dispatchEvent(new CustomEvent("pmi-viewer-ready"));
