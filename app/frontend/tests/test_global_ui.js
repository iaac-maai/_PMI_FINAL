"use strict";
// Global experience layer: structure checks that need no browser. Behaviour is covered by the browser verification (global_verify).
const fs = require("fs"), path = require("path"), assert = require("assert");
const root = path.join(__dirname, ".."), html = fs.readFileSync(path.join(root, "index.html"), "utf8"), css = fs.readFileSync(path.join(root, "css", "global.css"), "utf8"), nav = fs.readFileSync(path.join(root, "js", "spatial_nav.js"), "utf8");
const items = [...html.matchAll(/<a href="#(\w+)" data-nav="(\w+)"/g)].map((m) => m[2]);
assert.strictEqual(items[0], "projects", "Projects is the first Explore item"); assert.ok(items.indexOf("projects") < items.indexOf("spatial"));
assert.ok(!items.includes("overview"), "no Overview in the sidebar"); assert.deepStrictEqual(items.slice().sort(), ["construction", "decision", "model", "pm", "predictive", "projects", "raci", "spatial"]);
assert.ok(/groups|GROUPS/.test(nav) && /explore: \["projects", "spatial", "model"\]/.test(nav));
assert.ok(html.indexOf("css/global.css") > html.indexOf("css/spatial.css"), "global.css loads last"); assert.ok(html.indexOf("js/global_ui.js") > html.indexOf("js/spatial_nav.js"));
assert.ok(/sb-collapsed/.test(css) && /border-left: 2px solid/.test(css), "collapse and thin indicator present");
assert.ok(!/border-radius:\s*(999px|12px|16px)[^;]*;[^}]*\.sb-group a\.active/.test(css), "no pill on the active item");
["PMI is a research prototype", "About these results"].forEach((s) => assert.ok(html.includes(s), "disclosure kept: " + s));
console.log("test_global_ui: all checks passed");
