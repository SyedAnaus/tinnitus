"""Experiment 2: how precisely can a laptop line up a sound with a wristband buzz?

Reads the CSV files saved by the app's Timing Lab (put them in data/timing/). For each condition
(for example "wired, no correction", "bluetooth, no correction", "bluetooth, corrected") it summarises:
  - paired trials: lag = buzz onset minus sound onset, both timed by the same microphone
  - audio-only trials: sound delay = when the beep reached the microphone after it was scheduled
Writes results/exp2_timing/summary.csv and figures.
"""
import sys
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

import plot_style

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "timing"
OUT = ROOT / "results" / "exp2_timing"
TARGET_MS = 10  # engineering target: buzz within +/- 10 ms of the sound


def load(folder):
    files = sorted(folder.glob("*.csv"))
    if not files:
        sys.exit(f"No Timing Lab files in {folder}. Run the Timing Lab in the app, download the CSV and save it there.")
    return pd.concat([pd.read_csv(f).assign(file=f.name) for f in files], ignore_index=True)


def describe(values):
    v = values.dropna().to_numpy(dtype=float)
    if len(v) == 0:
        return {}
    return {"n": len(v), "mean_ms": v.mean(), "sd_ms": v.std(ddof=1) if len(v) > 1 else 0.0,
            "median_ms": np.median(v), "p5_ms": np.percentile(v, 5), "p95_ms": np.percentile(v, 95),
            "within_target": float(np.mean(np.abs(v) <= TARGET_MS))}


def main():
    plot_style.apply()
    df = load(Path(sys.argv[1]) if len(sys.argv) > 1 else DATA)
    OUT.mkdir(parents=True, exist_ok=True)
    rows = []
    for (mode, condition), g in df.groupby(["mode", "condition"], sort=False):
        column = "lag_ms" if mode == "paired" else ("tone_ms" if mode == "audio" else "vib_ms")
        stats = describe(g[column])
        rows.append({"mode": mode, "condition": condition, "measure": column, "trials": len(g),
                     "detected": int(g[column].notna().sum()), **stats})
    summary = pd.DataFrame(rows)
    summary.to_csv(OUT / "summary.csv", index=False)
    with pd.option_context("display.width", 200, "display.max_columns", 20, "display.float_format", "{:.1f}".format):
        print(summary.to_string(index=False))

    paired = df[df["mode"] == "paired"]
    if len(paired):
        conditions = list(dict.fromkeys(paired["condition"]))
        fig, ax = plt.subplots(figsize=(9, 1.2 + 0.9 * len(conditions)))
        rng = np.random.default_rng(0)
        ax.axvspan(-TARGET_MS, TARGET_MS, color=plot_style.SERIES[2], alpha=0.12, linewidth=0)
        ax.axvline(0, color=plot_style.AXIS, linewidth=1)
        lags = [paired.loc[paired["condition"] == c, "lag_ms"].dropna().to_numpy() for c in conditions]
        for i, lag in enumerate(lags):
            ax.scatter(lag, i + rng.uniform(-0.15, 0.15, len(lag)), s=22, color=plot_style.SERIES[0], alpha=0.6, linewidth=0)
            if len(lag):
                ax.plot([np.median(lag)] * 2, [i - 0.3, i + 0.3], color=plot_style.INK, linewidth=2)
        right = ax.get_xlim()[1]
        for i, lag in enumerate(lags):
            if len(lag):
                ax.text(right, i, f"  median {np.median(lag):+.0f} ms, SD {lag.std(ddof=1) if len(lag) > 1 else 0:.0f} ms",
                        va="center", fontsize=9.5, color=plot_style.INK_2)
        ax.set_yticks(range(len(conditions)), conditions)
        ax.set(xlabel="Buzz minus sound (ms)   (negative = buzz came first)",
               title=f"Experiment 2 - sound-to-buzz timing (shaded: within +/-{TARGET_MS} ms)")
        ax.grid(axis="y", visible=False)
        fig.tight_layout()
        fig.savefig(OUT / "lag_by_condition.png")
        plt.close(fig)

    audio = df[df["mode"] == "audio"]
    if len(audio):
        fig, ax = plt.subplots(figsize=(9, 4.4))
        for colour, (c, g) in zip(plot_style.SERIES + ["#eda100"], audio.groupby("condition", sort=False)):
            ax.plot(g["trial"], g["tone_ms"], color=colour, label=c)
        ax.set(xlabel="Trial", ylabel="Sound delay (ms)", title="How long the sound takes to come out, trial by trial")
        ax.legend(fontsize=10)
        fig.tight_layout()
        fig.savefig(OUT / "audio_delay_drift.png")
        plt.close(fig)
    print(f"Saved results to {OUT}")


if __name__ == "__main__":
    main()
