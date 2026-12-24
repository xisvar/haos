import math
from collections import Counter

import pytest

from haos.data import synthetic
from haos.engine.models import LOCATION_BANDS
from haos.engine import Applicant, Hall, Policy, allocate, preset_policies
from haos.engine import lottery
from haos.engine.allocate import apportion
from haos.engine.policy import Cohorts, Gates, NeedGrid, Reps, Squatters


def mk(i, **kw):
    base = dict(id=f"S{i:03d}", gender="F", campus="main", faculty="Arts", department="English", level=300,
                new_entrant=False, final_year=False, location_band="30to60", finance_level="some", cgpa=3.5,
                hall_prefs=["A", "B"])
    base.update(kw)
    return Applicant(**base)


def no_extras(**kw) -> Policy:
    """v3 rules with the reps pool and squatter places off, for small focused tests."""
    return Policy(name="t", reps=Reps(share_of_beds=0), squatters=Squatters(share_of_beds=0), **kw)


@pytest.fixture(scope="module")
def synth():
    people = synthetic.generate(n=6000, seed=7)
    return [p.applicant for p in people], [
        Hall(id=h.id, name=h.name, gender=h.gender, campus=h.campus, capacity=h.capacity // 6, price=h.price)
        for h in synthetic.halls()
    ]


def test_apportion_sums_to_total():
    out = apportion(101, {"x": 0.3, "y": 0.45, "z": 0.25})
    assert sum(out.values()) == 101
    assert apportion(10, {"x": 0, "y": 1}) == {"x": 0, "y": 10}


def test_gates_record_reasons():
    a = mk(1, registered=False, cgpa=2.4)
    res = allocate([a], [Hall("A", "A", "F", "main", 5)], Policy(name="t"), "seed")
    e = res.explanations[a.id]
    assert e.status == "ineligible"
    assert set(e.reasons) == {"not_registered", "below_academic_threshold"}


def test_freshers_exempt_from_threshold_and_threshold_can_be_off():
    fresher = mk(1, new_entrant=True, level=100, cgpa=None)
    low = mk(2, cgpa=2.0)
    halls = [Hall("A", "A", "F", "main", 5)]
    res = allocate([fresher, low], halls, Policy(name="t"), "seed")
    assert res.explanations[fresher.id].status == "allocated"
    assert res.explanations[low.id].status == "ineligible"
    res = allocate([fresher, low], halls, Policy(name="t", gates=Gates(min_cgpa=None)), "seed")
    assert res.explanations[low.id].status == "allocated"


def test_entries_follow_grid_and_welfare():
    p = Policy(name="t")
    apps = [mk(1, location_band="under30", finance_level="lower"), mk(2, location_band="outside", finance_level="high"),
            mk(3, location_band="under30", finance_level="lower", welfare=True)]
    res = allocate(apps, [Hall("A", "A", "F", "main", 1)], p, "seed")
    assert res.explanations["S001"].entries == 1
    assert res.explanations["S002"].entries == 5
    # Welfare moves to high need and gains one extra entry: under 30 minutes, high (2) plus 1.
    assert res.explanations["S003"].entries == 3


def test_grid_must_be_complete():
    with pytest.raises(ValueError):
        NeedGrid(entries={"under30": {"lower": 1, "some": 1, "high": 2}})
    with pytest.raises(ValueError):
        NeedGrid(entries={b: {"lower": 0, "some": 1, "high": 1} for b in LOCATION_BANDS})


def test_more_entries_win_more_often():
    """Over many seeds, 4 entries should win roughly as the weighted draw predicts against 1 entry."""
    hi = [mk(i, location_band="90to120", finance_level="high") for i in range(50)]          # 4 entries
    lo = [mk(100 + i, location_band="under30", finance_level="lower") for i in range(50)]  # 1 entry
    halls = [Hall("A", "A", "F", "main", 20)]
    wins = Counter()
    for s in range(300):
        res = allocate(hi + lo, halls, no_extras(), f"s{s}")
        for aid in res.hall_assignments:
            wins["hi" if aid < "S100" else "lo"] += 1
    share_hi = wins["hi"] / (wins["hi"] + wins["lo"])
    assert 0.75 < share_hi < 0.9


def test_draw_key_orders_by_entries_for_same_ticket():
    t = lottery.ticket("f", "x")
    assert lottery.draw_key(t, 4) > lottery.draw_key(t, 1)
    assert 0 < lottery.ticket_unit(t) < 1


def test_capacity_and_compatibility(synth):
    apps, halls = synth
    for policy in preset_policies():
        res = allocate(apps, halls, policy, "seed")
        per_hall = Counter(res.hall_assignments.values())
        caps = {h.id: h for h in halls}
        assert all(per_hall[h] <= caps[h].capacity for h in per_hall)
        by_id = {a.id: a for a in apps}
        for aid, hid in {**res.hall_assignments, **res.squatter_assignments}.items():
            assert by_id[aid].gender == caps[hid].gender
            assert by_id[aid].campus == caps[hid].campus
        assert not set(res.hall_assignments) & set(res.squatter_assignments)
        waiting = {aid for lst in res.waitlists.values() for aid in lst}
        assert not waiting & set(res.hall_assignments)
        assert len(res.hall_assignments) == sum(h.capacity for h in halls)
        sq_per_hall = Counter(res.squatter_assignments.values())
        for hid, n in sq_per_hall.items():
            assert n <= math.ceil(policy.squatters.share_of_beds * caps[hid].capacity)


def test_squatters_are_next_in_order_and_head_the_waitlist():
    apps = [mk(i) for i in range(40)]
    halls = [Hall("A", "A", "F", "main", 10)]
    res = allocate(apps, halls, Policy(name="t", reps=Reps(share_of_beds=0)), "seed")
    order = sorted(apps, key=lambda a: res.explanations[a.id].draw_position)
    assert {a.id for a in order[:10]} == set(res.hall_assignments)
    assert {a.id for a in order[10:15]} == set(res.squatter_assignments)
    wl = res.waitlists["F/main"]
    assert wl[:5] == [a.id for a in order[10:15]]
    assert all(res.explanations[a].status == "squatter" for a in wl[:5])


def test_reps_pool_caps_and_losers_stay_in_draw():
    reps = [mk(i, rep=True) for i in range(10)]
    others = [mk(100 + i) for i in range(190)]
    halls = [Hall("A", "A", "F", "main", 100)]
    res = allocate(reps + others, halls, Policy(name="t", reps=Reps(share_of_beds=0.03), squatters=Squatters(share_of_beds=0)), "seed")
    routes = Counter(res.explanations[a.id].route for a in reps if a.id in res.hall_assignments)
    assert routes["reps_pool"] == 3
    assert all(res.explanations[a.id].status in ("allocated", "waitlisted") for a in reps)


def test_cohort_share_reserves_beds_for_new_entrants():
    new = [mk(i, new_entrant=True, level=100, cgpa=None, location_band="under30", finance_level="lower") for i in range(30)]
    cont = [mk(100 + i, location_band="outside", finance_level="high") for i in range(100)]
    halls = [Hall("A", "A", "F", "main", 20)]
    res = allocate(new + cont, halls, no_extras(cohorts=Cohorts(shares={"new": 0.5})), "seed")
    got_new = sum(1 for a in new if a.id in res.hall_assignments)
    assert got_new >= 10
    assert sum(1 for a in new if res.explanations[a.id].route == "cohort_share") == 10


def test_serial_dictatorship_in_draw_order():
    a, b = mk(1, hall_prefs=["A", "B"]), mk(2, hall_prefs=["A", "B"])
    halls = [Hall("A", "A", "F", "main", 1), Hall("B", "B", "F", "main", 1)]
    res = allocate([a, b], halls, no_extras(), "seed")
    first = min((a, b), key=lambda x: res.explanations[x.id].draw_position)
    assert res.hall_assignments[first.id] == "A"


def test_outside_preferences_flagged():
    a, b = mk(1, hall_prefs=["A"]), mk(2, hall_prefs=["A"])
    halls = [Hall("A", "A", "F", "main", 1), Hall("B", "B", "F", "main", 1)]
    res = allocate([a, b], halls, no_extras(), "seed")
    second = max((a, b), key=lambda x: res.explanations[x.id].draw_position)
    assert res.explanations[second.id].outside_preferences is True
    assert res.hall_assignments[second.id] == "B"


def test_ballot_is_one_entry_each(synth):
    apps, halls = synth
    ballot = next(p for p in preset_policies() if p.name == "Current ballot")
    res = allocate(apps, halls, ballot, "seed")
    assert {e.entries for e in res.explanations.values() if e.entries is not None} == {1}
    assert not res.squatter_assignments
    assert set(Counter(res.explanations[a].route for a in res.hall_assignments)) == {"draw"}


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


def test_ticket_and_key_recomputable_from_manifest(synth):
    apps, halls = synth
    res = allocate(apps, halls, Policy(name="t"), "abc")
    m = res.manifest
    assert lottery.final_seed(m["revealed_seed"], m["input_hash"]) == m["final_seed"]
    a = next(x for x in apps if res.explanations[x.id].status != "ineligible")
    e = res.explanations[a.id]
    assert e.ticket == lottery.ticket(m["final_seed"], a.id)
    assert e.draw_key == pytest.approx(lottery.draw_key(e.ticket, e.entries))
    assert lottery.snapshot_hash(apps, halls) == m["input_hash"]


def test_policy_hash_changes_with_settings():
    a = Policy(name="x")
    assert a.hash() == Policy(name="x").hash()
    assert a.hash() != Policy(name="x", gates=Gates(min_cgpa=2.5)).hash()


def test_policy_rejects_oversized_shares():
    with pytest.raises(ValueError):
        Policy(name="x", cohorts=Cohorts(shares={"new": 0.5, "final": 0.4}))
    with pytest.raises(ValueError):
        Cohorts(shares={"continuing": 0.2})


def test_real_akoka_halls():
    recs = synthetic.hall_records()
    assert sum(h["capacity"] for h in recs if h["gender"] == "F") == 5123   # VC's public undergraduate totals
    assert sum(h["capacity"] for h in recs if h["gender"] == "M") == 3088
    assert "HON" not in {h.id for h in synthetic.halls()}                    # closed halls never reach the draw
    assert synthetic.band_for_home("Lagos Mainland") == "under30"
    assert synthetic.band_for_home("Kano") == "outside"
