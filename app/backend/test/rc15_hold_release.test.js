"use strict";
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto");
const fa = require("../src/file_authorization");
const sha = function (b) { return crypto.createHash("sha256").update(b).digest("hex"); };
test("HOLD is released only for the exact SHA-256 named in hold_release.json", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hr-")), old = process.env.PMI_GENERATION_INPUTS_DIR;
  try {
    const held = Buffer.from("ISO-10303-21;\nHEADER;\nFILE_NAME('Malaga_ANGELO_x.ifc');\nENDSEC;\n"), other = Buffer.from("ISO-10303-21;\nHEADER;\nFILE_NAME('Malaga_other.ifc');\nENDSEC;\n");
    process.env.PMI_GENERATION_INPUTS_DIR = dir;
    assert.equal(fa.released(sha(held)), false, "no release file: nothing released");
    assert.equal(fa.processable("Malaga_ANGELO_x.ifc", held, "IFC4").reason_code, "FILE_ON_HOLD");
    fs.writeFileSync(path.join(dir, "hold_release.json"), JSON.stringify({ schema: "pmi-hold-release/1", releases: [{ sha256: sha(held) }] }));
    assert.equal(fa.released(sha(held)), true);
    assert.equal(fa.processable("Malaga_ANGELO_x.ifc", held, "IFC4"), null, "the released file passes");
    assert.equal(fa.processable("Malaga_other.ifc", other, "IFC4").reason_code, "FILE_ON_HOLD", "another MALAGA file stays on HOLD");
    assert.equal(fa.released("not a hash"), false);
  } finally { if (old === undefined) delete process.env.PMI_GENERATION_INPUTS_DIR; else process.env.PMI_GENERATION_INPUTS_DIR = old; }
});
