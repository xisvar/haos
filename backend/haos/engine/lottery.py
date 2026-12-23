"""Verifiable weighted lottery.

Before applications close, Student Affairs publishes commit(seed). After
they close, the input snapshot is hashed and the seed is revealed. The
final seed mixes both, so nobody could pick a seed that favours a known
applicant. Each applicant's ticket depends only on the final seed and
their own pseudonym, so anyone can recompute their own ticket.

Entries weight the draw. A ticket becomes a number u between 0 and 1, and
the draw key is ln(u) divided by entries. Sorting keys from largest to
smallest gives the same order as drawing names one at a time from a hat in
which each student has as many slips as entries (Efraimidis and Spirakis).
"""
from __future__ import annotations

import hashlib
import json
import math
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
    """A 64 character hex ticket."""
    return sha256_hex(f"{final}:{scope}:{applicant_id}" if scope else f"{final}:{applicant_id}")


def ticket_unit(ticket_hex: str) -> float:
    """The first 52 bits of a ticket as a number strictly between 0 and 1. Exact in any language with doubles."""
    return (int(ticket_hex[:13], 16) + 0.5) / 16 ** 13


def draw_key(ticket_hex: str, entries: int) -> float:
    """Larger keys draw first. More entries pull the key towards zero, so earlier."""
    return math.log(ticket_unit(ticket_hex)) / entries


def snapshot_hash(applicants: Iterable, halls: Iterable) -> str:
    payload = {
        "applicants": sorted((a.canonical() for a in applicants), key=lambda d: d["id"]),
        "halls": sorted((h.canonical() for h in halls), key=lambda d: d["id"]),
    }
    return sha256_hex(json.dumps(payload, sort_keys=True, separators=(",", ":")))
