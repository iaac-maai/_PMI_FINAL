/* PMI chart primitives (presentation only). SVG, no dependencies. Every plotted value is a value already computed by the API; nothing is
 * interpolated, smoothed or recalculated. Exact values are in <title> text, in a readout line (hover, focus or click) and printed at the marks. */
(function (global) {
  "use strict";
  var doc = global.document, NS = "http://www.w3.org/2000/svg";
  var COBALT = "#173dc9", GREY = "#9aa5b1", NAVY = "#14204a", RED = "#e43b2c", GRID = "#dfe3ee";
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fmt(v, d) { return Number.isFinite(v) ? (Math.round(v * Math.pow(10, d)) / Math.pow(10, d)).toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: d }) : "n/a"; }
  function step(max, n) { var raw = max / (n || 5), e = Math.pow(10, Math.floor(Math.log10(raw || 1))), f = raw / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; }
  function axisMax(max) { var s = step(max, 5); return Math.max(s, Math.ceil(max / s) * s); }
  function ticks(max) { var s = step(max, 5), t = [], v; for (v = 0; v <= max + 1e-9; v += s) t.push(Math.round(v / s) * s); return t; }
  function legend(items) { return '<p class="pc-legend">' + items.map(function (i) { return '<span><i style="background:' + i[1] + '"></i>' + esc(i[0]) + "</span>"; }).join("") + "</p>"; }
  function wrap(inner, id) { return '<div class="pc" ' + (id ? 'id="' + id + '" ' : "") + '><div class="pc-scroll">' + inner + '</div><p class="pc-readout" aria-live="polite">Hover, focus or select a mark for its exact value.</p></div>'; }

  /* grouped horizontal bars: groups [{label, values:[{v, name}]}], series [[name,color]] on one shared scale */
  function grouped(groups, series, o) {
    var W = 920, L = 120, R = 64, T = 8, bh = 15, gap = 3, gg = 16, gh = series.length * bh + (series.length - 1) * gap, H = T + groups.length * (gh + gg) + 46;
    var mx = 0; groups.forEach(function (g) { g.values.forEach(function (x) { if (Number.isFinite(x.v)) mx = Math.max(mx, x.v); }); }); var AM = axisMax(mx || 1), PW = W - L - R, sx = function (v) { return L + v / AM * PW; };
    var out = ticks(AM).map(function (t) { return '<line x1="' + sx(t) + '" x2="' + sx(t) + '" y1="' + T + '" y2="' + (H - 40) + '" stroke="' + GRID + '"/><text x="' + sx(t) + '" y="' + (H - 24) + '" text-anchor="middle">' + fmt(t, 1) + "</text>"; }).join("");
    groups.forEach(function (g, i) {
      var y0 = T + i * (gh + gg), ro = g.label + " — " + g.values.map(function (x, k) { return series[k][0] + " " + fmt(x.v, 2) + " " + o.unit; }).join(" · ");
      out += '<g class="pc-mark" tabindex="0" data-readout="' + esc(ro) + '"><title>' + esc(ro) + '</title><rect x="0" y="' + (y0 - 4) + '" width="' + W + '" height="' + (gh + 8) + '" fill="transparent"/><text class="pc-lab" x="' + (L - 12) + '" y="' + (y0 + gh / 2 + 4) + '" text-anchor="end">' + esc(g.label) + "</text>";
      g.values.forEach(function (x, k) { var y = y0 + k * (bh + gap), w = Number.isFinite(x.v) ? Math.max(1, sx(x.v) - L) : 0; out += '<rect x="' + L + '" y="' + y + '" width="' + w + '" height="' + bh + '" fill="' + series[k][1] + '"/><text class="pc-val" x="' + (L + w + 6) + '" y="' + (y + bh - 3) + '">' + fmt(x.v, 1) + "</text>"; });
      out += "</g>";
    });
    out += '<line x1="' + L + '" x2="' + L + '" y1="' + T + '" y2="' + (H - 40) + '" stroke="' + NAVY + '"/><text class="pc-axis" x="' + (L + PW / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(o.axis) + "</text>";
    return legend(series.map(function (s) { return [s[0], s[1]]; })) + wrap('<svg class="pc-svg" role="img" aria-label="' + esc(o.aria) + '" viewBox="0 0 ' + W + " " + H + '" width="100%" style="min-width:620px">' + out + "</svg>", o.id);
  }

  /* single-series horizontal bars: items [{l, v, c}] */
  function hbars(items, o) {
    var W = o.W || 920, L = o.labelW || 250, R = 80, T = 6, rh = o.rowH || 30, bh = Math.round(rh * .52), H = T + items.length * rh + 44;
    var mx = 0; items.forEach(function (i) { if (Number.isFinite(i.v)) mx = Math.max(mx, i.v); }); var AM = axisMax(o.max || mx || 1), PW = W - L - R, sx = function (v) { return L + v / AM * PW; };
    var out = ticks(AM).map(function (t) { return '<line x1="' + sx(t) + '" x2="' + sx(t) + '" y1="' + T + '" y2="' + (H - 40) + '" stroke="' + GRID + '"/><text x="' + sx(t) + '" y="' + (H - 24) + '" text-anchor="middle">' + fmt(t, 2) + "</text>"; }).join("");
    items.forEach(function (i, k) {
      var y = T + k * rh, w = Number.isFinite(i.v) ? Math.max(1, sx(i.v) - L) : 0, ro = i.l + ": " + fmt(i.v, o.d === undefined ? 2 : o.d) + " " + o.unit;
      out += '<g class="pc-mark" tabindex="0" data-readout="' + esc(ro) + '"><title>' + esc(ro) + '</title><rect x="0" y="' + y + '" width="' + W + '" height="' + rh + '" fill="transparent"/><text class="pc-lab" x="' + (L - 12) + '" y="' + (y + rh / 2 + 4) + '" text-anchor="end">' + esc(i.l) + '</text><rect x="' + L + '" y="' + (y + (rh - bh) / 2) + '" width="' + w + '" height="' + bh + '" fill="' + (i.c || COBALT) + '"/><text class="pc-val" x="' + (L + w + 6) + '" y="' + (y + rh / 2 + 4) + '">' + fmt(i.v, o.d === undefined ? 2 : o.d) + "</text></g>";
    });
    out += '<line x1="' + L + '" x2="' + L + '" y1="' + T + '" y2="' + (H - 40) + '" stroke="' + NAVY + '"/><text class="pc-axis" x="' + (L + PW / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(o.axis) + "</text>";
    return (o.legend ? legend(o.legend) : "") + wrap('<svg class="pc-svg" role="img" aria-label="' + esc(o.aria) + '" viewBox="0 0 ' + W + " " + H + '" width="100%" style="min-width:560px' + (o.maxW ? ";max-width:" + o.maxW : "") + '">' + out + "</svg>", o.id);
  }

  /* line chart over the points that exist (straight segments only). pts [{x, y, label}], selX highlighted */
  function line(pts, o) {
    var W = 470, H = 290, L = 58, R = 18, T = 30, B = 52, PW = W - L - R, PH = H - T - B;
    var xs = pts.map(function (p) { return p.x; }), x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), my = Math.max.apply(null, pts.map(function (p) { return p.y; })), AM = axisMax(my || 1);
    var sx = function (x) { return L + (x1 === x0 ? PW / 2 : (x - x0) / (x1 - x0) * PW); }, sy = function (y) { return T + PH - y / AM * PH; };
    var out = ticks(AM).map(function (t) { return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + sy(t) + '" y2="' + sy(t) + '" stroke="' + GRID + '"/><text x="' + (L - 8) + '" y="' + (sy(t) + 4) + '" text-anchor="end">' + fmt(t, 1) + "</text>"; }).join("");
    pts.forEach(function (p) { out += '<text x="' + sx(p.x) + '" y="' + (H - B + 18) + '" text-anchor="middle">' + p.x + "</text>"; });
    var sel = pts.filter(function (p) { return p.x === o.selX; })[0];
    if (sel) out += '<line x1="' + sx(sel.x) + '" x2="' + sx(sel.x) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + RED + '" stroke-dasharray="4 3"/>';
    out += '<polyline fill="none" stroke="' + COBALT + '" stroke-width="2" points="' + pts.map(function (p) { return sx(p.x) + "," + sy(p.y); }).join(" ") + '"/>';
    pts.forEach(function (p) {
      var is = sel && p.x === sel.x, ro = o.name + " — " + o.xName + " " + p.x + ": " + fmt(p.y, 2) + " " + o.unit + (is ? " (selected)" : "");
      out += '<g class="pc-mark" tabindex="0" data-readout="' + esc(ro) + '"><title>' + esc(ro) + '</title><circle cx="' + sx(p.x) + '" cy="' + sy(p.y) + '" r="14" fill="transparent"/><circle cx="' + sx(p.x) + '" cy="' + sy(p.y) + '" r="' + (is ? 6 : 3.5) + '" fill="' + (is ? RED : COBALT) + '" stroke="#fff" stroke-width="1.5"/></g>';
    });
    if (sel) out += '<text class="pc-val" x="' + Math.min(W - R - 4, sx(sel.x) + 10) + '" y="' + (sy(sel.y) - 12) + '" fill="' + RED + '" text-anchor="' + (sx(sel.x) > W - 110 ? "end" : "start") + '" style="fill:' + RED + '">' + fmt(sel.y, 1) + "</text>";
    out += '<line x1="' + L + '" x2="' + L + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + NAVY + '"/><line x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '" stroke="' + NAVY + '"/>' +
      '<text class="pc-axis" x="' + (L + PW / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(o.xLabel) + '</text><text class="pc-axis" x="14" y="' + (T + PH / 2) + '" text-anchor="middle" transform="rotate(-90 14 ' + (T + PH / 2) + ')">' + esc(o.yLabel) + "</text>";
    return '<figure class="pc-fig"><figcaption>' + esc(o.title) + '</figcaption><div class="pc-scroll"><svg class="pc-svg" role="img" aria-label="' + esc(o.aria) + '" viewBox="0 0 ' + W + " " + H + '" width="100%" style="min-width:380px">' + out + "</svg></div></figure>";
  }
  function readout(e) {
    var g = e.target && e.target.closest && e.target.closest(".pc-mark"); if (!g) return;
    var pc = g.closest(".pc") || g.closest(".pc-pair"); if (!pc) return; var r = pc.querySelector(".pc-readout"); if (r) r.textContent = g.getAttribute("data-readout");
    pc.querySelectorAll(".pc-mark.on").forEach(function (x) { x.classList.remove("on"); }); g.classList.add("on");
  }
  doc.addEventListener("mouseover", readout); doc.addEventListener("focusin", readout); doc.addEventListener("click", readout);
  global.PMICharts = { grouped: grouped, hbars: hbars, line: line, fmt: fmt, esc: esc, COBALT: COBALT, GREY: GREY, RED: RED };
})(window);
