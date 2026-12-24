"""Allocation policy: every number the committee controls lives here.

Changing the threshold, the grid, a share or a fee rule is a policy change,
never a code change. A policy is frozen and hashed before applications open.
"""
from __future__ import annotations

import hashlib
import json
from typing import Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from .models import FINANCE_LEVELS, LOCATION_BANDS


class Gates(BaseModel):
    require_registration: bool = True
    require_within_duration: bool = True
    exclude_private_hostel_residents: bool = True
    min_cgpa: Optional[float] = Field(3.0, ge=0, le=5, description="Academic threshold for returning students; null switches it off")
    freshers_exempt: bool = Field(True, description="New entrants have no CGPA yet and count as meeting the threshold")
    sanction_lookback_sessions: int = Field(0, ge=0, description="Sanctions are a later feature; 0 switches the gate off")


def _default_grid() -> dict[str, dict[str, int]]:
    # Rows: peak travel time from the term address to Akoka. Columns: financial need.
    return {
        "under30": {"lower": 1, "some": 1, "high": 2},
        "30to60": {"lower": 1, "some": 2, "high": 3},
        "60to90": {"lower": 2, "some": 2, "high": 3},
        "90to120": {"lower": 2, "some": 3, "high": 4},
        "over120": {"lower": 3, "some": 3, "high": 4},
        "outside": {"lower": 3, "some": 4, "high": 5},
    }


class NeedGrid(BaseModel):
    entries: dict[str, dict[str, int]] = Field(default_factory=_default_grid)
    welfare_extra_entries: int = Field(1, ge=0, le=5, description="A confirmed welfare case moves to high need and gains this many entries")

    @field_validator("entries")
    @classmethod
    def _complete(cls, v):
        for band in LOCATION_BANDS:
            if band not in v:
                raise ValueError(f"grid is missing the {band} row")
            for level in FINANCE_LEVELS:
                n = v[band].get(level)
                if not isinstance(n, int) or not 1 <= n <= 10:
                    raise ValueError(f"grid cell {band}/{level} must be a whole number from 1 to 10")
        return {b: {f: v[b][f] for f in FINANCE_LEVELS} for b in LOCATION_BANDS}

    def entries_for(self, band: str, level: str, welfare: bool) -> int:
        if welfare:
            return self.entries[band]["high"] + self.welfare_extra_entries
        return self.entries[band][level]


class Reps(BaseModel):
    share_of_beds: float = Field(0.01, ge=0, le=0.05, description="Beds drawn first among verified reps; reps who miss out stay in the general draw")


class Cohorts(BaseModel):
    # Optional reserved shares for new entrants or final year students, drawn among their own applicants.
    # Anyone not reached in a share stays in the general draw, and unused share beds return to it.
    shares: dict[str, float] = Field(default_factory=dict)

    @field_validator("shares")
    @classmethod
    def _valid(cls, v):
        for g, s in v.items():
            if g not in ("new", "final"):
                raise ValueError("cohort shares can be set for new or final only")
            if not 0 <= s <= 0.6:
                raise ValueError("a cohort share must be between 0 and 0.6")
        if sum(v.values()) > 0.8:
            raise ValueError("cohort shares cannot take more than 80% of beds")
        return v


class Squatters(BaseModel):
    share_of_beds: float = Field(0.5, ge=0, le=1, description="Registered squatter places as a share of bed capacity: 4 in a room of 8 is 0.5")


class Occupancy(BaseModel):
    offer_days: int = Field(7, ge=1)
    arrival_days: int = Field(10, ge=1)
    reoffer_hours: int = Field(48, ge=1)
    audit_rate: float = Field(0.05, gt=0, le=1)
    release_fee_share: float = Field(0.10, ge=0, le=1)
    absences_before_case: int = Field(2, ge=1)


class Policy(BaseModel):
    name: str
    version: str = "3"
    description: str = ""
    gates: Gates = Field(default_factory=Gates)
    grid: NeedGrid = Field(default_factory=NeedGrid)
    reps: Reps = Field(default_factory=Reps)
    cohorts: Cohorts = Field(default_factory=Cohorts)
    squatters: Squatters = Field(default_factory=Squatters)
    occupancy: Occupancy = Field(default_factory=Occupancy)

    @model_validator(mode="after")
    def _shares_fit(self):
        if self.reps.share_of_beds + sum(self.cohorts.shares.values()) > 0.85:
            raise ValueError("reps and cohort shares together cannot take more than 85% of beds")
        return self

    def canonical_json(self) -> str:
        return json.dumps(self.model_dump(mode="json"), sort_keys=True, separators=(",", ":"))

    def hash(self) -> str:
        return hashlib.sha256(self.canonical_json().encode()).hexdigest()


def _flat_grid(n: int = 1) -> dict:
    return {b: {f: n for f in FINANCE_LEVELS} for b in LOCATION_BANDS}


# Presets used by the simulator and the seed data. They exist to make
# trade offs visible to a committee; none of them is a recommendation.
def preset_policies() -> list[Policy]:
    return [
        Policy(
            name="Current ballot",
            description="Random draw with one entry each, as UNILAG runs it today. No academic threshold, no reps pool, no squatter places.",
            gates=Gates(min_cgpa=None),
            grid=NeedGrid(entries=_flat_grid(1), welfare_extra_entries=0),
            reps=Reps(share_of_beds=0),
            squatters=Squatters(share_of_beds=0),
        ),
        Policy(
            name="HAOS v3",
            description="CGPA 3.0 threshold, need grid from 1 to 5 entries, a 1% reps pool and squatter places at half of bed capacity.",
        ),
        Policy(
            name="HAOS v3, threshold 2.5",
            description="As HAOS v3 with the academic threshold lowered to 2.5.",
            gates=Gates(min_cgpa=2.5),
        ),
        Policy(
            name="HAOS v3, steeper grid",
            description="As HAOS v3 with a wider spread of entries, from 1 to 8, so high need students gain more.",
            grid=NeedGrid(entries={
                "under30": {"lower": 1, "some": 1, "high": 3},
                "30to60": {"lower": 1, "some": 2, "high": 4},
                "60to90": {"lower": 2, "some": 3, "high": 5},
                "90to120": {"lower": 2, "some": 4, "high": 6},
                "over120": {"lower": 3, "some": 4, "high": 7},
                "outside": {"lower": 3, "some": 5, "high": 8},
            }),
        ),
        Policy(
            name="HAOS v3, year group shares",
            description="As HAOS v3 with 25% of beds drawn among new entrants and 20% among final year students first.",
            cohorts=Cohorts(shares={"new": 0.25, "final": 0.20}),
        ),
    ]
