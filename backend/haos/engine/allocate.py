"""The v3 allocation pipeline.

Stages, in order:
  1. eligibility gates, including the academic threshold
  2. entries from the need grid (location band by financial level, plus welfare)
  3. one weighted draw order per segment (gender and campus)
  4. reps pool: the first reps in the draw order, up to the pool share
  5. optional year group shares, each filled down the same order
  6. general beds down the order
  7. squatter places for the next students in the order
  8. waiting list: squatters first, then everyone else in order
  9. hall matching by serial dictatorship in draw order
 10. manifest

Every function here is deterministic given the same inputs and seed.
"""
from __future__ import annotations

import math
from collections import defaultdict
from typing import Iterable, Optional

from . import lottery
from .models import AllocationResult, Applicant, Explanation, Hall, SegmentReport
from .policy import Policy

ENGINE_VERSION = "3.0.0"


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
    if g.exclude_private_hostel_residents and a.excluded_hostel:
        reasons.append("resident_in_excluded_hostel")
    if g.min_cgpa is not None and not (a.new_entrant and g.freshers_exempt):
        if a.cgpa is None:
            reasons.append("no_cgpa_record")
        elif a.cgpa < g.min_cgpa:
            reasons.append("below_academic_threshold")
    if g.sanction_lookback_sessions and a.sanction_sessions_ago is not None and a.sanction_sessions_ago < g.sanction_lookback_sessions:
        reasons.append("recent_serious_sanction")
    return reasons


def _match(order: list[str], halls: list[Hall], capacity: dict[str, int], by_id: dict[str, Applicant]) -> dict[str, tuple[str, bool]]:
    """Serial dictatorship: each student in order takes their highest ranked hall with space."""
    left = dict(capacity)
    hall_ids = [h.id for h in sorted(halls, key=lambda h: h.id)]
    out: dict[str, tuple[str, bool]] = {}
    for aid in order:
        a = by_id[aid]
        choice = next((hid for hid in a.hall_prefs if left.get(hid, 0) > 0), None)
        outside = False
        if choice is None:
            open_halls = sorted((hid for hid in hall_ids if left[hid] > 0), key=lambda hid: (-left[hid], hid))
            if not open_halls:
                continue
            choice = open_halls[0]
            outside = True
        left[choice] -= 1
        out[aid] = (choice, outside)
    return out


def allocate(
    applicants: Iterable[Applicant],
    halls: Iterable[Hall],
    policy: Policy,
    revealed_seed: str,
    seed_commitment: Optional[str] = None,
    input_hash_override: Optional[str] = None,
) -> AllocationResult:
    """Run one allocation.

    input_hash_override exists for the simulator only (to hold tickets fixed
    while changing data, and to skip rehashing). Official runs never pass it.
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
    by_id = {a.id: a for a in applicants}
    ex: dict[str, Explanation] = {}

    # 1 and 2. gates and entries
    eligible: list[Applicant] = []
    keys: dict[str, float] = {}
    tickets: dict[str, str] = {}
    for a in applicants:
        e = Explanation(applicant_id=a.id, status="waitlisted", segment=f"{a.gender}/{a.campus}", group=a.group,
                        location_band=a.location_band, finance_level=a.finance_level, welfare=a.welfare)
        ex[a.id] = e
        reasons = check_gates(a, policy)
        if reasons:
            e.status = "ineligible"
            e.reasons = reasons
            continue
        t = lottery.ticket(fseed, a.id)
        n = policy.grid.entries_for(a.location_band, a.finance_level, a.welfare)
        tickets[a.id] = t
        keys[a.id] = lottery.draw_key(t, n)
        e.entries = n
        e.ticket = t
        e.draw_key = round(keys[a.id], 12)
        eligible.append(a)

    seg_halls: dict[str, list[Hall]] = defaultdict(list)
    for h in halls:
        seg_halls[f"{h.gender}/{h.campus}"].append(h)
    seg_members: dict[str, list[Applicant]] = defaultdict(list)
    for a in eligible:
        seg_members[f"{a.gender}/{a.campus}"].append(a)
    for seg, members in seg_members.items():
        if seg not in seg_halls:
            for a in members:
                ex[a.id].reasons.append("no_halls_for_segment")

    assignments: dict[str, str] = {}
    squatter_assignments: dict[str, str] = {}
    waitlists: dict[str, list[str]] = {}
    reports: list[SegmentReport] = []

    for seg in sorted(seg_halls):
        shalls = seg_halls[seg]
        beds = sum(h.capacity for h in shalls)
        members = seg_members.get(seg, [])
        # 3. one draw order for the segment
        order = [a.id for a in sorted(members, key=lambda a: (-keys[a.id], tickets[a.id]))]
        for pos, aid in enumerate(order):
            e = ex[aid]
            e.draw_position = pos + 1
            e.segment_eligible = len(order)
            e.segment_beds = beds
        taken: dict[str, str] = {}      # applicant id to route, in the order places were given

        # 4. reps pool
        reps_cap = math.floor(policy.reps.share_of_beds * beds)
        reps = [aid for aid in order if by_id[aid].rep]
        for aid in reps[:reps_cap]:
            taken[aid] = "reps_pool"

        # 5. year group shares
        share_report: dict[str, dict] = {}
        if seg.endswith("/main"):
            for g, share in sorted(policy.cohorts.shares.items()):
                cap = math.floor(share * beds)
                got = 0
                for aid in order:
                    if got >= cap:
                        break
                    if aid not in taken and by_id[aid].group == g:
                        taken[aid] = "cohort_share"
                        got += 1
                share_report[g] = {"capacity": cap, "allocated": got}

        # 6. general beds down the order
        left = beds - len(taken)
        for aid in order:
            if left <= 0:
                break
            if aid not in taken:
                taken[aid] = "draw"
                left -= 1

        # 7. squatter places for the next students in order
        squat_cap = math.floor(policy.squatters.share_of_beds * beds)
        squatters: list[str] = []
        for aid in order:
            if len(squatters) >= squat_cap:
                break
            if aid not in taken:
                squatters.append(aid)

        # 8. waiting list: squatters first, then everyone else in order
        squat_set = set(squatters)
        rest = [aid for aid in order if aid not in taken and aid not in squat_set]
        waitlists[seg] = squatters + rest
        for pos, aid in enumerate(waitlists[seg]):
            ex[aid].waitlist_position = pos + 1
            ex[aid].route = "squatter" if aid in squat_set else "waitlist"

        # 9. hall matching in draw order; squatters matched to squatter places per hall
        bed_order = [aid for aid in order if aid in taken]
        for aid, (hid, outside) in _match(bed_order, shalls, {h.id: h.capacity for h in shalls}, by_id).items():
            assignments[aid] = hid
            e = ex[aid]
            e.status = "allocated"
            e.route = taken[aid]
            e.hall_id = hid
            e.outside_preferences = outside
        squat_caps = apportion(squat_cap, {h.id: float(h.capacity) for h in shalls})
        for aid, (hid, outside) in _match(squatters, shalls, squat_caps, by_id).items():
            squatter_assignments[aid] = hid
            e = ex[aid]
            e.status = "squatter"
            e.hall_id = hid
            e.outside_preferences = outside

        n_entries = [ex[aid].entries for aid in order]
        last_bed = max((ex[aid].draw_position for aid in bed_order if taken[aid] == "draw"), default=None)
        reports.append(SegmentReport(
            segment=seg, beds=beds, eligible=len(order),
            average_entries=round(sum(n_entries) / len(n_entries), 4) if n_entries else None,
            reps_capacity=reps_cap, reps_members=len(reps),
            reps_allocated=sum(1 for r in taken.values() if r == "reps_pool"),
            cohort_shares=share_report,
            draw_allocated=sum(1 for r in taken.values() if r == "draw"),
            squatter_capacity=squat_cap, squatters=len(squatters),
            waitlisted=len(rest), last_bed_position=last_bed,
        ))

    # 10. manifest
    outcome_lines = sorted(
        f"{aid}:{assignments.get(aid) or squatter_assignments.get(aid, '')}:{ex[aid].status}" for aid in ex
    )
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
        "squatters": len(squatter_assignments),
        "outcome_hash": lottery.sha256_hex("\n".join(outcome_lines)),
    }
    return AllocationResult(
        explanations=ex,
        hall_assignments=assignments,
        squatter_assignments=squatter_assignments,
        waitlists=waitlists,
        segments=reports,
        manifest=manifest,
    )
