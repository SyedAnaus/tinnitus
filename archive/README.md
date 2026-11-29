# Archive

On 2026-11-29 the project's scope narrowed to assessment: helping an audiologist understand which type of tinnitus a patient has. The therapy and hardware parts were moved here, unchanged, so nothing was lost. None of this is loaded by the app or run by `npm test`.

| What | Files |
|---|---|
| Vibration wristband (QYF-740 ERM motor + Arduino Uno) and its Timing Lab | `firmware/`, `app/js/hw/`, `app/js/pages/wristband.js`, `app/js/lib/onset.js`, `docs/hardware.md`, `analysis/timing_analysis.py`, `tests/js/onset.test.js` |
| Relief: sound therapy that learns by Thompson sampling (Experiment 3) | `app/js/pages/relief.js`, `app/js/lib/bandit.js`, `analysis/bandit_sim.py`, `results/exp3_bandit/`, `tests/js/bandit.test.js` |
| Retrain and Community design mock-ups | `app/js/pages/retrain.js`, `app/js/pages/community.js` |
| The old form-style Check page, replaced by the interview | `app/js/pages/check.js` |

To bring a part back, move its files to the same paths outside `archive/` and add its route in `app/js/main.js`. The pages were written for the old stylesheet and helpers, so they would need updating.
