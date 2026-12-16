"use strict";
// Operator command (not an HTTP route). Seals a saved assessment that was computed before seals existed, after its content was confirmed:
//   node src/seal_saved_assessment.js <project_id> <CMP-id> <expected sha256 of current.json> "<how it was confirmed>"
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const persisted = require("./ii_persisted.js");
const [project, cmp, expected, basis] = process.argv.slice(2);
if (!basis || !/^[A-Za-z0-9_-]{1,64}$/.test(project) || !/^CMP-[0-9a-f]{32}$/.test(cmp) || !/^[0-9a-f]{64}$/.test(expected)) { console.error("usage: see the file header"); process.exit(2); }
const dir = path.join(process.env.PMI_IFC_STORE_DIR, project, "information_intelligence", cmp), bytes = fs.readFileSync(path.join(dir, "current.json"));
if (crypto.createHash("sha256").update(bytes).digest("hex") !== expected) { console.error("REFUSED: the file is not the confirmed one"); process.exit(1); }
persisted.writeSeal(dir, JSON.parse(bytes.toString("utf8")).identity.fingerprint, basis, new Date().toISOString());
console.log("sealed " + cmp);
