/* PMI R2 - SVG chart primitives (no dependencies). Every chart has hover tooltips, direct labels and a table view. */
(function (root) {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var tip;

  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function text(parent, x, y, str, cls, anchor) {
    var t = el("text", { x: x, y: y, class: cls || "ax-label", "text-anchor": anchor || "start" }, parent);
    t.textContent = str; return t;
  }
  function fmt(v, d) { return (v > 0 && d === "signed" ? "+" : "") + Number(v).toFixed(typeof d === "number" ? d : 2); }
  function niceStep(v) { var p = Math.pow(10, Math.floor(Math.log10(v))); var n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
  function niceMax(v) { var s = niceStep(v / 5); return Math.ceil(v / s) * s; }
  function ticks(lo, hi, n) { var step = niceStep((hi - lo) / n); var out = []; for (var v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6)); return out; }

  function tooltip() {
    if (!tip) { tip = document.createElement("div"); tip.className = "chart-tip"; tip.setAttribute("role", "tooltip"); document.body.appendChild(tip); }
    return tip;
  }
  function hover(node, html) {
    node.setAttribute("tabindex", "0");
    function show(e) {
      var t = tooltip(); t.innerHTML = html; t.style.display = "block";
      var r = node.getBoundingClientRect();
      var x = e && e.clientX != null ? e.clientX : r.left + r.width / 2, y = e && e.clientY != null ? e.clientY : r.top;
      t.style.left = Math.min(window.innerWidth - t.offsetWidth - 8, x + 12) + "px";
      t.style.top = Math.max(8, y - t.offsetHeight - 10) + "px";
    }
    function hide() { tooltip().style.display = "none"; }
    node.addEventListener("mousemove", show); node.addEventListener("mouseleave", hide);
    node.addEventListener("focus", show); node.addEventListener("blur", hide);
  }
  function svgFor(container, h) {
    container.innerHTML = "";
    var w = Math.max(280, container.clientWidth || 600);
    var svg = el("svg", { viewBox: "0 0 " + w + " " + h, width: "100%", height: h, class: "chart-svg", role: "img" }, container);
    return { svg: svg, w: w, h: h };
  }

  /** Horizontal bars: rows [{label,value,color,note}] */
  function hbar(container, o) {
    var rowH = 34, top = 8, left = Math.min(220, (container.clientWidth || 600) * 0.38), right = 64;
    var S = svgFor(container, top + o.rows.length * rowH + 30), svg = S.svg, w = S.w;
    svg.setAttribute("aria-label", o.title);
    var max = niceMax(Math.max.apply(null, o.rows.map(function (r) { return r.value; })) * 1.05);
    var x = function (v) { return left + (w - left - right) * v / max; };
    ticks(0, max, 5).forEach(function (t) {
      el("line", { x1: x(t), x2: x(t), y1: top, y2: S.h - 24, class: "grid" }, svg);
      text(svg, x(t), S.h - 8, t, "ax-tick", "middle");
    });
    text(svg, w - 2, S.h - 8, o.unit, "ax-unit", "end");
    o.rows.forEach(function (r, i) {
      var y = top + i * rowH;
      text(svg, left - 10, y + rowH / 2 + 4, r.label, "ax-label", "end");
      var g = el("g", { class: "mark", "data-key": r.key }, svg);
      el("rect", { x: left, y: y + 7, width: Math.max(1, x(r.value) - left), height: rowH - 16, rx: 3, fill: r.color }, g);
      el("rect", { x: 0, y: y, width: w, height: rowH, fill: "transparent" }, g);
      text(svg, x(r.value) + 6, y + rowH / 2 + 4, fmt(r.value, o.decimals), "val-label", "start");
      hover(g, "<b>" + r.label + "</b><br>" + fmt(r.value, o.decimals) + " " + o.unit + (r.note ? "<br><span>" + r.note + "</span>" : ""));
    });
    el("line", { x1: left, x2: left, y1: top, y2: S.h - 24, class: "axis" }, svg);
  }

  /** Grouped vertical bars: groups [{label,sub}], series [{key,label,color,values[]}] */
  function grouped(container, o) {
    var S = svgFor(container, 300), svg = S.svg, w = S.w, left = 46, right = 12, top = 14, bottom = 52;
    svg.setAttribute("aria-label", o.title);
    var all = []; o.series.forEach(function (s) { all = all.concat(s.values); });
    var max = niceMax(Math.max.apply(null, all) * 1.08);
    var y = function (v) { return S.h - bottom - (S.h - bottom - top) * v / max; };
    ticks(0, max, 5).forEach(function (t) {
      el("line", { x1: left, x2: w - right, y1: y(t), y2: y(t), class: "grid" }, svg);
      text(svg, left - 6, y(t) + 4, t, "ax-tick", "end");
    });
    text(svg, 4, top - 2, o.unit, "ax-unit", "start");
    var gw = (w - left - right) / o.groups.length, n = o.series.length, bw = Math.min(26, (gw - 16) / n - 2);
    o.groups.forEach(function (gr, gi) {
      var gx = left + gi * gw + (gw - n * (bw + 2)) / 2;
      text(svg, left + gi * gw + gw / 2, S.h - bottom + 18, gr.label, "ax-label", "middle");
      if (gr.sub) text(svg, left + gi * gw + gw / 2, S.h - bottom + 33, gr.sub, "ax-tick", "middle");
      o.series.forEach(function (s, si) {
        var v = s.values[gi], bx = gx + si * (bw + 2);
        var g = el("g", { class: "mark", "data-key": s.key + "-" + gi }, svg);
        el("rect", { x: bx, y: y(v), width: bw, height: Math.max(1, y(0) - y(v)), rx: 3, fill: s.color }, g);
        el("rect", { x: bx - 1, y: top, width: bw + 2, height: S.h - bottom - top, fill: "transparent" }, g);
        hover(g, "<b>" + s.label + "</b><br>" + gr.label + (gr.sub ? " (" + gr.sub + ")" : "") + "<br>" + fmt(v, 2) + " " + o.unit);
      });
    });
    el("line", { x1: left, x2: w - right, y1: y(0), y2: y(0), class: "axis" }, svg);
  }

  /** Forest plot for paired contrasts with 95% CIs. rows [{label,est,lo,hi,note}] */
  function forest(container, o) {
    var rowH = 46, top = 26, left = Math.min(200, (container.clientWidth || 600) * 0.34), right = 30;
    var S = svgFor(container, top + o.rows.length * rowH + 44), svg = S.svg, w = S.w;
    svg.setAttribute("aria-label", o.title);
    var lo = Math.min.apply(null, o.rows.map(function (r) { return r.lo; })), hi = Math.max.apply(null, o.rows.map(function (r) { return r.hi; }));
    lo = Math.floor(Math.min(lo, 0) - 1); hi = Math.ceil(Math.max(hi, 0) + 1);
    var x = function (v) { return left + (w - left - right) * (v - lo) / (hi - lo); };
    ticks(lo, hi, 6).forEach(function (t) {
      el("line", { x1: x(t), x2: x(t), y1: top - 6, y2: S.h - 30, class: "grid" }, svg);
      text(svg, x(t), S.h - 14, fmt(t, 0), "ax-tick", "middle");
    });
    el("line", { x1: x(0), x2: x(0), y1: top - 10, y2: S.h - 30, class: "zero" }, svg);
    text(svg, x(0) - 6, top - 12, "← favours GraphSAGE", "ax-tick", "end");
    text(svg, w - 2, top - 12, "favours control →", "ax-tick", "end");
    text(svg, w - right, S.h - 1, o.unit, "ax-unit", "end");
    o.rows.forEach(function (r, i) {
      var yy = top + i * rowH + rowH / 2;
      text(svg, left - 12, yy - 2, r.label, "ax-label", "end");
      text(svg, left - 12, yy + 13, r.sub, "ax-tick", "end");
      var g = el("g", { class: "mark", "data-key": r.key }, svg);
      var spans = r.lo < 0 && r.hi > 0;
      el("line", { x1: x(r.lo), x2: x(r.hi), y1: yy, y2: yy, class: "ci-line" }, g);
      el("line", { x1: x(r.lo), x2: x(r.lo), y1: yy - 7, y2: yy + 7, class: "ci-line" }, g);
      el("line", { x1: x(r.hi), x2: x(r.hi), y1: yy - 7, y2: yy + 7, class: "ci-line" }, g);
      el(spans ? "rect" : "circle", spans ? { x: x(r.est) - 6, y: yy - 6, width: 12, height: 12, class: "ci-point spans" }
        : { cx: x(r.est), cy: yy, r: 6.5, class: "ci-point" }, g);
      el("rect", { x: left, y: yy - rowH / 2, width: w - left - right, height: rowH, fill: "transparent" }, g);
      hover(g, "<b>GraphSAGE − " + r.label + "</b><br>Estimate " + fmt(r.est, 3) + " days<br>95% CI [" + fmt(r.lo, 3) + ", " + fmt(r.hi, 3) + "]<br>" + r.note +
        "<br><span>" + (spans ? "Interval spans zero: criterion not met" : "Interval entirely negative") + "</span>");
    });
  }

  /** Dot strip: rows [{label,color,points:[{v,tip}]}] */
  function strip(container, o) {
    var rowH = 40, top = 10, left = Math.min(200, (container.clientWidth || 600) * 0.34), right = 24;
    var S = svgFor(container, top + o.rows.length * rowH + 34), svg = S.svg, w = S.w;
    svg.setAttribute("aria-label", o.title);
    var all = []; o.rows.forEach(function (r) { r.points.forEach(function (p) { all.push(p.v); }); });
    var lo = o.min != null ? o.min : 0, hi = niceMax(Math.max.apply(null, all) * 1.05);
    var x = function (v) { return left + (w - left - right) * (v - lo) / (hi - lo); };
    ticks(lo, hi, 6).forEach(function (t) {
      el("line", { x1: x(t), x2: x(t), y1: top, y2: S.h - 26, class: "grid" }, svg);
      text(svg, x(t), S.h - 10, t, "ax-tick", "middle");
    });
    text(svg, w - 2, S.h - 10, o.unit, "ax-unit", "end");
    o.rows.forEach(function (r, i) {
      var yy = top + i * rowH + rowH / 2;
      text(svg, left - 12, yy + 4, r.label, "ax-label", "end");
      el("line", { x1: left, x2: w - right, y1: yy, y2: yy, class: "grid" }, svg);
      r.points.forEach(function (p, k) {
        var jitter = ((k % 5) - 2) * 3.2;
        var c = el("circle", { cx: x(p.v), cy: yy + jitter, r: 5, fill: r.color, class: "dot" }, svg);
        hover(c, p.tip);
      });
    });
  }

  function table(container, headers, rows, caption) {
    var h = "<table class='data-table'>" + (caption ? "<caption>" + caption + "</caption>" : "") + "<thead><tr>" +
      headers.map(function (x) { return "<th scope='col'>" + x + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (r) { return "<tr>" + r.map(function (c, i) { return i === 0 ? "<th scope='row'>" + c + "</th>" : "<td>" + c + "</td>"; }).join("") + "</tr>"; }).join("") +
      "</tbody></table>";
    container.innerHTML = h;
  }

  root.PMI_R2 = root.PMI_R2 || {};
  root.PMI_R2.charts = { hbar: hbar, grouped: grouped, forest: forest, strip: strip, table: table, fmt: fmt };
})(window);
