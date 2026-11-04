"""Allocation policy: every number the committee controls lives here.

Changing a weight, share or pool size is a policy change, never a code
change. A policy is frozen and hashed before applications open.
"""
from __future__ import annotations

import hashlib
import json
from typing import Optional

from pydantic import BaseModel, Field, model_validator


class Gates(BaseModel):
    require_registration: bool = True
    require_within_duration: bool = True
    sanction_lookback_sessions: int = Field(2, ge=0, description="0 switches the gate off")
    exclude_private_hostel_residents: bool = True
    require_academic_standing: bool = False


class Pool(BaseModel):
    id: str
    label: str
    share_of_beds: float = Field(ge=0, le=0.2)
    enabled: bool = True


class Weights(BaseModel):
    merit: float = Field(0.5, ge=0)
    need: float = Field(0.5, ge=0)
    need_region: float = Field(0.6, ge=0)
    need_financial: float = Field(0.4, ge=0)

    @model_validator(mode="after")
    def _nonzero(self):
        if self.merit + self.need <= 0:
            raise ValueError("merit and need weights cannot both be zero")
        if self.need > 0 and self.need_region + self.need_financial <= 0:
            raise ValueError("need components cannot both be zero when need has weight")
        return self


class Bands(BaseModel):
    guaranteed_share: float = Field(0.5, ge=0, le=1, description="g: share of cohort capacity given by priority alone")
    lottery_depth: Optional[float] = Field(2.0, ge=1, description="L: lottery covers ranks up to L times capacity; null means everyone")


class Cohorts(BaseModel):
    mode: str = Field("fixed", pattern="^(fixed|proportional)$")
    # Shares of a main campus segment's general beds. CMUL halls serve only the CMUL group.
    shares: dict[str, float] = Field(default_factory=lambda: {"new": 0.30, "continuing": 0.45, "final": 0.25})
    min_department_size: int = Field(20, ge=1)


class Occupancy(BaseModel):
    offer_days: int = Field(7, ge=1)
    arrival_days: int = Field(10, ge=1)
    reoffer_hours: int = Field(48, ge=1)
    audit_rate: float = Field(0.05, gt=0, le=1)
    release_fee_share: float = Field(0.10, ge=0, le=1)
    absences_before_case: int = Field(2, ge=1)


class Policy(BaseModel):
    name: str
    version: str = "1"
    description: str = ""
    gates: Gates = Field(default_factory=Gates)
    pools: list[Pool] = Field(default_factory=list)
    weights: Weights = Field(default_factory=Weights)
    bands: Bands = Field(default_factory=Bands)
    cohorts: Cohorts = Field(default_factory=Cohorts)
    occupancy: Occupancy = Field(default_factory=Occupancy)

    @model_validator(mode="after")
    def _pool_total(self):
        total = sum(p.share_of_beds for p in self.pools if p.enabled)
        if total > 0.25:
            raise ValueError("reserved pools cannot take more than 25% of beds")
        ids = [p.id for p in self.pools]
        if len(ids) != len(set(ids)):
            raise ValueError("pool ids must be unique")
        return self

    def canonical_json(self) -> str:
        return json.dumps(self.model_dump(mode="json"), sort_keys=True, separators=(",", ":"))

    def hash(self) -> str:
        return hashlib.sha256(self.canonical_json().encode()).hexdigest()


# Presets used by the simulator and the seed data. They exist to make
# trade offs visible to a committee; none of them is a recommendation.
def preset_policies() -> list[Policy]:
    standard_pools = [
        Pool(id="medical", label="Medical and disability need", share_of_beds=0.02),
        Pool(id="international", label="International students", share_of_beds=0.01),
        Pool(id="discretion", label="Discretion (capped, logged)", share_of_beds=0.015),
    ]
    return [
        Policy(
            name="Current ballot",
            description="Random draw among eligible applicants, as UNILAG runs it today. No pools, no priority.",
            pools=[],
            weights=Weights(merit=0.5, need=0.5),
            bands=Bands(guaranteed_share=0.0, lottery_depth=None),
            cohorts=Cohorts(mode="proportional"),
        ),
        Policy(
            name="HAOS balanced",
            description="Equal weight on merit and need. Half of each cohort's beds by priority, the rest by lottery among the next applicants.",
            pools=standard_pools,
            weights=Weights(merit=0.5, need=0.5, need_region=0.6, need_financial=0.4),
            bands=Bands(guaranteed_share=0.5, lottery_depth=2.0),
        ),
        Policy(
            name="Merit first",
            description="Merit carries most of the weight and most beds go by priority.",
            pools=standard_pools,
            weights=Weights(merit=0.8, need=0.2),
            bands=Bands(guaranteed_share=0.7, lottery_depth=1.6),
        ),
        Policy(
            name="Need first",
            description="Need carries most of the weight, with region weighted above finances.",
            pools=standard_pools,
            weights=Weights(merit=0.3, need=0.7, need_region=0.6, need_financial=0.4),
            bands=Bands(guaranteed_share=0.5, lottery_depth=2.0),
        ),
        Policy(
            name="Strict ranking",
            description="Every bed by priority with no lottery, close to the v1 design. Shown for comparison.",
            pools=standard_pools,
            weights=Weights(merit=0.6, need=0.4),
            bands=Bands(guaranteed_share=1.0, lottery_depth=1.0),
        ),
    ]
