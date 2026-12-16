// Stored-pair architectural comparison viewer (Model Intelligence). Not the R05 visualization.
// Every drawn element comes from a mesh payload for the exact saved comparison. Colours come from the saved row categories.
// Elements without a mesh are reported as unresolved and are never invented. Nothing here is a qualified assessment.
// The pure core (prepareScene, validateMeshPayload, legend) has no browser or three.js dependency and is tested in node.
import * as THREE from "three";
import { OrbitControls } from "../vendor/three-0.170.0/OrbitControls.js";

export const SCHEMA = "pmi-ifc-mesh/1";
export const CATEGORIES = ["added", "removed", "metadata_only", "modified", "unresolved", "unchanged"];
export const CATEGORY_LABEL = {
  added: "Added", removed: "Removed", metadata_only: "Metadata only",
  modified: "Modified", unresolved: "Unresolved", unchanged: "Unchanged"
};
// Presentation palette only: the category of each row decides which colour it gets.
export const CATEGORY_COLOR = {
  added: 0x173dc9, removed: 0xd9962b, metadata_only: 0x8e6fbf,
  modified: 0xe43b2c, unresolved: 0x7f8c8d, unchanged: 0xc9cfdb
};

const hex = (n) => "#" + n.toString(16).padStart(6, "0");

// Checks one mesh reply against the saved comparison it claims to belong to. Any mismatch refuses the mesh.
export function validateMeshPayload(payload, expect) {
  const fail = (reason) => ({ ok: false, reason: reason });
  if (!payload || typeof payload !== "object") return fail("the mesh reply is not an object");
  if (payload.schema !== SCHEMA) return fail("unexpected mesh schema");
  if (payload.assessment_id !== expect.assessment_id) return fail("mesh belongs to a different assessment");
  if (payload.project_id !== expect.project_id) return fail("mesh belongs to a different project");
  if (payload.side !== expect.side) return fail("mesh is for the other side");
  if (payload.revision_id !== expect.revision_id) return fail("mesh revision identity does not match the saved comparison");
  if (payload.units !== "m") return fail("mesh units are not metres");
  if (!payload.meshes || typeof payload.meshes !== "object") return fail("mesh map is missing");
  for (const gid of Object.keys(payload.meshes)) {
    const m = payload.meshes[gid];
    if (!m || !Array.isArray(m.vertices) || !Array.isArray(m.faces)) return fail("malformed mesh for one element");
    for (const v of m.vertices) {
      if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => Number.isFinite(x))) return fail("non-finite vertex");
    }
    for (const f of m.faces) {
      if (!Array.isArray(f) || f.length !== 3 || !f.every((i) => Number.isInteger(i) && i >= 0 && i < m.vertices.length)) {
        return fail("face index out of range");
      }
    }
  }
  return { ok: true };
}

// Builds the draw list from the saved rows. Rows decide membership and colour; the mesh decides geometry.
// baseline shows rows that exist on the baseline side (removed, modified, metadata_only, unchanged, unresolved with a baseline mesh);
// revised shows rows on the revised side (added, modified, metadata_only, unchanged, unresolved with a revised mesh).
export function prepareScene(rows, meshes) {
  const out = { baseline: [], revised: [], unresolved: [], byGlobalId: {} };
  const list = Array.isArray(rows) ? rows : [];
  for (const r of list) {
    const gid = r.global_id;
    if (typeof gid !== "string") continue;
    const cat = CATEGORIES.indexOf(r.category) >= 0 ? r.category : "unresolved";
    const entry = { globalId: gid, category: cat, ifcClass: r.ifc_class || null, color: CATEGORY_COLOR[cat] };
    out.byGlobalId[gid] = entry;
    const wantBase = cat !== "added";
    const wantRev = cat !== "removed";
    const bm = meshes && meshes.baseline && meshes.baseline.meshes ? meshes.baseline.meshes[gid] : null;
    const rm = meshes && meshes.revised && meshes.revised.meshes ? meshes.revised.meshes[gid] : null;
    if (wantBase && bm) out.baseline.push(Object.assign({ mesh: bm, side: "baseline" }, entry));
    if (wantRev && rm) out.revised.push(Object.assign({ mesh: rm, side: "revised" }, entry));
    const missingBase = wantBase && !bm;
    const missingRev = wantRev && !rm;
    if (missingBase || missingRev) {
      out.unresolved.push({ globalId: gid, category: cat, ifcClass: entry.ifcClass,
        missing: [missingBase ? "baseline" : null, missingRev ? "revised" : null].filter(Boolean) });
    }
  }
  return out;
}

// Legend entries: a class with no rows in this pair is "not present in this pair", never a checked zero.
export function legend(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return CATEGORIES.map((k) => {
    const n = list.filter((r) => r.category === k).length;
    return { category: k, label: CATEGORY_LABEL[k], color: hex(CATEGORY_COLOR[k]),
      count: n, text: n > 0 ? String(n) : "not present in this pair" };
  });
}

// Visibility of unchanged elements: "show", "dim" or "hide". Other categories are always shown.
export function visibleItems(scene, side, unchangedMode) {
  const items = scene[side] || [];
  if (unchangedMode === "show") return items;
  return items.filter((it) => it.category !== "unchanged" || (unchangedMode === "dim"));
}

// ----- three.js rendering (browser only; not exercised by the node tests) -----
export function createView(container, opts) {
  let width = Math.max(1, container.clientWidth);
  const stage = !!(container.dataset && container.dataset.stage); // Explore gives the view the full height of its stage
  const heightFor = w => stage ? Math.max(360, container.clientHeight || 560) : Math.max(232, Math.min(420, Math.round(w * 0.59)));
  let height = heightFor(width);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(global_devicePixelRatio(), 2));
  renderer.setSize(width, height);
  container.innerHTML = "";
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf5f6f8);
  const camera = new THREE.PerspectiveCamera(40, width / height, 0.01, 100000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  const sun = new THREE.DirectionalLight(0xffffff, 0.7);
  sun.position.set(1, 1, 2);
  scene.add(sun);
  const group = new THREE.Group();
  scene.add(group);
  const meshesById = {};
  let mode = "baseline";
  let unchanged = "dim";
  let selected = null;
  let bounds = null;
  let disposed = false;
  // A narrower column needs a new camera aspect, not a stretched canvas.
  const resize = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    const next = container.clientWidth;
    if (disposed || !next || (next === width && (!stage || heightFor(next) === height))) return;
    width = next;
    height = heightFor(width);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (bounds) fitBounds();
  }) : null;
  if (resize) resize.observe(container);

  function clearGroup() {
    while (group.children.length) {
      const m = group.children.pop();
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
    }
    for (const k of Object.keys(meshesById)) delete meshesById[k];
  }

  function addItem(it, offsetX) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(it.mesh.vertices.length * 3);
    it.mesh.vertices.forEach((v, i) => { pos[i * 3] = v[0] + offsetX; pos[i * 3 + 1] = v[1]; pos[i * 3 + 2] = v[2]; });
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(it.mesh.faces.flat());
    g.computeVertexNormals();
    const dim = unchanged === "dim" && it.category === "unchanged";
    const mat = new THREE.MeshStandardMaterial({ color: it.color, transparent: dim, opacity: dim ? 0.35 : 1, side: THREE.DoubleSide });
    const m = new THREE.Mesh(g, mat);
    m.userData.globalId = it.globalId;
    m.userData.category = it.category;
    group.add(m);
    meshesById[it.globalId + "|" + it.side] = m;
  }

  function fitBounds() {
    const box = new THREE.Box3().setFromObject(group);
    if (box.isEmpty()) return;
    bounds = box;
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1);
    // Clear any pending damping motion from an earlier drag first, so the framed position is not drifted by it.
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.target.copy(c);
    // Fit the enclosing sphere inside the narrower field of view, including the foundations.
    const halfAngle = Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.min(1, camera.aspect));
    const distance = 1.04 * r / Math.sin(halfAngle);
    camera.position.set(1.4, -1.8, 1.1).normalize().multiplyScalar(distance).add(c);
    camera.near = r / 100;
    camera.far = r * 100;
    camera.updateProjectionMatrix();
    controls.update();
    controls.enableDamping = damping;
  }

  function setScene(prepared, sideMode) {
    clearGroup();
    mode = sideMode;
    if (container.id === "cmp-viewer") {
      // The application retains the viewing mode across redraws; keep the remounted controls in sync.
      const form = container.ownerDocument.getElementById("cmp-view-form");
      if (form) {
        form.elements.mode.value = mode;
        form.elements.unchanged.value = unchanged;
      }
    }
    const items = mode === "baseline" ? prepared.baseline
      : mode === "revised" ? prepared.revised
      : prepared.baseline.concat(prepared.revised);
    for (const it of items) {
      if (unchanged === "hide" && it.category === "unchanged") continue;
      // Side-by-side offsets the revised model along x for viewing only. No geometry is changed.
      const off = mode === "side-by-side" && it.side === "revised" ? (opts && opts.sideOffset ? opts.sideOffset : 0) : 0;
      addItem(it, off);
    }
    fitBounds();
    if (selected) highlight(selected);
  }

  function highlight(gid) {
    selected = gid;
    for (const k of Object.keys(meshesById)) {
      const m = meshesById[k];
      m.material.emissive = new THREE.Color(m.userData.globalId === gid ? 0x333333 : 0x000000);
    }
  }

  function pick(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(group.children, false)[0];
    if (!hit) return null;
    return { globalId: hit.object.userData.globalId, category: hit.object.userData.category };
  }

  renderer.domElement.addEventListener("click", (ev) => {
    const p = pick(ev);
    if (p && opts && opts.onSelect) {
      highlight(p.globalId);
      const note = container.ownerDocument.getElementById("cmp-picked");
      if (note) note.textContent = "Selected IFC element " + p.globalId + " · " + p.category.replace(/_/g, " ");
      opts.onSelect(p);
    }
  });

  let raf = 0;
  function loop() {
    if (disposed) return;
    controls.update();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  }
  loop();

  return {
    setScene: setScene,
    select: highlight,
    // Colour and opacity per element, without moving the camera. Used by the construction sequence.
    paint: function (style) {
      for (const k of Object.keys(meshesById)) {
        const m = meshesById[k], s = style(m.userData.globalId);
        m.material.color.setHex(s.color);
        m.material.opacity = s.opacity;
        m.material.transparent = s.opacity < 1;
        m.material.depthWrite = s.opacity >= 1;
        m.material.needsUpdate = true;
      }
    },
    setUnchanged: function (m) { unchanged = m; },
    fit: fitBounds,
    dispose: function () {
      disposed = true;
      if (resize) resize.disconnect();
      cancelAnimationFrame(raf);
      controls.dispose();
      clearGroup();
      renderer.dispose();
      // Release the WebGL context now: each re-rendered card creates a new view, and browsers cap live contexts.
      renderer.forceContextLoss();
      container.innerHTML = "";
    },
    bounds: function () { return bounds; }
  };
}

function global_devicePixelRatio() {
  return typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1;
}
