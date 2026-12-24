"""Plain data types used by the allocation engine.

The engine never touches a database. It receives applicants, halls and a
policy, and returns a deterministic result. Applicant identifiers are
pseudonyms; names and matric numbers never enter the engine.
"""
from __future__ import annotations

from dataclasses import dataclass, field, asdict
from typing import Optional

GENDERS = ("F", "M")
CAMPUSES = ("main",)   # Akoka. Idi Araba is out of scope in this version.
# Peak travel time from the student's locked term address to the Akoka gate, in bands of
# minutes. "outside" is a home beyond Lagos and the Ogun border towns, too far for a daily commute.
LOCATION_BANDS = ("under30", "30to60", "60to90", "90to120", "over120", "outside")
# Financial need level from the financial signals collected at application.
FINANCE_LEVELS = ("lower", "some", "high")
# Level groups. CMUL forms its own group.
GROUP_NEW = "new"            # 100 level and Direct Entry new entrants
GROUP_CONTINUING = "continuing"
GROUP_FINAL = "final"
GROUP_CMUL = "cmul"


@dataclass
class Applicant:
    id: str                         # pseudonym, stable for the session
    gender: str                     # "F" or "M"
    campus: str                     # "main" (Akoka)
    faculty: str
    department: str
    level: int                      # 100 to 600
    new_entrant: bool               # first session at the university
    final_year: bool
    location_band: str              # one of LOCATION_BANDS
    finance_level: str              # one of FINANCE_LEVELS
    cgpa: Optional[float] = None    # None for new entrants, who have no CGPA yet
    welfare: bool = False           # circumstances confirmed by the welfare unit
    rep: bool = False               # verified student representative
    registered: bool = True
    within_duration: bool = True
    sanction_sessions_ago: Optional[int] = None   # None means no sanction on record
    excluded_hostel: bool = False
    hall_prefs: list[str] = field(default_factory=list)
    accept_any_hall: bool = True

    def __post_init__(self):
        if self.location_band not in LOCATION_BANDS:
            raise ValueError(f"unknown location band {self.location_band!r}")
        if self.finance_level not in FINANCE_LEVELS:
            raise ValueError(f"unknown finance level {self.finance_level!r}")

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
            "final_year": self.final_year, "location_band": self.location_band, "finance_level": self.finance_level,
            "cgpa": self.cgpa, "welfare": self.welfare, "rep": self.rep, "registered": self.registered,
            "within_duration": self.within_duration, "sanction_sessions_ago": self.sanction_sessions_ago,
            "excluded_hostel": self.excluded_hostel, "hall_prefs": list(self.hall_prefs),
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
    status: str                     # "allocated", "squatter", "waitlisted", "ineligible"
    reasons: list[str] = field(default_factory=list)
    segment: Optional[str] = None   # gender and campus, for example "F/main"
    group: Optional[str] = None     # new, continuing, final or cmul
    route: Optional[str] = None     # "reps_pool", "cohort_share", "draw", "squatter", "waitlist"
    location_band: Optional[str] = None
    finance_level: Optional[str] = None
    welfare: bool = False
    entries: Optional[int] = None
    ticket: Optional[str] = None
    draw_key: Optional[float] = None
    draw_position: Optional[int] = None    # place in the segment's draw order, 1 is first
    segment_eligible: Optional[int] = None
    segment_beds: Optional[int] = None
    hall_id: Optional[str] = None           # bed hall, or squatter hall for a squatter place
    outside_preferences: bool = False
    waitlist_position: Optional[int] = None

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class SegmentReport:
    segment: str
    beds: int
    eligible: int
    average_entries: Optional[float]
    reps_capacity: int
    reps_members: int
    reps_allocated: int
    cohort_shares: dict[str, dict]          # group to capacity and allocated
    draw_allocated: int
    squatter_capacity: int
    squatters: int
    waitlisted: int
    last_bed_position: Optional[int]        # draw position of the last student given a bed


@dataclass
class AllocationResult:
    explanations: dict[str, Explanation]
    hall_assignments: dict[str, str]             # applicant id to hall id, beds only
    squatter_assignments: dict[str, str]         # applicant id to hall id, squatter places
    waitlists: dict[str, list[str]]              # segment to ordered applicant ids, squatters first
    segments: list[SegmentReport]
    manifest: dict

    @property
    def allocated_ids(self) -> set[str]:
        return set(self.hall_assignments)
