"""Download the two open datasets this project uses, and check that each file is exactly the published one.

1. Cai et al. 2017 (BMJ Open), Dryad doi:10.5061/dryad.6c1s4, licence CC0.
   102 tinnitus patients: baseline characteristics, hearing tests and tinnitus matching, then whether 7 days of
   sound-masking therapy worked (Tinnitus Handicap Inventory improved by 7 points or more).
   Used for Experiment 1 (reduced vs full model).
2. Cheon 2024, Zenodo doi:10.5281/zenodo.11634886, licence CC BY 4.0.
   123 tinnitus patients at Korean medicine clinics, with every Tinnitus Handicap Inventory answer item by item.
   Used for Experiment 2 (the order of the questionnaire items, and testing the interview's stopping rule).

Files go to data/raw/ (git-ignored). Files that already exist and match are skipped.
Run: python scripts/download_data.py
"""
import hashlib
import pathlib
import urllib.request

RAW = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw"
# Zenodo blocks some automated clients, so the request says what it is: a browser-style user agent.
HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}

FILES = [
    {
        "dest": RAW / "cai2017" / "cai2017_sound_masking.sav",
        "url": "https://zenodo.org/api/records/5012727/files/comparison%20of%20effecetive%20and%20non-effective%20groups.sav/content",
        "md5": "ae8ee6af77d25f6f324ee07312b994cc",
    },
    {
        "dest": RAW / "cheon2024" / "tinnitus_study_data.xlsx",
        "url": "https://zenodo.org/api/records/11634886/files/1.%20Tinnitus_Study_Data.xlsx/content",
        "md5": "fa2380ce89d8854e76a98c0dd4e099c1",
    },
]


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def main():
    for f in FILES:
        dest = f["dest"]
        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.exists() and md5(dest) == f["md5"]:
            print(f"skip {dest.name} (already downloaded)")
            continue
        print(f"get  {f['url']}")
        part = dest.with_suffix(".part")
        with urllib.request.urlopen(urllib.request.Request(f["url"], headers=HEADERS)) as r:
            part.write_bytes(r.read())
        if md5(part) != f["md5"]:
            part.unlink()
            raise SystemExit(f"{dest.name}: the download doesn't match the published checksum, so it was deleted.")
        part.replace(dest)
    print(f"done: files are in {RAW}")


if __name__ == "__main__":
    main()
