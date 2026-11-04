# HAOS v2: Hostel Allocation and Occupancy System

Design document, version 2.0 (November 2026)

## 1. The problem, restated

The University of Lagos has roughly 57,000 students, about 8,000 usable bed spaces, and more than 30,000 applicants each session. Any allocation method leaves over 20,000 applicants without a bed. No formula changes that number.

Two things can still be improved:

1. **Who gets the beds that exist.** The current method is a random ballot among eligible students. It is fair in a narrow statistical sense and ignores need entirely: a student whose family lives in Kano has the same chance as one who lives fifteen minutes from Akoka.
2. **Whether the person allocated a bed is the person sleeping in it.** Reports from the 2025/2026 session describe bed spaces resold for ₦240,000 to ₦300,000 and squatting spaces for up to ₦180,000. Every resold bed is a bed the allocation policy never controlled.

HAOS v1 focused almost entirely on the first problem, using a single weighted score. HAOS v2 treats the second problem as equally important, and rebuilds the first around methods that hold up under noisy data, gaming, and institutional politics.

The name changes accordingly: the O now stands for Occupancy.

## 2. What changed from v1, and why

| v1 | Concern | v2 |
|---|---|---|
| One score, `0.45A + 0.05S + 0.30F + 0.10D + 0.10P`, ranked across everyone | Stated weights differ from real influence; components on different scales; first years and returning students compared on incompatible inputs | Every component is converted to a percentile inside the applicant's own cohort before weighting, so a weight means what it says. Cohorts never compete on a shared raw scale. |
| Strict top N cutoff | Thousands of applicants sit within a few hundredths of the cutoff, where data error decides outcomes | Bands: a guaranteed band, a lottery band, and a waitlist. Strict ranking and pure ballot are both available as settings. |
| Sort and cut | Beds belong to halls with gender, campus and level rules; students have hall preferences | Capacity is split by gender and cohort, then beds are matched to students in priority order by their ranked hall choices (serial dictatorship). No student gains by misreporting preferences. |
| A (academic) with WAEC, JAMB, Post UTME weights; CGPA z score | z scores are unbounded; raw JAMB favours high cutoff courses; NECO and Direct Entry not covered; L undefined | Merit is a percentile within department and level. Freshers use the admission aggregate the university already computes, which covers NECO and Direct Entry. Small departments pool at faculty level. |
| S (academic service) as a flat 0.05 bonus | Course reps are elected; a flat bonus jumps students thousands of places; creates an incentive to seek the role | Removed from the score. A small reserved pool can be configured if the committee wants one, with a published cap. |
| F (financial) from income documents, scholarships, dependants | Informal incomes cannot be documented; scholarships often reward merit; manual verification does not scale | Need is built from signals the university can check against records: home region band, verified external programmes, and a welfare case tier. Claims are audited at random with a published sampling rate. |
| D (discipline) at 10% with a 0.6 floor | Barely varies; penalises freshers for having no record | Removed from the score. A serious sanction in a recent session becomes an eligibility gate. |
| P (proximity) as `1 − exp(−d/10)` from home address | Saturates beyond 40 km; straight line distance misstates Lagos commutes; addresses are self declared and geocode badly | Replaced by commute bands at LGA level inside Lagos and a single band for outside Lagos. Address changes after admission need evidence and are flagged. |
| "No overrides" | Breaks at the first genuine hard case, then gets bent quietly | A discretion pool capped at a published share of beds. Every use records an approver and reason; counts are published each session. |
| RCI multiplier on next year's score | Final year sellers face no next cycle; buyers and staff face nothing; weak against a ₦300,000 sale | Beds are bound to a student identity and verified at the hall; audits are sampled by the system; students can release a bed officially for a partial refund; lapsed and released beds are reoffered automatically. Confirmed resale goes to the Student Disciplinary Board and blocks eligibility. |
| Disability, medical need, international students not mentioned | Real groups the policy must serve | Reserved pools, allocated before the general pool. |

## 3. Principles

1. **Integrity before arithmetic.** A bed that is resold makes every fairness calculation irrelevant for that bed. Occupancy verification ships first.
2. **Explain every outcome.** Each applicant can see the gates they passed, their percentiles, their band, their lottery ticket, and their result.
3. **Anyone can verify a run.** Inputs, policy and seed are committed by hash before the draw. Anyone holding the published files can recompute the result.
4. **Policy is configuration.** The allocation committee owns the weights, shares and pool sizes. The engine owns correctness. Changing a weight never requires a code change.
5. **Prefer records over claims.** Inputs the university already holds beat documents students submit.
6. **Bound discretion, then publish it.** Hard cases exist. They get a capped, logged channel.
7. **Adoptable in parts.** Occupancy verification works with the current ballot. A university can adopt it without first agreeing on a new allocation policy.

## 4. The allocation pipeline

Each session runs the same stages in order. Every stage records reason codes for every applicant.

### 4.1 Policy freeze

Before applications open, Student Affairs publishes the policy version for the session (all weights, shares, pool sizes and gates) together with its SHA256 hash, and a SHA256 commitment of a secret seed. Neither can change after the window opens.

### 4.2 Application

The student applies in the portal and:

- ranks the halls they would accept (the list is already filtered by gender, campus and level rules, and shows each hall's price),
- accepts the residency terms (personal occupancy, release rules, sanctions),
- reviews the record data that will be used and flags any errors.

### 4.3 Eligibility gates

Configurable gates, each with a reason code:

| Gate | Default |
|---|---|
| Registered for the current session | On |
| Within the regular duration of the programme | On |
| No serious sanction in the last N sessions | On, N = 2 |
| Not resident in an excluded private hostel on campus | On |
| Minimum academic standing | Off (the committee can switch it on) |

### 4.4 Reserved pools

Pools are allocated first, each with a capacity per gender:

- **Medical and disability need**, verified by the Medical Centre.
- **International students**, if the university chooses.
- **Discretion**, capped (default 1.5% of beds), with approver and reason recorded per case.
- **Academic roles** (optional, default off), capped.

If a pool has more members than beds, the members enter a lottery inside the pool. Unused pool beds return to the general pool.

### 4.5 Cohorts and capacity

The general pool is split into cohorts by gender and level group (100 level, 200 to 400 level, final year, and the College of Medicine as a separate campus). Each cohort receives a share of its gender's remaining beds, either by fixed share (for example, a guaranteed share for freshers) or in proportion to its applicants. Beds left unused in one cohort spill over to the others.

### 4.6 Priority inside a cohort

```
priority = w_merit × merit_pct + w_need × need_pct
```

- `merit_pct`: CGPA percentile within department and level for returning students; admission aggregate percentile within department for freshers. Departments with fewer than 20 applicants pool at faculty level.
- `need_pct`: percentile of the need index within the cohort.
- `need index = w_region × region_band + w_fin × financial_tier`
  - `region_band`: 1.0 for outside Lagos, then Lagos LGAs in commute bands relative to Akoka (for example 0.7, 0.4, 0.1).
  - `financial_tier`: 0 by default; 0.5 for a verified external signal (listing on the National Social Register, a need based scholarship, a means tested government programme); 1.0 for a welfare office case.

Every component is a percentile within the cohort, so components contribute in proportion to their weights. Ties go to the lottery ticket.

### 4.7 Bands and the lottery

With cohort capacity C:

- **Guaranteed band**: the top `g × C` applicants by priority get a bed.
- **Lottery band**: the next applicants, up to rank `L × C`, enter a lottery for the remaining `(1 − g) × C` beds.
- **Waitlist**: lottery losers in ticket order, then the rest in priority order.

Setting `g = 1` gives strict ranking. Setting `g = 0` and `L` to infinity gives the current ballot. The simulator can compare all three on the same data.

**Verifiable lottery.** Each applicant's ticket is

```
ticket = SHA256(final_seed + ":" + applicant_pseudonym)
final_seed = SHA256(revealed_seed + ":" + input_snapshot_hash)
```

The secret seed was committed before applications closed, and the input snapshot hash only exists after they close, so nobody could choose a seed to favour a known applicant. Any applicant can recompute their own ticket.

### 4.8 Hall matching

All selected applicants of a gender are placed in one processing order. Pools come first, then cohorts interleaved by relative position so that no cohort always chooses first. In that order, each student receives their highest ranked hall that still has a compatible bed. If all their choices are full, they are offered any remaining compatible hall and may decline it.

This is serial dictatorship: simple to explain, and strategy proof, since a student can never improve their outcome by ranking halls dishonestly.

### 4.9 Run manifest

Each run publishes a manifest: policy hash, input snapshot hash, seed commitment, revealed seed, engine version, counts per cohort, cutoffs, and a hash of the outcome list. A command line verifier recomputes the run from the manifest, the policy and the input snapshot.

The input snapshot is pseudonymous, but it holds department, level, merit and need fields, and in a small department those are enough to identify a student. So the snapshot goes only to an independent auditor (internal audit, or an observer the Students' Union nominates). The public gets the manifest, the policy, aggregate outcomes, and a ticket checker that needs nothing beyond the final seed and a draw ID.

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
- Every lapsed, revoked or released bed is reoffered to the next compatible student on the waitlist within the reoffer interval (default 48 hours).

### 5.2 Arrival verification

The hall officer confirms the student's identity against the university photo record and the bed tag code issued with the offer. The bed is bound to that student for the session.

### 5.3 Sampled audits

Each week, the system selects a random sample of occupied beds per hall (default 5%), using a recorded seed so officers cannot choose which rooms to visit. The officer records: present, absent, or another person present. Another person present, or two consecutive absences, opens a case.

### 5.4 Official release

A student can release a bed at any time and receive a refund prorated by the remaining session (minus a small fee). Release carries no penalty. This gives a student who no longer needs a bed a legal option that competes with the black market, and returns the bed to the waitlist.

### 5.5 Cases and sanctions

Cases are reviewed by Student Affairs. A confirmed resale or illegal occupancy revokes the bed, refers the student to the Student Disciplinary Board, and records a sanction that triggers the eligibility gate in later sessions. The occupant found in the bed is also referred.

## 6. Governance

- **Allocation committee** sets the policy each session and signs the policy freeze.
- **Appeals** cover data errors only (wrong CGPA, wrong LGA, missed verification). Each appeal has a response deadline. A corrected record triggers a recalculation for that applicant against the published cutoffs.
- **Discretion pool** cases are counted and published by category each session.
- **Audit log** is append only and hash chained, so deleted or edited entries are detectable.
- **Outcome report** each session: allocation rates by faculty, gender, level, region band and financial tier, plus occupancy verification rates and beds recovered.

## 7. Data and privacy

The Nigeria Data Protection Act 2023 applies to everything here, and to financial and disciplinary data in particular.

- **Minimisation.** The engine runs on pseudonymous applicant IDs and only the fields it needs. Names and matric numbers stay in the portal.
- **Restricted fields.** Welfare case details stay with the welfare office. The engine receives only the tier.
- **Lawful basis and consent.** Students consent to the processing in the application step, with a plain explanation of each field's use.
- **Impact assessment** before the first live run.
- **Retention.** Applicant data is deleted or anonymised after the appeal window of the following session.
- **Published data** is aggregated or pseudonymous only.

## 8. Product surfaces

| Surface | Users | Purpose |
|---|---|---|
| Admin console | Student Affairs, allocation committee | Import records, edit and compare policies, run simulations, run and publish allocations, manage offers, waitlists, audits, cases and appeals |
| Policy simulator | Allocation committee | Run several policies on the same data and compare outcomes by group, plus noise sensitivity |
| Student portal | Applicants | Apply, rank halls, see status and full explanation, accept, release, appeal, view bed tag |
| Hall desk | Hall officers, porters | Arrival verification, audit tasks, recording findings |
| Transparency page | Public | Policy, manifest, cutoffs, aggregate outcomes, ticket verifier |

## 9. Architecture

- **Engine** (`backend/haos/engine`): pure Python with no database access. Input is a list of applicants, halls and a policy; output is a deterministic result with explanations. Unit tested in isolation.
- **API** (`backend/haos/api`): FastAPI and SQLAlchemy. SQLite for local runs, Postgres in production.
- **Web** (`frontend`): React and TypeScript, built with Vite. Mobile first for students and hall officers.
- **Integration**: CSV import from the registry and admissions to start; an API connection to the student portal later. In production, sign in uses the university's existing student and staff accounts.

**Scale.** 35,000 applicants and 8,000 beds take a few seconds to allocate. The real load is the application window and results day, when tens of thousands of students check at once. Results are precomputed and served from cache; the application form writes to a queue.

## 10. Rollout

1. **Simulation** on synthetic data (this repository). Show the committee what each policy does.
2. **Shadow run** on anonymised data from the last session. Compare HAOS outcomes with the ballot, without affecting anyone.
3. **Occupancy pilot** in one or two halls, running with the existing ballot. Measure verification rates and beds recovered.
4. **Full occupancy rollout** across all halls.
5. **Policy change**: the committee adopts a v2 allocation policy, published before the window opens.

Stage 3 can begin before anyone agrees on a new allocation policy, which lowers the political cost of starting.

## 11. Metrics

- Share of allocated beds with verified arrival
- Beds recovered per session (lapsed, released, revoked and reoffered)
- Median time from a bed becoming free to its next acceptance
- Audit findings per 100 beds audited
- Appeal rate and appeal resolution time
- Allocation rates by faculty, gender, level, region band and financial tier
- Share of outcomes that change when only the seed changes (noise sensitivity)

## 12. Risks

| Risk | Mitigation |
|---|---|
| Management does not adopt | Start with the occupancy pilot, which works with the current ballot and recovers beds |
| People who profit from resale resist | System sampled audits, append only log, published counts |
| Registry data is late or wrong | Data error appeals; freeze dates published in advance; fresher pool held until admission closes |
| Students game need signals | Use record based signals; random audits of claims with a published rate; sanctions for false claims |
| Students distrust an algorithm | Full explanations, published manifest, public ticket verifier |
| New partnership hostels change the ratio | Halls carry price tiers; students only rank halls they accept |
| Data protection breach | Pseudonymous engine, restricted fields, impact assessment, retention limits |

## 13. Out of scope for the MVP

- Single sign on with university accounts (the MVP has a demo sign in)
- Payment gateway (the MVP records payment as a step)
- Room swaps between students
- SMS notifications
- Automatic registry import over an API (the MVP imports a synthetic dataset)
