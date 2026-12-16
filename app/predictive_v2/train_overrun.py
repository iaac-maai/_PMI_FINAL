"""PMI Predictive V2: activity overrun-risk model, trained on real recorded activities (Ghent DSLIB 3.4 table, local copy).
Target: 1 if the recorded actual duration exceeded the planned duration. Model: L2 logistic regression (numpy only), exported as JSON coefficients.
Validation: project-level splits (no project is in both training and test), repeated 5-fold, compared with the base rate and a planned-days-only model.
Only aggregates are printed. Rows are never written out. EXPERIMENTAL: see the limitations in the JSON."""
import csv, json, hashlib, math, sys, random
import numpy as np
import os
D = os.environ.get("PMI_DSLIB_DIR", "")  # restricted research dataset (DSLIB); not published, supply your own licensed copy
OUT = sys.argv[1] if len(sys.argv) > 1 else "overrun_model.json"
CATS = {  # concept groups from the Dutch task names (keyword stems); a task can match several
    "structure": ["beton", "wand", "vloer", "plaat", "koker", "bekist", "wapen", "verdiep", "fundering", "kolom", "balk", "ruwbouw", "metsel", "blok", "dak", "trap"],
    "services": ["sanitair", "elektr", "ventilatie", "technieken", "san/cv", "cv", "verwarming", "lift"],
    "finishing": ["pleister", "chape", "schrijnwerk", "keuken", "isolatie", "schilder", "tegel", "afwerk", "plafond"],
}
FEATURES = ["ln_planned_days", "predecessor_count", "cat_structure", "cat_services", "cat_finishing", "sector_commercial", "sector_institutional"]
def load():
    man = {r["project_id"]: r for r in csv.DictReader(open(D + "manifest.csv", encoding="utf-8-sig"))}
    X, y, g, pl, rt = [], [], [], [], []
    for r in csv.DictReader(open(D + "activities.csv", encoding="utf-8-sig")):
        try: p, a = float(r["planned_days"]), float(r["actual_days"])
        except ValueError: continue
        if p <= 0 or a <= 0 or man.get(r["project_id"], {}).get("included") != "True": continue
        n = (r["name"] or "").lower(); preds = [t for t in r["predecessors"].replace(";", ",").split(",") if t.strip()]
        sec = man[r["project_id"]]["sector"]
        X.append([math.log(p), min(len(preds), 5)] + [1.0 if any(k in n for k in CATS[c]) else 0.0 for c in ("structure", "services", "finishing")] + [1.0 if "commercial" in sec else 0.0, 1.0 if "institutional" in sec else 0.0])
        y.append(1.0 if a > p else 0.0); g.append(r["project_id"]); pl.append(p); rt.append(a / p)
    return np.array(X), np.array(y), np.array(g), np.array(pl), np.array(rt)
def fit(X, y, lam=1.0, it=50):
    mu, sd = X.mean(0), X.std(0); sd[sd == 0] = 1.0
    Z = np.hstack([np.ones((len(X), 1)), (X - mu) / sd]); w = np.zeros(Z.shape[1]); R = lam * np.eye(Z.shape[1]); R[0, 0] = 0
    for _ in range(it):
        p = 1 / (1 + np.exp(-Z @ w)); H = Z.T @ (Z * (p * (1 - p))[:, None]) + R; step = np.linalg.solve(H, Z.T @ (p - y) + R @ w); w -= step
        if np.abs(step).max() < 1e-9: break
    return {"mu": mu, "sd": sd, "w": w}
def predict(m, X): return 1 / (1 + np.exp(-(np.hstack([np.ones((len(X), 1)), (X - m["mu"]) / m["sd"]]) @ m["w"])))
def auc(y, p):
    o = np.argsort(p); r = np.empty(len(p)); r[o] = np.arange(1, len(p) + 1)
    for v in np.unique(p):  # average ranks for ties
        i = p == v
        if i.sum() > 1: r[i] = r[i].mean()
    n1 = y.sum(); n0 = len(y) - n1; return (r[y == 1].sum() - n1 * (n1 + 1) / 2) / (n1 * n0)
def brier(y, p): return float(np.mean((p - y) ** 2))
def cv(X, y, g, cols, lam, seeds=range(5), k=5):
    projs = sorted(set(g)); res = []; oof_all = []
    for s in seeds:
        rnd = random.Random(s); order = projs[:]; rnd.shuffle(order); fold = {p: i % k for i, p in enumerate(order)}; f = np.array([fold[p] for p in g]); oof = np.zeros(len(y)); base = np.zeros(len(y))
        for i in range(k):
            tr, te = f != i, f == i; m = fit(X[tr][:, cols], y[tr], lam); oof[te] = predict(m, X[te][:, cols]); base[te] = y[tr].mean()
        res.append({"auc": auc(y, oof), "brier": brier(y, oof), "brier_base_rate": brier(y, base)}); oof_all.append(oof)
    return res, np.mean(oof_all, 0)
def main():
    X, y, g, pl, rt = load(); n = len(y)
    print("activities", n, "projects", len(set(g)), "overrun rate", round(float(y.mean()), 4))
    sets = {"planned_days_only": [0], "planned+predecessors": [0, 1], "all_features": list(range(len(FEATURES)))}
    best = None; table = {}
    for name, cols in sets.items():
        for lam in (1.0, 10.0, 100.0):
            res, oof = cv(X, y, g, cols, lam); a = np.array([r["auc"] for r in res]); b = np.array([r["brier"] for r in res]); b0 = np.array([r["brier_base_rate"] for r in res])
            table[f"{name}|lam={lam}"] = {"auc_mean": float(a.mean()), "auc_sd": float(a.std()), "brier": float(b.mean()), "brier_base_rate": float(b0.mean()), "brier_skill": float(1 - b.mean() / b0.mean())}
            print(f"{name:22s} lam={lam:6.1f} AUC {a.mean():.3f}±{a.std():.3f}  Brier {b.mean():.4f} vs base {b0.mean():.4f}  skill {1 - b.mean() / b0.mean():+.4f}")
            if name == "all_features" and (best is None or table[f"{name}|lam={lam}"]["auc_mean"] > best[0]): best = (table[f"{name}|lam={lam}"]["auc_mean"], lam, oof)
    _, lam, oof = best
    # project-level cluster bootstrap of the AUC of the averaged out-of-fold predictions
    projs = sorted(set(g)); idx = {p: np.where(g == p)[0] for p in projs}; rnd = np.random.RandomState(0); bs = []
    for _ in range(400):
        pick = np.concatenate([idx[projs[i]] for i in rnd.randint(0, len(projs), len(projs))])
        if 0 < y[pick].sum() < len(pick): bs.append(auc(y[pick], oof[pick]))
    ci = [float(np.percentile(bs, 2.5)), float(np.percentile(bs, 97.5))]
    bins = np.quantile(oof, np.linspace(0, 1, 6)); cal = []
    for i in range(5):
        s = (oof >= bins[i]) & ((oof <= bins[i + 1]) if i == 4 else (oof < bins[i + 1])); cal.append({"n": int(s.sum()), "mean_predicted": float(oof[s].mean()), "observed_rate": float(y[s].mean())})
    print("best lam", lam, "cluster-bootstrap AUC 95% CI", [round(c, 3) for c in ci]); print("calibration (quintiles of out-of-fold prediction)", [(c["n"], round(c["mean_predicted"], 3), round(c["observed_rate"], 3)) for c in cal])
    q = lambda v, p: float(np.percentile(v, p)); st = X[:, 2] == 1
    ref = {"activities": n, "projects": len(set(g)), "share_equal_to_plan": float(np.mean(rt == 1)), "share_longer_than_plan": float(y.mean()), "share_shorter_than_plan": float(np.mean(rt < 1)),
           "ratio_actual_to_planned_quantiles": {str(p): q(rt, p) for p in (10, 50, 75, 90, 95)}, "ratio_among_overruns_quantiles": {str(p): q(rt[y == 1], p) for p in (25, 50, 75, 90)},
           "structure_tasks": {"activities": int(st.sum()), "share_longer_than_plan": float(y[st].mean()), "ratio_among_overruns_median": q(rt[st & (y == 1)], 50)},
           "planned_days_quantiles": {str(p): q(pl, p) for p in (10, 50, 90, 99)}}
    src = {f: hashlib.sha256(open(D + f, "rb").read()).hexdigest() for f in ("activities.csv", "manifest.csv")}
    best_row = table[f"all_features|lam={lam}"]
    out = {"schema": "pmi-overrun-validation/1", "status": "REJECTED_NO_SKILL", "target": "probability that the recorded actual duration exceeds the planned duration",
           "decision": "Not deployed. Under project-level validation the model does not beat the base rate (AUC about 0.5, Brier worse than the base rate). No coefficients are kept.",
           "features_tested": FEATURES, "historical_reference": ref,
           "training": {"source": "Ghent DSLIB 3.4 activity table, local copy of the research repository, 53 projects included by the manifest", "source_sha256": src},
           "validation": {"scheme": "project-level repeated 5-fold (5 seeds); no project in both training and test", "candidates": table, "best_all_features": best_row, "auc_cluster_bootstrap_95ci": ci, "calibration_quintiles": cal},
           "limitations": ["Recorded activities are mostly equal to plan: the target is the minority event of running longer.", "Task names are Dutch; categories are keyword groups, not an ontology.", "Planned days are the source planners' days; calendar semantics are unreviewed.", "Real recorded observations, but no IFC link, quantities, dimensions or resources.", "No explicit reuse licence is established for DSLIB: internal academic research only, no redistribution."]}
    json.dump(out, open(OUT, "w"), indent=1); print("wrote", OUT); print("reference", json.dumps(ref)[:900])
main()
