/* PMI R2 - Duration V1 MLP forward pass and out-of-distribution gate.
 * Pure functions, no dependencies. Works in the browser (window.PMI_R2.mlp) and Node (module.exports).
 * Mirrors the fitted pipeline: median imputation -> StandardScaler -> Linear/ReLU x2 -> Linear -> target inverse.
 */
(function (root) {
  "use strict";

  function standardize(model, raw) {
    var p = model.preprocessing;
    return model.features.map(function (name, i) {
      var v = raw[name];
      var x = (typeof v === "number" && isFinite(v)) ? v : p.imputer_median[i];
      return (x - p.scaler_mean[i]) / p.scaler_scale[i];
    });
  }

  function dense(layer, input) {
    var pre = layer.W.map(function (row, j) {
      var s = layer.b[j];
      for (var k = 0; k < row.length; k++) s += row[k] * input[k];
      return s;
    });
    var post = layer.activation === "relu" ? pre.map(function (v) { return v > 0 ? v : 0; }) : pre.slice();
    return { pre: pre, post: post };
  }

  /** Full forward pass. Returns every intermediate so the 3D view can animate real activations. */
  function forward(model, raw) {
    var z = standardize(model, raw);
    var l1 = dense(model.layers[0], z);
    var l2 = dense(model.layers[1], l1.post);
    var l3 = dense(model.layers[2], l2.post);
    var yStd = l3.post[0];
    return {
      z: z, h1pre: l1.pre, h1: l1.post, h2pre: l2.pre, h2: l2.post, yStd: yStd,
      projdura: yStd * model.preprocessing.target_scale + model.preprocessing.target_mean,
      activations: [z, l1.post, l2.post, [yStd]]
    };
  }

  /** Apply the R2 OOD policy. Any failure withholds the estimate. */
  function checkOOD(policy, model, raw, z) {
    var failures = [];
    var feats = model.features;
    function fail(rule, feature, msg) { failures.push({ rule: rule.id, feature: feature, message: msg }); }
    policy.rules.forEach(function (rule) {
      var targets = rule.features === "all" ? feats : (rule.features || [rule.feature]);
      targets.forEach(function (f) {
        var v = raw[f];
        var present = typeof v === "number" && isFinite(v);
        if (rule.kind === "required" && !present) fail(rule, f, f + " is missing or not a finite number");
        if (!present) return;
        if (rule.kind === "non_negative" && v < 0) fail(rule, f, f + " = " + v + " is negative");
        if (rule.kind === "integer" && Math.floor(v) !== v) fail(rule, f, f + " = " + v + " is not a whole number");
        if (rule.kind === "envelope" && (v < rule.min || v > rule.max))
          fail(rule, f, f + " = " + v + " is outside the documented training range " + rule.min + "-" + rule.max);
        if (rule.kind === "zscore") {
          var zi = z[feats.indexOf(f)];
          if (Math.abs(zi) > rule.max_abs_z) fail(rule, f, f + " is " + Math.abs(zi).toFixed(2) + " fit SD from the fit mean (limit " + rule.max_abs_z + ")");
        }
      });
    });
    return { withheld: failures.length > 0, failures: failures };
  }

  function infer(model, policy, raw) {
    var out = forward(model, raw);
    out.ood = checkOOD(policy, model, raw, out.z);
    return out;
  }

  var api = { standardize: standardize, forward: forward, checkOOD: checkOOD, infer: infer };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) { root.PMI_R2 = root.PMI_R2 || {}; root.PMI_R2.mlp = api; }
})(typeof window !== "undefined" ? window : null);
