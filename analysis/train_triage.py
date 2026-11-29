"""Experiment 1: can a short questionnaire predict measured hearing loss?

Compares three models with 5-fold cross-validation on NHANES adults:
  - baseline: logistic regression on age and sex only
  - questionnaire: logistic regression on every app question (the model the app uses)
  - boosted: gradient-boosted trees on every app question (a more complex comparison)
Every reported number comes from out-of-fold predictions, i.e. people the model was not trained on.
Writes figures and metrics to results/exp1_triage/ and the deployed model to app/models/triage.json.
"""
import json
from datetime import date
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score, roc_curve
from sklearn.model_selection import StratifiedKFold

import nhanes
import plot_style

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "results" / "exp1_triage"
MODEL_PATH = ROOT / "app" / "models" / "triage.json"
FIXTURE_PATH = ROOT / "tests" / "fixtures" / "triage_vectors.json"

SEED = 42
AGE_KNOTS = [35, 50, 65]
TARGETS = {
    "hearing_loss": {
        "title": "Hearing loss",
        "definition": "Average threshold at 0.5, 1, 2 and 4 kHz of 20 dB HL or worse in the better ear (WHO 2021 definition).",
    },
    "hf_hearing_loss": {
        "title": "High-frequency hearing loss",
        "definition": "Average threshold at 3, 4 and 6 kHz of 25 dB HL or worse in the worse ear (the pattern typical of noise damage and ageing).",
    },
}
# Confidence levels the app shows, as ranges of predicted probability.
LEVELS = [("Unlikely", 0.0, 0.15), ("Possible", 0.15, 0.40), ("Likely", 0.40, 0.70), ("Very likely", 0.70, 1.0)]
MODEL_NAMES = {"baseline": "Age + sex only", "questionnaire": "Full questionnaire (app model)", "boosted": "Gradient-boosted trees"}


def feature_spec():
    feats = [{"name": "age/10", "kind": "age"}]
    feats += [{"name": f"age>{k}", "kind": "hinge", "knot": k} for k in AGE_KNOTS]
    for q in nhanes.QUESTIONS:
        for opt_id, _ in q["options"][1:]:
            feats.append({"name": f"{q['id']}={opt_id}", "kind": "option", "question": q["id"], "option": opt_id})
    return feats


def encode(answers, age, feats):
    a = np.clip(np.asarray(age, dtype=float), 20, 80)
    cols = []
    for f in feats:
        if f["kind"] == "age":
            cols.append(a / 10)
        elif f["kind"] == "hinge":
            cols.append(np.maximum(0, a - f["knot"]) / 10)
        else:
            cols.append((answers[f["question"]] == f["option"]).to_numpy(dtype=float))
    return np.column_stack(cols)


def make_model(kind):
    if kind == "boosted":
        return HistGradientBoostingClassifier(learning_rate=0.05, max_iter=400, max_leaf_nodes=15,
                                              min_samples_leaf=40, l2_regularization=1.0, random_state=SEED)
    return LogisticRegression(C=1.0, max_iter=5000)


def out_of_fold(X, y, kind):
    pred = np.zeros(len(y))
    for train, test in StratifiedKFold(5, shuffle=True, random_state=SEED).split(X, y):
        pred[test] = make_model(kind).fit(X[train], y[train]).predict_proba(X[test])[:, 1]
    return pred


def auc_ci(y, p, reps=1000):
    rng = np.random.default_rng(SEED)
    stats = []
    for _ in range(reps):
        i = rng.integers(0, len(y), len(y))
        if y[i].min() != y[i].max():
            stats.append(roc_auc_score(y[i], p[i]))
    return [float(np.percentile(stats, 2.5)), float(np.percentile(stats, 97.5))]


def calibration_fit(y, p):
    """Calibration intercept and slope: regress the outcome on logit(p). Perfect calibration = (0, 1)."""
    logit = np.log(np.clip(p, 1e-6, 1 - 1e-6) / np.clip(1 - p, 1e-6, 1))
    lr = LogisticRegression(C=1e6, max_iter=1000).fit(logit.reshape(-1, 1), y)
    return float(lr.intercept_[0]), float(lr.coef_[0, 0])


def wilson(k, n, z=1.96):
    if n == 0:
        return [0.0, 0.0]
    phat = k / n
    centre = (phat + z * z / (2 * n)) / (1 + z * z / n)
    half = z * np.sqrt(phat * (1 - phat) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return [float(centre - half), float(centre + half)]


def level_table(y, p):
    rows = []
    for name, lo, hi in LEVELS:
        m = (p >= lo) & ((p < hi) if hi < 1 else (p <= hi))
        n, k = int(m.sum()), int(y[m].sum())
        rows.append({"label": name, "min": lo, "max": hi, "n": n,
                     "observed": k / n if n else None, "ci": wilson(k, n)})
    return rows


def metrics(y, p):
    intercept, slope = calibration_fit(y, p)
    return {"n": int(len(y)), "prevalence": float(y.mean()), "auc": float(roc_auc_score(y, p)), "auc_ci": auc_ci(y, p),
            "brier": float(brier_score_loss(y, p)), "log_loss": float(log_loss(y, p)),
            "calibration_intercept": intercept, "calibration_slope": slope}


def screening(y, p, threshold):
    flag = p >= threshold
    return {"threshold": threshold, "flagged_share": float(flag.mean()),
            "sensitivity": float(flag[y == 1].mean()), "specificity": float((~flag)[y == 0].mean())}


def plot_roc(results, path):
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.8))
    for ax, (tid, res) in zip(axes, results.items()):
        y = res["y"]
        ax.plot([0, 1], [0, 1], color=plot_style.AXIS, linewidth=1)
        for colour, kind in zip(plot_style.SERIES, ["questionnaire", "baseline", "boosted"]):
            fpr, tpr, _ = roc_curve(y, res["oof"][kind])
            ax.plot(fpr, tpr, color=colour, label=f"{MODEL_NAMES[kind]} (AUC {res['metrics'][kind]['auc']:.2f})")
        ax.set(title=TARGETS[tid]["title"], xlabel="False positive rate", ylabel="True positive rate",
               xlim=(0, 1), ylim=(0, 1.01))
        ax.legend(loc="lower right", fontsize=9.5)
    fig.suptitle("Experiment 1 - predicting measured hearing loss from questionnaire answers", x=0.01, ha="left",
                 fontsize=14, fontweight="semibold")
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def plot_calibration(results, path):
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.8))
    for ax, (tid, res) in zip(axes, results.items()):
        y, p = res["y"], res["oof"]["questionnaire"]
        bins = pd.qcut(p, 10, duplicates="drop")
        g = pd.DataFrame({"y": y, "p": p, "bin": bins}).groupby("bin", observed=True)
        mean_p, obs, n = g["p"].mean(), g["y"].mean(), g["y"].size()
        ci = np.array([wilson(int(o * c), int(c)) for o, c in zip(obs, n)])
        ax.plot([0, 1], [0, 1], color=plot_style.AXIS, linewidth=1)
        ax.errorbar(mean_p, obs, yerr=[obs - ci[:, 0], ci[:, 1] - obs], fmt="none", ecolor=plot_style.SERIES[0],
                    elinewidth=1.5, capsize=0)
        ax.scatter(mean_p, obs, s=64, color=plot_style.SERIES[0], edgecolor=plot_style.SURFACE, linewidth=2, zorder=3)
        m = res["metrics"]["questionnaire"]
        ax.text(0.03, 0.95, f"calibration slope {m['calibration_slope']:.2f} (ideal 1.00)", transform=ax.transAxes,
                color=plot_style.INK_2, va="top")
        ax.set(title=TARGETS[tid]["title"], xlabel="Predicted probability (tenths of the data)",
               ylabel="Observed share with the condition", xlim=(0, 1), ylim=(0, 1))
    fig.suptitle("When the model says X%, about X% really have it", x=0.01, ha="left", fontsize=14,
                 fontweight="semibold")
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def plot_levels(results, path):
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.8))
    for ax, (tid, res) in zip(axes, results.items()):
        rows = res["levels"]
        x = np.arange(len(rows))
        obs = np.array([r["observed"] or 0 for r in rows])
        lo = np.array([r["ci"][0] for r in rows])
        hi = np.array([r["ci"][1] for r in rows])
        ax.bar(x, obs, width=0.5, color=plot_style.SERIES[0])
        ax.errorbar(x, obs, yerr=[obs - lo, hi - obs], fmt="none", ecolor=plot_style.INK_2, elinewidth=1.2)
        for xi, r in zip(x, rows):
            ax.text(xi, (r["ci"][1]) + 0.03, f"{(r['observed'] or 0):.0%}\nn={r['n']:,}", ha="center",
                    va="bottom", fontsize=9.5, color=plot_style.INK)
        ax.set_xticks(x, [f"{r['label']}\n({r['min']:.0%}-{min(r['max'], 1):.0%})" for r in rows])
        ax.set(title=TARGETS[tid]["title"], ylabel="Share who really had it", ylim=(0, 1.18))
        ax.yaxis.set_major_formatter(plt.FuncFormatter(lambda v, _: f"{v:.0%}"))
        ax.grid(axis="x", visible=False)
    fig.suptitle("What each confidence level in the app means", x=0.01, ha="left", fontsize=14,
                 fontweight="semibold")
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def plot_odds_ratios(coefs, feats, path, top=12):
    rows = [(f["name"], c) for f, c in zip(feats, coefs) if f["kind"] == "option"]
    rows = sorted(rows, key=lambda r: abs(r[1]), reverse=True)[:top][::-1]
    labels = [pretty_feature(name) for name, _ in rows]
    ors = np.exp([c for _, c in rows])
    fig, ax = plt.subplots(figsize=(8.5, 5.4))
    colours = [plot_style.DIVERGING["up"] if o > 1 else plot_style.DIVERGING["down"] for o in ors]
    ax.barh(np.arange(len(rows)), np.log(ors), height=0.55, color=colours)
    ax.axvline(0, color=plot_style.AXIS, linewidth=1)
    for i, o in enumerate(ors):
        ax.text(np.log(o) + (0.04 if o > 1 else -0.04), i, f"x{o:.2f}", va="center",
                ha="left" if o > 1 else "right", fontsize=9.5, color=plot_style.INK)
    ax.set_yticks(np.arange(len(rows)), labels)
    ticks = [0.25, 0.5, 1, 2, 4, 8]
    ax.set_xticks(np.log(ticks), [f"x{t:g}" for t in ticks])
    ax.set(title="Answers that most change the odds of hearing loss", xlabel="Odds ratio vs. the reference answer (log scale)")
    ax.grid(axis="y", visible=False)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def pretty_feature(name):
    qid, opt = name.split("=")
    q = next(q for q in nhanes.QUESTIONS if q["id"] == qid)
    label = dict(q["options"])[opt]
    short = {"sex": "Sex", "hearing_self": "Own hearing", "quiet_room": "Quiet room", "noise_difficulty": "Hard in noise",
             "frustration": "Frustrated by hearing", "ear_infections": "3+ ear infections", "tinnitus": "Tinnitus",
             "tinnitus_duration": "Tinnitus for", "tinnitus_frequency": "Tinnitus how often",
             "tinnitus_loud_only": "Only after loud sounds", "tinnitus_problem": "Tinnitus problem",
             "firearm_rounds": "Rounds fired", "work_noise_years": "Loud work", "work_very_loud": "Very loud work",
             "leisure_noise": "Loud leisure noise"}[qid]
    return f"{short}: {label.lstrip('.')}"


def main():
    plot_style.apply()
    OUT.mkdir(parents=True, exist_ok=True)
    answers, age, labels, _, cycle = nhanes.load_dataset()
    defaults = {q: answers[q].mode().iloc[0] for q in nhanes.QUESTION_IDS}
    answers = answers.fillna(defaults)

    feats = feature_spec()
    X = encode(answers, age, feats)
    base_cols = [i for i, f in enumerate(feats) if f["kind"] in ("age", "hinge") or f["name"] == "sex=female"]
    has_tinnitus = (answers["tinnitus"] == "yes").to_numpy()

    results, export_targets = {}, {}
    for tid, meta in TARGETS.items():
        y = labels[tid].to_numpy(dtype=int)
        oof = {"baseline": out_of_fold(X[:, base_cols], y, "baseline"),
               "questionnaire": out_of_fold(X, y, "questionnaire"),
               "boosted": out_of_fold(X, y, "boosted")}
        p = oof["questionnaire"]
        res = {"y": y, "oof": oof,
               "metrics": {k: metrics(y, v) for k, v in oof.items()},
               "tinnitus_subgroup": {k: metrics(y[has_tinnitus], v[has_tinnitus]) for k, v in oof.items()},
               "levels": level_table(y, p),
               "levels_tinnitus": level_table(y[has_tinnitus], p[has_tinnitus]),
               "screening": screening(y, p, LEVELS[1][1])}
        results[tid] = res

        final = make_model("questionnaire").fit(X, y)
        export_targets[tid] = {
            **meta,
            "intercept": float(final.intercept_[0]),
            "coefficients": [float(c) for c in final.coef_[0]],
            "prevalence": float(y.mean()),
            "auc": res["metrics"]["questionnaire"]["auc"],
            "auc_ci": res["metrics"]["questionnaire"]["auc_ci"],
            "auc_tinnitus": res["tinnitus_subgroup"]["questionnaire"]["auc"],
            "levels": res["levels"],
        }
        if tid == "hearing_loss":
            plot_odds_ratios(final.coef_[0], feats, OUT / "odds_ratios.png")

    plot_roc(results, OUT / "roc.png")
    plot_calibration(results, OUT / "calibration.png")
    plot_levels(results, OUT / "confidence_levels.png")

    model = {
        "version": 1,
        "created": date.today().isoformat(),
        "source": "NHANES 2011-2012, 2015-2016 and 2017-March 2020 (CDC): adults 20+ with hearing tests",
        "n": int(len(answers)),
        "n_by_cycle": {k: int(v) for k, v in cycle.value_counts().sort_index().items()},
        "age_range": [20, 80],
        "questions": [{"id": q["id"], "text": q["text"], "if": q.get("if"),
                       "options": [{"id": o, "label": l} for o, l in q["options"]], "default": defaults[q["id"]]}
                      for q in nhanes.QUESTIONS],
        "features": feats,
        "feature_means": [float(v) for v in X.mean(axis=0)],
        "targets": export_targets,
    }
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    MODEL_PATH.write_text(json.dumps(model, indent=1))

    # Reference predictions so the app's JavaScript can be checked against scikit-learn.
    rng = np.random.default_rng(SEED)
    rows = rng.choice(len(answers), 25, replace=False)
    vectors = [{"answers": answers.iloc[i].to_dict(), "age": float(age.iloc[i]),
                "expected": {tid: float(1 / (1 + np.exp(-(t["intercept"] + X[i] @ np.array(t["coefficients"])))))
                             for tid, t in export_targets.items()}} for i in rows]
    FIXTURE_PATH.parent.mkdir(parents=True, exist_ok=True)
    FIXTURE_PATH.write_text(json.dumps(vectors, indent=1))

    summary = {tid: {"metrics": r["metrics"], "tinnitus_subgroup": r["tinnitus_subgroup"], "levels": r["levels"],
                     "levels_tinnitus": r["levels_tinnitus"], "screening": r["screening"]}
               for tid, r in results.items()}
    (OUT / "metrics.json").write_text(json.dumps(summary, indent=1))
    print_summary(summary, len(answers), int(has_tinnitus.sum()))


def print_summary(summary, n, n_tinnitus):
    print(f"People: {n:,} (with tinnitus: {n_tinnitus:,})")
    for tid, s in summary.items():
        print(f"\n== {TARGETS[tid]['title']} (prevalence {s['metrics']['questionnaire']['prevalence']:.1%})")
        for kind, m in s["metrics"].items():
            t = s["tinnitus_subgroup"][kind]
            print(f"  {MODEL_NAMES[kind]:32s} AUC {m['auc']:.3f} [{m['auc_ci'][0]:.3f}-{m['auc_ci'][1]:.3f}]"
                  f"  Brier {m['brier']:.3f}  cal. slope {m['calibration_slope']:.2f}  | tinnitus AUC {t['auc']:.3f}")
        for r in s["levels"]:
            print(f"    {r['label']:12s} n={r['n']:5d}  observed {r['observed'] or 0:.1%}")
        sc = s["screening"]
        print(f"  Flag at >= {sc['threshold']:.0%}: catches {sc['sensitivity']:.1%} of cases, "
              f"specificity {sc['specificity']:.1%}, flags {sc['flagged_share']:.1%} of people")


if __name__ == "__main__":
    main()
