"""Experiment 2, part A: which THI questions reveal the total score fastest, and what can the first answers say
about the rest?

The Tinnitus Handicap Inventory (THI) has 25 yes / sometimes / no questions scored 4 / 2 / 0, total 0-100. The
reduced model needs the total, but asking all 25 takes a while. NOVA-T asks the most revealing questions first and
predicts what the unanswered ones would add, with an honest range.

How: the 25 answers are treated as a multivariate normal distribution, learned from the 123 Korean clinic patients
who answered every item (Cheon 2024). Given some answers, the remaining total then has a normal distribution with a
mean and spread worked out exactly (Gaussian conditioning). Under this model the best order is the same for everyone,
so it is found once: each next question is the one that most reduces the uncertainty about the total.

The Korean patients scored lower on average (mean 34) than the hospital patients the treatment model learned from
(mean 46), so the item means and spread are rescaled to the hospital patients' THI mean and standard deviation.
The covariance is shrunk towards a simpler shape (Ledoit-Wolf), as 123 people is few for 25 x 25 numbers.

Writes app/models/thi.json (the final order and distribution, from all 123 patients), data/derived/thi_folds.json
(the same, refitted without each fifth of the patients, for testing the interview on people it didn't learn from)
and results/exp2_interview/thi_prediction.json.
Run: python analysis/thi_items.py
"""
import json
from pathlib import Path

import numpy as np
from sklearn.covariance import LedoitWolf
from sklearn.model_selection import KFold

import datasets

ROOT = Path(__file__).resolve().parent.parent
APP_PATH = ROOT / "app" / "models" / "thi.json"
FOLDS_PATH = ROOT / "data" / "derived" / "thi_folds.json"
OUT = ROOT / "results" / "exp2_interview"
SEED = 2026
N = datasets.THI_ITEMS

# The 25 items, in the published order (Newman, Jacobson & Spitzer 1996). F = functional, E = emotional, C = catastrophic.
ITEMS = [
    ("F", "Because of your tinnitus, is it difficult for you to concentrate?"),
    ("F", "Does the loudness of your tinnitus make it difficult for you to hear people?"),
    ("E", "Does your tinnitus make you angry?"),
    ("F", "Does your tinnitus make you feel confused?"),
    ("C", "Because of your tinnitus, do you feel desperate?"),
    ("E", "Do you complain a great deal about your tinnitus?"),
    ("F", "Because of your tinnitus, do you have trouble falling asleep at night?"),
    ("C", "Do you feel as though you cannot escape your tinnitus?"),
    ("F", "Does your tinnitus interfere with your ability to enjoy social activities, such as going out to dinner or to the movies?"),
    ("E", "Because of your tinnitus, do you feel frustrated?"),
    ("C", "Because of your tinnitus, do you feel that you have a terrible disease?"),
    ("F", "Does your tinnitus make it difficult for you to enjoy life?"),
    ("F", "Does your tinnitus interfere with your job or household responsibilities?"),
    ("F", "Because of your tinnitus, do you find that you are often irritable?"),
    ("F", "Because of your tinnitus, is it difficult for you to read?"),
    ("E", "Does your tinnitus make you upset?"),
    ("E", "Do you feel that your tinnitus problem has placed stress on your relationships with members of your family and friends?"),
    ("F", "Do you find it difficult to focus your attention away from your tinnitus and on to other things?"),
    ("C", "Do you feel that you have no control over your tinnitus?"),
    ("F", "Because of your tinnitus, do you often feel tired?"),
    ("E", "Because of your tinnitus, do you feel depressed?"),
    ("E", "Does your tinnitus make you feel anxious?"),
    ("C", "Do you feel that you can no longer cope with your tinnitus?"),
    ("F", "Does your tinnitus get worse when you are under stress?"),
    ("E", "Does your tinnitus make you feel insecure?"),
]


def fit(items, target_mean, target_sd):
    """Mean and covariance of the 25 item scores, rescaled so the total has the target mean and standard deviation."""
    mu = items.mean(axis=0)
    cov = LedoitWolf().fit(items).covariance_
    total_mean = mu.sum()
    total_sd = np.sqrt(cov.sum())
    return mu * (target_mean / total_mean), cov * (target_sd / total_sd) ** 2


def remaining(mu, cov, asked, values):
    """Mean and standard deviation of the sum of the unanswered items, given the answered ones (Gaussian conditioning)."""
    rest = [i for i in range(N) if i not in asked]
    if not rest:
        return 0.0, 0.0
    ones = np.ones(len(rest))
    if not asked:
        return float(mu[rest].sum()), float(np.sqrt(ones @ cov[np.ix_(rest, rest)] @ ones))
    a = list(asked)
    k = np.linalg.solve(cov[np.ix_(a, a)], cov[np.ix_(a, rest)])          # (asked x rest)
    mean = mu[rest].sum() + (np.asarray(values) - mu[a]) @ k @ ones
    var = ones @ (cov[np.ix_(rest, rest)] - cov[np.ix_(rest, a)] @ k) @ ones
    return float(mean), float(np.sqrt(max(var, 0.0)))


def greedy_order(cov):
    """Each next item is the one that leaves the least uncertainty about the total (the same for everyone)."""
    order = []
    for _ in range(N):
        best = None
        for i in range(N):
            if i in order:
                continue
            asked = order + [i]
            rest = [j for j in range(N) if j not in asked]
            if not rest:
                best = (0.0, i)
                break
            ones = np.ones(len(rest))
            k = np.linalg.solve(cov[np.ix_(asked, asked)], cov[np.ix_(asked, rest)])
            var = ones @ (cov[np.ix_(rest, rest)] - cov[np.ix_(rest, asked)] @ k) @ ones
            if best is None or var < best[0] - 1e-12:
                best = (var, i)
        order.append(best[1])
    return order


def errors(items, mu, cov, order, k):
    """For people not used for fitting: the prediction error of the total after the first k items, and the model's SD."""
    asked = order[:k]
    out = []
    for row in items:
        m, s = remaining(mu, cov, asked, row[asked])
        out.append((row[asked].sum() + m - row.sum(), s))
    return np.array(out)


def summarize_errors(rows, ks, scale=None):
    """Mean absolute error and how often the 80% range held the true total (with the SD scaled by `scale`, if given)."""
    out = []
    for j, k in enumerate(ks):
        e = np.concatenate([r[j] for r in rows])
        s = e[:, 1] * (scale[k] if scale is not None else 1.0)
        out.append({"k": k, "mae": float(np.abs(e[:, 0]).mean()), "inside80": float(np.mean(np.abs(e[:, 0]) <= 1.2816 * s + 1e-9))})
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    FOLDS_PATH.parent.mkdir(parents=True, exist_ok=True)
    cheon = datasets.load_cheon()
    cai = datasets.load_cai()
    items = cheon[[f"thi{i + 1}" for i in range(N)]].to_numpy(dtype=float)
    target_mean, target_sd = float(cai["thi"].mean()), float(cai["thi"].std())

    mu, cov = fit(items, target_mean, target_sd)
    order = greedy_order(cov)
    item_total = [float(np.corrcoef(items[:, i], items.sum(axis=1) - items[:, i])[0, 1]) for i in range(N)]
    print("learned order (item numbers):", [i + 1 for i in order])

    # Refit without each fifth, so the interview can be tested on people the THI model never learned from.
    # For the error check the rescaling is undone (target = the fold's own training mean and SD), so it measures how
    # well the first answers predict the rest, not the difference between the two populations.
    folds = []
    ks = list(range(N + 1))
    err = {"learned": [], "standard": []}
    for f, (train, test) in enumerate(KFold(5, shuffle=True, random_state=SEED).split(items)):
        mu_f, cov_f = fit(items[train], target_mean, target_sd)
        folds.append({"fold": f, "order": greedy_order(cov_f), "mean": mu_f.tolist(), "cov": cov_f.tolist(),
                      "test": [{"id": int(cheon.iloc[i]["id"]), "age": float(cheon.iloc[i]["age"]), "side": cheon.iloc[i]["side"],
                                "duration": cheon.iloc[i]["duration"], "items": [int(v) for v in items[i]]} for i in test]})
        own_mu, own_cov = fit(items[train], items[train].sum(axis=1).mean(), items[train].sum(axis=1).std(ddof=1))
        own_order = greedy_order(own_cov)
        err["learned"].append([errors(items[test], own_mu, own_cov, own_order, k) for k in ks])
        err["standard"].append([errors(items[test], own_mu, own_cov, list(range(N)), k) for k in ks])

    # The model's own ranges turned out too narrow for new people (picking the most informative items flatters them),
    # so each SD is widened by the factor that makes the 80% range hold the true total 80% of the time in this check.
    scale = []
    for j, k in enumerate(ks):
        e = np.concatenate([fold[j] for fold in err["learned"]])
        model_sd = np.sqrt(np.mean(e[:, 1] ** 2))
        scale.append(float(max(1.0, np.sqrt(np.mean(e[:, 0] ** 2)) / model_sd)) if model_sd > 1e-9 else 1.0)
    for fold in folds:
        fold["sd_scale"] = scale
    FOLDS_PATH.write_text(json.dumps({"folds": folds}))

    summary = {
        "learned_raw": summarize_errors(err["learned"], ks),
        "learned": summarize_errors(err["learned"], ks, scale),
        "standard": summarize_errors(err["standard"], ks),
    }
    (OUT / "thi_prediction.json").write_text(json.dumps({"n": int(len(items)), "order": [i + 1 for i in order], "sd_scale": scale, **summary}, indent=1))
    for name in summary:
        print(f"{name:12s}", " ".join(f"k={r['k']}: {r['mae']:.1f} ({r['inside80']:.0%})" for r in summary[name] if r["k"] in (0, 1, 2, 3, 5, 8, 12, 16, 20)))
    print("sd scale", [round(v, 2) for v in scale])

    APP_PATH.write_text(json.dumps({
        "source": {"study": "Cheon 2024, tinnitus patients at Korean medicine clinics", "data": "https://doi.org/10.5281/zenodo.11634886",
                   "licence": "CC BY 4.0", "n": int(len(items))},
        "rescaled_to": {"mean": target_mean, "sd": target_sd, "from_mean": float(items.sum(axis=1).mean()), "from_sd": float(items.sum(axis=1).std(ddof=1))},
        "items": [{"n": i + 1, "scale": s, "text": t} for i, (s, t) in enumerate(ITEMS)],
        "order": order, "mean": [round(float(v), 6) for v in mu], "cov": [[round(float(v), 7) for v in row] for row in cov],
        "sd_scale": [round(v, 4) for v in scale], "item_total": [round(v, 3) for v in item_total],
        "check": {"mae_learned": [round(r["mae"], 2) for r in summary["learned"]], "mae_standard": [round(r["mae"], 2) for r in summary["standard"]]},
    }, separators=(",", ":")))


if __name__ == "__main__":
    main()
