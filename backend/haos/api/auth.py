"""Demo sign in.

The MVP issues signed tokens for three roles so every surface can be
tried. Production replaces this with the university's own student and
staff accounts; the role checks in the routes stay the same.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException

SECRET = os.environ.get("HAOS_SECRET") or secrets.token_hex(32)
ROLES = ("admin", "student", "hall")


@dataclass
class Identity:
    role: str
    subject: str   # admin name, applicant id, or hall id

    @property
    def actor(self) -> str:
        return f"{self.role}:{self.subject}"


def issue(role: str, subject: str) -> str:
    body = f"{role}|{subject}"
    sig = hmac.new(SECRET.encode(), body.encode(), hashlib.sha256).hexdigest()[:32]
    return base64.urlsafe_b64encode(f"{body}|{sig}".encode()).decode()


def parse(token: str) -> Identity:
    try:
        role, subject, sig = base64.urlsafe_b64decode(token.encode()).decode().split("|")
    except Exception:
        raise HTTPException(401, "Sign in again: the session token is not valid")
    good = hmac.new(SECRET.encode(), f"{role}|{subject}".encode(), hashlib.sha256).hexdigest()[:32]
    if not hmac.compare_digest(sig, good) or role not in ROLES:
        raise HTTPException(401, "Sign in again: the session token is not valid")
    return Identity(role, subject)


def current(authorization: str = Header(default="")) -> Identity:
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sign in to continue")
    return parse(authorization.removeprefix("Bearer ").strip())


def require(role: str):
    def dep(ident: Identity = Depends(current)) -> Identity:
        if ident.role != role:
            raise HTTPException(403, f"This page is for {role} accounts")
        return ident
    return dep
