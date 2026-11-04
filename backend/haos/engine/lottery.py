"""Verifiable lottery.

Before applications close, Student Affairs publishes commit(seed). After
they close, the input snapshot is hashed and the seed is revealed. The
final seed mixes both, so nobody could pick a seed that favours a known
applicant. Each applicant's ticket depends only on the final seed and
their own pseudonym, so anyone can recompute their own ticket.
"""
from __future__ import annotations

import hashlib
import json
import secrets
from typing import Iterable


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def new_seed() -> str:
    return secrets.token_hex(32)


def commit(seed: str) -> str:
    return sha256_hex(seed)


def verify_commitment(seed: str, commitment: str) -> bool:
    return secrets.compare_digest(commit(seed), commitment)


def final_seed(revealed_seed: str, input_hash: str) -> str:
    return sha256_hex(f"{revealed_seed}:{input_hash}")


def ticket(final: str, applicant_id: str, scope: str = "") -> str:
    """A 64 character hex ticket. Lower tickets draw first."""
    return sha256_hex(f"{final}:{scope}:{applicant_id}" if scope else f"{final}:{applicant_id}")


def snapshot_hash(applicants: Iterable, halls: Iterable) -> str:
    payload = {
        "applicants": sorted((a.canonical() for a in applicants), key=lambda d: d["id"]),
        "halls": sorted((h.canonical() for h in halls), key=lambda d: d["id"]),
    }
    return sha256_hex(json.dumps(payload, sort_keys=True, separators=(",", ":")))
