# HAOS v3: Hostel Allocation and Occupancy System

Design document, version 3.0 (December 2026)

## 1. The problem, restated

The University of Lagos has about 35,000 registered undergraduates (52,106 students in all, 2024/25) and 10,599 bed spaces. Only 8,211 of those are public undergraduate beds that go through the ballot: 5,123 for women and 3,088 for men (Vice Chancellor, January 2026). The rest are private or postgraduate. UNILAG does not publish how many students apply. Any allocation method leaves most applicants without a bed, and men face worse odds than women before any rule is applied. No formula changes those numbers.

This version covers the Akoka campus only. The College of Medicine at Idi Araba will be considered later.

Two things can still be improved:

1. **Who gets the beds that exist.** The current method is a random ballot. It gives a student whose family lives in Kano the same chance as one who lives fifteen minutes from Akoka, and the same chance to a student who can afford a private flat as to one who cannot.
2. **Whether the person allocated a bed is the person sleeping in it.** Reports from the 2025/2026 session describe bed spaces resold for ₦240,000 to ₦300,000. Every resold bed is a bed the allocation policy never controlled.

HAOS answers both. Allocation is need based, with merit as an entry requirement. Occupancy is verified at the hall and checked through the session.

## 2. What changed, and why

| Version | Allocation rule | What went wrong or changed |
|---|---|---|
| v1 | One weighted score of academics, service, finances, discipline and proximity, ranked across everyone | Weights did not mean what they said; first years and returning students were compared on incompatible inputs; a strict cutoff let small data errors decide thousands of outcomes |
| v2 | Merit and need percentiles inside cohorts, a guaranteed band, a lottery band, reserved pools | Sound, but complex to explain, and it still ranked by merit. Discussion settled that merit should decide who may apply and need should decide who gets a bed |
| v3 | Academic threshold, then one weighted draw with entries from a need grid | Simple enough to explain on one page; every student can recompute their own place |

The decisions behind v3:

- **Merit is a threshold.** Returning students need a CGPA of at least 3.0 (to be tested against 2.5). New entrants count as meeting it. Above the threshold, merit plays no part.
- **Need comes from a grid.** Where the student lives during term (locked at registration) against their financial level. Neither location nor money decides alone.
- **Welfare cases get better odds, and no reserved beds.** A case confirmed by the welfare unit counts as high need and adds one entry.
- **Reps compete.** A small pool (about 1% of beds) is drawn first among verified representatives, by their own entries. Reps who miss out stay in the general draw.
- **Squatters are made legal.** The next students in the draw order receive registered squatter places, up to half of bed capacity (4 in a room of 8, 3 in a room of 6), at a lower fee set by the university. A freed bed goes to the first squatter in line.
- **Payment stays as it is.** Students pay before moving in.
- **Sanctions come later.** The sanction gate exists in the engine and is off by default.

## 3. Principles

1. **Integrity before arithmetic.** A bed that is resold makes every fairness calculation irrelevant for that bed.
2. **Explain every outcome.** Each applicant sees the gates they passed, their entries, their place in the draw and their result.
3. **Anyone can verify a run.** Policy and seed are committed by hash before the draw. Anyone holding the published files can recompute it.
4. **Policy is configuration.** The committee owns the threshold, the grid and the shares. The engine owns correctness.
5. **Prefer records over claims.** Inputs the university already holds beat documents students submit.
6. **Adoptable in parts.** Occupancy verification works with the current ballot.

## 4. The allocation pipeline

Each session runs the same stages in order. Every stage records reason codes for every applicant.

### 4.1 Policy freeze

Before applications close, Student Affairs publishes the policy for the session together with its SHA256 hash, and a SHA256 commitment of a secret seed. Neither can change afterwards.

### 4.2 Application

The student ranks the halls they would accept, accepts the residency terms, and reviews the records that will be used: CGPA, term address, financial level, welfare status, rep status and course registration. Each record can be appealed.

### 4.3 Eligibility gates

| Gate | Default |
|---|---|
| Registered for the current session | On |
| Within the regular duration of the programme | On |
| Not resident in an excluded private hostel on campus | On |
| CGPA at or above the threshold (returning students) | On, 3.0; new entrants exempt |
| No serious sanction in the last N sessions | Off until sanctions are agreed |

### 4.4 Entries from the need grid

| Peak travel time from the term address to the Akoka gate | Lower need | Some need | High need |
|---|---|---|---|
| Under 30 minutes | 1 | 1 | 2 |
| 30 to 60 minutes | 1 | 2 | 3 |
| 60 to 90 minutes | 2 | 2 | 3 |
| 90 to 120 minutes | 2 | 3 | 4 |
| Over 120 minutes | 3 | 3 | 4 |
| Outside Lagos and the Ogun border towns | 3 | 4 | 5 |

A confirmed welfare case counts as high need and adds one entry. The committee can change any cell; the simulator shows the effect before a policy is frozen.

Travel times are measured once a session for every Lagos ward and the Ogun border towns: OSRM driving times on OpenStreetMap, scaled to the weekday morning peak with a factor for each LGA fitted to a small sample of traffic aware times. The table, its method and the map date are published before applications close (scripts/travel_times). A student from any other state sits in the top band, since nobody commutes daily from another state. Straight line distance would be wrong in Lagos, where the lagoon sends Ikorodu, Lekki, Ajah and Island students through a few bridges. Financial level comes from signals the university can check: school type, parents' occupations, dependants, student loan or scholarship status, and how fees were paid in past sessions.

### 4.5 The weighted draw

Each eligible student gets a ticket and a draw key:

```
final_seed = SHA256(revealed_seed + ":" + input_snapshot_hash)
ticket     = SHA256(final_seed + ":" + draw_id)
u          = (first 13 hex digits of ticket, as an integer, + 0.5) / 16^13
draw_key   = ln(u) / entries
```

Students are ordered by draw key, largest first. This gives the same order as pulling names one at a time from a hat in which each student has as many slips as entries (the Efraimidis and Spirakis method). More entries mean better odds, never a guarantee.

The seed was committed before applications closed and the snapshot hash exists only after they close, so nobody could pick a seed that favours a known student. Any student can recompute their own ticket and key in the browser.

There is one draw for each gender, since beds in a hall serve only that group.

### 4.6 Filling places down the order

In each draw order:

1. **Reps pool.** The first verified reps, up to the pool share of beds.
2. **Year group shares**, if the policy sets any (for new entrants or final year students), each filled with the first students of that group not yet placed.
3. **General beds.** Everyone else down the order until the beds run out.
4. **Squatter places.** The next students, up to the squatter share of bed capacity.
5. **Waiting list.** Squatters first, then everyone else in order.

A single order makes spillover automatic: unused share beds simply go to the next student in line.

### 4.7 Hall matching

In draw order, each student with a bed receives their highest ranked hall that still has a bed. If their choices are full, they are offered any remaining hall open to them and may decline. Squatters are matched the same way to squatter places, which each hall has in proportion to its beds. This is serial dictatorship: no student can gain by ranking halls dishonestly.

### 4.8 Run manifest

Each run publishes a manifest: engine version, policy hash, input snapshot hash, seed commitment, revealed seed, final seed, counts, and a hash of the outcome list. A command line verifier recomputes the run from the manifest, the policy and the input snapshot.

The snapshot is pseudonymous, but in a small department its fields could identify a student, so it goes only to an independent auditor. The public gets the manifest, the policy, aggregate outcomes and a ticket checker.

## 5. Occupancy integrity

### 5.1 Offer lifecycle

```
OFFERED ──accept and pay──▶ ACCEPTED ──verified at hall──▶ CHECKED_IN ──▶ ENDED
   │                           │                               │
   └─deadline passes─▶ LAPSED  └─no arrival by deadline─▶ REVOKED     ├─release─▶ RELEASED
                                                                   └─confirmed resale─▶ REVOKED
```

- An offer lapses if not accepted and paid within the deadline (default 7 days).
- An accepted bed is revoked if the student does not complete arrival verification within the arrival window (default 10 days).
- Every lapsed, revoked or released bed goes to the first squatter in line, then down the waiting list.

### 5.2 Arrival verification

The hall officer confirms the student's identity against the university photo record and the bed tag code issued with the offer. The bed is bound to that student for the session.

### 5.3 Sampled audits

Each week, the system selects a random sample of occupied beds per hall (default 5%), from a recorded seed, so officers cannot choose which rooms to visit. The officer records present, absent, or another person present. Another person present, or repeated absence, opens a case.

### 5.4 Official release

A student can release a bed at any time for a refund prorated by the remaining session, minus a small fee. Release carries no penalty. It gives a student who no longer needs a bed a legal option that competes with the resale market.

### 5.5 Cases

Cases are reviewed by Student Affairs. Confirmed resale or illegal occupancy revokes the bed from day one and refers the student to the Student Disciplinary Board. Wider sanctions, including a future eligibility gate, are a later decision.

## 6. Governance

- **Allocation committee** sets the policy each session and signs the freeze.
- **Appeals** cover data errors only, each with a response deadline.
- **Audit log** is append only and hash chained, so deleted or edited entries are detectable.
- **Outcome report** each session: allocation rates by location band, financial level, year group, gender and faculty, plus occupancy verification rates and beds recovered.

## 7. Data and privacy

The Nigeria Data Protection Act 2023 applies throughout, to financial and welfare data in particular.

- **Minimisation.** The engine runs on pseudonymous IDs and only the fields it needs.
- **Restricted fields.** Welfare case details stay with the welfare unit; the engine receives a yes or no.
- **Purpose disclosed.** The term address and family home are collected at registration, locked, and their use in allocation is explained to the student.
- **Impact assessment** before the first live run.
- **Retention.** Applicant data is deleted or anonymised after the appeal window of the following session.
- **Published data** is aggregated or pseudonymous only.

## 8. Product surfaces

| Surface | Users | Purpose |
|---|---|---|
| Admin console | Student Affairs | Compare policies, freeze, run, manage offers, the waiting list, audits, cases and appeals |
| Policy simulator | Allocation committee | Run several policies on the same data; see outcomes by group, chance, and the effect of false finance claims |
| Student portal | Applicants | Apply, rank halls, see the full explanation, recompute ticket and draw key, accept, release, appeal |
| Hall desk | Hall officers | Arrival verification and audit tasks |
| Public record | Everyone | Policy, grid, manifest, aggregate outcomes, ticket checker |

## 9. Architecture

- **Engine** (`backend/haos/engine`): pure Python, no database access, deterministic, unit tested.
- **API** (`backend/haos/api`): FastAPI and SQLAlchemy. SQLite for local runs, Postgres in production.
- **Web** (`frontend`): React and TypeScript with Vite. A TypeScript port of the engine (`frontend/src/demo`) runs the whole product in one static page for demonstrations.

35,000 applicants and 7,700 beds allocate in under a second. The real load is results day, when results are served from precomputed outcomes.

## 10. Rollout

1. **Working mock** on synthetic data (this repository).
2. **Shadow run** on anonymised data from the last session, compared with the ballot, affecting no one.
3. **Occupancy pilot** in one or two halls, running with the existing ballot.
4. **Need based allocation**, once the committee adopts a v3 policy.
5. **Integration and scale**: university sign in, payments, registry import.

## 11. Metrics

- Share of allocated beds with verified arrival
- Beds recovered per session and time from a freed bed to its next acceptance
- Audit findings per 100 beds audited
- Appeal rate and resolution time
- Allocation rates by location band, financial level and year group, against the ballot
- Effect of false finance claims in the simulator, and the rate found in audits of claims

## 12. Risks

| Risk | Mitigation |
|---|---|
| Management does not adopt | Start with the occupancy pilot, which works with the current ballot |
| People who profit from resale resist | System sampled audits, append only log, published counts |
| Students overstate need | Record based signals; random checks of claims; the simulator shows how much false claims would gain |
| Location data is wrong | Locked term address checked against the admission record; ward travel times measured once and published; appeals |
| Students distrust a draw | Full explanations, published manifest, recomputable tickets and draw keys |
| Data protection breach | Pseudonymous engine, restricted fields, impact assessment, retention limits |

## 13. Out of scope for the MVP

- Single sign on with university accounts (the MVP has a demo sign in)
- Payment gateway (the MVP records payment as a step)
- The welfare case workflow (the MVP takes a yes or no)
- SMS notifications and room swaps
- Registry import over an API (the MVP seeds a synthetic dataset)
