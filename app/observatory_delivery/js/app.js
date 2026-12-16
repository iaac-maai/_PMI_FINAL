/* PMI R2 - application controller. Reads only the bundled data/*.js globals; makes no network requests. */
(function () {
  "use strict";
  var R = window.PMI_R2, D = window.PMI_R2_DATA;
  var model = D.model, policy = D.ood_policy, examples = D.examples.examples, research = D.research, cam = D.cambridge;
  var C = R.charts;
  var ARM_COLOR = { ridge_alpha_1: "#7A5AC9", median: "#C9971F", graph: "#1F4E9E", no_edge: "#D64545", shuffled: "#00A8AA" };
  var ARM_SHORT = { ridge_alpha_1: "Ridge α=1", median: "Median", graph: "GraphSAGE", no_edge: "No edges", shuffled: "Shuffled edges" };
  var NEURAL = ["graph", "no_edge", "shuffled"];
  var UNITS = { AreaSite: "area · unit unverified", BuiltArea: "area · unit unverified", TowerNum: "count", TowerHgt: "length · unit unverified",
    TowerFlr: "count", BasementNum: "count", AreaBase: "area · unit unverified", UnitNum: "count", AreaUnit: "area · unit unverified" };

  function $(id) { return document.getElementById(id); }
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

  /* ---------- 3D network ---------- */
  var net = new R.Network3D($("net-canvas"), model, {
    onSelect: renderInspector,
    onState: function (s) { $("edge-count").textContent = s.visibleEdges + " of " + s.totalEdges + " connections visible"; }
  });
  window.PMI_R2.view = net;
  net.onFullscreenError = function (msg) {
    var n = document.querySelector(".fs-note") || $("net-stage").appendChild(h("p", { cls: "fs-note", role: "status" }));
    n.textContent = "Fullscreen unavailable in this browser context (" + msg + "). The view still works at page size.";
  };
  $("dv1-summary").textContent = research.duration_v1.summary;
  var maxW = net.maxAbs;
  $("rng-threshold").max = f2(Math.ceil(maxW * 100) / 100);
  $("rng-threshold").addEventListener("input", function (e) { $("out-threshold").textContent = f2(e.target.value); net.setFilter({ threshold: +e.target.value }); });
  $("sel-sign").addEventListener("change", function (e) { net.setFilter({ sign: e.target.value }); });
  $("sel-layer").addEventListener("change", function (e) { net.setFilter({ layer: e.target.value }); });
  $("btn-play").addEventListener("click", function () { net.play(); });
  $("btn-pause").addEventListener("click", function () { net.pause(); });
  $("btn-zoom-in").addEventListener("click", function () { net.zoom(0.85); });
  $("btn-zoom-out").addEventListener("click", function () { net.zoom(1.18); });
  $("btn-pan-left").addEventListener("click", function () { net.pan(-0.4, 0); });
  $("btn-pan-right").addEventListener("click", function () { net.pan(0.4, 0); });
  $("btn-reset").addEventListener("click", function () { net.reset(); });
  $("btn-fullscreen").addEventListener("click", function () { net.toggleFullscreen(); });
  $("chk-labels").addEventListener("change", function (e) { net.setLabels(e.target.checked); });

  function renderInspector(d) {
    var box = $("inspector"); box.innerHTML = "";
    box.appendChild(h("h3", { text: "Neuron inspector" }));
    if (!d) { box.appendChild(h("p", { cls: "small", text: "Select a neuron in the 3D view." })); return; }
    var layerName = ["Input", "Hidden 1 (ReLU)", "Hidden 2 (ReLU)", "Output"][d.layer];
    box.appendChild(h("p", null, [h("b", { text: d.label }), " · " + layerName + " · neuron " + d.index]));
    var facts = [];
    if (d.bias != null) facts.push("Bias " + f2(d.bias, 4));
    if (d.activation != null) facts.push((d.layer === 0 ? "Standardized input z = " : d.layer === 3 ? "Output (standardized) = " : "Activation = ") + f2(d.activation, 4) +
      (d.layer > 0 && d.layer < 3 && d.activation === 0 ? " (ReLU inactive)" : ""));
    box.appendChild(h("p", { "data-test": "inspector-facts", text: facts.join(" · ") }));
    function wtable(title, rows, key) {
      if (!rows.length) return;
      box.appendChild(h("h3", { text: title + " (" + rows.length + ")" }));
      var maxA = Math.max.apply(null, rows.map(function (r) { return Math.abs(r.w); }));
      var tb = h("tbody");
      rows.slice().sort(function (a, b) { return Math.abs(b.w) - Math.abs(a.w); }).forEach(function (r) {
        tb.appendChild(h("tr", null, [h("td", { text: r[key] }), h("td", { text: (r.w >= 0 ? "+" : "") + f2(r.w, 4) }),
          h("td", null, [h("span", { cls: "wbar", bg: r.w >= 0 ? "#1F4E9E" : "#D64545", width: Math.round(60 * Math.abs(r.w) / maxA) + "px" })])]));
      });
      box.appendChild(h("table", null, [h("thead", null, [h("tr", null, [h("th", { text: key === "from" ? "Source" : "Target" }), h("th", { text: "Weight" }), h("th", { text: "|w|" })])]), tb]));
    }
    wtable("Incoming weights", d.incoming, "from");
    wtable("Outgoing weights", d.outgoing, "to");
  }

  /* ---------- live inference ---------- */
  var sel = $("sel-example");
  examples.forEach(function (ex, i) { sel.appendChild(h("option", { value: i, text: ex.id + " · " + ex.label })); });
  model.features.forEach(function (f) {
    var inp = h("input", { type: "number", id: "in-" + f, name: f, step: "any", inputmode: "decimal", "aria-describedby": "u-" + f });
    inp.addEventListener("input", run);
    $("inf-fields").appendChild(h("label", { "for": "in-" + f }, [f, h("span", { cls: "unit", id: "u-" + f, text: UNITS[f] }), inp]));
  });
  function loadExample(i) {
    var ex = examples[i];
    model.features.forEach(function (f) { $("in-" + f).value = ex.values[f]; });
    $("example-derivation").textContent = "SYNTHETIC · " + ex.derivation;
    run();
  }
  sel.addEventListener("change", function () { loadExample(+sel.value); });
  function readInputs() {
    var raw = {};
    model.features.forEach(function (f) { var s = $("in-" + f).value.trim(); raw[f] = s === "" ? null : Number(s); });
    return raw;
  }
  function run() {
    var raw = readInputs(), out = R.mlp.infer(model, policy, raw);
    window.PMI_R2.lastInference = { raw: raw, out: out };
    net.setActivations(out.activations);
    var bad = {}; out.ood.failures.forEach(function (x) { bad[x.feature] = true; });
    model.features.forEach(function (f) { $("in-" + f).classList.toggle("bad", !!bad[f]); });
    var est = $("inf-estimate"); est.innerHTML = "";
    est.classList.toggle("withheld", out.ood.withheld);
    est.setAttribute("data-state", out.ood.withheld ? "withheld" : "estimate");
    if (out.ood.withheld) {
      est.appendChild(h("div", { cls: "big", text: "⛔ Estimate withheld: out of distribution" }));
      est.appendChild(h("div", { cls: "unitnote", text: "The forward pass still ran so the network can be inspected, but the output is not shown as an estimate." }));
    } else {
      est.appendChild(h("div", { cls: "k", text: "ProjDura estimate (synthetic input)" }));
      est.appendChild(h("div", { cls: "big", "data-test": "projdura", text: f2(out.projdura, 2) }));
      est.appendChild(h("div", { cls: "unitnote", text: "Native recorded ProjDura units. Physical unit and measurement basis UNVERIFIED: not months, not days." }));
    }
    var oodBox = $("inf-ood"); oodBox.innerHTML = "";
    if (out.ood.withheld) {
      oodBox.appendChild(h("p", null, [h("b", { text: "Safeguard " + policy.policy_id + " triggered:" })]));
      var ul = h("ul", { cls: "ood-list" });
      out.ood.failures.forEach(function (x) { ul.appendChild(h("li", { text: x.rule + " · " + x.message })); });
      oodBox.appendChild(ul);
    } else {
      oodBox.appendChild(h("p", { cls: "small", text: "All " + policy.rules.length + " out-of-distribution rules passed. " + policy.status }));
    }
    var tb = h("tbody");
    model.features.forEach(function (f, i) {
      tb.appendChild(h("tr", null, [h("td", { text: f }), h("td", { text: raw[f] == null ? "-" : String(raw[f]) }), h("td", { text: f2(out.z[i], 3) })]));
    });
    var hid = h("tbody");
    for (var j = 0; j < 16; j++) hid.appendChild(h("tr", null, [h("td", { text: "h1[" + j + "]" }), h("td", { text: f2(out.h1[j], 4) }),
      h("td", { text: j < 8 ? "h2[" + j + "]" : "" }), h("td", { text: j < 8 ? f2(out.h2[j], 4) : "" })]));
    fill("inf-trace", [
      h("table", { cls: "trace" }, [h("thead", null, [h("tr", null, [h("th", { text: "Feature" }), h("th", { text: "Input" }), h("th", { text: "z" })])]), tb]),
      h("table", { cls: "trace" }, [h("thead", null, [h("tr", null, [h("th", { text: "Hidden 1" }), h("th", { text: "ReLU out" }), h("th", { text: "Hidden 2" }), h("th", { text: "ReLU out" })])]), hid]),
      h("p", { cls: "small", text: "Standardized output y = " + f2(out.yStd, 5) + "; ProjDura = y × " + f2(model.preprocessing.target_scale, 6) + " + " + f2(model.preprocessing.target_mean, 6) })
    ]);
  }
  loadExample(0);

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
  C.table($("prov-model"), ["Artifact", "SHA-256"], [["model.pt (weights)", model.provenance.model_pt_sha256], ["preprocessing.joblib", model.provenance.preprocessing_joblib_sha256]]);

  function renderCharts() { renderModels(); renderFolds(); renderCI(); renderCompute(); }
  legend("legend-folds"); renderComputeTiles(); toggleSetup(); renderCharts();
  var rt; window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(renderCharts, 120); });
  window.PMI_R2.ready = true;
})();
