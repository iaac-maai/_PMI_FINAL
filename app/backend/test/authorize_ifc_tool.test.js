"use strict";
// RC14 F01: the offline tool AUTHORIZE_IFC.cmd (authorize_ifc.py) reads, hashes and checks an IFC file only after the person typed a full name,
// a reason and YES. Unconfirmed or cancelled runs read nothing and list nothing. Synthetic files in a temporary folder; the real list is not touched.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { spawnSync } = require("node:child_process");
const TOOL = path.join(__dirname, "..", "..", "..", "..", "authorize_ifc.py"), PY = process.env.PMI_COMPARE_PYTHON || "";
const skip = !PY || !fs.existsSync(PY) || !fs.existsSync(TOOL) ? "python or authorize_ifc.py not available" : false;
const IFC = "ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('0STO4akPrJMfr9CvOv6O2I',$,$,$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n";
// Runs main() with the given answers. Every read of the file's bytes or text is counted.
const HARNESS = `
import sys, json, pathlib, importlib.util
tool, ifc, listing, answers = sys.argv[1], sys.argv[2], sys.argv[3], json.loads(sys.argv[4])
reads = []
rb, rt, op = pathlib.Path.read_bytes, pathlib.Path.read_text, pathlib.Path.open
def count(f):
    def g(self, *a, **k):
        if str(self).endswith(".ifc"): reads.append(f.__name__)
        return f(self, *a, **k)
    return g
pathlib.Path.read_bytes, pathlib.Path.read_text, pathlib.Path.open = count(rb), count(rt), count(op)
spec = importlib.util.spec_from_file_location("authorize_ifc", tool); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
asked = []
def ask(q):
    asked.append(q); return answers.pop(0) if answers else ""
code = 0
try: m.main(ifc, listing, ask)
except SystemExit as e: code = e.code
print("RESULT " + json.dumps({"code": code, "reads": reads, "asked": len(asked)}))
`;
function run(answers, name, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-authtool-")), f = path.join(dir, name || "model.ifc"), list = path.join(dir, "list.json"), h = path.join(dir, "h.py");
  fs.writeFileSync(f, content === undefined ? IFC : content, "latin1"); fs.writeFileSync(list, '{"allowed":[]}'); fs.writeFileSync(h, HARNESS);
  try {
    const r = spawnSync(PY, ["-I", h, TOOL, f, list, JSON.stringify(answers)], { encoding: "utf8" });
    const line = (r.stdout || "").split("\n").find((l) => l.startsWith("RESULT "));
    assert.ok(line, r.stderr || r.stdout);
    return Object.assign(JSON.parse(line.slice(7)), { listed: JSON.parse(fs.readFileSync(list, "utf8")).allowed, out: r.stdout });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test("no full name, no reason, or no YES: the file is not read and nothing is listed", { skip }, () => {
  for (const answers of [[], ["Test", "Owner of the synthetic file"], ["Test Person", "short"], ["Test Person", "Owner of the synthetic file", "no"], ["Test Person", "Owner of the synthetic file", ""]]) {
    const r = run(answers);
    assert.equal(r.code, 1, JSON.stringify(answers)); assert.deepEqual(r.reads, [], JSON.stringify(answers)); assert.equal(r.listed.length, 0);
    assert.ok(/The file was not read\./.test(r.out) && !/SHA-256:|Schema:/.test(r.out), r.out);
  }
});
test("a HOLD file name or an oversized file is refused from name and size alone", { skip }, () => {
  const held = run(["Test Person", "Owner of the synthetic file", "YES"], "Malaga_tower.ifc");
  assert.equal(held.code, 1); assert.deepEqual(held.reads, []); assert.equal(held.asked, 0);
  const big = run(["Test Person", "Owner of the synthetic file", "YES"], "big.ifc", IFC + " ".repeat(12 * 1024 * 1024));
  assert.equal(big.code, 1); assert.deepEqual(big.reads, []); assert.equal(big.asked, 0);
});
test("after YES the file is read once, checked and listed under the typed name", { skip }, () => {
  const r = run(["Test Person", "Owner of the synthetic file", "YES", ""]);
  assert.equal(r.code, 0); assert.equal(r.reads.filter((x) => x === "read_bytes").length, 1); assert.equal(r.reads[0], "read_bytes"); assert.equal(r.listed.length, 1); // read_bytes opens the file itself
  assert.equal(r.listed[0].programmes, false); assert.ok(r.listed[0].authority.startsWith("Test Person, "));
  assert.ok(/Names are typed declarations and are not independently verified\./.test(r.out));
  const hold = run(["Test Person", "Owner of the synthetic file", "YES", ""], "tower.ifc", IFC.replace("ENDSEC;\nEND", "#2=IFCSITE('x',$,'M\\X2\\00E1\\X0\\laga');\nENDSEC;\nEND"));
  assert.equal(hold.code, 1); assert.equal(hold.listed.length, 0); // HOLD by content, after the confirmation
});
