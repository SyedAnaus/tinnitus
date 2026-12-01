# Archive

Earlier phases of the project, moved here unchanged so nothing was lost. None of this is loaded by the app or run by `npm test`.

## Phase 2 (2026-11-29 to 2026-12-01): tinnitus types from NHANES, in `nhanes-types/`

On 2026-12-01 the research question changed to predicting **treatment response** from a reduced vs a full set of baseline characteristics. NHANES has no treatment outcomes, so the types work was archived. It was a complete, tested piece of work and can be described in the project book as the phase that led to the current question.

| What | Files |
|---|---|
| Six tinnitus types (latent class analysis of 1,264 NHANES adults) and the adaptive type interview | `nhanes-types/analysis/tinnitus_types.py`, `nhanes-types/app/js/lib/types.js`, `interview.js`, `nhanes-types/app/js/pages/types.js`, `nhanes-types/results/exp2_types/` |
| Hearing-loss estimate from 16 questions (Experiment 1, AUC 0.90) | `nhanes-types/analysis/train_triage.py`, `nhanes-types/app/js/lib/triage.js`, `nhanes-types/results/exp1_triage/` |
| Bayesian hearing test, jaw and neck test, pitch match | `nhanes-types/app/js/pages/measure.js`, `nhanes-types/app/js/lib/audiometry.js`, `pitch-match.js`, `fft.js`, `nhanes-types/app/js/audio/`, `nhanes-types/results/hearing_test_sim/` |
| Clinical rules (somatosensory, Ménière's), old home, report and About pages | `nhanes-types/app/js/lib/clinical.js`, `nhanes-types/app/js/pages/` |
| Docs from that phase (experiments, dataset selection, fair guide) | `nhanes-types/docs/` |
| NHANES download, models, tests and fixtures | `nhanes-types/scripts/`, `nhanes-types/app/models/`, `nhanes-types/tests/` |

To run it again, move the files back to the same paths outside `archive/nhanes-types/` (they were moved with `git mv`, so `git log --follow` shows their history) and restore the old routes in `app/js/main.js`.

## Phase 1 (until 2026-11-29): wristband and sound therapy

On 2026-11-29 the project's scope narrowed to assessment: helping an audiologist understand which type of tinnitus a patient has. The therapy and hardware parts were moved here, unchanged.

| What | Files |
|---|---|
| Vibration wristband (QYF-740 ERM motor + Arduino Uno) and its Timing Lab | `firmware/`, `app/js/hw/`, `app/js/pages/wristband.js`, `app/js/lib/onset.js`, `docs/hardware.md`, `analysis/timing_analysis.py`, `tests/js/onset.test.js` |
| Relief: sound therapy that learns by Thompson sampling (Experiment 3) | `app/js/pages/relief.js`, `app/js/lib/bandit.js`, `analysis/bandit_sim.py`, `results/exp3_bandit/`, `tests/js/bandit.test.js` |
| Retrain and Community design mock-ups | `app/js/pages/retrain.js`, `app/js/pages/community.js` |
| The old form-style Check page, replaced by the interview | `app/js/pages/check.js` |

To bring a part back, move its files to the same paths outside `archive/` and add its route in `app/js/main.js`. The pages were written for the old stylesheet and helpers, so they would need updating.
