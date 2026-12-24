"""A synthetic session on the real Akoka halls.

The halls, their genders and fees, and the totals of beds and students come
from UNILAG statements and news reports, kept in akoka.json with their
sources. Most hall capacities are estimated, and the applicants are invented.
Travel times are placeholders until scripts/travel_times measures them.
"""
from __future__ import annotations

import json
import random
from dataclasses import dataclass
from pathlib import Path

from ..engine.models import Applicant, Hall

DATA = json.loads((Path(__file__).with_name("akoka.json")).read_text())

# Akoka faculties only. The College of Medicine at Idi Araba is out of scope in this version.
FACULTIES = {
    "Arts": (["English", "History and Strategic Studies", "Linguistics", "Philosophy", "Creative Arts", "Foreign Languages"], 4),
    "Education": (["Adult Education", "Arts and Social Sciences Education", "Science and Technology Education", "Educational Foundations", "Human Kinetics"], 4),
    "Engineering": (["Civil Engineering", "Electrical Engineering", "Mechanical Engineering", "Chemical Engineering", "Computer Engineering", "Systems Engineering"], 5),
    "Environmental Sciences": (["Architecture", "Estate Management", "Quantity Surveying", "Urban and Regional Planning"], 4),
    "Law": (["Law"], 5),
    "Management Sciences": (["Accounting", "Finance", "Business Administration", "Actuarial Science", "Industrial Relations"], 4),
    "Science": (["Computer Science", "Mathematics", "Physics", "Chemistry", "Microbiology", "Biochemistry", "Geology", "Zoology"], 4),
    "Social Sciences": (["Economics", "Mass Communication", "Political Science", "Psychology", "Sociology", "Geography"], 4),
}
FACULTY_SIZE = {"Arts": 9, "Education": 9, "Engineering": 13, "Environmental Sciences": 7, "Law": 6,
                "Management Sciences": 13, "Science": 15, "Social Sciences": 14}

BAND_EDGES = DATA["travel_meta"]["bands_minutes"]          # 30, 60, 90, 120
TRAVEL = {t["area"]: t for t in DATA["travel_times"]}      # Lagos and the Ogun border towns
OTHER_STATES = DATA["other_states"]
TRAVEL_KIND = DATA["travel_meta"]["kind"]


def band_for_minutes(minutes: float) -> str:
    a, b, c, d = BAND_EDGES
    if minutes < a:
        return "under30"
    if minutes < b:
        return "30to60"
    if minutes < c:
        return "60to90"
    if minutes < d:
        return "90to120"
    return "over120"


def band_for_home(home: str) -> str:
    """The location band for a term address: a measured area, or a state outside the daily commute."""
    if home in TRAVEL:
        return band_for_minutes(TRAVEL[home]["minutes"])
    if home in OTHER_STATES:
        return "outside"
    raise KeyError(home)


def minutes_for_home(home: str):
    return TRAVEL[home]["minutes"] if home in TRAVEL else None


# Share of students at each financial level, by location band. Illustrative.
FINANCE_MIX = {"under30": (0.32, 0.50, 0.18), "30to60": (0.28, 0.50, 0.22), "60to90": (0.24, 0.50, 0.26),
               "90to120": (0.21, 0.50, 0.29), "over120": (0.19, 0.50, 0.31), "outside": (0.25, 0.48, 0.27)}
# Share of undergraduates who are women (18,573 of 35,177 in 2024/25).
FEMALE_SHARE = 0.528
# Relative demand for each hall when students rank them. Invented.
HALL_POPULARITY = {"JAJ": 5, "MAR": 4, "ENJ": 3, "BIO": 3, "SOD": 2, "MOR": 5, "MOX": 1, "MAK": 4, "TIN": 3,
                   "KOF": 3, "FAG": 3, "AMI": 4, "HON": 3}

FIRST_NAMES_F = ["Adaeze", "Temitope", "Fatima", "Chiamaka", "Oluwaseun", "Zainab", "Ifeoma", "Bisola", "Amina", "Ngozi", "Funmilayo", "Halima", "Kemi", "Uche", "Esther", "Blessing", "Aisha", "Tolulope"]
FIRST_NAMES_M = ["Chinedu", "Oluwadamilare", "Ibrahim", "Emeka", "Babatunde", "Musa", "Tunde", "Ikenna", "Yusuf", "Segun", "Obinna", "Abdullahi", "Kelechi", "Femi", "Daniel", "Samuel", "Usman", "Gbenga"]
SURNAMES = ["Adeyemi", "Okafor", "Bello", "Nwosu", "Ogunleye", "Abubakar", "Eze", "Balogun", "Okonkwo", "Lawal", "Adebayo", "Mohammed", "Chukwu", "Olawale", "Ibe", "Danjuma", "Akinola", "Obi", "Salami", "Etim"]


@dataclass
class Person:
    """Identity data kept by the portal. The engine only sees the Applicant pseudonym."""
    applicant: Applicant
    matric: str
    name: str
    home: str


def hall_records() -> list[dict]:
    """Every Akoka ballot hall, open or closed, with where its capacity figure came from."""
    return [{"id": h["id"], "name": h["name"], "gender": h["gender"], "campus": "main", "capacity": h["capacity"],
             "price": h["price"], "open": h["open"], "capacity_source": h["capacity_source"], "note": h["note"]}
            for h in DATA["halls"]]


def halls() -> list[Hall]:
    """Halls the draw can fill this session. Closed halls are left out."""
    return [Hall(id=h["id"], name=h["name"], gender=h["gender"], campus="main", capacity=h["capacity"], price=h["price"])
            for h in DATA["halls"] if h["open"]]


def generate(n: int = 35000, seed: int = 2026) -> list[Person]:
    rng = random.Random(seed)
    fac_names = list(FACULTIES)
    fac_weights = [FACULTY_SIZE[f] for f in fac_names]
    areas = list(TRAVEL)
    area_w = [TRAVEL[a]["students_weight"] for a in areas]
    open_halls = {g: [h for h in halls() if h.gender == g] for g in "FM"}
    people: list[Person] = []
    for i in range(n):
        fac = rng.choices(fac_names, fac_weights)[0]
        depts, duration = FACULTIES[fac]
        dept = rng.choice(depts)
        gender = "F" if rng.random() < FEMALE_SHARE else "M"
        r = rng.random()
        direct_entry = False
        if r < 0.27:
            new = True
            direct_entry = rng.random() < 0.12
            level = 200 if direct_entry else 100
        else:
            new = False
            level = rng.choice([l for l in range(200, duration * 100 + 1, 100)])
        final = (not new) and level == duration * 100
        # Term address, recorded at registration and locked
        if rng.random() < 0.46:
            home = rng.choices(areas, area_w)[0]
            band = band_for_home(home)
        else:
            home = rng.choice(OTHER_STATES)
            band = "outside"
        # CGPA for returning students only
        cgpa = None if new else round(max(1.0, min(5.0, rng.gauss(3.55, 0.52))), 2)
        fin = rng.choices(("lower", "some", "high"), FINANCE_MIX[band])[0]
        welfare = rng.random() < 0.01
        rep = (not new) and rng.random() < 0.015
        sanction = None
        if rng.random() < 0.012:
            sanction = rng.choice([0, 1, 2, 3])
        # Hall preferences: three to five open halls of the right gender. Fewer students rank the
        # dearer halls, and students with high need rarely rank them at all.
        options = [h for h in open_halls[gender] if h.price <= 80000 or (fin != "high" and rng.random() < 0.5)]
        k = min(len(options), rng.randint(3, 5))
        prefs: list[str] = []
        pool_opts = list(options)
        while len(prefs) < k and pool_opts:
            pick = rng.choices(pool_opts, [HALL_POPULARITY[h.id] for h in pool_opts])[0]
            prefs.append(pick.id)
            pool_opts.remove(pick)
        app = Applicant(
            id=f"A{i + 1:06d}",
            gender=gender,
            campus="main",
            faculty=fac,
            department=dept,
            level=level,
            new_entrant=new,
            final_year=final,
            location_band=band,
            finance_level=fin,
            cgpa=cgpa,
            welfare=welfare,
            rep=rep,
            registered=rng.random() > 0.03,
            within_duration=rng.random() > 0.035,
            sanction_sessions_ago=sanction,
            excluded_hostel=rng.random() < 0.015,
            hall_prefs=prefs,
            accept_any_hall=rng.random() < 0.75,
        )
        first = rng.choice(FIRST_NAMES_F if gender == "F" else FIRST_NAMES_M)
        name = f"{first} {rng.choice(SURNAMES)}"
        entry_year = 26 - (level // 100 - (2 if direct_entry else 1)) if not new else 26
        matric = f"{entry_year:02d}{i + 1:07d}"
        people.append(Person(applicant=app, matric=matric, name=name, home=home))
    return people
