"""Experiment 1: can a few readily obtainable baseline characteristics predict who responds to tinnitus treatment
nearly as well as a model that also gets the full clinical work-up?

Data: Cai et al. 2017, 102 patients, 7 days of sound-masking therapy; "responded" = THI improved by 7+ points.

The two models differ only in the information they get. Both are the same algorithm: logistic regression with a
penalty against large coefficients (L2), its strength chosen by an inner cross-validation on the training patients.
  - Reduced (4 characteristics a patient can tell you, no equipment): age, which ear, how long they've had
    tinnitus, and the THI questionnaire score.
  - Full (23 characteristics): the same 4, plus the clinical work-up: audiogram shape, hearing threshold of the
    tinnitus ear, tinnitus pitch match, loudness match, match type, and the hearing thresholds at 7 frequencies in
    both ears.

Fair test: 5-fold cross-validation repeated 100 times with different random splits, so every prediction is for a
patient the model never trained on. Decision rule fixed before the comparison: the reduced model is "comparable"
if the full model's AUC advantage is below 0.05, judged by the upper end of its 95% bootstrap interval.

Confidence: each prediction comes from 200 versions of the model, each trained on a resampled set of patients
(bootstrap). NOVA-T only gives a verdict ("likely" or "unlikely to respond") when at least 90% of the versions are
on the same side of 50%; otherwise it says it can't tell. How often those verdicts were right is checked on
patients the models never saw.

Writes results/exp1_response/ (figures and metrics.json), app/models/response.json (the model the app uses) and
tests/fixtures/response_vectors.json (so the app's JavaScript is checked against Python).
Run: python analysis/treatment_response.py   (about 10 minutes)
"""
import json
import warnings
from datetime import date
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from joblib import Parallel, delayed
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression, LogisticRegressionCV
from sklearn.metrics import brier_score_loss, roc_auc_score, roc_curve
from sklearn.model_selection import StratifiedKFold

import datasets
import plot_style

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "results" / "exp1_response"
MODEL_PATH = ROOT / "app" / "models" / "response.json"
FIXTURE_PATH = ROOT / "tests" / "fixtures" / "response_vectors.json"

SEED = 2026
FOLDS = 5
REPEATS = 100          # repeated cross-validation for the main comparison
REPEATS_EXTRA = 50     # secondary and sensitivity analyses
CONF_REPEATS = 20      # repeats used to check the confidence rule (each fold trains BOOT_CV bootstrap models)
BOOT = 200             # bootstrap models in the app's final ensemble
BOOT_CV = 100          # bootstrap models per fold when checking confidence, and for replaying real patients
AGREE = 0.90           # a verdict needs at least this share of the bootstrap models on the same side of 50%
MARGIN = 0.05          # pre-set: comparable if the upper 95% bound of AUC(full) - AUC(reduced) is below this
N_BOOT_CI = 2000       # bootstrap resamples for confidence intervals
CS = np.logspace(-3, 2, 16)
LEARNING_SIZES = [25, 40, 55, 70, 81]

FREQS = datasets.FREQS
READILY = ["age", "side", "duration", "thi"]
CLINICAL_SUMMARY = ["audiogram", "pta", "pitch", "loudness", "match"]
THRESHOLDS = [f"tin_{f}" for f in FREQS] + [f"oth_{f}" for f in FREQS]
CATEGORICAL = {
    "side": ["left", "right", "both"],
    "duration": ["lt1m", "1to3m", "gt3m"],
    "audiogram": ["flat", "gentle", "steep", "other"],
    "pitch": ["high", "mid", "low"],
    "match": ["tone", "noise"],
}
SETS = {
    "reduced": READILY,
    "full": READILY + CLINICAL_SUMMARY + THRESHOLDS,
    "clinical": CLINICAL_SUMMARY + THRESHOLDS,
}
# Secondary models, each with a reason given in advance (not picked by looking at results).
SECONDARY = {
    "thi_only": (["thi"], "THI questionnaire alone (the best-known predictor of tinnitus treatment outcome)"),
    "age_thi": (["age", "thi"], "Age + THI"),
    "published": (["age", "audiogram", "thi"], "The variables Cai et al. found significant: age, audiogram shape, THI"),
    "full_summary": (READILY + CLINICAL_SUMMARY, "Full model without the 14 single-frequency thresholds"),
}
NAMES = {
    "reduced": "Reduced: 4 readily obtainable characteristics",
    "full": "Full: + clinical work-up (23 characteristics)",
    "clinical": "Clinical work-up only (19 characteristics)",
}
LABELS = {
    "age": "Age", "side": "Which ear", "duration": "How long", "thi": "THI score", "audiogram": "Audiogram shape",
    "pta": "Hearing threshold, tinnitus ear", "pitch": "Tinnitus pitch match", "loudness": "Tinnitus loudness match",
    "match": "Match type",
}


# ---------- Design matrix ----------

def design(d, variables):
    cols, names = [], []
    for v in variables:
        if v in CATEGORICAL:
            for opt in CATEGORICAL[v][1:]:
                cols.append((d[v] == opt).to_numpy(dtype=float))
                names.append(f"{v}={opt}")
        else:
            cols.append(d[v].to_numpy(dtype=float))
            names.append(v)
    return np.column_stack(cols), names


# ---------- Model ----------

class Scaler:
    def fit(self, X):
        self.mean = X.mean(axis=0)
        self.sd = X.std(axis=0)
        self.sd[self.sd == 0] = 1.0
        return self

    def __call__(self, X):
        return (X - self.mean) / self.sd


def choose_c(Xs, y, seed):
    """Penalty strength by an inner 5-fold cross-validation (log loss), on training patients only."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        m = LogisticRegressionCV(Cs=CS, cv=StratifiedKFold(5, shuffle=True, random_state=seed), l1_ratios=(0,),
                                 scoring="neg_log_loss", max_iter=5000, use_legacy_attributes=False).fit(Xs, y)
    return float(m.C_)


def fit_lr(Xs, y, C):
    return LogisticRegression(C=C, max_iter=5000).fit(Xs, y)


def raw_coefficients(model, scaler):
    """Coefficients on the original units, so the app can use them directly: logit = intercept + sum(coef * x)."""
    coef = model.coef_[0] / scaler.sd
    intercept = model.intercept_[0] - np.sum(model.coef_[0] * scaler.mean / scaler.sd)
    return float(intercept), coef


def fold_predict(X, y, train, test, seed):
    sc = Scaler().fit(X[train])
    C = choose_c(sc(X[train]), y[train], seed)
    m = fit_lr(sc(X[train]), y[train], C)
    return m.predict_proba(sc(X[test]))[:, 1], C


def splits(y, repeat):
    return list(StratifiedKFold(FOLDS, shuffle=True, random_state=SEED + repeat).split(np.zeros(len(y)), y))


def one_repeat(X, y, r, rows=None):
    """Out-of-fold predictions for one repeat. `rows` limits training and testing to a subset (sensitivity analysis)."""
    idx = np.arange(len(y)) if rows is None else rows
    Xr, yr = X[idx], y[idx]
    p = np.zeros(len(yr))
    for k, (train, test) in enumerate(StratifiedKFold(FOLDS, shuffle=True, random_state=SEED + r).split(Xr, yr)):
        p[test], _ = fold_predict(Xr, yr, train, test, SEED + 1000 * r + k)
    return p


def cv_predictions(X, y, repeats, rows=None):
    return np.array(Parallel(n_jobs=-1)(delayed(one_repeat)(X, y, r, rows) for r in range(repeats)))


def rf_repeat(X, y, r):
    p = np.zeros(len(y))
    for train, test in splits(y, r):
        m = RandomForestClassifier(n_estimators=500, min_samples_leaf=3, random_state=SEED + r, n_jobs=1).fit(X[train], y[train])
        p[test] = m.predict_proba(X[test])[:, 1]
    return p


# ---------- Metrics ----------

def auc_ci(y, p, seed=SEED):
    rng = np.random.default_rng(seed)
    vals = []
    n = len(y)
    while len(vals) < N_BOOT_CI:
        i = rng.integers(0, n, n)
        if y[i].min() != y[i].max():
            vals.append(roc_auc_score(y[i], p[i]))
    return [float(v) for v in np.percentile(vals, [2.5, 97.5])]


def paired_delta(y, p_a, p_b, seed=SEED):
    """AUC(b) - AUC(a), with a paired bootstrap 95% interval (the same resampled patients for both)."""
    rng = np.random.default_rng(seed)
    vals = []
    n = len(y)
    while len(vals) < N_BOOT_CI:
        i = rng.integers(0, n, n)
        if y[i].min() != y[i].max():
            vals.append(roc_auc_score(y[i], p_b[i]) - roc_auc_score(y[i], p_a[i]))
    vals = np.array(vals)
    return {"delta": float(roc_auc_score(y, p_b) - roc_auc_score(y, p_a)), "ci": [float(v) for v in np.percentile(vals, [2.5, 97.5])],
            "share_full_better": float(np.mean(vals > 0))}


def calibration(y, p):
    """Slope and intercept of a logistic recalibration (1 and 0 are perfect), plus 5 bins for a reliability chart."""
    logit = np.log(np.clip(p, 1e-6, 1 - 1e-6) / np.clip(1 - p, 1e-6, 1))
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        m = LogisticRegression(C=1e6, max_iter=5000).fit(logit[:, None], y)
    order = np.argsort(p)
    bins = []
    for chunk in np.array_split(order, 5):
        k = len(chunk)
        obs = y[chunk].mean()
        se = np.sqrt(max(obs * (1 - obs), 1e-9) / k)
        bins.append({"predicted": float(p[chunk].mean()), "observed": float(obs), "n": int(k),
                     "ci": [float(max(0, obs - 1.96 * se)), float(min(1, obs + 1.96 * se))]})
    return {"slope": float(m.coef_[0][0]), "intercept": float(m.intercept_[0]), "bins": bins}


def summarize(y, P):
    per_repeat = np.array([roc_auc_score(y, p) for p in P])
    pm = P.mean(axis=0)
    return {
        "auc": float(roc_auc_score(y, pm)),
        "auc_ci": auc_ci(y, pm),
        "auc_per_repeat_mean": float(per_repeat.mean()),
        "auc_per_repeat_range": [float(v) for v in np.percentile(per_repeat, [2.5, 97.5])],
        "brier": float(np.mean([brier_score_loss(y, p) for p in P])),
        "accuracy": float(np.mean([((p >= 0.5) == y).mean() for p in P])),
        "sensitivity": float(np.mean([((p >= 0.5) & (y == 1)).sum() / (y == 1).sum() for p in P])),
        "specificity": float(np.mean([((p < 0.5) & (y == 0)).sum() / (y == 0).sum() for p in P])),
        "calibration": calibration(y, pm),
    }


# ---------- Confidence: bootstrap ensembles inside each training fold ----------

def ensemble(X, y, C, scaler, n_models, seed):
    """`n_models` models, each trained on a bootstrap resample of (X, y). Returns intercepts and coefficients (raw units)."""
    rng = np.random.default_rng(seed)
    Xs = scaler(X)
    out = []
    while len(out) < n_models:
        i = rng.integers(0, len(y), len(y))
        if y[i].min() == y[i].max():
            continue
        m = fit_lr(Xs[i], y[i], C)
        out.append(raw_coefficients(m, scaler))
    return np.array([a for a, _ in out]), np.array([b for _, b in out])


def ensemble_probs(intercepts, coefs, X):
    """Every model's probability for every row: shape (n_models, n_rows)."""
    return 1 / (1 + np.exp(-(intercepts[:, None] + coefs @ X.T)))


def verdicts(probs):
    """From each patient's ensemble probabilities: mean, 10th and 90th percentiles, vote share and verdict.

    A verdict needs at least AGREE of the models on the same side of 50% (counted in whole models, so "likely" and
    "unlikely" need exactly the same number of votes)."""
    n_models = probs.shape[0]
    need = int(np.ceil(AGREE * n_models - 1e-9))
    votes = (probs >= 0.5).sum(axis=0)
    verdict = np.where(votes >= need, "likely", np.where(n_models - votes >= need, "unlikely", "uncertain"))
    return {"mean": probs.mean(axis=0), "lo": np.percentile(probs, 10, axis=0), "hi": np.percentile(probs, 90, axis=0),
            "vote": votes / n_models, "verdict": verdict}


def confidence_repeat(X, y, r, keep=False):
    n = len(y)
    res = {k: np.zeros(n) for k in ["mean", "lo", "hi", "vote"]}
    res["verdict"] = np.empty(n, dtype=object)
    res["fold"] = np.zeros(n, dtype=int)
    models = []
    for k, (train, test) in enumerate(splits(y, r)):
        sc = Scaler().fit(X[train])
        C = choose_c(sc(X[train]), y[train], SEED + 1000 * r + k)
        a, b = ensemble(X[train], y[train], C, sc, BOOT_CV, SEED + 7919 * r + k)
        v = verdicts(ensemble_probs(a, b, X[test]))
        for key in ["mean", "lo", "hi", "vote", "verdict"]:
            res[key][test] = v[key]
        res["fold"][test] = k
        if keep:
            models.append({"C": C, "intercepts": a, "coefs": b})
    return (res, models) if keep else res


def verdict_metrics(y, res):
    v = res["verdict"]
    call = res["mean"] >= 0.5
    decided = v != "uncertain"
    right = ((v == "likely") & (y == 1)) | ((v == "unlikely") & (y == 0))
    return {
        "coverage": float(decided.mean()),
        "accuracy_decided": float(right[decided].mean()) if decided.any() else None,
        "accuracy_uncertain": float((call[~decided] == y[~decided]).mean()) if (~decided).any() else None,
        "n_likely": int((v == "likely").sum()), "n_unlikely": int((v == "unlikely").sum()), "n_uncertain": int((v == "uncertain").sum()),
        "likely_right": int(((v == "likely") & (y == 1)).sum()), "unlikely_right": int(((v == "unlikely") & (y == 0)).sum()),
    }


def mean_metrics(rows):
    keys = rows[0].keys()
    return {k: float(np.mean([r[k] for r in rows if r[k] is not None])) for k in keys}


# ---------- Learning curve ----------

def learning_repeat(X, y, r, size):
    p = np.zeros(len(y))
    rng = np.random.default_rng(SEED + 31 * r + size)
    for k, (train, test) in enumerate(splits(y, r)):
        if size < len(train):
            pos, neg = train[y[train] == 1], train[y[train] == 0]
            n_pos = int(round(size * len(pos) / len(train)))
            train = np.concatenate([rng.choice(pos, n_pos, replace=False), rng.choice(neg, size - n_pos, replace=False)])
        p[test], _ = fold_predict(X, y, train, test, SEED + 1000 * r + k)
    return roc_auc_score(y, p)


# ---------- Rules of thumb ----------

def rule_point(y, call, name, text):
    tp = int((call & (y == 1)).sum())
    tn = int((~call & (y == 0)).sum())
    return {"id": name, "text": text, "accuracy": float((call == y).mean()),
            "sensitivity": tp / int((y == 1).sum()), "specificity": tn / int((y == 0).sum())}


# ---------- Main ----------

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    d = datasets.load_cai()
    y = d["responded"].to_numpy()
    X = {k: design(d, v)[0] for k, v in {**SETS, **{k: v[0] for k, v in SECONDARY.items()}}.items()}
    names = {k: design(d, v)[1] for k, v in SETS.items()}
    print(f"{len(y)} patients, {y.sum()} responded. Reduced: {X['reduced'].shape[1]} columns; full: {X['full'].shape[1]} columns.")

    # 1. Main comparison: the same 100 splits for every model, so the comparison is paired.
    P = {}
    for k in SETS:
        P[k] = cv_predictions(X[k], y, REPEATS)
        print(f"  {k:9s} AUC {roc_auc_score(y, P[k].mean(0)):.3f}")
    main_metrics = {k: summarize(y, P[k]) for k in SETS}
    pm = {k: P[k].mean(axis=0) for k in SETS}
    delta = paired_delta(y, pm["reduced"], pm["full"])
    delta_clin = paired_delta(y, pm["clinical"], pm["reduced"])
    upper = delta["ci"][1]
    if upper < MARGIN:
        conclusion = "comparable"
    elif delta["ci"][0] > 0:
        conclusion = "full-better"
    else:
        conclusion = "inconclusive"
    delta.update({"margin": MARGIN, "conclusion": conclusion})
    per_repeat_delta = np.array([roc_auc_score(y, P["full"][r]) - roc_auc_score(y, P["reduced"][r]) for r in range(REPEATS)])
    delta["repeats_full_better"] = float(np.mean(per_repeat_delta > 0))
    print(f"  AUC(full) - AUC(reduced) = {delta['delta']:+.3f}, 95% CI {delta['ci'][0]:+.3f} to {delta['ci'][1]:+.3f} -> {conclusion}")

    agreement = {
        "same_call": float(((pm["reduced"] >= 0.5) == (pm["full"] >= 0.5)).mean()),
        "correlation": float(np.corrcoef(pm["reduced"], pm["full"])[0, 1]),
        "mean_abs_difference": float(np.abs(pm["reduced"] - pm["full"]).mean()),
    }

    # 2. Secondary models and sensitivity analyses.
    secondary = {}
    for k, (vars_, text) in SECONDARY.items():
        Pk = cv_predictions(X[k], y, REPEATS_EXTRA)
        secondary[k] = {"text": text, "characteristics": len(vars_), "auc": float(roc_auc_score(y, Pk.mean(0))),
                        "auc_ci": auc_ci(y, Pk.mean(0)), "accuracy": float(np.mean([((p >= 0.5) == y).mean() for p in Pk]))}
        print(f"  {k:12s} AUC {secondary[k]['auc']:.3f}")
    keep_rows = np.flatnonzero(~d["copied_audiogram"].to_numpy())
    Pr = cv_predictions(X["reduced"], y, REPEATS_EXTRA, rows=keep_rows)
    Pf = cv_predictions(X["full"], y, REPEATS_EXTRA, rows=keep_rows)
    yk = y[keep_rows]
    sens_dup = paired_delta(yk, Pr.mean(0), Pf.mean(0))
    sens_dup.update({"auc_reduced": float(roc_auc_score(yk, Pr.mean(0))), "auc_full": float(roc_auc_score(yk, Pf.mean(0))), "n": int(len(keep_rows))})
    rf = {k: np.array(Parallel(n_jobs=-1)(delayed(rf_repeat)(X[k], y, r) for r in range(REPEATS_EXTRA))) for k in ["reduced", "full"]}
    sens_rf = paired_delta(y, rf["reduced"].mean(0), rf["full"].mean(0))
    sens_rf.update({"auc_reduced": float(roc_auc_score(y, rf["reduced"].mean(0))), "auc_full": float(roc_auc_score(y, rf["full"].mean(0)))})
    summary_only = secondary["full_summary"]
    sensitivity = [
        {"id": "main", "text": "Main analysis (logistic regression, all 102 patients)",
         "auc_reduced": main_metrics["reduced"]["auc"], "auc_full": main_metrics["full"]["auc"], "delta": delta["delta"], "ci": delta["ci"]},
        {"id": "no_copies", "text": f"Leaving out the 5 patients with copied audiograms (n = {sens_dup['n']})",
         "auc_reduced": sens_dup["auc_reduced"], "auc_full": sens_dup["auc_full"], "delta": sens_dup["delta"], "ci": sens_dup["ci"]},
        {"id": "summary", "text": "Full model without the 14 single-frequency thresholds",
         "auc_reduced": main_metrics["reduced"]["auc"], "auc_full": summary_only["auc"], "delta": summary_only["auc"] - main_metrics["reduced"]["auc"], "ci": None},
        {"id": "forest", "text": "Random forests instead of logistic regression",
         "auc_reduced": sens_rf["auc_reduced"], "auc_full": sens_rf["auc_full"], "delta": sens_rf["delta"], "ci": sens_rf["ci"]},
    ]
    for s in sensitivity:
        print(f"  sensitivity {s['id']:10s} reduced {s['auc_reduced']:.3f} full {s['auc_full']:.3f} delta {s['delta']:+.3f}")

    # 3. Confidence: verdicts from bootstrap ensembles trained without the patient.
    conf = {}
    designated = {}
    for k in ["reduced", "full"]:
        reps = Parallel(n_jobs=-1)(delayed(confidence_repeat)(X[k], y, r, keep=(r == 0)) for r in range(CONF_REPEATS))
        first, models = reps[0]
        rows = [verdict_metrics(y, first)] + [verdict_metrics(y, rr) for rr in reps[1:]]
        conf[k] = mean_metrics(rows)
        designated[k] = (first, models)
        print(f"  confidence {k:8s} decided {conf[k]['coverage']:.0%} of patients, right {conf[k]['accuracy_decided']:.0%} of those; "
              f"uncertain ones {conf[k]['accuracy_uncertain']:.0%}")

    # 4. Learning curve.
    learning = {}
    for k in ["reduced", "full"]:
        learning[k] = []
        for size in LEARNING_SIZES:
            aucs = Parallel(n_jobs=-1)(delayed(learning_repeat)(X[k], y, r, size) for r in range(REPEATS_EXTRA))
            learning[k].append({"size": size, "auc": float(np.mean(aucs)), "range": [float(v) for v in np.percentile(aucs, [10, 90])]})
        print(f"  learning {k}: " + ", ".join(f"{p['size']}: {p['auc']:.3f}" for p in learning[k]))

    # 5. Rules of thumb, for comparison with the model (fixed rules, nothing trained).
    thi = d["thi"].to_numpy()
    rules = [
        rule_point(y, thi > 50, "thi50", "THI above 50 (Koizumi et al. suggested treatment for scores above 50)"),
        rule_point(y, thi >= 38, "thi38", "THI 38 or more (moderate handicap or worse)"),
        rule_point(y, d["age"].to_numpy() < 45, "young", "Younger than 45"),
    ]

    # 6. The final model the app uses: all 102 patients, plus 200 bootstrap versions for the uncertainty.
    Xr = X["reduced"]
    sc = Scaler().fit(Xr)
    C_final = choose_c(sc(Xr), y, SEED)
    final = fit_lr(sc(Xr), y, C_final)
    intercept, coef = raw_coefficients(final, sc)
    ens_a, ens_b = ensemble(Xr, y, C_final, sc, BOOT, SEED + 99)
    units = {"age": 10, "thi": 10}
    odds = []
    for j, name in enumerate(names["reduced"]):
        u = units.get(name, 1)
        odds.append({"name": name, "per": u, "or": float(np.exp(coef[j] * u)),
                     "ci": [float(v) for v in np.exp(np.percentile(ens_b[:, j] * u, [2.5, 97.5]))]})
    sc_f = Scaler().fit(X["full"])
    C_full = choose_c(sc_f(X["full"]), y, SEED)
    full_final = fit_lr(sc_f(X["full"]), y, C_full)
    std_full = sorted(({"name": n, "standardized": float(c)} for n, c in zip(names["full"], full_final.coef_[0])), key=lambda r: -abs(r["standardized"]))

    # 7. Each real patient, as NOVA-T saw them in one cross-validation run (repeat 0): the version that never trained on them.
    res_r, models_r = designated["reduced"]
    res_f, _ = designated["full"]
    patients = []
    for i, row in d.iterrows():
        patients.append({
            "id": int(row["id"]), "age": int(row["age"]), "side": row["side"], "duration": row["duration"], "thi": int(row["thi"]),
            "audiogram": row["audiogram"], "pta": float(row["pta"]), "pitch": row["pitch"], "loudness": float(row["loudness"]), "match": row["match"],
            "tin": [float(row[f"tin_{f}"]) for f in FREQS], "oth": [float(row[f"oth_{f}"]) for f in FREQS],
            "responded": int(row["responded"]), "fold": int(res_r["fold"][i]),
            "reduced": {k: round(float(res_r[k][i]), 4) for k in ["mean", "lo", "hi", "vote"]} | {"verdict": res_r["verdict"][i]},
            "full": {k: round(float(res_f[k][i]), 4) for k in ["mean", "lo", "hi", "vote"]} | {"verdict": res_f["verdict"][i]},
            "avg": {"reduced": round(float(pm["reduced"][i]), 4), "full": round(float(pm["full"][i]), 4)},
        })
    designated_metrics = {k: verdict_metrics(y, designated[k][0]) for k in ["reduced", "full"]}

    # ---------- Save ----------
    metrics = {
        "generated": date.today().isoformat(), "n": int(len(y)), "responded": int(y.sum()),
        "outcome": "THI improved by 7 or more points after 7 days of sound-masking therapy",
        "repeats": REPEATS, "folds": FOLDS, "agree": AGREE, "boot": BOOT, "boot_cv": BOOT_CV, "conf_repeats": CONF_REPEATS,
        "sets": {k: {"name": NAMES[k], "characteristics": len(SETS[k]), "columns": names[k]} for k in SETS},
        "models": main_metrics, "delta": delta, "delta_reduced_vs_clinical": delta_clin, "agreement": agreement,
        "secondary": secondary, "sensitivity": sensitivity, "confidence": conf, "confidence_designated": designated_metrics,
        "learning": learning, "rules": rules, "odds_ratios": odds, "final_C": C_final, "full_top_coefficients": std_full[:8],
    }
    (OUT / "metrics.json").write_text(json.dumps(metrics, indent=2))

    app_model = {
        "generated": metrics["generated"],
        "source": {"study": "Cai et al. 2017, BMJ Open 7:e018050", "data": "https://doi.org/10.5061/dryad.6c1s4", "licence": "CC0"},
        "n": int(len(y)), "responded": int(y.sum()), "outcome": metrics["outcome"], "agree": AGREE,
        "columns": names["reduced"],
        "final": {"intercept": intercept, "coefs": [float(c) for c in coef], "C": C_final},
        "ensemble": {"intercepts": [round(float(a), 6) for a in ens_a], "coefs": [[round(float(c), 7) for c in row] for row in ens_b]},
        "folds": [{"intercepts": [round(float(a), 6) for a in m["intercepts"]], "coefs": [[round(float(c), 7) for c in row] for row in m["coefs"]]} for m in models_r],
        # What the training patients looked like, for filling in answers not given yet.
        "population": {
            "age": sorted(int(a) for a in d["age"]),
            "thi": sorted(int(t) for t in d["thi"]),
            "side": {o: float((d["side"] == o).mean()) for o in CATEGORICAL["side"]},
            "duration": {o: float((d["duration"] == o).mean()) for o in CATEGORICAL["duration"]},
            "age_range": [int(d["age"].min()), int(d["age"].max())],
        },
        "evaluation": {
            "reduced": {k: main_metrics["reduced"][k] for k in ["auc", "auc_ci", "accuracy", "brier", "auc_per_repeat_range"]} | {"calibration": main_metrics["reduced"]["calibration"]},
            "full": {k: main_metrics["full"][k] for k in ["auc", "auc_ci", "accuracy", "brier", "auc_per_repeat_range"]} | {"calibration": main_metrics["full"]["calibration"]},
            "clinical": {k: main_metrics["clinical"][k] for k in ["auc", "auc_ci", "accuracy"]},
            "delta": delta, "agreement": agreement, "confidence": conf, "designated": designated_metrics,
            "secondary": secondary, "sensitivity": sensitivity, "learning": learning, "rules": rules, "odds_ratios": odds,
            "roc": {k: roc_points(y, pm[k]) for k in SETS},
            "repeats": REPEATS, "folds": FOLDS, "conf_repeats": CONF_REPEATS,
        },
        "patients": patients,
    }
    MODEL_PATH.write_text(json.dumps(app_model, separators=(",", ":")))
    write_fixtures(app_model, Xr, d)
    figures(y, pm, main_metrics, conf, learning, rules, odds)
    print(f"wrote {OUT / 'metrics.json'} and {MODEL_PATH.relative_to(ROOT)}")


def roc_points(y, p):
    fpr, tpr, _ = roc_curve(y, p)
    return [[round(float(a), 4), round(float(b), 4)] for a, b in zip(fpr, tpr)]


def write_fixtures(model, Xr, d):
    """Python's ensemble numbers for a few patients and made-up inputs; tests/js/response.test.js checks the app gets the same."""
    a = np.array(model["ensemble"]["intercepts"])
    b = np.array(model["ensemble"]["coefs"])
    cases = [
        {"age": 30, "side": "left", "duration": "lt1m", "thi": 70},
        {"age": 70, "side": "both", "duration": "gt3m", "thi": 10},
        {"age": 45, "side": "right", "duration": "1to3m", "thi": 46},
        *({k: (int(v) if k in ("age", "thi") else v) for k, v in d.loc[i, READILY].items()} for i in [0, 17, 51, 88]),
    ]
    vectors = []
    for c in cases:
        x, _ = design(pd.DataFrame([c]), READILY)
        v = verdicts(ensemble_probs(a, b, x))
        final = 1 / (1 + np.exp(-(model["final"]["intercept"] + np.dot(model["final"]["coefs"], x[0]))))
        vectors.append({"input": c, "x": [float(t) for t in x[0]], "final": float(final), "mean": float(v["mean"][0]),
                        "vote": float(v["vote"][0]), "lo": float(v["lo"][0]), "hi": float(v["hi"][0]), "verdict": str(v["verdict"][0])})
    fold_checks = []
    for pt in model["patients"][:12]:
        f = model["folds"][pt["fold"]]
        x, _ = design(pd.DataFrame([{k: pt[k] for k in READILY}]), READILY)
        probs = ensemble_probs(np.array(f["intercepts"]), np.array(f["coefs"]), x)
        v = verdicts(probs)
        fold_checks.append({"id": pt["id"], "mean": float(v["mean"][0]), "lo": float(v["lo"][0]), "hi": float(v["hi"][0]),
                            "vote": float(v["vote"][0]), "verdict": str(v["verdict"][0])})
    FIXTURE_PATH.write_text(json.dumps({"vectors": vectors, "folds": fold_checks}, indent=1))


# ---------- Figures (for the board and the project book) ----------

C_RED = "#eb6834"    # reduced model: orange (the project's model)
C_FULL = "#2a78d6"   # full model: blue
C_CLIN = plot_style.MUTED
C_YES = "#1baf7a"    # responded / likely to respond: aqua, in every figure


def figures(y, pm, mm, conf, learning, rules, odds):
    plot_style.apply()

    # AUC by information set, with 95% intervals.
    fig, ax = plt.subplots(figsize=(7.4, 3.2))
    rows = [("clinical", "Clinical work-up only\n19 characteristics", C_CLIN), ("reduced", "Reduced\n4 readily obtainable", C_RED),
            ("full", "Full\n23 characteristics", C_FULL)]
    for i, (k, text, color) in enumerate(rows):
        lo, hi = mm[k]["auc_ci"]
        ax.plot([lo, hi], [i, i], color=color, lw=2, solid_capstyle="round")
        ax.plot(mm[k]["auc"], i, "o", ms=9, color=color, mec=plot_style.SURFACE, mew=2)
        ax.text(hi + 0.012, i, f"{mm[k]['auc']:.2f}", va="center", color=plot_style.INK, fontsize=11)
    ax.axvline(0.5, color=plot_style.AXIS, lw=1)
    ax.text(0.505, 2.45, "chance", color=plot_style.MUTED, fontsize=9)
    ax.set_yticks(range(len(rows)), [r[1] for r in rows])
    ax.set_xlim(0.3, 0.95)
    ax.set_ylim(-0.6, 2.6)
    ax.set_xlabel("AUC on patients the model never trained on (95% interval)")
    ax.set_title("Which information predicts who responds to sound therapy?")
    ax.grid(axis="y", visible=False)
    fig.savefig(OUT / "auc_comparison.png")
    plt.close(fig)

    # ROC curves with the rules of thumb as single points.
    fig, ax = plt.subplots(figsize=(5.4, 5.2))
    for k, text, color in [("full", "Full model", C_FULL), ("reduced", "Reduced model", C_RED)]:
        fpr, tpr, _ = roc_curve(y, pm[k])
        ax.plot(fpr, tpr, color=color, label=f"{text} (AUC {mm[k]['auc']:.2f})")
    ax.plot([0, 1], [0, 1], color=plot_style.AXIS, lw=1)
    for r, marker in zip(rules, ["s", "D", "^"]):
        ax.plot(1 - r["specificity"], r["sensitivity"], marker, ms=8, color=plot_style.INK_2, mec=plot_style.SURFACE, mew=2,
                label=f"Rule: {r['text'].split(' (')[0]}")
    ax.set_xlabel("False alarms (1 - specificity)")
    ax.set_ylabel("Responders found (sensitivity)")
    ax.set_title("ROC: model vs rules of thumb")
    ax.legend(loc="lower right", fontsize=8.5)
    ax.set_aspect("equal")
    fig.savefig(OUT / "roc.png")
    plt.close(fig)

    # Calibration.
    fig, ax = plt.subplots(figsize=(5.2, 5.0))
    ax.plot([0, 1], [0, 1], color=plot_style.AXIS, lw=1)
    for k, text, color in [("full", "Full", C_FULL), ("reduced", "Reduced", C_RED)]:
        bins = mm[k]["calibration"]["bins"]
        ax.plot([b["predicted"] for b in bins], [b["observed"] for b in bins], "-o", color=color, ms=7, mec=plot_style.SURFACE, mew=2,
                label=f"{text} (slope {mm[k]['calibration']['slope']:.2f})")
    ax.set_xlabel("Predicted chance of responding")
    ax.set_ylabel("Share who actually responded")
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.set_title("Are the probabilities honest?")
    ax.legend(loc="upper left")
    ax.set_aspect("equal")
    fig.savefig(OUT / "calibration.png")
    plt.close(fig)

    # Agreement between the two models' predictions.
    fig, ax = plt.subplots(figsize=(5.2, 5.0))
    for outcome, color, text in [(1, C_YES, "Responded"), (0, plot_style.INK_2, "Did not respond")]:
        sel = y == outcome
        ax.scatter(pm["reduced"][sel], pm["full"][sel], s=42, color=color if outcome else "none", edgecolors=color, linewidths=1.6, label=text, zorder=3)
    ax.plot([0, 1], [0, 1], color=plot_style.AXIS, lw=1)
    ax.axhline(0.5, color=plot_style.GRID, lw=1)
    ax.axvline(0.5, color=plot_style.GRID, lw=1)
    ax.set_xlabel("Reduced model's prediction")
    ax.set_ylabel("Full model's prediction")
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.set_title("Do the two models agree, patient by patient?")
    ax.legend(loc="upper left")
    ax.set_aspect("equal")
    fig.savefig(OUT / "agreement.png")
    plt.close(fig)

    # Learning curve.
    fig, ax = plt.subplots(figsize=(6.4, 4.0))
    for k, text, color in [("full", "Full (23)", C_FULL), ("reduced", "Reduced (4)", C_RED)]:
        sizes = [p["size"] for p in learning[k]]
        ax.plot(sizes, [p["auc"] for p in learning[k]], "-o", color=color, ms=7, mec=plot_style.SURFACE, mew=2, label=text)
    ax.set_xlabel("Patients the model trained on")
    ax.set_ylabel("AUC on unseen patients")
    ax.set_title("More characteristics need more patients")
    ax.legend(loc="lower right")
    fig.savefig(OUT / "learning_curve.png")
    plt.close(fig)

    # Confidence: how the patients split into verdicts, and how often the verdicts were right.
    fig, ax = plt.subplots(figsize=(7.2, 2.8))
    for i, (k, text) in enumerate([("full", "Full"), ("reduced", "Reduced")]):
        c = conf[k]
        n = c["n_likely"] + c["n_unlikely"] + c["n_uncertain"]
        left = 0
        for part, color, label, ink in [("n_unlikely", plot_style.INK_2, "Unlikely to respond", "white"),
                                        ("n_uncertain", plot_style.GRID, "Can't tell", plot_style.INK),
                                        ("n_likely", C_YES, "Likely to respond", plot_style.INK)]:
            w = c[part] / n
            ax.barh(i, w - 0.004, left=left, height=0.5, color=color, label=label if i == 0 else None)
            if w > 0.08:
                ax.text(left + 0.01, i, f"{w:.0%}", va="center", color=ink, fontsize=9.5)
            left += w
        ax.text(1.02, i, f"verdicts right {c['accuracy_decided']:.0%}", va="center", fontsize=9.5, color=plot_style.INK_2)
    ax.set_yticks([0, 1], ["Full", "Reduced"])
    ax.set_xlim(0, 1.3)
    ax.set_xticks([0, 0.25, 0.5, 0.75, 1], ["0%", "25%", "50%", "75%", "100%"])
    ax.grid(False)
    ax.set_title("Only answering when 9 in 10 model versions agree")
    ax.legend(loc="upper center", bbox_to_anchor=(0.4, -0.18), ncol=3, fontsize=9)
    fig.savefig(OUT / "confidence.png")
    plt.close(fig)

    # Odds ratios of the reduced model.
    fig, ax = plt.subplots(figsize=(6.4, 3.4))
    text = {"age": "Age (per 10 years older)", "thi": "THI (per 10 points higher)", "side=right": "Right ear (vs left)",
            "side=both": "Both ears (vs left)", "duration=1to3m": "1-3 months (vs under 1)", "duration=gt3m": "Over 3 months (vs under 1)"}
    for i, o in enumerate(odds):
        ax.plot(o["ci"], [i, i], color=C_RED, lw=2)
        ax.plot(o["or"], i, "o", color=C_RED, ms=8, mec=plot_style.SURFACE, mew=2)
    ax.axvline(1, color=plot_style.AXIS, lw=1)
    ax.set_xscale("log")
    ax.set_yticks(range(len(odds)), [text.get(o["name"], o["name"]) for o in odds])
    ax.set_xlabel("Odds ratio for responding (95% bootstrap interval, log scale)")
    ax.set_title("What moves the reduced model's prediction")
    ax.grid(axis="y", visible=False)
    ax.invert_yaxis()
    fig.savefig(OUT / "odds_ratios.png")
    plt.close(fig)


if __name__ == "__main__":
    main()
