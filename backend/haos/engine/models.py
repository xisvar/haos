"""Plain data types used by the allocation engine.

The engine never touches a database. It receives applicants, halls and a
policy, and returns a deterministic result. Applicant identifiers are
pseudonyms; names and matric numbers never enter the engine.
"""
from __future__ import annotations

from dataclasses import dataclass, field, asdict
from typing import Optional

GENDERS = ("F", "M")
CAMPUSES = ("main", "cmul")
# Level groups inside a campus. CMUL forms its own group.
GROUP_NEW = "new"            # 100 level and Direct Entry new entrants
GROUP_CONTINUING = "continuing"
GROUP_FINAL = "final"
GROUP_CMUL = "cmul"


@dataclass
class Applicant:
    id: str                         # pseudonym, stable for the session
    gender: str                     # "F" or "M"
    campus: str                     # "main" or "cmul"
    faculty: str
    department: str
    level: int                      # 100 to 600
    new_entrant: bool               # first session at the university
    final_year: bool
    merit_raw: float                # CGPA for returning students, admission aggregate for new entrants
    region_band: float              # 0 to 1, from home LGA or state (1 = outside Lagos)
    financial_tier: float = 0.0     # 0, 0.5 (verified external signal) or 1 (welfare case)
    registered: bool = True
    within_duration: bool = True
    sanction_sessions_ago: Optional[int] = None   # None means no sanction on record
    excluded_hostel: bool = False
    standing_ok: bool = True
    pools: list[str] = field(default_factory=list)   # verified reserved pool memberships
    hall_prefs: list[str] = field(default_factory=list)
    accept_any_hall: bool = True

    @property
    def group(self) -> str:
        if self.campus == "cmul":
            return GROUP_CMUL
        if self.new_entrant:
            return GROUP_NEW
        if self.final_year:
            return GROUP_FINAL
        return GROUP_CONTINUING

    def canonical(self) -> dict:
        # Hand built (dataclasses.asdict is slow at 35,000 rows). Field order does not matter: the hash sorts keys.
        return {
            "id": self.id, "gender": self.gender, "campus": self.campus, "faculty": self.faculty,
            "department": self.department, "level": self.level, "new_entrant": self.new_entrant,
            "final_year": self.final_year, "merit_raw": self.merit_raw, "region_band": self.region_band,
            "financial_tier": self.financial_tier, "registered": self.registered,
            "within_duration": self.within_duration, "sanction_sessions_ago": self.sanction_sessions_ago,
            "excluded_hostel": self.excluded_hostel, "standing_ok": self.standing_ok,
            "pools": sorted(self.pools), "hall_prefs": list(self.hall_prefs),
            "accept_any_hall": self.accept_any_hall,
        }


@dataclass
class Hall:
    id: str
    name: str
    gender: str
    campus: str
    capacity: int
    price: int = 0

    def canonical(self) -> dict:
        return asdict(self)


@dataclass
class Explanation:
    """Everything an applicant is entitled to see about their own outcome."""
    applicant_id: str
    status: str                     # "allocated", "waitlisted", "ineligible"
    reasons: list[str] = field(default_factory=list)
    segment: Optional[str] = None   # gender and campus, for example "F/main"
    cohort: Optional[str] = None    # for example "F/main/continuing"
    route: Optional[str] = None     # "pool:medical", "guaranteed", "lottery_won", "lottery_lost", "below_lottery", "spillover"
    merit_pct: Optional[float] = None
    need_index: Optional[float] = None
    need_pct: Optional[float] = None
    priority: Optional[float] = None
    rank_in_cohort: Optional[int] = None
    cohort_size: Optional[int] = None
    cohort_capacity: Optional[int] = None
    guaranteed_cutoff: Optional[float] = None
    ticket: Optional[str] = None
    hall_id: Optional[str] = None
    outside_preferences: bool = False
    waitlist_position: Optional[int] = None

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class CohortReport:
    cohort: str
    applicants: int
    capacity: int
    guaranteed: int
    lottery_entrants: int
    lottery_winners: int
    spillover_in: int
    guaranteed_cutoff: Optional[float]
    lottery_floor: Optional[float]


@dataclass
class AllocationResult:
    explanations: dict[str, Explanation]
    hall_assignments: dict[str, str]             # applicant id to hall id
    waitlists: dict[str, list[str]]              # segment to ordered applicant ids
    cohorts: list[CohortReport]
    pools: dict[str, dict]                       # pool report per segment
    manifest: dict

    @property
    def allocated_ids(self) -> set[str]:
        return set(self.hall_assignments)
