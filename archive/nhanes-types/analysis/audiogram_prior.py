"""Prior for the app's Bayesian hearing test, learned from NHANES audiograms.

Hearing thresholds at neighbouring test frequencies are closely related. For each pair of adjacent
frequencies this computes the average change in threshold and how much it varies, by age band,
from every fully tested ear of adults 20+. The hearing test uses these numbers to reason about
frequencies it has not tested yet. It also saves a sample of real audiograms that the hearing-test
simulation uses as virtual listeners.
"""
import json
from pathlib import Path

import numpy as np

import nhanes

ROOT = Path(__file__).resolve().parent.parent
PRIOR_PATH = ROOT / "app" / "models" / "audiogram_prior.json"
SAMPLE_PATH = ROOT / "data" / "derived" / "sample_audiograms.json"
FREQS = list(nhanes.FREQ_CODES)
AGE_BANDS = [(20, 39), (40, 59), (60, 69), (70, 80)]
SAMPLE_SIZE = 400


def main():
    _, age, _, thr, _ = nhanes.load_dataset()
    ears, ages = [], []
    for ear in "RL":
        m = thr[[(ear, f) for f in FREQS]].to_numpy(dtype=float)
        ok = ~np.isnan(m).any(axis=1)
        ears.append(m[ok])
        ages.append(age.to_numpy(dtype=float)[ok])
    T, A = np.vstack(ears), np.concatenate(ages)

    bands = []
    for lo, hi in AGE_BANDS:
        sel = (A >= lo) & (A <= hi)
        d = np.diff(T[sel], axis=1)
        bands.append({
            "min_age": lo, "max_age": hi, "n_ears": int(sel.sum()),
            "steps": [{"from": FREQS[i], "to": FREQS[i + 1], "mean": round(float(d[:, i].mean()), 2),
                       "sd": round(float(d[:, i].std(ddof=1)), 2)} for i in range(len(FREQS) - 1)],
            "threshold_mean": [round(float(v), 1) for v in T[sel].mean(axis=0)],
            "threshold_sd": [round(float(v), 1) for v in T[sel].std(axis=0, ddof=1)],
        })
    prior = {"source": "NHANES 2011-2012, 2015-2016, 2017-March 2020 audiograms (adults 20+, both ears)",
             "frequencies": FREQS, "n_ears": int(len(T)), "age_bands": bands}
    PRIOR_PATH.parent.mkdir(parents=True, exist_ok=True)
    PRIOR_PATH.write_text(json.dumps(prior, indent=1))

    rng = np.random.default_rng(7)
    pick = rng.choice(len(T), SAMPLE_SIZE, replace=False)
    SAMPLE_PATH.parent.mkdir(parents=True, exist_ok=True)
    SAMPLE_PATH.write_text(json.dumps([{"age": int(A[i]), "thresholds": [float(v) for v in T[i]]} for i in pick]))

    print(f"{len(T):,} ears")
    for b in bands:
        steps = ", ".join(f"{s['from'] // 1000 or 0.5}->{s['to'] / 1000:g}k: {s['mean']:+.1f}+/-{s['sd']:.1f}"
                          for s in b["steps"])
        print(f"  age {b['min_age']}-{b['max_age']} (n={b['n_ears']:,}): {steps}")


if __name__ == "__main__":
    main()
