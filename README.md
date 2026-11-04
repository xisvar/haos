# HAOS: Hostel Allocation and Occupancy System

HAOS allocates scarce university hostel beds in a way every applicant can check, then makes sure the student allocated a bed is the one living in it.

It was designed around the University of Lagos: about 8,000 beds, more than 30,000 applicants a session, a random ballot today, and an active resale market for bed spaces. The design document explains the reasoning: [docs/DESIGN.md](docs/DESIGN.md).

This repository is a working MVP running on synthetic data shaped like a UNILAG session. Hall names, capacities, prices and the Lagos commute bands are illustrative.

## What it does

**Allocation**
- Policies are configuration: weights, bands, cohort shares and reserved pool sizes. The committee changes them without touching code.
- Eligibility gates with reason codes (registration, programme duration, recent serious sanction, excluded private hostel, optional academic standing).
- Reserved pools allocated first: medical and disability need, international students, and a capped, logged discretion pool.
- Beds split by gender, campus (Akoka and Idi Araba) and cohort (new entrants, continuing, final year), with spillover of unused beds.
- Priority inside each cohort from merit and need, both converted to percentiles so weights mean what they say. Merit is a percentile within department and level, so a 3.5 CGPA in Law and a 3.5 in Education are not compared raw.
- A guaranteed band by priority, a lottery band, and a waitlist. Strict ranking and the current pure ballot are both settings.
- A verifiable lottery: the seed is committed before applications close and mixed with the hash of the final applicant list. Any student can recompute their own ticket in the browser.
- Hall matching by serial dictatorship over each student's ranked hall choices. No student gains by ranking dishonestly.
- A run manifest with policy, input, seed and outcome hashes, and a command line verifier.

**Occupancy**
- Offers lapse after a deadline; accepted beds need a verified arrival at the hall desk with a bed tag code.
- Official release with a prorated refund, so a student who no longer needs a bed has a legal option.
- Every lapsed, declined, released or revoked bed goes straight to the next student on the waitlist.
- Weekly audit samples chosen by the system, findings recorded by hall officers, and cases for Student Affairs to confirm or dismiss.
- Data appeals with response deadlines, and an append only, hash chained audit log.

**Policy simulator**
- Runs several policies on the same applicants and compares allocation rates by home region, financial need, merit quintile, cohort, gender and faculty.
- Measures how much of each result is chance (rerun with a new seed) and how much flips when merit records carry small errors. Strict ranking looks precise and fails the second test.

## Surfaces

| Path | For |
|---|---|
| `/admin` | Student Affairs: overview, simulator, allocation run, offers and waitlist, audits, cases, appeals |
| `/student` | Applicants: apply, rank halls, see the full explanation of their result, accept, decline, release, appeal |
| `/hall` | Hall officers: arrival verification, room audits |
| `/public` | Everyone: frozen policy, seed commitment, manifest, outcomes by group, ticket checker |

Sign in is a demo: you pick a role, and for students a matric number. Production would use the university's own accounts.

## Run it

Requirements: Python 3.11 or newer, Node 18 or newer.

```bash
# backend
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m haos.seed                                     # 35,000 synthetic applicants, 8,000 beds
uvicorn haos.api.main:app --port 8000

# frontend, in a second terminal
cd frontend
npm install
npm run dev                                             # http://localhost:5173
```

To serve everything from one process, run `npm run build` in `frontend` and open http://localhost:8000. The API serves the built pages when `frontend/dist` exists.

On Windows you can run `scripts\run.ps1`; on macOS or Linux, `scripts/run.sh`. Each builds the frontend, seeds the database if it does not exist, and starts the server on port 8000.

## Browser demo

`npm run build:demo` in `frontend` produces `frontend/dist-demo/index.html`: one self contained file with the engine and a stand in for the API (`frontend/src/demo`) running in the browser on the same synthetic data. It needs no server, so it can be shared as a static page. State lives in memory and resets on reload; auditor file downloads are only in the full app.

## A five minute walkthrough

1. Open `/admin`, sign in, and go to **Policy simulator**. Compare *Current ballot*, *HAOS balanced* and *Merit first*. Switch the breakdown between home region, financial need and merit quintile.
2. On **Allocation run**, freeze *HAOS balanced*. Note the seed commitment. Run the allocation.
3. On **Overview**, press *Simulate a week of student activity*, then *Move the clock 8 days*. Watch lapsed offers get reoffered.
4. Open `/student` and sign in as one of the demo students. Read *How your result was decided* and recompute your ticket.
5. Sign in as the student marked *Accepted, not yet arrived*, copy the bed tag code, then open `/hall`, choose that student's hall and check them in.
6. On **Audits, cases, appeals**, generate an audit sample. Record *Someone else is in the bed* on the hall desk, then confirm the case and watch the bed go to the waitlist.
7. Open `/public` and check the revealed seed against the commitment.

## Verify a run

From the allocation page, *Download auditor files* saves the manifest, the policy and the pseudonymous input snapshot. Then:

```bash
cd backend
python -m haos.cli verify haos-manifest.json haos-snapshot.json --policy haos-policy.json
python -m haos.cli ticket <final_seed> <draw_id>
python -m haos.cli simulate --n 35000
```

## Tests

```bash
cd backend && python -m pytest -q
```

The engine tests cover gates, percentiles, apportionment, capacity and compatibility, determinism, seed commitments, ticket recomputation, bands, pools, serial dictatorship, spillover and policy validation. The API test runs a whole session: simulate, freeze, run, verify from the snapshot, accept, check in, release and reoffer, lapse after the clock moves, audit, case, appeal, and log chain verification.

## Layout

```
backend/
  haos/engine/     pure allocation engine: models, policy, lottery, allocate, simulate
  haos/api/        FastAPI app, tables, services, routes
  haos/data/       synthetic session generator
  haos/seed.py     database seeding
  haos/cli.py      verify, ticket, simulate
  tests/
frontend/          React and TypeScript (Vite)
docs/DESIGN.md     design document
scripts/           run scripts
updated_haos.py    the original v1 prototype (pandas, single weighted score), kept for reference
```

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `HAOS_DATABASE_URL` | `sqlite:///./haos.db` | Any SQLAlchemy URL. For Postgres, install `psycopg[binary]` and use `postgresql+psycopg://user:pass@host/haos` |
| `HAOS_SECRET` | random at start | Signs demo session tokens. Set it so sign ins survive restarts |
| `HAOS_CORS` | `http://localhost:5173` | Allowed origins for the dev server |

## Status

Built and tested: the engine, the API, all four surfaces, the simulator, the verifier. Tested on SQLite only.

Not built yet: university single sign on, a payment gateway, registry import over an API (the MVP seeds synthetic data), SMS notifications, room swaps, and a background job runner for deadlines (the demo processes deadlines when the clock moves). See section 13 of the design document.
