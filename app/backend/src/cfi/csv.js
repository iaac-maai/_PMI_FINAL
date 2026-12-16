"use strict";
// Minimal RFC 4180 reader. Read-only helper; no dependencies.
function parse(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f); rows.push(row); row = []; f = ""; }
    else if (c !== "\r") f += c;
  }
  if (f.length || row.length) { row.push(f); rows.push(row); }
  const h = rows.shift() || [];
  return rows.filter(function (r) { return r.length > 1 || (r[0] || "") !== ""; }).map(function (r) { const o = {}; h.forEach(function (k, i) { o[k] = r[i] === undefined ? "" : r[i]; }); return o; });
}
module.exports = { parse };
