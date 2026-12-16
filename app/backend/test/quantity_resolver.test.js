"use strict";
// RC14 quantity resolution: analytical reference tests. Synthetic IFC4 files are built in a temporary folder (fixtures/make_quantity_fixtures.py);
// every expected volume below is worked out by hand from the dimensions written there, independently of the resolver's code.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { spawnSync } = require("node:child_process");
const PY = process.env.PMI_COMPARE_PYTHON || "", RESOLVER = path.join(__dirname, "..", "src", "ifc_quantity_resolver.py"), MAKE = path.join(__dirname, "fixtures", "make_quantity_fixtures.py");
const skip = !PY || !fs.existsSync(PY) ? "python with ifcopenshell not available" : false;
const FT = 0.3048;

let dir, files = {};
function load(name) {
  if (files[name]) return files[name];
  const r = spawnSync(PY, ["-I", "-B", RESOLVER, path.join(dir, name + ".ifc")], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout), names = JSON.parse(spawnSync(PY, ["-I", "-B", "-c", "import ifcopenshell,json,sys;m=ifcopenshell.open(sys.argv[1]);print(json.dumps({e.GlobalId:e.Name for e in m.by_type('IfcElement')}))", path.join(dir, name + ".ifc")], { encoding: "utf8" }).stdout);
  const byName = {};
  Object.keys(out.elements).forEach(function (g) { byName[names[g]] = out.elements[g]; });
  return (files[name] = { out: out, e: byName });
}
const near = function (actual, expected, label) { assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), label + ": " + actual + " != " + expected); };

test.before(function () {
  if (skip) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-qty-"));
  const r = spawnSync(PY, ["-I", "-B", MAKE, dir], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});
test.after(function () { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

test("supported geometry matches the analytical reference volume", { skip }, function () {
  const { e, out } = load("metre");
  assert.equal(out.units.length_to_m, 1);
  const ref = {
    COL_RECT: 0.3 * 0.5 * 3.0, // rectangular column
    BEAM_RECT: 0.25 * 0.4 * 5.0, // rectangular beam lying along X
    SLAB_L: (6 * 2 + 2 * 2) * 0.2, // L-shaped slab
    FOOTING_RECT: 1.5 * 1.5 * 0.6, // pad footing
    COL_ROTATED: 0.3 * 0.5 * 3.0, // turned 30 degrees and tilted 10 degrees: a rigid move keeps the volume
    BEAM_SLOPED: 0.2 * 0.5 * 5.0 * 0.8, // extruded along (0, 0.6, 0.8): area x depth x cos
    COL_CIRCLE: Math.PI * 0.2 * 0.2 * 3.0,
    MAPPED_SCALE_2: 0.3 * 0.5 * 3.0 * 8, // shared shape at uniform scale 2
  };
  Object.keys(ref).forEach(function (k) {
    assert.equal(e[k].source, "GEOMETRY", k);
    assert.equal(e[k].boundary, "NET", k);
    assert.equal(e[k].unit, "m3", k);
    near(e[k].volume_m3, ref[k], k);
    near(e[k].geometry.gross_m3, ref[k], k + " gross");
    assert.ok(Math.abs(e[k].geometry.kernel_gross_m3 - ref[k]) <= 0.01 * ref[k], k + " kernel check");
    assert.match(e[k].method, /no openings, so net equals gross/);
  });
});

test("openings: net and gross are kept apart; only measurable openings are deducted", { skip }, function () {
  const { e } = load("metre"), gross = 6 * 4 * 0.2;
  near(e.SLAB_OPENING_FLUSH.geometry.gross_m3, gross, "gross");
  near(e.SLAB_OPENING_FLUSH.volume_m3, gross - 1 * 1 * 0.2, "flush opening");
  assert.match(e.SLAB_OPENING_FLUSH.method, /minus openings inside the element/);
  near(e.SLAB_OPENING_THROUGH.geometry.gross_m3, gross, "gross");
  assert.ok(Math.abs(e.SLAB_OPENING_THROUGH.volume_m3 - (gross - 1 * 2 * 0.2)) <= 1e-6, "opening deeper than the slab: only the part inside is deducted");
  assert.match(e.SLAB_OPENING_THROUGH.method, /part of the openings inside the element/);
  for (const k of ["SLAB_OPENING_MISSES", "SLAB_OPENING_UNSUPPORTED"]) {
    assert.equal(e[k].source, null, k);
    assert.equal(e[k].volume_m3, null, k + ": gross is not given as net");
    assert.equal(e[k].geometry.status, "NET_NOT_ESTABLISHED", k);
    near(e[k].geometry.gross_m3, gross, k + " gross still reported as gross");
  }
});

test("authored quantities: valid ones are kept; missing, conflicting and invalid ones fall to geometry", { skip }, function () {
  const { e } = load("metre");
  assert.equal(e.AUTH_VALID.source, "AUTHORED"); near(e.AUTH_VALID.volume_m3, 0.45, "valid"); assert.equal(e.AUTH_VALID.geometry_check, "AGREES");
  assert.equal(e.AUTH_DIFFERS.source, "AUTHORED"); near(e.AUTH_DIFFERS.volume_m3, 0.6, "authored kept"); assert.equal(e.AUTH_DIFFERS.geometry_check, "DIFFERS");
  assert.equal(e.AUTH_CONFLICT.authored.status, "CONFLICT"); assert.equal(e.AUTH_CONFLICT.source, "GEOMETRY"); near(e.AUTH_CONFLICT.volume_m3, 0.45, "conflict");
  assert.equal(e.AUTH_ZERO.authored.status, "INVALID"); assert.equal(e.AUTH_ZERO.source, "GEOMETRY"); near(e.AUTH_ZERO.volume_m3, 0.45, "zero");
  assert.equal(e.AUTH_ONLY_UNSUPPORTED_GEOMETRY.source, "AUTHORED"); assert.equal(e.AUTH_ONLY_UNSUPPORTED_GEOMETRY.geometry_check, "NOT_CHECKED");
  assert.equal(e.COL_RECT.authored.status, "MISSING");
});

test("unsupported geometry and invalid dimensions give no volume and say why", { skip }, function () {
  const { e } = load("metre");
  const want = { UNSUP_CLIPPED: "GEOMETRY_UNSUPPORTED", UNSUP_TWO_SOLIDS: "SEVERAL_SOLIDS", UNSUP_SELF_INTERSECTING: "PROFILE_SELF_INTERSECTING", MAPPED_NON_UNIFORM: "NON_UNIFORM_SCALE",
    INVALID_ZERO_WIDTH: "INVALID_DIMENSIONS", INVALID_NEGATIVE_DEPTH: "INVALID_DIMENSIONS", INVALID_DIRECTION_IN_PLANE: "INVALID_DIMENSIONS" };
  Object.keys(want).forEach(function (k) {
    assert.equal(e[k].source, null, k); assert.equal(e[k].volume_m3, null, k);
    assert.equal(e[k].reason.geometry, want[k], k); assert.ok(e[k].reason.text, k);
    assert.equal(e[k].geometry.gross_m3, undefined, k + ": no partial number");
  });
});

test("length units: millimetres and feet give cubic metres; authored volumes follow the volume unit", { skip }, function () {
  const mm = load("millimetre");
  assert.equal(mm.out.units.length_to_m, 0.001); assert.equal(mm.out.units.volume_to_m3, 1e-9);
  near(mm.e.MM_COL_RECT.volume_m3, 0.3 * 0.5 * 3.0, "mm column");
  assert.equal(mm.e.MM_AUTH_VALID.source, "AUTHORED"); near(mm.e.MM_AUTH_VALID.volume_m3, 0.45, "450 000 000 mm3"); assert.equal(mm.e.MM_AUTH_VALID.geometry_check, "AGREES");
  near(mm.e.MM_SLAB_OPENING_FLUSH.volume_m3, 6 * 4 * 0.2 - 0.2, "mm opening");
  const ft = load("foot");
  near(ft.out.units.length_to_m, FT, "foot");
  near(ft.e.FT_COL_RECT.volume_m3, 1 * 1 * 10 * FT ** 3, "foot column");
  near(ft.e.FT_FOOTING.volume_m3, 5 * 4 * 2 * FT ** 3, "foot footing");
});

test("the resolver opens only the file it is given and writes nothing", { skip }, function () {
  const harness = "import sys,runpy,os\nseen=[]\nbase=(os.path.normcase(sys.base_prefix),os.path.normcase(sys.prefix))\n" +
    "def hook(ev,args):\n  if ev=='open' and isinstance(args[0],str):\n    p=os.path.normcase(os.path.abspath(args[0]))\n    if not p.startswith(base): seen.append((p,args[1]))\n" +
    "sys.addaudithook(hook)\nsys.argv=[sys.argv[1],sys.argv[2]]\nrunpy.run_path(sys.argv[0],run_name='__main__')\nsys.stderr.write(repr(seen))\n";
  const target = path.join(dir, "metre.ifc"), r = spawnSync(PY, ["-I", "-B", "-c", harness, RESOLVER, target], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, r.stderr);
  const seen = r.stderr.trim();
  const opened = Array.from(seen.matchAll(/\('([^']+)', '([^']*)'\)/g)).map(function (m) { return [m[1].replace(/\\\\/g, "\\"), m[2]]; })
    .filter(function (o) { return path.normalize(o[0]).toLowerCase() !== path.normalize(RESOLVER).toLowerCase(); }); // the script itself, run by the harness
  assert.ok(opened.length >= 1, seen);
  opened.forEach(function (o) { assert.equal(path.normalize(o[0]).toLowerCase(), path.normalize(target).toLowerCase(), "opened " + o[0]); assert.ok(!/[wax+]/.test(o[1]), "write mode " + o[1]); });
});

// ---------- RC15: the three independent findings of verification\RC14_INCREMENTAL.md ----------
test("RC15 finding 1: an explicit volume unit on a quantity is applied or refused, never ignored", { skip }, function () {
  const { e } = load("rc15");
  assert.equal(e.UNIT_MM3.source, "AUTHORED"); near(e.UNIT_MM3.volume_m3, 4 * 3 * 0.5, "6e9 mm3 is 6 m3"); assert.equal(e.UNIT_MM3.geometry_check, "AGREES");
  assert.equal(e.UNIT_WRONG_TYPE.authored.status, "UNIT_UNSUPPORTED"); assert.equal(e.UNIT_WRONG_TYPE.source, "GEOMETRY"); near(e.UNIT_WRONG_TYPE.volume_m3, 6, "refused override falls to geometry");
  assert.equal(e.UNIT_SAME_VALUE_TWO_UNITS.authored.status, "DUPLICATE"); assert.equal(e.UNIT_SAME_VALUE_TWO_UNITS.source, "GEOMETRY");
  assert.equal(e.UNIT_TWO_UNITS_CONFLICT.authored.status, "CONFLICT"); assert.equal(e.UNIT_TWO_UNITS_CONFLICT.source, "GEOMETRY");
  Object.keys(e).forEach(function (k) { if (e[k].source) assert.ok(e[k].volume_m3 < 100, k + ": no implausible volume enters the resolution"); });
});
test("RC15 finding 3: every opening is validated on its own", { skip }, function () {
  const { e } = load("rc15"), gross = 6 * 4 * 0.2;
  assert.equal(e.OPEN2_BOTH_CUT.source, "GEOMETRY"); near(e.OPEN2_BOTH_CUT.volume_m3, gross - 1 * 1 * 0.2 - 2 * 1 * 0.2, "two openings that both cut");
  e.OPEN2_BOTH_CUT.geometry.openings.forEach(function (o) { assert.ok(o.removed_alone_m3 > 0.19, "each opening removes its own volume"); });
  for (const k of ["OPEN2_SECOND_MISSES", "OPEN2_SECOND_UNSUPPORTED"]) {
    assert.equal(e[k].source, null, k); assert.equal(e[k].volume_m3, null, k + ": one unproved opening leaves the net not established");
    assert.equal(e[k].geometry.status, "NET_NOT_ESTABLISHED", k); near(e[k].geometry.gross_m3, gross, k + " gross reported as gross");
  }
  assert.match(e.OPEN2_SECOND_MISSES.geometry.reason, /does not cut the element/);
});

test("RC15: a stair with no body that is made of parts is a container, not a missing quantity", { skip }, function () {
  const { e } = load("container");
  assert.equal(e.STAIR_CONTAINER.source, null, "never given a volume of its own");
  assert.equal(e.STAIR_CONTAINER.volume_m3, null);
  assert.equal(e.STAIR_CONTAINER.container.parts, 2);
  assert.equal(e.STAIR_EMPTY.container, undefined, "no body and no parts: still unresolved, not a container");
  near(e.FLIGHT_A.volume_m3, 1.2 * 3 * 0.15, "its parts keep their own measured volume");
});
