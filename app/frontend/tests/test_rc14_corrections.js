"use strict";
// RC14 corrections. F01: a chosen IFC file is not read, hashed or sent before the person confirms the declaration; a cancelled or
// incomplete declaration reads nothing. F02: calendar durations keep their minutes. Synthetic data only.
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), crypto = require("node:crypto");
let n = 0; const check = (name, ok) => { if (!ok) throw Error("FAILED " + name); n++; };
const load = (win, f) => vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), win);
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const on = {}, log = [];
const win = { console, btoa: s => Buffer.from(s, "latin1").toString("base64"), setInterval() {}, setTimeout() {}, confirm: () => true,
  document: { addEventListener(k, f) { (on[k] = on[k] || []).push(f); }, getElementById: () => null, querySelector: () => null, activeElement: null } };
win.window = win;
// Any FileReader use counts as a read.
win.FileReader = function () { log.push("FileReader"); this.readAsDataURL = this.readAsArrayBuffer = this.readAsText = function () { log.push("read"); }; };
// The upload: the request body is kept, and the server answers 201.
const sent = [];
win.XMLHttpRequest = function () { const x = this; x.upload = {}; x.open = () => {}; x.setRequestHeader = () => {}; x.send = (t) => { sent.push(JSON.parse(t)); log.push("send"); x.status = 201; x.responseText = JSON.stringify({ status: "stored" }); x.onload(); }; };
let revs = [];
win.PMIAdapters = { ifcLive: () => true, validIfcProjectId: x => /^\w+$/.test(x), compareLast: () => null, opsState: () => null, generationLast: () => null, concreteLast: () => null, ifcHistoryLast: () => null, evidenceState: () => "IDLE",
  revisionMeshLast: () => null, scheduleBasis: () => "concrete", activeProject: () => ({ id: "P" }), ifcHistory: async () => ({ http: 200 }),
  sha256HexBytes: async (buf) => { log.push("hash"); return crypto.createHash("sha256").update(Buffer.from(buf)).digest("hex"); } };
win.PMIRender = { esc, projectIdentifier: () => "P", baselineWarning: () => "", storedLatest: role => revs.find(r => r.role === role) || null, money: v => "EUR " + v, duration: m => m + " min", model: () => 'TOP<div class="upload-grid">CARDS</div>', showPage() {} };
vm.createContext(win); load(win, "insight.js"); load(win, "intake.js");
const R = win.PMIRender, I = R.intake, K = R.insight;
const fire = (k, target) => (on[k] || []).forEach(f => f({ target, preventDefault() {} }));
const CONTENT = Buffer.from("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('0STO4akPrJMfr9CvOv6O2I',$,$,$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n", "latin1");
// A browser File: every way of reading it is recorded.
const file = (name, bytes) => ({ name, size: bytes.length,
  arrayBuffer: async () => { log.push("arrayBuffer"); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length); },
  text: async () => { log.push("text"); return bytes.toString("latin1"); }, stream: () => { log.push("stream"); return null; },
  slice: () => { log.push("slice"); return file(name, bytes); } });
const reads = () => log.filter(x => x !== "send").length;
const settle = () => new Promise(r => setImmediate(r));

(async () => {
  /* ---------- F01: choose, then confirm, then read ---------- */
  check("choosing a file only holds it", I.take(file("model.ifc", CONTENT)) === true && reads() === 0 && sent.length === 0);
  const held = I.pending();
  check("held by name, size and role only", held && held.name === "model.ifc" && held.size === CONTENT.length && held.role === "baseline" && Object.keys(held).sort().join() === "name,role,size");
  let card = I.card("P");
  check("the card says the file has not been read and shows no SHA-256 yet", card.includes("This file has not been read") && card.includes("model.ifc") && !card.includes(crypto.createHash("sha256").update(CONTENT).digest("hex")) && !card.includes("0STO4akPrJMfr9CvOv6O2I") && !card.includes("IFC4"));
  check("the card keeps the disclaimer, the statement, five purposes and a way to cancel", card.includes(">Names are typed declarations and are not independently verified.<") && card.includes("I confirm that I am authorized to provide this file for the selected internal PMI project operations.") && (card.match(/name="scope"/g) || []).length === 5 && card.includes("data-intake-cancel") && /id="auth-sure"(?![^>]*checked)/.test(card));

  // Incomplete declarations: nothing is read.
  await I.authorize(); await settle();
  check("no name: refused, nothing read or sent", reads() === 0 && sent.length === 0 && I.card("P").includes("Enter a first name and a last name."));
  fire("input", { id: "auth-name", value: "Test" }); await I.authorize(); await settle();
  check("one word is not a full name: nothing read", reads() === 0 && sent.length === 0);
  fire("input", { id: "auth-name", value: "Test Person" }); await I.authorize(); await settle();
  check("no confirmation ticked: refused, nothing read or sent", reads() === 0 && sent.length === 0 && I.card("P").includes("Tick the confirmation first."));
  fire("input", { id: "auth-sure", checked: true });
  const form = { id: "authorize-files", querySelectorAll: () => [], classList: { contains: () => false } };
  fire("input", { name: "scope", value: "geometry", checked: false, form });
  await I.authorize(); await settle();
  check("no purpose: refused, nothing read or sent", reads() === 0 && sent.length === 0 && I.card("P").includes("Choose at least one purpose."));
  fire("input", { name: "scope", value: "cost_time", checked: true, form });

  // Cancel: the file is let go unread.
  I.cancel();
  check("cancel reads nothing, sends nothing and drops the file", reads() === 0 && sent.length === 0 && I.pending() === null && !I.card("P"));
  check("after cancel the confirm button has nothing to send", await I.authorize().then(() => reads() === 0 && sent.length === 0));

  // Refused before holding: other formats, empty and oversized files are judged by name and size alone.
  for (const f of [file("model.rvt", CONTENT), file("model.ifczip", CONTENT), file("empty.ifc", Buffer.alloc(0)), Object.assign(file("big.ifc", CONTENT), { size: 13 * 1048576 })]) check(f.name + " refused unread", I.take(f) === false && reads() === 0 && I.pending() === null);
  check("a revision needs a baseline: refused unread", I.take(file("rev.ifc", CONTENT), "revised") === false && reads() === 0);

  // Confirmed: the bytes are read once, hashed, and sent with the declaration bound to that hash.
  I.take(file("model.ifc", CONTENT));
  fire("input", { id: "auth-name", value: "Test Person" }); fire("input", { id: "auth-sure", checked: true });
  check("still nothing read before the confirmation", reads() === 0 && sent.length === 0);
  await I.authorize(); await settle();
  check("read once after the confirmation, then hashed, then sent", log.join() === "arrayBuffer,hash,send");
  const body = sent[0], a = body && body.authorization;
  check("the upload carries the declaration", a && a.confirmed === true && a.authorized_by === "Test Person" && a.scopes.join() === "geometry,comparison,quantities,schedules,cost_time" && Object.keys(a).sort().join() === "authorized_by,confirmed,file_sha256,scopes");
  check("the declaration is bound to the SHA-256 of the bytes sent", a.file_sha256 === crypto.createHash("sha256").update(CONTENT).digest("hex") && Buffer.from(body.content_base64, "base64").equals(CONTENT));
  check("the file is not held after sending", I.pending() === null);
  check("no FileReader, slice or text read anywhere", !log.some(x => x === "FileReader" || x === "slice" || x === "text"));

  /* ---------- F01: the other entry points do not read before the declaration ---------- */
  const app = fs.readFileSync(path.join(__dirname, "../js/app.js"), "utf8"), intake = fs.readFileSync(path.join(__dirname, "../js/intake.js"), "utf8");
  check("intake.js reads a file only in deliver()", (intake.match(/arrayBuffer\(|\.slice\(0, 65536\)|readAsDataURL|FileReader|\.text\(\)/g) || []).length === 1 && /async function deliver[\s\S]*?arrayBuffer\(/.test(intake));
  // RC15: the duplicate upload forms are gone. The only file input for IFC is in "Import a model"; model cards open it with a role.
  const render = fs.readFileSync(path.join(__dirname, "../js/render.js"), "utf8");
  check("RC15: one IFC upload interface, no other IFC file input in the model pages", !/id="ifc-upload-form"|id="ifc-card-|name="ifc" accept/.test(render) && !/ifc-upload-form|ifc-card-/.test(app) && (render.match(/type="file" name="file" accept=".ifc"/g) || []).length === 0 && /id="intake-file"/.test(intake));
  check("RC15: model cards only open the import card, they send and read nothing", (render.match(/data-intake-pick=/g) || []).length === 1 && /data-intake-pick/.test(intake) && (app.match(/R\.intake\.take\(/g) || []).length === 0 && !/A\.ifcUpload\(/.test(app));
  check("RC15: the removed upload form left no file description or read helper behind", !/describeIfcFile/.test(app));
  check("RC15: app.js no longer reads a local file for recording (identify and local forms removed)", (app.match(/arrayBuffer\(/g) || []).length === 0 && !/identify\(|localDeclaration\(/.test(app));

  /* ---------- F02: calendar durations keep their minutes ---------- */
  const S = K.span;
  for (const [min, text] of [[1545, "1 day 1 h 45 min"], [105, "1 h 45 min"], [2880, "2 days"], [1440, "1 day"], [180, "3 h"], [45, "45 min"], [0, "0 min"], [14865, "10 days 7 h 45 min"], [1470, "1 day 30 min"], [-1545, "1 day 1 h 45 min"]]) check(min + " min reads " + text, S(min) === text);
  check("working time still uses R.duration, not span", /Calendar time between two dates\. Working time uses R\.duration\./.test(fs.readFileSync(path.join(__dirname, "../js/insight.js"), "utf8")));
  console.log("test_rc14_corrections: " + n + " checks passed");
})().catch(e => { console.error(e); process.exit(1); });
