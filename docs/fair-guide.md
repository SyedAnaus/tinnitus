# Science fair guide

**The project in one line:** NOVA-T tests whether four things any tinnitus patient can tell you predict who will benefit from sound therapy as well as a full clinical work-up. In 102 real patients they did, and the clinical tests added little.

## The method in five steps (say it like this)

1. **Data.** 102 real patients had sound therapy for a week. For each one I know their baseline information and whether it helped.
2. **Two models, one difference.** The same algorithm, twice. One gets 4 easy characteristics; the other gets all 23, including a full hearing test.
3. **A fair test.** Every prediction is for a patient the model never trained on. I repeated that 100 times with different splits.
4. **Confidence.** 200 versions of the model, each trained on resampled patients. It only gives an answer when 9 in 10 agree.
5. **The interview.** A chat collects the 4 characteristics. It asks the most useful question first and stops when more answers wouldn't change the verdict.

## Board layout

1. **Title and question.** "NOVA-T: can four easy questions predict tinnitus treatment response as well as a full clinical work-up?"
2. **Problem.**
   - Tinnitus treatments don't work for everyone.
   - Predicting who will benefit usually means clinical tests that need a sound booth and a specialist.
   - Are the tests needed?
3. **Hypothesis.** The reduced model's AUC is within 0.05 of the full model's (set before testing).
4. **Method.** The five steps above, with a diagram of cross-validation.
5. **Results.** One figure each:
   - `results/exp1_response/auc_comparison.png` (the headline);
   - `learning_curve.png`;
   - `confidence.png`;
   - the interview chart from the app's Method page.
6. **Conclusion.** "Just as accurate in this data, not yet proven." Show the -0.09 to +0.07 interval and say what a bigger study would settle.
7. **The app.** Screenshots of the dashboard, a replayed patient with the reveal, and the clinician summary.
8. **Limitations.** Be specific: 102 patients, one hospital, one 7-day treatment, possible patient selection, the THI's built-in advantage. Judges reward this.
9. **Future work.**
   - Test on the UNITI trial data when it is released (about 460 patients, 4 treatments).
   - Check whether the audiogram's shape adds information in new patients.
   - With ethics approval: compare NOVA-T with audiologists' own predictions.
10. **References.** See the Method page in the app.

## Demo script (about 5 minutes)

1. **The question (30 s).** Open the **Dashboard**.
   - "Tinnitus treatment works for some people and not others. Can we predict who, from four things a patient can tell you, as well as from a full hearing work-up?"
2. **The answer (45 s).** Point at the two big numbers.
   - "0.69 vs 0.68: the easy model did just as well. The clinical tests alone: 0.53, barely better than a coin flip."
   - Then the honest part: "With 102 patients, the difference could be anywhere from -0.09 to +0.07, so it's not proven. My pre-set test needed it under +0.05."
3. **Replay a real patient (1 min).** Press **Replay a real patient**.
   - "This is a real patient. NOVA-T uses the version of itself that never trained on them."
   - Let it run, then show the reveal: NOVA-T vs the full model vs what really happened.
   - If it's wrong or says "can't tell", say so: "Its verdicts were right 71% of the time, and when it can't tell, it says so."
4. **The interview (1.5 min).** Press **Start the interview** and play a made-up patient.
   - Type: *"I'm 35, ringing in my right ear, started a few weeks ago."* Show the chips it picked out.
   - Answer a few THI questions. Watch the range narrow, and open **Why this question?**
   - When it stops, say: "It stopped because more questions wouldn't change the answer. On 123 real patients it needed 9 of 28 questions and gave the same answer 94% of the time."
5. **Confidence (30 s).** On the dashboard, show the confidence bar.
   - "It only commits when 9 in 10 versions of the model agree. For about half of patients it says 'can't tell', and those really were close to a coin flip."
6. **Close (30 s).**
   - "Most of the information was in a 25-question form, not the clinical tests."
   - "That suggests future prediction tools may not need specialised tests, but a bigger study is needed to prove it."

Play a made-up patient yourself. If a judge wants to try it, treat it as a demonstration and press **Start again** afterwards.

## Questions judges will probably ask

- **"Does this show AI is better than an audiologist?"**
  - No, and say so. Nothing here compares the model with audiologists; that would need a study with real clinicians (and ethics approval).
  - What it shows: a model can find which information matters, give each patient a probability with a range, and say when it can't tell.
  - Research on clinical vs statistical prediction (Grove et al. 2000) found that statistical prediction is usually as good as or better than expert judgement. Testing that for tinnitus is future work.
- **"A simple THI cut-off did as well as your model. So why the model?"**
  - That supports the main finding: the information is in the questionnaire, not the clinical tests.
  - The model adds a probability for each person, a range, the ability to say "can't tell", and a principled way to combine age with the THI (age + THI scored 0.74).
- **"Your result isn't significant. Isn't the project a failure?"**
  - No. The point estimate says the reduced model is as good, and the interval says how sure we can be.
  - Setting the margin in advance and reporting that it wasn't met is what makes the result trustworthy. The next step is a bigger dataset.
- **"Why does the full model do worse with more information?"**
  - With 102 patients, every extra characteristic is another thing to learn from the same data, so noise creeps in (overfitting).
  - The learning curve shows the full model catching up as data grows. With hundreds of patients it might win.
- **"Why logistic regression, not a neural network?"**
  - 102 patients is small, and every coefficient here can be read and explained.
  - A random forest was tried as a check, and the reduced model won by more (0.70 vs 0.62).
- **"What is AUC?"**
  - Pick one patient who responded and one who didn't. AUC is the chance the model gives the responder the higher score.
  - 1.0 is perfect, 0.5 is a coin flip.
- **"How do you know the confidence is honest?"**
  - It was checked on patients the models never saw: verdicts were right 71% of the time, and "can't tell" patients were right 59% (close to chance).
  - Calibration: when it said 70%, about 70% responded (slope 0.99).
- **"Is the chat an AI like ChatGPT?"**
  - No. It is a conversation on top of the statistical model, and typed answers are read by rules on the laptop, so it works offline and can't make things up.
  - Its question choice is computed: for every question it could ask, it works out how likely the answer is to settle the verdict.
- **"How can 9 questions be as good as 28?"**
  - It stops only when it's 95% sure the remaining answers wouldn't change the verdict.
  - Tested on 123 real people's answers, the early answer matched the full answer 94% of the time.
  - It never estimates the THI from fewer than 5 of its questions.
- **"Why did the project change?"**
  - The first version found types of tinnitus in survey data, but surveys have no treatment outcomes.
  - The question that matters to patients is "will treatment help me?", so I found open data with outcomes. The earlier work is archived.
- **"Where does the data come from? Is it biased?"**
  - Two public, anonymous datasets (CC0 and CC BY).
  - The treatment data is one hospital in China, mostly recent-onset tinnitus, and the patients may have been selected 51/51.
  - The questionnaire data is Korean clinics.

## Rules checklist (ISEF-style)

- [ ] Public, anonymous data with open licences: generally exempt from IRB review. Confirm with your SRC.
- [ ] No data collected from other people without IRB approval. That includes classmates using the app.
- [ ] The app shows the 102 patients' anonymous records as published. Don't try to identify anyone.
- [ ] Disclaimers are visible: prototype, not a medical device, not medical advice.
- [ ] Cite your sources (the Method page lists them).

## Demo kit

- Laptop, charged, with the app tested offline (`npm run serve`; no internet needed).
- Printed figures from `results/exp1_response/` and a printed clinician summary (use *Print or save as PDF*).
- A backup video of the full demo.
