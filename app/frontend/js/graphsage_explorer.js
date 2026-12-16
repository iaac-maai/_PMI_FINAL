/* GraphSAGE explorer, Predictive Intelligence, research mode. Newly made for PMI; it is not the original Cambridge visualization, which is withheld.
 * The message-passing example is an invented schedule and shows structure only: no activations, no predictions. Recorded results come from graphsage_data.js.
 * This file asks no server, reads nothing from the open project and gives nothing to it. No model runs here. */
(function (global) {
  "use strict";
  var R = global.PMIRender, D = global.PMI_GRAPHSAGE_DATA, doc = global.document;
  if (!R || !D) return;
  var esc = R.esc;
  var COLOR = { graphsage: "#1F4E9E", no_graph: "#D64545", shuffled: "#00A8AA", median: "#C9971F", ridge: "#7A5AC9", random_forest: "#5B6573", mlp: "#8B93A1" };
  var NAME = { graphsage: "GraphSAGE", no_graph: "No edges", shuffled: "Shuffled edges", median: "Median", ridge: "Ridge", random_forest: "Random forest", mlp: "MLP (text and context)" };
  var TABS = [["flow", "Message passing"], ["model", "Architecture"], ["graph", "Graph and features"], ["training", "Training"], ["results", "Results"], ["limits", "Limits and sources"]];
  var st = { tab: "flow", node: "D", hop: 1, dir: "both", edges: "original", exp: "stage37", run: 0, epoch: null };
  var n2 = function (v) { return v.toFixed(2).replace("-", "−"); }, signed = function (v) { return (v > 0 ? "+" : "") + n2(v); }, big = function (v) { return String(v).replace(/\B(?=(\d{3})+$)/g, ","); };
  var by = function (list, key, value) { return list.filter(function (x) { return x[key] === value; }); };

  // ---- Invented example ----
  var NODES = { A: ["Excavation", 80, 150], B: ["Footing formwork", 230, 70], C: ["Footing rebar", 230, 230], D: ["Pour footings", 380, 150], E: ["Columns", 530, 150], F: ["Slab formwork", 680, 70], G: ["Slab rebar", 680, 230], H: ["Pour slab", 830, 150], I: ["Site fencing", 80, 280] };
  var EDGES = { original: ["AB", "AC", "BD", "CD", "DE", "EF", "EG", "FH", "GH"], shuffled: ["AD", "AH", "BF", "CG", "DH", "EB", "EC", "FD", "GE"], empty: [] };
  var before = function (id) { return EDGES[st.edges].filter(function (e) { return e[1] === id; }).map(function (e) { return e[0]; }).sort(); };
  var after = function (id) { return EDGES[st.edges].filter(function (e) { return e[0] === id; }).map(function (e) { return e[1]; }).sort(); };
  // Where information can come from: the hop of each activity, and the links that carry it.
  function reach() {
    var hop = {}, links = {}, at = [st.node]; hop[st.node] = 0;
    for (var k = 1; k <= st.hop; k++) {
      var next = [];
      at.forEach(function (id) {
        [["forward", before], ["reverse", after]].forEach(function (x) {
          if (st.dir !== "both" && st.dir !== x[0]) return;
          x[1](id).forEach(function (m) {
            var key = (x[0] === "forward" ? m + id : id + m) + x[0];
            if (!links[key]) links[key] = k;
            if (hop[m] === undefined) { hop[m] = k; next.push(m); }
          });
        });
      });
      at = next;
    }
    return { hop: hop, links: links };
  }
  function radios(key, label, options) {
    return "<fieldset><legend>" + label + "</legend>" + options.map(function (o) {
      return '<button type="button" class="btn' + (st[key] === o[0] ? " primary" : "") + '" aria-pressed="' + (st[key] === o[0]) + '" data-gs-set="' + key + ":" + o[0] + '">' + o[1] + "</button>"; }).join("") + "</fieldset>";
  }
  var BEND = { EC: 45, CG: 75 }; // long links curve upwards, these two downwards, so that no link runs behind another box
  var W = 62, H = 25; // half width and half height of an activity box
  function line(e, r) {
    var a = NODES[e[0]], b = NODES[e[1]], f = r.links[e + "forward"], v = r.links[e + "reverse"], on = f || v;
    var bend = Math.abs(b[1] - a[1]) > 200 ? BEND[e] || -70 : 0;
    var mx = (a[1] + b[1]) / 2, my = (a[2] + b[2]) / 2 + bend;
    // Each end stops at the border of its box, in the direction of the curve.
    var end = function (n) { var dx = mx - n[1], dy = my - n[2], k = Math.min(1, W / Math.abs(dx || 1e-9), H / Math.abs(dy || 1e-9)); return (n[1] + dx * k).toFixed(1) + " " + (n[2] + dy * k).toFixed(1); };
    return '<path class="gs-link' + (on ? " on" : "") + '" d="M' + end(a) + "Q" + mx + " " + my + " " + end(b) + '" marker-end="url(#gs-arrow' + (on ? "-on" : "") + ')"><title>' +
      esc(a[0] + " comes before " + b[0] + (on ? ". Carries information " + [f ? "forward at hop " + f : "", v ? "in reverse at hop " + v : ""].filter(Boolean).join(" and ") : "")) + "</title></path>";
  }
  function svgFlow(r) {
    return '<div class="gs-scroll"><svg class="gs-graph" viewBox="0 0 910 325" role="group" aria-label="Invented example schedule, select an activity">' +
      '<defs><marker id="gs-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="#9AA3B2"/></marker><marker id="gs-arrow-on" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L8 4L0 8z" fill="#173dc9"/></marker></defs>' +
      EDGES[st.edges].map(function (e) { return line(e, r); }).join("") +
      Object.keys(NODES).map(function (id) {
        var n = NODES[id], h = r.hop[id], on = h !== undefined;
        return '<g class="gs-node' + (on ? " h" + h : "") + '" tabindex="0" role="button" aria-pressed="' + (id === st.node) + '" data-gs-set="node:' + id + '" aria-label="' + esc(id + " " + n[0] + (on ? ", hop " + h : ", not reached")) + '"><rect x="' + (n[1] - W) + '" y="' + (n[2] - H) + '" width="' + 2 * W + '" height="' + 2 * H + '" rx="9"/>' +
          '<text x="' + n[1] + '" y="' + (n[2] - 4) + '">' + id + (on ? " · hop " + h : "") + '</text><text class="sub" x="' + n[1] + '" y="' + (n[2] + 13) + '">' + esc(n[0]) + "</text></g>"; }).join("") + "</svg></div>";
  }
  function mean(list, side) {
    var word = side === "forward" ? "Forward mean, from the activities directly before it" : "Reverse mean, from the activities directly after it";
    if (st.dir !== "both" && st.dir !== side) return "<li>" + word + ": hidden by your direction choice. The model always uses both.</li>";
    return "<li>" + word + ": " + (list.length ? list.map(function (m) { return "<b>" + m + "</b> " + esc(NODES[m][0]) + " (share 1/" + list.length + ")"; }).join(", ") : "none, so this part adds no neighbour information") + ".</li>";
  }
  function flow() {
    var r = reach(), id = st.node, far = Object.keys(r.hop).filter(function (x) { return r.hop[x] === 2; }).sort();
    var said = st.edges === "empty" ? "Empty links: every activity uses only its own description and context. The network and its number of parameters stay the same."
      : st.edges === "shuffled" ? "Shuffled links: each activity keeps its number of links in and out, but they join the wrong activities. This tests whether the real logic matters." : "Original links: they follow the example schedule.";
    var steps = st.hop === 0 ? ["Hop 0: the activity has only its own encoded features. No neighbour is used."]
      : ["<b>Layer 1</b> combines the state of " + id + " with two separate means. In the real model each has its own learned weights.<ul>" + mean(before(id), "forward") + mean(after(id), "reverse") + "</ul>The sum passes through ReLU and dropout, is added to the old state, and is normalised."];
    if (st.hop === 2) steps.push("<b>Layer 2</b> repeats this with the states from layer 1. Those already contain the neighbours of the neighbours. " + (far.length ? "So information also arrives from hop 2: " + far.join(", ") + "." : "Here no activity is two hops away."));
    return '<p class="gs-label"><strong>Illustrative example, newly made.</strong> This small schedule is invented. It is not Cambridge data, not your project and not the original Cambridge visualization. It shows which activities can inform each other, not what the trained model learned or predicted.</p>' +
      '<div class="gs-controls">' + radios("hop", "Hops", [[0, "0"], [1, "1"], [2, "2"]]) + radios("dir", "Direction", [["forward", "Forward"], ["reverse", "Reverse"], ["both", "Both (as in the model)"]]) +
      radios("edges", "Links", [["original", "Original"], ["shuffled", "Shuffled"], ["empty", "Empty"]]) + "</div>" +
      '<p class="note">Select an activity. An arrow goes from an activity to the one after it. Blue marks what reaches the selected activity.</p>' + svgFlow(r) +
      '<div class="gs-explain" role="status"><h3>' + id + " · " + esc(NODES[id][0]) + "</h3><p>" + said + "</p>" + steps.map(function (s) { return "<div>" + s + "</div>"; }).join("") +
      "<p>Reached within " + st.hop + (st.hop === 1 ? " hop: " : " hops: ") + (Object.keys(r.hop).length - 1) + " of the 8 other activities.</p></div>" +
      "<details><summary>Show as a table</summary>" + table(["Activity", "Directly before it", "Directly after it", "Hop from " + id], Object.keys(NODES).map(function (x) { return [x + " " + NODES[x][0], before(x).join(", ") || "None", after(x).join(", ") || "None", r.hop[x] === undefined ? "Not reached" : r.hop[x]]; })) + "</details>";
  }

  // ---- Facts and recorded results ----
  function table(head, rows) {
    return '<div class="table-wrap"><table class="status"><thead><tr>' + head.map(function (h) { return '<th scope="col">' + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + esc(c) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
  }
  function chain(list) { return '<ol class="gs-layers">' + list.map(function (l) { return "<li><strong>" + l[0] + "</strong><span>" + l[1] + "</span></li>"; }).join("") + "</ol>"; }
  function model() {
    return chain([["Input", "One row per activity: text features and context. 142 inputs in Stage 3.7, 128 in the 4 December controls."], ["Encoder", "Linear to 64 units, ReLU, dropout 0.2."],
      ["Message passing 1", "Forward mean from predecessors plus reverse mean from successors, each with its own weights. ReLU, dropout 0.2, residual, LayerNorm."], ["Message passing 2", "The same structure with new weights. An activity now sees two hops."],
      ["Output head", "Linear 64 to 64, ReLU, linear to 1. The result is log(1 + calendar days) for the activity."]]) +
      "<h3>Parameters</h3>" + table(["Part", "Parameters with 128 inputs (4 December)"], [["Encoder", "8,256"], ["Four SAGEConv parts: 2 layers × 2 directions", "4 × 8,256 = 33,024"], ["Two LayerNorm", "2 × 128 = 256"], ["Output head", "4,225"], ["Total", "45,761"]]) +
      '<p class="note">Stage 3.7 had 142 inputs and 46,657 parameters. Both totals were checked with the original model class and random weights. No trained weights are in this application.</p>' +
      "<h3>No-edge control</h3><p>The control is the same network with the same number of parameters. Only its link list is empty, so every activity stands alone. The difference between the two shows the effect of the schedule logic.</p>";
  }
  function graph() {
    var g = D.graph;
    return "<h3>How the graph was built</h3><ol><li>One graph for each of " + g.projects + " development projects.</li><li>One node for each exported activity. Only eligible completed activities have a label.</li><li>One directed link from each predecessor to its activity, plus the same link in reverse.</li><li>The four relation types were merged into one, and lags were not used.</li></ol>" +
      table(["Recorded for the development graphs", "Value"], [["Activities (nodes)", big(g.nodes)], ["Activities with a label", big(g.labelled)], ["Directed links after cleaning", big(g.edges)], ["Link records dropped", big(g.dropped)], ["Largest project, activities", big(g.largest)], ["Projects whose links contain a loop", g.cycles], ["Labelled activities without any link", (g.isolated * 100).toFixed(1) + "%"], ["Texts with an outcome phrase removed", g.masked]]) +
      "<h3>Relation types in the source data</h3>" + table(["Type", "Links"], [["Finish to start", big(g.types.FS)], ["Start to start", big(g.types.SS)], ["Finish to finish", big(g.types.FF)], ["Start to finish", big(g.types.SF)]]) +
      "<h3>Features</h3><p>Both experiments used only the activity description, the project type and the UK region. Dates, lags and recorded outcomes were not inputs.</p>" +
      table(["Step", "Stage 3.7", "4 December controls"], [["Text", "TF-IDF with up to 50,000 single words and word pairs, reduced to 128 values, standardised", "128 hashed bins for words and categories together, weighted by rarity, scaled to unit length"], ["Project type and region", "One column for each value", "In the same 128 bins"], ["Fitted on", "Fitting projects of the fold only", "Fitting projects of the fold only"]]);
  }
  function training() {
    return "<p>The aim was to predict the reported elapsed calendar days of completed activities. Projects stayed together in blocks, so one project was never in both training and validation.</p>" +
      chain([["Split", "70 development blocks in five fixed folds. Each fold is validated once."], ["Fit", "Features and model are fitted on the other folds, except a small stopping set."], ["Stop", "Training ends when the error on the stopping set no longer improves."], ["Repeat", "Three random seeds for each fold and model."], ["Compare", "Error for each block, with a paired bootstrap interval over the 70 blocks."]]) +
      table(["Setting", "Stage 3.7", "4 December controls"], [["Loss", "Absolute error on log(1 + days)", "Absolute error on log(1 + days)"], ["Optimiser", "AdamW, rate 0.003, weight decay 0.0001", "AdamW, rate 0.001, weight decay 0.001"], ["Longest training", "150 epochs", "40 epochs"], ["Patience", "15 epochs", "8 epochs"], ["Seeds", "23051, 23052, 23053", "23051, 23052, 23053"], ["How seeds are combined", "Predictions averaged before the error", "Errors averaged"], ["Ridge baseline", "Strength 10 in four folds, 1 in one", "Strength 1"], ["Shuffled-edge control", "Not run", "Run"]]) +
      "<h3>Recorded training run, Stage 3.7</h3>" + curve();
  }
  function curve() {
    var runs = D.stage37.runs, r = runs[st.run], all = r.train.concat(r.stop), lo = Math.floor(Math.min.apply(null, all) * 5) / 5, hi = Math.ceil(Math.max.apply(null, all) * 5) / 5, n = r.train.length;
    var x = function (i) { return +(50 + i * 640 / Math.max(1, n - 1)).toFixed(1); }, y = function (v) { return +(20 + (hi - v) * 190 / (hi - lo)).toFixed(1); }, path = function (a) { return a.map(function (v, i) { return (i ? "L" : "M") + x(i) + " " + y(v); }).join(""); };
    var ticks = []; for (var k = 0; k <= 4; k++) ticks.push(lo + (hi - lo) * k / 4);
    var e = st.epoch === null ? r.best - 1 : Math.min(n - 1, st.epoch);
    return "<p><label>Run <select data-gs-run>" + runs.map(function (q, i) { return '<option value="' + i + '"' + (i === st.run ? " selected" : "") + ">" + esc(NAME[q.model] + ", fold " + q.fold + ", seed " + q.seed) + "</option>"; }).join("") + "</select></label></p>" +
      '<p class="gs-key"><span><i style="background:#1F4E9E"></i>Training projects</span><span><i style="background:#D64545"></i>Stopping projects</span></p><div class="gs-scroll"><svg class="gs-curve" viewBox="0 0 710 250" role="img" aria-label="Loss in each epoch. Use the epoch slider to read the values.">' +
      ticks.map(function (v) { return '<line class="gs-grid" x1="50" x2="690" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="42" y="' + (y(v) + 4) + '" text-anchor="end">' + v.toFixed(2) + "</text>"; }).join("") +
      '<line class="gs-best" x1="' + x(e) + '" x2="' + x(e) + '" y1="20" y2="210"/><path d="' + path(r.train) + '" stroke="#1F4E9E"/><path d="' + path(r.stop) + '" stroke="#D64545"/>' +
      '<circle cx="' + x(e) + '" cy="' + y(r.train[e]) + '" r="4.5" fill="#1F4E9E"/><circle cx="' + x(e) + '" cy="' + y(r.stop[e]) + '" r="4.5" fill="#D64545"/><text x="50" y="232">Epoch 1</text><text x="690" y="232" text-anchor="end">Epoch ' + n + "</text></svg></div>" +
      '<p><label>Epoch <input type="range" min="1" max="' + n + '" value="' + (e + 1) + '" data-gs-epoch></label></p><p role="status" id="gs-epoch">Epoch ' + (e + 1) + ": training " + r.train[e].toFixed(3) + ", stopping " + r.stop[e].toFixed(3) + ". Best epoch " + r.best + " of " + n + '.</p><p class="note">Recorded loss on log(1 + days). It is replayed from the result file; nothing is trained here.</p>';
  }
  var EXP = {
    stage23e: { name: "Stage 2.3E baselines", what: "99 held-out groups with 36,027 activities", measure: "activity MAE, where every activity counts equally", head: "No graph model was run in this experiment." },
    stage37: { name: "Stage 3.7", what: "70 development blocks, out-of-fold; not held-out", measure: "mean block MAE, where every block counts equally; the predictions of three seeds are averaged first", head: "GraphSAGE had a lower error than the no-edge control. The registered criterion was met." },
    dec04: { name: "4 December controls", what: "the same 70 development blocks, out-of-fold; not held-out", measure: "mean block MAE, where every block counts equally; the errors of three seeds are averaged", head: "GraphSAGE was not better than the no-edge control. The interval includes zero, and the criterion was not met." } };
  function bars(list) {
    var max = Math.max.apply(null, list.map(function (m) { return m.mae; }));
    return '<div class="gs-bars">' + list.map(function (m) { return '<div title="' + esc(NAME[m.model] + ": " + n2(m.mae) + " days") + '"><span>' + esc(NAME[m.model]) + '</span><span class="track"><i style="width:' + (m.mae / max * 100).toFixed(1) + "%;background:" + COLOR[m.model] + '"></i></span><b>' + n2(m.mae) + "</b></div>"; }).join("") + "</div>";
  }
  function intervals(list) {
    var lo = Math.min.apply(null, list.map(function (p) { return p.low; })) * 1.05, hi = Math.max.apply(null, list.map(function (p) { return p.high; }).concat(1)) * 1.1, x = function (v) { return +(190 + (v - lo) * 300 / (hi - lo)).toFixed(1); }, end = list.length * 34;
    return '<div class="gs-scroll"><svg class="gs-ci" viewBox="0 0 710 ' + (end + 34) + '" role="img" aria-label="Paired differences with 95% intervals"><line class="gs-zero" x1="' + x(0) + '" x2="' + x(0) + '" y1="6" y2="' + (end + 8) + '"/><text x="' + x(0) + '" y="' + (end + 26) + '" text-anchor="middle">0 = no difference</text>' +
      list.map(function (p, i) { var y = 22 + i * 34, t = signed(p.estimate) + " [" + signed(p.low) + ", " + signed(p.high) + "]"; return "<g><title>" + esc("GraphSAGE minus " + NAME[p.control] + ": " + t) + '</title><text x="180" y="' + (y + 4) + '" text-anchor="end">minus ' + esc(NAME[p.control].toLowerCase()) + '</text><line x1="' + x(p.low) + '" x2="' + x(p.high) + '" y1="' + y + '" y2="' + y + '" stroke="#1F4E9E" stroke-width="2"/><circle cx="' + x(p.estimate) + '" cy="' + y + '" r="5" fill="#1F4E9E"/><text x="515" y="' + (y + 4) + '">' + t + "</text></g>"; }).join("") + "</svg></div>";
  }
  function results() {
    var e = EXP[st.exp], d = D[st.exp], FOLDS = [0, 1, 2, 3, 4], names = function (list) { return list.map(function (m) { return NAME[m]; }); };
    var html = radios("exp", "Experiment", Object.keys(EXP).map(function (k) { return [k, EXP[k].name]; })) +
      '<p class="gs-label">These are three separate experiments. Do not rank one against another: the test data, the error measure or the training settings differ. Together they do not establish a consistent GraphSAGE advantage.</p>' +
      "<h3>" + e.name + "</h3><p><strong>" + e.head + "</strong></p><p>Evaluated on " + e.what + ". Error in calendar days as " + e.measure + ". Lower is better.</p>" + bars(d.models);
    if (st.exp === "stage23e") return html + table(["Model", "Activity MAE", "MAE with every group equal", "RMSE"], d.models.map(function (m) { return [NAME[m.model], n2(m.mae), n2(m.group), n2(m.rmse)]; })) + '<p class="note">The order of the models changes with the measure. By activity the median has the lowest error; by group the random forest has.</p>';
    var ms = d.models.map(function (m) { return m.model; }), nets = ms.filter(function (m) { return by(d.seeds, "model", m).length; });
    html += table(["Model", "Mean block MAE", "Activity MAE", "RMSE"], d.models.map(function (m) { return [NAME[m.model], n2(m.mae), n2(m.activity), n2(m.rmse)]; })) +
      "<h3>Uncertainty: GraphSAGE minus each comparison</h3><p>Below zero means that GraphSAGE had the lower error. The line is the paired 95% interval over the 70 blocks.</p>" + intervals(d.paired) +
      "<h3>By fold</h3>" + table(["Fold", "Blocks"].concat(names(ms)), FOLDS.map(function (f) { var r = by(d.folds, "fold", f); return [f, r[0].blocks].concat(ms.map(function (m) { return n2(by(r, "model", m)[0].mae); })); })) +
      '<p class="note">Folds 0, 1 and 2 each hold one large block. Folds 3 and 4 hold 67 of the 70 blocks and decide the average.</p>';
    if (st.exp === "stage37") return html + "<h3>By seed</h3>" + table(["Seed"].concat(names(nets)), [23051, 23052, 23053].map(function (s) { return [s].concat(nets.map(function (m) { return n2(by(by(d.seeds, "seed", s), "model", m)[0].mae); })); })) + '<p class="note">Mean block MAE of each seed alone. The spread between seeds is as large as the gain from the links.</p>';
    return html + "<h3>By fold and seed</h3>" + table(["Fold"].concat(nets.map(function (m) { return NAME[m] + " (seeds 23051 / 23052 / 23053)"; })), FOLDS.map(function (f) { return [f].concat(nets.map(function (m) { return by(by(d.seeds, "fold", f), "model", m).map(function (s) { return n2(s.mae); }).join(" / "); })); })) + '<p class="note">Block MAE in each fold, as recorded for each run.</p>';
  }
  function limits() {
    return "<ul><li>The evidence does not establish a consistent GraphSAGE advantage. Stage 3.7 met its criterion; the 4 December controls did not.</li><li>The gain in Stage 3.7 is small and comes mostly from small blocks. Its explained variance is about 1% (R² 0.014).</li><li>Both graph experiments used development data only. They are not a held-out test.</li><li>The source does not show which inputs were known before the work started, so this is not a tested forecast.</li><li>These are not validated construction scheduling predictions. No programme, cost or decision in this application uses them.</li><li>No independent verification of the experiments is on record.</li></ul>" +
      "<h3>What is not here</h3><p>Trained weights, fitted text features, the dataset and single predictions are withheld. The model therefore cannot run here, and its numbers were not reproduced. The original message-passing visualization is also withheld.</p>" +
      '<details><summary>Source files and SHA-256</summary><p class="note">Original Cambridge research files supplied by Chloe Hraibeh. Values are copied and rounded to four decimals.</p>' + table(["File", "SHA-256"], D.sources.map(function (s) { return [s.path, s.sha256]; })) + "</details>";
  }
  var VIEW = { flow: flow, model: model, graph: graph, training: training, results: results, limits: limits };
  var CHOICE = { tab: Object.keys(VIEW), node: Object.keys(NODES), hop: ["0", "1", "2"], dir: ["forward", "reverse", "both"], edges: Object.keys(EDGES), exp: Object.keys(EXP) };

  function inner() {
    return '<p class="note">Research view, newly made for PMI. Internal use only, not cleared for jury display. No model runs here.</p><div class="gs-tabs" role="group" aria-label="GraphSAGE explorer sections">' +
      TABS.map(function (t) { return '<button type="button" aria-pressed="' + (st.tab === t[0]) + '" data-gs-set="tab:' + t[0] + '">' + t[1] + "</button>"; }).join("") + '</div><div id="gs-view">' + VIEW[st.tab]() + "</div>";
  }
  function draw(focus) {
    var n = doc.getElementById("graphsage-explorer");
    if (!n) return;
    n.innerHTML = inner();
    var f = n.querySelector(focus); if (f) f.focus();
  }
  function set(key, value) {
    if (!Object.prototype.hasOwnProperty.call(CHOICE, key) || CHOICE[key].indexOf(String(value)) < 0) return;
    st[key] = key === "hop" ? Number(value) : value;
    draw('[data-gs-set="' + key + ":" + value + '"]');
  }
  function hit(e) { return e.target && e.target.closest ? e.target.closest("#graphsage-explorer [data-gs-set]") : null; }
  function is(e, what) { return e.target && e.target.matches && e.target.matches("#graphsage-explorer " + what); }
  doc.addEventListener("click", function (e) { var b = hit(e); if (b) { var p = b.getAttribute("data-gs-set").split(":"); set(p[0], p[1]); } });
  doc.addEventListener("keydown", function (e) { var b = hit(e); if (b && b.tagName.toLowerCase() === "g" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); set("node", b.getAttribute("data-gs-set").split(":")[1]); } });
  doc.addEventListener("input", function (e) { if (is(e, "[data-gs-epoch]")) { st.epoch = Number(e.target.value) - 1; draw("[data-gs-epoch]"); } });
  doc.addEventListener("change", function (e) { if (is(e, "[data-gs-run]")) { st.run = Number(e.target.value); st.epoch = null; draw("[data-gs-run]"); } });
  R.graphsage = { html: function () { return '<div id="graphsage-explorer">' + inner() + "</div>"; }, set: set, reach: reach, state: st, example: { nodes: NODES, edges: EDGES } };
})(window);
