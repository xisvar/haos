"""Synthetic applicants and halls shaped like a UNILAG session.

Everything here is invented for simulation. Hall names are fictional,
capacities and prices are illustrative, and the Lagos commute bands are a
rough placeholder that a real deployment would replace with measured data.
"""
from __future__ import annotations

import random
from dataclasses import dataclass

from ..engine.models import Applicant, Hall

FACULTIES = {
    "Arts": (["English", "History and Strategic Studies", "Linguistics", "Philosophy", "Creative Arts", "Foreign Languages"], 4),
    "Education": (["Adult Education", "Arts and Social Sciences Education", "Science and Technology Education", "Educational Foundations", "Human Kinetics"], 4),
    "Engineering": (["Civil Engineering", "Electrical Engineering", "Mechanical Engineering", "Chemical Engineering", "Computer Engineering", "Systems Engineering"], 5),
    "Environmental Sciences": (["Architecture", "Estate Management", "Quantity Surveying", "Urban and Regional Planning"], 4),
    "Law": (["Law"], 5),
    "Management Sciences": (["Accounting", "Finance", "Business Administration", "Actuarial Science", "Industrial Relations"], 4),
    "Science": (["Computer Science", "Mathematics", "Physics", "Chemistry", "Microbiology", "Biochemistry", "Geology", "Zoology"], 4),
    "Social Sciences": (["Economics", "Mass Communication", "Political Science", "Psychology", "Sociology", "Geography"], 4),
    # College of Medicine at Idi Araba
    "Basic Medical Sciences": (["Physiology", "Anatomy", "Nursing", "Medical Laboratory Science"], 5),
    "Clinical Sciences": (["Medicine and Surgery"], 6),
    "Dental Sciences": (["Dentistry"], 6),
    "Pharmacy": (["Pharmacy"], 5),
}
CMUL_FACULTIES = {"Basic Medical Sciences", "Clinical Sciences", "Dental Sciences", "Pharmacy"}
FACULTY_SIZE = {
    "Arts": 9, "Education": 9, "Engineering": 13, "Environmental Sciences": 7, "Law": 6,
    "Management Sciences": 13, "Science": 15, "Social Sciences": 14,
    "Basic Medical Sciences": 4, "Clinical Sciences": 3, "Dental Sciences": 1, "Pharmacy": 2,
}
# Admission aggregate means differ by department demand; this is why merit is a percentile inside the department.
FACULTY_AGG_MEAN = {
    "Arts": 61, "Education": 57, "Engineering": 72, "Environmental Sciences": 66, "Law": 74,
    "Management Sciences": 68, "Science": 65, "Social Sciences": 68,
    "Basic Medical Sciences": 74, "Clinical Sciences": 82, "Dental Sciences": 79, "Pharmacy": 77,
}

# Illustrative commute bands relative to Akoka.
LAGOS_LGAS = {
    "Lagos Mainland": 0.1, "Shomolu": 0.1, "Surulere": 0.1, "Mushin": 0.4, "Kosofe": 0.4,
    "Ikeja": 0.4, "Oshodi Isolo": 0.4, "Lagos Island": 0.4, "Eti Osa": 0.4, "Apapa": 0.4,
    "Ajeromi Ifelodun": 0.4, "Amuwo Odofin": 0.4, "Agege": 0.4, "Ifako Ijaiye": 0.7,
    "Alimosho": 0.7, "Ikorodu": 0.7, "Ojo": 0.7, "Badagry": 0.7, "Epe": 0.7, "Ibeju Lekki": 0.7,
}
LAGOS_WEIGHT = {k: (5 if v == 0.1 else 4 if v == 0.4 else 3) for k, v in LAGOS_LGAS.items()}
OTHER_STATES = ["Ogun", "Oyo", "Osun", "Ondo", "Ekiti", "Kwara", "Edo", "Delta", "Anambra", "Imo", "Enugu",
                "Abia", "Rivers", "Akwa Ibom", "Kogi", "Benue", "FCT", "Kaduna", "Kano", "Plateau", "Niger", "Bayelsa"]

HALLS = [
    # id, name, gender, campus, capacity, price (naira, illustrative)
    ("H01", "Lagoon Hall", "M", "main", 900, 60000),
    ("H02", "Akoka Hall", "M", "main", 820, 60000),
    ("H03", "Unity Hall", "M", "main", 700, 60000),
    ("H04", "Senate View Hall", "M", "main", 580, 60000),
    ("H05", "Ireti Court", "M", "main", 600, 185000),
    ("H06", "Jacaranda Hall", "F", "main", 900, 60000),
    ("H07", "Palm Hall", "F", "main", 800, 60000),
    ("H08", "Harmony Hall", "F", "main", 760, 60000),
    ("H09", "Abule Oja Court", "F", "main", 700, 185000),
    ("H10", "Honours Court", "F", "main", 640, 60000),
    ("H11", "Idi Araba Hall (Men)", "M", "cmul", 280, 60000),
    ("H12", "Idi Araba Hall (Women)", "F", "cmul", 320, 60000),
]
HALL_POPULARITY = {"H01": 5, "H02": 4, "H03": 3, "H04": 3, "H05": 2, "H06": 5, "H07": 4, "H08": 3, "H09": 2, "H10": 3, "H11": 1, "H12": 1}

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


def halls() -> list[Hall]:
    return [Hall(id=i, name=n, gender=g, campus=c, capacity=cap, price=p) for i, n, g, c, cap, p in HALLS]


def generate(n: int = 35000, seed: int = 2026) -> list[Person]:
    rng = random.Random(seed)
    fac_names = list(FACULTIES)
    fac_weights = [FACULTY_SIZE[f] for f in fac_names]
    lagos = list(LAGOS_LGAS)
    lagos_w = [LAGOS_WEIGHT[l] for l in lagos]
    main_halls = {g: [h for h in HALLS if h[2] == g and h[3] == "main"] for g in "FM"}
    cmul_halls = {g: [h for h in HALLS if h[2] == g and h[3] == "cmul"] for g in "FM"}
    people: list[Person] = []
    for i in range(n):
        fac = rng.choices(fac_names, fac_weights)[0]
        depts, duration = FACULTIES[fac]
        dept = rng.choice(depts)
        gender = "F" if rng.random() < 0.52 else "M"
        campus = "cmul" if fac in CMUL_FACULTIES else "main"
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
        # Home region
        if rng.random() < 0.46:
            home = rng.choices(lagos, lagos_w)[0]
            band = LAGOS_LGAS[home]
        else:
            home = rng.choice(OTHER_STATES)
            band = 1.0
        # Merit
        if new:
            merit = max(40.0, min(98.0, rng.gauss(FACULTY_AGG_MEAN[fac], 6)))
        else:
            merit = max(1.0, min(5.0, rng.gauss(3.25, 0.7)))
        # Financial signal, mildly more common outside central Lagos
        p_fin = 0.24 if band >= 0.7 else 0.18
        fr = rng.random()
        fin = 1.0 if fr < p_fin * 0.3 else 0.5 if fr < p_fin else 0.0
        pools = []
        if rng.random() < 0.012:
            pools.append("medical")
        if rng.random() < 0.007:
            pools.append("international")
            band = 1.0
            home = "Outside Nigeria"
        sanction = None
        if rng.random() < 0.012:
            sanction = rng.choice([0, 1, 2, 3])
        # Hall preferences: three to five halls of the right gender and campus
        options = cmul_halls[gender] if campus == "cmul" else main_halls[gender]
        k = min(len(options), rng.randint(3, 5))
        prefs: list[str] = []
        pool_opts = list(options)
        while len(prefs) < k and pool_opts:
            pick = rng.choices(pool_opts, [HALL_POPULARITY[h[0]] for h in pool_opts])[0]
            prefs.append(pick[0])
            pool_opts.remove(pick)
        app = Applicant(
            id=f"A{i + 1:06d}",
            gender=gender,
            campus=campus,
            faculty=fac,
            department=dept,
            level=level,
            new_entrant=new,
            final_year=final,
            merit_raw=round(merit, 2),
            region_band=band,
            financial_tier=fin,
            registered=rng.random() > 0.03,
            within_duration=rng.random() > 0.035,
            sanction_sessions_ago=sanction,
            excluded_hostel=rng.random() < 0.015,
            standing_ok=merit >= 1.5 if not new else True,
            pools=pools,
            hall_prefs=prefs,
            accept_any_hall=rng.random() < 0.75,
        )
        first = rng.choice(FIRST_NAMES_F if gender == "F" else FIRST_NAMES_M)
        name = f"{first} {rng.choice(SURNAMES)}"
        entry_year = 26 - (level // 100 - (2 if direct_entry else 1)) if not new else 26
        matric = f"{entry_year:02d}{i + 1:07d}"
        people.append(Person(applicant=app, matric=matric, name=name, home=home))
    return people
