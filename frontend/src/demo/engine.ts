// TypeScript port of backend/haos/engine for the in-browser demo.
// Same stages, same formulas, same lottery construction as the Python engine.
import { sha256 } from "./sha256";

export type Applicant = {
  id: string; gender: "F" | "M"; campus: "main" | "cmul"; faculty: string; department: string; level: number;
  new_entrant: boolean; final_year: boolean; merit_raw: number; region_band: number; financial_tier: number;
  registered: boolean; within_duration: boolean; sanction_sessions_ago: number | null; excluded_hostel: boolean;
  standing_ok: boolean; pools: string[]; hall_prefs: string[]; accept_any_hall: boolean;
};
export type Hall = { id: string; name: string; gender: "F" | "M"; campus: "main" | "cmul"; capacity: number; price: number };
export type Pool = { id: string; label: string; share_of_beds: number; enabled: boolean };
export type Policy = {
  name: string; version: string; description: string;
  gates: { require_registration: boolean; require_within_duration: boolean; sanction_lookback_sessions: number; exclude_private_hostel_residents: boolean; require_academic_standing: boolean };
  pools: Pool[];
  weights: { merit: number; need: number; need_region: number; need_financial: number };
  bands: { guaranteed_share: number; lottery_depth: number | null };
  cohorts: { mode: "fixed" | "proportional"; shares: Record<string, number>; min_department_size: number };
  occupancy: { offer_days: number; arrival_days: number; reoffer_hours: number; audit_rate: number; release_fee_share: number; absences_before_case: number };
};
export type Explanation = {
  applicant_id: string; status: "allocated" | "waitlisted" | "ineligible"; reasons: string[]; segment: string | null; cohort: string | null;
  route: string | null; merit_pct: number | null; need_index: number | null; need_pct: number | null; priority: number | null;
  rank_in_cohort: number | null; cohort_size: number | null; cohort_capacity: number | null; guaranteed_cutoff: number | null;
  ticket: string | null; hall_id: string | null; outside_preferences: boolean; waitlist_position: number | null;
};
export type CohortReport = { cohort: string; applicants: number; capacity: number; guaranteed: number; lottery_entrants: number; lottery_winners: number; spillover_in: number; guaranteed_cutoff: number | null; lottery_floor: number | null };
export type Result = {
  explanations: Map<string, Explanation>; assignments: Map<string, string>; waitlists: Record<string, string[]>;
  cohorts: CohortReport[]; pools: Record<string, Record<string, { capacity: number; members: number; allocated: number }>>; manifest: Record<string, any>;
};

export const ENGINE_VERSION = "2.0.0";

export function groupOf(a: Applicant) {
  if (a.campus === "cmul") return "cmul";
  if (a.new_entrant) return "new";
  if (a.final_year) return "final";
  return "continuing";
}

// ---------- policy
const gatesDefault = () => ({ require_registration: true, require_within_duration: true, sanction_lookback_sessions: 2, exclude_private_hostel_residents: true, require_academic_standing: false });
const occDefault = () => ({ offer_days: 7, arrival_days: 10, reoffer_hours: 48, audit_rate: 0.05, release_fee_share: 0.1, absences_before_case: 2 });
const cohortsDefault = (): Policy["cohorts"] => ({ mode: "fixed", shares: { new: 0.3, continuing: 0.45, final: 0.25 }, min_department_size: 20 });

export function makePolicy(p: Partial<Policy> & { name: string }): Policy {
  return {
    name: p.name, version: p.version ?? "1", description: p.description ?? "",
    gates: { ...gatesDefault(), ...(p.gates ?? {}) },
    pools: (p.pools ?? []).map((x) => ({ ...x, enabled: x.enabled ?? true })),
    weights: { merit: 0.5, need: 0.5, need_region: 0.6, need_financial: 0.4, ...(p.weights ?? {}) },
    bands: { guaranteed_share: 0.5, lottery_depth: 2.0, ...(p.bands ?? {}) },
    cohorts: { ...cohortsDefault(), ...(p.cohorts ?? {}) },
    occupancy: { ...occDefault(), ...(p.occupancy ?? {}) },
  };
}

export function validatePolicy(p: Policy): string | null {
  const w = p.weights;
  if (!p.name?.trim()) return "Give the policy a name";
  if (w.merit + w.need <= 0) return "Merit and need weights cannot both be zero";
  if (w.need > 0 && w.need_region + w.need_financial <= 0) return "Need components cannot both be zero when need has weight";
  if (p.bands.guaranteed_share < 0 || p.bands.guaranteed_share > 1) return "Guaranteed share must be between 0 and 1";
  if (p.bands.lottery_depth !== null && p.bands.lottery_depth < 1) return "Lottery depth must be at least 1";
  if (p.pools.filter((x) => x.enabled).reduce((s, x) => s + x.share_of_beds, 0) > 0.25) return "Reserved pools cannot take more than 25% of beds";
  return null;
}

function canonicalJSON(v: any): string {
  if (v === null || typeof v !== "object") return typeof v === "number" ? pyNum(v) : JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonicalJSON).join(",") + "]";
  return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonicalJSON(v[k])).join(",") + "}";
}
function pyNum(n: number) { return Number.isInteger(n) ? String(n) : String(n); }

export const policyHash = (p: Policy) => sha256(canonicalJSON(p));

export function presetPolicies(): Policy[] {
  const pools: Pool[] = [
    { id: "medical", label: "Medical and disability need", share_of_beds: 0.02, enabled: true },
    { id: "international", label: "International students", share_of_beds: 0.01, enabled: true },
    { id: "discretion", label: "Discretion (capped, logged)", share_of_beds: 0.015, enabled: true },
  ];
  return [
    makePolicy({ name: "Current ballot", description: "Random draw among eligible applicants, as UNILAG runs it today. No pools, no priority.", pools: [], bands: { guaranteed_share: 0, lottery_depth: null }, cohorts: { ...cohortsDefault(), mode: "proportional" } }),
    makePolicy({ name: "HAOS balanced", description: "Equal weight on merit and need. Half of each cohort's beds by priority, the rest by lottery among the next applicants.", pools }),
    makePolicy({ name: "Merit first", description: "Merit carries most of the weight and most beds go by priority.", pools, weights: { merit: 0.8, need: 0.2, need_region: 0.6, need_financial: 0.4 }, bands: { guaranteed_share: 0.7, lottery_depth: 1.6 } }),
    makePolicy({ name: "Need first", description: "Need carries most of the weight, with region weighted above finances.", pools, weights: { merit: 0.3, need: 0.7, need_region: 0.6, need_financial: 0.4 } }),
    makePolicy({ name: "Strict ranking", description: "Every bed by priority with no lottery, close to the v1 design. Shown for comparison.", pools, weights: { merit: 0.6, need: 0.4, need_region: 0.6, need_financial: 0.4 }, bands: { guaranteed_share: 1, lottery_depth: 1 } }),
  ];
}

// ---------- lottery
export const commit = (seed: string) => sha256(seed);
export const finalSeed = (revealed: string, inputHash: string) => sha256(`${revealed}:${inputHash}`);
export const ticket = (final: string, id: string, scope = "") => sha256(scope ? `${final}:${scope}:${id}` : `${final}:${id}`);
export function newSeed() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
}
export function snapshotHash(apps: Applicant[], halls: Hall[]) {
  const a = [...apps].sort((x, y) => (x.id < y.id ? -1 : 1)).map((x) => ({ ...x, pools: [...x.pools].sort() }));
  const h = [...halls].sort((x, y) => (x.id < y.id ? -1 : 1));
  return sha256(canonicalJSON({ applicants: a, halls: h }));
}

// ---------- helpers
export function percentiles(values: Map<string, number>): Map<string, number> {
  const n = values.size;
  const out = new Map<string, number>();
  const ordered = [...values.entries()].sort((a, b) => a[1] - b[1]);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && ordered[j + 1][1] === ordered[i][1]) j++;
    const mid = (i + j) / 2 + 0.5;
    for (let k = i; k <= j; k++) out.set(ordered[k][0], mid / n);
    i = j + 1;
  }
  return out;
}

export function apportion(total: number, weights: Record<string, number>): Record<string, number> {
  const keys = Object.keys(weights).filter((k) => weights[k] > 0);
  const out: Record<string, number> = Object.fromEntries(Object.keys(weights).map((k) => [k, 0]));
  if (total <= 0 || !keys.length) return out;
  const s = keys.reduce((t, k) => t + weights[k], 0);
  const raw = Object.fromEntries(keys.map((k) => [k, (total * weights[k]) / s]));
  keys.forEach((k) => (out[k] = Math.floor(raw[k])));
  let left = total - keys.reduce((t, k) => t + out[k], 0);
  [...keys].sort((a, b) => (raw[b] - out[b]) - (raw[a] - out[a]) || (a < b ? -1 : 1)).slice(0, left).forEach((k) => out[k]++);
  return out;
}

export function checkGates(a: Applicant, p: Policy): string[] {
  const g = p.gates, r: string[] = [];
  if (g.require_registration && !a.registered) r.push("not_registered");
  if (g.require_within_duration && !a.within_duration) r.push("beyond_programme_duration");
  if (g.sanction_lookback_sessions && a.sanction_sessions_ago !== null && a.sanction_sessions_ago < g.sanction_lookback_sessions) r.push("recent_serious_sanction");
  if (g.exclude_private_hostel_residents && a.excluded_hostel) r.push("resident_in_excluded_hostel");
  if (g.require_academic_standing && !a.standing_ok) r.push("below_academic_standing");
  return r;
}

function meritPercentiles(apps: Applicant[], minSize: number) {
  const byDept = new Map<string, Applicant[]>();
  for (const a of apps) {
    const k = [a.faculty, a.department, a.level, a.new_entrant].join("|");
    (byDept.get(k) ?? byDept.set(k, []).get(k)!).push(a);
  }
  const groups = new Map<string, Applicant[]>();
  for (const [k, members] of byDept) {
    const [fac, , level, nw] = k.split("|");
    const key = members.length >= minSize ? k : [fac, "*", level, nw].join("|");
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(...members);
  }
  const out = new Map<string, number>();
  for (const members of groups.values()) percentiles(new Map(members.map((a) => [a.id, a.merit_raw]))).forEach((v, k) => out.set(k, v));
  return out;
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ---------- main
export function allocate(apps: Applicant[], halls: Hall[], policy: Policy, revealedSeed: string, opts: { seedCommitment?: string; inputHash?: string } = {}): Result {
  if (opts.seedCommitment && commit(revealedSeed) !== opts.seedCommitment) throw new Error("revealed seed does not match the published commitment");
  const inputHash = opts.inputHash ?? snapshotHash(apps, halls);
  const fseed = finalSeed(revealedSeed, inputHash);
  const tickets = new Map(apps.map((a) => [a.id, ticket(fseed, a.id)]));
  const ex = new Map<string, Explanation>();
  for (const a of apps) ex.set(a.id, {
    applicant_id: a.id, status: "waitlisted", reasons: [], segment: null, cohort: null, route: null, merit_pct: null, need_index: null,
    need_pct: null, priority: null, rank_in_cohort: null, cohort_size: null, cohort_capacity: null, guaranteed_cutoff: null,
    ticket: tickets.get(a.id)!, hall_id: null, outside_preferences: false, waitlist_position: null,
  });

  const eligible: Applicant[] = [];
  for (const a of apps) {
    const reasons = checkGates(a, policy);
    const e = ex.get(a.id)!;
    if (reasons.length) { e.status = "ineligible"; e.reasons = reasons; e.ticket = null; } else eligible.push(a);
  }
  const merit = meritPercentiles(eligible, policy.cohorts.min_department_size);
  for (const a of eligible) ex.get(a.id)!.merit_pct = r6(merit.get(a.id)!);

  const segBeds: Record<string, number> = {}, segHalls: Record<string, Hall[]> = {};
  for (const h of halls) {
    const s = `${h.gender}/${h.campus}`;
    segBeds[s] = (segBeds[s] ?? 0) + h.capacity;
    (segHalls[s] ??= []).push(h);
  }
  const segMembers: Record<string, Applicant[]> = {};
  for (const a of eligible) {
    const s = `${a.gender}/${a.campus}`;
    ex.get(a.id)!.segment = s;
    (segMembers[s] ??= []).push(a);
  }

  const selected: Record<string, [number, string][]> = {};
  const waitlists: Record<string, string[]> = {};
  const cohortReports: CohortReport[] = [];
  const poolReports: Result["pools"] = {};
  const w = policy.weights;
  const wsum = w.merit + w.need;
  const nsum = w.need_region + w.need_financial || 1;

  for (const seg of Object.keys(segBeds).sort()) {
    const beds = segBeds[seg];
    const members = segMembers[seg] ?? [];
    const taken = new Set<string>();
    selected[seg] = [];
    let poolUsed = 0, poolOrder = 0;
    poolReports[seg] = {};
    for (const pool of policy.pools) {
      if (!pool.enabled) continue;
      const cap = Math.floor(pool.share_of_beds * beds);
      const cands = members.filter((a) => a.pools.includes(pool.id) && !taken.has(a.id))
        .map((a) => [ticket(fseed, a.id, `pool:${pool.id}`), a] as const).sort((x, y) => cmpStr(x[0], y[0])).map((x) => x[1]);
      const winners = cands.slice(0, cap);
      for (const a of winners) {
        taken.add(a.id);
        ex.get(a.id)!.route = `pool:${pool.id}`;
        selected[seg].push([-1 + poolOrder * 1e-6, a.id]);
        poolOrder++;
      }
      for (const a of cands.slice(cap)) ex.get(a.id)!.reasons.push(`pool_${pool.id}_full`);
      poolUsed += winners.length;
      poolReports[seg][pool.id] = { capacity: cap, members: cands.length, allocated: winners.length };
    }
    const remaining = beds - poolUsed;

    const byGroup: Record<string, Applicant[]> = {};
    for (const a of members) if (!taken.has(a.id)) (byGroup[groupOf(a)] ??= []).push(a);
    const groups = Object.keys(byGroup).sort();
    let cw: Record<string, number>;
    if (seg.endsWith("/cmul") || policy.cohorts.mode === "proportional") cw = Object.fromEntries(groups.map((g) => [g, byGroup[g].length]));
    else {
      cw = Object.fromEntries(groups.map((g) => [g, policy.cohorts.shares[g] ?? 0]));
      if (Object.values(cw).reduce((s, x) => s + x, 0) <= 0) cw = Object.fromEntries(groups.map((g) => [g, byGroup[g].length]));
    }
    const caps = apportion(remaining, cw);

    const cohortWait: Record<string, string[]> = {}, cohortSel: Record<string, string[]> = {};
    let spare = remaining;
    for (const g of groups) {
      const cohort = byGroup[g];
      const cname = `${seg}/${g}`;
      const cap = caps[g] ?? 0;
      const needRaw = new Map(cohort.map((a) => [a.id, (w.need_region * a.region_band + w.need_financial * a.financial_tier) / nsum]));
      const needPct = percentiles(needRaw);
      const mpct = percentiles(new Map(cohort.map((a) => [a.id, merit.get(a.id)!])));
      const prio = new Map(cohort.map((a) => [a.id, (w.merit * mpct.get(a.id)! + w.need * needPct.get(a.id)!) / wsum]));
      const ranked = [...cohort].sort((x, y) => prio.get(y.id)! - prio.get(x.id)! || cmpStr(tickets.get(x.id)!, tickets.get(y.id)!));
      const n = ranked.length;
      ranked.forEach((a, i) => {
        const e = ex.get(a.id)!;
        e.cohort = cname; e.need_index = r6(needRaw.get(a.id)!); e.need_pct = r6(needPct.get(a.id)!); e.priority = r6(prio.get(a.id)!);
        e.rank_in_cohort = i + 1; e.cohort_size = n; e.cohort_capacity = cap;
      });
      const gCount = Math.min(n, Math.floor(policy.bands.guaranteed_share * cap));
      const guaranteed = ranked.slice(0, gCount);
      const depth = policy.bands.lottery_depth;
      const lotEnd = depth === null ? n : Math.min(n, Math.max(cap, Math.ceil(depth * cap)));
      const poolL = ranked.slice(gCount, lotEnd).sort((x, y) => cmpStr(tickets.get(x.id)!, tickets.get(y.id)!));
      const seats = cap - gCount;
      const winners = poolL.slice(0, seats), losers = poolL.slice(seats), below = ranked.slice(lotEnd);
      guaranteed.forEach((a) => (ex.get(a.id)!.route = "guaranteed"));
      winners.forEach((a) => (ex.get(a.id)!.route = "lottery_won"));
      losers.forEach((a) => (ex.get(a.id)!.route = "lottery_lost"));
      below.forEach((a) => (ex.get(a.id)!.route = "below_lottery"));
      cohortSel[g] = [...guaranteed, ...winners].map((a) => a.id);
      cohortWait[g] = [...losers, ...below].map((a) => a.id);
      spare -= cohortSel[g].length;
      const cutoff = guaranteed.length ? prio.get(guaranteed[guaranteed.length - 1].id)! : null;
      cohort.forEach((a) => (ex.get(a.id)!.guaranteed_cutoff = cutoff === null ? null : r6(cutoff)));
      cohortReports.push({
        cohort: cname, applicants: n, capacity: cap, guaranteed: guaranteed.length, lottery_entrants: poolL.length,
        lottery_winners: winners.length, spillover_in: 0, guaranteed_cutoff: cutoff === null ? null : r6(cutoff),
        lottery_floor: lotEnd > gCount ? r6(prio.get(ranked[lotEnd - 1].id)!) : null,
      });
    }

    const merged: [number, string, string, string][] = [];
    for (const [g, lst] of Object.entries(cohortWait)) {
      const size = Math.max(1, lst.length);
      lst.forEach((aid, pos) => merged.push([(pos + 1) / size, tickets.get(aid)!, aid, g]));
    }
    merged.sort((a, b) => a[0] - b[0] || cmpStr(a[1], b[1]));
    const take = Math.max(0, spare);
    for (const [, , aid, g] of merged.slice(0, take)) {
      ex.get(aid)!.route = "spillover";
      cohortSel[g].push(aid);
      cohortReports.find((r) => r.cohort === `${seg}/${g}`)!.spillover_in++;
    }
    for (const lst of Object.values(cohortSel)) {
      const size = Math.max(1, lst.length);
      lst.forEach((aid, pos) => selected[seg].push([(pos + 0.5) / size, aid]));
    }
    waitlists[seg] = merged.slice(take).map((m) => m[2]);
    waitlists[seg].forEach((aid, pos) => (ex.get(aid)!.waitlist_position = pos + 1));
  }

  const byId = new Map(apps.map((a) => [a.id, a]));
  const left = new Map(halls.map((h) => [h.id, h.capacity]));
  const assignments = new Map<string, string>();
  for (const [seg, entries] of Object.entries(selected)) {
    const hallIds = segHalls[seg].map((h) => h.id).sort();
    entries.sort((a, b) => a[0] - b[0] || cmpStr(tickets.get(a[1])!, tickets.get(b[1])!));
    for (const [, aid] of entries) {
      const a = byId.get(aid)!;
      let choice = a.hall_prefs.find((h) => hallIds.includes(h) && (left.get(h) ?? 0) > 0) ?? null;
      let outside = false;
      if (!choice) {
        const open = hallIds.filter((h) => left.get(h)! > 0).sort((x, y) => left.get(y)! - left.get(x)! || cmpStr(x, y));
        if (!open.length) continue;
        choice = open[0]; outside = true;
      }
      left.set(choice, left.get(choice)! - 1);
      assignments.set(aid, choice);
      const e = ex.get(aid)!;
      e.status = "allocated"; e.hall_id = choice; e.outside_preferences = outside; e.waitlist_position = null;
    }
  }

  const lines = [...ex.keys()].map((aid) => `${aid}:${assignments.get(aid) ?? ""}:${ex.get(aid)!.status}`).sort();
  const manifest = {
    engine_version: ENGINE_VERSION, policy_name: policy.name, policy_hash: policyHash(policy), input_hash: inputHash,
    seed_commitment: opts.seedCommitment ?? commit(revealedSeed), revealed_seed: revealedSeed, final_seed: fseed,
    applicants: apps.length, eligible: eligible.length, beds: halls.reduce((s, h) => s + h.capacity, 0), allocated: assignments.size,
    outcome_hash: sha256(lines.join("\n")),
  };
  return { explanations: ex, assignments, waitlists, cohorts: cohortReports, pools: poolReports, manifest };
}

// ---------- simulator
export function regionLabel(band: number) {
  if (band >= 0.95) return "Outside Lagos";
  if (band >= 0.55) return "Lagos, far";
  if (band >= 0.25) return "Lagos, middle";
  return "Lagos, near";
}
export const FIN_LABELS: Record<string, string> = { "0": "No signal", "0.5": "Verified external signal", "1": "Welfare case" };
const GROUP_LABELS: Record<string, string> = { new: "New entrants", continuing: "Continuing", final: "Final year", cmul: "College of Medicine" };

function rates(apps: Applicant[], allocated: Set<string>, key: (a: Applicant) => string) {
  const tot: Record<string, number> = {}, got: Record<string, number> = {};
  for (const a of apps) {
    const k = key(a);
    tot[k] = (tot[k] ?? 0) + 1;
    if (allocated.has(a.id)) got[k] = (got[k] ?? 0) + 1;
  }
  return Object.keys(tot).sort().map((k) => ({ group: k, applicants: tot[k], allocated: got[k] ?? 0, rate: Math.round(((got[k] ?? 0) / tot[k]) * 1e4) / 1e4 }));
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

export function evaluate(apps: Applicant[], halls: Hall[], policy: Policy, seed: string, sensitivitySeeds = 1) {
  const result = allocate(apps, halls, policy, seed);
  const allocated = new Set(result.assignments.keys());
  const eligible = apps.filter((a) => result.explanations.get(a.id)!.status !== "ineligible");
  const routes: Record<string, number> = {};
  for (const aid of allocated) {
    const r = result.explanations.get(aid)!.route ?? "unknown";
    const k = r.startsWith("pool:") ? "pool" : r;
    routes[k] = (routes[k] ?? 0) + 1;
  }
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
  const rng = mulberry32(7919);
  const noisy = apps.map((a) => ({ ...a, merit_raw: a.merit_raw + gauss(rng, 0, a.new_entrant ? 1.5 : 0.1) }));
  const noisyAlloc = allocate(noisy, halls, policy, seed, { inputHash: result.manifest.input_hash }).assignments;
  let same = 0;
  for (const k of allocated) if (noisyAlloc.has(k)) same++;
  const meritQ = (a: Applicant) => {
    const q = Math.min(4, Math.floor((result.explanations.get(a.id)!.merit_pct ?? 0) * 5));
    return `Q${q + 1} ` + ["(lowest)", "", "", "", "(highest)"][q];
  };
  return {
    policy, policy_hash: result.manifest.policy_hash, manifest: result.manifest,
    summary: {
      applicants: apps.length, eligible: eligible.length, allocated: allocated.size, ineligible: apps.length - eligible.length,
      first_choice_share: allocated.size ? first / allocated.size : 0, outside_preferences: outside,
      seed_sensitivity: churn.length ? churn.reduce((s, x) => s + x, 0) / churn.length : null,
      data_noise_sensitivity: allocated.size ? 1 - same / allocated.size : null, routes,
    },
    breakdowns: {
      gender: rates(eligible, allocated, (a) => (a.gender === "F" ? "Female" : "Male")),
      cohort: rates(eligible, allocated, (a) => GROUP_LABELS[groupOf(a)]),
      region: rates(eligible, allocated, (a) => regionLabel(a.region_band)),
      financial: rates(eligible, allocated, (a) => FIN_LABELS[String(a.financial_tier)] ?? String(a.financial_tier)),
      merit: rates(eligible, allocated, meritQ),
      faculty: rates(eligible, allocated, (a) => a.faculty),
    },
    cohorts: result.cohorts,
  };
}
