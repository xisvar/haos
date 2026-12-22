import json

import pytest
from fastapi.testclient import TestClient


@pytest.fixture(scope="module")
def client():
    from haos.seed import seed
    seed(n=12000, rng_seed=11)
    from haos.api.main import app
    return TestClient(app)


def login(client, role, subject=None):
    r = client.post("/api/auth/demo", json={"role": role, "subject": subject})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_full_session(client, tmp_path):
    A = login(client, "admin")
    assert client.get("/api/admin/overview").status_code == 401
    assert client.get("/api/admin/overview", headers=A).json()["beds"] == 8000

    pols = client.get("/api/admin/policies", headers=A).json()
    balanced = next(p for p in pols if p["name"] == "HAOS v3")
    sim = client.post("/api/admin/simulate", headers=A, json={"policy_ids": [pols[0]["id"], balanced["id"]], "sensitivity_seeds": 1})
    assert sim.status_code == 200, sim.text
    assert len(sim.json()["results"]) == 2

    ids = client.get("/api/auth/demo-identities").json()
    matric = ids["students"][0]["matric"]
    S = login(client, "student", matric)
    me = client.get("/api/student/me", headers=S).json()
    prefs = [h["id"] for h in me["eligible_halls"]][:2]
    r = client.put("/api/student/application", headers=S, json={"hall_prefs": prefs, "accept_any_hall": True, "consent": True})
    assert r.status_code == 200, r.text

    run = client.post("/api/admin/runs/commit", headers=A, json={"policy_id": balanced["id"]}).json()
    assert run["status"] == "committed" and len(run["seed_commitment"]) == 64
    assert client.get("/api/public/summary").json()["stage"] == "policy_frozen"
    assert client.put("/api/student/application", headers=S, json={"hall_prefs": prefs, "consent": True}).status_code == 409

    run = client.post(f"/api/admin/runs/{run['id']}/execute", headers=A).json()
    assert run["status"] == "executed"
    assert run["manifest"]["allocated"] == 8000
    assert run["manifest"]["squatters"] > 0
    pub = client.get("/api/public/summary").json()
    assert pub["stage"] == "allocated" and pub["manifest"]["outcome_hash"]

    # Independent verification from the auditor snapshot
    snap = client.get("/api/admin/snapshot", headers=A).json()
    (tmp_path / "m.json").write_text(json.dumps(run["manifest"]))
    (tmp_path / "s.json").write_text(json.dumps(snap))
    (tmp_path / "p.json").write_text(json.dumps(balanced["body"]))
    from haos.cli import cmd_verify
    assert cmd_verify(str(tmp_path / "m.json"), str(tmp_path / "s.json"), str(tmp_path / "p.json")) == 0

    # A student with an offer accepts, checks in, then releases
    offers = client.get("/api/admin/offers?status=offered", headers=A).json()
    o = offers["items"][0]
    S2 = login(client, "student", o["matric"])
    acc = client.post(f"/api/student/offers/{o['id']}/accept", headers=S2).json()
    assert acc["status"] == "accepted" and acc["tag_code"]
    H = login(client, "hall", o["hall_id"])
    found = client.get(f"/api/hall/arrivals?q={o['matric']}", headers=H).json()
    assert found and found[0]["id"] == o["id"]
    assert client.post("/api/hall/checkin", headers=H, json={"offer_id": o["id"], "tag_code": "WRONG1"}).status_code == 400
    ok = client.post("/api/hall/checkin", headers=H, json={"offer_id": o["id"], "tag_code": acc["tag_code"]})
    assert ok.json()["status"] == "checked_in"
    before = client.get("/api/admin/overview", headers=A).json()["offers"]["reoffers"]
    rel = client.post(f"/api/student/offers/{o['id']}/release", headers=S2).json()
    assert rel["status"] == "released" and rel["refund"] > 0
    assert client.get("/api/admin/overview", headers=A).json()["offers"]["reoffers"] == before + 1
    # The freed bed went to the first squatter in line
    newest = client.get("/api/admin/offers?status=offered", headers=A).json()["items"]
    reoffer = max(newest, key=lambda x: x["id"])
    S3 = login(client, "student", reoffer["matric"])
    assert client.get("/api/student/me", headers=S3).json()["outcome"]["status"] == "squatter"

    # Demo activity, then time passes and deadlines are processed
    act = client.post("/api/admin/demo/activity", headers=A, json={"accept_rate": 0.8, "arrival_rate": 0.9, "release_rate": 0.01}).json()
    assert act["accepted"] > 0
    adv = client.post("/api/admin/clock/advance", headers=A, json={"days": 8}).json()
    assert adv["processed"]["lapsed"] > 0 and adv["processed"]["reoffered"] > 0

    # Audit round, a finding, and a confirmed case
    rnd = client.post("/api/admin/audits/round", headers=A).json()
    assert rnd["tasks"] > 0
    hall_id = next(iter(rnd["per_hall"]))
    H2 = login(client, "hall", hall_id)
    task = next(t for t in client.get("/api/hall/audits", headers=H2).json() if t["status"] == "pending")
    assert client.post(f"/api/hall/audits/{task['id']}", headers=H2, json={"finding": "other_person", "note": "Occupant said she paid a senior"}).status_code == 200
    case = client.get("/api/admin/cases?status=open", headers=A).json()[0]
    assert client.post(f"/api/admin/cases/{case['id']}/resolve", headers=A, json={"decision": "confirmed", "note": "Resale admitted"}).status_code == 200
    assert client.get("/api/admin/cases?status=confirmed", headers=A).json()[0]["offer"]["status"] == "revoked"

    # Appeals
    assert client.post("/api/student/appeals", headers=S, json={"field": "home", "message": "My home LGA is Ikorodu, not Surulere."}).status_code == 200
    ap = client.get("/api/admin/appeals", headers=A).json()[0]
    assert client.post(f"/api/admin/appeals/{ap['id']}/resolve", headers=A, json={"decision": "upheld", "response": "Corrected"}).status_code == 200

    # Student view carries an explanation
    me = client.get("/api/student/me", headers=S).json()
    assert me["outcome"]["status"] in ("allocated", "squatter", "waitlisted", "ineligible")

    assert client.get("/api/admin/log/verify", headers=A).json()["valid"] is True
    assert client.post("/api/admin/demo/reset", headers=A).status_code == 200
    assert client.get("/api/public/summary").json()["stage"] == "applications_open"
