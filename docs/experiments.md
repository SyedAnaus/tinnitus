# Experiments

The project question: **tinnitus is subjective and differs from person to person. Can machine learning help an audiologist know, before the appointment, which kind of tinnitus a patient probably has, how sure that is, and what to check?**

| # | Question | Kind of evidence | Status |
|---|---|---|---|
| 1 | Can a short questionnaire predict **measured** hearing loss, with honest confidence levels? | Real data: 9,127 NHANES adults | Done |
| 2 | Are there distinct **types** of tinnitus in real data, and can an **adaptive interview** identify a person's type with fewer questions? | Real data: 1,264 NHANES adults with tinnitus, plus 140 held out | Done |
| — | Does the Bayesian hearing test need fewer beeps than the clinical method? | Simulation with 300 real NHANES audiograms | Done |

Every number below comes from the scripts in `analysis/`. The random seeds are fixed, so re-running them gives the same results.

**The holdout.** Before anything was trained, 10% of the adults with tinnitus and a complete audiogram (140 people) were set aside (`nhanes.holdout_seqns`, seed 2026). No model in this project trained on them. They are used once, for the final test in Experiment 2, and by the app's "Replay a real case" demo.

The wristband and relief experiments from the earlier version of the project are in `archive/` (see [archive/README.md](../archive/README.md)).

---

## Experiment 1 — Predicting measured hearing loss from a questionnaire

**Question.** Tinnitus has no objective test, but hearing loss does, and people with tinnitus often have hearing loss without knowing it. Can 16 questions predict the result of a professional hearing test?

**Hypothesis.** A model using the full questionnaire will predict measured hearing loss better than age and sex alone (higher AUC), and its probabilities will be well calibrated.

**Data.** NHANES 2011-2012, 2015-2016 and 2017-March 2020 (CDC): 9,127 adults aged 20-80, with hearing measured by trained examiners in a sound booth. 1,331 reported tinnitus. The holdout is excluded. See [dataset-selection.md](dataset-selection.md).

**What was predicted.**
- *Hearing loss:* better-ear average at 0.5/1/2/4 kHz ≥ 20 dB HL (WHO 2021). Prevalence 22.4%.
- *High-frequency hearing loss:* worse-ear average at 3/4/6 kHz ≥ 25 dB HL. Prevalence 42.2%.

**Method.** Three models, each scored with 5-fold cross-validation, so every prediction is for a person the model did not train on:
1. Baseline: logistic regression on age and sex.
2. Questionnaire model: logistic regression on all 16 answers. The app uses this one.
3. Gradient-boosted trees on all 16 answers, as a more complex comparison.

The 95% confidence intervals come from 1,000 bootstrap resamples. Calibration is measured by the slope of outcome vs. predicted log-odds, where 1.00 is perfect.

**Results.**

| Model | Hearing loss AUC | …with tinnitus | High-frequency loss AUC | …with tinnitus |
|---|---|---|---|---|
| Age + sex only | 0.875 (0.867-0.883) | 0.834 | 0.873 (0.866-0.880) | 0.875 |
| **Questionnaire (app)** | **0.901 (0.894-0.908)** | **0.870** | **0.890 (0.883-0.897)** | **0.891** |
| Gradient-boosted trees | 0.895 (0.888-0.902) | 0.858 | 0.886 (0.878-0.893) | 0.883 |

Calibration slope for the app model: 0.98 for both targets. Gradient boosting was overconfident (0.87 and 0.89).

What each confidence level means (hearing loss, out-of-fold predictions):

| App says | Probability range | People | Actually had hearing loss |
|---|---|---|---|
| Unlikely | 0-15% | 5,475 | 4.3% |
| Possible | 15-40% | 1,630 | 25.9% |
| Likely | 40-70% | 1,067 | 52.3% |
| Very likely | 70-100% | 955 | 86.5% |

Flagging everyone at "Possible" or above catches 88.4% of people with hearing loss (sensitivity), clears 73.9% of people without it (specificity), and flags 40% of everyone.

Figures: `results/exp1_triage/roc.png`, `calibration.png`, `confidence_levels.png`, `odds_ratios.png`.

**Conclusion.** The hypothesis is supported. The questionnaire adds real information beyond age, and the gain is largest for people with tinnitus (0.83 → 0.87). The simple model matched the complex one and was better calibrated, so the app uses the model that can explain itself.

**How the app uses it now.** In the interview, not every question gets asked. Unanswered questions are filled in using Experiment 2's type model, and the average of the logistic function over those possible answers is worked out exactly enough with the probit approximation (`types.lossProbability`, matched to Python within 10⁻⁹ by the tests).

Reproduce: `python analysis/train_triage.py`

---

## Experiment 2 — Types of tinnitus and the adaptive interview

### Part A: are there types?

**Question.** Tinnitus is described as heterogeneous. Do people with tinnitus fall into distinct groups when you look at their answers *and* their measured hearing together?

**Data.** 1,264 NHANES adults (20+) who had tinnitus in the past year and a complete audiogram (7 frequencies, both ears); 140 more are the holdout.

**What the model sees (20 indicators).**
- About the person: age band (20-39, 40-59, 60-69, 70+), sex.
- The 14 survey questions the app can ask: self-rated hearing, hearing across a quiet room, trouble in noise, frustration, 3+ ear infections, tinnitus duration, how often, only after loud sounds, bother at bedtime (AUQ270, new in this version), how big a problem, firearm rounds, years of loud work, shouting-loud work (a follow-up), loud leisure noise.
- Measured hearing, which the interview never sees:
  - speech-pitch loss grade: better-ear 0.5-4 kHz average below 20, 20-34, or 35+ dB HL (WHO 2021 grades);
  - high-pitch grade: worse-ear 3-6 kHz average below 25, 25-44, or 45+ dB HL;
  - a noise notch (Coles, Lutman & Buffin 2000);
  - ears differing by 15+ dB.

**Method.** Latent class analysis (LCA): each person belongs to one hidden type, and within a type the indicators are independent. Fitted by expectation-maximisation with add-one smoothing, from 40 random starts for each number of types (1-8). Missing answers are skipped, not guessed. The number of types was chosen by BIC. Types were sorted by measured hearing loss, and names were attached afterwards, each guarded by a check in the code that the name still fits.

**Results.**

| Types | BIC | Best fit found by |
|---|---|---|
| 4 | 47,146.5 | 35% of starts |
| 5 | 47,063.7 | 50% |
| **6** | **47,062.8** | 25% |
| 7 | 47,154.5 | 18% |

| Type | Share | Average age | In brief |
|---|---|---|---|
| T1 Occasional, healthy hearing | 24% | 40 | Normal audiogram, tinnitus comes and goes, rarely a big problem |
| T2 Hearing struggles, normal audiogram | 17% | 43 | Normal audiogram but 69% report hearing trouble; more often bothersome; disturbs sleep |
| T3 Age-related, unnoticed loss | 16% | 64 | 90% women; 45% have measured loss but only 28% report hearing trouble |
| T4 Noise-exposed, coping well | 16% | 57 | 99% men, loud work and shooting, high-pitch loss, seldom a big problem |
| T5 Hearing loss, often uneven | 12% | 63 | 83% women, clear loss they notice, 29% have ears differing by 15+ dB |
| T6 Noise-damaged, high impact | 15% | 61 | 98% men, heavy noise, marked high-pitch loss, 66% say it's a moderate or big problem |

- Separation: entropy R² 0.85.
- Stability: refitted on 20 bootstrap samples, the groups matched the main solution with an adjusted Rand index of 0.68 on average (range 0.43-0.82).

Figures: `results/exp2_types/model_selection.png`, `type_audiograms.png`, `type_traits.png`.

**Conclusion.** Yes: there are clinically sensible types, and two are especially useful for an audiologist.
- *T2* matches research on tinnitus with a normal audiogram ("hidden" hearing difficulty).
- *T3* is hearing loss the person hasn't noticed.

But BIC barely preferred 6 types over 5 (a difference under 1 point), and stability is moderate. The types are tendencies with fuzzy edges, not hard categories. A clinic study using the same method on 2,838 patients' audiograms found 8 hearing-pattern types (Langguth et al. 2017).

### Part B: can an adaptive interview find the type with fewer questions?

**Question.** If the app chooses each next question by expected information gain about the type, does it reach a reliable answer sooner than a fixed questionnaire?

**Hypotheses.**
1. Adaptive questioning reaches a given accuracy with fewer questions than the standard order and random order.
2. A stopping rule can cut the interview roughly in half without losing accuracy.
3. The app's stated confidence is honest (calibrated).

**Method.** 5-fold cross-validation on the 1,264 people: the type model is refitted without each fifth, and each left-out person is "interviewed" by the computer using their real survey answers. Every strategy asks age and sex first. Then:
- **adaptive:** the question with the highest expected information gain (the app);
- **best fixed order:** one order for everyone, chosen greedily from the training folds;
- **standard order:** the NHANES questionnaire order;
- **random order.**

"Right" means the interview's top type matches the type the model gives the person when it also sees their measured audiogram. Hearing loss is scored by AUC against their real hearing test. The stopping rule (stop when 90% sure, or when no question would add 0.05 bits) was chosen on these folds and then tested once on the holdout.

**Results.**

| Strategy | After 6 questions | After 9 questions | Questions to reach 95% of the full-questionnaire accuracy |
|---|---|---|---|
| **Adaptive (app)** | **72.9%** | **77.1%** | **5** |
| Best fixed order | 70.6% | 77.1% | 8 |
| Standard order | 72.8% | 74.5% | 6 |
| Random order | 61.4% | 67.2% | 12 |
| *All 16 questions* | | | *76.3%* |

With the stopping rule:
- Interviews averaged **7.1 questions** (range 3-12, out of 16).
- Agreement was **77.2%**, no worse than asking everything (76.3%).
- Hearing-loss AUC was **0.861**, against 0.858 for every question.

Is the confidence honest? Each row is people grouped by how sure the app was when it stopped:

| App's confidence | People | Average confidence | Actually right |
|---|---|---|---|
| under 50% | 87 | 44% | 44% |
| 50-70% | 253 | 60% | 55% |
| 70-85% | 257 | 78% | 82% |
| 85-95% | 554 | 91% | 87% |
| 95%+ | 113 | 96% | 93% |

Figures: `results/exp2_types/adaptive_vs_fixed.png` and `confidence_and_length.png`.

**Conclusion.**
- Hypotheses 1 and 2 are supported. Adaptive questioning got there first, and the stopping rule asked fewer than half the questions with no loss of accuracy.
- Hypothesis 3 is mostly supported: the confidence tracks accuracy closely, though it is a few points too sure above 85%.
- Two honest surprises:
  - The well-designed NHANES order was nearly as good early on, and the best fixed order caught up by 9 questions. Much of the gain comes from *knowing when to stop* for each person.
  - More questions didn't always help: agreement peaked around 10 questions and dipped slightly after. This is a sign that the "independent within a type" assumption isn't exactly true.

### Part C: the final test

On the 140 holdout people, with the final model and the app's hearing-loss model:
- **78.6% agreement** (95% CI 71.1-84.6%) after **7.1 questions** on average.
- **Hearing-loss AUC 0.857** at the stop, and 0.857 with every question.

These match the cross-validation, so the results weren't tuned to the folds.

**Limitations.**
- The answers and tinnitus are self-reported, and the types describe patterns that occur together, not causes.
- NHANES is a US sample from one point in time, and survey weights weren't used.
- NHANES has no questions on pulsing, one-sided, jaw-related or dizzy tinnitus, so the app handles those with rules (below), not data.
- Even with every question, the questionnaire matches the hearing-test type only about 3 times in 4, which is why the app offers a hearing test.

Reproduce: `python analysis/train_triage.py`, then `python analysis/tinnitus_types.py` (about 2 minutes). `npm test` checks that the app's JavaScript gives the same probabilities, information gains, hearing-loss estimates and question order as Python.

---

## Validation — Bayesian hearing test vs. the clinical method (simulation)

**Question.** Does choosing each beep by expected information gain need fewer beeps than the standard clinical method (modified Hughson-Westlake), with similar accuracy?

**Method.**
- 300 virtual listeners, each with a real NHANES audiogram plus a random offset of up to ±2.5 dB, so true thresholds don't sit on the clinic's 5 dB grid.
- Each listener responds randomly according to a psychometric function.
- Two scenarios:
  - *as modelled*: listeners behave as the app assumes.
  - *messier*: shallower psychometric function, 6% false alarms and 6% misses.

**Results.**

| | Beeps (7 pitches) | Average error | Within 5 dB | Bias | 95% range contains truth |
|---|---|---|---|---|---|
| Bayesian, as modelled | **36.4** | **2.3 dB** | 90.1% | −0.05 dB | 95.9% |
| Clinical, as modelled | 77.0 | 3.3 dB | 78.0% | +2.6 dB | — |
| Bayesian, messier | **38.6** | **3.5 dB** | 76.0% | +0.03 dB | 84.0% |
| Clinical, messier | 89.4 | 4.0 dB | 68.8% | +2.0 dB | — |

**Conclusion.** About half the beeps, with smaller errors. In the app, the result goes straight into the type model (its measured hearing pattern replaces the estimate). Limitation: uncalibrated headphones add error that the simulation doesn't include.

Reproduce: `python analysis/audiogram_prior.py`, then `node analysis/simulate_hearing_test.mjs`, then `python analysis/plot_hearing_test_sim.py`

---

## Rules, not machine learning

Some things shouldn't be learned from data:
- safety decisions;
- features NHANES never asked about.

These follow published rules, implemented in `app/js/lib/redflags.js` and `app/js/lib/clinical.js` and unit-tested.
- **NICE guideline NG155 (2020).**
  - Referral urgency: immediate (1.2.1-1.2.2), within 24 hours (1.2.3), within 2 weeks (1.2.5), refer (1.2.6) and consider referral (1.2.7).
  - Imaging (1.4.6-1.4.9).
  - Tympanometry (1.4.2) and measuring impact (1.3.1, 1.3.5).
  - Hearing aids only when there is hearing loss (1.5.1-1.5.3), stepped psychological therapy (1.5.4), and no betahistine (1.5.5).
  - NICE also advises against routine pitch and loudness matching (1.4.5), so the app labels its pitch match as a research measure.
- **Michiels et al. 2018 (Trends in Hearing).** The international consensus features of somatosensory tinnitus.
  - The app lists which features are present.
  - It says "strongly suggests" only when two or more are present, because the panel warned that jaw and neck modulation alone can lead to over-diagnosis.
- **Lopez-Escamez et al. 2015 (Bárány Society).** Probable Ménière's disease needs two or more spells of vertigo lasting 20 minutes to 24 hours, plus fluctuating ear symptoms.

Free-text answers are read on the device by keyword rules with negation handling (`app/js/lib/nlu.js`). Nothing is sent anywhere, and the app shows the person everything it understood.

---

## What is real data, what is simulation, what isn't done

- **Real data:** Experiments 1 and 2, including the untouched holdout.
- **Simulation:** the hearing-test comparison. It shows that the algorithm works under stated assumptions, not on real headphones.
- **Not done, and shouldn't be without ethics approval:** testing the app on patients. The next step would be a study where audiologists see the profile before an appointment, and their own assessment is compared with it.
