"""Business logic shared by the API routes."""
from __future__ import annotations

import hashlib
import json
import math
import random
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.orm import Session

from ..engine import Applicant, Hall, Policy, allocate
from ..engine import lottery
from .orm import (
    ApplicantRow,
    AppealRow,
    AuditTaskRow,
    BedRow,
    CaseRow,
    DiscretionRow,
    HallRow,
    LogRow,
    OfferRow,
    OutcomeRow,
    PolicyRow,
    RunRow,
    Setting,
    WaitlistRow,
)

SESSION_DAYS = 270
ACTIVE_OFFER = ("offered", "accepted", "checked_in")


class ServiceError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


# ---------------------------------------------------------------- clock
# The demo clock lets an administrator move time forward to watch deadlines pass.

def _setting(db: Session, key: str, default: str = "") -> str:
    row = db.get(Setting, key)
    return row.value if row else default


def _set(db: Session, key: str, value: str) -> None:
    row = db.get(Setting, key)
    if row:
        row.value = value
    else:
        db.add(Setting(key=key, value=value))


def now(db: Session) -> datetime:
    offset = float(_setting(db, "clock_offset_days", "0"))
    return datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0) + timedelta(days=offset)


def advance_clock(db: Session, days: float, actor: str) -> datetime:
    offset = float(_setting(db, "clock_offset_days", "0")) + days
    _set(db, "clock_offset_days", str(offset))
    log(db, actor, "clock_advanced", {"days": days})
    return now(db)


# ---------------------------------------------------------------- audit log

def log(db: Session, actor: str, action: str, payload: dict) -> LogRow:
    last = db.execute(select(LogRow).order_by(LogRow.id.desc()).limit(1)).scalar_one_or_none()
    prev = last.hash if last else "0" * 64
    at = now(db)
    body = json.dumps({"at": at.isoformat(), "actor": actor, "action": action, "payload": payload, "prev": prev},
                      sort_keys=True, separators=(",", ":"), default=str)
    row = LogRow(at=at, actor=actor, action=action, payload=json.loads(json.dumps(payload, default=str)),
                 prev_hash=prev, hash=hashlib.sha256(body.encode()).hexdigest())
    db.add(row)
    db.flush()
    return row


def verify_log(db: Session) -> dict:
    prev = "0" * 64
    count = 0
    for row in db.execute(select(LogRow).order_by(LogRow.id)).scalars():
        body = json.dumps({"at": row.at.isoformat(), "actor": row.actor, "action": row.action, "payload": row.payload, "prev": prev},
                          sort_keys=True, separators=(",", ":"), default=str)
        if row.prev_hash != prev or hashlib.sha256(body.encode()).hexdigest() != row.hash:
            return {"valid": False, "entries": count, "broken_at": row.id}
        prev = row.hash
        count += 1
    return {"valid": True, "entries": count, "head": prev}


# ---------------------------------------------------------------- conversions

def to_engine_applicant(r: ApplicantRow, extra_pools: Optional[set[str]] = None) -> Applicant:
    pools = list(r.pools or [])
    if extra_pools:
        pools = sorted(set(pools) | extra_pools)
    return Applicant(
        id=r.id, gender=r.gender, campus=r.campus, faculty=r.faculty, department=r.department,
        level=r.level, new_entrant=r.new_entrant, final_year=r.final_year, merit_raw=r.merit_raw,
        region_band=r.region_band, financial_tier=r.financial_tier, registered=r.registered,
        within_duration=r.within_duration, sanction_sessions_ago=r.sanction_sessions_ago,
        excluded_hostel=r.excluded_hostel, standing_ok=r.standing_ok, pools=pools,
        hall_prefs=list(r.hall_prefs or []), accept_any_hall=r.accept_any_hall,
    )


def to_engine_hall(h: HallRow) -> Hall:
    return Hall(id=h.id, name=h.name, gender=h.gender, campus=h.campus, capacity=h.capacity, price=h.price)


def engine_inputs(db: Session) -> tuple[list[Applicant], list[Hall]]:
    discretion = {d.applicant_id for d in db.execute(select(DiscretionRow)).scalars()}
    rows = db.execute(select(ApplicantRow).where(ApplicantRow.applied.is_(True)).order_by(ApplicantRow.id)).scalars()
    apps = [to_engine_applicant(r, {"discretion"} if r.id in discretion else None) for r in rows]
    halls = [to_engine_hall(h) for h in db.execute(select(HallRow).order_by(HallRow.id)).scalars()]
    return apps, halls


def policy_from_row(row: PolicyRow) -> Policy:
    return Policy.model_validate(row.body)


def save_policy(db: Session, policy: Policy, actor: str) -> PolicyRow:
    row = PolicyRow(name=policy.name, body=policy.model_dump(mode="json"), hash=policy.hash(), created_at=now(db))
    db.add(row)
    db.flush()
    log(db, actor, "policy_saved", {"policy_id": row.id, "name": policy.name, "hash": row.hash})
    return row


# ---------------------------------------------------------------- runs

def current_run(db: Session) -> Optional[RunRow]:
    return db.execute(select(RunRow).order_by(RunRow.id.desc()).limit(1)).scalar_one_or_none()


def executed_run(db: Session) -> Optional[RunRow]:
    return db.execute(select(RunRow).where(RunRow.status == "executed").order_by(RunRow.id.desc()).limit(1)).scalar_one_or_none()


def commit_run(db: Session, policy_id: int, actor: str) -> RunRow:
    if executed_run(db):
        raise ServiceError("An allocation has already run this session. Reset the demo to run again.", 409)
    pol = db.get(PolicyRow, policy_id)
    if not pol:
        raise ServiceError("Policy not found", 404)
    pending = db.execute(select(RunRow).where(RunRow.status == "committed")).scalars().all()
    for r in pending:
        db.delete(r)
    pol.frozen = True
    seed = lottery.new_seed()
    run = RunRow(policy_id=pol.id, status="committed", seed_secret=seed, seed_commitment=lottery.commit(seed), committed_at=now(db))
    db.add(run)
    db.flush()
    log(db, actor, "policy_frozen_and_seed_committed",
        {"run_id": run.id, "policy_id": pol.id, "policy_hash": pol.hash, "seed_commitment": run.seed_commitment})
    return run


def _free_beds(db: Session) -> dict[str, list[int]]:
    occupied = {b for (b,) in db.execute(select(OfferRow.bed_id).where(OfferRow.status.in_(ACTIVE_OFFER)))}
    out: dict[str, list[int]] = {}
    for bed in db.execute(select(BedRow).order_by(BedRow.hall_id, BedRow.id)).scalars():
        if bed.id not in occupied:
            out.setdefault(bed.hall_id, []).append(bed.id)
    return out


def _tag() -> str:
    alphabet = "ACDEFGHJKMNPQRTUVWXY3479"
    return "".join(secrets.choice(alphabet) for _ in range(6))


def execute_run(db: Session, run_id: int, actor: str) -> RunRow:
    run = db.get(RunRow, run_id)
    if not run or run.status != "committed":
        raise ServiceError("Run must be committed before it can execute", 409)
    policy = policy_from_row(db.get(PolicyRow, run.policy_id))
    apps, halls = engine_inputs(db)
    result = allocate(apps, halls, policy, run.seed_secret, seed_commitment=run.seed_commitment)
    t = now(db)

    db.execute(insert(OutcomeRow), [
        {"run_id": run.id, "applicant_id": aid, "status": e.status, "hall_id": e.hall_id, "explanation": e.to_dict()}
        for aid, e in result.explanations.items()
    ])
    wl = []
    for seg, ids in result.waitlists.items():
        for pos, aid in enumerate(ids):
            wl.append({"run_id": run.id, "segment": seg, "position": pos + 1, "applicant_id": aid, "status": "waiting"})
    if wl:
        db.execute(insert(WaitlistRow), wl)

    free = _free_beds(db)
    deadline = t + timedelta(days=policy.occupancy.offer_days)
    offers = []
    for aid, hid in sorted(result.hall_assignments.items()):
        bed = free[hid].pop(0)
        offers.append({
            "run_id": run.id, "applicant_id": aid, "bed_id": bed, "hall_id": hid, "source": "initial",
            "status": "offered", "tag_code": _tag(), "created_at": t, "offer_deadline": deadline,
            "outside_preferences": result.explanations[aid].outside_preferences,
        })
    db.execute(insert(OfferRow), offers)

    run.status = "executed"
    run.executed_at = t
    run.manifest = result.manifest
    run.report = {
        "cohorts": [c.__dict__ for c in result.cohorts],
        "pools": result.pools,
        "halls": {h.id: sum(1 for x in result.hall_assignments.values() if x == h.id) for h in halls},
    }
    log(db, actor, "allocation_executed", {"run_id": run.id, **{k: result.manifest[k] for k in ("policy_hash", "input_hash", "seed_commitment", "revealed_seed", "outcome_hash", "allocated")}})
    return run


def snapshot(db: Session) -> dict:
    apps, halls = engine_inputs(db)
    return {
        "applicants": sorted((a.canonical() for a in apps), key=lambda d: d["id"]),
        "halls": sorted((h.canonical() for h in halls), key=lambda d: d["id"]),
    }


# ---------------------------------------------------------------- offers lifecycle

def _policy_for_run(db: Session, run: RunRow) -> Policy:
    return policy_from_row(db.get(PolicyRow, run.policy_id))


def _bed_price(db: Session, offer: OfferRow) -> int:
    return db.get(HallRow, offer.hall_id).price


def accept_offer(db: Session, offer: OfferRow, actor: str) -> OfferRow:
    if offer.status != "offered":
        raise ServiceError("This offer can no longer be accepted")
    t = now(db)
    if t > offer.offer_deadline:
        raise ServiceError("The acceptance deadline has passed")
    policy = _policy_for_run(db, db.get(RunRow, offer.run_id))
    offer.status = "accepted"
    offer.accepted_at = t
    offer.arrival_deadline = t + timedelta(days=policy.occupancy.arrival_days)
    log(db, actor, "offer_accepted", {"offer_id": offer.id, "applicant_id": offer.applicant_id})
    return offer


def decline_offer(db: Session, offer: OfferRow, actor: str) -> OfferRow:
    if offer.status != "offered":
        raise ServiceError("Only an open offer can be declined")
    _end(db, offer, "declined", "declined_by_student")
    log(db, actor, "offer_declined", {"offer_id": offer.id})
    reoffer(db, offer, actor)
    return offer


def release_offer(db: Session, offer: OfferRow, actor: str) -> OfferRow:
    if offer.status not in ("accepted", "checked_in"):
        raise ServiceError("Only an accepted bed can be released")
    policy = _policy_for_run(db, db.get(RunRow, offer.run_id))
    price = _bed_price(db, offer)
    t = now(db)
    start = offer.checked_in_at or t
    used = max(0.0, (t - start).days / SESSION_DAYS)
    refund = int(round(price * max(0.0, 1 - used) * (1 - policy.occupancy.release_fee_share), -2))
    _end(db, offer, "released", "released_by_student")
    offer.refund = refund
    log(db, actor, "bed_released", {"offer_id": offer.id, "refund": refund})
    reoffer(db, offer, actor)
    return offer


def check_in(db: Session, offer: OfferRow, tag_code: str, actor: str) -> OfferRow:
    if offer.status != "accepted":
        raise ServiceError("This student has not accepted a bed in this hall, or has already checked in")
    if tag_code.strip().upper() != offer.tag_code:
        log(db, actor, "check_in_failed", {"offer_id": offer.id, "reason": "tag_mismatch"})
        raise ServiceError("The bed tag code does not match. Ask the student to open their bed tag in the portal.")
    offer.status = "checked_in"
    offer.checked_in_at = now(db)
    log(db, actor, "checked_in", {"offer_id": offer.id, "hall_id": offer.hall_id})
    return offer


def _end(db: Session, offer: OfferRow, status: str, reason: str) -> None:
    offer.status = status
    offer.ended_at = now(db)
    offer.end_reason = reason


def reoffer(db: Session, freed: OfferRow, actor: str) -> Optional[OfferRow]:
    """Offer the freed bed to the next waiting applicant of the same gender and campus."""
    hall = db.get(HallRow, freed.hall_id)
    seg = f"{hall.gender}/{hall.campus}"
    entry = db.execute(
        select(WaitlistRow).where(WaitlistRow.run_id == freed.run_id, WaitlistRow.segment == seg, WaitlistRow.status == "waiting")
        .order_by(WaitlistRow.position).limit(1)
    ).scalar_one_or_none()
    if not entry:
        return None
    run = db.get(RunRow, freed.run_id)
    policy = _policy_for_run(db, run)
    t = now(db)
    applicant = db.get(ApplicantRow, entry.applicant_id)
    offer = OfferRow(
        run_id=run.id, applicant_id=entry.applicant_id, bed_id=freed.bed_id, hall_id=freed.hall_id, source="reoffer",
        status="offered", tag_code=_tag(), created_at=t, offer_deadline=t + timedelta(days=policy.occupancy.offer_days),
        outside_preferences=hall.id not in (applicant.hall_prefs or []),
    )
    db.add(offer)
    entry.status = "offered"
    db.flush()
    log(db, actor, "bed_reoffered", {"bed_id": freed.bed_id, "from_offer": freed.id, "to_offer": offer.id, "waitlist_position": entry.position})
    return offer


def process_deadlines(db: Session, actor: str) -> dict:
    """Lapse unanswered offers, revoke beds with no arrival, and reoffer every freed bed."""
    t = now(db)
    lapsed = db.execute(select(OfferRow).where(OfferRow.status == "offered", OfferRow.offer_deadline < t)).scalars().all()
    no_show = db.execute(select(OfferRow).where(OfferRow.status == "accepted", OfferRow.arrival_deadline < t)).scalars().all()
    reoffered = 0
    for o in lapsed:
        _end(db, o, "lapsed", "not_accepted_by_deadline")
    for o in no_show:
        _end(db, o, "revoked", "no_arrival_by_deadline")
    db.flush()
    for o in list(lapsed) + list(no_show):
        if reoffer(db, o, actor):
            reoffered += 1
    summary = {"lapsed": len(lapsed), "revoked_no_arrival": len(no_show), "reoffered": reoffered}
    log(db, actor, "deadlines_processed", summary)
    return summary


# ---------------------------------------------------------------- audits and cases

def generate_audit_round(db: Session, actor: str) -> dict:
    run = executed_run(db)
    if not run:
        raise ServiceError("Run an allocation first", 409)
    policy = _policy_for_run(db, run)
    last_round = db.execute(select(func.max(AuditTaskRow.round))).scalar() or 0
    rnd = last_round + 1
    seed = lottery.sha256_hex(f"{run.manifest['final_seed']}:audit:{rnd}")
    rng = random.Random(seed)
    t = now(db)
    created = 0
    per_hall: dict[str, int] = {}
    occupied = db.execute(select(OfferRow).where(OfferRow.status == "checked_in").order_by(OfferRow.hall_id, OfferRow.id)).scalars().all()
    by_hall: dict[str, list[OfferRow]] = {}
    for o in occupied:
        by_hall.setdefault(o.hall_id, []).append(o)
    rows = []
    for hid, offers in sorted(by_hall.items()):
        k = max(1, math.ceil(policy.occupancy.audit_rate * len(offers)))
        sample = rng.sample(offers, min(k, len(offers)))
        per_hall[hid] = len(sample)
        for o in sample:
            rows.append({"round": rnd, "hall_id": hid, "offer_id": o.id, "status": "pending", "created_at": t})
    if rows:
        db.execute(insert(AuditTaskRow), rows)
        created = len(rows)
    log(db, actor, "audit_round_generated", {"round": rnd, "seed": seed, "tasks": created})
    return {"round": rnd, "seed": seed, "tasks": created, "per_hall": per_hall}


def record_audit(db: Session, task: AuditTaskRow, finding: str, note: str, actor: str) -> AuditTaskRow:
    if task.status != "pending":
        raise ServiceError("This audit has already been recorded")
    if finding not in ("present", "absent", "other_person"):
        raise ServiceError("Finding must be present, absent or other_person")
    task.status = "done"
    task.finding = finding
    task.note = note or None
    task.recorded_at = now(db)
    offer = db.get(OfferRow, task.offer_id)
    log(db, actor, "audit_recorded", {"task_id": task.id, "offer_id": offer.id, "finding": finding})
    if finding == "other_person":
        _open_case(db, offer, "other_person", f"Audit round {task.round}: another person found in the bed. {note or ''}".strip(), actor)
    elif finding == "absent":
        policy = _policy_for_run(db, db.get(RunRow, offer.run_id))
        absences = db.execute(select(func.count()).select_from(AuditTaskRow).where(
            AuditTaskRow.offer_id == offer.id, AuditTaskRow.finding == "absent")).scalar()
        if absences >= policy.occupancy.absences_before_case:
            _open_case(db, offer, "repeated_absence", f"Absent at {absences} audits.", actor)
    return task


def _open_case(db: Session, offer: OfferRow, kind: str, detail: str, actor: str) -> CaseRow:
    existing = db.execute(select(CaseRow).where(CaseRow.offer_id == offer.id, CaseRow.status == "open")).scalar_one_or_none()
    if existing:
        existing.detail += f"\n{detail}"
        return existing
    case = CaseRow(offer_id=offer.id, applicant_id=offer.applicant_id, kind=kind, status="open", detail=detail, opened_at=now(db))
    db.add(case)
    db.flush()
    log(db, actor, "case_opened", {"case_id": case.id, "offer_id": offer.id, "kind": kind})
    return case


def resolve_case(db: Session, case: CaseRow, decision: str, note: str, actor: str) -> CaseRow:
    if case.status != "open":
        raise ServiceError("Case already resolved")
    if decision not in ("dismissed", "confirmed"):
        raise ServiceError("Decision must be dismissed or confirmed")
    case.status = decision
    case.resolved_at = now(db)
    case.resolution_note = note or None
    if decision == "confirmed":
        offer = db.get(OfferRow, case.offer_id)
        if offer.status in ACTIVE_OFFER:
            _end(db, offer, "revoked", f"case_{case.kind}")
            db.flush()
            reoffer(db, offer, actor)
        applicant = db.get(ApplicantRow, case.applicant_id)
        applicant.sanction_sessions_ago = 0
    log(db, actor, "case_resolved", {"case_id": case.id, "decision": decision})
    return case


# ---------------------------------------------------------------- demo activity

def simulate_activity(db: Session, accept_rate: float, arrival_rate: float, release_rate: float, actor: str) -> dict:
    """Move a share of offers through the lifecycle so the demo has realistic state."""
    rng = random.Random(secrets.randbits(32))
    accepted = arrived = released = 0
    t = now(db)
    arrival_days = {}
    for o in db.execute(select(OfferRow).where(OfferRow.status == "offered")).scalars().all():
        if rng.random() < accept_rate and t <= o.offer_deadline:
            if o.run_id not in arrival_days:
                arrival_days[o.run_id] = _policy_for_run(db, db.get(RunRow, o.run_id)).occupancy.arrival_days
            o.status = "accepted"
            o.accepted_at = t
            o.arrival_deadline = t + timedelta(days=arrival_days[o.run_id])
            accepted += 1
    db.flush()
    for o in db.execute(select(OfferRow).where(OfferRow.status == "accepted")).scalars().all():
        if rng.random() < arrival_rate:
            o.status = "checked_in"
            o.checked_in_at = t
            arrived += 1
    db.flush()
    for o in db.execute(select(OfferRow).where(OfferRow.status == "checked_in")).scalars().all():
        if rng.random() < release_rate:
            release_offer(db, o, "demo:student")
            released += 1
    summary = {"accepted": accepted, "checked_in": arrived, "released": released}
    log(db, actor, "demo_activity_simulated", summary)
    return summary


def reset_session(db: Session, actor: str) -> None:
    for table in (AuditTaskRow, CaseRow, OfferRow, WaitlistRow, OutcomeRow, RunRow):
        db.execute(delete(table))
    db.execute(update(PolicyRow).values(frozen=False))
    _set(db, "clock_offset_days", "0")
    log(db, actor, "session_reset", {})
