"""The allocation pipeline.

Stages, in order:
  1. eligibility gates
  2. merit percentiles within department and level
  3. per segment (gender and campus): reserved pools
  4. cohort capacity
  5. priority, bands and lottery inside each cohort
  6. spillover of unused cohort beds
  7. hall matching by serial dictatorship
  8. waitlists and manifest

Every function here is deterministic given the same inputs and seed.
"""
from __future__ import annotations

import math
from collections import defaultdict
from typing import Iterable, Optional

from . import lottery
from .models import (
    AllocationResult,
    Applicant,
    CohortReport,
    Explanation,
    GROUP_CMUL,
    Hall,
)
from .policy import Policy

ENGINE_VERSION = "2.0.0"


# ---------------------------------------------------------------- helpers

def percentiles(values: dict[str, float]) -> dict[str, float]:
    """Mid rank percentile in (0, 1). Ties share the average rank."""
    n = len(values)
    if n == 0:
        return {}
    ordered = sorted(values.items(), key=lambda kv: kv[1])
    out: dict[str, float] = {}
    i = 0
    while i < n:
        j = i
        while j + 1 < n and ordered[j + 1][1] == ordered[i][1]:
            j += 1
        mid = (i + j) / 2 + 0.5        # average one based rank minus a half
        for k in range(i, j + 1):
            out[ordered[k][0]] = mid / n
        i = j + 1
    return out


def apportion(total: int, weights: dict[str, float]) -> dict[str, int]:
    """Largest remainder apportionment of an integer total."""
    keys = [k for k, w in weights.items() if w > 0]
    if total <= 0 or not keys:
        return {k: 0 for k in weights}
    s = sum(weights[k] for k in keys)
    raw = {k: total * weights[k] / s for k in keys}
    base = {k: math.floor(v) for k, v in raw.items()}
    left = total - sum(base.values())
    for k in sorted(keys, key=lambda k: (-(raw[k] - base[k]), k))[:left]:
        base[k] += 1
    return {k: base.get(k, 0) for k in weights}


def check_gates(a: Applicant, policy: Policy) -> list[str]:
    g = policy.gates
    reasons = []
    if g.require_registration and not a.registered:
        reasons.append("not_registered")
    if g.require_within_duration and not a.within_duration:
        reasons.append("beyond_programme_duration")
    if g.sanction_lookback_sessions and a.sanction_sessions_ago is not None and a.sanction_sessions_ago < g.sanction_lookback_sessions:
        reasons.append("recent_serious_sanction")
    if g.exclude_private_hostel_residents and a.excluded_hostel:
        reasons.append("resident_in_excluded_hostel")
    if g.require_academic_standing and not a.standing_ok:
        reasons.append("below_academic_standing")
    return reasons


def merit_percentiles(applicants: list[Applicant], min_size: int) -> dict[str, float]:
    """Percentile within department and level; small groups pool at faculty level."""
    by_dept: dict[tuple, list[Applicant]] = defaultdict(list)
    for a in applicants:
        by_dept[(a.faculty, a.department, a.level, a.new_entrant)].append(a)
    groups: dict[tuple, list[Applicant]] = defaultdict(list)
    for (fac, dept, level, new), members in by_dept.items():
        key = (fac, dept, level, new) if len(members) >= min_size else (fac, "*", level, new)
        groups[key].extend(members)
    out: dict[str, float] = {}
    for members in groups.values():
        out.update(percentiles({a.id: a.merit_raw for a in members}))
    return out


# ---------------------------------------------------------------- main

def allocate(
    applicants: Iterable[Applicant],
    halls: Iterable[Hall],
    policy: Policy,
    revealed_seed: str,
    seed_commitment: Optional[str] = None,
    input_hash_override: Optional[str] = None,
) -> AllocationResult:
    """Run one allocation.

    input_hash_override exists for the simulator only (to hold lottery tickets
    fixed while perturbing data, and to skip rehashing). Official runs never pass it.
    """
    applicants = list(applicants)
    halls = list(halls)
    if seed_commitment is not None and not lottery.verify_commitment(revealed_seed, seed_commitment):
        raise ValueError("revealed seed does not match the published commitment")
    ids = [a.id for a in applicants]
    if len(ids) != len(set(ids)):
        raise ValueError("applicant ids must be unique")

    input_hash = input_hash_override or lottery.snapshot_hash(applicants, halls)
    fseed = lottery.final_seed(revealed_seed, input_hash)
    tickets = {a.id: lottery.ticket(fseed, a.id) for a in applicants}

    ex: dict[str, Explanation] = {a.id: Explanation(applicant_id=a.id, status="waitlisted", ticket=tickets[a.id]) for a in applicants}

    # 1. gates
    eligible: list[Applicant] = []
    for a in applicants:
        reasons = check_gates(a, policy)
        if reasons:
            ex[a.id].status = "ineligible"
            ex[a.id].reasons = reasons
            ex[a.id].ticket = None
        else:
            eligible.append(a)

    # 2. merit
    merit = merit_percentiles(eligible, policy.cohorts.min_department_size)
    for a in eligible:
        ex[a.id].merit_pct = round(merit[a.id], 6)

    # Segments: gender and campus. Beds in a segment serve only that segment.
    seg_beds: dict[str, int] = defaultdict(int)
    seg_halls: dict[str, list[Hall]] = defaultdict(list)
    for h in halls:
        seg = f"{h.gender}/{h.campus}"
        seg_beds[seg] += h.capacity
        seg_halls[seg].append(h)
    seg_members: dict[str, list[Applicant]] = defaultdict(list)
    for a in eligible:
        seg = f"{a.gender}/{a.campus}"
        ex[a.id].segment = seg
        seg_members[seg].append(a)
    for seg, members in seg_members.items():
        if seg not in seg_beds:
            for a in members:
                ex[a.id].reasons.append("no_halls_for_segment")

    selected: dict[str, list[tuple[float, str, str]]] = defaultdict(list)  # seg -> (order key, applicant, route)
    waitlists: dict[str, list[str]] = {}
    cohort_reports: list[CohortReport] = []
    pool_reports: dict[str, dict] = {}
    w = policy.weights
    wsum = w.merit + w.need
    nsum = (w.need_region + w.need_financial) or 1.0

    for seg in sorted(seg_beds):
        beds = seg_beds[seg]
        members = seg_members.get(seg, [])
        taken: set[str] = set()

        # 3. reserved pools
        pool_used = 0
        pool_report = {}
        pool_order = 0
        for pool in policy.pools:
            if not pool.enabled:
                continue
            cap = math.floor(pool.share_of_beds * beds)
            cands = [a for a in members if pool.id in a.pools and a.id not in taken]
            cands.sort(key=lambda a: lottery.ticket(fseed, a.id, scope=f"pool:{pool.id}"))
            winners = cands[:cap]
            for a in winners:
                taken.add(a.id)
                ex[a.id].route = f"pool:{pool.id}"
                selected[seg].append((-1.0 + pool_order * 1e-6, a.id, f"pool:{pool.id}"))
                pool_order += 1
            for a in cands[cap:]:
                ex[a.id].reasons.append(f"pool_{pool.id}_full")
            pool_used += len(winners)
            pool_report[pool.id] = {"capacity": cap, "members": len(cands), "allocated": len(winners)}
        pool_reports[seg] = pool_report
        remaining = beds - pool_used

        # 4. cohort capacity
        general = [a for a in members if a.id not in taken]
        by_group: dict[str, list[Applicant]] = defaultdict(list)
        for a in general:
            by_group[a.group].append(a)
        groups = sorted(by_group)
        if seg.endswith("/cmul") or policy.cohorts.mode == "proportional":
            cohort_w = {g: float(len(by_group[g])) for g in groups}
        else:
            cohort_w = {g: policy.cohorts.shares.get(g, 0.0) for g in groups}
            if sum(cohort_w.values()) <= 0:
                cohort_w = {g: float(len(by_group[g])) for g in groups}
        caps = apportion(remaining, cohort_w)

        # 5. priority, bands, lottery
        cohort_wait: dict[str, list[str]] = {}
        cohort_selected: dict[str, list[str]] = {}
        spare = remaining
        for g in groups:
            cohort = by_group[g]
            cname = f"{seg}/{g}"
            cap = caps.get(g, 0)
            need_raw = {a.id: (w.need_region * a.region_band + w.need_financial * a.financial_tier) / nsum for a in cohort}
            need_pct = percentiles(need_raw)
            mpct = percentiles({a.id: merit[a.id] for a in cohort})
            prio = {a.id: (w.merit * mpct[a.id] + w.need * need_pct[a.id]) / wsum for a in cohort}
            ranked = sorted(cohort, key=lambda a: (-prio[a.id], tickets[a.id]))
            n = len(ranked)
            for i, a in enumerate(ranked):
                e = ex[a.id]
                e.cohort = cname
                e.need_index = round(need_raw[a.id], 6)
                e.need_pct = round(need_pct[a.id], 6)
                e.priority = round(prio[a.id], 6)
                e.rank_in_cohort = i + 1
                e.cohort_size = n
                e.cohort_capacity = cap

            g_count = min(n, math.floor(policy.bands.guaranteed_share * cap))
            guaranteed = ranked[:g_count]
            depth = policy.bands.lottery_depth
            lot_end = n if depth is None else min(n, max(cap, math.ceil(depth * cap)))
            pool_l = sorted(ranked[g_count:lot_end], key=lambda a: tickets[a.id])
            seats = cap - g_count
            winners = pool_l[:seats]
            losers = pool_l[seats:]
            below = ranked[lot_end:]

            for a in guaranteed:
                ex[a.id].route = "guaranteed"
            for a in winners:
                ex[a.id].route = "lottery_won"
            for a in losers:
                ex[a.id].route = "lottery_lost"
            for a in below:
                ex[a.id].route = "below_lottery"
            chosen = [a.id for a in guaranteed] + [a.id for a in winners]
            cohort_selected[g] = chosen
            cohort_wait[g] = [a.id for a in losers] + [a.id for a in below]
            spare -= len(chosen)
            cutoff = prio[guaranteed[-1].id] if guaranteed else None
            for a in cohort:
                ex[a.id].guaranteed_cutoff = round(cutoff, 6) if cutoff is not None else None
            cohort_reports.append(CohortReport(
                cohort=cname, applicants=n, capacity=cap, guaranteed=len(guaranteed),
                lottery_entrants=len(pool_l), lottery_winners=len(winners), spillover_in=0,
                guaranteed_cutoff=round(cutoff, 6) if cutoff is not None else None,
                lottery_floor=round(prio[ranked[lot_end - 1].id], 6) if lot_end > g_count else None,
            ))

        # 6. spillover: unused beds go to waitlisted applicants across cohorts by relative position
        merged = []
        for g, lst in cohort_wait.items():
            size = max(1, len(lst))
            for pos, aid in enumerate(lst):
                merged.append(((pos + 1) / size, tickets[aid], aid, g))
        merged.sort()
        spill = merged[: max(0, spare)]
        rest = merged[max(0, spare):]
        report_by_name = {r.cohort: r for r in cohort_reports}
        for _, _, aid, g in spill:
            ex[aid].route = "spillover"
            cohort_selected[g].append(aid)
            report_by_name[f"{seg}/{g}"].spillover_in += 1

        # interleave cohorts by relative position for matching order
        for g, lst in cohort_selected.items():
            size = max(1, len(lst))
            for pos, aid in enumerate(lst):
                selected[seg].append(((pos + 0.5) / size, aid, ex[aid].route))
        waitlists[seg] = [aid for _, _, aid, _ in rest]
        for pos, aid in enumerate(waitlists[seg]):
            ex[aid].waitlist_position = pos + 1

    # 7. hall matching, serial dictatorship
    by_id = {a.id: a for a in applicants}
    left = {h.id: h.capacity for h in halls}
    assignments: dict[str, str] = {}
    for seg, entries in selected.items():
        hall_ids = [h.id for h in sorted(seg_halls[seg], key=lambda h: h.id)]
        entries.sort(key=lambda t: (t[0], tickets[t[1]]))
        for _, aid, _ in entries:
            a = by_id[aid]
            choice = next((hid for hid in a.hall_prefs if hid in left and hid in hall_ids and left[hid] > 0), None)
            outside = False
            if choice is None:
                # Any compatible hall with space, the one with most beds left first.
                open_halls = sorted((hid for hid in hall_ids if left[hid] > 0), key=lambda hid: (-left[hid], hid))
                if not open_halls:   # cannot happen while capacity sums hold; guard anyway
                    ex[aid].status = "waitlisted"
                    continue
                choice = open_halls[0]
                outside = True
            left[choice] -= 1
            assignments[aid] = choice
            e = ex[aid]
            e.status = "allocated"
            e.hall_id = choice
            e.outside_preferences = outside
            e.waitlist_position = None

    # 8. manifest
    outcome_lines = sorted(f"{aid}:{assignments.get(aid, '')}:{ex[aid].status}" for aid in ex)
    manifest = {
        "engine_version": ENGINE_VERSION,
        "policy_name": policy.name,
        "policy_hash": policy.hash(),
        "input_hash": input_hash,
        "seed_commitment": seed_commitment or lottery.commit(revealed_seed),
        "revealed_seed": revealed_seed,
        "final_seed": fseed,
        "applicants": len(applicants),
        "eligible": len(eligible),
        "beds": sum(h.capacity for h in halls),
        "allocated": len(assignments),
        "outcome_hash": lottery.sha256_hex("\n".join(outcome_lines)),
    }
    return AllocationResult(
        explanations=ex,
        hall_assignments=assignments,
        waitlists=waitlists,
        cohorts=cohort_reports,
        pools=pool_reports,
        manifest=manifest,
    )
