"""Command line tools.

    python -m haos.cli verify manifest.json snapshot.json
        Recompute an official run from its published manifest and the auditor snapshot.

    python -m haos.cli ticket <final_seed> <draw_id>
        Recompute one applicant's lottery ticket. Add --entries N to get their draw key too.

    python -m haos.cli simulate [--n 35000]
        Compare the preset policies on synthetic data and print a summary.
"""
from __future__ import annotations

import argparse
import json
import sys

from .engine import Applicant, Hall, Policy, allocate, preset_policies
from .engine import lottery


def cmd_verify(manifest_path: str, snapshot_path: str, policy_path: str | None) -> int:
    manifest = json.load(open(manifest_path))
    snap = json.load(open(snapshot_path))
    apps = [Applicant(**a) for a in snap["applicants"]]
    halls = [Hall(**h) for h in snap["halls"]]
    checks = []
    checks.append(("seed matches commitment", lottery.verify_commitment(manifest["revealed_seed"], manifest["seed_commitment"])))
    checks.append(("input snapshot hash", lottery.snapshot_hash(apps, halls) == manifest["input_hash"]))
    if policy_path:
        policy = Policy.model_validate(json.load(open(policy_path)))
        checks.append(("policy hash", policy.hash() == manifest["policy_hash"]))
        res = allocate(apps, halls, policy, manifest["revealed_seed"], seed_commitment=manifest["seed_commitment"])
        checks.append(("outcome hash", res.manifest["outcome_hash"] == manifest["outcome_hash"]))
    ok = all(v for _, v in checks)
    for name, v in checks:
        print(f"{'PASS' if v else 'FAIL'}  {name}")
    if not policy_path:
        print("Pass --policy policy.json to recompute the outcome hash as well.")
    return 0 if ok else 1


def cmd_simulate(n: int) -> int:
    from .data import synthetic
    from .engine.simulate import compare
    apps = [p.applicant for p in synthetic.generate(n=n)]
    halls = synthetic.halls()
    if n < 35000:
        scale = n / 35000
        halls = [Hall(h.id, h.name, h.gender, h.campus, max(1, int(h.capacity * scale)), h.price) for h in halls]
    for r in compare(apps, halls, preset_policies(), "cli", 1):
        s = r["summary"]
        print(f"\n{r['policy']['name']}: {s['allocated']} allocated of {s['eligible']} eligible; "
              f"{s['squatters']} squatter places; seed churn {s['seed_sensitivity']:.1%}, "
              f"beds changed by false finance claims {s['misreport_sensitivity']:.1%}")
        for dim in ("location", "finance", "cohort"):
            print("  " + dim.ljust(10) + "  ".join(f"{b['group']}: {b['rate']:.0%}" for b in r["breakdowns"][dim]))
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="haos")
    sub = ap.add_subparsers(dest="cmd", required=True)
    v = sub.add_parser("verify")
    v.add_argument("manifest")
    v.add_argument("snapshot")
    v.add_argument("--policy")
    t = sub.add_parser("ticket")
    t.add_argument("final_seed")
    t.add_argument("draw_id")
    t.add_argument("--entries", type=int)
    s = sub.add_parser("simulate")
    s.add_argument("--n", type=int, default=35000)
    args = ap.parse_args(argv)
    if args.cmd == "verify":
        return cmd_verify(args.manifest, args.snapshot, args.policy)
    if args.cmd == "ticket":
        tk = lottery.ticket(args.final_seed, args.draw_id)
        print(tk)
        if args.entries:
            print(f"draw key with {args.entries} entries: {lottery.draw_key(tk, args.entries):.12f}")
        return 0
    return cmd_simulate(args.n)


if __name__ == "__main__":
    sys.exit(main())
