from collections import Counter

import pytest

from haos.data import synthetic
from haos.engine import Applicant, Hall, Policy, allocate, preset_policies
from haos.engine import lottery
from haos.engine.allocate import apportion, percentiles
from haos.engine.policy import Bands, Pool, Weights


def mk(i, **kw):
    base = dict(id=f"S{i:03d}", gender="F", campus="main", faculty="Arts", department="English", level=300,
                new_entrant=False, final_year=False, merit_raw=3.0, region_band=0.4, hall_prefs=["A", "B"])
    base.update(kw)
    return Applicant(**base)


@pytest.fixture(scope="module")
def synth():
    people = synthetic.generate(n=6000, seed=7)
    return [p.applicant for p in people], [
        Hall(id=h.id, name=h.name, gender=h.gender, campus=h.campus, capacity=h.capacity // 6, price=h.price)
        for h in synthetic.halls()
    ]


def test_percentiles_ties_share_rank():
    p = percentiles({"a": 1, "b": 2, "c": 2, "d": 3})
    assert p["a"] == pytest.approx(0.125)
    assert p["b"] == p["c"] == pytest.approx(0.5)
    assert p["d"] == pytest.approx(0.875)


def test_apportion_sums_to_total():
    out = apportion(101, {"x": 0.3, "y": 0.45, "z": 0.25})
    assert sum(out.values()) == 101
    assert apportion(10, {"x": 0, "y": 1}) == {"x": 0, "y": 10}


def test_gates_record_reasons():
    a = mk(1, registered=False, sanction_sessions_ago=0)
    res = allocate([a], [Hall("A", "A", "F", "main", 5)], Policy(name="t"), "seed")
    e = res.explanations[a.id]
    assert e.status == "ineligible"
    assert set(e.reasons) == {"not_registered", "recent_serious_sanction"}


def test_capacity_and_compatibility(synth):
    apps, halls = synth
    for policy in preset_policies():
        res = allocate(apps, halls, policy, "seed")
        per_hall = Counter(res.hall_assignments.values())
        caps = {h.id: h for h in halls}
        assert all(per_hall[h] <= caps[h].capacity for h in per_hall)
        by_id = {a.id: a for a in apps}
        for aid, hid in res.hall_assignments.items():
            assert by_id[aid].gender == caps[hid].gender
            assert by_id[aid].campus == caps[hid].campus
            assert res.explanations[aid].status == "allocated"
        waiting = {aid for lst in res.waitlists.values() for aid in lst}
        assert not waiting & set(res.hall_assignments)
        # Demand far exceeds supply, so every bed should be used.
        assert len(res.hall_assignments) == sum(h.capacity for h in halls)


def test_deterministic_and_seed_dependent(synth):
    apps, halls = synth
    p = preset_policies()[1]
    a = allocate(apps, halls, p, "seed-one")
    b = allocate(apps, halls, p, "seed-one")
    c = allocate(apps, halls, p, "seed-two")
    assert a.manifest["outcome_hash"] == b.manifest["outcome_hash"]
    assert a.manifest["outcome_hash"] != c.manifest["outcome_hash"]


def test_commitment_must_match(synth):
    apps, halls = synth
    with pytest.raises(ValueError):
        allocate(apps, halls, Policy(name="t"), "real", seed_commitment=lottery.commit("other"))
    res = allocate(apps, halls, Policy(name="t"), "real", seed_commitment=lottery.commit("real"))
    assert res.manifest["seed_commitment"] == lottery.commit("real")


def test_ticket_is_recomputable_from_manifest(synth):
    apps, halls = synth
    res = allocate(apps, halls, Policy(name="t"), "abc")
    m = res.manifest
    assert lottery.final_seed(m["revealed_seed"], m["input_hash"]) == m["final_seed"]
    a = apps[42]
    assert res.explanations[a.id].ticket == lottery.ticket(m["final_seed"], a.id)
    assert lottery.snapshot_hash(apps, halls) == m["input_hash"]


def test_ballot_ignores_priority(synth):
    apps, halls = synth
    ballot = next(p for p in preset_policies() if p.name == "Current ballot")
    res = allocate(apps, halls, ballot, "seed")
    routes = Counter(res.explanations[a].route for a in res.hall_assignments)
    assert set(routes) <= {"lottery_won", "spillover"}


def test_strict_ranking_respects_priority():
    apps = [mk(i, merit_raw=1 + i * 0.1, region_band=0.4) for i in range(30)]
    halls = [Hall("A", "A", "F", "main", 10)]
    p = Policy(name="strict", weights=Weights(merit=1, need=0), bands=Bands(guaranteed_share=1.0, lottery_depth=1.0))
    res = allocate(apps, halls, p, "seed")
    winners = {a.id for a in apps[-10:]}
    assert set(res.hall_assignments) == winners


def test_lottery_band_bounds():
    apps = [mk(i, merit_raw=1 + i * 0.1) for i in range(40)]
    halls = [Hall("A", "A", "F", "main", 10)]
    p = Policy(name="b", weights=Weights(merit=1, need=0), bands=Bands(guaranteed_share=0.5, lottery_depth=2.0))
    res = allocate(apps, halls, p, "seed")
    # Top 5 guaranteed; 5 more drawn from ranks 6 to 20; ranks 21 and below cannot win.
    ranked = sorted(apps, key=lambda a: -a.merit_raw)
    assert {a.id for a in ranked[:5]} <= set(res.hall_assignments)
    assert not {a.id for a in ranked[20:]} & set(res.hall_assignments)
    assert len(res.hall_assignments) == 10


def test_pool_capacity_and_priority():
    apps = [mk(i, pools=["medical"]) for i in range(5)] + [mk(100 + i, merit_raw=5.0) for i in range(100)]
    halls = [Hall("A", "A", "F", "main", 100)]
    p = Policy(name="p", pools=[Pool(id="medical", label="m", share_of_beds=0.03)])
    res = allocate(apps, halls, p, "seed")
    pool_winners = [a for a in apps[:5] if res.explanations[a.id].route == "pool:medical"]
    assert len(pool_winners) == 3
    assert all(a.id in res.hall_assignments for a in pool_winners)


def test_serial_dictatorship_gives_top_priority_first_choice():
    hi = mk(1, merit_raw=5.0, hall_prefs=["A", "B"])
    lo = mk(2, merit_raw=1.0, hall_prefs=["A", "B"])
    halls = [Hall("A", "A", "F", "main", 1), Hall("B", "B", "F", "main", 1)]
    p = Policy(name="s", weights=Weights(merit=1, need=0), bands=Bands(guaranteed_share=1.0, lottery_depth=1.0))
    res = allocate([hi, lo], halls, p, "seed")
    assert res.hall_assignments[hi.id] == "A"
    assert res.hall_assignments[lo.id] == "B"


def test_outside_preferences_flagged():
    a = mk(1, hall_prefs=["A"])
    b = mk(2, hall_prefs=["A"], merit_raw=1.0)
    halls = [Hall("A", "A", "F", "main", 1), Hall("B", "B", "F", "main", 1)]
    p = Policy(name="s", weights=Weights(merit=1, need=0), bands=Bands(guaranteed_share=1.0, lottery_depth=1.0))
    res = allocate([a, b], halls, p, "seed")
    assert res.explanations[b.id].outside_preferences is True
    assert res.hall_assignments[b.id] == "B"


def test_spillover_fills_unused_cohort_beds():
    finals = [mk(i, final_year=True, level=400) for i in range(2)]
    cont = [mk(100 + i) for i in range(50)]
    halls = [Hall("A", "A", "F", "main", 20)]
    res = allocate(finals + cont, halls, Policy(name="s"), "seed")
    assert len(res.hall_assignments) == 20
    assert any(res.explanations[a].route == "spillover" for a in res.hall_assignments)


def test_policy_hash_changes_with_weights():
    a = Policy(name="x")
    b = Policy(name="x", weights=Weights(merit=0.6, need=0.4))
    assert a.hash() == Policy(name="x").hash()
    assert a.hash() != b.hash()


def test_policy_rejects_oversized_pools():
    with pytest.raises(ValueError):
        Policy(name="x", pools=[Pool(id="a", label="a", share_of_beds=0.2), Pool(id="b", label="b", share_of_beds=0.1)])
