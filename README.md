# HAOS: Hostel Allocation and Occupancy System

HAOS allocates scarce university hostel beds by need, in a way every applicant can check, then makes sure the student allocated a bed is the one living in it.

It was designed around the University of Lagos: 8,211 public undergraduate beds (5,123 for women, 3,088 for men) for about 35,000 undergraduates, a random ballot today, and bed spaces that cost ₦80,000 a session resold for ₦240,000 to ₦300,000. The design document explains the reasoning: [docs/DESIGN.md](docs/DESIGN.md).

This repository is a working MVP for the Akoka campus. The halls, their genders and fees, and the bed totals are UNILAG's, kept with their sources in [backend/haos/data/akoka.json](backend/haos/data/akoka.json). UNILAG does not publish beds for each hall, so most hall capacities are estimates that add up to the published totals, and every student is invented. Honours Hall is closed for renovation in 2025/26. Travel times are placeholders until [scripts/travel_times](scripts/travel_times) measures them on OpenStreetMap. Idi Araba is out of scope in this version.

## What it does

**Allocation (v3 rules)**
- Policies are configuration: the academic threshold, the need grid, the reps share, optional year group shares and the squatter share. The committee changes them without touching code.
- Eligibility gates with reason codes: course registration, programme duration, excluded private hostels, and a CGPA threshold for returning students (3.0 by default; new entrants count as meeting it).
- Entries from a need grid: peak travel time from the term address to the Akoka gate (under 30 minutes up to over 120, then outside Lagos) against financial need (lower, some, high), from 1 to 5 entries. A confirmed welfare case counts as high need and adds an entry.
- One weighted draw per gender. A student's draw key is ln(u) divided by their entries, where u comes from their ticket, so more entries mean better odds and never a guarantee.
- Down the draw order: a small reps pool first, then any year group shares, then the general beds, then registered squatter places at up to half of bed capacity.
- A verifiable draw: the seed is committed before applications close and mixed with the hash of the final applicant list. Any student can recompute their own ticket and draw key in the browser.
- Hall matching by serial dictatorship in draw order. No student gains by ranking halls dishonestly.
- A run manifest with policy, input, seed and outcome hashes, and a command line verifier.

**Occupancy**
- Offers lapse after a deadline; accepted beds need a verified arrival at the hall desk with a bed tag code.
- Official release with a prorated refund, so a student who no longer needs a bed has a legal option.
- Every lapsed, declined, released or revoked bed goes to the first squatter in line, then down the waiting list.
- Weekly audit samples chosen by the system, findings recorded by hall officers, and cases for Student Affairs to confirm or dismiss.
- Data appeals with response deadlines, and an append only, hash chained audit log.

**Policy simulator**
- Runs several policies on the same applicants and compares bed rates by location band, financial need, grid cell, year group, welfare, reps, gender and faculty.
- Measures how much of each result is chance (rerun with a new seed), and how much one in ten students overstating their finances would change, and gain.

## Surfaces

| Path | For |
|---|---|
| `/admin` | Student Affairs: overview, simulator, allocation run, offers and waiting list, audits, cases, appeals |
| `/student` | Applicants: apply, rank halls, see the full explanation of their result, recompute their ticket, accept, decline, release, appeal |
| `/hall` | Hall officers: arrival verification, room audits |
| `/public` | Everyone: frozen policy and grid, seed commitment, manifest, outcomes by group, ticket checker |
| `/login` | Sign in for every role, with the test accounts |
| `/register` | Create a test student with the records you choose, then follow them through the draw |

Sign in uses test accounts, listed on every sign in page with a "Fill in" button. Production would use the university's own accounts.

| Account | Username | Password |
|---|---|---|
| Student Affairs | `affairs` | `Affairs2026` |
| Hall officer | `hall` (then choose a hall) | `Hall2026` |
| Any of the 35,000 seeded students | their matric number | `Student2026` |
| A test student you create at `/register` | the matric number it is given (starting 99) | the password you chose |

Set `HAOS_ADMIN_PASSWORD`, `HAOS_HALL_PASSWORD` and `HAOS_STUDENT_PASSWORD` to change the defaults. A test student starts with no application. They can apply only while applications are open, so reset the session in the console first if an allocation has already run.

## Run it

Requirements: Python 3.11 or newer, Node 18 or newer.

```bash
# backend
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m haos.seed                                     # 35,000 synthetic applicants, 7,700 open beds
uvicorn haos.api.main:app --port 8000

# frontend, in a second terminal
cd frontend
npm install
npm run dev                                             # http://localhost:5173
```

To serve everything from one process, run `npm run build` in `frontend` and open http://localhost:8000. The API serves the built pages when `frontend/dist` exists.

On Windows you can run `scripts\run.ps1`; on macOS or Linux, `scripts/run.sh`. Each builds the frontend, seeds the database if it does not yet hold a v3 session (an older database is replaced), and starts the server on port 8000.

## Browser demo

`npm run build:demo` in `frontend` produces `frontend/dist-demo/index.html`: one self contained file with the v3 engine and a stand in for the API (`frontend/src/demo`) running in the browser on the same synthetic data. It needs no server, so it can be shared as a static page. State lives in memory and resets on reload; auditor file downloads are only in the full app.

## A five minute walkthrough

1. Open `/admin`, sign in, and go to **Policy simulator**. Compare *Current ballot*, *HAOS v3* and *HAOS v3, steeper grid*. Switch the breakdown between where students live, financial need and grid cell.
2. Start a draft from HAOS v3, change a cell of the grid or the threshold, and include it in the comparison.
3. On **Allocation run**, freeze *HAOS v3*. Note the seed commitment. Run the allocation and read the table by gender.
4. On **Overview**, press *Simulate a week of student activity*, then *Move the clock 8 days*. Watch lapsed offers go to squatters.
5. Open `/student` and sign in as one of the demo students. Read *How your result was decided* and recompute your ticket and draw key.
6. Sign in as the student marked *Accepted, not yet arrived*, copy the bed tag code, then open `/hall`, choose that student's hall and check them in.
7. On **Audits, cases, appeals**, generate an audit sample. Record *Someone else is in the bed* on the hall desk, then confirm the case and watch the bed go to the first squatter.
8. Open `/public` and check the revealed seed against the commitment.

## Verify a run

From the allocation page, *Download auditor files* saves the manifest, the policy and the pseudonymous input snapshot. Then:

```bash
cd backend
python -m haos.cli verify haos-manifest.json haos-snapshot.json --policy haos-policy.json
python -m haos.cli ticket <final_seed> <draw_id> --entries 3
python -m haos.cli simulate --n 35000
```

## Testing against a real or sample dataset

`scripts/v3_test.py` runs the v3 rules and the ballot against a spreadsheet of students (one row per student with stage, CGPA, home area, income bracket and academic role), averages 2,000 seeded draws, and writes odds by group and one row of results per student. `scripts/v3_export.py` turns those results into the datasets behind a results dashboard.

```bash
python scripts/v3_test.py students.xlsx out/
python scripts/v3_export.py out/ dashboard/ students.xlsx
```

## Tests

```bash
cd backend && python -m pytest -q
```

The engine tests cover gates and the threshold, the grid and welfare entries, the weighted draw (4 entries against 1 over 300 seeds), capacity and compatibility, squatters heading the waiting list, the reps pool, year group shares, serial dictatorship, determinism, seed commitments, ticket and key recomputation, and policy validation. The API test runs a whole session: simulate, freeze, run, verify from the snapshot, accept, check in, release to a squatter, lapse after the clock moves, audit, case, appeal, and log chain verification.

## Layout

```
backend/
  haos/engine/     pure allocation engine: models, policy, lottery, allocate, simulate, labels
  haos/api/        FastAPI app, tables, services, routes
  haos/data/       synthetic session generator
  haos/seed.py     database seeding
  haos/cli.py      verify, ticket, simulate
  tests/
frontend/          React and TypeScript (Vite); src/demo holds the in browser engine and API
docs/DESIGN.md     design document
scripts/           run scripts and the spreadsheet test
archive/           the original v1 prototype, kept for reference
```

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `HAOS_DATABASE_URL` | `sqlite:///./haos.db` | Any SQLAlchemy URL. For Postgres, install `psycopg[binary]` and use `postgresql+psycopg://user:pass@host/haos` |
| `HAOS_SECRET` | random at start | Signs demo session tokens. Set it so sign ins survive restarts |
| `HAOS_CORS` | `http://localhost:5173` | Allowed origins for the dev server |

## Status

Built and tested: the v3 engine, the API, all four surfaces, the simulator, the verifier and the browser demo. Tested on SQLite only.

Not built yet: university single sign on, a payment gateway, the welfare case workflow, registry import over an API (the MVP seeds synthetic data), measured travel times per LGA, SMS notifications, room swaps, and a background job runner for deadlines (the demo processes deadlines when the clock moves). See section 13 of the design document.
