"""HAOS allocation engine. Pure, deterministic, database free."""
from .allocate import ENGINE_VERSION, allocate
from .models import AllocationResult, Applicant, Explanation, Hall, SegmentReport
from .policy import Policy, preset_policies

__all__ = ["ENGINE_VERSION", "allocate", "AllocationResult", "Applicant", "Explanation", "Hall", "SegmentReport", "Policy", "preset_policies"]
