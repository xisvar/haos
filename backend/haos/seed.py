"""Create the database and load a synthetic session.

    python -m haos.seed            # 35,000 applicants
    python -m haos.seed --n 5000   # smaller, faster
    python -m haos.seed --if-needed  # only when there is no v3 database yet
"""
from __future__ import annotations

import argparse

from sqlalchemy import inspect, insert

from .api import services as svc
from .api.db import Base, SessionLocal, engine
from .api.orm import ApplicantRow, BedRow, HallRow, PolicyRow
from .data import synthetic
from .engine import preset_policies


def seed(n: int = 35000, rng_seed: int = 2026) -> None:
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    db = SessionLocal()
    try:
        db.execute(insert(HallRow), synthetic.hall_records())
        halls = synthetic.halls()   # open halls only: a closed hall gets no beds this session
        beds = []
        for h in halls:
            # Four beds a room, ten rooms a floor, five floors a block.
            for i in range(h.capacity):
                room_no = i // 4
                block = "ABCDEFGH"[room_no // 50]
                room = f"{(room_no % 50) // 10 + 1}{room_no % 10 + 1:02d}"
                beds.append({"hall_id": h.id, "block": block, "room": room, "bed": i % 4 + 1})
        db.execute(insert(BedRow), beds)
        people = synthetic.generate(n=n, seed=rng_seed)
        rows = []
        for p in people:
            d = p.applicant.canonical()
            d.update({"matric": p.matric, "name": p.name, "home": p.home, "applied": True, "consented": True})
            rows.append(d)
        for i in range(0, len(rows), 5000):
            db.execute(insert(ApplicantRow), rows[i:i + 5000])
        for policy in preset_policies():
            svc.save_policy(db, policy, "system:seed")
        svc.log(db, "system:seed", "session_seeded", {"applicants": n, "beds": sum(h.capacity for h in halls)})
        db.commit()
        print(f"Seeded {n} applicants, {len(beds)} beds, {len(preset_policies())} policies")
    finally:
        db.close()


def has_v3_schema() -> bool:
    insp = inspect(engine)
    if "applicants" not in insp.get_table_names():
        return False
    if "capacity_source" not in {c["name"] for c in insp.get_columns("halls")}:
        return False
    return {"location_band", "password_hash"} <= {c["name"] for c in insp.get_columns("applicants")}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=35000)
    ap.add_argument("--seed", type=int, default=2026)
    ap.add_argument("--if-needed", action="store_true", help="seed only if the database has no v3 tables yet")
    args = ap.parse_args()
    if args.if_needed and has_v3_schema():
        print("Database already holds a v3 session; leaving it as it is.")
    else:
        seed(args.n, args.seed)
