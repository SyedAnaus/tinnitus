"""Download the NHANES hearing data used by this project from the CDC website.

Saves SAS transport (.xpt) files to data/raw/nhanes/. Files that already exist are skipped.
Run: python scripts/download_nhanes.py
"""
import pathlib
import urllib.request

BASE_URL = "https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public"
OUT_DIR = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw" / "nhanes"

# Survey cycle (start year) -> files.
# AUQ = hearing questionnaire (includes the tinnitus questions)
# AUX = audiometry exam (measured hearing thresholds)
# DEMO = demographics
FILES = {
    "2011": ["AUQ_G", "AUX_G", "DEMO_G"],  # 2011-2012, tinnitus asked of ages 20-69
    "2015": ["AUQ_I", "AUX_I", "DEMO_I"],  # 2015-2016, ages 20-69
    "2017": ["P_AUQ", "P_AUX", "P_DEMO"],  # 2017-March 2020, ages 16-19 and 70+
}


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for year, names in FILES.items():
        for name in names:
            dest = OUT_DIR / f"{name}.xpt"
            if dest.exists():
                print(f"skip {dest.name} (already downloaded)")
                continue
            url = f"{BASE_URL}/{year}/DataFiles/{name}.xpt"
            print(f"get  {url}")
            # Download to a temporary name so an interrupted run doesn't leave a file that looks complete.
            part = dest.with_suffix(".part")
            urllib.request.urlretrieve(url, part)
            part.rename(dest)
    print(f"done: files are in {OUT_DIR}")


if __name__ == "__main__":
    main()
