# NOVA-T

A science fair project on machine learning for tinnitus assessment. **NOVA-T** is an adaptive interview: it asks a patient one question at a time, choosing each question to learn the most about which type of tinnitus they have. It stops as soon as it is sure, then hands the audiologist a one-page profile with next steps.

**This is a prototype for education and demonstration. It is not a medical device and does not diagnose or treat anything.**

## What it does

| Part | What it does | How |
|---|---|---|
| **Interview** | A chat that asks about hearing, noise and the tinnitus, and understands answers typed in your own words | Information-gain question selection over a type model; on-device language rules |
| **Six tinnitus types** | Types found in 1,264 real people with tinnitus, from their answers *and* their measured hearing | Latent class analysis of NHANES 2011-2020, number of types chosen by BIC |
| **Hearing-loss estimate** | Chance of measurable hearing loss before any test, with honest confidence levels | Logistic regression on 9,127 NHANES adults (AUC 0.90) |
| **Clinical features & warning signs** | Pulsing, one-sided, jaw/neck (somatosensory), Ménière's-like, middle-ear, distress; when to refer or scan | Fixed rules from NICE NG155, Michiels et al. 2018 and the Bárány Society, not AI |
| **Measure** | A smart hearing test (about half the beeps of the clinical method), a jaw & neck test, and two research measures | Bayesian active learning; the measured result updates the type |
| **Clinician summary** | A printable profile: type, hearing estimate, features, next steps linked to NICE recommendations | — |
| **Replay a real case** | Interviews a real survey participant whom no model trained on, then reveals their real audiogram | The 140-person holdout |

Key results (details in [docs/experiments.md](docs/experiments.md)):
- On average the interview asks **7.1 of 16 questions**.
- It gets the same type as the full questionnaire plus the hearing test **77%** of the time (cross-validation), against 76% if every question is asked.
- On **140 people no model ever saw**, it scored **79%** after 7.1 questions, and **AUC 0.86** for measured hearing loss.

## Run the app

The app is plain HTML and JavaScript, with nothing to install, and it works offline (fonts are bundled). It needs a local web server because it loads its model files:

```
npm run serve          # or: python -m http.server 8000 --directory app
```

Open <http://localhost:8000>. The hearing test needs headphones (wired works best). Answers are saved only in your browser.

## Put it online (Vercel)

`vercel.json` and `.vercelignore` publish only the `app/` folder as a static site, with no build step. The Python environment, raw data and analysis never leave the computer.

```
vercel deploy          # a preview URL
vercel deploy --prod   # the production URL
```

On this PC, run `vercel` from PowerShell. In Git Bash the npm shim picks up a broken global `node` package.

## Reproduce the analysis

```
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt      # macOS/Linux: .venv/bin/pip
.venv\Scripts\python scripts\download_nhanes.py    # NHANES files -> data/raw/nhanes (git-ignored)
.venv\Scripts\python analysis\train_triage.py      # Experiment 1 -> results/exp1_triage, app/models/triage.json
.venv\Scripts\python analysis\tinnitus_types.py    # Experiment 2 -> results/exp2_types, app/models/types.json (about 2 min)
.venv\Scripts\python analysis\audiogram_prior.py   # hearing-test prior -> app/models/audiogram_prior.json
node analysis\simulate_hearing_test.mjs            # hearing-test validation (about 3 minutes)
.venv\Scripts\python analysis\plot_hearing_test_sim.py
npm test                                           # unit tests, including JavaScript-vs-Python checks
```

Run `train_triage.py` before `tinnitus_types.py`: the second one uses the hearing-loss model the first exports.

## Docs

- [docs/experiments.md](docs/experiments.md): questions, methods and results for every experiment
- [docs/dataset-selection.md](docs/dataset-selection.md): why NHANES, and the other datasets considered
- [docs/fair-guide.md](docs/fair-guide.md): schedule, board layout, demo script, judge questions, rules checklist

## Project layout

```
app/            the web app (index.html, css/, fonts/, js/, models/)
  js/lib/       pure logic, unit-tested in Node: types, interview, clinical rules, language rules, red flags,
                hearing-loss model, audiometry, pitch match
  js/pages/     home, interview, measure, clinician summary, types, how it works
analysis/       Python and Node scripts for the experiments
results/        figures and numbers for the board
scripts/        data download
tests/          JavaScript unit tests and fixtures exported by the analysis
archive/        the earlier wristband and sound-therapy work (out of scope since 2026-11-29)
```

## Safety and ethics

- Warning signs are handled by fixed rules from the NICE guideline, not by AI. Anything about self-harm gets crisis contacts straight away.
- The app says how sure it is, and its confidence was checked against real outcomes.
- Typed answers are understood on the device. Nothing is uploaded.
- No other people were tested. Under ISEF rules that would need ethics (IRB) approval first.
- The replay demo uses public, de-identified NHANES records, with no IDs.
