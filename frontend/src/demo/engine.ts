// TypeScript port of backend/haos/engine (v3) for the in-browser demo.
// Same stages, same grid, same weighted draw construction as the Python engine.
import { sha256 } from "./sha256";

export type Band = "under30" | "30to60" | "60to90" | "90to120" | "over120" | "outside";
export type Level = "lower" | "some" | "high";
export const BANDS: Band[] = ["under30", "30to60", "60to90", "90to120", "over120", "outside"];
export const LEVELS: Level[] = ["lower", "some", "high"];

export type Applicant = {
  id: string; gender: "F" | "M"; campus: "main"; faculty: string; department: string; level: number;
  new_entrant: boolean; final_year: boolean; location_band: Band; finance_level: Level; cgpa: number | null;
  welfare: boolean; rep: boolean; registered: boolean; within_duration: boolean; sanction_sessions_ago: number | null;
  excluded_hostel: boolean; hall_prefs: string[]; accept_any_hall: boolean;
};
export type Hall = { id: string; name: string; gender: "F" | "M"; campus: "main"; capacity: number; price: number };
export type Policy = {
  name: string; version: string; description: string;
  gates: { require_registration: boolean; require_within_duration: boolean; exclude_private_hostel_residents: boolean; min_cgpa: number | null; freshers_exempt: boolean; sanction_lookback_sessions: number };
  grid: { entries: Record<Band, Record<Level, number>>; welfare_extra_entries: number };
  reps: { share_of_beds: number };
  cohorts: { shares: Record<string, number> };
  squatters: { share_of_beds: number };
  occupancy: { offer_days: number; arrival_days: number; reoffer_hours: number; audit_rate: number; release_fee_share: number; absences_before_case: number };
};
export type Explanation = {
  applicant_id: string; status: "allocated" | "squatter" | "waitlisted" | "ineligible"; reasons: string[];
  segment: string | null; group: string | null; route: string | null; location_band: Band | null; finance_level: Level | null;
  welfare: boolean; entries: number | null; ticket: string | null; draw_key: number | null; draw_position: number | null;
  segment_eligible: number | null; segment_beds: number | null; hall_id: string | null; outside_preferences: boolean;
  waitlist_position: number | null;
};
export type SegmentReport = {
  segment: string; beds: number; eligible: number; average_entries: number | null; reps_capacity: number; reps_members: number;
  reps_allocated: number; cohort_shares: Record<string, { capacity: number; allocated: number }>; draw_allocated: number;
  squatter_capacity: number; squatters: number; waitlisted: number; last_bed_position: number | null;
};
export type Result = {
  explanations: Map<string, Explanation>; assignments: Map<string, string>; squatterAssignments: Map<string, string>;
  waitlists: Record<string, string[]>; segments: SegmentReport[]; manifest: Record<string, any>;
};

export const ENGINE_VERSION = "3.0.0";

export function groupOf(a: Applicant) {
  if (a.new_entrant) return "new";
  if (a.final_year) return "final";
  return "continuing";
}

export const LOCATION_LABELS: Record<string, string> = {
  under30: "Under 30 minutes from Akoka", "30to60": "30 to 60 minutes from Akoka", "60to90": "60 to 90 minutes from Akoka",
  "90to120": "90 to 120 minutes from Akoka", over120: "Over 120 minutes from Akoka", outside: "Outside Lagos and the Ogun border towns",
};
export const FINANCE_LABELS: Record<string, string> = { lower: "Lower financial need", some: "Some financial need", high: "High financial need" };
export const GROUP_LABELS: Record<string, string> = { new: "New entrants", continuing: "Continuing", final: "Final year" };
export const ROUTE_LABELS: Record<string, string> = {
  reps_pool: "Student representatives pool", cohort_share: "Reserved share for your year group", draw: "General draw",
  squatter: "Registered squatter place", waitlist: "Waiting list",
};

// ---------- policy
const defaultGrid = (): Policy["grid"]["entries"] => ({
  under30: { lower: 1, some: 1, high: 2 }, "30to60": { lower: 1, some: 2, high: 3 }, "60to90": { lower: 2, some: 2, high: 3 },
  "90to120": { lower: 2, some: 3, high: 4 }, over120: { lower: 3, some: 3, high: 4 }, outside: { lower: 3, some: 4, high: 5 },
});
const flatGrid = (n: number) => Object.fromEntries(BANDS.map((b) => [b, { lower: n, some: n, high: n }])) as Policy["grid"]["entries"];
const gatesDefault = (): Policy["gates"] => ({ require_registration: true, require_within_duration: true, exclude_private_hostel_residents: true, min_cgpa: 3.0, freshers_exempt: true, sanction_lookback_sessions: 0 });
const occDefault = () => ({ offer_days: 7, arrival_days: 10, reoffer_hours: 48, audit_rate: 0.05, release_fee_share: 0.1, absences_before_case: 2 });

type PolicyInput = { name: string; description?: string; version?: string; gates?: Partial<Policy["gates"]>; grid?: Partial<Policy["grid"]>;
  reps?: Partial<Policy["reps"]>; cohorts?: Partial<Policy["cohorts"]>; squatters?: Partial<Policy["squatters"]>; occupancy?: Partial<Policy["occupancy"]> };

export function makePolicy(p: PolicyInput): Policy {
  return {
    name: p.name, version: p.version ?? "3", description: p.description ?? "",
    gates: { ...gatesDefault(), ...(p.gates ?? {}) },
    grid: { entries: p.grid?.entries ?? defaultGrid(), welfare_extra_entries: p.grid?.welfare_extra_entries ?? 1 },
    reps: { share_of_beds: 0.01, ...(p.reps ?? {}) },
    cohorts: { shares: { ...(p.cohorts?.shares ?? {}) } },
    squatters: { share_of_beds: 0.5, ...(p.squatters ?? {}) },
    occupancy: { ...occDefault(), ...(p.occupancy ?? {}) },
  };
}

export function validatePolicy(p: Policy): string | null {
  if (!p.name?.trim()) return "Give the policy a name";
  for (const b of BANDS) for (const l of LEVELS) {
    const n = p.grid.entries?.[b]?.[l];
    if (!Number.isInteger(n) || n < 1 || n > 10) return `Grid cell ${b}/${l} must be a whole number from 1 to 10`;
  }
  if (p.gates.min_cgpa !== null && (p.gates.min_cgpa < 0 || p.gates.min_cgpa > 5)) return "The CGPA threshold must be between 0 and 5";
  if (p.reps.share_of_beds < 0 || p.reps.share_of_beds > 0.05) return "The reps pool must be between 0 and 5% of beds";
  if (p.squatters.share_of_beds < 0 || p.squatters.share_of_beds > 1) return "Squatter places must be between 0 and 1 times bed capacity";
  const shares = Object.entries(p.cohorts.shares ?? {});
  if (shares.some(([g, s]) => !["new", "final"].includes(g) || s < 0 || s > 0.6)) return "Year group shares are for new or final only, each between 0 and 0.6";
  if (shares.reduce((t, [, s]) => t + s, 0) > 0.8) return "Year group shares cannot take more than 80% of beds";
  if (p.reps.share_of_beds + shares.reduce((t, [, s]) => t + s, 0) > 0.85) return "Reps and year group shares together cannot take more than 85% of beds";
  return null;
}

function canonicalJSON(v: any): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonicalJSON).join(",") + "]";
  return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonicalJSON(v[k])).join(",") + "}";
}

export const policyHash = (p: Policy) => sha256(canonicalJSON(p));

export function presetPolicies(): Policy[] {
  return [
    makePolicy({ name: "Current ballot", description: "Random draw with one entry each, as UNILAG runs it today. No academic threshold, no reps pool, no squatter places.",
      gates: { min_cgpa: null }, grid: { entries: flatGrid(1), welfare_extra_entries: 0 }, reps: { share_of_beds: 0 }, squatters: { share_of_beds: 0 } }),
    makePolicy({ name: "HAOS v3", description: "CGPA 3.0 threshold, need grid from 1 to 5 entries, a 1% reps pool and squatter places at half of bed capacity." }),
    makePolicy({ name: "HAOS v3, threshold 2.5", description: "As HAOS v3 with the academic threshold lowered to 2.5.", gates: { min_cgpa: 2.5 } }),
    makePolicy({ name: "HAOS v3, steeper grid", description: "As HAOS v3 with a wider spread of entries, from 1 to 8, so high need students gain more.",
      grid: { entries: { under30: { lower: 1, some: 1, high: 3 }, "30to60": { lower: 1, some: 2, high: 4 }, "60to90": { lower: 2, some: 3, high: 5 },
        "90to120": { lower: 2, some: 4, high: 6 }, over120: { lower: 3, some: 4, high: 7 }, outside: { lower: 3, some: 5, high: 8 } } } }),
    makePolicy({ name: "HAOS v3, year group shares", description: "As HAOS v3 with 25% of beds drawn among new entrants and 20% among final year students first.",
      cohorts: { shares: { new: 0.25, final: 0.2 } } }),
  ];
}

// ---------- lottery
export const commit = (seed: string) => sha256(seed);
export const finalSeed = (revealed: string, inputHash: string) => sha256(`${revealed}:${inputHash}`);
export const ticket = (final: string, id: string) => sha256(`${final}:${id}`);
export const ticketUnit = (t: string) => (parseInt(t.slice(0, 13), 16) + 0.5) / 16 ** 13;
export const drawKey = (t: string, entries: number) => Math.log(ticketUnit(t)) / entries;
export function newSeed() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
}
export function snapshotHash(apps: Applicant[], halls: Hall[]) {
  const a = [...apps].sort((x, y) => (x.id < y.id ? -1 : 1));
  const h = [...halls].sort((x, y) => (x.id < y.id ? -1 : 1));
  return sha256(canonicalJSON({ applicants: a, halls: h }));
}

// ---------- helpers
export function apportion(total: number, weights: Record<string, number>): Record<string, number> {
  const keys = Object.keys(weights).filter((k) => weights[k] > 0);
  const out: Record<string, number> = Object.fromEntries(Object.keys(weights).map((k) => [k, 0]));
  if (total <= 0 || !keys.length) return out;
  const s = keys.reduce((t, k) => t + weights[k], 0);
  const raw = Object.fromEntries(keys.map((k) => [k, (total * weights[k]) / s]));
  keys.forEach((k) => (out[k] = Math.floor(raw[k])));
  const left = total - keys.reduce((t, k) => t + out[k], 0);
  [...keys].sort((a, b) => (raw[b] - out[b]) - (raw[a] - out[a]) || (a < b ? -1 : 1)).slice(0, left).forEach((k) => out[k]++);
  return out;
}

export function checkGates(a: Applicant, p: Policy): string[] {
  const g = p.gates, r: string[] = [];
  if (g.require_registration && !a.registered) r.push("not_registered");
  if (g.require_within_duration && !a.within_duration) r.push("beyond_programme_duration");
  if (g.exclude_private_hostel_residents && a.excluded_hostel) r.push("resident_in_excluded_hostel");
  if (g.min_cgpa !== null && !(a.new_entrant && g.freshers_exempt)) {
    if (a.cgpa === null) r.push("no_cgpa_record");
    else if (a.cgpa < g.min_cgpa) r.push("below_academic_threshold");
  }
  if (g.sanction_lookback_sessions && a.sanction_sessions_ago !== null && a.sanction_sessions_ago < g.sanction_lookback_sessions) r.push("recent_serious_sanction");
  return r;
}

export function entriesFor(p: Policy, a: Applicant) {
  return a.welfare ? p.grid.entries[a.location_band].high + p.grid.welfare_extra_entries : p.grid.entries[a.location_band][a.finance_level];
}

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function match(order: string[], halls: Hall[], capacity: Record<string, number>, byId: Map<string, Applicant>) {
  const left = { ...capacity };
  const ids = [...halls].sort((a, b) => cmpStr(a.id, b.id)).map((h) => h.id);
  const out = new Map<string, [string, boolean]>();
  for (const aid of order) {
    const a = byId.get(aid)!;
    let choice = a.hall_prefs.find((h) => (left[h] ?? 0) > 0) ?? null;
    let outside = false;
    if (choice === null) {
      const open = ids.filter((h) => left[h] > 0).sort((x, y) => left[y] - left[x] || cmpStr(x, y));
      if (!open.length) continue;
      choice = open[0];
      outside = true;
    }
    left[choice]--;
    out.set(aid, [choice, outside]);
  }
  return out;
}

// ---------- main
export function allocate(apps: Applicant[], halls: Hall[], policy: Policy, revealedSeed: string, opts: { seedCommitment?: string; inputHash?: string } = {}): Result {
  if (opts.seedCommitment && commit(revealedSeed) !== opts.seedCommitment) throw new Error("revealed seed does not match the published commitment");
  const inputHash = opts.inputHash ?? snapshotHash(apps, halls);
  const fseed = finalSeed(revealedSeed, inputHash);
  const byId = new Map(apps.map((a) => [a.id, a]));
  const ex = new Map<string, Explanation>();
  const keys = new Map<string, number>();
  const tickets = new Map<string, string>();
  const eligible: Applicant[] = [];

  for (const a of apps) {
    const e: Explanation = {
      applicant_id: a.id, status: "waitlisted", reasons: [], segment: `${a.gender}/${a.campus}`, group: groupOf(a), route: null,
      location_band: a.location_band, finance_level: a.finance_level, welfare: a.welfare, entries: null, ticket: null, draw_key: null,
      draw_position: null, segment_eligible: null, segment_beds: null, hall_id: null, outside_preferences: false, waitlist_position: null,
    };
    ex.set(a.id, e);
    const reasons = checkGates(a, policy);
    if (reasons.length) { e.status = "ineligible"; e.reasons = reasons; continue; }
    const t = ticket(fseed, a.id);
    const n = entriesFor(policy, a);
    tickets.set(a.id, t);
    keys.set(a.id, drawKey(t, n));
    e.entries = n; e.ticket = t; e.draw_key = Math.round(keys.get(a.id)! * 1e12) / 1e12;
    eligible.push(a);
  }

  const segHalls = new Map<string, Hall[]>();
  for (const h of halls) { const s = `${h.gender}/${h.campus}`; (segHalls.get(s) ?? segHalls.set(s, []).get(s)!).push(h); }
  const segMembers = new Map<string, Applicant[]>();
  for (const a of eligible) { const s = `${a.gender}/${a.campus}`; (segMembers.get(s) ?? segMembers.set(s, []).get(s)!).push(a); }
  for (const [seg, m] of segMembers) if (!segHalls.has(seg)) m.forEach((a) => ex.get(a.id)!.reasons.push("no_halls_for_segment"));

  const assignments = new Map<string, string>();
  const squatterAssignments = new Map<string, string>();
  const waitlists: Record<string, string[]> = {};
  const segments: SegmentReport[] = [];

  for (const seg of [...segHalls.keys()].sort()) {
    const shalls = segHalls.get(seg)!;
    const beds = shalls.reduce((s, h) => s + h.capacity, 0);
    const members = segMembers.get(seg) ?? [];
    const order = [...members].sort((x, y) => keys.get(y.id)! - keys.get(x.id)! || cmpStr(tickets.get(x.id)!, tickets.get(y.id)!)).map((a) => a.id);
    order.forEach((aid, i) => { const e = ex.get(aid)!; e.draw_position = i + 1; e.segment_eligible = order.length; e.segment_beds = beds; });
    const taken = new Map<string, string>();

    const repsCap = Math.floor(policy.reps.share_of_beds * beds);
    const reps = order.filter((aid) => byId.get(aid)!.rep);
    reps.slice(0, repsCap).forEach((aid) => taken.set(aid, "reps_pool"));

    const shareReport: Record<string, { capacity: number; allocated: number }> = {};
    if (seg.endsWith("/main")) {
      for (const [g, share] of Object.entries(policy.cohorts.shares).sort()) {
        const cap = Math.floor(share * beds);
        let got = 0;
        for (const aid of order) {
          if (got >= cap) break;
          if (!taken.has(aid) && groupOf(byId.get(aid)!) === g) { taken.set(aid, "cohort_share"); got++; }
        }
        shareReport[g] = { capacity: cap, allocated: got };
      }
    }

    let left = beds - taken.size;
    for (const aid of order) {
      if (left <= 0) break;
      if (!taken.has(aid)) { taken.set(aid, "draw"); left--; }
    }

    const squatCap = Math.floor(policy.squatters.share_of_beds * beds);
    const squatters: string[] = [];
    for (const aid of order) {
      if (squatters.length >= squatCap) break;
      if (!taken.has(aid)) squatters.push(aid);
    }
    const squatSet = new Set(squatters);
    const rest = order.filter((aid) => !taken.has(aid) && !squatSet.has(aid));
    waitlists[seg] = [...squatters, ...rest];
    waitlists[seg].forEach((aid, i) => { const e = ex.get(aid)!; e.waitlist_position = i + 1; e.route = squatSet.has(aid) ? "squatter" : "waitlist"; });

    const bedOrder = order.filter((aid) => taken.has(aid));
    for (const [aid, [hid, outside]] of match(bedOrder, shalls, Object.fromEntries(shalls.map((h) => [h.id, h.capacity])), byId)) {
      assignments.set(aid, hid);
      const e = ex.get(aid)!;
      e.status = "allocated"; e.route = taken.get(aid)!; e.hall_id = hid; e.outside_preferences = outside;
    }
    const squatCaps = apportion(squatCap, Object.fromEntries(shalls.map((h) => [h.id, h.capacity])));
    for (const [aid, [hid, outside]] of match(squatters, shalls, squatCaps, byId)) {
      squatterAssignments.set(aid, hid);
      const e = ex.get(aid)!;
      e.status = "squatter"; e.hall_id = hid; e.outside_preferences = outside;
    }

    const entries = order.map((aid) => ex.get(aid)!.entries!);
    const drawPositions = bedOrder.filter((aid) => taken.get(aid) === "draw").map((aid) => ex.get(aid)!.draw_position!);
    segments.push({
      segment: seg, beds, eligible: order.length,
      average_entries: entries.length ? Math.round((entries.reduce((s, x) => s + x, 0) / entries.length) * 1e4) / 1e4 : null,
      reps_capacity: repsCap, reps_members: reps.length, reps_allocated: [...taken.values()].filter((r) => r === "reps_pool").length,
      cohort_shares: shareReport, draw_allocated: [...taken.values()].filter((r) => r === "draw").length,
      squatter_capacity: squatCap, squatters: squatters.length, waitlisted: rest.length,
      last_bed_position: drawPositions.length ? Math.max(...drawPositions) : null,
    });
  }

  const lines = [...ex.keys()].map((aid) => `${aid}:${assignments.get(aid) ?? squatterAssignments.get(aid) ?? ""}:${ex.get(aid)!.status}`).sort();
  const manifest = {
    engine_version: ENGINE_VERSION, policy_name: policy.name, policy_hash: policyHash(policy), input_hash: inputHash,
    seed_commitment: opts.seedCommitment ?? commit(revealedSeed), revealed_seed: revealedSeed, final_seed: fseed,
    applicants: apps.length, eligible: eligible.length, beds: halls.reduce((s, h) => s + h.capacity, 0),
    allocated: assignments.size, squatters: squatterAssignments.size, outcome_hash: sha256(lines.join("\n")),
  };
  return { explanations: ex, assignments, squatterAssignments, waitlists, segments, manifest };
}

// ---------- simulator
function rates(apps: Applicant[], allocated: Set<string>, squatters: Set<string>, key: (a: Applicant) => string) {
  const tot: Record<string, number> = {}, got: Record<string, number> = {}, sq: Record<string, number> = {};
  for (const a of apps) {
    const k = key(a);
    tot[k] = (tot[k] ?? 0) + 1;
    if (allocated.has(a.id)) got[k] = (got[k] ?? 0) + 1;
    else if (squatters.has(a.id)) sq[k] = (sq[k] ?? 0) + 1;
  }
  return Object.keys(tot).sort().map((k) => ({ group: k, applicants: tot[k], allocated: got[k] ?? 0, squatters: sq[k] ?? 0, rate: Math.round(((got[k] ?? 0) / tot[k]) * 1e4) / 1e4 }));
}

export function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(rng: () => number, mu: number, sd: number) {
  const u = 1 - rng(), v = rng();
  return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const UP: Record<string, Level> = { lower: "some", some: "high" };

export function evaluate(apps: Applicant[], halls: Hall[], policy: Policy, seed: string, sensitivitySeeds = 1) {
  const result = allocate(apps, halls, policy, seed);
  const allocated = new Set(result.assignments.keys());
  const squatters = new Set(result.squatterAssignments.keys());
  const eligible = apps.filter((a) => result.explanations.get(a.id)!.status !== "ineligible");
  const routes: Record<string, number> = {};
  for (const aid of allocated) { const r = result.explanations.get(aid)!.route ?? "unknown"; routes[r] = (routes[r] ?? 0) + 1; }
  const byId = new Map(apps.map((a) => [a.id, a]));
  let first = 0, outside = 0;
  for (const [aid, hid] of result.assignments) {
    if (byId.get(aid)!.hall_prefs[0] === hid) first++;
    if (result.explanations.get(aid)!.outside_preferences) outside++;
  }
  const churn: number[] = [];
  for (let i = 0; i < sensitivitySeeds; i++) {
    const alt = allocate(apps, halls, policy, `${seed}:alt:${i}`, { inputHash: result.manifest.input_hash }).assignments;
    let same = 0;
    for (const k of allocated) if (alt.has(k)) same++;
    churn.push(1 - same / allocated.size);
  }
  // Gaming: one in ten students who are not high need claim one financial level higher.
  const rng = mulberry32(7919);
  const gamed = apps.map((a) => (UP[a.finance_level] && rng() < 0.1 ? { ...a, finance_level: UP[a.finance_level] } : a));
  const gamedIds = apps.filter((a, i) => a.finance_level !== gamed[i].finance_level).map((a) => a.id);
  const gamedAlloc = allocate(gamed, halls, policy, seed, { inputHash: result.manifest.input_hash }).assignments;
  let same = 0;
  for (const k of allocated) if (gamedAlloc.has(k)) same++;
  const before = gamedIds.filter((id) => allocated.has(id)).length / Math.max(1, gamedIds.length);
  const after = gamedIds.filter((id) => gamedAlloc.has(id)).length / Math.max(1, gamedIds.length);
  const cell = (a: Applicant) => `${LOCATION_LABELS[a.location_band]}, ${FINANCE_LABELS[a.finance_level].toLowerCase()}`;
  return {
    policy, policy_hash: result.manifest.policy_hash, manifest: result.manifest,
    summary: {
      applicants: apps.length, eligible: eligible.length, allocated: allocated.size, squatters: squatters.size, ineligible: apps.length - eligible.length,
      first_choice_share: allocated.size ? first / allocated.size : 0, outside_preferences: outside,
      seed_sensitivity: churn.length ? churn.reduce((s, x) => s + x, 0) / churn.length : null,
      misreport_sensitivity: allocated.size ? 1 - same / allocated.size : null,
      misreport_gain: gamedIds.length ? Math.round((after - before) * 1e4) / 1e4 : null, routes,
    },
    breakdowns: {
      location: rates(apps, allocated, squatters, (a) => LOCATION_LABELS[a.location_band]),
      finance: rates(apps, allocated, squatters, (a) => FINANCE_LABELS[a.finance_level]),
      cell: rates(apps, allocated, squatters, cell),
      cohort: rates(apps, allocated, squatters, (a) => GROUP_LABELS[groupOf(a)]),
      welfare: rates(apps, allocated, squatters, (a) => (a.welfare ? "Welfare case" : "No welfare case")),
      rep: rates(apps, allocated, squatters, (a) => (a.rep ? "Student representative" : "Not a representative")),
      gender: rates(apps, allocated, squatters, (a) => (a.gender === "F" ? "Female" : "Male")),
      faculty: rates(apps, allocated, squatters, (a) => a.faculty),
    },
    segments: result.segments,
  };
}
