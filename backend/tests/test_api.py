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
    assert client.get("/api/admin/overview", headers=A).json()["beds"] == 7700   # 8,211 public beds less Honours, closed this session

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
    assert run["manifest"]["allocated"] == 7700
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


def test_password_sign_in_and_a_new_test_student(client):
    # Staff and seeded student accounts
    assert client.post("/api/auth/login", json={"role": "admin", "username": "affairs", "password": "wrong"}).status_code == 401
    r = client.post("/api/auth/login", json={"role": "admin", "username": "affairs", "password": "Affairs2026"})
    assert r.status_code == 200
    A = {"Authorization": f"Bearer {r.json()['token']}"}
    hall_id = client.get("/api/auth/demo-identities").json()["halls"][0]["id"]
    assert client.post("/api/auth/login", json={"role": "hall", "username": "hall", "password": "Hall2026"}).status_code == 400
    assert client.post("/api/auth/login", json={"role": "hall", "username": "hall", "password": "Hall2026", "hall_id": hall_id}).status_code == 200
    seeded = client.get("/api/admin/applicants?q=0000001", headers=A).json()[0]["matric"]
    assert client.post("/api/auth/login", json={"role": "student", "username": seeded, "password": "Student2026"}).status_code == 200

    # Start a fresh session so a new student can apply
    assert client.post("/api/admin/demo/reset", headers=A, json={}).status_code == 200
    opts = client.get("/api/auth/register-options").json()
    assert opts["applications_open"] is True
    bad = client.post("/api/auth/register", json={"name": "Test One", "password": "secret1", "gender": "F", "faculty": "Arts",
                                                   "department": "English", "level": 300, "home": "Epe", "finance_level": "high"})
    assert bad.status_code == 400 and "CGPA" in bad.text
    r = client.post("/api/auth/register", json={"name": "Test One", "password": "secret1", "gender": "F", "faculty": "Arts",
                                                 "department": "English", "level": 300, "cgpa": 3.4, "home": "Kano",
                                                 "finance_level": "high", "welfare": False, "rep": False})
    assert r.status_code == 200, r.text
    matric = r.json()["matric"]
    assert matric.startswith("99")
    # Their own password works and the default one does not
    assert client.post("/api/auth/login", json={"role": "student", "username": matric, "password": "Student2026"}).status_code == 401
    S = {"Authorization": f"Bearer {client.post('/api/auth/login', json={'role': 'student', 'username': matric, 'password': 'secret1'}).json()['token']}"}
    me = client.get("/api/student/me", headers=S).json()
    assert me["application"]["open"] is True
    assert "HON" not in {h["id"] for h in me["eligible_halls"]}          # Honours is closed this session
    assert any(h["name"] == "Honours Hall" for h in me["closed_halls"])
    assert any(a["name"] == "Ikorodu" and a["band"] == "over120" for a in opts["areas"])
    halls = [h["id"] for h in me["eligible_halls"]][:2]
    assert client.put("/api/student/application", headers=S, json={"hall_prefs": halls, "consent": True}).status_code == 200
    assert any(s["matric"] == matric for s in client.get("/api/auth/demo-identities").json()["students"])

    # Freeze and run: the new student is in the draw with 5 entries (outside Lagos, high need)
    pid = next(p for p in client.get("/api/admin/policies", headers=A).json() if p["name"] == "HAOS v3")["id"]
    run = client.post("/api/admin/runs/commit", headers=A, json={"policy_id": pid})
    assert run.status_code == 200, run.text
    assert client.post(f"/api/admin/runs/{run.json()['id']}/execute", headers=A).status_code == 200
    out = client.get("/api/student/me", headers=S).json()["outcome"]
    assert out["entries"] == 5
    assert out["status"] in ("allocated", "squatter", "waitlisted")
