"""Figure for the hearing-test validation (run analysis/simulate_hearing_test.mjs first).

Compares the app's Bayesian hearing test with the standard clinical method on virtual listeners
built from real NHANES audiograms: how many tones each needs and how close each gets.
"""
import json
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np

import plot_style

DIR = Path(__file__).resolve().parent.parent / "results" / "hearing_test_sim"
METHODS = {"bayesian": "Bayesian test (app)", "clinical": "Standard clinical method"}
SCENARIOS = {"model-matched": "Listeners as modelled", "messier": "Messier listeners"}


def main():
    plot_style.apply()
    summary = json.loads((DIR / "summary.json").read_text())
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.6))
    x = np.arange(len(SCENARIOS))
    width = 0.3
    panels = [("tones_mean", "Tones needed for 7 frequencies", "Tones", "{:.0f}"),
              ("mean_abs_error_db", "Average error vs. true threshold", "dB", "{:.1f} dB")]
    for ax, (key, title, ylabel, fmt) in zip(axes, panels):
        for i, (method, label) in enumerate(METHODS.items()):
            values = [summary[s][method][key] for s in SCENARIOS]
            pos = x + (i - 0.5) * (width + 0.04)
            ax.bar(pos, values, width=width, color=plot_style.SERIES[i], label=label)
            for p, v in zip(pos, values):
                ax.text(p, v * 1.02, fmt.format(v), ha="center", va="bottom", fontsize=10, color=plot_style.INK)
        ax.set_xticks(x, list(SCENARIOS.values()))
        ax.set(title=title, ylabel=ylabel)
        ax.set_ylim(0, ax.get_ylim()[1] * 1.12)
        ax.grid(axis="x", visible=False)
    axes[0].legend(loc="upper left", fontsize=10)
    cov = summary["model-matched"]["bayesian"]["interval_95_coverage"]
    n = summary["model-matched"]["bayesian"]["listeners"]
    fig.suptitle(f"Hearing test - Bayesian vs. clinical method on {n} virtual listeners with real NHANES audiograms",
                 x=0.01, ha="left", fontsize=14, fontweight="semibold")
    fig.text(0.01, -0.02, f"The Bayesian test's 95% ranges contained the true threshold {cov:.0%} of the time "
             "(listeners as modelled).", color=plot_style.INK_2, fontsize=10)
    fig.tight_layout()
    fig.savefig(DIR / "comparison.png")
    plt.close(fig)
    print(f"Saved {DIR / 'comparison.png'}")


if __name__ == "__main__":
    main()
