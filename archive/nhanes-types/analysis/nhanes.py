"""Load the NHANES hearing data and turn it into questionnaire answers and hearing-loss labels.

Three survey cycles are pooled: 2011-2012 and 2015-2016 (adults 20-69) and 2017-March 2020
(adults 70+). Some questions were renamed between cycles, so they are harmonised here.
Run scripts/download_nhanes.py first.
"""
from pathlib import Path

import numpy as np
import pandas as pd

RAW_DIR = Path(__file__).resolve().parent.parent / "data" / "raw" / "nhanes"
CYCLES = {"2011-2012": "_G", "2015-2016": "_I", "2017-2020": "P_"}

# Audiometry column code for each test frequency in Hz (1000 Hz uses the first of its two readings).
FREQ_CODES = {500: "500", 1000: "1K1", 2000: "2K", 3000: "3K", 4000: "4K", 6000: "6K", 8000: "8K"}

# Questions renamed in some cycles -> the 2011-2012 name.
RENAMED = {"AUQ331": "AUQ330", "AUQ361": "AUQ360", "AUQ381": "AUQ380", "AUQ101": "AUQ100"}

# The questionnaire the app asks. Option ids are what the model and the app share; the first
# option of each question is the reference level in the model. Age is asked separately.
# "if" names a parent question: the app only asks this one when the parent's answer isn't "no"/"none",
# and otherwise uses the first option, matching how NHANES skipped the follow-up.
QUESTIONS = [
    {"id": "sex", "text": "Sex assigned at birth",
     "options": [("male", "Male"), ("female", "Female")]},
    {"id": "hearing_self", "text": "Which best describes your hearing without a hearing aid?",
     "options": [("excellent", "Excellent"), ("good", "Good"), ("little", "A little trouble"),
                 ("moderate", "Moderate trouble"), ("lot", "A lot of trouble or deaf")]},
    {"id": "quiet_room", "text": "In a quiet room, without seeing their face, can you understand someone across the room who...",
     "options": [("whisper", "...whispers"), ("normal_voice", "...speaks in a normal voice (but not a whisper)"),
                 ("shout_or_more", "...only if they shout, or not even then")]},
    {"id": "noise_difficulty", "text": "How often is it hard to follow a conversation when there is background noise?",
     "options": [("never", "Never"), ("seldom", "Seldom"), ("half", "About half the time"),
                 ("usually", "Usually"), ("always", "Always")]},
    {"id": "frustration", "text": "How often does your hearing make you feel frustrated when talking with family or friends?",
     "options": [("never", "Never"), ("seldom", "Seldom"), ("half", "About half the time"),
                 ("usually", "Usually"), ("always", "Always")]},
    {"id": "ear_infections", "text": "Have you ever had 3 or more ear infections (including as a child)?",
     "options": [("no", "No"), ("yes", "Yes")]},
    {"id": "tinnitus", "text": "In the past 12 months, have you been bothered by ringing, roaring or buzzing in your ears or head that lasts 5 minutes or more?",
     "options": [("no", "No"), ("yes", "Yes")]},
    {"id": "tinnitus_duration", "text": "How long have you been bothered by it?", "if": "tinnitus",
     "options": [("none", "No tinnitus"), ("lt3m", "Less than 3 months"), ("3to12m", "3 months to a year"),
                 ("1to4y", "1 to 4 years"), ("5to9y", "5 to 9 years"), ("10y", "10 years or more")]},
    {"id": "tinnitus_frequency", "text": "In the past 12 months, how often have you had it?", "if": "tinnitus",
     "options": [("none", "No tinnitus"), ("rarely", "Less than once a month"), ("monthly", "At least once a month"),
                 ("weekly", "At least once a week"), ("daily", "At least once a day"), ("always", "Almost always")]},
    {"id": "tinnitus_loud_only", "text": "Do you only notice it after loud sounds or loud music?", "if": "tinnitus",
     "options": [("none", "No tinnitus"), ("no", "No"), ("yes", "Yes")]},
    {"id": "tinnitus_problem", "text": "How much of a problem is it?", "if": "tinnitus",
     "options": [("none", "No tinnitus"), ("no_problem", "No problem"), ("small", "A small problem"),
                 ("moderate", "A moderate problem"), ("big", "A big or very big problem")]},
    {"id": "firearm_rounds", "text": "About how many rounds have you ever fired from firearms (hunting, target shooting, job or military)?",
     "options": [("none", "Never used firearms"), ("lt100", "Fewer than 100"), ("100to999", "100 to 999"),
                 ("1000plus", "1,000 or more")]},
    {"id": "work_noise_years", "text": "How long have you worked in noise so loud you had to raise your voice to be heard (4+ hours a day, several days a week)?",
     "options": [("none", "Never"), ("lt1y", "Less than a year"), ("1to4y", "1 to 4 years"),
                 ("5to14y", "5 to 14 years"), ("15y", "15 years or more")]},
    {"id": "work_very_loud", "text": "Was any of that work noise so loud you had to shout to be understood?",
     "if": "work_noise_years", "options": [("no", "No"), ("yes", "Yes")]},
    {"id": "leisure_noise", "text": "Outside of work, have you ever been around very loud noise or music for 10+ hours a week?",
     "options": [("no", "No"), ("yes", "Yes")]},
]
QUESTION_IDS = [q["id"] for q in QUESTIONS]


def _read(name):
    return pd.read_sas(RAW_DIR / f"{name}.xpt", format="xport", encoding="latin-1")


def _file(stem, suffix):
    return f"P_{stem}" if suffix == "P_" else f"{stem}{suffix}"


def _map(series, mapping):
    """Map NHANES answer codes to option ids. Codes not in the mapping (refused, don't know, missing) become NaN."""
    return series.map(mapping)


def load_cycle(cycle, suffix):
    demo = _read(_file("DEMO", suffix))[["SEQN", "RIDAGEYR", "RIAGENDR"]]
    df = demo.merge(_read(_file("AUQ", suffix)), on="SEQN").merge(_read(_file("AUX", suffix)), on="SEQN")
    df = df[df["RIDAGEYR"] >= 20].rename(columns=RENAMED)
    if "AUQ136" not in df.columns:
        # 2017-2020 asks "ever had ear infections?" (AUQ420) and only then "3 or more?" (AUQ430).
        df["AUQ136"] = np.where(df["AUQ420"] == 2, 2, df["AUQ430"])
    df["cycle"] = cycle
    return df


def answers_from_nhanes(df):
    """One column per app question, holding option ids (NaN = refused / don't know)."""
    a = pd.DataFrame(index=df.index)
    a["sex"] = _map(df["RIAGENDR"], {1: "male", 2: "female"})
    a["hearing_self"] = _map(df["AUQ054"], {1: "excellent", 2: "good", 3: "little", 4: "moderate", 5: "lot", 6: "lot"})

    # Nested questions AUQ060-AUQ080 are skipped for people who rate their hearing "excellent".
    quiet = pd.Series(np.nan, index=df.index, dtype=object)
    quiet[(df["AUQ054"] == 1) | (df["AUQ060"] == 1)] = "whisper"
    quiet[df["AUQ070"] == 1] = "normal_voice"
    quiet[(df["AUQ070"] == 2) | (df["AUQ054"] == 6)] = "shout_or_more"
    a["quiet_room"] = quiet

    often = {1: "always", 2: "usually", 3: "half", 4: "seldom", 5: "never"}
    a["noise_difficulty"] = _map(df["AUQ100"], often)
    a["frustration"] = _map(df["AUQ110"], often)
    a["ear_infections"] = _map(df["AUQ136"], {1: "yes", 2: "no"})

    a["tinnitus"] = _map(df["AUQ191"], {1: "yes", 2: "no"})
    no_tinnitus = df["AUQ191"] == 2
    follow_ups = {
        "tinnitus_duration": ("AUQ250", {1: "lt3m", 2: "3to12m", 3: "1to4y", 4: "5to9y", 5: "10y"}),
        "tinnitus_frequency": ("AUQ255", {1: "always", 2: "daily", 3: "weekly", 4: "monthly", 5: "rarely"}),
        "tinnitus_loud_only": ("AUQ260", {1: "yes", 2: "no"}),
        "tinnitus_problem": ("AUQ280", {1: "no_problem", 2: "small", 3: "moderate", 4: "big", 5: "big"}),
    }
    for qid, (col, mapping) in follow_ups.items():
        a[qid] = _map(df[col], mapping).where(~no_tinnitus, "none")

    rounds = _map(df["AUQ310"], {1: "lt100", 2: "100to999", 3: "1000plus", 4: "1000plus", 5: "1000plus"})
    a["firearm_rounds"] = rounds.where(df["AUQ300"] != 2, "none")

    no_work_noise = df["AUQ330"].isin([2, 3])  # 3 = never worked
    years = _map(df["AUQ340"], {1: "lt1y", 2: "lt1y", 3: "1to4y", 4: "1to4y", 5: "5to14y", 6: "5to14y", 7: "15y"})
    a["work_noise_years"] = years.where(~no_work_noise, "none")
    a["work_very_loud"] = _map(df["AUQ350"], {1: "yes", 2: "no"}).where(~no_work_noise, "no")
    a["leisure_noise"] = _map(df["AUQ370"], {1: "yes", 2: "no"})
    return a[QUESTION_IDS]


def thresholds(df):
    """Hearing thresholds (dB HL) per ear and frequency; invalid codes (no response, could not test) become NaN."""
    cols = {}
    for ear in "RL":
        for f, code in FREQ_CODES.items():
            v = df[f"AUXU{code}{ear}"]
            cols[(ear, f)] = v.where(v.between(-10, 120))
    return pd.DataFrame(cols, index=df.index)


def labels_from_audiogram(thr):
    """Measured outcomes the model predicts.

    hearing_loss: better-ear average of 0.5/1/2/4 kHz >= 20 dB HL (WHO 2021 definition).
    hf_hearing_loss: worse-ear average of 3/4/6 kHz >= 25 dB HL (high-frequency loss, typical of noise and ageing).
    """
    def pta(ear, freqs):
        return thr[[(ear, f) for f in freqs]].mean(axis=1, skipna=False)

    speech = pd.concat([pta("R", [500, 1000, 2000, 4000]), pta("L", [500, 1000, 2000, 4000])], axis=1)
    high = pd.concat([pta("R", [3000, 4000, 6000]), pta("L", [3000, 4000, 6000])], axis=1)
    better_speech = speech.min(axis=1, skipna=False)
    worse_high = high.max(axis=1, skipna=False)
    return pd.DataFrame({
        "hearing_loss": (better_speech >= 20).astype(float).where(better_speech.notna()),
        "hf_hearing_loss": (worse_high >= 25).astype(float).where(worse_high.notna()),
    })


def load_pooled():
    return pd.concat([load_cycle(c, s) for c, s in CYCLES.items()], ignore_index=True)


def load_dataset(exclude_holdout=True):
    """Adults 20+ who answered the tinnitus question and have both labels.

    The holdout people (see holdout_seqns) are left out by default, so no model ever trains on them.
    Returns (answers, age, labels, thresholds, cycle) aligned on the same rows.
    """
    df = load_pooled()
    answers = answers_from_nhanes(df)
    thr = thresholds(df)
    labels = labels_from_audiogram(thr)
    keep = answers["tinnitus"].notna() & labels.notna().all(axis=1)
    if exclude_holdout:
        keep &= ~df["SEQN"].isin(holdout_seqns(df))
    return (answers[keep].reset_index(drop=True), df.loc[keep, "RIDAGEYR"].reset_index(drop=True),
            labels[keep].reset_index(drop=True), thr[keep].reset_index(drop=True),
            df.loc[keep, "cycle"].reset_index(drop=True))


# ---------- Tinnitus types (analysis/tinnitus_types.py) ----------

# One extra NHANES tinnitus question that the types model uses (the hearing-loss model doesn't).
SLEEP_QUESTION = {"id": "tinnitus_sleep", "text": "Are you bothered by it when you're going to sleep?",
                  "options": [("no", "No"), ("yes", "Yes")]}

# People kept aside from every model: 10% of the adults with tinnitus and a complete audiogram.
# The app's "replay a real case" demo uses them, so the model has never seen the person it is replaying.
HOLDOUT_SHARE = 0.10
HOLDOUT_SEED = 2026


def tinnitus_eligible(df, answers, thr):
    """Adults 20+ who reported tinnitus and have all 7 frequencies measured in both ears."""
    return (answers["tinnitus"] == "yes") & thr.notna().all(axis=1) & (df["RIDAGEYR"] >= 20)


def holdout_seqns(df=None):
    df = load_pooled() if df is None else df
    eligible = df.loc[tinnitus_eligible(df, answers_from_nhanes(df), thresholds(df)), "SEQN"].sort_values()
    rng = np.random.default_rng(HOLDOUT_SEED)
    return set(rng.choice(eligible.to_numpy(), int(round(len(eligible) * HOLDOUT_SHARE)), replace=False))


def pta(thr, ear, freqs):
    return thr[[(ear, f) for f in freqs]].mean(axis=1, skipna=False)


def has_notch(thr, ear):
    """Noise notch (Coles, Lutman & Buffin 2000): the threshold at 3, 4 or 6 kHz is at least 10 dB worse
    than the better of 1 and 2 kHz, and at least 10 dB worse than a higher frequency (6 or 8 kHz)."""
    t = {f: thr[(ear, f)] for f in FREQ_CODES}
    low = np.minimum(t[1000], t[2000])
    found = pd.Series(False, index=thr.index)
    for f, above in [(3000, [6000, 8000]), (4000, [6000, 8000]), (6000, [8000])]:
        recovery = pd.concat([t[a] for a in above], axis=1).min(axis=1)
        found |= (t[f] - low >= 10) & (t[f] - recovery >= 10)
    return found


def audiometric_indicators(thr):
    """Measured hearing pattern, as the categories the types model uses.

    hl_grade: better-ear average of 0.5/1/2/4 kHz: normal < 20, mild 20-34, moderate+ >= 35 dB HL (WHO 2021 grades).
    hf_grade: worse-ear average of 3/4/6 kHz: normal < 25, mild 25-44, marked >= 45 dB HL.
    notch: a noise notch in either ear (has_notch).
    asym: the two ears' 0.5-4 kHz averages differ by 15 dB or more.
    """
    speech = pd.concat([pta(thr, "R", [500, 1000, 2000, 4000]), pta(thr, "L", [500, 1000, 2000, 4000])], axis=1)
    high = pd.concat([pta(thr, "R", [3000, 4000, 6000]), pta(thr, "L", [3000, 4000, 6000])], axis=1)
    better, worse_high = speech.min(axis=1), high.max(axis=1)
    return pd.DataFrame({
        "hl_grade": np.select([better < 20, better < 35], ["normal", "mild"], "moderate+"),
        "hf_grade": np.select([worse_high < 25, worse_high < 45], ["normal", "mild"], "marked"),
        "notch": np.where(has_notch(thr, "R") | has_notch(thr, "L"), "yes", "no"),
        "asym": np.where((speech.iloc[:, 0] - speech.iloc[:, 1]).abs() >= 15, "yes", "no"),
    }, index=thr.index)


def load_tinnitus_dataset():
    """Everyone eligible for the types model, with a split column: "train" or "holdout".

    Returns (frame, thresholds): frame has SEQN, cycle, age, every app answer, tinnitus_sleep and the
    audiometric indicators; thresholds has the measured audiogram for the same rows.
    """
    df = load_pooled()
    answers = answers_from_nhanes(df)
    thr = thresholds(df)
    keep = tinnitus_eligible(df, answers, thr)
    held = holdout_seqns(df)
    frame = pd.concat([
        df[["SEQN", "cycle"]], df["RIDAGEYR"].rename("age"), answers.drop(columns="tinnitus"),
        df["AUQ270"].map({1: "yes", 2: "no"}).rename("tinnitus_sleep"), audiometric_indicators(thr),
    ], axis=1)[keep]
    frame["split"] = np.where(frame["SEQN"].isin(held), "holdout", "train")
    return frame.reset_index(drop=True), thr[keep].reset_index(drop=True)
