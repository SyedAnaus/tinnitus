# NOVA-T

A science fair project on machine learning for tinnitus.

**Research question:** can a reduced set of readily obtainable baseline patient characteristics predict individual tinnitus treatment response comparably to a model that uses the full set of clinical baseline information?

The aim isn't the most accurate model possible. It is to test whether most of the predictive information already sits in a few things any patient can tell you. If so, future personalised tinnitus prediction may not always need specialised clinical tests.

**This is a prototype for education and demonstration. It is not a medical device and does not diagnose, predict or recommend treatment for any real patient.**

## Results in brief

Details are in [docs/experiments.md](docs/experiments.md).

**102 real patients who had 7 days of sound-masking therapy** (Cai et al. 2017, open data). Each model's predictions were made for patients it never trained on, using 5-fold cross-validation repeated 100 times.

| Model | What it gets | AUC (95% interval) |
|---|---|---|
| **Reduced** | 4 characteristics: age, which ear, how long, THI questionnaire score | **0.69** (0.58-0.79) |
| Full | 23 characteristics: the same 4 + audiogram, hearing thresholds, tinnitus pitch and loudness matching | 0.68 (0.57-0.78) |
| Clinical tests only | the 19 clinical measurements | 0.53 (0.42-0.65) |

- **Full minus reduced: -0.01 (95% interval -0.09 to +0.07).** The pre-set test (upper bound below +0.05) was not met. The reduced model was just as accurate in this data, but 102 patients can't prove it.
- **Confidence.** The reduced model gives a verdict only when 9 in 10 of its 200 bootstrap versions agree. It gave a verdict for 47% of patients and was right 71% of the time. The full model gave a verdict for 36% (73% right).
- **The interview.** It collects the 4 characteristics (28 questions including the THI). Tested on 123 real patients' answers, it needed **9.4 questions** on average and reached the same verdict as asking everything **94%** of the time.

## The app

| Page | What it shows |
|---|---|
| **Dashboard** | The research question, the answer so far, the evidence, and a way into the demo |
| **Interview** | A chat that asks the most useful question each time, with a live prediction, range and confidence. It stops when more answers wouldn't change the verdict. You can also replay a real patient and see what really happened |
| **Patients** | All 102 study patients: what each model predicted (without having trained on them) and the real outcome |
| **Method** | The method in numbered steps, the results, the checks and the limitations |
| **Clinician summary** | A printable page for the end of an interview |

The app is plain HTML and JavaScript with nothing to install, and it works offline (fonts are bundled). It needs a local web server because it loads its model files:

```
npm run serve          # or: python -m http.server 8000 --directory app
```

Open <http://localhost:8000>. Answers are saved only in your browser.

## Put it online (Vercel)

`vercel.json` and `.vercelignore` publish only the `app/` folder as a static site. The data and analysis never leave the computer. Pushing to `main` deploys production; other branches get preview deployments. On this PC, run `vercel` from PowerShell (in Git Bash the npm shim picks up a broken global `node` package).

## Reproduce the analysis

```
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt     # macOS/Linux: .venv/bin/pip
.venv\Scripts\python scripts\download_data.py     # both datasets -> data/raw (git-ignored), checksums verified
.venv\Scripts\python analysis\treatment_response.py   # Experiment 1 -> results/exp1_response, app/models/response.json (about 3 min)
.venv\Scripts\python analysis\thi_items.py            # Experiment 2A -> app/models/thi.json
node analysis\simulate_interview.mjs                  # Experiment 2B -> results/exp2_interview, app/models/interview.json
npm test                                              # unit tests, including JavaScript-vs-Python checks
```

## Docs

- [docs/experiments.md](docs/experiments.md): questions, methods and results
- [docs/dataset-selection.md](docs/dataset-selection.md): why these datasets, cleaning decisions, what else was considered
- [docs/fair-guide.md](docs/fair-guide.md): the method in five steps, board layout, demo script, judge questions, rules checklist

## Project layout

```
app/            the web app (index.html, css/, fonts/, js/, models/)
  js/lib/       pure logic, unit-tested in Node: the model (response.js), the THI (thi.js), the interview engine
                (intake.js), language rules (nlu.js), red flags (redflags.js), maths helpers (stats.js)
  js/pages/     dashboard, interview, patients, method, clinician summary
analysis/       Python and Node scripts for the experiments
results/        figures and numbers for the board
scripts/        data download
tests/          JavaScript unit tests and fixtures exported by the analysis
archive/        earlier phases: the NHANES tinnitus-types interview, and the wristband and sound-therapy work
```

## Safety and ethics

- Both datasets are public, anonymous and openly licensed (CC0 and CC BY 4.0). No other people were tested; under ISEF rules that would need IRB approval first.
- The interview starts with a safety check using fixed rules from the NICE guideline NG155, not AI. Anything about self-harm gets crisis contacts straight away.
- Every prediction shows its range and says "can't tell" when the model versions disagree.
- Typed answers are understood on the device. Nothing is uploaded, and no AI service is called.
