"""Policy simulator: run several policies on the same data and compare outcomes."""
from __future__ import annotations

import random
from collections import defaultdict
from dataclasses import replace
from typing import Iterable

from .allocate import allocate
from .labels import FINANCE_LABELS, GROUP_LABELS, LOCATION_LABELS
from .models import FINANCE_LEVELS, Applicant, Hall
from .policy import Policy

# Kept for older imports.
FIN_LABELS = FINANCE_LABELS


def region_label(band: str) -> str:
    return LOCATION_LABELS.get(band, band)


def _rates(applicants: list[Applicant], allocated: set[str], squatters: set[str], key) -> list[dict]:
    tot: dict[str, int] = defaultdict(int)
    got: dict[str, int] = defaultdict(int)
    sq: dict[str, int] = defaultdict(int)
    for a in applicants:
        k = key(a)
        tot[k] += 1
        if a.id in allocated:
            got[k] += 1
        elif a.id in squatters:
            sq[k] += 1
    return [{"group": k, "applicants": tot[k], "allocated": got[k], "squatters": sq[k],
             "rate": round(got[k] / tot[k], 4) if tot[k] else 0.0} for k in sorted(tot)]


def _overstate(applicants: list[Applicant], share: float, seed: str) -> list[Applicant]:
    """A share of students who are not already high need claim one financial level higher than the truth."""
    rng = random.Random(seed)
    up = {FINANCE_LEVELS[i]: FINANCE_LEVELS[i + 1] for i in range(len(FINANCE_LEVELS) - 1)}
    return [replace(a, finance_level=up[a.finance_level]) if a.finance_level in up and rng.random() < share else a
            for a in applicants]


def evaluate(applicants: list[Applicant], halls: list[Hall], policy: Policy, seed: str, sensitivity_seeds: int = 3) -> dict:
    result = allocate(applicants, halls, policy, seed)
    allocated = result.allocated_ids
    squatters = set(result.squatter_assignments)
    everyone = applicants
    eligible = [a for a in applicants if result.explanations[a.id].status != "ineligible"]

    by_route: dict[str, int] = defaultdict(int)
    for aid in allocated:
        by_route[result.explanations[aid].route or "unknown"] += 1

    by_id = {a.id: a for a in applicants}
    first_choice = sum(1 for aid, hid in result.hall_assignments.items() if by_id[aid].hall_prefs[:1] == [hid])
    outside = sum(1 for aid in allocated if result.explanations[aid].outside_preferences)

    # Chance: share of the allocated set that changes when only the seed changes.
    churn = []
    for i in range(sensitivity_seeds):
        alt = allocate(applicants, halls, policy, f"{seed}:alt:{i}", input_hash_override=result.manifest["input_hash"]).allocated_ids
        if allocated:
            churn.append(1 - len(allocated & alt) / len(allocated))
    # Gaming: one in ten students who are not high need overstate their finances by one level.
    # Same seed, so the change is the effect of the false claims alone.
    gamed = _overstate(applicants, 0.10, f"{seed}:gaming")
    gamed_res = allocate(gamed, halls, policy, seed, input_hash_override=result.manifest["input_hash"])
    gamed_ids = {a.id for a, b in zip(applicants, gamed) if a.finance_level != b.finance_level}
    gamers_gain = None
    if gamed_ids:
        before = sum(1 for aid in gamed_ids if aid in allocated) / len(gamed_ids)
        after = sum(1 for aid in gamed_ids if aid in gamed_res.allocated_ids) / len(gamed_ids)
        gamers_gain = round(after - before, 4)
    misreport_churn = 1 - len(allocated & gamed_res.allocated_ids) / len(allocated) if allocated else None

    def cell(a: Applicant) -> str:
        return f"{LOCATION_LABELS[a.location_band]}, {FINANCE_LABELS[a.finance_level].lower()}"

    return {
        "policy": policy.model_dump(mode="json"),
        "policy_hash": policy.hash(),
        "manifest": result.manifest,
        "summary": {
            "applicants": len(applicants),
            "eligible": len(eligible),
            "allocated": len(allocated),
            "squatters": len(squatters),
            "ineligible": len(applicants) - len(eligible),
            "first_choice_share": round(first_choice / len(allocated), 4) if allocated else 0,
            "outside_preferences": outside,
            "seed_sensitivity": round(sum(churn) / len(churn), 4) if churn else None,
            "misreport_sensitivity": round(misreport_churn, 4) if misreport_churn is not None else None,
            "misreport_gain": gamers_gain,
            "routes": dict(by_route),
        },
        # Rates are over every applicant, so the academic threshold shows as a lower rate.
        "breakdowns": {
            "location": _rates(everyone, allocated, squatters, lambda a: LOCATION_LABELS[a.location_band]),
            "finance": _rates(everyone, allocated, squatters, lambda a: FINANCE_LABELS[a.finance_level]),
            "cell": _rates(everyone, allocated, squatters, cell),
            "cohort": _rates(everyone, allocated, squatters, lambda a: GROUP_LABELS[a.group]),
            "welfare": _rates(everyone, allocated, squatters, lambda a: "Welfare case" if a.welfare else "No welfare case"),
            "rep": _rates(everyone, allocated, squatters, lambda a: "Student representative" if a.rep else "Not a representative"),
            "gender": _rates(everyone, allocated, squatters, lambda a: {"F": "Female", "M": "Male"}[a.gender]),
            "faculty": _rates(everyone, allocated, squatters, lambda a: a.faculty),
        },
        "segments": [s.__dict__ for s in result.segments],
    }


def compare(applicants: Iterable[Applicant], halls: Iterable[Hall], policies: list[Policy], seed: str, sensitivity_seeds: int = 3) -> list[dict]:
    applicants = list(applicants)
    halls = list(halls)
    return [evaluate(applicants, halls, p, seed, sensitivity_seeds) for p in policies]
