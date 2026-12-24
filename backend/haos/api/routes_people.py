"""Routes for students, hall officers, the public, and test sign in."""
from __future__ import annotations

from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..engine.labels import FINANCE_LABELS, LOCATION_LABELS
from . import services as svc
from . import views
from . import auth as authmod
from ..data import synthetic
from .auth import Identity, issue, require
from .db import get_db
from .orm import (
    ApplicantRow, AppealRow, AuditTaskRow, BedRow, HallRow, OfferRow, OutcomeRow, PolicyRow, WaitlistRow,
)

# ================================================================ auth

auth = APIRouter(prefix="/api/auth", tags=["auth"])


class DemoLogin(BaseModel):
    role: str
    subject: Optional[str] = None


@auth.post("/demo")
def demo_login(req: DemoLogin, db: Session = Depends(get_db)):
    if req.role == "admin":
        return {"token": issue("admin", req.subject or "student.affairs"), "role": "admin", "subject": req.subject or "student.affairs"}
    if req.role == "student":
        a = db.execute(select(ApplicantRow).where(or_(ApplicantRow.matric == req.subject, ApplicantRow.id == req.subject))).scalar_one_or_none()
        if not a:
            raise HTTPException(404, "No applicant with that matric number")
        return {"token": issue("student", a.id), "role": "student", "subject": a.id, "name": a.name}
    if req.role == "hall":
        h = db.get(HallRow, req.subject or "")
        if not h:
            raise HTTPException(404, "Choose a hall")
        return {"token": issue("hall", h.id), "role": "hall", "subject": h.id, "name": h.name}
    raise HTTPException(400, "Role must be admin, student or hall")


class Login(BaseModel):
    role: str
    username: str = Field(min_length=1, max_length=40)
    password: str = Field(min_length=1, max_length=100)
    hall_id: Optional[str] = None


@auth.post("/login")
def login(req: Login, db: Session = Depends(get_db)):
    wrong = HTTPException(401, "That username and password do not match. Check the test accounts listed on this page.")
    if req.role == "admin":
        if req.username.strip().lower() != authmod.ADMIN_USER or not authmod.check_password(req.password, None, authmod.ADMIN_PASSWORD):
            raise wrong
        return {"token": issue("admin", "student.affairs"), "role": "admin", "subject": "student.affairs"}
    if req.role == "hall":
        if req.username.strip().lower() != authmod.HALL_USER or not authmod.check_password(req.password, None, authmod.HALL_PASSWORD):
            raise wrong
        h = db.get(HallRow, req.hall_id or "")
        if not h:
            raise HTTPException(400, "Choose the hall you are working at")
        return {"token": issue("hall", h.id), "role": "hall", "subject": h.id, "name": h.name}
    if req.role == "student":
        a = db.execute(select(ApplicantRow).where(ApplicantRow.matric == req.username.strip())).scalar_one_or_none()
        if not a or not authmod.check_password(req.password, a.password_hash, authmod.STUDENT_PASSWORD):
            raise HTTPException(401, "That matric number and password do not match")
        return {"token": issue("student", a.id), "role": "student", "subject": a.id, "name": a.name}
    raise HTTPException(400, "Role must be admin, student or hall")


@auth.get("/register-options")
def register_options(db: Session = Depends(get_db)):
    """Choices for the test student form, from the same lists the synthetic session uses."""
    return {
        "faculties": [{"name": f, "departments": d, "years": y} for f, (d, y) in synthetic.FACULTIES.items()],
        "areas": [{"name": t["area"], "state": t["state"], "minutes": t["minutes"], "band": synthetic.band_for_minutes(t["minutes"])}
                  for t in sorted(synthetic.TRAVEL.values(), key=lambda t: (t["state"] != "Lagos", t["area"]))],
        "travel_kind": synthetic.TRAVEL_KIND,
        "states": synthetic.OTHER_STATES,
        "applications_open": svc.current_run(db) is None,
        "default_student_password": authmod.STUDENT_PASSWORD,
    }


class Register(BaseModel):
    name: str = Field(min_length=3, max_length=80)
    password: str = Field(min_length=6, max_length=100)
    gender: str
    faculty: str
    department: str
    level: int
    cgpa: Optional[float] = Field(default=None, ge=0, le=5)
    home: str
    finance_level: str
    welfare: bool = False
    rep: bool = False


@auth.post("/register")
def register(req: Register, db: Session = Depends(get_db)):
    """Create a test student. They start without an application, as a real student would."""
    if req.gender not in ("F", "M"):
        raise HTTPException(400, "Choose female or male")
    if req.faculty not in synthetic.FACULTIES:
        raise HTTPException(400, "Choose a faculty from the list")
    depts, years = synthetic.FACULTIES[req.faculty]
    if req.department not in depts:
        raise HTTPException(400, "Choose a department in that faculty")
    if req.level not in range(100, years * 100 + 1, 100):
        raise HTTPException(400, f"Level must be between 100 and {years * 100} for this programme")
    new = req.level == 100
    if not new and req.cgpa is None:
        raise HTTPException(400, "Returning students need a CGPA")
    try:
        band = synthetic.band_for_home(req.home)
    except KeyError:
        raise HTTPException(400, "Choose an area or a state from the list")
    if req.finance_level not in ("lower", "some", "high"):
        raise HTTPException(400, "Choose a financial need level")
    n = db.execute(select(func.count()).select_from(ApplicantRow).where(ApplicantRow.test_account.is_(True))).scalar() + 1
    a = ApplicantRow(
        id=f"T{n:06d}", matric=f"99{n:07d}", name=req.name.strip(), home=req.home, gender=req.gender,
        campus="main", faculty=req.faculty, department=req.department,
        level=req.level, new_entrant=new, final_year=req.level == years * 100, location_band=band,
        finance_level=req.finance_level, cgpa=None if new else round(req.cgpa, 2), welfare=req.welfare, rep=req.rep and not new,
        registered=True, within_duration=True, excluded_hostel=False, hall_prefs=[], accept_any_hall=True,
        applied=False, consented=False, password_hash=authmod.hash_password(req.password), test_account=True,
    )
    db.add(a)
    svc.log(db, f"student:{a.id}", "test_student_created", {"matric": a.matric})
    db.commit()
    return {"token": issue("student", a.id), "role": "student", "subject": a.id, "name": a.name, "matric": a.matric}


@auth.get("/demo-identities")
def demo_identities(db: Session = Depends(get_db)):
    """A handful of students in different situations, so each path can be tried."""
    run = svc.executed_run(db)
    picks: list[dict] = []
    for t in db.execute(select(ApplicantRow).where(ApplicantRow.test_account.is_(True)).order_by(ApplicantRow.id.desc()).limit(5)).scalars():
        picks.append({"label": "Test student you created", "matric": t.matric, "name": t.name, "department": t.department,
                      "level": t.level, "own_password": True})

    def add(label: str, a: Optional[ApplicantRow]):
        if a and all(p["matric"] != a.matric for p in picks):
            picks.append({"label": label, "matric": a.matric, "name": a.name, "department": a.department, "level": a.level})

    if run:
        for status, label in (("offered", "Has an open offer"), ("accepted", "Accepted, not yet arrived"),
                              ("checked_in", "Checked in"), ("released", "Released a bed")):
            o = db.execute(select(OfferRow).where(OfferRow.status == status).order_by(OfferRow.id).limit(1)).scalar_one_or_none()
            if o:
                add(label, db.get(ApplicantRow, o.applicant_id))
        o = db.execute(select(OutcomeRow).where(OutcomeRow.run_id == run.id, OutcomeRow.status == "squatter").limit(1)).scalar_one_or_none()
        if o:
            add("Has a squatter place", db.get(ApplicantRow, o.applicant_id))
        o = db.execute(select(OutcomeRow).where(OutcomeRow.run_id == run.id, OutcomeRow.status == "waitlisted").limit(1)).scalar_one_or_none()
        if o:
            add("On the waiting list", db.get(ApplicantRow, o.applicant_id))
        o = db.execute(select(OutcomeRow).where(OutcomeRow.run_id == run.id, OutcomeRow.status == "ineligible").limit(1)).scalar_one_or_none()
        if o:
            add("Did not pass a gate", db.get(ApplicantRow, o.applicant_id))
    else:
        for label, cond in (("Final year, outside Lagos, high need", (ApplicantRow.final_year.is_(True), ApplicantRow.location_band == "outside", ApplicantRow.finance_level == "high")),
                            ("New entrant, under 30 minutes away", (ApplicantRow.new_entrant.is_(True), ApplicantRow.location_band == "under30")),
                            ("Over two hours away, high need", (ApplicantRow.location_band == "over120", ApplicantRow.finance_level == "high")),
                            ("Confirmed welfare case", (ApplicantRow.welfare.is_(True),)),
                            ("Below the CGPA threshold", (ApplicantRow.new_entrant.is_(False), ApplicantRow.cgpa < 3.0))):
            add(label, db.execute(select(ApplicantRow).where(*cond).order_by(ApplicantRow.id).limit(1)).scalar_one_or_none())
    halls = [{"id": h.id, "name": h.name} for h in db.execute(select(HallRow).where(HallRow.open.is_(True)).order_by(HallRow.name)).scalars()]
    return {"students": picks, "halls": halls}


# ================================================================ student

student = APIRouter(prefix="/api/student", tags=["student"])
as_student = require("student")


def _me(db: Session, ident: Identity) -> ApplicantRow:
    a = db.get(ApplicantRow, ident.subject)
    if not a:
        raise HTTPException(404, "Applicant record not found")
    return a


@student.get("/me")
def me(db: Session = Depends(get_db), ident: Identity = Depends(as_student)):
    a = _me(db, ident)
    hn = views.hall_names(db)
    run = svc.current_run(db)
    executed = run if run and run.status == "executed" else None
    outcome = None
    if executed:
        row = db.execute(select(OutcomeRow).where(OutcomeRow.run_id == executed.id, OutcomeRow.applicant_id == a.id)).scalar_one_or_none()
        if row:
            outcome = views.explanation_view(row.explanation, hn)
    offers = db.execute(select(OfferRow).where(OfferRow.applicant_id == a.id).order_by(OfferRow.id.desc())).scalars().all()
    wl = db.execute(select(WaitlistRow).where(WaitlistRow.applicant_id == a.id)).scalar_one_or_none()
    ahead = None
    if wl and wl.status == "waiting":
        ahead = db.execute(select(func.count()).select_from(WaitlistRow).where(
            WaitlistRow.segment == wl.segment, WaitlistRow.status == "waiting", WaitlistRow.position < wl.position)).scalar()
    appeals = db.execute(select(AppealRow).where(AppealRow.applicant_id == a.id).order_by(AppealRow.id.desc())).scalars().all()
    eligible_halls = [{"id": h.id, "name": h.name, "price": h.price, "capacity": h.capacity, "capacity_source": h.capacity_source}
                      for h in sorted(hn.values(), key=lambda h: h.name) if h.gender == a.gender and h.open]
    closed_halls = [{"name": h.name, "note": h.note} for h in hn.values() if h.gender == a.gender and not h.open]
    return {
        "now": svc.now(db),
        "profile": {
            "draw_id": a.id, "matric": a.matric, "name": a.name, "faculty": a.faculty, "department": a.department,
            "level": a.level, "gender": a.gender, "campus": a.campus, "new_entrant": a.new_entrant, "final_year": a.final_year,
        },
        "records": [
            {"field": "cgpa", "label": "CGPA", "value": "Not used in your first year" if a.new_entrant else a.cgpa},
            {"field": "home", "label": "Term address (locked at registration)", "value": a.home, "band": LOCATION_LABELS.get(a.location_band),
             "minutes": synthetic.minutes_for_home(a.home), "travel_kind": synthetic.TRAVEL_KIND},
            {"field": "financial", "label": "Financial need level", "value": FINANCE_LABELS.get(a.finance_level, a.finance_level)},
            {"field": "welfare", "label": "Welfare case confirmed by the welfare unit", "value": "Yes" if a.welfare else "No"},
            {"field": "rep", "label": "Verified student representative", "value": "Yes" if a.rep else "No"},
            {"field": "registration", "label": "Course registration", "value": "Complete" if a.registered else "Not complete"},
        ],
        "application": {
            "applied": a.applied, "hall_prefs": a.hall_prefs, "accept_any_hall": a.accept_any_hall,
            "open": run is None,
        },
        "eligible_halls": eligible_halls,
        "closed_halls": closed_halls,
        "run": {"status": run.status, "seed_commitment": run.seed_commitment,
                "final_seed": run.manifest["final_seed"] if run.manifest else None} if run else None,
        "outcome": outcome,
        "waitlist": {"segment": wl.segment, "position": wl.position, "status": wl.status, "ahead": ahead} if wl else None,
        "offers": [views.offer_view(db, o, hn, with_tag=True) for o in offers],
        "appeals": [{"id": x.id, "field": x.field, "message": x.message, "status": x.status, "response": x.response,
                     "created_at": x.created_at, "due_at": x.due_at} for x in appeals],
    }


class ApplicationUpdate(BaseModel):
    hall_prefs: list[str] = Field(min_length=1, max_length=6)
    accept_any_hall: bool = True
    consent: bool


@student.put("/application")
def update_application(req: ApplicationUpdate, db: Session = Depends(get_db), ident: Identity = Depends(as_student)):
    if svc.current_run(db):
        raise HTTPException(409, "Applications closed when the policy was frozen")
    if not req.consent:
        raise HTTPException(400, "Accept the residency terms and data use to apply")
    a = _me(db, ident)
    valid = {h.id for h in db.execute(select(HallRow).where(HallRow.gender == a.gender, HallRow.open.is_(True))).scalars()}
    if any(h not in valid for h in req.hall_prefs) or len(set(req.hall_prefs)) != len(req.hall_prefs):
        raise HTTPException(400, "Rank each hall once, choosing only halls open to you")
    a.hall_prefs = req.hall_prefs
    a.accept_any_hall = req.accept_any_hall
    a.applied = True
    a.consented = True
    svc.log(db, ident.actor, "application_saved", {"hall_prefs": req.hall_prefs})
    db.commit()
    return {"ok": True}


def _my_offer(db: Session, ident: Identity, offer_id: int) -> OfferRow:
    o = db.get(OfferRow, offer_id)
    if not o or o.applicant_id != ident.subject:
        raise HTTPException(404, "Offer not found")
    return o


@student.post("/offers/{offer_id}/{action}")
def offer_action(offer_id: int, action: str, db: Session = Depends(get_db), ident: Identity = Depends(as_student)):
    o = _my_offer(db, ident, offer_id)
    fn = {"accept": svc.accept_offer, "decline": svc.decline_offer, "release": svc.release_offer}.get(action)
    if not fn:
        raise HTTPException(404, "Unknown action")
    try:
        fn(db, o, ident.actor)
    except svc.ServiceError as e:
        raise HTTPException(e.status, str(e))
    db.commit()
    return views.offer_view(db, o, with_tag=True)


class AppealRequest(BaseModel):
    field: str
    message: str = Field(min_length=10, max_length=2000)


@student.post("/appeals")
def appeal(req: AppealRequest, db: Session = Depends(get_db), ident: Identity = Depends(as_student)):
    if req.field not in ("cgpa", "home", "financial", "welfare", "rep", "registration", "other"):
        raise HTTPException(400, "Choose which record is wrong")
    t = svc.now(db)
    ap = AppealRow(applicant_id=ident.subject, field=req.field, message=req.message, status="open", created_at=t, due_at=t + timedelta(days=5))
    db.add(ap)
    svc.log(db, ident.actor, "appeal_filed", {"field": req.field})
    db.commit()
    return {"ok": True, "due_at": ap.due_at}


# ================================================================ hall desk

hall = APIRouter(prefix="/api/hall", tags=["hall"])
as_hall = require("hall")


@hall.get("/me")
def hall_me(db: Session = Depends(get_db), ident: Identity = Depends(as_hall)):
    h = db.get(HallRow, ident.subject)
    counts = dict(db.execute(select(OfferRow.status, func.count()).where(OfferRow.hall_id == h.id).group_by(OfferRow.status)).all())
    pending = db.execute(select(func.count()).select_from(AuditTaskRow).where(AuditTaskRow.hall_id == h.id, AuditTaskRow.status == "pending")).scalar()
    return {"id": h.id, "name": h.name, "capacity": h.capacity, "gender": h.gender, "open": h.open,
            "counts": counts, "pending_audits": pending, "now": svc.now(db)}


@hall.get("/arrivals")
def arrivals(q: str = "", db: Session = Depends(get_db), ident: Identity = Depends(as_hall)):
    stmt = (select(OfferRow).join(ApplicantRow, ApplicantRow.id == OfferRow.applicant_id)
            .where(OfferRow.hall_id == ident.subject, OfferRow.status.in_(("accepted", "checked_in"))))
    if q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(ApplicantRow.matric.like(like), ApplicantRow.name.like(like)))
    else:
        stmt = stmt.where(OfferRow.status == "accepted")
    rows = db.execute(stmt.order_by(OfferRow.accepted_at.desc()).limit(25)).scalars().all()
    hn = views.hall_names(db)
    return [views.offer_view(db, o, hn, with_person=True) for o in rows]


class CheckIn(BaseModel):
    offer_id: int
    tag_code: str


@hall.post("/checkin")
def checkin(req: CheckIn, db: Session = Depends(get_db), ident: Identity = Depends(as_hall)):
    o = db.get(OfferRow, req.offer_id)
    if not o or o.hall_id != ident.subject:
        raise HTTPException(404, "No accepted bed for this student in this hall")
    try:
        svc.check_in(db, o, req.tag_code, ident.actor)
    except svc.ServiceError as e:
        db.commit()   # keep the failed attempt in the log
        raise HTTPException(e.status, str(e))
    db.commit()
    return views.offer_view(db, o, with_person=True)


@hall.get("/audits")
def hall_audits(db: Session = Depends(get_db), ident: Identity = Depends(as_hall)):
    rows = db.execute(select(AuditTaskRow).where(AuditTaskRow.hall_id == ident.subject)
                      .order_by(AuditTaskRow.status.desc(), AuditTaskRow.id).limit(200)).scalars().all()
    out = []
    for t in rows:
        o = db.get(OfferRow, t.offer_id)
        a = db.get(ApplicantRow, o.applicant_id)
        bed = db.get(BedRow, o.bed_id)
        out.append({"id": t.id, "round": t.round, "status": t.status, "finding": t.finding, "note": t.note,
                    "bed": bed.label, "room": f"{bed.block}{bed.room}", "name": a.name, "matric": a.matric})
    return out


class AuditFinding(BaseModel):
    finding: str
    note: str = ""


@hall.post("/audits/{task_id}")
def record(task_id: int, req: AuditFinding, db: Session = Depends(get_db), ident: Identity = Depends(as_hall)):
    t = db.get(AuditTaskRow, task_id)
    if not t or t.hall_id != ident.subject:
        raise HTTPException(404, "Audit task not found")
    try:
        svc.record_audit(db, t, req.finding, req.note, ident.actor)
    except svc.ServiceError as e:
        raise HTTPException(e.status, str(e))
    db.commit()
    return {"ok": True}


# ================================================================ public transparency

public = APIRouter(prefix="/api/public", tags=["public"])


@public.get("/summary")
def summary(db: Session = Depends(get_db)):
    run = svc.current_run(db)
    hn = views.hall_names(db)
    halls = [{"id": h.id, "name": h.name, "gender": h.gender, "capacity": h.capacity, "price": h.price, "open": h.open,
              "capacity_source": h.capacity_source, "note": h.note}
             for h in sorted(hn.values(), key=lambda h: (h.gender, h.name))]
    applicants = db.execute(select(func.count()).select_from(ApplicantRow).where(ApplicantRow.applied.is_(True))).scalar()
    by_g = dict(db.execute(select(ApplicantRow.gender, func.count()).where(ApplicantRow.applied.is_(True)).group_by(ApplicantRow.gender)).all())
    base = {
        "halls": halls,
        "applicants": applicants,
        "by_gender": {g: {"applicants": by_g.get(g, 0), "beds": sum(h["capacity"] for h in halls if h["gender"] == g and h["open"])} for g in "FM"},
        "not_in_ballot": synthetic.DATA["not_in_ballot"],
        "totals": synthetic.DATA["totals"],
        "travel": {"kind": synthetic.TRAVEL_KIND, "note": synthetic.DATA["travel_meta"]["note"],
                   "destination": synthetic.DATA["destination"],
                   "areas": [{"area": t["area"], "lga": t["lga"], "state": t["state"], "minutes": t["minutes"],
                              "band": synthetic.band_for_minutes(t["minutes"])} for t in synthetic.DATA["travel_times"]]},
    }
    if not run:
        return {"stage": "applications_open", **base}
    pol = db.get(PolicyRow, run.policy_id)
    out = {
        "stage": "policy_frozen" if run.status == "committed" else "allocated",
        **base,
        "policy": {"name": pol.name, "hash": pol.hash, "body": pol.body},
        "seed_commitment": run.seed_commitment,
        "committed_at": run.committed_at,
    }
    if run.status == "executed":
        out.update({
            "executed_at": run.executed_at,
            "manifest": run.manifest,
            "segments": run.report["segments"],
            "aggregates": views.outcome_aggregates(db, run),
            "occupancy": views.offer_counts(db),
        })
    return out
