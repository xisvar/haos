from __future__ import annotations

from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..engine import Policy
from ..engine.simulate import compare
from . import services as svc
from . import views
from .auth import Identity, require
from .db import get_db
from .orm import (
    ApplicantRow, AppealRow, AuditTaskRow, BedRow, CaseRow, DiscretionRow, HallRow, LogRow, OfferRow,
    OutcomeRow, PolicyRow, RunRow, WaitlistRow,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])
admin = require("admin")


def _commit(db: Session):
    db.commit()


@router.get("/overview")
def overview(db: Session = Depends(get_db), me: Identity = Depends(admin)):
    run = svc.current_run(db)
    applicants = db.execute(select(func.count()).select_from(ApplicantRow).where(ApplicantRow.applied.is_(True))).scalar()
    beds = db.execute(select(func.sum(HallRow.capacity))).scalar()
    halls = []
    hn = views.hall_names(db)
    status_by_hall = db.execute(select(OfferRow.hall_id, OfferRow.status, func.count()).group_by(OfferRow.hall_id, OfferRow.status)).all()
    sb: dict[str, dict[str, int]] = {}
    for hid, st, n in status_by_hall:
        sb.setdefault(hid, {})[st] = n
    for h in hn.values():
        halls.append({"id": h.id, "name": h.name, "gender": h.gender, "campus": h.campus, "capacity": h.capacity,
                      "price": h.price, "offers": sb.get(h.id, {})})
    return {
        "now": svc.now(db),
        "applicants": applicants,
        "beds": beds,
        "run": _run_view(db, run) if run else None,
        "offers": views.offer_counts(db),
        "open_cases": db.execute(select(func.count()).select_from(CaseRow).where(CaseRow.status == "open")).scalar(),
        "pending_audits": db.execute(select(func.count()).select_from(AuditTaskRow).where(AuditTaskRow.status == "pending")).scalar(),
        "open_appeals": db.execute(select(func.count()).select_from(AppealRow).where(AppealRow.status == "open")).scalar(),
        "waiting": db.execute(select(func.count()).select_from(WaitlistRow).where(WaitlistRow.status == "waiting")).scalar(),
        "halls": sorted(halls, key=lambda h: h["id"]),
    }


def _run_view(db: Session, run: RunRow) -> dict:
    pol = db.get(PolicyRow, run.policy_id)
    return {
        "id": run.id, "status": run.status, "policy_id": pol.id, "policy_name": pol.name, "policy_hash": pol.hash,
        "seed_commitment": run.seed_commitment, "committed_at": run.committed_at, "executed_at": run.executed_at,
        "manifest": run.manifest, "report": run.report,
    }


# ---------------------------------------------------------------- policies and simulation

@router.get("/policies")
def list_policies(db: Session = Depends(get_db), me: Identity = Depends(admin)):
    rows = db.execute(select(PolicyRow).order_by(PolicyRow.id)).scalars().all()
    return [{"id": r.id, "name": r.name, "hash": r.hash, "frozen": r.frozen, "created_at": r.created_at, "body": r.body} for r in rows]


@router.post("/policies")
def create_policy(policy: Policy, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    row = svc.save_policy(db, policy, me.actor)
    db.commit()
    return {"id": row.id, "name": row.name, "hash": row.hash, "frozen": row.frozen, "created_at": row.created_at, "body": row.body}


class SimRequest(BaseModel):
    policy_ids: list[int] = Field(default_factory=list)
    drafts: list[Policy] = Field(default_factory=list)
    seed: str = "simulation"
    sensitivity_seeds: int = Field(1, ge=0, le=5)


@router.post("/simulate")
def simulate(req: SimRequest, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    policies = []
    for pid in req.policy_ids:
        row = db.get(PolicyRow, pid)
        if not row:
            raise HTTPException(404, f"Policy {pid} not found")
        policies.append(svc.policy_from_row(row))
    policies.extend(req.drafts)
    if not policies:
        raise HTTPException(400, "Choose at least one policy to simulate")
    if len(policies) > 6:
        raise HTTPException(400, "Compare up to six policies at a time")
    apps, halls = svc.engine_inputs(db)
    return {"seed": req.seed, "results": compare(apps, halls, policies, req.seed, req.sensitivity_seeds)}


# ---------------------------------------------------------------- official run

class CommitRequest(BaseModel):
    policy_id: int


@router.post("/runs/commit")
def commit_run(req: CommitRequest, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    try:
        run = svc.commit_run(db, req.policy_id, me.actor)
    except svc.ServiceError as e:
        raise HTTPException(e.status, str(e))
    db.commit()
    return _run_view(db, run)


@router.post("/runs/{run_id}/execute")
def execute_run(run_id: int, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    try:
        run = svc.execute_run(db, run_id, me.actor)
    except svc.ServiceError as e:
        raise HTTPException(e.status, str(e))
    db.commit()
    return _run_view(db, run)


@router.get("/snapshot")
def snapshot(db: Session = Depends(get_db), me: Identity = Depends(admin)):
    """Pseudonymous inputs for an independent auditor to recompute the run. Not public: small departments could be reidentified."""
    svc.log(db, me.actor, "snapshot_downloaded", {})
    db.commit()
    return svc.snapshot(db)


# ---------------------------------------------------------------- offers and waitlist

@router.get("/offers")
def offers(status: Optional[str] = None, hall_id: Optional[str] = None, q: Optional[str] = None, page: int = 1,
           db: Session = Depends(get_db), me: Identity = Depends(admin)):
    stmt = select(OfferRow).join(ApplicantRow, ApplicantRow.id == OfferRow.applicant_id)
    if status:
        stmt = stmt.where(OfferRow.status == status)
    if hall_id:
        stmt = stmt.where(OfferRow.hall_id == hall_id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(ApplicantRow.matric.like(like), ApplicantRow.name.like(like)))
    total = db.execute(select(func.count()).select_from(stmt.subquery())).scalar()
    rows = db.execute(stmt.order_by(OfferRow.id.desc()).offset((page - 1) * 50).limit(50)).scalars().all()
    hn = views.hall_names(db)
    return {"total": total, "page": page, "items": [views.offer_view(db, o, hn, with_person=True) for o in rows]}


@router.get("/waitlist")
def waitlist(segment: str = "F/main", limit: int = 30, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    rows = db.execute(select(WaitlistRow, ApplicantRow).join(ApplicantRow, ApplicantRow.id == WaitlistRow.applicant_id)
                      .where(WaitlistRow.segment == segment, WaitlistRow.status == "waiting")
                      .order_by(WaitlistRow.position).limit(limit)).all()
    total = db.execute(select(func.count()).select_from(WaitlistRow).where(WaitlistRow.segment == segment, WaitlistRow.status == "waiting")).scalar()
    return {"segment": segment, "waiting": total,
            "items": [{"position": w.position, "matric": a.matric, "name": a.name, "department": a.department, "level": a.level} for w, a in rows]}


class AdvanceRequest(BaseModel):
    days: float = Field(gt=0, le=60)


@router.post("/clock/advance")
def advance(req: AdvanceRequest, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    t = svc.advance_clock(db, req.days, me.actor)
    summary = svc.process_deadlines(db, me.actor) if svc.executed_run(db) else None
    db.commit()
    return {"now": t, "processed": summary}


@router.post("/deadlines/process")
def process(db: Session = Depends(get_db), me: Identity = Depends(admin)):
    summary = svc.process_deadlines(db, me.actor)
    db.commit()
    return summary


class ActivityRequest(BaseModel):
    accept_rate: float = Field(0.8, ge=0, le=1)
    arrival_rate: float = Field(0.85, ge=0, le=1)
    release_rate: float = Field(0.02, ge=0, le=1)


@router.post("/demo/activity")
def demo_activity(req: ActivityRequest, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    if not svc.executed_run(db):
        raise HTTPException(409, "Run an allocation first")
    out = svc.simulate_activity(db, req.accept_rate, req.arrival_rate, req.release_rate, me.actor)
    db.commit()
    return out


@router.post("/demo/reset")
def demo_reset(db: Session = Depends(get_db), me: Identity = Depends(admin)):
    svc.reset_session(db, me.actor)
    views._agg_cache.clear()
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- integrity

@router.post("/audits/round")
def audit_round(db: Session = Depends(get_db), me: Identity = Depends(admin)):
    try:
        out = svc.generate_audit_round(db, me.actor)
    except svc.ServiceError as e:
        raise HTTPException(e.status, str(e))
    db.commit()
    return out


@router.get("/audits")
def audits(db: Session = Depends(get_db), me: Identity = Depends(admin)):
    rows = db.execute(select(AuditTaskRow.round, AuditTaskRow.status, AuditTaskRow.finding, func.count())
                      .group_by(AuditTaskRow.round, AuditTaskRow.status, AuditTaskRow.finding)).all()
    rounds: dict[int, dict] = {}
    for rnd, st, finding, n in rows:
        r = rounds.setdefault(rnd, {"round": rnd, "pending": 0, "present": 0, "absent": 0, "other_person": 0})
        if st == "pending":
            r["pending"] += n
        else:
            r[finding] += n
    return sorted(rounds.values(), key=lambda r: -r["round"])


@router.get("/cases")
def cases(status: Optional[str] = None, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    stmt = select(CaseRow).order_by(CaseRow.id.desc())
    if status:
        stmt = stmt.where(CaseRow.status == status)
    hn = views.hall_names(db)
    out = []
    for c in db.execute(stmt.limit(100)).scalars():
        o = db.get(OfferRow, c.offer_id)
        out.append({"id": c.id, "kind": c.kind, "status": c.status, "detail": c.detail, "opened_at": c.opened_at,
                    "resolved_at": c.resolved_at, "resolution_note": c.resolution_note,
                    "offer": views.offer_view(db, o, hn, with_person=True)})
    return out


class Resolve(BaseModel):
    decision: str
    note: str = ""


@router.post("/cases/{case_id}/resolve")
def resolve_case(case_id: int, req: Resolve, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    case = db.get(CaseRow, case_id)
    if not case:
        raise HTTPException(404, "Case not found")
    try:
        svc.resolve_case(db, case, req.decision, req.note, me.actor)
    except svc.ServiceError as e:
        raise HTTPException(e.status, str(e))
    db.commit()
    return {"ok": True}


@router.get("/appeals")
def appeals(db: Session = Depends(get_db), me: Identity = Depends(admin)):
    rows = db.execute(select(AppealRow, ApplicantRow).join(ApplicantRow, ApplicantRow.id == AppealRow.applicant_id)
                      .order_by(AppealRow.id.desc()).limit(100)).all()
    return [{"id": ap.id, "field": ap.field, "message": ap.message, "status": ap.status, "response": ap.response,
             "created_at": ap.created_at, "due_at": ap.due_at, "matric": a.matric, "name": a.name} for ap, a in rows]


class AppealResolve(BaseModel):
    decision: str   # upheld or rejected
    response: str


@router.post("/appeals/{appeal_id}/resolve")
def resolve_appeal(appeal_id: int, req: AppealResolve, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    ap = db.get(AppealRow, appeal_id)
    if not ap or ap.status != "open":
        raise HTTPException(404, "Open appeal not found")
    if req.decision not in ("upheld", "rejected"):
        raise HTTPException(400, "Decision must be upheld or rejected")
    ap.status = req.decision
    ap.response = req.response
    ap.resolved_at = svc.now(db)
    svc.log(db, me.actor, "appeal_resolved", {"appeal_id": ap.id, "decision": req.decision})
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- discretion

@router.get("/discretion")
def discretion(db: Session = Depends(get_db), me: Identity = Depends(admin)):
    rows = db.execute(select(DiscretionRow, ApplicantRow).join(ApplicantRow, ApplicantRow.id == DiscretionRow.applicant_id)
                      .order_by(DiscretionRow.id)).all()
    beds = db.execute(select(func.sum(HallRow.capacity))).scalar() or 0
    return {"cap_note": "The pool share in the frozen policy caps how many discretion cases receive beds.",
            "beds": beds,
            "items": [{"id": d.id, "matric": a.matric, "name": a.name, "category": d.category, "reason": d.reason,
                       "approver": d.approver, "created_at": d.created_at} for d, a in rows]}


class DiscretionRequest(BaseModel):
    matric: str
    category: str
    reason: str = Field(min_length=10)
    approver: str = Field(min_length=3)


@router.post("/discretion")
def add_discretion(req: DiscretionRequest, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    if svc.current_run(db):
        raise HTTPException(409, "Discretion cases close when the policy is frozen")
    a = db.execute(select(ApplicantRow).where(ApplicantRow.matric == req.matric)).scalar_one_or_none()
    if not a:
        raise HTTPException(404, "No applicant with that matric number")
    if db.execute(select(DiscretionRow).where(DiscretionRow.applicant_id == a.id)).scalar_one_or_none():
        raise HTTPException(409, "This applicant already has a discretion case")
    d = DiscretionRow(applicant_id=a.id, category=req.category, reason=req.reason, approver=req.approver, created_at=svc.now(db))
    db.add(d)
    svc.log(db, me.actor, "discretion_added", {"applicant_id": a.id, "category": req.category, "approver": req.approver})
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- applicants and log

@router.get("/applicants")
def applicants(q: str = "", db: Session = Depends(get_db), me: Identity = Depends(admin)):
    like = f"%{q.strip()}%"
    rows = db.execute(select(ApplicantRow).where(or_(ApplicantRow.matric.like(like), ApplicantRow.name.like(like))).limit(20)).scalars()
    return [{"id": a.id, "matric": a.matric, "name": a.name, "department": a.department, "level": a.level, "gender": a.gender} for a in rows]


@router.get("/log")
def audit_log(limit: int = 50, db: Session = Depends(get_db), me: Identity = Depends(admin)):
    rows = db.execute(select(LogRow).order_by(LogRow.id.desc()).limit(min(limit, 200))).scalars()
    return [{"id": r.id, "at": r.at, "actor": r.actor, "action": r.action, "payload": r.payload, "hash": r.hash} for r in rows]


@router.get("/log/verify")
def verify(db: Session = Depends(get_db), me: Identity = Depends(admin)):
    return svc.verify_log(db)
