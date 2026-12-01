# Dataset selection

_Last checked: 2026-12-01_

## What the research question needs

To test whether a reduced set of baseline characteristics predicts treatment response as well as the full clinical work-up, a dataset needs three things for the same patients:

1. readily obtainable characteristics (things a patient can tell you);
2. clinical measurements (hearing tests, tinnitus matching);
3. a **treatment outcome**.

Most open tinnitus data has only the first two. The project's earlier phase used the US NHANES survey, which has no treatment at all, so it could not answer this question. That work is in `archive/nhanes-types/`.

## Decision

| Dataset | Used for | Patients | Licence |
|---|---|---|---|
| **Cai et al. 2017**, *BMJ Open* 7:e018050. Data: Dryad, [doi:10.5061/dryad.6c1s4](https://doi.org/10.5061/dryad.6c1s4) | Experiment 1: the reduced and full models, and the outcome | 102 | CC0 (public domain) |
| **Cheon 2024**, Zenodo, [doi:10.5281/zenodo.11634886](https://doi.org/10.5281/zenodo.11634886) | Experiment 2: the order of the THI questions, and testing the interview | 123 | CC BY 4.0 |

`python scripts/download_data.py` downloads both files into `data/raw/` (git-ignored). It checks each against its published MD5 checksum.

## Cai et al. 2017: 102 patients with a treatment outcome

- **Who.** Patients at Sun Yat-sen Memorial Hospital, China, with:
  - tinnitus for more than 2 weeks;
  - mild to severe sensorineural hearing loss;
  - no conductive loss, middle-ear surgery, head trauma or vascular pulsatile tinnitus.
- **Treatment.** 7 days of intensive sound masking: narrow-band noise at 10 dB above the tinnitus level, through headphones, 4-6 times a day for 20-30 minutes.
- **Outcome.** "Effective" if the THI improved by 7 or more points. 51 improved and 51 did not.

The file has one row per patient:

| Group | Variables |
|---|---|
| Readily obtainable | age (14-82), tinnitus side (left 54, right 36, both 12), duration (under 1 month 68, 1-3 months 17, over 3 months 17), THI before treatment (2-92) |
| Clinical | audiogram shape (flat 50, gently sloping 21, steeply sloping 24, other 7), hearing threshold of the tinnitus ear, tinnitus pitch match (low / middle / high), loudness match (dB), match type (pure tone / narrow-band noise), thresholds at 125-8000 Hz in the tinnitus ear and the other ear |
| Outcome | effective / not effective |

**Checks made before modelling**, and what was decided:
- **`threshold` column.** It matches the paper's "hearing threshold in tinnitus ears" (mean 53.7 dB), and the per-frequency columns are the tinnitus ear (`effect…`) and the other ear (`uneff…`). Both were confirmed against the paper's Table 1 and text.
- **`VASpre`.** This 1-10 rating is not defined anywhere in the paper and correlates 0.96 with the THI. **Not used.**
- **Sex.** The file only has it as a summary table (for the paper's chi-squared test), not per patient. **Not available.**
- **Copied audiograms.** Five patients have exactly the same tinnitus-ear audiogram (90/85/90/90/95/90/90 dB), which looks like a copying error. **Kept, flagged, and tested in a sensitivity analysis.**
- **Selection.** The groups are exactly 51/51 and exactly balanced by ear (27/27, 18/18, 6/6). This suggests the patients were selected, so the 50% response rate may not be the real-world rate. **Reported as a limitation.**
- **No direct identifiers.** The file has no names, dates or record numbers.

## Cheon 2024: 123 patients' THI answers, item by item

- **Who.** Tinnitus patients at Korean medicine clinics.
- **What the file has:**
  - age (23-65; ages appear to be capped at 65);
  - sex, tinnitus direction, and duration in months;
  - stress and insomnia;
  - all 25 THI items (stored as 1-3, scored 0 / 2 / 4);
  - BDI, AAQ-II and PSQI.
- **What is used:** only the THI items, age, direction and duration.
- **No direct identifiers.** The IDs are sequence numbers. The paper questionnaire had a name field, but names are not in the data file.

These patients were older and had tinnitus for longer than Cai's patients (102 of 123 for over 3 months; mean THI 34 against 46). That is why the THI model is rescaled to Cai's mean and spread, and why Experiment 2 tests only whether stopping early changes the verdict.

## Other datasets considered

| Dataset | What it has | Verdict |
|---|---|---|
| NHANES 2011-2020 (CDC) | About 1,400 adults with tinnitus, questionnaire + audiogram | No treatment or outcome. Used in the earlier phase (archived) |
| UNITI randomised trial (*Nature Communications* 2025) | About 460 patients, 4 treatments, rich baseline data | Ideal, but not public: the trial says data will be released on Zenodo; none found on 2026-12-01 |
| ICBT US trials (Figshare 19354781 and related files) | 449 patients, TFI, THI, GAD-7, PHQ-9 | **Excluded.** The public file appears to contain participants' names, phone numbers and ZIP codes. Using it would make this a human-participants study needing IRB review |
| Rodrigo et al. 2022 (ASHA Figshare 21266487), "Predicting the outcomes of ICBT with ANN and SVM" | The same question with 228 ICBT patients | Supplementary PDFs only, no individual data |
| tDCS randomised trial, *Frontiers in Psychiatry* 2022 (Figshare 21322470) | 39 patients | Too small to split into two models |
| Cortical reorganisation during treatment (Dryad sh565) | 12 patients, MEG | Too small; brain scans |
| TRI database, TrackYourTinnitus, ESIT, UK Biobank | Rich clinical or app data | Application, collaboration or fees: not available to a student project |

Searches covered Dryad, Zenodo and Figshare (APIs) for "tinnitus" with treatment, therapy, trial, outcome and THI, plus web searches for open individual-patient tinnitus treatment data.

## Ethics

- Both datasets are public, anonymous and openly licensed, and no other people were tested. Under ISEF rules, analysing such data is generally exempt from IRB review. Confirm with your SRC.
- The app shows the 102 patients' anonymous records, as published (CC0), and makes no attempt to identify anyone.

## Sources

- [Cai et al. 2017, BMJ Open](https://doi.org/10.1136/bmjopen-2017-018050) and [data](https://doi.org/10.5061/dryad.6c1s4)
- [Cheon 2024 dataset](https://doi.org/10.5281/zenodo.11634886)
- [Newman, Jacobson & Spitzer 1996: the Tinnitus Handicap Inventory](https://doi.org/10.1001/archotol.1996.01890140029007)
- [McCombe et al. 2001: THI severity grades](https://doi.org/10.1046/j.1365-2273.2001.00490.x)
- [UNITI trial results, Nature Communications 2025](https://www.nature.com/articles/s41467-025-66165-1)
- [ISEF human-participants rules](https://www.societyforscience.org/isef/international-rules/human-participants/)
