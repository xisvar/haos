"""Test the agreed HAOS v3 allocation rules against a student data file.

Rules tested (from "HAOS: Current Understanding and Build Plan"):
  1. Eligibility: returning students need CGPA >= threshold; freshers count as eligible.
  2. Need grid: location band x financial level sets 1 to 5 entries.
  3. Reps pool: 1% of beds drawn among eligible students with an academic role; losers stay in the general draw.
  4. Weighted lottery: one draw order for everyone; more entries, better odds.
  5. Squatter places: the next students in draw order, 50% of bed capacity.
Baseline: the current random ballot, one entry each, no academic gate, no squatter tier.

Run:  python3 scripts/v3_test.py data.xlsx out_dir
"""
import hashlib, json, math, sys
from pathlib import Path
import numpy as np
import pandas as pd

BEDS = 8000
REPS_SHARE = 0.01
SQUAT_SHARE = 0.50
MC_RUNS = 2000
SEED_PHRASE = "HAOS v3 test run, 22 December 2026"

# Approximate road distance from each home area to Akoka, in km (own estimate, to be replaced by
# measured peak travel times per LGA as the design requires).
AREA_KM = {
    "Yaba": 3, "Bariga": 3, "Shomolu": 4, "Makoko": 4, "Gbagada": 6, "Surulere": 7, "Ilupeju": 7,
    "Mushin": 8, "Ijora": 9, "Obalende": 10, "Lagos Island": 10, "Maryland": 10,
    "Oshodi": 12, "Ikoyi": 12, "Orile": 12, "Ketu": 13, "Kosofe": 13, "Apapa": 14,
    "Ajeromi-Ifelodun": 14, "Ikeja": 15, "Victoria Island": 15, "Isolo": 16, "Ogba": 17,
    "Ojodu": 18, "Festac": 19, "Amuwo-Odofin": 19, "Ejigbo": 19,
    "Agege": 21, "Ifako-Ijaiye": 22, "Eti-Osa": 23, "Lekki": 24, "Egbeda": 24, "Iyana-Ipaja": 25,
    "Alimosho": 26, "Abule-Egba": 27, "Agbado": 32, "Ojo": 32, "Ajah": 32, "Ikorodu": 33,
    "Sangotedo": 40, "Badagry": 60, "Ibeju-Lekki": 62, "Epe": 75,
}
LOC = ["near", "middle", "far", "outside"]
FIN = ["lower", "some", "high"]
FIN_OF = {"high": "lower", "upper_middle": "lower", "middle": "some", "lower_middle": "some", "low": "high"}
# rows: location band, columns: financial need (lower, some, high)
GRID = {"near": (1, 1, 2), "middle": (1, 2, 3), "far": (2, 3, 4), "outside": (3, 4, 5)}


def band_from_km(km):
    return np.where(km <= 10, "near", np.where(km <= 20, "middle", "far"))


def prepare(df, threshold=3.0, location="area"):
    d = df.copy()
    if location == "area":
        missing = set(d.home_area) - set(AREA_KM)
        assert not missing, missing
        d["loc_km"] = d.home_area.map(AREA_KM)
    else:
        d["loc_km"] = d.distance_km
    d["loc_band"] = band_from_km(d.loc_km)
    d.loc[d.home_state != "Lagos", "loc_band"] = "outside"
    d["fin_level"] = d.income_bracket.map(FIN_OF)
    assert d.fin_level.notna().all()
    d["entries"] = [GRID[l][FIN.index(f)] for l, f in zip(d.loc_band, d.fin_level)]
    d["fresher"] = d.student_stage.eq("fresher")
    d["final_year"] = d.level.ge(d.program_years * 100)
    d["eligible"] = d.fresher | d.cgpa.ge(threshold)
    d["rep"] = d.has_academic_role.astype(bool)
    return d


def allocate(keys, d, beds=BEDS, reps_share=REPS_SHARE, squat_share=SQUAT_SHARE):
    """keys: larger is earlier in the draw order. Returns outcome codes per row:
    3 = bed through reps pool, 2 = bed, 1 = squatter place, 0 = not placed, -1 = not eligible."""
    n = len(d)
    out = np.zeros(n, dtype=np.int8)
    elig = d.eligible.to_numpy()
    out[~elig] = -1
    k = np.where(elig, keys, -np.inf)
    reps_beds = round(beds * reps_share)
    rep_idx = np.flatnonzero(d.rep.to_numpy() & elig)
    if reps_beds and len(rep_idx):
        top = rep_idx[np.argsort(-k[rep_idx])[:reps_beds]]
        out[top] = 3
        k = k.copy(); k[top] = -np.inf
    rest = beds - (out == 3).sum()
    order = np.argsort(-k)
    order = order[np.isfinite(k[order])]
    out[order[:rest]] = 2
    out[order[rest:rest + round(beds * squat_share)]] = 1
    return out


def lottery_keys(rng, entries):
    # Weighted draw order: key = ln(U) / entries, sorted descending (Efraimidis and Spirakis).
    u = rng.random(len(entries))
    return np.log(u) / entries


def official_u(ids, seed_phrase):
    seed = hashlib.sha256(seed_phrase.encode()).hexdigest()
    u = np.array([(int(hashlib.sha256(f"{seed}:{i}".encode()).hexdigest(), 16) + 0.5) / 2**256 for i in ids])
    return seed, u


def monte_carlo(d, runs=MC_RUNS, seed=7, ballot=False):
    rng = np.random.default_rng(seed)
    w = np.ones(len(d)) if ballot else d.entries.to_numpy(float)
    bed = np.zeros(len(d)); squat = np.zeros(len(d))
    dd = d if not ballot else d.assign(eligible=True, rep=False)
    for _ in range(runs):
        o = allocate(lottery_keys(rng, w), dd, squat_share=0 if ballot else SQUAT_SHARE,
                     reps_share=0 if ballot else REPS_SHARE)
        bed += o >= 2; squat += o == 1
    return bed / runs, squat / runs


def summarise(d, p_bed, p_ballot, p_squat):
    d = d.assign(p_bed=p_bed, p_ballot=p_ballot, p_squat=p_squat)
    def grp(col, order=None):
        g = d.groupby(col).agg(students=("student_id", "size"), eligible=("eligible", "sum"),
                               ballot_beds=("p_ballot", "sum"), v3_beds=("p_bed", "sum"),
                               v3_squat=("p_squat", "sum"))
        g["ballot_odds"] = g.ballot_beds / g.students
        g["v3_odds"] = g.v3_beds / g.students
        if order: g = g.reindex([o for o in order if o in g.index])
        return g
    cells = d.groupby(["loc_band", "fin_level"]).agg(students=("student_id", "size"), entries=("entries", "first"),
                                                     eligible=("eligible", "sum"), v3_beds=("p_bed", "sum"),
                                                     ballot_beds=("p_ballot", "sum"))
    cells["v3_odds_if_eligible"] = cells.v3_beds / cells.eligible
    cells["v3_odds"] = cells.v3_beds / cells.students
    cells["ballot_odds"] = cells.ballot_beds / cells.students
    stage = grp(np.where(d.fresher, "fresher", np.where(d.final_year, "final year", "other returning")))
    return {"fin": grp("fin_level", FIN[::-1]), "loc": grp("loc_band", LOC), "cells": cells, "stage": stage,
            "level": grp("level"), "rep": grp("rep")}


def main(path, out):
    out = Path(out); out.mkdir(parents=True, exist_ok=True)
    raw = pd.read_excel(path, "students")
    results = {}
    variants = {"main": dict(threshold=3.0, location="area"),
                "cgpa_2_5": dict(threshold=2.5, location="area"),
                "distance_km": dict(threshold=3.0, location="distance")}
    for name, kw in variants.items():
        d = prepare(raw, **kw)
        p_bed, p_squat = monte_carlo(d)
        p_ballot, _ = monte_carlo(d, ballot=True)
        results[name] = (d, p_bed, p_squat, p_ballot, summarise(d, p_bed, p_ballot, p_squat))
        print(name, "done")
    d, p_bed, p_squat, p_ballot, s = results["main"]
    seed, u = official_u(d.student_id, SEED_PHRASE)
    o = allocate(np.log(u) / d.entries.to_numpy(float), d)
    ob = allocate(np.log(u), d.assign(eligible=True, rep=False), reps_share=0, squat_share=0)
    labels = {3: "bed (reps pool)", 2: "bed", 1: "squatter place", 0: "not placed", -1: "not eligible (CGPA below 3.0)"}
    per = d[["student_id", "student_name", "registration_number", "student_stage", "level", "cgpa", "home_area",
             "income_bracket", "loc_band", "fin_level", "entries", "rep"]].copy()
    per["outcome_v3"] = [labels[x] for x in o]
    per["outcome_ballot"] = np.where(ob >= 2, "bed", "not placed")
    per["odds_bed_v3"] = p_bed.round(4); per["odds_squatter_v3"] = p_squat.round(4); per["odds_bed_ballot"] = p_ballot.round(4)
    per.to_csv(out / "haos_v3_test_outcomes.csv", index=False)
    for name, (_, _, _, _, ss) in results.items():
        for k, v in ss.items():
            v.to_csv(out / f"{name}_{k}.csv")
    meta = {"seed_phrase": SEED_PHRASE, "seed_sha256": seed, "beds": BEDS, "mc_runs": MC_RUNS,
            "official": {labels[k]: int((o == k).sum()) for k in labels},
            "official_ballot_beds": int((ob >= 2).sum())}
    (out / "meta.json").write_text(json.dumps(meta, indent=2))
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
