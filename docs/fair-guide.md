# Science fair guide

The project in one line: **NOVA-T is an adaptive AI interview that tells an audiologist which type of tinnitus a patient probably has, how sure it is, and what to check next, after asking about half the questions.**

## Plan for the next 3-4 weeks

**Week 1**
- Do the whole app yourself:
  - Interview with your own description.
  - Replay a few real cases.
  - The hearing test (wired headphones).
  - The clinician summary.
- Read [experiments.md](experiments.md) until you can explain each of these in your own words:
  - latent class analysis
  - information gain
  - the stopping rule
  - cross-validation
  - the holdout
- Ask your teacher or fair committee (SRC) to confirm that analysing public NHANES data needs no IRB review. Tell them no other people will be tested.

**Week 2**
- Make the board, using the figures in `results/exp2_types/` and `results/exp1_triage/`.
- Write the abstract and research paper.

**Week 3**
- Practise the demo out loud until it fits in 5 minutes.
- Record a backup video of the demo.
- Rehearse with someone asking hard questions (see below).

**Week 4**
- Spare time for problems. Print, pack, and test the laptop offline.

## Board layout

1. **Title + one line:** "NOVA-T: an adaptive AI interview that helps audiologists understand each person's tinnitus."
2. **Problem:**
   - About 1 in 7 US adults in the survey had tinnitus in the past year.
   - There's no objective test for it, and it differs from person to person.
   - Appointments are short.
   - NICE recommends a structured assessment.
3. **Questions and hypotheses:** Experiment 1 (hearing loss), Experiment 2 (types, adaptive interview, holdout), and the hearing-test validation.
4. **Methods:**
   - NHANES data with a 10% holdout.
   - Latent class analysis with BIC.
   - Expected information gain and the stopping rule.
   - 5-fold cross-validation.
   - Fixed NICE rules for safety.
5. **Results.** One figure each:
   - `type_audiograms.png` (the six types)
   - `adaptive_vs_fixed.png` (fewer questions)
   - `confidence_and_length.png` (honest confidence, short interviews)
   - `confidence_levels.png` (Experiment 1)
6. **The app:** screenshots of the interview with the live profile, a replay reveal, and the clinician summary.
7. **Conclusions and limitations:** be specific and honest. Judges reward this.
8. **Future work:**
   - A study where audiologists compare the profile with their own assessment (needs IRB approval).
   - Bigger clinical datasets (for example, the Tinnitus Research Initiative database).
   - External validation in another country (KNHANES).
   - A language model for understanding free text only, with decisions staying in the transparent model.
9. **References.**

## Demo script (about 5 minutes)

1. **The problem (30 s).** "Tinnitus is a sound only you can hear. No scan shows it, and it's different for everyone. So how does an audiologist know what kind they're dealing with?"
2. **The types (45 s).**
   - Open *Tinnitus types*. "I gave a machine-learning model 1,264 real people with tinnitus, with their answers and their measured hearing. It found six types on its own."
   - Point at *T2*, a normal audiogram but struggling to hear in noise, and *T3*, hearing loss nobody noticed.
3. **The interview (2 min).** Start the interview as a sample patient.
   - Type a description, for example: *"I'm 58, constant ringing in both ears for 12 years, worse at night, I worked in construction for 25 years."* Show the chips it picked out.
   - Answer two or three questions and watch the type bars move. Open **Why this question?**
   - Let it reach the stop message: "I'm 91% sure... I'll skip the other 9." Then answer one clinical question, like the jaw-clench test.
4. **Replay a real person (45 s).**
   - Press *Replay a real case*. "This is a real survey participant the model never trained on."
   - Let it run, then show the reveal: the predicted audiogram against their real one.
   - If it misses, say so. "It matches 79% of the time. That's why the app offers a hearing test."
5. **The clinician summary (30 s).** Show the type, the hearing estimate and the next steps, each linked to a NICE recommendation.
6. **Results and honesty (30 s).**
   - 7.1 questions instead of 16.
   - 77% agreement, the same as asking everything.
   - When it says 90%, it's right about 87-93% of the time.
   - The limits: self-report, US data, and the types are tendencies.

Do the interview and the hearing test on yourself, or as a made-up sample patient. If a judge wants to try it, treat it as a demonstration: press **Start again** afterwards and don't keep their answers.

## Questions judges will probably ask

- **"Is this ChatGPT?"**
  - No. It's a conversation on top of a transparent probabilistic model, and typed answers are understood by rules on the laptop.
  - That was deliberate: every question and conclusion can be explained, it can't make things up, and it works offline.
  - A language model could be added later for understanding free text, but the decisions should stay in the model you can check.
- **"How do you know the six types are real?"**
  - BIC chose six, the groups are fairly stable (bootstrap adjusted Rand index 0.68), and most people clearly belong to one (entropy R² 0.85).
  - They match clinical patterns, and a clinic study using the same method found 8 hearing-pattern types (Langguth et al. 2017).
  - Be honest: 5 types fitted almost exactly as well, so they're tendencies, not hard boxes.
- **"What does 79% mean?"** For 140 people the model never saw, the type it picked after a short interview matched the type it gives them once it also sees their real audiogram, 79% of the time.
- **"Why not just ask every question?"** It didn't help. Asking all 16 gave 76%; the stopping rule gave 77% after 7. Patients and clinicians also have limited time.
- **"What is information gain?"**
  - The model's uncertainty about the type is measured in bits (entropy).
  - For each question, it works out the average uncertainty left after each possible answer, weighted by how likely each answer is. The drop is the gain.
  - It asks the question with the biggest drop. The hearing test picks beeps the same way.
- **"Is the confidence honest?"**
  - Mostly. When it says 44%, it's right 44% of the time; when it says 96%, it's right 93%.
  - Above 85% it's a few points overconfident, and you report that.
- **"Couldn't a fixed questionnaire do this?"**
  - The best fixed order was close after 9 questions.
  - The adaptive app got there sooner, and it knows when to stop for each person, which a fixed form can't.
- **"Why NICE guidelines?"** NG155 is a national, evidence-reviewed tinnitus guideline with explicit rules: when to refer, when to scan, and when hearing aids help. Safety rules shouldn't be learned by a model.
- **"What about pulsing or jaw-related tinnitus?"**
  - The survey never asked about those, so the app uses published criteria instead of data.
  - For pulsing tinnitus that's NICE, and for jaw and neck tinnitus it's the Michiels 2018 consensus.
- **"Did you test it on patients?"**
  - No. That needs ethics (IRB) approval and medical supervision.
  - The next step: audiologists see the profile before appointments, and their findings are compared with it.
- **"Where does the data come from, and is it biased?"**
  - It's NHANES: US adults, self-reported answers, measured hearing, from one point in time.
  - Survey weights weren't used. Sex is recorded as male or female only. Ages 20-69 and 70+ come from different survey cycles.
- **"Why did the project change?"** It became more focused. The wristband and sound-therapy parts are archived; this version asks one question well: what kind of tinnitus is this?

## Rules checklist (ISEF-style)

- [ ] Public, de-identified data (NHANES) is generally exempt from IRB review. Confirm with your SRC anyway.
- [ ] No data collected from other people without IRB approval first. That includes classmates trying the app.
- [ ] The replay demo shows real NHANES participants without IDs. That is allowed for public-use data, but don't try to identify anyone.
- [ ] Disclaimers are visible: prototype, not a medical device, not a diagnosis.
- [ ] Cite your sources (see the How it works page and [dataset-selection.md](dataset-selection.md)).

## Demo kit

- Laptop, charged, with the app tested offline (run `npm run serve`; no internet needed). The fonts are bundled.
- Wired headphones for the hearing test.
- A printed example clinician summary (use *Print or save as PDF*).
- Printed figures.
- A backup video of the full demo, in case of noise or other trouble.
