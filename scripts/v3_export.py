"""Turn the v3 test outputs into the datasets behind the results dashboard."""
import json, sys
from pathlib import Path
import pandas as pd

src, dst = Path(sys.argv[1]), Path(sys.argv[2])
dst.mkdir(parents=True, exist_ok=True)
here = Path(__file__).parent
meta = [{"label": "v3_test.py", "value": (here / "v3_test.py").read_text(), "type": "code", "lang": "python"},
        {"label": "v3_export.py", "value": Path(__file__).read_text(), "type": "code", "lang": "python"},
        {"label": "Input", "value": "haos_student_data_clean.xlsx, sheet students, 35,000 rows"}]
LOC = {"near": "Near Akoka", "middle": "Middle distance", "far": "Far from Akoka"}
FIN = {"high": "high need", "some": "some need", "lower": "lower need"}
raw = pd.read_excel(sys.argv[3], "students")
per = pd.read_csv(src / "haos_v3_test_outcomes.csv")
m = json.loads((src / "meta.json").read_text())

def save(name, rows):
    (dst / f"{name}.json").write_text(json.dumps({"rows": rows, "meta": meta}, indent=1))

def rnd(x, n=4): return None if pd.isna(x) else round(float(x), n)

# grid cells
c = pd.read_csv(src / "main_cells.csv")
per["placed"] = per.odds_bed_v3 + per.odds_squatter_v3
pl = per.groupby(["loc_band", "fin_level"]).placed.mean()
order = {"far": 0, "middle": 1, "near": 2}; forder = {"high": 0, "some": 1, "lower": 2}
c = c.sort_values(["entries", "loc_band", "fin_level"], key=lambda s: s.map(order) if s.name == "loc_band" else (s.map(forder) if s.name == "fin_level" else -s))
cells = [{"cell": f"{LOC[r.loc_band]}, {FIN[r.fin_level]}", "location": r.loc_band, "finance": r.fin_level,
          "entries": int(r.entries), "students": int(r.students), "eligible": int(r.eligible),
          "ballot_odds": rnd(r.ballot_odds), "v3_odds": rnd(r.v3_odds), "v3_odds_if_eligible": rnd(r.v3_odds_if_eligible),
          "v3_bed_or_squatter_odds": rnd(pl[(r.loc_band, r.fin_level)])} for r in c.itertuples()]
save("cells", cells)

# groups
groups = []
for kind, f, labels in [("finance", "main_fin.csv", {"high": "High financial need", "some": "Some financial need", "lower": "Lower financial need"}),
                        ("location", "main_loc.csv", {"far": "Far from Akoka", "middle": "Middle distance", "near": "Near Akoka"}),
                        ("stage", "main_stage.csv", {"fresher": "Freshers", "final year": "Final year students", "other returning": "Other returning students"}),
                        ("reps", "main_rep.csv", {True: "Students with an academic role", False: "Everyone else"})]:
    g = pd.read_csv(src / f, index_col=0)
    if kind == "reps": g.index = g.index.map(lambda v: v if isinstance(v, bool) else str(v) == "True")
    for k, lab in labels.items():
        r = g.loc[k]
        groups.append({"group": lab, "kind": kind, "students": int(r.students),
                       "ballot_odds": rnd(r.ballot_odds), "v3_odds": rnd(r.v3_odds),
                       "ballot_bed_share": rnd(r.ballot_beds / 8000), "v3_bed_share": rnd(r.v3_beds / 8000)})
save("groups", groups)

# variants
var = []
for key, label in [("main", "As designed: CGPA 3.0, location from home area"),
                   ("cgpa_2_5", "CGPA threshold 2.5"),
                   ("distance_km", "Location from the distance_km column")]:
    fin = pd.read_csv(src / f"{key}_fin.csv", index_col=0); loc = pd.read_csv(src / f"{key}_loc.csv", index_col=0)
    st = pd.read_csv(src / f"{key}_stage.csv", index_col=0); cl = pd.read_csv(src / f"{key}_cells.csv")
    var.append({"variant": label, "not_eligible": int(fin.students.sum() - fin.eligible.sum()),
                "high_need": rnd(fin.loc["high", "v3_odds"]), "lower_need": rnd(fin.loc["lower", "v3_odds"]),
                "far": rnd(loc.loc["far", "v3_odds"]), "near": rnd(loc.loc["near", "v3_odds"]),
                "freshers": rnd(st.loc["fresher", "v3_odds"]), "final_year": rnd(st.loc["final year", "v3_odds"]),
                "near_students": int(loc.loc["near", "students"])})
save("variants", var)

# facts
area_med = raw.groupby("home_area").distance_km.median()
fin = pd.read_csv(src / "main_fin.csv", index_col=0)
facts = {
    "applicants": (len(raw), "int"), "beds": (m["beds"], "int"), "squatter_places": (m["official"]["squatter place"], "int"),
    "placed_total": (m["beds"] + m["official"]["squatter place"], "int"),
    "not_eligible": (m["official"]["not eligible (CGPA below 3.0)"], "int"),
    "not_eligible_25": (var[1]["not_eligible"], "int"),
    "returning": (int((raw.student_stage == "returning").sum()), "int"), "freshers": (int((raw.student_stage == "fresher").sum()), "int"),
    "reps": (int(raw.has_academic_role.sum()), "int"), "reps_beds": (m["official"]["bed (reps pool)"], "int"),
    "ballot_odds": (8000 / len(raw), "pct"),
    "high_need_v3": (fin.loc["high", "v3_odds"], "pct"), "lower_need_v3": (fin.loc["lower", "v3_odds"], "pct"),
    "best_cell": (max(x["v3_odds"] for x in cells), "pct"), "worst_cell": (min(x["v3_odds"] for x in cells), "pct"),
    "best_cell_placed": (max(x["v3_bed_or_squatter_odds"] for x in cells), "pct"),
    "outside_lagos": (int((raw.home_state != "Lagos").sum()), "int"),
    "areas": (int(raw.home_area.nunique()), "int"),
    "area_median_low": (round(area_med.min(), 1), "km"), "area_median_high": (round(area_med.max(), 1), "km"),
    "level_beyond": (int(raw.level_beyond_program.sum()), "int"), "behind_level": (int(raw.behind_expected_level.sum()), "int"),
    "zero_distance": (int((raw.distance_km == 0).sum()), "int"),
    "far_students": (int(pd.read_csv(src / "main_loc.csv", index_col=0).loc["far", "students"]), "int"),
    "reps_share_returning": (raw.has_academic_role.sum() / (raw.student_stage == "returning").sum(), "pct"),
    "mc_runs": (m["mc_runs"], "int"), "seed": (m["seed_sha256"][:16], "text"),
}
save("facts", [{"key": k, "value": rnd(v, 4) if f in ("pct", "km") else v, "format": f} for k, (v, f) in facts.items()])
print(json.dumps({k: v[0] for k, v in facts.items()}, indent=0, default=str))
