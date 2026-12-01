# Dataset selection (Phase 1)

_Last checked: 2026-11-28_

## Decision

Use the **NHANES hearing data** from the US CDC (National Health and Nutrition Examination Survey), cycles **2011–2012, 2015–2016 and 2017–March 2020**.

It is the only fully open dataset found where the standard tinnitus questions are paired with **measured** hearing tests at large scale. The alternatives are either small (around 100 people or fewer), locked behind applications, or have data-protection problems.

## Why NHANES is the most accurate open option

- **Objective measurements, not just self-report.** Each participant had pure-tone audiometry (0.5, 1, 2, 3, 4, 6 and 8 kHz, both ears) done by trained examiners in a sound-isolated booth, plus otoscopy and tympanometry.
- **Representative sample.** NHANES is a national probability sample, so it is not biased toward people who sought help at a clinic.
- **Poolable across cycles.** The six tinnitus questions (AUQ191–AUQ280) and their answer codes are the same in all three cycles. The only wording difference is an interviewer prompt ("Would you say...") on AUQ280.
- **Open and documented.** Public-domain government data with full codebooks and no sign-up. The CDC's data-use terms forbid trying to identify participants.
- **Accepted by researchers.** NHANES has been used for peer-reviewed tinnitus studies (e.g. Shargorodsky, Curhan & Farwell, 2010, _American Journal of Medicine_).

## Verified sample sizes

Counted from the downloaded files: people who answered the tinnitus question **and** have a complete audiogram (all 7 frequencies, both ears). Counts are unweighted.

| Cycle | Ages | People | Tinnitus | Bothersome tinnitus\* |
|---|---|---:|---:|---:|
| 2011–2012 | 20–69 | 3,815 | 581 (15.2%) | 175 |
| 2015–2016 | 20–69 | 4,262 | 616 (14.5%) | 219 |
| 2017–Mar 2020 | 70+ | 945 | 207 (21.9%) | 76 |
| 2017–Mar 2020 | 16–19 | 833 | 82 (9.8%) | 17 |
| **Total** | | **9,855** | **1,486** | **487** |

\*Rated a "moderate", "big" or "very big" problem (AUQ280 ≥ 3). This is the Healthy People definition of bothersome tinnitus.

Sanity check: measured hearing loss (better-ear average of 0.5/1/2/4 kHz ≥ 20 dB HL, the WHO 2021 grading) is 2–3 times more common in people with tinnitus (30–32% vs 11–13% at ages 20–69). This matches the published literature.

## What the questionnaire contains

Tinnitus questions. AUQ250–AUQ280 are only asked when AUQ191 is "yes".

| Variable | Question (shortened) | Answers |
|---|---|---|
| AUQ191 | In the past 12 months, bothered by ringing, roaring or buzzing in the ears or head lasting 5+ minutes? | yes / no |
| AUQ250 | How long have you been bothered by it? | under 3 months … 10+ years |
| AUQ255 | How often in the past 12 months? | almost always … less than monthly |
| AUQ260 | Only after loud sounds or loud music? | yes / no |
| AUQ270 | Bothered by it when going to sleep? | yes / no |
| AUQ280 | How much of a problem is it? | no problem … very big problem |

Other questions answered by the same people, usable as model inputs: self-rated hearing, hearing in quiet and in noise, ear-infection and ear-tube history, hearing-aid use, firearm use, workplace and leisure noise exposure, hearing-protection use, age and sex.

Other NHANES modules link to the same people by participant ID (`SEQN`) and exist in all three cycles: depression (PHQ-9, `DPQ`), sleep (`SLQ`), blood pressure (`BPQ`), diabetes (`DIQ`), medical conditions (`MCQ`), smoking (`SMQ`) and alcohol (`ALQ`).

## How the data is used (updated 2026-11-29)

- **Experiment 1** predicts measured hearing loss from the 16 questions, for 9,127 adults.
- **Experiment 2** finds types of tinnitus among the 1,404 adults who reported tinnitus and have all 7 frequencies measured in both ears.
  - It also uses AUQ270 (bothered at bedtime) and four measured-hearing indicators.
- **The holdout:** 10% of those 1,404 people (140, chosen with a fixed seed) are kept out of every model. They are used only for the final test and the app's replay demo. See `nhanes.holdout_seqns`.
- NHANES didn't ask about pulsing, one-sided, jaw-related tinnitus or dizziness. The app handles these with NICE NG155 and published criteria, not with the model.

## What the model could predict

Candidate labels for Phase 2:

- **Bothersome tinnitus:** AUQ280 ≥ 3.
- **Measured hearing loss:** better-ear average ≥ 20 dB HL. This gives an "audiogram recommended" flag, which a questionnaire alone cannot give today.
- **Noise-induced pattern:** an audiometric notch at 3–6 kHz (exact definition to choose in Phase 2).
- **Chronic tinnitus:** duration over a set threshold (AUQ250).

## Limitations to state openly

- Tinnitus itself is self-reported. There is no objective test for it, which is the gap this project is about.
- The data is cross-sectional, so it shows associations, not causes.
- Severity is a single 5-point question, not a validated scale such as the THI or TFI.
- There are no questions on which ear, pulsatile tinnitus, sudden onset or dizziness. These red flags should be handled by fixed rules from clinical guidelines (e.g. NICE NG155), not by the ML model.
- The 2011–2016 cycles cover ages 20–69. The 2017–2020 cycle covers only ages 16–19 and 70+.
- Prevalence figures for the whole US population need the NHANES survey weights.
- Earlier cycles (1999–2004) used a different tinnitus question with no 5-minute rule and no severity item, so they are not pooled.

## Other datasets considered

| Dataset | What it has | Access | Verdict |
|---|---|---|---|
| NHIS 2007 / 2014 hearing supplements (CDC) | About 36,700 adults (2014); tinnitus presence, duration and severity; self-report only | Open | Possible external check for a severity model later |
| Smith et al. 2025, _Science Translational Medicine_ (Dryad) | 97 adults (50 controls, 47 with tinnitus and/or sound sensitivity); pupil, skin conductance, facial movement, EEG, THI | Open, CC0 (download in a browser) | Too small to train on, but a strong example of objective diagnosis for "future work" |
| Mendeley EEG sets (kj443jc4yc, fj7sskjdt7) | 89 tinnitus patients + 14 controls with THI/HADS; 22 tinnitus + 15 controls | Open (kj443jc4yc is CC BY 4.0) | Small, and EEG can't be collected by questionnaire. Future-work material |
| ICBT US trials (Figshare 19354781) | 449 tinnitus patients; TFI, THI-S, GAD-7, PHQ-9, ISI, EQ-5D | Open download | **Excluded.** The public file appears to contain participants' names, phone numbers and ZIP codes. Using it would make this a human-participants study that needs IRB review. Related files from the same trials (13646012, 15062718) were not checked |
| KNHANES 2010–2012 (Korea) | About 25,500 adults; tinnitus questions + audiometry | Registration and data request | Possible external validation in another country, if access is granted |
| TRI database, TrackYourTinnitus, UNITI trial, ESIT, UK Biobank, Lifelines | Rich clinical or app data | Application, collaboration or fees | Not available to a student project. UNITI says it will publish its trial data on Zenodo, but no release was found |

## Getting the data

```
python scripts/download_nhanes.py
```

This downloads the hearing questionnaire, audiometry and demographics files for the three cycles (about 32 MB) into `data/raw/nhanes/`, which is git-ignored.

## Sources

- NHANES codebooks: [AUQ_G (2011–12)](https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2011/DataFiles/AUQ_G.htm), [AUQ_I (2015–16)](https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2015/DataFiles/AUQ_I.htm), [P_AUQ (2017–20)](https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/P_AUQ.htm), [AUX_I audiometry (2015–16)](https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2015/DataFiles/AUX_I.htm)
- [Healthy People: bothersome-tinnitus definition](https://health.gov/healthypeople/objectives-and-data/browse-objectives/sensory-or-communication-disorders/increase-proportion-adults-tinnitus-started-past-5-years-who-have-seen-specialist-hoscd-10/data-methodology)
- [Smith et al. 2025 data (Dryad)](https://doi.org/10.5061/dryad.bzkh189nb) and [article](https://doi.org/10.1126/scitranslmed.adp1934)
- Mendeley EEG datasets: [kj443jc4yc](https://data.mendeley.com/datasets/kj443jc4yc/2), [fj7sskjdt7](https://data.mendeley.com/datasets/fj7sskjdt7)
- [ICBT US long-term data (excluded)](https://doi.org/10.6084/m9.figshare.19354781)
- [UNITI trial results, _Nature Communications_ 2025](https://www.nature.com/articles/s41467-025-66165-1)
- [TrackYourTinnitus 10-year study, _npj Digital Medicine_ 2025](https://www.nature.com/articles/s41746-025-01551-z)
- [ISEF human-participants rules](https://www.societyforscience.org/isef/international-rules/human-participants/)
