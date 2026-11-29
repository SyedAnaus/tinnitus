"""Experiment 3: does an adaptive algorithm find each person's best relief sound faster than a fixed plan?

Virtual patients get a different amount of relief from each sound, and the best sound differs from
person to person. Each session a strategy picks a sound, the patient gives a noisy relief score
(tinnitus rating before the session minus after, on a 0-10 scale) and the strategy learns from it.
Strategies compared over 30 sessions:
  - one size fits all: always the sound that is best on average (what most apps and devices do)
  - fixed rotation: cycle through every sound in turn
  - epsilon-greedy: the best sound so far, but a random one 10% of the time
  - Thompson sampling: the algorithm the app uses (app/js/lib/bandit.js, same prior and noise settings)
How much patients differ is an assumption, so the comparison is repeated across a range of values.
Writes figures and numbers to results/exp3_bandit/.
"""
import json
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import LinearSegmentedColormap

import plot_style

OUT = Path(__file__).resolve().parent.parent / "results" / "exp3_bandit"
SOUNDS = ["Pink noise", "Notched noise", "Rain", "Ocean", "Notched music"]
POPULATION_MEAN = np.array([1.0, 1.2, 0.9, 0.8, 1.1])  # average relief per sound (points on a 0-10 scale)
PERSON_SD = 0.5  # how much people differ in overall responsiveness (doesn't change which sound is best)
SESSIONS = 30
PATIENTS = 4000
DEFAULT = {"tau": 1.0, "sigma": 1.5}  # tau: person-to-person spread per sound; sigma: rating noise per session
# Thompson sampling settings, identical to the app: before any data, a sound's relief is believed to be
# 0 +/- 1 point, and one session's rating is assumed to vary by about +/- 1.5 points.
PRIOR_MEAN, PRIOR_SD, NOISE_SD = 0.0, 1.0, 1.5
STRATEGIES = ["thompson", "one_size", "rotation", "epsilon"]
LABELS = {"thompson": "Thompson sampling (app)", "one_size": "One size fits all",
          "rotation": "Fixed rotation", "epsilon": "Epsilon-greedy"}
COLOURS = dict(zip(STRATEGIES, plot_style.SERIES + ["#eda100"]))


def simulate(strategy, tau, sigma, rng, prior_sd=PRIOR_SD, noise_sd=NOISE_SD):
    k = len(SOUNDS)
    truth = POPULATION_MEAN + rng.normal(0, PERSON_SD, (PATIENTS, 1)) + rng.normal(0, tau, (PATIENTS, k))
    best = truth.argmax(axis=1)
    n = np.zeros((PATIENTS, k))
    total = np.zeros((PATIENTS, k))
    relief = np.zeros((PATIENTS, SESSIONS))
    got_best = np.zeros((PATIENTS, SESSIONS), dtype=bool)
    rows = np.arange(PATIENTS)
    for t in range(SESSIONS):
        if strategy == "one_size":
            arm = np.full(PATIENTS, POPULATION_MEAN.argmax())
        elif strategy == "rotation":
            arm = np.full(PATIENTS, t % k)
        elif strategy == "epsilon":
            means = np.where(n > 0, total / np.maximum(n, 1), np.inf)  # untried sounds first
            arm = means.argmax(axis=1)
            explore = (rng.random(PATIENTS) < 0.1) & (t >= k)
            arm[explore] = rng.integers(0, k, explore.sum())
        else:
            precision = 1 / prior_sd**2 + n / noise_sd**2
            mean = (PRIOR_MEAN / prior_sd**2 + total / noise_sd**2) / precision
            arm = (mean + rng.normal(size=(PATIENTS, k)) / np.sqrt(precision)).argmax(axis=1)
        observed = truth[rows, arm] + rng.normal(0, sigma, PATIENTS)
        n[rows, arm] += 1
        total[rows, arm] += observed
        relief[:, t] = truth[rows, arm]  # true benefit of the chosen sound (noise-free)
        got_best[:, t] = arm == best
    return relief, got_best


def run_all(tau, sigma, seed=11):
    return {s: simulate(s, tau, sigma, np.random.default_rng(seed)) for s in STRATEGIES}


def plot_main(res, path):
    fig, axes = plt.subplots(1, 2, figsize=(12, 4.8))
    x = np.arange(1, SESSIONS + 1)
    for s in STRATEGIES:
        relief, got_best = res[s]
        for ax, series in zip(axes, [relief.mean(axis=0), got_best.mean(axis=0)]):
            ax.plot(x, series, color=COLOURS[s], label=LABELS[s])
            ax.scatter([x[-1]], [series[-1]], s=40, color=COLOURS[s], edgecolor=plot_style.SURFACE, linewidth=2, zorder=3)
    axes[0].set(title="Average relief per session", xlabel="Session", ylabel="Relief (rating points, 0-10 scale)")
    axes[1].set(title="Patients getting their personal best sound", xlabel="Session", ylabel="Share of patients", ylim=(0, 1))
    axes[1].yaxis.set_major_formatter(plt.FuncFormatter(lambda v, _: f"{v:.0%}"))
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="lower center", ncol=len(STRATEGIES), fontsize=10, bbox_to_anchor=(0.5, -0.02))
    fig.suptitle(f"Experiment 3 - learning each person's best sound ({PATIENTS:,} virtual patients)", x=0.01,
                 ha="left", fontsize=14, fontweight="semibold")
    fig.tight_layout(rect=(0, 0.07, 1, 1))
    fig.savefig(path)
    plt.close(fig)


def plot_sensitivity(grid, taus, sigmas, path):
    cmap = LinearSegmentedColormap.from_list("div", [plot_style.DIVERGING["up"], "#f0efec", plot_style.DIVERGING["down"]])
    lim = np.abs(grid).max()
    fig, ax = plt.subplots(figsize=(7.2, 4.6))
    ax.imshow(grid, cmap=cmap, vmin=-lim, vmax=lim, aspect="auto")
    for i in range(len(taus)):
        for j in range(len(sigmas)):
            ax.text(j, i, f"{grid[i, j]:+.2f}", ha="center", va="center", color=plot_style.INK, fontsize=11)
    ax.set_xticks(range(len(sigmas)), [f"{s:g}" for s in sigmas])
    ax.set_yticks(range(len(taus)), [f"{t:g}" for t in taus])
    ax.set(xlabel="Rating noise per session (SD, points)", ylabel="How much people differ per sound (SD, points)",
           title="Extra relief per session from Thompson sampling vs. one size fits all")
    ax.grid(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_visible(False)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def main():
    plot_style.apply()
    OUT.mkdir(parents=True, exist_ok=True)
    res = run_all(**DEFAULT)
    plot_main(res, OUT / "learning_curves.png")

    summary = {"assumptions": {"sounds": SOUNDS, "population_mean": POPULATION_MEAN.tolist(), "person_sd": PERSON_SD,
                               **DEFAULT, "sessions": SESSIONS, "patients": PATIENTS},
               "strategies": {}}
    for s in STRATEGIES:
        relief, got_best = res[s]
        summary["strategies"][s] = {"mean_relief_all_sessions": float(relief.mean()),
                                    "mean_relief_last_10": float(relief[:, -10:].mean()),
                                    "share_best_last_session": float(got_best[:, -1].mean())}

    taus, sigmas = [0.0, 0.5, 1.0, 1.5], [1.0, 2.0, 3.0]
    grid = np.zeros((len(taus), len(sigmas)))
    for i, tau in enumerate(taus):
        for j, sigma in enumerate(sigmas):
            r = run_all(tau, sigma)
            grid[i, j] = r["thompson"][0].mean() - r["one_size"][0].mean()
    plot_sensitivity(grid, taus, sigmas, OUT / "sensitivity.png")
    summary["sensitivity"] = {"tau": taus, "sigma": sigmas, "thompson_minus_one_size": grid.round(3).tolist()}

    # How much Thompson sampling depends on its own settings (default patients).
    settings = {}
    for prior_sd in (0.5, 1.0, 2.0):
        for noise_sd in (1.0, 1.5, 2.0):
            relief, _ = simulate("thompson", DEFAULT["tau"], DEFAULT["sigma"], np.random.default_rng(11), prior_sd, noise_sd)
            settings[f"prior_sd={prior_sd:g}, noise_sd={noise_sd:g}"] = round(float(relief.mean()), 3)
    summary["thompson_settings"] = settings
    (OUT / "summary.json").write_text(json.dumps(summary, indent=1))

    print(f"Default assumptions: tau={DEFAULT['tau']}, sigma={DEFAULT['sigma']}")
    for s, m in summary["strategies"].items():
        print(f"  {LABELS[s]:26s} relief/session {m['mean_relief_all_sessions']:.2f} (last 10: {m['mean_relief_last_10']:.2f})"
              f"  on personal best at session {SESSIONS}: {m['share_best_last_session']:.0%}")
    print("Thompson minus one-size, rows tau", taus, "cols sigma", sigmas)
    print(grid.round(2))
    print("Thompson sampling relief/session by its settings:", json.dumps(settings, indent=1))


if __name__ == "__main__":
    main()
