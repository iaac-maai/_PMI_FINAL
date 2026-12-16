/* PMI host layer for the original Observatory R2 page. The six R2 files are not changed. This script is added to their page by predictive_modes.js.
 * R2's own controller needs protected data files, so the research-only start page does not load it and this script takes its place. It uses the original 3D component to show the network
 * structure that the R2 code itself states, keeps the navigation, and names what is unavailable in every other panel. Research results appear only from the released data file. It makes no model or research value. */
(function (global) {
  "use strict";
  var doc = global.document, R = global.PMI_R2;
  if (!R || R.ready || R.hosted || !R.Network3D) return;
  R.hosted = true;
  var NAMES = ["AreaSite", "BuiltArea", "TowerNum", "TowerHgt", "TowerFlr", "BasementNum", "AreaBase", "UnitNum", "AreaUnit"]; // names and units: R2 js/app.js
  var UNITS = { AreaSite: "area", BuiltArea: "area", TowerNum: "count", TowerHgt: "length", TowerFlr: "count", BasementNum: "count", AreaBase: "area", UnitNum: "count", AreaUnit: "area" };
  var ARMS = [["#7A5AC9", "Ridge α=1"], ["#C9971F", "Median"], ["#1F4E9E", "GraphSAGE"], ["#D64545", "No edges"], ["#00A8AA", "Shuffled edges"]]; // R2 js/app.js
  var SIZES = [9, 16, 8, 1], MODEL = "The model values stay on the computer of their owner and are not available here.", STUDY = "The research results file is waiting for its check and is not available here.";
  var $ = function (id) { return doc.getElementById(id); };
  function make(tag, text, cls) { var e = doc.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
  function put(id, nodes) { var e = $(id); if (!e) return; e.innerHTML = ""; nodes.forEach(function (n) { e.appendChild(n); }); }
  function missing(what, why) { var p = make("p", null, "callout"); p.setAttribute("data-unavailable", ""); p.appendChild(make("b", "Not available: ")); p.appendChild(doc.createTextNode(what + ". " + why)); return p; }
  function shut(e, why) { if (e) { e.disabled = true; e.title = why; e.style.opacity = "0.45"; e.style.cursor = "not-allowed"; } }
  function lock(ids, why) { ids.forEach(function (id) { shut($(id), why); }); }

  // The current PMI logo replaces the November one on the page. The delivered file keeps its own.
  var old = doc.querySelector(".site-header svg.logo");
  if (old) { var mark = make("img"); mark.src = "/assets/pmi-logo.svg"; mark.alt = "PMI"; mark.id = "pmi-logo"; mark.style.cssText = "display:block;height:34px;width:auto"; old.replaceWith(mark); }

  var note = make("div", null, "boundary-banner"); note.id = "pmi-host-note"; note.setAttribute("role", "note");
  note.appendChild(make("strong", "Internal integration copy, not cleared for jury display. "));
  note.appendChild(doc.createTextNode(global.PMI_R2_DATA && global.PMI_R2_DATA.research ? "This is the original R2 page with its recorded research results. Model weights, synthetic examples and live inference stay with their owner. The results are historical and are not about the open project." : "This is the original R2 page without its protected data. Text about live inference and results describes the complete build. No value is replaced or estimated here."));
  doc.querySelector(".boundary-banner").insertAdjacentElement("beforebegin", note);

  // Structure only: each weight is "not a number", so the original component has no value to draw, filter or report.
  function layer(to, from) { var row = []; for (var i = 0; i < from; i++) row.push(NaN); var W = []; for (var j = 0; j < to; j++) W.push(row.slice()); return { W: W, b: W.map(function () { return NaN; }) }; }
  var shape = { architecture: SIZES, features: NAMES, layers: [layer(16, 9), layer(8, 16), layer(1, 8)] };
  var count = function (s) { $("edge-count").textContent = s.visibleEdges + " of " + s.totalEdges + " connections visible"; };
  var net = new R.Network3D($("net-canvas"), shape, { onSelect: inspect, onState: count });
  R.view = net;
  net.state.dist = net.defaults.dist = 11.5; // room for the input names in the application frame
  var draw = net._draw;
  net._draw = function () {
    var c = this.ctx, self = this, id = this.state.selected;
    c.strokeStyle = "rgba(91,101,115,0.35)"; c.lineWidth = 0.8;
    draw.call(this);
    if (!id) return;
    var at = this.nodes.findIndex(function (n) { return n.id === id; });
    c.strokeStyle = "#1B2430"; c.lineWidth = 1.4;
    this.edges.forEach(function (e) {
      if (!self._edgeVisible(e) || (e.from !== at && e.to !== at)) return;
      c.beginPath(); c.moveTo(self._proj[e.from].x, self._proj[e.from].y); c.lineTo(self._proj[e.to].x, self._proj[e.to].y); c.stroke();
    });
  };
  net.onFullscreenError = function () { var n = doc.querySelector(".fs-note") || $("net-stage").appendChild(make("p", null, "fs-note")); n.textContent = "Fullscreen is not available in this browser."; };
  function inspect(d) {
    if (!d) return put("inspector", [make("h3", "Neuron inspector"), make("p", "Select a neuron in the 3D view.", "small")]);
    var out = [make("h3", "Neuron inspector"), make("p", d.label + " · " + ["Input", "Hidden 1 (ReLU)", "Hidden 2 (ReLU)", "Output"][d.layer])];
    if (d.layer === 0) out.push(make("p", "The order of the inputs in the model is not verified here.", "small"));
    [["Receives from", d.incoming, "from"], ["Sends to", d.outgoing, "to"]].forEach(function (x) {
      if (!x[1].length) return;
      out.push(make("h3", x[0] + " (" + x[1].length + ")")); out.push(make("p", x[1].map(function (r) { return r[x[2]]; }).join(", ")));
    });
    out.push(missing("weights, bias and activation", MODEL));
    put("inspector", out);
  }
  function on(id, event, f) { $(id).addEventListener(event, f); }
  on("btn-zoom-in", "click", function () { net.zoom(0.85); }); on("btn-zoom-out", "click", function () { net.zoom(1.18); });
  on("btn-pan-left", "click", function () { net.pan(-0.4, 0); }); on("btn-pan-right", "click", function () { net.pan(0.4, 0); });
  on("btn-reset", "click", function () { net.reset(); }); on("btn-fullscreen", "click", function () { net.toggleFullscreen(); });
  on("chk-labels", "change", function (e) { net.setLabels(e.target.checked); }); on("sel-layer", "change", function (e) { net.setFilter({ layer: e.target.value }); });
  lock(["btn-play", "btn-pause", "rng-threshold", "sel-sign"], MODEL);
  count(net.getState());
  $("out-threshold").textContent = "not available";
  $("dv1-summary").textContent = "Structure only: 9 inputs, hidden layers of 16 and 8, one output. Rotate, pan, zoom, isolate a layer or select a neuron.";
  put("inspector", [make("h3", "Neuron inspector"), make("p", "Select a neuron in the 3D view.", "small")]);
  doc.querySelector(".legend-key").replaceWith(missing("colours for weights and activations, the weight filter and the forward-pass animation", MODEL));

  // Live inference: the original fields, closed. The forward pass is never called.
  NAMES.forEach(function (f) {
    var l = make("label", f), i = make("input"); l.appendChild(make("span", UNITS[f] + (UNITS[f] === "count" ? "" : " · unit unverified"), "unit"));
    i.type = "number"; i.disabled = true; i.placeholder = "Not available"; i.id = "in-" + f; l.htmlFor = i.id; l.appendChild(i); $("inf-fields").appendChild(l);
  });
  lock(["sel-example"], MODEL); $("sel-example").appendChild(make("option", "Examples not available"));
  var est = $("inf-estimate"); est.classList.add("withheld"); est.setAttribute("data-state", "unavailable");
  put("inf-estimate", [make("div", "Inference is locked", "big"), make("div", "No estimate is made. Project IFC files are never used as model input.", "unitnote")]);
  put("inf-ood", [missing("model weights, input limits and synthetic examples", MODEL)]);
  put("inf-trace", [missing("standardized inputs and activations", MODEL)]);

  /* Research panels from the released data\research.js. The code between the two marks is taken over unchanged from R2 js/app.js, because that controller
   * also needs the protected model files and cannot start here. Only the model fingerprints are left out. */
  function researchPanels(D) {
  var C = R.charts, research = D.research, cam = D.cambridge;
  /* R2 BEGIN */
  var ARM_COLOR = { ridge_alpha_1: "#7A5AC9", median: "#C9971F", graph: "#1F4E9E", no_edge: "#D64545", shuffled: "#00A8AA" };
  var ARM_SHORT = { ridge_alpha_1: "Ridge α=1", median: "Median", graph: "GraphSAGE", no_edge: "No edges", shuffled: "Shuffled edges" };
  var NEURAL = ["graph", "no_edge", "shuffled"];
  function h(tag, props, kids) {
    var e = document.createElement(tag);
    if (props) for (var k in props) {
      if (k === "text") e.textContent = props[k];
      else if (k === "cls") e.className = props[k];
      else if (k === "bg") e.style.background = props[k];
      else if (k === "width") e.style.width = props[k];
      else e.setAttribute(k, props[k]);
    }
    (kids || []).forEach(function (c) { e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function fill(id, nodes) {
    var e = $(id); e.innerHTML = "";
    nodes.forEach(function (n) { e.appendChild(typeof n === "string" ? document.createTextNode(n) : n); });
    return e;
  }
  function f2(v, d) { return Number(v).toFixed(d == null ? 2 : d); }

  /* ---------- Cambridge ---------- */
  var cr = research.cambridge;
  fill("cam-headline", [h("b", { text: cr.headline }), " " + cr.framing]);
  fill("cam-tiles", cr.dataset.map(function (d) { return h("div", { cls: "tile" }, [h("div", { cls: "v", text: d.value }), h("div", { cls: "k", text: d.label })]); }));
  $("cam-source").textContent = "Source dataset: " + cr.dataset_source + ".";
  fill("cam-arch", cr.architecture.map(function (a) { return h("li", null, [h("b", { text: a.stage }), a.detail]); }));
  fill("cam-controls", cr.controls.map(function (c) { return h("li", null, [h("b", { text: ARM_SHORT[c.arm] + ": " }), c.detail]); }));

  function toggleSetup() {
    Array.prototype.forEach.call(document.querySelectorAll(".view-toggle"), function (b) {
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", function () {
        var fig = $(b.getAttribute("data-target")), tv = fig.querySelector(".table-view"), ch = fig.querySelector(".chart");
        var on = tv.hidden; tv.hidden = !on; ch.hidden = on;
        b.textContent = on ? "Chart view" : "Table view"; b.setAttribute("aria-pressed", String(on));
      });
    });
  }

  function renderModels() {
    var metric = $("sel-model-metric").value, sort = $("sel-model-sort").value;
    var rows = cam.arm_order.map(function (a) {
      var ag = cam.aggregate[a];
      return { key: a, label: ARM_SHORT[a], value: ag[metric], color: ARM_COLOR[a],
        note: "Fold block MAE range " + f2(ag.min_fold_block_mae) + "–" + f2(ag.max_fold_block_mae) + " days" };
    });
    if (sort === "asc") rows.sort(function (a, b) { return a.value - b.value; });
    C.hbar($("chart-models"), { rows: rows, unit: "days", title: "Model performance", decimals: 2 });
    C.table($("fig-models").querySelector(".table-view"), ["Arm", "Equal-block MAE", "Mean fold activity MAE", "Mean fold activity RMSE", "Fold block MAE range"],
      cam.arm_order.map(function (a) { var g = cam.aggregate[a]; return [cam.arm_label[a], f2(g.equal_block_mae), f2(g.mean_fold_activity_mae), f2(g.mean_fold_activity_rmse), f2(g.min_fold_block_mae) + "–" + f2(g.max_fold_block_mae)]; }),
      "All values in days. 70 blocks; neural arms averaged over 3 seeds.");
    $("note-models").textContent = cr.metric_definitions[metric] + " Lower is better. Bars show point estimates; see the uncertainty panel for paired intervals.";
  }
  $("sel-model-metric").addEventListener("change", renderModels);
  $("sel-model-sort").addEventListener("change", renderModels);

  function legend(id) {
    fill(id, cam.arm_order.map(function (a) { return h("span", null, [h("i", { bg: ARM_COLOR[a] }), ARM_SHORT[a]]); }));
  }
  function renderFolds() {
    var metric = $("sel-fold-metric").value, folds = [0, 1, 2, 3, 4];
    var get = function (a, f) { var r = cam.fold.find(function (x) { return x.arm === a && x.fold === f && x.metric === metric; }); return r ? r.value : NaN; };
    var bc = function (f) { var r = cam.fold.find(function (x) { return x.fold === f && x.metric === "block_mae"; }); return r ? r.block_count : null; };
    C.grouped($("chart-folds"), { title: "Fold metrics", unit: "days",
      groups: folds.map(function (f) { return { label: "Fold " + f, sub: bc(f) + (bc(f) === 1 ? " block" : " blocks") }; }),
      series: cam.arm_order.map(function (a) { return { key: a, label: ARM_SHORT[a], color: ARM_COLOR[a], values: folds.map(function (f) { return get(a, f); }) }; }) });
    C.table($("fig-folds").querySelector(".table-view"), ["Fold (blocks)"].concat(cam.arm_order.map(function (a) { return ARM_SHORT[a]; })),
      folds.map(function (f) { return ["Fold " + f + " (" + bc(f) + ")"].concat(cam.arm_order.map(function (a) { return f2(get(a, f)); })); }),
      $("sel-fold-metric").selectedOptions[0].textContent + ", days, seed-averaged");
  }
  $("sel-fold-metric").addEventListener("change", renderFolds);
  C.table($("fold-roster"), ["Fold", "Fit projects", "Stop projects", "Outer projects", "Outer blocks"],
    cr.fold_roster.map(function (r) { return [String(r.fold), r.fit, r.stop, r.outer_projects, r.outer_blocks]; }), "Project and block counts per outer fold");

  function renderCI() {
    var rows = cam.paired.map(function (p) {
      return { key: p.control, label: ARM_SHORT[p.control], sub: "GraphSAGE better in " + p.graph_wins + "/" + p.block_count + " blocks",
        est: p.estimate, lo: p.ci95_low, hi: p.ci95_high, note: "Blocks favouring GraphSAGE: " + p.graph_wins + "/" + p.block_count };
    });
    C.forest($("chart-ci"), { rows: rows, unit: "days (GraphSAGE − control)", title: "Paired contrasts" });
    C.table($("fig-ci").querySelector(".table-view"), ["Control", "GraphSAGE − control", "95% CI low", "95% CI high", "Blocks favouring GraphSAGE", "Criterion"],
      cam.paired.map(function (p) { return [ARM_SHORT[p.control], f2(p.estimate, 3), f2(p.ci95_low, 3), f2(p.ci95_high, 3), p.graph_wins + "/" + p.block_count,
        p.ci95_high < 0 ? "Met for this control" : "Not met (interval spans zero)"]; }), "Days. Paired block bootstrap, 2,000 resamples.");
  }
  $("ci-method").textContent = cr.ci_method;
  fill("ci-criterion", [h("b", { text: "Registered criterion: " }), cr.criterion + " GraphSAGE beat Median and Ridge, but both edge-control intervals span zero, so the criterion is not met. " + cr.headline]);
  $("ci-scope").textContent = cr.ci_scope_note;

  function renderComputeTiles() {
    fill("compute-tiles", NEURAL.map(function (a) {
      var c = cam.compute[a];
      return h("div", { cls: "tile" }, [h("div", { cls: "k" }, [h("span", { cls: "s", bg: ARM_COLOR[a] }), ARM_SHORT[a]]),
        h("div", { cls: "v", text: f2(c.median_arm_seconds) + " s" }), h("div", { cls: "k", text: "median run (range " + f2(c.min_arm_seconds) + "–" + f2(c.max_arm_seconds) + " s, sum " + f2(c.sum_arm_seconds) + " s)" }),
        h("div", { cls: "k", text: "epochs " + c.min_epochs + "–" + c.max_epochs + " · max reserved CUDA " + f2(c.max_cuda_reserved_mib) + " MiB" })]);
    }));
  }
  function renderCompute() {
    var metric = $("sel-compute-metric").value, fold = $("sel-compute-fold").value;
    var unit = metric === "seconds" ? "s" : metric === "epochs" ? "epochs" : "MiB";
    var runs = cam.runs.filter(function (r) { return r.metric === metric && (fold === "all" || String(r.fold) === fold); });
    C.strip($("chart-compute"), { title: "Per-run compute", unit: unit,
      rows: NEURAL.map(function (a) {
        return { label: ARM_SHORT[a], color: ARM_COLOR[a], points: runs.filter(function (r) { return r.arm === a; }).map(function (r) {
          return { v: r.value, tip: "<b>" + ARM_SHORT[a] + "</b><br>Fold " + r.fold + ", seed " + r.seed + "<br>" + f2(r.value, metric === "epochs" ? 0 : 2) + " " + unit };
        }) };
      }) });
    C.table($("fig-compute").querySelector(".table-view"), ["Arm", "Fold", "Seed", $("sel-compute-metric").selectedOptions[0].textContent],
      runs.map(function (r) { return [ARM_SHORT[r.arm], r.fold, r.seed, f2(r.value, metric === "epochs" ? 0 : 2)]; }), runs.length + " recorded runs");
  }
  $("sel-compute-metric").addEventListener("change", renderCompute);
  $("sel-compute-fold").addEventListener("change", renderCompute);
  $("compute-hw").textContent = cr.compute_hardware;
  fill("compute-notes", cr.compute_notes.map(function (n) { return h("li", { text: n }); }));

  /* ---------- MLP experiments ---------- */
  var mx = research.mlp_experiments;
  $("mlp-banner").textContent = mx.banner;
  fill("mlp-attempts", mx.attempts.map(function (a) {
    var grid = h("div", { cls: "fold-grid", role: "list", "aria-label": a.name + " fold completion" });
    mx.fold_order.forEach(function (f, i) {
      grid.appendChild(h("div", { cls: "fold-cell" + (i < a.completed ? " done" : ""), role: "listitem",
        title: f + (i < a.completed ? ": output persisted" : ": no output"), text: f }));
    });
    return h("div", { cls: "attempt", "data-test": "attempt" }, [h("h3", { text: a.name + ": " + a.completed + "/" + a.total + " folds persisted (INCOMPLETE)" }), grid,
      h("p", { cls: "small", text: "Last output: " + a.last_output + " · next unrecorded: " + a.next_unrecorded + " · " + a.exit +
        " · peak observed working set " + a.peak_working_set_bytes.toLocaleString("en-US") + " bytes (" + (a.peak_working_set_bytes / 1048576).toFixed(1) + " MiB)" })]);
  }));
  fill("mlp-arms", mx.arms_unranked.map(function (a) { return h("li", { text: a }); }));
  $("mlp-method").textContent = mx.method + " Target: " + mx.target_units;
  $("mlp-recovery").textContent = mx.recovery;

  /* ---------- method & provenance ---------- */
  $("cam-training").textContent = cr.training;
  fill("cam-metrics", Object.keys(cr.metric_definitions).reduce(function (acc, k) {
    return acc.concat([h("dt", { text: { equal_block_mae: "Equal-block MAE (primary)", mean_fold_activity_mae: "Mean fold activity MAE", mean_fold_activity_rmse: "Mean fold activity RMSE" }[k] }), h("dd", { text: cr.metric_definitions[k] })]);
  }, []));
  fill("cam-limits", cr.limitations.map(function (l) { return h("li", { text: l }); }));
  $("dv1-target").textContent = research.duration_v1.target_note + " " + research.duration_v1.not_shown;
  $("prov-release").textContent = research.release.name + " · " + research.release.date + ". " + research.release.acceptance;
  fill("prov-excluded", research.excluded.map(function (x) { return h("li", { text: x }); }));

  function renderCharts() { renderModels(); renderFolds(); renderCI(); renderCompute(); }
  legend("legend-folds"); renderComputeTiles(); toggleSetup(); renderCharts();
  /* R2 END */
  var rt; global.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(renderCharts, 120); });
  put("prov-model", [missing("model file fingerprints", MODEL)]); $("prov-model").classList.remove("callout");
  // Three separate experiments. The figures of the 4 December controls come from the released file; those of Stages 2.3E and 3.7 are constants
  // checked against the original result files in Chloe's archive. Nothing is calculated here.
  var ARCHIVE = "PMI_PREDICTIVE_SCHEDULING_HANDOVER_20261214.zip", n2 = function (v) { return v.toFixed(2).replace("-", "\u2212"); };
  var ne = cam.paired.filter(function (p) { return p.control === "no_edge"; })[0], g = cam.aggregate;
  var box = make("div"), t = make("table"), b = make("tbody"), tr = make("tr"), wrap = make("div");
  box.id = "pmi-experiments"; box.appendChild(make("h3", "Three separate Cambridge experiments"));
  t.className = "data-table"; wrap.style.overflowX = "auto";
  var cell = function (tag, x, k) { var c = make(tag, x); if (k < 3 || k === 7) c.style.textAlign = "left"; c.style.verticalAlign = "top"; return c; };
  ["Experiment", "Evaluated on", "Error measure (days)", "Median baseline", "GraphSAGE", "No edges", "GraphSAGE minus no edges (paired 95% interval)", "Original result file"].forEach(function (x, k) { tr.appendChild(cell("th", x, k)); });
  t.appendChild(make("thead")).appendChild(tr);
  [["Stage 2.3E baselines", "99 held-out groups (36,027 activities)", "Activity MAE: every activity counts equally", "49.31", "Not run", "Not run", "Not applicable", "A_stage2_3E_baselines/model_comparison.csv (SHA-256 f2149670\u2026)"],
    ["Stage 3.7", "70 development blocks, out-of-fold; not held-out", "Mean block MAE: every block counts equally; the predictions of three seeds are averaged first", "50.84", "41.59", "44.38", "\u22122.79 [\u22124.21, \u22121.76]", "B_stage3_7_graph/results/metrics.json (SHA-256 b6567c8d\u2026)"],
    ["4 December controls", "The same 70 development blocks, out-of-fold; not held-out", "Mean block MAE: every block counts equally; the errors of three seeds are averaged", n2(g.median.equal_block_mae), n2(g.graph.equal_block_mae), n2(g.no_edge.equal_block_mae), "+" + n2(ne.estimate) + " [" + n2(ne.ci95_low) + ", +" + n2(ne.ci95_high) + "]", "Released research file; same values in C_dec04_graph_control/results/paired_summary.json (SHA-256 db5ce05f\u2026)"]].forEach(function (r) { var l = make("tr"); r.forEach(function (x, k) { l.appendChild(cell("td", x, k)); }); b.appendChild(l); });
  t.appendChild(b); wrap.appendChild(t); box.appendChild(wrap);
  box.appendChild(make("p", "Original files: folder cambridge in " + ARCHIVE + " (SHA-256 28fad517cc781487a84ad0c3e1a6c040989d17bc5c45f77da5aeb94cc3e817d4), supplied by Chloe Hraibeh on 14 December 2026. No independent verification of the experiments is on record.", "small"));
  box.appendChild(make("p", "These experiments do not establish a consistent GraphSAGE advantage. GraphSAGE had a lower error than the no-edge network in Stage 3.7. In the 4 December controls its error was higher, and the interval includes zero. Both used the same development data but different text features and training settings. Stage 2.3E did not test a graph model. Do not rank the rows: the held-out groups and activity MAE of Stage 2.3E are not comparable with the development blocks and block MAE of the other two.", "small"));
  box.appendChild(make("p", "Live Cambridge inference is not possible: checkpoints and featurizers are missing.", "small"));
  $("cam-tiles").insertAdjacentElement("beforebegin", box);
  }
  var DATA = global.PMI_R2_DATA, results = !!(DATA && DATA.research && DATA.cambridge);
  if (results) researchPanels(DATA);
  else {
  // Research panels: original headings, legend and notes stay. Each result area names its missing data.
  put("legend-folds", ARMS.map(function (a) { var s = make("span"), i = make("i"); i.style.background = a[0]; s.appendChild(i); s.appendChild(doc.createTextNode(a[1])); return s; }));
  [["cam-headline", "study conclusion"], ["chart-models", "error of each model"], ["chart-folds", "error by fold"], ["fold-roster", "fold roster"], ["chart-ci", "paired contrasts and intervals"],
    ["ci-criterion", "registered criterion and its outcome"], ["chart-compute", "recorded runs"], ["mlp-banner", "experiment status"], ["prov-release", "release record"], ["prov-model", "model file fingerprints"]].forEach(function (x) {
    $(x[0]).classList.remove("callout", "callout-key", "callout-warn"); $(x[0]).removeAttribute("role");
    put(x[0], [missing(x[1], x[0] === "prov-model" ? MODEL : STUDY)]);
  });
  ["cam-arch", "cam-controls", "mlp-arms", "cam-limits", "prov-excluded"].forEach(function (id) { var li = make("li", "Not available here. " + STUDY); li.setAttribute("data-unavailable", ""); put(id, [li]); });
  ["cam-training", "dv1-target"].forEach(function (id) { put(id, [doc.createTextNode("Not available here. " + STUDY)]); });
  put("cam-metrics", [make("dt", "Not available here"), make("dd", STUDY)]);
  $("mlp-recovery").hidden = true; $("compute-notes").hidden = true;
  lock(["sel-model-metric", "sel-model-sort", "sel-fold-metric", "sel-compute-metric", "sel-compute-fold"], STUDY);
  doc.querySelectorAll(".view-toggle").forEach(function (b) { shut(b, STUDY); });
  }
  doc.querySelectorAll('a[href^="evidence/"]').forEach(function (a) { a.replaceWith(doc.createTextNode(a.textContent + " (not available here)")); });
})(window);
