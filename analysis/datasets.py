"""Load the two open datasets and give every variable a plain name. Run scripts/download_data.py first.

Cai et al. 2017 (BMJ Open 7:e018050; data doi:10.5061/dryad.6c1s4, CC0)
    102 patients at Sun Yat-sen Memorial Hospital, China, with tinnitus lasting more than 2 weeks and sensorineural
    hearing loss. They had a hearing test and tinnitus pitch and loudness matching, then 7 days of intensive sound
    masking (narrow-band noise through headphones, 4-6 times a day for 20-30 minutes). The outcome: "effective" when
    the Tinnitus Handicap Inventory (THI, 0-100) improved by 7 points or more. 51 patients improved, 51 didn't.

Cheon 2024 (Zenodo doi:10.5281/zenodo.11634886, CC BY 4.0)
    123 tinnitus patients at Korean medicine clinics, with every THI answer item by item. There is no treatment
    outcome; this dataset is only used to learn how the THI items relate to each other (Experiment 2).

Cleaning decisions (see docs/dataset-selection.md):
    - VASpre (a 1-10 rating) is not used: the paper never defines it, and it correlates 0.96 with the THI, so it is
      most likely a re-scaling of the THI rather than a separate measurement.
    - Sex is only in the file as a summary table, not per patient, so no model can use it.
    - The SPSS file also holds summary tables used for the paper's chi-squared tests; they are ignored.
    - Five patients have exactly the same tinnitus-ear audiogram, which looks like a copying error. They are kept
      (nothing else is wrong with them) and flagged, and a sensitivity analysis leaves them out.
"""
from pathlib import Path

import numpy as np
import pandas as pd

RAW = Path(__file__).resolve().parent.parent / "data" / "raw"
CAI_FILE = RAW / "cai2017" / "cai2017_sound_masking.sav"
CHEON_FILE = RAW / "cheon2024" / "tinnitus_study_data.xlsx"

FREQS = [125, 250, 500, 1000, 2000, 4000, 8000]

# Option ids shared with the app. The first option of each is the reference level in the models.
SIDE = {1: "left", 2: "right", 3: "both"}
DURATION = {1: "lt1m", 2: "1to3m", 3: "gt3m"}            # acute (< 1 month), subacute (1-3 months), chronic (> 3 months)
AUDIOGRAM = {1: "flat", 2: "gentle", 3: "steep", 4: "other"}  # flat; high-frequency gently / steeply sloping; other shapes
PITCH = {3: "high", 2: "mid", 1: "low"}                    # matched pitch 4-8 kHz, 1-4 kHz, 0.25-1 kHz
MATCH = {1: "tone", 2: "noise"}                            # matched with a pure tone or narrow-band noise

THI_ITEMS = 25


def load_cai():
    """One row per patient, with plain column names. `responded` is 1 when the THI improved by 7 or more points."""
    import pyreadstat

    raw, _ = pyreadstat.read_sav(CAI_FILE)
    d = pd.DataFrame({
        "id": np.arange(1, len(raw) + 1),
        "age": raw["age"].astype(int),
        "side": raw["side"].map(SIDE),
        "duration": raw["duration"].map(DURATION),
        "thi": raw["THIpre"].astype(int),
        "audiogram": raw["audiogram"].map(AUDIOGRAM),
        "pta": raw["threshold"].astype(float),       # hearing threshold of the tinnitus ear, dB HL
        "pitch": raw["pitch"].map(PITCH),
        "loudness": raw["loudness"].astype(float),   # matched tinnitus loudness, dB
        "match": raw["type"].map(MATCH),
    })
    for f in FREQS:
        d[f"tin_{f}"] = raw[f"effect{f}"].astype(float)   # tinnitus ear
    for f in FREQS:
        d[f"oth_{f}"] = raw[f"uneff{f}"].astype(float)    # the other ear
    d["responded"] = (raw["group"] == 1).astype(int)
    tin = [f"tin_{f}" for f in FREQS]
    d["copied_audiogram"] = d.duplicated(tin, keep=False)
    assert len(d) == 102 and d.drop(columns="copied_audiogram").notna().all().all(), "unexpected values in the Cai file"
    assert d["responded"].sum() == 51
    return d


# Tinnitus direction codes in the Cheon questionnaire: 1 left, 2 right, 3 both, 4 other (e.g. in the head).
CHEON_SIDE = {1: "left", 2: "right", 3: "both", 4: "both"}


def duration_option(months):
    if months < 1:
        return "lt1m"
    if months <= 3:
        return "1to3m"
    return "gt3m"


def load_cheon():
    """One row per patient: age, side, duration option and the 25 THI items scored 0 / 2 / 4 (no / sometimes / yes).

    The file stores each item as 1-3; the THI scores them 0, 2 and 4.
    """
    raw = pd.read_excel(CHEON_FILE, sheet_name=0)
    cols = list(raw.columns)
    thi_cols = [c for c in cols if str(c).upper().startswith("THI")]
    assert len(thi_cols) == THI_ITEMS
    items = (raw[thi_cols].to_numpy(dtype=float) - 1) * 2
    assert np.isin(items, [0, 2, 4]).all()
    months = pd.to_numeric(raw[cols[6]], errors="coerce")
    d = pd.DataFrame({
        "id": raw[cols[0]].astype(int),
        "age": pd.to_numeric(raw[cols[1]], errors="coerce"),
        "side": pd.to_numeric(raw[cols[5]], errors="coerce").map(CHEON_SIDE),
        "duration": months.map(lambda m: duration_option(m) if pd.notna(m) else None),
    })
    for i in range(THI_ITEMS):
        d[f"thi{i + 1}"] = items[:, i].astype(int)
    d["thi"] = items.sum(axis=1).astype(int)
    return d
