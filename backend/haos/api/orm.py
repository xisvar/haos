"""Database tables.

Identity (name, matric, home) lives beside the engine fields in one table
for the MVP. The engine only ever receives the pseudonymous projection
built in services.to_engine_applicant.
"""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class Setting(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class HallRow(Base):
    __tablename__ = "halls"
    id: Mapped[str] = mapped_column(String(8), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    gender: Mapped[str] = mapped_column(String(1))
    campus: Mapped[str] = mapped_column(String(8))
    capacity: Mapped[int] = mapped_column(Integer)
    price: Mapped[int] = mapped_column(Integer)
    open: Mapped[bool] = mapped_column(Boolean, default=True)                     # closed halls are left out of the draw
    capacity_source: Mapped[str] = mapped_column(String(16), default="estimated")  # UNILAG, contractor, reported or estimated
    note: Mapped[str] = mapped_column(String(160), default="")


class BedRow(Base):
    __tablename__ = "beds"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    hall_id: Mapped[str] = mapped_column(ForeignKey("halls.id"), index=True)
    block: Mapped[str] = mapped_column(String(4))
    room: Mapped[str] = mapped_column(String(8))
    bed: Mapped[int] = mapped_column(Integer)

    @property
    def label(self) -> str:
        return f"Block {self.block}, Room {self.room}, Bed {self.bed}"


class ApplicantRow(Base):
    __tablename__ = "applicants"
    id: Mapped[str] = mapped_column(String(12), primary_key=True)    # pseudonym used by the engine
    matric: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(80))
    home: Mapped[str] = mapped_column(String(40))
    gender: Mapped[str] = mapped_column(String(1))
    campus: Mapped[str] = mapped_column(String(8))
    faculty: Mapped[str] = mapped_column(String(60))
    department: Mapped[str] = mapped_column(String(60))
    level: Mapped[int] = mapped_column(Integer)
    new_entrant: Mapped[bool] = mapped_column(Boolean)
    final_year: Mapped[bool] = mapped_column(Boolean)
    location_band: Mapped[str] = mapped_column(String(8))
    finance_level: Mapped[str] = mapped_column(String(8))
    cgpa: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    welfare: Mapped[bool] = mapped_column(Boolean, default=False)
    rep: Mapped[bool] = mapped_column(Boolean, default=False)
    registered: Mapped[bool] = mapped_column(Boolean, default=True)
    within_duration: Mapped[bool] = mapped_column(Boolean, default=True)
    sanction_sessions_ago: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    excluded_hostel: Mapped[bool] = mapped_column(Boolean, default=False)
    hall_prefs: Mapped[list] = mapped_column(JSON, default=list)
    accept_any_hall: Mapped[bool] = mapped_column(Boolean, default=True)
    applied: Mapped[bool] = mapped_column(Boolean, default=True)
    consented: Mapped[bool] = mapped_column(Boolean, default=True)
    password_hash: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)   # test students only
    test_account: Mapped[bool] = mapped_column(Boolean, default=False)


class PolicyRow(Base):
    __tablename__ = "policies"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    body: Mapped[dict] = mapped_column(JSON)
    hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime)
    frozen: Mapped[bool] = mapped_column(Boolean, default=False)


class RunRow(Base):
    __tablename__ = "runs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    policy_id: Mapped[int] = mapped_column(ForeignKey("policies.id"))
    status: Mapped[str] = mapped_column(String(16))      # committed, executed
    seed_secret: Mapped[str] = mapped_column(String(64))  # revealed only once executed
    seed_commitment: Mapped[str] = mapped_column(String(64))
    manifest: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    report: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    committed_at: Mapped[datetime] = mapped_column(DateTime)
    executed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class OutcomeRow(Base):
    __tablename__ = "outcomes"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("runs.id"), index=True)
    applicant_id: Mapped[str] = mapped_column(ForeignKey("applicants.id"), index=True)
    status: Mapped[str] = mapped_column(String(16))
    hall_id: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    explanation: Mapped[dict] = mapped_column(JSON)
    __table_args__ = (UniqueConstraint("run_id", "applicant_id"),)


class WaitlistRow(Base):
    __tablename__ = "waitlist"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("runs.id"), index=True)
    segment: Mapped[str] = mapped_column(String(8), index=True)
    position: Mapped[int] = mapped_column(Integer)
    applicant_id: Mapped[str] = mapped_column(ForeignKey("applicants.id"), index=True)
    status: Mapped[str] = mapped_column(String(12), default="waiting")   # waiting, offered


class OfferRow(Base):
    __tablename__ = "offers"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("runs.id"), index=True)
    applicant_id: Mapped[str] = mapped_column(ForeignKey("applicants.id"), index=True)
    bed_id: Mapped[int] = mapped_column(ForeignKey("beds.id"), index=True)
    hall_id: Mapped[str] = mapped_column(String(8), index=True)
    source: Mapped[str] = mapped_column(String(12))        # initial, reoffer
    status: Mapped[str] = mapped_column(String(12), index=True)
    # offered, accepted, checked_in, lapsed, declined, released, revoked
    tag_code: Mapped[str] = mapped_column(String(8))
    created_at: Mapped[datetime] = mapped_column(DateTime)
    offer_deadline: Mapped[datetime] = mapped_column(DateTime)
    accepted_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    arrival_deadline: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    checked_in_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    end_reason: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    refund: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    outside_preferences: Mapped[bool] = mapped_column(Boolean, default=False)


class AuditTaskRow(Base):
    __tablename__ = "audit_tasks"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    round: Mapped[int] = mapped_column(Integer, index=True)
    hall_id: Mapped[str] = mapped_column(String(8), index=True)
    offer_id: Mapped[int] = mapped_column(ForeignKey("offers.id"), index=True)
    status: Mapped[str] = mapped_column(String(12), default="pending")   # pending, done
    finding: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)  # present, absent, other_person
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    recorded_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class CaseRow(Base):
    __tablename__ = "cases"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    offer_id: Mapped[int] = mapped_column(ForeignKey("offers.id"), index=True)
    applicant_id: Mapped[str] = mapped_column(ForeignKey("applicants.id"))
    kind: Mapped[str] = mapped_column(String(24))       # other_person, repeated_absence
    status: Mapped[str] = mapped_column(String(12), default="open")   # open, dismissed, confirmed
    detail: Mapped[str] = mapped_column(Text)
    opened_at: Mapped[datetime] = mapped_column(DateTime)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    resolution_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class AppealRow(Base):
    __tablename__ = "appeals"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    applicant_id: Mapped[str] = mapped_column(ForeignKey("applicants.id"), index=True)
    field: Mapped[str] = mapped_column(String(32))
    message: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(12), default="open")   # open, upheld, rejected
    response: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    due_at: Mapped[datetime] = mapped_column(DateTime)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class LogRow(Base):
    """Append only, hash chained audit log."""
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime)
    actor: Mapped[str] = mapped_column(String(80))
    action: Mapped[str] = mapped_column(String(48))
    payload: Mapped[dict] = mapped_column(JSON)
    prev_hash: Mapped[str] = mapped_column(String(64))
    hash: Mapped[str] = mapped_column(String(64))
