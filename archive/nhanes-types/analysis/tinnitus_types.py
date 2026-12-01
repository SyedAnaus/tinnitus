"""Experiment 2: which types of tinnitus are there, and can an adaptive interview tell them apart quickly?

Part A - discover types. A latent class analysis (LCA) of adults with tinnitus in NHANES 2011-2020: each
  person's answers and measured hearing pattern are explained by one hidden "type". Within a type, answers are
  independent, so the model is a mixture of simple answer distributions, fitted by expectation-maximisation
  from many random starts. The number of types is chosen by BIC.
Part B - adaptive interview, scored with 5-fold cross-validation. Like the app, every interview starts with age
  and sex; after that each strategy picks the next question:
    - adaptive (the app): the question with the highest expected information gain about the type
    - best fixed order: one order for everyone, chosen greedily on the training folds
    - standard order: the order of the NHANES questionnaire
    - random order
  The right answer for each person is the type the model gives them when it also sees their measured hearing,
  which the interview never sees. Hearing loss is estimated along the way by the hearing-loss model from
  Experiment 1, with unanswered questions filled in by the types model (see LossModel).
Part C - a final test on the 10% holdout that no model trained on (nhanes.holdout_seqns).

Writes figures and numbers to results/exp2_types/, the model to app/models/types.json, real holdout cases for the
app's replay demo to app/models/replay_cases.json, and reference values for the JavaScript tests.
Run analysis/train_triage.py first: Part C uses the hearing-loss model it exports.
"""
import json
import textwrap
import time
from datetime import date
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from matplotlib.colors import LinearSegmentedColormap
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import adjusted_rand_score, roc_auc_score
from sklearn.model_selection import KFold

import nhanes
import plot_style
import train_triage

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "results" / "exp2_types"
MODEL_PATH = ROOT / "app" / "models" / "types.json"
REPLAY_PATH = ROOT / "app" / "models" / "replay_cases.json"
TRIAGE_PATH = ROOT / "app" / "models" / "triage.json"
FIXTURE_PATH = ROOT / "tests" / "fixtures" / "types_vectors.json"

SEED = 11
K_MAX = 8
STARTS = 40          # random starts for the final model
STARTS_CV = 12       # ... for each cross-validation fold and bootstrap sample
BOOTSTRAPS = 20
ALPHA = 1.0          # add-one smoothing: no answer is ever treated as impossible for a type
STOP_SURE = 0.9      # the app stops when it is this sure of the type ...
STOP_MIN_GAIN = 0.05  # ... or when no question would tell it more than this many bits

AGE_BANDS = [("20-39", 20, 40), ("40-59", 40, 60), ("60-69", 60, 70), ("70+", 70, 200)]
STANDARD_ORDER = ["hearing_self", "quiet_room", "noise_difficulty", "frustration", "ear_infections",
                  "tinnitus_duration", "tinnitus_frequency", "tinnitus_loud_only", "tinnitus_sleep",
                  "tinnitus_problem", "firearm_rounds", "work_noise_years", "work_very_loud", "leisure_noise"]
MEASURED = {"hl_grade": ["normal", "mild", "moderate+"], "hf_grade": ["normal", "mild", "marked"],
            "notch": ["no", "yes"], "asym": ["no", "yes"]}
FOLLOW_UP = {"work_very_loud": ("work_noise_years", "none")}  # only asked when the parent isn't "none"

# Names for the types, in the order sort_types() puts them (by measured hearing loss, then age). Each check
# confirms the name still fits the profile it is attached to, so a change in the data can't silently attach a
# name to the wrong type. Colours: a categorical palette validated for colour-blind separation and contrast on
# the app's light and dark surfaces. Care notes cite NICE guideline NG155 (2020) by recommendation number.
LOSS, TROUBLE, MALE, OLD = ("Measured: hearing loss (speech pitches)", "Rates own hearing 'a little trouble' or worse",
                            "Male", "Age 60+")
PROBLEM, LOUD_WORK = "A moderate or big problem", "Loud work (any)"
TYPE_INFO = [
    {"id": "T1", "name": "Occasional, healthy hearing", "short": "Occasional",
     "color": {"light": "#169b86", "dark": "#31ab95"},
     "check": lambda p: p[LOSS] < 0.1 and p[TROUBLE] < 0.25,
     "summary": "Mostly under 60 with normal measured hearing. The tinnitus comes and goes, often after loud sound, "
                "and is rarely a big problem.",
     "care": [{"text": "Audiological assessment to confirm normal hearing, including 6-8 kHz, where noise damage shows first.",
               "ref": "NICE 1.4.1"},
              {"text": "Reassurance and information, including safe listening and hearing protection.", "ref": "NICE 1.1.3-1.1.4"},
              {"text": "Hearing aids aren't indicated if hearing is normal.", "ref": "NICE 1.5.3"}]},
    {"id": "T2", "name": "Hearing struggles, normal audiogram", "short": "Hidden difficulty",
     "color": {"light": "#99415a", "dark": "#ad536b"},
     "check": lambda p: p[LOSS] < 0.1 and p[TROUBLE] > 0.5,
     "summary": "Mostly under 60 with a normal standard audiogram, yet most report trouble hearing, especially in noise. "
                "The tinnitus is more often a problem and disturbs sleep. Past ear infections and loud work are common.",
     "care": [{"text": "Audiological assessment. A normal audiogram doesn't rule out difficulty hearing in noise, so a "
                       "speech-in-noise test may help.", "ref": "NICE 1.4.1"},
              {"text": "Ask about sleep; consider the Insomnia Severity Index.", "ref": "NICE 1.3.5"},
              {"text": "Measure impact with the Tinnitus Functional Index; stepped psychological support if distress persists.",
               "ref": "NICE 1.3.1, 1.5.4"}]},
    {"id": "T3", "name": "Age-related, unnoticed loss", "short": "Age-related",
     "color": {"light": "#a77f19", "dark": "#ae8935"},
     "check": lambda p: p[MALE] < 0.3 and p[OLD] > 0.5 and 0.2 < p[LOSS] < 0.65 and p[TROUBLE] < 0.5,
     "summary": "Mostly women over 60, with near-constant tinnitus. About half have measurable hearing loss, but few "
                "say their hearing is a problem, so it may not have been noticed.",
     "care": [{"text": "Audiological assessment: hearing loss here is often mild and unrecognised.", "ref": "NICE 1.4.1"},
              {"text": "If there is hearing loss but no communication difficulty, consider amplification.", "ref": "NICE 1.5.2"}]},
    {"id": "T4", "name": "Noise-exposed, coping well", "short": "Noise, low impact",
     "color": {"light": "#2863ab", "dark": "#5597e9"},
     "check": lambda p: p[MALE] > 0.85 and p[PROBLEM] < 0.3 and p[LOUD_WORK] > 0.5,
     "summary": "Men with loud work or shooting in their past. Most have high-pitch hearing loss, often with a noise "
                "notch. The tinnitus is long-standing but seldom a big problem.",
     "care": [{"text": "Audiological assessment including high frequencies; look for a noise notch at 3-6 kHz.", "ref": "NICE 1.4.1"},
              {"text": "Hearing protection to prevent further noise damage.", "ref": "NICE 1.1.4"},
              {"text": "Amplification if hearing loss affects communication; consider it if it doesn't.", "ref": "NICE 1.5.1-1.5.2"}]},
    {"id": "T5", "name": "Hearing loss, often uneven", "short": "Uneven loss",
     "color": {"light": "#9d79d7", "dark": "#775aa6"},
     "check": lambda p: p[MALE] < 0.3 and p[LOSS] > 0.65 and p[TROUBLE] > 0.75,
     "summary": "Mostly women over 60 with clear hearing loss that they notice. Nearly 1 in 3 have ears that differ "
                "by 15 dB or more. Past ear infections are common and noise exposure is rare.",
     "care": [{"text": "Audiological assessment; tympanometry if a middle-ear cause is suspected.", "ref": "NICE 1.4.1-1.4.2"},
              {"text": "If the ears differ, refer for tinnitus assessment and consider MRI of the internal auditory meati.",
               "ref": "NICE 1.2.6, 1.4.7"},
              {"text": "Offer amplification for hearing loss that affects communication.", "ref": "NICE 1.5.1"}]},
    {"id": "T6", "name": "Noise-damaged, high impact", "short": "Noise, high impact",
     "color": {"light": "#b1683d", "dark": "#b9632c"},
     "check": lambda p: p[MALE] > 0.85 and p[LOSS] > 0.7 and p[PROBLEM] > 0.5,
     "summary": "Men with heavy noise exposure and marked high-pitch hearing loss. The tinnitus is long-standing and "
                "near-constant. This type is the most likely to call it a moderate or big problem, and it often "
                "disturbs sleep.",
     "care": [{"text": "Offer amplification for hearing loss that affects communication.", "ref": "NICE 1.5.1"},
              {"text": "Measure impact with the Tinnitus Functional Index and ask about sleep.", "ref": "NICE 1.3.1, 1.3.5"},
              {"text": "Stepped psychological therapy for distress, starting with digital CBT.", "ref": "NICE 1.5.4"},
              {"text": "Hearing protection to prevent further damage.", "ref": "NICE 1.1.4"}]},
]


def question_options(qid):
    q = next(q for q in nhanes.QUESTIONS + [nhanes.SLEEP_QUESTION] if q["id"] == qid)
    return [o for o, _ in q["options"] if o != "none" or qid not in ("tinnitus_duration", "tinnitus_frequency",
                                                                       "tinnitus_loud_only", "tinnitus_problem")]


INDICATORS = ([{"id": "age_band", "kind": "intake", "options": [b[0] for b in AGE_BANDS]},
               {"id": "sex", "kind": "intake", "options": question_options("sex")}]
              + [{"id": q, "kind": "question", "options": question_options(q)} for q in STANDARD_ORDER]
              + [{"id": m, "kind": "measured", "options": opts} for m, opts in MEASURED.items()])
IDS = [i["id"] for i in INDICATORS]
J = {i: j for j, i in enumerate(IDS)}
C = [len(i["options"]) for i in INDICATORS]
INTAKE = [J["age_band"], J["sex"]]
QUESTIONS = [J[q] for q in STANDARD_ORDER]
MEASURED_J = [J[m] for m in MEASURED]


def age_band(age):
    return next(name for name, lo, hi in AGE_BANDS if lo <= age < hi)


def encode(frame):
    """Option index for every indicator; -1 = missing (refused, don't know, or a follow-up that doesn't apply)."""
    cols = []
    for ind in INDICATORS:
        values = frame["age"].map(age_band) if ind["id"] == "age_band" else frame[ind["id"]]
        cols.append(values.map({o: k for k, o in enumerate(ind["options"])}).fillna(-1).astype(int).to_numpy())
    X = np.column_stack(cols)
    for child, (parent, skip_value) in FOLLOW_UP.items():
        X[X[:, J[parent]] == INDICATORS[J[parent]]["options"].index(skip_value), J[child]] = -1
    return X


# ---------- Part A: latent class analysis ----------

def one_hot(X):
    return [np.eye(c)[np.maximum(X[:, j], 0)] * (X[:, j] >= 0)[:, None] for j, c in enumerate(C)]


def log_joint(O, pi, theta):
    return np.log(pi)[None, :] + sum(o @ np.log(t).T for o, t in zip(O, theta))


def row_logsumexp(a):
    m = a.max(axis=1, keepdims=True)
    return m[:, 0] + np.log(np.exp(a - m).sum(axis=1))


def fit_lca(O, k, rng, max_iter=2000, tol=1e-8):
    n = O[0].shape[0]
    resp = rng.dirichlet(np.ones(k), n)
    previous = -np.inf
    for _ in range(max_iter):
        pi = (resp.sum(axis=0) + ALPHA) / (n + k * ALPHA)
        theta = []
        for o in O:
            counts = resp.T @ o + ALPHA
            theta.append(counts / counts.sum(axis=1, keepdims=True))
        lj = log_joint(O, pi, theta)
        norm = row_logsumexp(lj)
        ll = float(norm.sum())
        resp = np.exp(lj - norm[:, None])
        if ll - previous < tol * abs(ll):
            break
        previous = ll
    return {"ll": ll, "pi": pi, "theta": theta}


def best_fit(O, k, starts, seed):
    rng = np.random.default_rng(seed)
    fits = [fit_lca(O, k, rng) for _ in range(starts)]
    best = max(fits, key=lambda f: f["ll"])
    best["replicated"] = float(np.mean([f["ll"] > best["ll"] - 0.5 for f in fits]))
    return best


def n_params(k):
    return (k - 1) + k * sum(c - 1 for c in C)


def responsibilities(model, X, observed=None):
    O = one_hot(np.where(observed, X, -1) if observed is not None else X)
    lj = log_joint(O, model["pi"], model["theta"])
    return np.exp(lj - row_logsumexp(lj)[:, None])


def sort_types(model, X):
    """A stable order: by measured hearing loss, then age (so names don't depend on the random start)."""
    hl = 1 - model["theta"][J["hl_grade"]][:, 0]
    old = model["theta"][J["age_band"]][:, 2:].sum(axis=1)
    order = np.lexsort((old, np.round(hl, 2)))
    return {"pi": model["pi"][order], "theta": [t[order] for t in model["theta"]], "ll": model["ll"],
            "replicated": model.get("replicated")}


# ---------- Part B: the interview ----------

def entropy(p):
    p = p[p > 1e-15]
    return float(-(p * np.log2(p)).sum())


def posterior(model, x, asked):
    lp = np.log(model["pi"]).copy()
    for j in asked:
        if x[j] >= 0:
            lp += np.log(model["theta"][j][:, x[j]])
    p = np.exp(lp - lp.max())
    return p / p.sum()


def info_gain(model, p, j):
    """Expected drop in uncertainty about the type (bits) from asking question j."""
    t = model["theta"][j]
    answer_probs = p @ t
    after = 0.0
    for a, w in enumerate(answer_probs):
        q = p * t[:, a]
        after += w * entropy(q / q.sum())
    return entropy(p) - after


def eligible(x, asked, j):
    if j in asked:
        return False
    if IDS[j] in FOLLOW_UP:
        parent, skip_value = FOLLOW_UP[IDS[j]]
        pj = J[parent]
        return pj in asked and x[pj] >= 0 and INDICATORS[pj]["options"][x[pj]] != skip_value
    return True


def interview(model, x, strategy, order=None, rng=None):
    """Run one interview to the end. Returns one record per step (after intake, then after each question)."""
    asked = list(INTAKE)
    order = list(order) if order is not None else None
    if strategy == "random":
        order = list(rng.permutation(QUESTIONS))
    steps = []
    while True:
        p = posterior(model, x, asked)
        cands = [j for j in QUESTIONS if eligible(x, asked, j)]
        gains = {j: info_gain(model, p, j) for j in cands} if strategy == "adaptive" else {}
        steps.append({"p": p, "asked": list(asked), "best_gain": max(gains.values(), default=0.0)})
        if not cands:
            return steps
        if strategy == "adaptive":
            j = max(cands, key=lambda c: (gains[c], -c))
        else:
            j = next(c for c in order if c in cands)
        asked.append(j)


def best_fixed_order(model, X, sample=500, seed=SEED):
    """One question order for everyone: at each step, the question with the highest average information gain
    over (a sample of) the training people, given their answers to the questions already in the order."""
    X = X[np.random.default_rng(seed).choice(len(X), min(sample, len(X)), replace=False)]
    order = []
    remaining = list(QUESTIONS)
    while remaining:
        def mean_gain(j):
            total = 0.0
            for x in X:
                asked = INTAKE + order
                if eligible(x, asked, j):
                    total += info_gain(model, posterior(model, x, asked), j)
            return total / len(X)
        j = max(remaining, key=mean_gain)
        order.append(j)
        remaining.remove(j)
    return order


def stop_index(steps, sure=STOP_SURE, min_gain=STOP_MIN_GAIN):
    for s, step in enumerate(steps):
        if step["p"].max() >= sure or step["best_gain"] < min_gain:
            return s
    return len(steps) - 1


class LossModel:
    """Experiment 1's hearing-loss model (logistic regression) for someone who hasn't answered every question.

    Each unanswered question is filled in with the answers people of each type give, weighted by how likely each
    type is. The average of the logistic function over those answers uses the probit approximation
    E[sigmoid(z)] ~= sigmoid(mean / sqrt(1 + pi * variance / 8)), worked out separately for each type.
    """

    def __init__(self, intercept, coefficients, feats):
        self.intercept = intercept
        self.age_w = [(f, c) for f, c in zip(feats, coefficients) if f["kind"] in ("age", "hinge")]
        self.w = {}
        for f, c in zip(feats, coefficients):
            if f["kind"] == "option":
                self.w.setdefault(f["question"], {})[f["option"]] = c

    def weights(self, qid, options):
        return np.array([self.w.get(qid, {}).get(o, 0.0) for o in options])

    def predict(self, model, x, asked, age):
        p = posterior(model, x, asked)
        a = min(max(age, 20), 80)
        base = self.intercept + sum(c * (a / 10 if f["kind"] == "age" else max(0, a - f["knot"]) / 10)
                                    for f, c in self.age_w)
        base += self.w["tinnitus"]["yes"]
        k = len(p)
        mean, var = np.full(k, base), np.zeros(k)
        known = {IDS[j]: INDICATORS[j]["options"][x[j]] for j in asked if x[j] >= 0}
        for qid in self.w:
            if qid in ("tinnitus", "work_noise_years", "work_very_loud"):
                continue
            if qid in known:
                mean += self.w[qid].get(known[qid], 0.0)
                continue
            w = self.weights(qid, INDICATORS[J[qid]]["options"])
            t = model["theta"][J[qid]]
            m = t @ w
            mean += m
            var += t @ w**2 - m**2
        # "Very loud" work is only asked about when there was loud work, so the two questions are handled together.
        years_opts = INDICATORS[J["work_noise_years"]]["options"]
        wy = self.weights("work_noise_years", years_opts)
        wv = self.weights("work_very_loud", INDICATORS[J["work_very_loud"]]["options"])
        tv = model["theta"][J["work_very_loud"]]
        mv, sv = tv @ wv, tv @ wv**2  # mean and mean square of the "very loud" term, given loud work
        years = known.get("work_noise_years")
        if years is not None:
            mean += self.w["work_noise_years"].get(years, 0.0)
            if "work_very_loud" in known:
                mean += self.w["work_very_loud"].get(known["work_very_loud"], 0.0)
            elif years != "none":
                mean += mv
                var += sv - mv**2
        else:
            ty = model["theta"][J["work_noise_years"]]
            loud = np.array([o != "none" for o in years_opts], dtype=float)
            m = ty @ wy + (ty @ loud) * mv
            sq = ty @ wy**2 + (ty @ (loud * 2 * wy)) * mv + (ty @ loud) * sv
            mean += m
            var += sq - m**2
        z = mean / np.sqrt(1 + np.pi * var / 8)
        return float(p @ (1 / (1 + np.exp(-z))))


def lr_dataset():
    """Experiment 1's data with SEQN, so cross-validation folds can leave out the right people."""
    df = nhanes.load_pooled()
    answers = nhanes.answers_from_nhanes(df)
    labels = nhanes.labels_from_audiogram(nhanes.thresholds(df))
    keep = answers["tinnitus"].notna() & labels.notna().all(axis=1) & ~df["SEQN"].isin(nhanes.holdout_seqns(df))
    answers = answers[keep].reset_index(drop=True)
    answers = answers.fillna({q: answers[q].mode().iloc[0] for q in nhanes.QUESTION_IDS})
    feats = train_triage.feature_spec()
    X = train_triage.encode(answers, df.loc[keep, "RIDAGEYR"].to_numpy(), feats)
    return df.loc[keep, "SEQN"].to_numpy(), X, labels.loc[keep, "hearing_loss"].to_numpy(dtype=int), feats


def evaluate_fold(model, X_test, y_hl, ages, loss, fixed_orders, rng):
    """Every strategy on every test person: per-step records of the type guess, confidence and loss estimate."""
    ref = responsibilities(model, X_test).argmax(axis=1)
    out = {}
    for name, order in [("adaptive", None), ("best_fixed", fixed_orders["best_fixed"]),
                        ("standard", fixed_orders["standard"]), ("random", None)]:
        rows = []
        for x, age in zip(X_test, ages):
            steps = interview(model, x, name if name in ("adaptive", "random") else "fixed", order, rng)
            rows.append([(int(s["p"].argmax()), float(s["p"].max()), entropy(s["p"]), s["best_gain"],
                          len(s["asked"]), loss.predict(model, x, s["asked"], age)) for s in steps])
        out[name] = rows
    return ref, out


def curves(ref, rows, y_hl, max_steps):
    """Agreement with the reference type and hearing-loss AUC after each number of questions."""
    res = {"questions": [], "agreement": [], "hl_auc": [], "entropy": [], "confidence": []}
    for s in range(max_steps):
        at = [r[min(s, len(r) - 1)] for r in rows]
        res["questions"].append(2 + s)
        res["agreement"].append(float(np.mean([a[0] == t for a, t in zip(at, ref)])))
        res["hl_auc"].append(float(roc_auc_score(y_hl, [a[5] for a in at])))
        res["entropy"].append(float(np.mean([a[2] for a in at])))
        res["confidence"].append(float(np.mean([a[1] for a in at])))
    return res


def stopping(ref, rows, y_hl, sure, min_gain):
    picks = []
    for r in rows:
        s = next((i for i, a in enumerate(r) if a[1] >= sure or a[3] < min_gain), len(r) - 1)
        picks.append(r[s])
    agree = np.array([a[0] == t for a, t in zip(picks, ref)])
    conf = np.array([a[1] for a in picks])
    return {"sure": sure, "min_gain": min_gain, "questions": float(np.mean([a[4] for a in picks])),
            "agreement": float(agree.mean()), "hl_auc": float(roc_auc_score(y_hl, [a[5] for a in picks])),
            "early_share": float(np.mean([a[4] < r[-1][4] for a, r in zip(picks, rows)])),
            "_agree": agree, "_conf": conf, "_questions": np.array([a[4] for a in picks])}


def reliability(conf, agree, edges=(0.0, 0.5, 0.7, 0.85, 0.95, 1.0001)):
    rows = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (conf >= lo) & (conf < hi)
        if m.sum():
            rows.append({"lo": lo, "hi": min(hi, 1.0), "n": int(m.sum()), "confidence": float(conf[m].mean()),
                         "agreement": float(agree[m].mean()), "ci": train_triage.wilson(int(agree[m].sum()), int(m.sum()))})
    return rows


# ---------- Figures ----------

def plot_selection(table, k_best, path):
    fig, ax = plt.subplots(figsize=(7.5, 4.2))
    ks = [r["k"] for r in table]
    bic = np.array([r["bic"] for r in table])
    ax.plot(ks, bic, color=plot_style.SERIES[0], marker="o", markersize=7, markeredgecolor=plot_style.SURFACE,
            markeredgewidth=2)
    ax.scatter([k_best], [bic[ks.index(k_best)]], s=160, facecolor="none", edgecolor=plot_style.SERIES[1], linewidth=2,
               zorder=4)
    ax.annotate(f"{k_best} types: lowest BIC", (k_best, bic[ks.index(k_best)]), xytext=(10, 22),
                textcoords="offset points", color=plot_style.INK)
    ax.set(title="How many types? BIC is lowest (best) at the chosen number", xlabel="Number of types",
           ylabel="BIC (lower = better fit for its size)")
    ax.set_xticks(ks)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def plot_audiograms(types, path):
    freqs = [500, 1000, 2000, 3000, 4000, 6000, 8000]
    fig, axes = plt.subplots(2, 3, figsize=(12, 6.6), sharex=True, sharey=True)
    x = np.log2(freqs)
    for ax, t in zip(axes.flat, types):
        mean, sd = np.array(t["audiogram"]["mean"]), np.array(t["audiogram"]["sd"])
        ax.axhspan(-10, 20, color=plot_style.GRID, alpha=0.5, linewidth=0)
        ax.fill_between(x, mean - sd, mean + sd, color=t["color"]["light"], alpha=0.2, linewidth=0)
        ax.plot(x, mean, color=t["color"]["light"], marker="o", markersize=5)
        ax.set_title(f"{t['name']}  ({t['share']:.0%})", fontsize=11.5)
        ax.set_ylim(80, -10)
        ax.set_xticks(x, ["0.5", "1", "2", "3", "4", "6", "8"])
    for ax in axes[1]:
        ax.set_xlabel("Frequency (kHz)")
    for ax in axes[:, 0]:
        ax.set_ylabel("Hearing level (dB HL)")
    fig.suptitle("Average measured hearing of each tinnitus type (line) and person-to-person spread (band)",
                 x=0.01, ha="left", fontsize=13.5, fontweight="semibold")
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


TRAITS = [
    ("Age 60+", "age_band", ["60-69", "70+"]), ("Male", "sex", ["male"]),
    ("Rates own hearing 'a little trouble' or worse", "hearing_self", ["little", "moderate", "lot"]),
    ("Hard to follow talk in noise (usually/always)", "noise_difficulty", ["usually", "always"]),
    ("Tinnitus daily or almost always", "tinnitus_frequency", ["daily", "always"]),
    ("Had it 5+ years", "tinnitus_duration", ["5to9y", "10y"]),
    ("Only after loud sounds", "tinnitus_loud_only", ["yes"]),
    ("Bothers them at bedtime", "tinnitus_sleep", ["yes"]),
    ("A moderate or big problem", "tinnitus_problem", ["moderate", "big"]),
    ("Loud work (any)", "work_noise_years", ["lt1y", "1to4y", "5to14y", "15y"]),
    ("1,000+ rounds fired", "firearm_rounds", ["1000plus"]),
    ("Loud leisure noise", "leisure_noise", ["yes"]),
    ("3+ ear infections", "ear_infections", ["yes"]),
    ("Measured: hearing loss (speech pitches)", "hl_grade", ["mild", "moderate+"]),
    ("Measured: marked high-pitch loss", "hf_grade", ["marked"]),
    ("Measured: noise notch", "notch", ["yes"]),
    ("Measured: ears differ by 15+ dB", "asym", ["yes"]),
]


def trait_share(model, X, resp, ind_id, values):
    """Share of each type with one of these answers, among people who answered (follow-ups: among everyone)."""
    j = J[ind_id]
    opts = INDICATORS[j]["options"]
    hit = np.isin(X[:, j], [opts.index(v) for v in values])
    answered = X[:, j] >= 0 if ind_id not in FOLLOW_UP else np.ones(len(X), bool)
    return (resp[answered] * hit[answered, None]).sum(axis=0) / resp[answered].sum(axis=0)


def plot_traits(model, X, resp, types, path):
    data = np.array([trait_share(model, X, resp, ind, vals) for _, ind, vals in TRAITS])
    fig, ax = plt.subplots(figsize=(12, 7.4))
    cmap = LinearSegmentedColormap.from_list("share", [plot_style.SURFACE, "#4b607f"])
    ax.imshow(data, cmap=cmap, vmin=0, vmax=1, aspect="auto")
    for i in range(data.shape[0]):
        for k in range(data.shape[1]):
            ax.text(k, i, f"{data[i, k]:.0%}", ha="center", va="center", fontsize=9.5,
                    color="white" if data[i, k] > 0.55 else plot_style.INK)
    ax.set_xticks(range(len(types)), [f"{textwrap.fill(t['name'], 16)}\n{t['share']:.0%} of people" for t in types],
                  fontsize=9.5)
    ax.set_yticks(range(len(TRAITS)), [t[0] for t in TRAITS])
    ax.tick_params(length=0)
    ax.grid(False)
    for s in ax.spines.values():
        s.set_visible(False)
    ax.set_title("What each type is like: share of people in the type with each answer or hearing result")
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


STRATEGY_LABELS = {"adaptive": "Adaptive (the app)", "best_fixed": "Best fixed order",
                   "standard": "Standard questionnaire order", "random": "Random order"}
STRATEGY_COLOURS = {"adaptive": plot_style.SERIES[0], "best_fixed": plot_style.SERIES[2],
                    "standard": plot_style.SERIES[1], "random": plot_style.MUTED}


def plot_strategies(cv, path):
    fig, axes = plt.subplots(1, 2, figsize=(12, 4.8))
    for name in ["random", "standard", "best_fixed", "adaptive"]:
        c = cv[name]
        for ax, key in zip(axes, ["agreement", "hl_auc"]):
            ax.plot(c["questions"], c[key], color=STRATEGY_COLOURS[name], label=STRATEGY_LABELS[name],
                    linewidth=2.6 if name == "adaptive" else 1.8)
    axes[0].set(title="Finding the type", xlabel="Questions asked (including age and sex)",
                ylabel="Same type as with the hearing test")
    axes[1].set(title="Estimating measured hearing loss", xlabel="Questions asked (including age and sex)",
                ylabel="AUC (1.0 perfect, 0.5 guessing)")
    axes[0].yaxis.set_major_formatter(plt.FuncFormatter(lambda v, _: f"{v:.0%}"))
    axes[0].legend(loc="lower right", fontsize=9.5)
    fig.suptitle("Experiment 2 - adaptive questions vs. fixed orders (5-fold cross-validation)", x=0.01, ha="left",
                 fontsize=14, fontweight="semibold")
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def plot_reliability(rows, questions, path):
    fig, axes = plt.subplots(1, 2, figsize=(12, 4.6), gridspec_kw={"width_ratios": [1, 1.1]})
    ax = axes[0]
    ax.plot([0, 1], [0, 1], color=plot_style.AXIS, linewidth=1)
    conf = np.array([r["confidence"] for r in rows])
    agree = np.array([r["agreement"] for r in rows])
    ci = np.array([r["ci"] for r in rows])
    ax.errorbar(conf, agree, yerr=[agree - ci[:, 0], ci[:, 1] - agree], fmt="none", ecolor=plot_style.SERIES[0],
                elinewidth=1.5)
    ax.scatter(conf, agree, s=[30 + r["n"] / 3 for r in rows], color=plot_style.SERIES[0],
               edgecolor=plot_style.SURFACE, linewidth=2, zorder=3)
    ax.set(title="When the app is X% sure, is it right X% of the time?", xlabel="App's confidence in its top type",
           ylabel="Share that matched the hearing-test type", xlim=(0.2, 1.02), ylim=(0.2, 1.02))
    ax = axes[1]
    bins = np.arange(questions.min() - 0.5, questions.max() + 1.5)
    ax.hist(questions, bins=bins, color=plot_style.SERIES[0], rwidth=0.8)
    ax.axvline(questions.mean(), color=plot_style.SERIES[1], linewidth=2)
    ax.set(title=f"How many questions each person needed (average {questions.mean():.1f}, orange line)",
           xlabel="Questions asked (including age and sex)", ylabel="People")
    ax.grid(axis="x", visible=False)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


# ---------- Main ----------

def main():
    t0 = time.time()
    plot_style.apply()
    OUT.mkdir(parents=True, exist_ok=True)
    frame, thr = nhanes.load_tinnitus_dataset()
    train = (frame["split"] == "train").to_numpy()
    X_all = encode(frame)
    X, Xh = X_all[train], X_all[~train]
    print(f"Adults with tinnitus and a full audiogram: {len(frame):,} (train {train.sum():,}, holdout {(~train).sum()})")

    # Part A: how many types?
    O = one_hot(X)
    table, fits = [], {}
    for k in range(1, K_MAX + 1):
        fit = best_fit(O, k, STARTS if k > 1 else 1, SEED + k)
        fits[k] = fit
        table.append({"k": k, "ll": fit["ll"], "params": n_params(k), "bic": -2 * fit["ll"] + n_params(k) * np.log(len(X)),
                      "replicated": fit["replicated"]})
        print(f"  K={k}: log-likelihood {fit['ll']:.1f}, BIC {table[-1]['bic']:.1f}, best fit found by "
              f"{fit['replicated']:.0%} of starts")
    k_best = min(table, key=lambda r: r["bic"])["k"]
    model = sort_types(fits[k_best], X)
    resp = responsibilities(model, X)
    if len(TYPE_INFO) != k_best:
        print_profiles(model, X, resp)
        raise SystemExit(f"BIC chose {k_best} types: name them in TYPE_INFO (profiles above).")
    for k, info in enumerate(TYPE_INFO):
        prof = {label: trait_share(model, X, resp, ind, vals)[k] for label, ind, vals in TRAITS}
        assert info["check"](prof), f"Type {k + 1} no longer matches the name '{info['name']}'"
    entropy_r2 = 1 - (-(resp * np.log(resp + 1e-15)).sum()) / (len(X) * np.log(k_best))

    # Stability: refit on bootstrap samples and compare who ends up together.
    rng = np.random.default_rng(SEED)
    main_labels = resp.argmax(axis=1)
    aris = []
    for b in range(BOOTSTRAPS):
        idx = rng.integers(0, len(X), len(X))
        boot = best_fit(one_hot(X[idx]), k_best, STARTS_CV, SEED + 100 + b)
        aris.append(adjusted_rand_score(main_labels, responsibilities(boot, X).argmax(axis=1)))
    print(f"  Bootstrap stability (adjusted Rand index vs. the main solution): mean {np.mean(aris):.2f}, "
          f"range {min(aris):.2f}-{max(aris):.2f}")

    # Part B: cross-validated interviews.
    seqn = frame["SEQN"].to_numpy()
    ages = frame["age"].to_numpy()
    y_hl = (X_all[:, J["hl_grade"]] > 0).astype(int)
    lr_seqn, lr_X, lr_y, feats = lr_dataset()
    refs, rows = [], {s: [] for s in STRATEGY_LABELS}
    yh, orders = [], []
    train_idx = np.where(train)[0]
    for fold, (tr, te) in enumerate(KFold(5, shuffle=True, random_state=SEED).split(train_idx)):
        tr, te = train_idx[tr], train_idx[te]
        fm = sort_types(best_fit(one_hot(X_all[tr]), k_best, STARTS_CV, SEED + 200 + fold), X_all[tr])
        lr_mask = ~np.isin(lr_seqn, seqn[te])
        lr = LogisticRegression(C=1.0, max_iter=5000).fit(lr_X[lr_mask], lr_y[lr_mask])
        loss = LossModel(float(lr.intercept_[0]), lr.coef_[0], feats)
        fixed = {"best_fixed": best_fixed_order(fm, X_all[tr]), "standard": QUESTIONS}
        orders.append([IDS[j] for j in fixed["best_fixed"]])
        ref, out = evaluate_fold(fm, X_all[te], y_hl[te], ages[te], loss, fixed, np.random.default_rng(SEED + fold))
        refs.extend(ref)
        yh.extend(y_hl[te])
        for s in rows:
            rows[s].extend(out[s])
        print(f"  fold {fold + 1}/5 done ({time.time() - t0:.0f} s)")
    refs, yh = np.array(refs), np.array(yh)
    max_steps = max(len(r) for s in rows for r in rows[s])
    cv = {s: curves(refs, rows[s], yh, max_steps) for s in rows}
    ceiling = cv["adaptive"]["agreement"][-1]
    rules = [stopping(refs, rows["adaptive"], yh, sure, g) for sure in (0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1.01)
             for g in (0.0, 0.02, 0.05)]
    chosen = next(r for r in rules if r["sure"] == STOP_SURE and r["min_gain"] == STOP_MIN_GAIN)
    calib = reliability(chosen["_conf"], chosen["_agree"])

    def needed(curve, share):
        target = share * ceiling
        return next(q for q, a in zip(curve["questions"], curve["agreement"]) if a >= target - 1e-12)

    needed_table = {s: {"to_90": needed(cv[s], 0.90), "to_95": needed(cv[s], 0.95)} for s in cv}

    # Part C: holdout, with the final model and the app's hearing-loss model.
    triage = json.loads(TRIAGE_PATH.read_text())
    app_loss = LossModel(triage["targets"]["hearing_loss"]["intercept"], triage["targets"]["hearing_loss"]["coefficients"],
                         triage["features"])
    h_ref = responsibilities(model, Xh).argmax(axis=1)
    h_rows = []
    for x, age in zip(Xh, ages[~train]):
        steps = interview(model, x, "adaptive")
        s = stop_index(steps)
        h_rows.append((int(steps[s]["p"].argmax()), float(steps[s]["p"].max()), len(steps[s]["asked"]),
                       app_loss.predict(model, x, steps[s]["asked"], age),
                       app_loss.predict(model, x, steps[-1]["asked"], age)))
    h_agree = np.array([r[0] == t for r, t in zip(h_rows, h_ref)])
    holdout = {"n": int(len(Xh)), "agreement": float(h_agree.mean()),
               "agreement_ci": train_triage.wilson(int(h_agree.sum()), len(h_agree)),
               "questions": float(np.mean([r[2] for r in h_rows])),
               "hl_auc_at_stop": float(roc_auc_score(y_hl[~train], [r[3] for r in h_rows])),
               "hl_auc_all_questions": float(roc_auc_score(y_hl[~train], [r[4] for r in h_rows])),
               "confidence": float(np.mean([r[1] for r in h_rows]))}

    # Figures.
    types = describe_types(model, X, resp, thr[train].reset_index(drop=True), frame[train].reset_index(drop=True))
    plot_selection(table, k_best, OUT / "model_selection.png")
    plot_audiograms(types, OUT / "type_audiograms.png")
    plot_traits(model, X, resp, types, OUT / "type_traits.png")
    plot_strategies(cv, OUT / "adaptive_vs_fixed.png")
    plot_reliability(calib, chosen["_questions"], OUT / "confidence_and_length.png")

    clean_rules = [{k: v for k, v in r.items() if not k.startswith("_")} for r in rules]
    evaluation = {
        "cv_people": int(len(refs)), "ceiling": ceiling, "curves": cv, "needed": needed_table,
        "stopping": clean_rules, "rule": {"sure": STOP_SURE, "min_gain": STOP_MIN_GAIN},
        "chosen": {k: v for k, v in chosen.items() if not k.startswith("_")}, "reliability": calib,
        "question_counts": {str(q): int((chosen["_questions"] == q).sum()) for q in range(int(chosen["_questions"].min()),
                                                                                      int(chosen["_questions"].max()) + 1)},
        "best_fixed_orders": orders, "holdout": holdout,
        "selection": table, "entropy_r2": float(entropy_r2),
        "bootstrap_ari": {"mean": float(np.mean(aris)), "min": float(min(aris)), "max": float(max(aris))},
    }
    (OUT / "metrics.json").write_text(json.dumps(evaluation, indent=1))
    export(model, types, evaluation, len(X), int((~train).sum()))
    export_replay(frame[~train].reset_index(drop=True), thr[~train].reset_index(drop=True))
    export_fixtures(model, X, ages[train], app_loss, frame[~train].reset_index(drop=True),
                    thr[~train].reset_index(drop=True))
    print_summary(evaluation, k_best, types)
    print(f"Done in {time.time() - t0:.0f} s")


def describe_types(model, X, resp, thr, frame):
    freqs = list(nhanes.FREQ_CODES)
    types = []
    for k, info in enumerate(TYPE_INFO):
        w = resp[:, k] / resp[:, k].sum()
        both = (thr[[("R", f) for f in freqs]].to_numpy() + thr[[("L", f) for f in freqs]].to_numpy()) / 2
        mean = w @ both
        sd = np.sqrt(w @ (both - mean) ** 2)
        types.append({
            "id": info["id"], "name": info["name"], "short": info["short"], "color": info["color"],
            "share": float(model["pi"][k]), "people": float(resp[:, k].sum()),
            "age_mean": float(w @ frame["age"].to_numpy()),
            "audiogram": {"freqs": freqs, "mean": [round(float(v), 1) for v in mean], "sd": [round(float(v), 1) for v in sd]},
            "traits": {label: float(trait_share(model, X, resp, ind, vals)[k]) for label, ind, vals in TRAITS},
            "summary": info["summary"], "care": info["care"],
        })
    return types


def export(model, types, evaluation, n_train, n_holdout):
    out = {
        "version": 1, "created": date.today().isoformat(),
        "source": "NHANES 2011-2012, 2015-2016 and 2017-March 2020 (CDC): adults 20+ with tinnitus in the past year and a full audiogram",
        "n": n_train, "holdout_n": n_holdout, "k": len(types),
        "age_bands": [{"id": name, "min": lo, "max": hi} for name, lo, hi in AGE_BANDS],
        "indicators": [{**ind, **({"if": {"question": FOLLOW_UP[ind["id"]][0], "not": FOLLOW_UP[ind["id"]][1]}}
                                  if ind["id"] in FOLLOW_UP else {})} for ind in INDICATORS],
        "prior": [float(v) for v in model["pi"]],
        "theta": {IDS[j]: [[float(v) for v in row] for row in model["theta"][j]] for j in range(len(IDS))},
        "types": types,
        "rule": {"sure": STOP_SURE, "min_gain": STOP_MIN_GAIN},
        "evaluation": {k: v for k, v in evaluation.items() if k not in ("best_fixed_orders",)},
    }
    MODEL_PATH.write_text(json.dumps(out, indent=1))


def export_replay(frame, thr):
    """Real holdout participants for the app's replay demo: their answers and measured audiogram (no IDs)."""
    cases = []
    for i, row in frame.iterrows():
        answers = {q: (row[q] if isinstance(row[q], str) else None) for q in STANDARD_ORDER + ["sex"]}
        cases.append({"age": int(row["age"]), "answers": answers,
                      "audiogram": {ear: [None if np.isnan(v) else float(v) for v in thr.loc[i, [(ear, f) for f in nhanes.FREQ_CODES]]]
                                    for ear in "RL"}})
    REPLAY_PATH.write_text(json.dumps({"source": "NHANES holdout (never used to train any model)",
                                       "freqs": list(nhanes.FREQ_CODES), "cases": cases}))


def export_fixtures(model, X, ages, loss, holdout_frame, holdout_thr):
    rng = np.random.default_rng(SEED)
    vectors = []
    for i in rng.choice(len(X), 25, replace=False):
        x = X[i]
        asked = INTAKE + list(rng.choice(QUESTIONS, rng.integers(0, len(QUESTIONS)), replace=False))
        asked = [j for j in asked if IDS[j] not in FOLLOW_UP or eligible(x, [a for a in asked if a != j], j)]
        p = posterior(model, x, asked)
        answers = {IDS[j]: INDICATORS[j]["options"][x[j]] for j in asked if x[j] >= 0 and IDS[j] != "age_band"}
        steps = interview(model, x, "adaptive")
        s = stop_index(steps)
        vectors.append({
            "age": float(ages[i]), "answers": answers, "asked": [IDS[j] for j in asked if IDS[j] != "age_band"],
            "posterior": [float(v) for v in p],
            "gains": {IDS[j]: info_gain(model, p, j) for j in QUESTIONS if eligible(x, asked, j)},
            "hearing_loss": loss.predict(model, x, asked, ages[i]),
            "interview": {"full_answers": {IDS[j]: INDICATORS[j]["options"][x[j]] for j in INTAKE + QUESTIONS
                                           if x[j] >= 0 and IDS[j] != "age_band"},
                          "order": [IDS[j] for j in steps[s]["asked"] if IDS[j] != "age_band"]},
        })
    measured = []
    ind = nhanes.audiometric_indicators(holdout_thr)
    for i in range(min(25, len(holdout_frame))):
        measured.append({"audiogram": {ear: [float(v) for v in holdout_thr.loc[i, [(ear, f) for f in nhanes.FREQ_CODES]]]
                                       for ear in "RL"}, "expected": ind.loc[i].to_dict()})
    FIXTURE_PATH.write_text(json.dumps({"vectors": vectors, "measured": measured}, indent=1))


def print_profiles(model, X, resp):
    for label, ind, vals in TRAITS:
        print(f"  {label:48s}" + "".join(f"{v:7.0%}" for v in trait_share(model, X, resp, ind, vals)))
    print("  " + " " * 48 + "".join(f"{v:7.0%}" for v in model["pi"]))


def print_summary(ev, k, types):
    print(f"\n{k} types (entropy R2 {ev['entropy_r2']:.2f}):")
    for t in types:
        print(f"  {t['id']} {t['name']:42s} {t['share']:.1%}")
    print(f"\nCross-validation ({ev['cv_people']:,} people). Questionnaire ceiling: {ev['ceiling']:.1%} same type as with the audiogram")
    for s, c in ev["curves"].items():
        n = ev["needed"][s]
        print(f"  {STRATEGY_LABELS[s]:30s} after 6 q: {c['agreement'][4]:.1%}  after 9 q: {c['agreement'][7]:.1%}  "
              f"to 90% of ceiling: {n['to_90']} q, to 95%: {n['to_95']} q")
    ch = ev["chosen"]
    print(f"  Stopping rule (sure {STOP_SURE:.0%} or gain < {STOP_MIN_GAIN} bits): {ch['questions']:.1f} questions on average, "
          f"agreement {ch['agreement']:.1%}, hearing-loss AUC {ch['hl_auc']:.3f}, stopped early {ch['early_share']:.0%}")
    for r in ev["reliability"]:
        print(f"    confidence {r['lo']:.2f}-{r['hi']:.2f}: n={r['n']:4d} mean conf {r['confidence']:.2f} -> right {r['agreement']:.1%}")
    h = ev["holdout"]
    print(f"\nHoldout ({h['n']} people never seen): agreement {h['agreement']:.1%} "
          f"[{h['agreement_ci'][0]:.1%}-{h['agreement_ci'][1]:.1%}], {h['questions']:.1f} questions, "
          f"hearing-loss AUC {h['hl_auc_at_stop']:.3f} at stop / {h['hl_auc_all_questions']:.3f} with every question")


if __name__ == "__main__":
    main()
