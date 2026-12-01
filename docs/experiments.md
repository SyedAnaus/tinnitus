# Experiments

**Research question.** Can a reduced set of readily obtainable baseline patient characteristics predict individual tinnitus treatment response comparably to a model that uses the full set of clinical baseline information?

The aim is not to build the most accurate model possible. It is to test whether most of the predictive information is already in a few things any patient can tell you. If it is, future personalised tinnitus prediction may not always need specialised clinical tests.

| # | Question | Data | Status |
|---|---|---|---|
| 1 | Does a model given 4 readily obtainable characteristics predict response to sound therapy as well as one given all 23? How sure can each prediction be? | 102 real patients with a treatment outcome (Cai et al. 2017) | Done |
| 2 | Can a chat interview collect those characteristics with fewer questions and reach the same verdict? | 123 real patients' item-by-item THI answers (Cheon 2024) | Done |

Every number below comes from the scripts in `analysis/`. The random seeds are fixed, so re-running them gives the same results. The earlier NHANES "tinnitus types" phase of the project is in `archive/nhanes-types/` (see [archive/README.md](../archive/README.md)).

---

## Experiment 1: reduced vs full information

### Hypothesis

The reduced model's AUC will be within **0.05** of the full model's.

This margin was fixed before the comparison was run. The reduced model counts as "comparable" if the upper end of the 95% interval for the full model's advantage (AUC full minus AUC reduced) is below +0.05.

### Data

Cai et al. 2017 (*BMJ Open* 7:e018050) published anonymous records of 102 patients at Sun Yat-sen Memorial Hospital, China (Dryad, doi:10.5061/dryad.6c1s4, licence CC0). See [dataset-selection.md](dataset-selection.md).

Who was included:
- tinnitus for more than 2 weeks;
- mild to severe sensorineural hearing loss;
- no conductive hearing loss, middle-ear surgery, head trauma or vascular pulsatile tinnitus.

What was measured before treatment:
- the Tinnitus Handicap Inventory (THI): 25 questions, scored 0-100;
- a pure-tone audiogram in both ears, from 125 to 8000 Hz;
- the audiogram's shape;
- tinnitus pitch and loudness matching.

The treatment was 7 days of sound masking: narrow-band noise through headphones, 4-6 times a day for 20-30 minutes.

**Outcome.** A patient "responded" if their THI improved by 7 or more points (the study's definition). 51 of 102 responded.

**Cleaning decisions**, made before any model was fitted:
- `VASpre`, a 1-10 rating, is not used. The paper never defines it, and it correlates 0.96 with the THI, so it adds no new information.
- Sex is only in the file as a summary table, not per patient, so no model can use it.
- The SPSS file also holds summary tables from the paper's chi-squared tests. These were ignored.
- Five patients have exactly the same tinnitus-ear audiogram, which looks like a copying error. They were kept, and a sensitivity analysis leaves them out.

### The two models

| | Characteristics | What they need |
|---|---|---|
| **Reduced** | 4: age, which ear, how long they have had tinnitus (under 1 month, 1-3 months, over 3 months), THI score | A conversation or a form. No equipment |
| **Full** | 23: the same 4, plus audiogram shape, hearing threshold of the tinnitus ear, tinnitus pitch match, loudness match, match type (tone or noise), and the thresholds at 7 frequencies in both ears (14) | A sound booth, an audiometer and a trained tester |
| *Clinical only* | 19: the full model without the 4 readily obtainable characteristics | (a reference point) |

**Algorithm.** Both models use the same algorithm, so the only difference is the information.
- It is logistic regression with an L2 penalty. The inputs are standardised, and options are one-hot coded against the most common one.
- The penalty strength was chosen from 16 values (10⁻³ to 10²) by an inner 5-fold cross-validation on the training patients only.
- Logistic regression was chosen because every coefficient can be read and explained.

### Fair test

- **Cross-validation.** The test was 5-fold cross-validation repeated 100 times with different random splits. Every prediction is for a patient the model did not train on.
- **Paired comparison.** Both models always got the same splits, so the comparison is paired.
- **Reported numbers.** Each patient's 100 out-of-fold predictions were averaged. The reported AUC is for these averages.
- **Confidence intervals.** The 95% intervals come from 2,000 bootstrap resamples of the patients, paired for the difference.

### Results

| Model | AUC (95% interval) | Accuracy at 50% | Calibration slope |
|---|---|---|---|
| **Reduced (4)** | **0.69 (0.58-0.79)** | 64% | 0.99 |
| Full (23) | 0.68 (0.57-0.78) | 63% | 0.94 |
| Clinical only (19) | 0.53 (0.42-0.65) | 51% | -0.12 |

- **AUC(full) - AUC(reduced) = -0.01, 95% interval -0.09 to +0.07.** The upper end is above the pre-set +0.05, so the formal test is **inconclusive**: the reduced model was just as accurate in this data, but 102 patients are too few to rule out a small full-model advantage.
- The reduced model scored higher in **73 of the 100** repeated cross-validations.
- The two models made the same call (same side of 50%) for 75% of patients. Their predictions correlated 0.74.
- The clinical measurements on their own predicted response little better than a coin flip (0.53, interval includes 0.5).
- Both models' probabilities were honest. Patients given 70% responded about 70% of the time, and the calibration slopes were 0.99 and 0.94.

**Where the information is** (secondary models, each with a reason given in advance):

| Model | Characteristics | AUC (95% interval) |
|---|---|---|
| THI alone | 1 | 0.70 (0.60-0.80) |
| Age + THI | 2 | 0.74 (0.64-0.83) |
| Reduced | 4 | 0.69 (0.58-0.79) |
| Age + audiogram shape + THI (the variables Cai et al. found significant)\* | 3 | 0.76 (0.66-0.86) |
| Full without the 14 single-frequency thresholds | 9 | 0.71 (0.61-0.81) |
| Full | 23 | 0.68 (0.57-0.78) |

\*These three variables were chosen by the original authors using these same 102 patients, so 0.76 is probably optimistic. It does suggest one clinical measure, the audiogram's shape, may add something. That would need testing on new patients.

**Robustness checks:**

| Check | Reduced | Full | Full - reduced |
|---|---|---|---|
| Main analysis | 0.69 | 0.68 | -0.01 (-0.09 to +0.07) |
| Without the 5 copied audiograms (n = 97) | 0.66 | 0.64 | -0.01 (-0.11 to +0.08) |
| Full model without the 14 single-frequency thresholds | 0.69 | 0.71 | +0.03 |
| Random forests instead of logistic regression | 0.70 | 0.62 | -0.08 (-0.16 to 0.00) |

**Learning curve** (AUC when trained on fewer patients):

| Training patients | 25 | 40 | 55 | 70 | 81 |
|---|---|---|---|---|---|
| Reduced | 0.63 | 0.64 | 0.66 | 0.68 | 0.68 |
| Full | 0.56 | 0.59 | 0.63 | 0.65 | 0.67 |

The full model does worse with few patients, because it has more to learn from the same data. It is still catching up at 81, so with many more patients it might pull ahead.

**What moves the reduced model.** Odds ratios from the final, penalised model, with 95% bootstrap intervals:
- THI: **1.42 per 10 points higher** (1.19-1.70).
- Age: **0.75 per 10 years older** (0.58-0.93).
- Which ear and how long had little effect, and their intervals include 1.

### Confidence: knowing when not to answer

**How it works.**
- Each prediction comes from 200 versions of the model, each trained on a bootstrap resample of the patients.
- A verdict ("likely" or "unlikely to benefit") is given only when at least 90% of the versions are on the same side of 50%. Otherwise the answer is "can't tell".
- This rule was checked on patients the models never trained on: 20 cross-validation runs, with 100 bootstrap models inside each training fold.

| | Patients given a verdict | Verdicts right | "Can't tell" patients right at 50% |
|---|---|---|---|
| **Reduced** | **47%** | **71%** | 59% |
| Full | 36% | 73% | 57% |

The reduced model gave a confident verdict for more patients with about the same accuracy. The "can't tell" patients really were close to a coin flip, so the confidence signal means something.

### Compared with rules of thumb

None of these rules was fitted to the data.

| Rule | Right | Responders found | Non-responders cleared |
|---|---|---|---|
| THI above 50 (Koizumi et al.) | 65% | 59% | 71% |
| THI 38 or more (moderate handicap or worse) | 71% | 82% | 59% |
| Younger than 45 | 63% | 65% | 61% |
| Reduced model, cut at 50% | 64% | 65% | 64% |

A single THI cut-off was right as often as the model. That supports the main finding: the information is in the questionnaire, not in the clinical tests. What the model adds is:
- a probability for each person;
- a range;
- knowing when it can't tell.

### Conclusion

Four characteristics a patient can tell you predicted response to sound therapy as well as 23 characteristics including a full hearing test. The clinical tests added little on their own. The hypothesis is **supported in this data but not proven**: the 95% interval for the difference (-0.09 to +0.07) is too wide to rule out a full-model advantage of up to 0.07. A larger study would settle it.

### Limitations

- 102 patients from one hospital in China, most with tinnitus for under a month. Results may not hold for long-standing tinnitus or in other countries.
- One treatment (7 days of sound masking) and one outcome (a 7-point THI change). Other treatments (hearing aids, CBT) may depend on different things.
- The groups are exactly 51 and 51 and exactly balanced by ear. That suggests the patients were selected, so the 50% response rate may not be the real-world rate.
- Patients with higher THI scores have more room to improve by 7 points, so part of the THI's predictive power is built into the outcome.
- No new patients or audiologists were tested. That would need ethics (IRB) approval.

Figures: `results/exp1_response/auc_comparison.png`, `roc.png`, `calibration.png`, `agreement.png`, `learning_curve.png`, `confidence.png`, `odds_ratios.png`.

Reproduce: `python analysis/treatment_response.py` (about 3 minutes).

---

## Experiment 2: the adaptive interview

The app's chat collects the reduced model's 4 characteristics. The THI alone is 25 questions, so 28 questions in all. Can it ask fewer and still reach the same verdict?

### Part A: the THI question order

**Data.** Cheon 2024 (Zenodo, doi:10.5281/zenodo.11634886, CC BY 4.0): 123 patients at Korean medicine clinics who answered all 25 THI questions. There is no treatment outcome.

**Method.**
- **The model.** The 25 answers (0 / 2 / 4) were modelled as a multivariate normal distribution, with Ledoit-Wolf shrinkage of the covariance. Given some answers, the unanswered total then has a normal distribution worked out exactly (Gaussian conditioning).
- **The order.** In this model the best order is the same for everyone. It was found greedily: each next item is the one that most reduces the uncertainty about the total.
- **The check.** Everything was checked with 5-fold cross-validation: learned on 4/5 of the patients, tested on the rest.
- **Honest ranges.** The model's own ranges were too narrow for new people, because picking the most informative items flatters them. Each spread was widened by the factor that made the 80% range hold the true total 80% of the time.
- **Rescaling.** The Korean patients scored lower (mean THI 34) than the hospital patients (46), so the means and spread are rescaled to the hospital patients.

**Results.**
- **Learned order:** 21, 18, 11, 3, 22, 2, 24, 7, 10, 8, 14, 13, 19, 17, 9, 16, 25, 1, 5, 23, 20, 4, 6, 12, 15.
- The first two items are "Because of your tinnitus, do you feel depressed?" and "Do you find it difficult to focus your attention away from your tinnitus?".

| THI questions answered | 0 | 1 | 2 | 3 | 5 | 8 | 12 | 16 | 20 |
|---|---|---|---|---|---|---|---|---|---|
| Average error, learned order (points) | 20.4 | 12.9 | 9.3 | 7.4 | 6.3 | 5.7 | 4.2 | 2.7 | 1.6 |
| Average error, printed order | 20.4 | 12.9 | 12.0 | 9.5 | 8.2 | 6.8 | 5.1 | 3.9 | 2.6 |
| 80% range held the true total (learned, after widening) | 79% | 81% | 80% | 84% | 78% | 78% | 78% | 80% | 78% |

Before widening, the 80% ranges held the truth only 59-64% of the time after 8-16 answers.

### Part B: does the interview reach the same verdict with fewer questions?

**Method.**
- **The real answers.** The app's own JavaScript interview engine was run on each of the 123 patients, using their real age, ear, duration and THI answers. Their THI model was learned without their fold.
- **The model.** The treatment model is the app's, trained on the 102 hospital patients. None of them are in this dataset.
- **Choosing questions.** Before each question, the engine works out, for every question it could ask, how likely the answer is to settle the final verdict. It asks the best one, and age always comes first.
- **Answers not given yet.** These are filled in with what the study's patients looked like.
- **Stopping rule.** The interview stops when it is 95% sure the remaining questions wouldn't change the verdict.
- **Minimum THI answers.** A rule fixed in advance for robustness: the THI is never estimated from fewer than 5 of its answers, unless the THI couldn't change the verdict anyway.
- **Reference.** The reference verdict is the one with all 28 answers.

| Strategy | Questions (of 28) | Median | Same verdict as asking everything |
|---|---|---|---|
| **Adaptive (the app)** | **9.4** | 7 | **94.3%** (95% interval 89-97%) |
| Fixed order (age, duration, ear, THI 1-25), same stopping rule | 12.2 | 8 | 95.9% (91-98%) |
| Adaptive without the 5-answer minimum (check) | 7.2 | 5 | 93.5% (88-97%) |

These patients were older and had tinnitus for longer than the hospital patients. With every question, their verdicts were:
- 6 likely;
- 40 can't tell;
- 77 unlikely.

So this tests whether stopping early changes the answer, not whether the answer is right (Experiment 1 tested that).

**Conclusion.** The adaptive interview needed a third of the questions (9.4 of 28) and gave the same verdict 94% of the time. That is close to the 95% its stopping rule aims for. It needed 23% fewer questions than a fixed order, with a similar match rate (the difference is 2 patients).

Figures: shown on the app's Method page. Numbers: `results/exp2_interview/summary.json`, `thi_prediction.json`, `interviews.csv`.

Reproduce: `python analysis/thi_items.py`, then `node analysis/simulate_interview.mjs` (about a minute).

---

## Safety rules (not machine learning)

These use the same rules as before:
- **Red flags.** The interview starts with a safety check of red flags from NICE guideline NG155 (2020), as fixed rules.
- **Crisis messages.** Anything about self-harm in typed text gets crisis contacts straight away.
- **Distress.** If the patient answers yes to THI items 5 or 23 (feeling desperate, or unable to cope), the app suggests talking to their doctor about the distress (NICE 1.5.4).

Free text is read on the device by keyword rules (`app/js/lib/nlu.js`). A description fills in age, ear, duration and a stated THI total, but never single THI questions. People mention the symptoms they have and not the ones they don't, so guessing questionnaire answers from a story would push the score up.

## What is real data, what is simulation

- **Real data:** both experiments. Experiment 2 runs the app's engine on real patients' answers. It is a simulation only in the sense that no one typed into the app.
- **Not done, and shouldn't be without ethics approval:** testing the app on new patients, or comparing it with audiologists' own predictions.
