"""Policy simulator: run several policies on the same data and compare outcomes."""
from __future__ import annotations

import random
from collections import defaultdict
from dataclasses import replace
from typing import Iterable

from .allocate import allocate
from .models import Applicant, Hall
from .policy import Policy

REGION_LABELS = [
    (0.95, "Outside Lagos"),
    (0.55, "Lagos, far"),
    (0.25, "Lagos, middle"),
    (-1.0, "Lagos, near"),
]
FIN_LABELS = {0.0: "No signal", 0.5: "Verified external signal", 1.0: "Welfare case"}


def region_label(band: float) -> str:
    for floor, label in REGION_LABELS:
        if band >= floor:
            return label
    return REGION_LABELS[-1][1]


def _rates(applicants: list[Applicant], allocated: set[str], key) -> list[dict]:
    tot: dict[str, int] = defaultdict(int)
    got: dict[str, int] = defaultdict(int)
    for a in applicants:
        k = key(a)
        tot[k] += 1
        if a.id in allocated:
            got[k] += 1
    return [{"group": k, "applicants": tot[k], "allocated": got[k], "rate": round(got[k] / tot[k], 4) if tot[k] else 0.0}
            for k in sorted(tot)]


def evaluate(applicants: list[Applicant], halls: list[Hall], policy: Policy, seed: str, sensitivity_seeds: int = 3) -> dict:
    result = allocate(applicants, halls, policy, seed)
    allocated = result.allocated_ids
    eligible = [a for a in applicants if result.explanations[a.id].status != "ineligible"]

    # Merit quintile uses the engine's own within department percentile.
    def merit_q(a: Applicant) -> str:
        p = result.explanations[a.id].merit_pct or 0
        q = min(4, int(p * 5))
        return f"Q{q + 1} " + ["(lowest)", "", "", "", "(highest)"][q]

    by_route: dict[str, int] = defaultdict(int)
    for aid in allocated:
        r = result.explanations[aid].route or "unknown"
        by_route["pool" if r.startswith("pool:") else r] += 1

    by_id = {a.id: a for a in applicants}
    first_choice = sum(1 for aid, hid in result.hall_assignments.items() if by_id[aid].hall_prefs[:1] == [hid])
    outside = sum(1 for aid in allocated if result.explanations[aid].outside_preferences)

    # Seed sensitivity: share of the allocated set that changes when only the seed changes.
    churn = []
    for i in range(sensitivity_seeds):
        alt = allocate(applicants, halls, policy, f"{seed}:alt:{i}", input_hash_override=result.manifest["input_hash"]).allocated_ids
        if allocated:
            churn.append(1 - len(allocated & alt) / len(allocated))
    # Data noise sensitivity: same seed, small errors in merit records (CGPA +/- about 0.1,
    # admission aggregate +/- about 1.5 points). Shows how fragile a hard cutoff is.
    rng = random.Random(f"{seed}:noise")
    noisy = [replace(a, merit_raw=a.merit_raw + rng.gauss(0, 1.5 if a.new_entrant else 0.1)) for a in applicants]
    noisy_alloc = allocate(noisy, halls, policy, seed, input_hash_override=result.manifest["input_hash"]).allocated_ids
    data_churn = 1 - len(allocated & noisy_alloc) / len(allocated) if allocated else None
    return {
        "policy": policy.model_dump(mode="json"),
        "policy_hash": policy.hash(),
        "manifest": result.manifest,
        "summary": {
            "applicants": len(applicants),
            "eligible": len(eligible),
            "allocated": len(allocated),
            "ineligible": len(applicants) - len(eligible),
            "first_choice_share": round(first_choice / len(allocated), 4) if allocated else 0,
            "outside_preferences": outside,
            "seed_sensitivity": round(sum(churn) / len(churn), 4) if churn else None,
            "data_noise_sensitivity": round(data_churn, 4) if data_churn is not None else None,
            "routes": dict(by_route),
        },
        "breakdowns": {
            "gender": _rates(eligible, allocated, lambda a: {"F": "Female", "M": "Male"}[a.gender]),
            "cohort": _rates(eligible, allocated, lambda a: {"new": "New entrants", "continuing": "Continuing", "final": "Final year", "cmul": "College of Medicine"}[a.group]),
            "region": _rates(eligible, allocated, lambda a: region_label(a.region_band)),
            "financial": _rates(eligible, allocated, lambda a: FIN_LABELS.get(a.financial_tier, str(a.financial_tier))),
            "merit": _rates(eligible, allocated, merit_q),
            "faculty": _rates(eligible, allocated, lambda a: a.faculty),
        },
        "cohorts": [c.__dict__ for c in result.cohorts],
    }


def compare(applicants: Iterable[Applicant], halls: Iterable[Hall], policies: list[Policy], seed: str, sensitivity_seeds: int = 3) -> list[dict]:
    applicants = list(applicants)
    halls = list(halls)
    return [evaluate(applicants, halls, p, seed, sensitivity_seeds) for p in policies]
