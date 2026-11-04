"""Shapes returned to the frontend."""
from __future__ import annotations

from collections import defaultdict
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..engine.simulate import FIN_LABELS, region_label
from .orm import ApplicantRow, BedRow, HallRow, OfferRow, OutcomeRow, RunRow

GROUP_LABELS = {"new": "New entrants", "continuing": "Continuing", "final": "Final year", "cmul": "College of Medicine"}
ROUTE_LABELS = {
    "guaranteed": "Guaranteed band (priority)",
    "lottery_won": "Won the lottery band",
    "lottery_lost": "Entered the lottery band and was not drawn",
    "below_lottery": "Priority below the lottery band",
    "spillover": "Allocated from unused beds in another cohort",
}
REASON_LABELS = {
    "not_registered": "Course registration for this session is not complete",
    "beyond_programme_duration": "Beyond the regular duration of the programme",
    "recent_serious_sanction": "A serious disciplinary sanction in a recent session",
    "resident_in_excluded_hostel": "Already resident in an excluded private hostel on campus",
    "below_academic_standing": "Below the minimum academic standing set for this session",
    "no_halls_for_segment": "No halls serve this gender and campus",
}


def hall_names(db: Session) -> dict[str, HallRow]:
    return {h.id: h for h in db.execute(select(HallRow)).scalars()}


def offer_view(db: Session, o: OfferRow, halls: Optional[dict] = None, with_tag: bool = False, with_person: bool = False) -> dict:
    halls = halls or hall_names(db)
    bed = db.get(BedRow, o.bed_id)
    h = halls[o.hall_id]
    d = {
        "id": o.id, "status": o.status, "source": o.source, "hall_id": o.hall_id, "hall": h.name, "price": h.price,
        "bed": bed.label, "bed_id": bed.id, "created_at": o.created_at, "offer_deadline": o.offer_deadline,
        "accepted_at": o.accepted_at, "arrival_deadline": o.arrival_deadline, "checked_in_at": o.checked_in_at,
        "ended_at": o.ended_at, "end_reason": o.end_reason, "refund": o.refund,
        "outside_preferences": o.outside_preferences,
    }
    if with_tag and o.status in ("accepted", "checked_in"):
        d["tag_code"] = o.tag_code
    if with_person:
        a = db.get(ApplicantRow, o.applicant_id)
        d.update({"applicant_id": a.id, "matric": a.matric, "name": a.name, "gender": a.gender,
                  "department": a.department, "level": a.level})
    return d


def explanation_view(e: dict, halls: dict) -> dict:
    out = dict(e)
    out["route_label"] = ROUTE_LABELS.get(e.get("route") or "", None)
    if (e.get("route") or "").startswith("pool:"):
        out["route_label"] = f"Reserved pool: {e['route'].split(':', 1)[1]}"
    out["reason_labels"] = [REASON_LABELS.get(r, r.replace("_", " ")) for r in e.get("reasons", [])]
    out["hall_name"] = halls[e["hall_id"]].name if e.get("hall_id") else None
    if e.get("cohort"):
        g, c, grp = e["cohort"].split("/")
        out["cohort_label"] = f"{'Women' if g == 'F' else 'Men'}, {'main campus' if c == 'main' else 'Idi Araba'}, {GROUP_LABELS[grp].lower()}"
    return out


_agg_cache: dict[int, dict] = {}


def outcome_aggregates(db: Session, run: RunRow) -> dict:
    if run.id in _agg_cache:
        return _agg_cache[run.id]
    rows = db.execute(
        select(OutcomeRow.status, ApplicantRow.gender, ApplicantRow.campus, ApplicantRow.new_entrant,
               ApplicantRow.final_year, ApplicantRow.region_band, ApplicantRow.financial_tier, ApplicantRow.faculty)
        .join(ApplicantRow, ApplicantRow.id == OutcomeRow.applicant_id)
        .where(OutcomeRow.run_id == run.id)
    ).all()
    groups: dict[str, dict[str, list[int]]] = defaultdict(lambda: defaultdict(lambda: [0, 0]))
    status_counts: dict[str, int] = defaultdict(int)
    for st, g, campus, new, final, band, fin, fac in rows:
        status_counts[st] += 1
        if st == "ineligible":
            continue
        grp = "cmul" if campus == "cmul" else "new" if new else "final" if final else "continuing"
        keys = {
            "gender": "Women" if g == "F" else "Men",
            "cohort": GROUP_LABELS[grp],
            "region": region_label(band),
            "financial": FIN_LABELS.get(fin, str(fin)),
            "faculty": fac,
        }
        for dim, k in keys.items():
            cell = groups[dim][k]
            cell[0] += 1
            if st == "allocated":
                cell[1] += 1
    out = {
        "status_counts": dict(status_counts),
        "breakdowns": {
            dim: [{"group": k, "applicants": v[0], "allocated": v[1], "rate": round(v[1] / v[0], 4) if v[0] else 0}
                  for k, v in sorted(d.items())]
            for dim, d in groups.items()
        },
    }
    _agg_cache[run.id] = out
    return out


def offer_counts(db: Session) -> dict:
    counts = dict(db.execute(select(OfferRow.status, func.count()).group_by(OfferRow.status)).all())
    reoffers = db.execute(select(func.count()).select_from(OfferRow).where(OfferRow.source == "reoffer")).scalar() or 0
    return {"by_status": counts, "reoffers": reoffers}
