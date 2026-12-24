// In-browser stand-in for the FastAPI backend, so the whole product runs as one static page.
// It mirrors the routes in backend/haos/api and keeps state in memory until the page reloads.
import {
  Applicant, Band, Explanation, FINANCE_LABELS, GROUP_LABELS, Hall, LOCATION_LABELS, Policy, ROUTE_LABELS, allocate, commit, evaluate, groupOf,
  makePolicy, mulberry32, newSeed, policyHash, presetPolicies, validatePolicy,
} from "./engine";
import { sha256 } from "./sha256";
import { DATA, FACULTIES, HALLS, HALL_RECORDS, Person, STATES, TRAVEL, TRAVEL_KIND, bandForHome, bandForMinutes, engineView, generate, minutesForHome } from "./synthetic";

// Test credentials, the same as the full app's defaults.
const ADMIN_PASSWORD = "Affairs2026";
const HALL_PASSWORD = "Hall2026";
const STUDENT_PASSWORD = "Student2026";

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

type Bed = { id: number; hall_id: string; block: string; room: string; bed: number };
type Offer = {
  id: number; run_id: number; applicant_id: string; bed_id: number; hall_id: string; source: "initial" | "reoffer"; status: string; tag_code: string;
  created_at: number; offer_deadline: number; accepted_at: number | null; arrival_deadline: number | null; checked_in_at: number | null;
  ended_at: number | null; end_reason: string | null; refund: number | null; outside_preferences: boolean;
};
type Run = { id: number; policy_id: number; status: "committed" | "executed"; seed_secret: string; seed_commitment: string; manifest: any; report: any; committed_at: number; executed_at: number | null };
type PolicyRow = { id: number; name: string; body: Policy; hash: string; created_at: number; frozen: boolean };
type WL = { segment: string; position: number; applicant_id: string; status: "waiting" | "offered" };
type Task = { id: number; round: number; hall_id: string; offer_id: number; status: "pending" | "done"; finding: string | null; note: string | null; created_at: number; recorded_at: number | null };
type Case = { id: number; offer_id: number; applicant_id: string; kind: string; status: string; detail: string; opened_at: number; resolved_at: number | null; resolution_note: string | null };
type Appeal = { id: number; applicant_id: string; field: string; message: string; status: string; response: string | null; created_at: number; due_at: number; resolved_at: number | null };
type Log = { id: number; at: number; actor: string; action: string; payload: any; prev_hash: string; hash: string };

const DAY = 86400000;
const SESSION_DAYS = 270;
const ACTIVE = ["offered", "accepted", "checked_in"];
const iso = (t: number | null) => (t == null ? null : new Date(t).toISOString().slice(0, 19));

// ------------------------------------------------------------------ state
let people: Person[] = [];
let byId = new Map<string, Person>();
let byMatric = new Map<string, Person>();
let beds: Bed[] = [];
let bedById = new Map<number, Bed>();
const halls: Hall[] = HALLS.map((h) => ({ ...h }));
const hallById = new Map(halls.map((h) => [h.id, h]));
let policies: PolicyRow[] = [];
let runs: Run[] = [];
let outcomes = new Map<string, Explanation>();
let waitlist: WL[] = [];
let offers: Offer[] = [];
let tasks: Task[] = [];
let cases: Case[] = [];
let appeals: Appeal[] = [];
let logs: Log[] = [];
let clockOffset = 0;
let seq = { policy: 0, run: 0, offer: 0, task: 0, case: 0, appeal: 0, log: 0 };
let aggCache: any = null;

const now = () => Math.floor((Date.now() + clockOffset * DAY) / 1000) * 1000;

function log(actor: string, action: string, payload: any) {
  const prev = logs.length ? logs[logs.length - 1].hash : "0".repeat(64);
  const at = now();
  const body = JSON.stringify({ actor, action, at: iso(at), payload, prev });
  logs.push({ id: ++seq.log, at, actor, action, payload, prev_hash: prev, hash: sha256(body) });
}

function savePolicy(p: Policy, actor: string) {
  const row: PolicyRow = { id: ++seq.policy, name: p.name, body: p, hash: policyHash(p), created_at: now(), frozen: false };
  policies.push(row);
  log(actor, "policy_saved", { policy_id: row.id, name: p.name, hash: row.hash });
  return row;
}

function init() {
  people = generate(35000, 2026);
  byId = new Map(people.map((p) => [p.id, p]));
  byMatric = new Map(people.map((p) => [p.matric, p]));
  beds = [];
  let id = 0;
  for (const h of halls) for (let i = 0; i < h.capacity; i++) {
    const room = Math.floor(i / 4);
    beds.push({ id: ++id, hall_id: h.id, block: "ABCDEFGH"[Math.floor(room / 50)], room: `${Math.floor((room % 50) / 10) + 1}${String((room % 10) + 1).padStart(2, "0")}`, bed: (i % 4) + 1 });
  }
  bedById = new Map(beds.map((b) => [b.id, b]));
  presetPolicies().forEach((p) => savePolicy(p, "system:seed"));
  log("system:seed", "session_seeded", { applicants: people.length, beds: beds.length });
}

const currentRun = () => runs[runs.length - 1] ?? null;
const executedRun = () => [...runs].reverse().find((r) => r.status === "executed") ?? null;
const policyOf = (run: Run) => policies.find((p) => p.id === run.policy_id)!.body;

function engineInputs(): [Applicant[], Hall[]] {
  return [people.filter((p) => p.applied).map((p) => engineView(p)), halls];
}

// ------------------------------------------------------------------ views
const REASON_LABELS: Record<string, string> = {
  not_registered: "Course registration for this session is not complete", beyond_programme_duration: "Beyond the regular duration of the programme",
  recent_serious_sanction: "A serious disciplinary sanction in a recent session", resident_in_excluded_hostel: "Already resident in an excluded private hostel on campus",
  below_academic_threshold: "CGPA below the academic threshold set for this session", no_cgpa_record: "No CGPA on record for a returning student",
  no_halls_for_segment: "No open halls serve this gender",
};
const bedLabel = (b: Bed) => `Block ${b.block}, Room ${b.room}, Bed ${b.bed}`;

function offerView(o: Offer, withTag = false, withPerson = false) {
  const h = hallById.get(o.hall_id)!, b = bedById.get(o.bed_id)!;
  const d: any = {
    id: o.id, status: o.status, source: o.source, hall_id: o.hall_id, hall: h.name, price: h.price, bed: bedLabel(b), bed_id: b.id,
    created_at: iso(o.created_at), offer_deadline: iso(o.offer_deadline), accepted_at: iso(o.accepted_at), arrival_deadline: iso(o.arrival_deadline),
    checked_in_at: iso(o.checked_in_at), ended_at: iso(o.ended_at), end_reason: o.end_reason, refund: o.refund, outside_preferences: o.outside_preferences,
  };
  if (withTag && ["accepted", "checked_in"].includes(o.status)) d.tag_code = o.tag_code;
  if (withPerson) {
    const a = byId.get(o.applicant_id)!;
    Object.assign(d, { applicant_id: a.id, matric: a.matric, name: a.name, gender: a.gender, department: a.department, level: a.level });
  }
  return d;
}

function explanationView(e: Explanation) {
  const out: any = { ...e };
  out.route_label = ROUTE_LABELS[e.route ?? ""] ?? null;
  out.reason_labels = e.reasons.map((r) => REASON_LABELS[r] ?? r.replaceAll("_", " "));
  out.hall_name = e.hall_id ? hallById.get(e.hall_id)!.name : null;
  out.location_label = e.location_band ? LOCATION_LABELS[e.location_band] : null;
  out.finance_label = e.finance_level ? FINANCE_LABELS[e.finance_level] : null;
  if (e.segment) {
    const g = e.segment.split("/")[0];
    out.segment_label = g === "F" ? "Women" : "Men";
  }
  if (e.group) out.group_label = GROUP_LABELS[e.group];
  return out;
}

function offerCounts() {
  const by_status: Record<string, number> = {};
  for (const o of offers) by_status[o.status] = (by_status[o.status] ?? 0) + 1;
  return { by_status, reoffers: offers.filter((o) => o.source === "reoffer").length };
}

function runView(r: Run) {
  const p = policies.find((x) => x.id === r.policy_id)!;
  return { id: r.id, status: r.status, policy_id: p.id, policy_name: p.name, policy_hash: p.hash, seed_commitment: r.seed_commitment,
    committed_at: iso(r.committed_at), executed_at: iso(r.executed_at), manifest: r.manifest, report: r.report };
}

function aggregates() {
  if (aggCache) return aggCache;
  const groups: Record<string, Record<string, [number, number, number]>> = {};
  const status_counts: Record<string, number> = {};
  for (const [aid, e] of outcomes) {
    status_counts[e.status] = (status_counts[e.status] ?? 0) + 1;
    const a = byId.get(aid)!;
    const keys: Record<string, string> = {
      gender: a.gender === "F" ? "Women" : "Men", cohort: GROUP_LABELS[groupOf(a)], location: LOCATION_LABELS[a.location_band],
      finance: FINANCE_LABELS[a.finance_level], faculty: a.faculty,
    };
    for (const [dim, k] of Object.entries(keys)) {
      const cell = ((groups[dim] ??= {})[k] ??= [0, 0, 0]);
      cell[0]++;
      if (e.status === "allocated") cell[1]++;
      else if (e.status === "squatter") cell[2]++;
    }
  }
  aggCache = {
    status_counts,
    breakdowns: Object.fromEntries(Object.entries(groups).map(([dim, d]) => [dim, Object.keys(d).sort().map((k) => ({ group: k, applicants: d[k][0], allocated: d[k][1], squatters: d[k][2], rate: d[k][0] ? d[k][1] / d[k][0] : 0 }))])),
  };
  return aggCache;
}

// ------------------------------------------------------------------ lifecycle
function tag() {
  const al = "ACDEFGHJKMNPQRTUVWXY3479";
  const b = new Uint8Array(6);
  crypto.getRandomValues(b);
  return Array.from(b).map((x) => al[x % al.length]).join("");
}
function end(o: Offer, status: string, reason: string) { o.status = status; o.ended_at = now(); o.end_reason = reason; }

function reoffer(freed: Offer, actor: string) {
  const h = hallById.get(freed.hall_id)!;
  const seg = `${h.gender}/${h.campus}`;
  const entry = waitlist.find((w) => w.segment === seg && w.status === "waiting");
  if (!entry) return null;
  const run = runs.find((r) => r.id === freed.run_id)!;
  const t = now();
  const o: Offer = {
    id: ++seq.offer, run_id: run.id, applicant_id: entry.applicant_id, bed_id: freed.bed_id, hall_id: freed.hall_id, source: "reoffer",
    status: "offered", tag_code: tag(), created_at: t, offer_deadline: t + policyOf(run).occupancy.offer_days * DAY, accepted_at: null,
    arrival_deadline: null, checked_in_at: null, ended_at: null, end_reason: null, refund: null,
    outside_preferences: !byId.get(entry.applicant_id)!.hall_prefs.includes(h.id),
  };
  offers.push(o);
  entry.status = "offered";
  log(actor, "bed_reoffered", { bed_id: freed.bed_id, from_offer: freed.id, to_offer: o.id, waitlist_position: entry.position });
  return o;
}

function accept(o: Offer, actor: string) {
  if (o.status !== "offered") throw new HttpError(400, "This offer can no longer be accepted");
  if (now() > o.offer_deadline) throw new HttpError(400, "The acceptance deadline has passed");
  o.status = "accepted"; o.accepted_at = now();
  o.arrival_deadline = now() + policyOf(runs.find((r) => r.id === o.run_id)!).occupancy.arrival_days * DAY;
  log(actor, "offer_accepted", { offer_id: o.id, applicant_id: o.applicant_id });
}
function decline(o: Offer, actor: string) {
  if (o.status !== "offered") throw new HttpError(400, "Only an open offer can be declined");
  end(o, "declined", "declined_by_student");
  log(actor, "offer_declined", { offer_id: o.id });
  reoffer(o, actor);
}
function release(o: Offer, actor: string) {
  if (!["accepted", "checked_in"].includes(o.status)) throw new HttpError(400, "Only an accepted bed can be released");
  const pol = policyOf(runs.find((r) => r.id === o.run_id)!);
  const used = Math.max(0, Math.floor((now() - (o.checked_in_at ?? now())) / DAY) / SESSION_DAYS);
  const refund = Math.round((hallById.get(o.hall_id)!.price * Math.max(0, 1 - used) * (1 - pol.occupancy.release_fee_share)) / 100) * 100;
  end(o, "released", "released_by_student");
  o.refund = refund;
  log(actor, "bed_released", { offer_id: o.id, refund });
  reoffer(o, actor);
}
function processDeadlines(actor: string) {
  const t = now();
  const lapsed = offers.filter((o) => o.status === "offered" && o.offer_deadline < t);
  const noShow = offers.filter((o) => o.status === "accepted" && (o.arrival_deadline ?? Infinity) < t);
  lapsed.forEach((o) => end(o, "lapsed", "not_accepted_by_deadline"));
  noShow.forEach((o) => end(o, "revoked", "no_arrival_by_deadline"));
  let reoffered = 0;
  for (const o of [...lapsed, ...noShow]) if (reoffer(o, actor)) reoffered++;
  const s = { lapsed: lapsed.length, revoked_no_arrival: noShow.length, reoffered };
  log(actor, "deadlines_processed", s);
  return s;
}
function openCase(o: Offer, kind: string, detail: string, actor: string) {
  const ex = cases.find((c) => c.offer_id === o.id && c.status === "open");
  if (ex) { ex.detail += `\n${detail}`; return; }
  const c: Case = { id: ++seq.case, offer_id: o.id, applicant_id: o.applicant_id, kind, status: "open", detail, opened_at: now(), resolved_at: null, resolution_note: null };
  cases.push(c);
  log(actor, "case_opened", { case_id: c.id, offer_id: o.id, kind });
}

// ------------------------------------------------------------------ router
type Ident = { role: string; subject: string; actor: string };
function ident(token: string | null, role?: string): Ident {
  if (!token) throw new HttpError(401, "Sign in to continue");
  const [r, s] = token.split("|");
  if (role && r !== role) throw new HttpError(403, `This page is for ${role} accounts`);
  return { role: r, subject: s, actor: `${r}:${s}` };
}
const pause = () => new Promise((r) => setTimeout(r, 30));

export async function handle(method: string, url: string, body: any, token: string | null): Promise<any> {
  if (!people.length) { await pause(); init(); }
  const [path, qs] = url.split("?");
  const q = new URLSearchParams(qs ?? "");
  const seg = path.replace(/^\/api\//, "").split("/");
  const is = (m: string, ...parts: (string | null)[]) => method === m && seg.length === parts.length && parts.every((p, i) => p === null || p === seg[i]);

  // ---- auth
  if (is("POST", "auth", "demo")) {
    if (body.role === "admin") return { token: "admin|student.affairs", role: "admin" };
    if (body.role === "student") {
      const a = byMatric.get(body.subject) ?? byId.get(body.subject);
      if (!a) throw new HttpError(404, "No applicant with that matric number");
      return { token: `student|${a.id}`, role: "student", name: a.name };
    }
    if (body.role === "hall") {
      if (!hallById.has(body.subject)) throw new HttpError(404, "Choose a hall");
      return { token: `hall|${body.subject}`, role: "hall" };
    }
    throw new HttpError(400, "Role must be admin, student or hall");
  }
  if (is("POST", "auth", "login")) {
    const wrong = new HttpError(401, "That username and password do not match. Check the test accounts listed on this page.");
    const user = String(body.username ?? "").trim();
    if (body.role === "admin") {
      if (user.toLowerCase() !== "affairs" || body.password !== ADMIN_PASSWORD) throw wrong;
      return { token: "admin|student.affairs", role: "admin" };
    }
    if (body.role === "hall") {
      if (user.toLowerCase() !== "hall" || body.password !== HALL_PASSWORD) throw wrong;
      if (!hallById.has(body.hall_id)) throw new HttpError(400, "Choose the hall you are working at");
      return { token: `hall|${body.hall_id}`, role: "hall" };
    }
    if (body.role === "student") {
      const a = byMatric.get(user);
      if (!a || body.password !== (a.password ?? STUDENT_PASSWORD)) throw new HttpError(401, "That matric number and password do not match");
      return { token: `student|${a.id}`, role: "student", name: a.name };
    }
    throw new HttpError(400, "Role must be admin, student or hall");
  }
  if (is("GET", "auth", "register-options")) {
    return {
      faculties: Object.entries(FACULTIES).map(([name, [departments, years]]) => ({ name, departments, years })),
      areas: [...TRAVEL.values()].sort((a, b) => (a.state !== b.state ? (a.state === "Lagos" ? -1 : 1) : a.area < b.area ? -1 : 1))
        .map((t) => ({ name: t.area, state: t.state, minutes: t.minutes, band: bandForMinutes(t.minutes) })),
      travel_kind: TRAVEL_KIND,
      states: STATES,
      applications_open: !currentRun(),
      default_student_password: STUDENT_PASSWORD,
    };
  }
  if (is("POST", "auth", "register")) {
    const b = body;
    if (!b.name || String(b.name).trim().length < 3) throw new HttpError(400, "Enter the student's full name");
    if (!b.password || String(b.password).length < 6) throw new HttpError(400, "Choose a password of at least 6 characters");
    if (!["F", "M"].includes(b.gender)) throw new HttpError(400, "Choose female or male");
    const fac = FACULTIES[b.faculty];
    if (!fac) throw new HttpError(400, "Choose a faculty from the list");
    const [depts, years] = fac;
    if (!depts.includes(b.department)) throw new HttpError(400, "Choose a department in that faculty");
    const level = Number(b.level);
    if (!(level >= 100 && level <= years * 100 && level % 100 === 0)) throw new HttpError(400, `Level must be between 100 and ${years * 100} for this programme`);
    const isNew = level === 100;
    if (!isNew && (b.cgpa === null || b.cgpa === undefined || b.cgpa === "")) throw new HttpError(400, "Returning students need a CGPA");
    const band: Band | null = bandForHome(b.home);
    if (!band) throw new HttpError(400, "Choose an area or a state from the list");
    if (!["lower", "some", "high"].includes(b.finance_level)) throw new HttpError(400, "Choose a financial need level");
    const n = people.filter((p) => p.test_account).length + 1;
    const pad = (x: number, w: number) => String(x).padStart(w, "0");
    const p: Person = {
      id: `T${pad(n, 6)}`, matric: `99${pad(n, 7)}`, name: String(b.name).trim(), home: b.home, gender: b.gender,
      campus: "main", faculty: b.faculty, department: b.department, level, new_entrant: isNew,
      final_year: level === years * 100, location_band: band, finance_level: b.finance_level,
      cgpa: isNew ? null : Math.round(Number(b.cgpa) * 100) / 100, welfare: !!b.welfare, rep: !!b.rep && !isNew,
      registered: true, within_duration: true, sanction_sessions_ago: null, excluded_hostel: false, hall_prefs: [], accept_any_hall: true,
      applied: false, password: String(b.password), test_account: true,
    };
    if (p.cgpa !== null && (p.cgpa < 0 || p.cgpa > 5)) throw new HttpError(400, "CGPA must be between 0 and 5");
    people.push(p); byId.set(p.id, p); byMatric.set(p.matric, p);
    log(`student:${p.id}`, "test_student_created", { matric: p.matric });
    return { token: `student|${p.id}`, role: "student", name: p.name, matric: p.matric };
  }
  if (is("GET", "auth", "demo-identities")) {
    const picks: any[] = [];
    people.filter((p) => p.test_account).slice(-5).reverse().forEach((t) =>
      picks.push({ label: "Test student you created", matric: t.matric, name: t.name, department: t.department, level: t.level, own_password: true }));
    const add = (label: string, a?: Person) => { if (a && !picks.some((p) => p.matric === a.matric)) picks.push({ label, matric: a.matric, name: a.name, department: a.department, level: a.level }); };
    if (executedRun()) {
      for (const [st, label] of [["offered", "Has an open offer"], ["accepted", "Accepted, not yet arrived"], ["checked_in", "Checked in"], ["released", "Released a bed"]]) {
        const o = offers.find((x) => x.status === st);
        if (o) add(label, byId.get(o.applicant_id));
      }
      const sq = [...outcomes.values()].find((e) => e.status === "squatter");
      if (sq) add("Has a squatter place", byId.get(sq.applicant_id));
      const wl = [...outcomes.values()].find((e) => e.status === "waitlisted");
      if (wl) add("On the waiting list", byId.get(wl.applicant_id));
      const inel = [...outcomes.values()].find((e) => e.status === "ineligible");
      if (inel) add("Did not pass a gate", byId.get(inel.applicant_id));
    } else {
      add("Final year, outside Lagos, high need", people.find((p) => p.final_year && p.location_band === "outside" && p.finance_level === "high"));
      add("New entrant, under 30 minutes away", people.find((p) => p.new_entrant && p.location_band === "under30"));
      add("Over two hours away, high need", people.find((p) => p.location_band === "over120" && p.finance_level === "high"));
      add("Confirmed welfare case", people.find((p) => p.welfare));
      add("Below the CGPA threshold", people.find((p) => !p.new_entrant && p.cgpa !== null && p.cgpa < 3));
    }
    return { students: picks, halls: [...halls].sort((a, b) => (a.name < b.name ? -1 : 1)).map((h) => ({ id: h.id, name: h.name })) };
  }

  // ---- public
  if (is("GET", "public", "summary")) {
    const run = currentRun();
    const hallList = [...HALL_RECORDS].sort((a, b) => (a.gender !== b.gender ? (a.gender < b.gender ? -1 : 1) : a.name < b.name ? -1 : 1))
      .map(({ campus: _c, ...h }) => h);
    const applied = people.filter((p) => p.applied);
    const applicants = applied.length;
    const by_gender = Object.fromEntries((["F", "M"] as const).map((g) => [g, {
      applicants: applied.filter((p) => p.gender === g).length,
      beds: HALL_RECORDS.filter((h) => h.gender === g && h.open).reduce((s, h) => s + h.capacity, 0) }]));
    const base = {
      halls: hallList, applicants, by_gender, not_in_ballot: DATA.not_in_ballot, totals: DATA.totals,
      travel: { kind: TRAVEL_KIND, note: DATA.travel_meta.note, destination: DATA.destination,
        areas: DATA.travel_times.map((t) => ({ area: t.area, lga: t.lga, state: t.state, minutes: t.minutes, band: bandForMinutes(t.minutes) })) },
    };
    if (!run) return { stage: "applications_open", ...base };
    const pol = policies.find((p) => p.id === run.policy_id)!;
    const out: any = { stage: run.status === "committed" ? "policy_frozen" : "allocated", ...base,
      policy: { name: pol.name, hash: pol.hash, body: pol.body }, seed_commitment: run.seed_commitment, committed_at: iso(run.committed_at) };
    if (run.status === "executed") {
      Object.assign(out, { executed_at: iso(run.executed_at), manifest: run.manifest, segments: run.report.segments,
        aggregates: aggregates(), occupancy: offerCounts() });
    }
    return out;
  }

  // ---- admin
  if (seg[0] === "admin") {
    const me = ident(token, "admin");
    if (is("GET", "admin", "overview")) {
      const run = currentRun();
      const sb: Record<string, Record<string, number>> = {};
      offers.forEach((o) => ((sb[o.hall_id] ??= {})[o.status] = (sb[o.hall_id]?.[o.status] ?? 0) + 1));
      return {
        now: iso(now()), applicants: people.filter((p) => p.applied).length, beds: beds.length, run: run ? runView(run) : null, offers: offerCounts(),
        open_cases: cases.filter((c) => c.status === "open").length, pending_audits: tasks.filter((t) => t.status === "pending").length,
        open_appeals: appeals.filter((a) => a.status === "open").length, waiting: waitlist.filter((w) => w.status === "waiting").length,
        halls: HALL_RECORDS.map((h) => ({ ...h, offers: sb[h.id] ?? {} })),
      };
    }
    if (is("GET", "admin", "policies")) return policies.map((p) => ({ id: p.id, name: p.name, hash: p.hash, frozen: p.frozen, created_at: iso(p.created_at), body: p.body }));
    if (is("POST", "admin", "policies")) {
      const p = makePolicy(body);
      const err = validatePolicy(p);
      if (err) throw new HttpError(422, err);
      const row = savePolicy(p, me.actor);
      return { id: row.id, name: row.name, hash: row.hash, frozen: false, body: row.body };
    }
    if (is("POST", "admin", "simulate")) {
      const pols: Policy[] = (body.policy_ids ?? []).map((id: number) => policies.find((p) => p.id === id)?.body).filter(Boolean);
      for (const d of body.drafts ?? []) {
        const p = makePolicy(d);
        const err = validatePolicy(p);
        if (err) throw new HttpError(422, `${p.name}: ${err}`);
        pols.push(p);
      }
      if (!pols.length) throw new HttpError(400, "Choose at least one policy to simulate");
      if (pols.length > 6) throw new HttpError(400, "Compare up to six policies at a time");
      await pause();
      const [apps, hs] = engineInputs();
      const results = [];
      for (const p of pols) { results.push(evaluate(apps, hs, p, body.seed ?? "simulation", body.sensitivity_seeds ?? 1)); await pause(); }
      return { seed: body.seed ?? "simulation", results };
    }
    if (is("POST", "admin", "runs", "commit")) {
      if (executedRun()) throw new HttpError(409, "An allocation has already run this session. Reset the demo to run again.");
      const pol = policies.find((p) => p.id === body.policy_id);
      if (!pol) throw new HttpError(404, "Policy not found");
      runs = runs.filter((r) => r.status !== "committed");
      pol.frozen = true;
      const seed = newSeed();
      const run: Run = { id: ++seq.run, policy_id: pol.id, status: "committed", seed_secret: seed, seed_commitment: commit(seed), manifest: null, report: null, committed_at: now(), executed_at: null };
      runs.push(run);
      log(me.actor, "policy_frozen_and_seed_committed", { run_id: run.id, policy_id: pol.id, policy_hash: pol.hash, seed_commitment: run.seed_commitment });
      return runView(run);
    }
    if (is("POST", "admin", "runs", null, "execute")) {
      const run = runs.find((r) => r.id === Number(seg[2]));
      if (!run || run.status !== "committed") throw new HttpError(409, "Run must be committed before it can execute");
      await pause();
      const [apps, hs] = engineInputs();
      const res = allocate(apps, hs, policyOf(run), run.seed_secret, { seedCommitment: run.seed_commitment });
      outcomes = res.explanations;
      aggCache = null;
      waitlist = Object.entries(res.waitlists).flatMap(([s, ids]) => ids.map((aid, i) => ({ segment: s, position: i + 1, applicant_id: aid, status: "waiting" as const })));
      const used = new Set(offers.filter((o) => ACTIVE.includes(o.status)).map((o) => o.bed_id));
      const free: Record<string, number[]> = {};
      beds.forEach((b) => { if (!used.has(b.id)) (free[b.hall_id] ??= []).push(b.id); });
      const t = now();
      const deadline = t + policyOf(run).occupancy.offer_days * DAY;
      for (const [aid, hid] of [...res.assignments.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        offers.push({ id: ++seq.offer, run_id: run.id, applicant_id: aid, bed_id: free[hid].shift()!, hall_id: hid, source: "initial", status: "offered",
          tag_code: tag(), created_at: t, offer_deadline: deadline, accepted_at: null, arrival_deadline: null, checked_in_at: null, ended_at: null,
          end_reason: null, refund: null, outside_preferences: res.explanations.get(aid)!.outside_preferences });
      }
      run.status = "executed"; run.executed_at = t; run.manifest = res.manifest;
      const perHall: Record<string, number> = {};
      res.assignments.forEach((h) => (perHall[h] = (perHall[h] ?? 0) + 1));
      const squatHall: Record<string, number> = {};
      res.squatterAssignments.forEach((h) => (squatHall[h] = (squatHall[h] ?? 0) + 1));
      run.report = { segments: res.segments, halls: perHall, squatters_by_hall: squatHall };
      log(me.actor, "allocation_executed", { run_id: run.id, policy_hash: res.manifest.policy_hash, input_hash: res.manifest.input_hash, seed_commitment: res.manifest.seed_commitment, revealed_seed: res.manifest.revealed_seed, outcome_hash: res.manifest.outcome_hash, allocated: res.manifest.allocated, squatters: res.manifest.squatters });
      return runView(run);
    }
    if (is("GET", "admin", "offers")) {
      const st = q.get("status"), hid = q.get("hall_id"), term = (q.get("q") ?? "").trim().toLowerCase(), page = Number(q.get("page") ?? 1);
      let list = offers.filter((o) => (!st || o.status === st) && (!hid || o.hall_id === hid));
      if (term) list = list.filter((o) => { const a = byId.get(o.applicant_id)!; return a.matric.includes(term) || a.name.toLowerCase().includes(term); });
      list = [...list].reverse();
      return { total: list.length, page, items: list.slice((page - 1) * 50, page * 50).map((o) => offerView(o, false, true)) };
    }
    if (is("GET", "admin", "waitlist")) {
      const s = q.get("segment") ?? "F/main";
      const list = waitlist.filter((w) => w.segment === s && w.status === "waiting");
      return { segment: s, waiting: list.length, items: list.slice(0, 30).map((w) => { const a = byId.get(w.applicant_id)!; return { position: w.position, matric: a.matric, name: a.name, department: a.department, level: a.level, squatter: outcomes.get(a.id)?.status === "squatter" }; }) };
    }
    if (is("POST", "admin", "clock", "advance")) {
      clockOffset += Number(body.days);
      log(me.actor, "clock_advanced", { days: body.days });
      return { now: iso(now()), processed: executedRun() ? processDeadlines(me.actor) : null };
    }
    if (is("POST", "admin", "deadlines", "process")) return processDeadlines(me.actor);
    if (is("POST", "admin", "demo", "activity")) {
      if (!executedRun()) throw new HttpError(409, "Run an allocation first");
      const rng = mulberry32((Math.random() * 2 ** 31) | 0);
      const t = now();
      let accepted = 0, arrived = 0, released = 0;
      for (const o of offers) if (o.status === "offered" && t <= o.offer_deadline && rng() < (body.accept_rate ?? 0.8)) {
        o.status = "accepted"; o.accepted_at = t; o.arrival_deadline = t + policyOf(runs.find((r) => r.id === o.run_id)!).occupancy.arrival_days * DAY; accepted++;
      }
      for (const o of offers) if (o.status === "accepted" && rng() < (body.arrival_rate ?? 0.85)) { o.status = "checked_in"; o.checked_in_at = t; arrived++; }
      for (const o of offers.filter((x) => x.status === "checked_in")) if (rng() < (body.release_rate ?? 0.02)) { release(o, "demo:student"); released++; }
      const s = { accepted, checked_in: arrived, released };
      log(me.actor, "demo_activity_simulated", s);
      return s;
    }
    if (is("POST", "admin", "demo", "reset")) {
      tasks = []; cases = []; offers = []; waitlist = []; outcomes = new Map(); runs = []; aggCache = null; clockOffset = 0;
      policies.forEach((p) => (p.frozen = false));
      log(me.actor, "session_reset", {});
      return { ok: true };
    }
    if (is("POST", "admin", "audits", "round")) {
      const run = executedRun();
      if (!run) throw new HttpError(409, "Run an allocation first");
      const rnd = (tasks.length ? Math.max(...tasks.map((t) => t.round)) : 0) + 1;
      const seedHex = sha256(`${run.manifest.final_seed}:audit:${rnd}`);
      const rng = mulberry32(parseInt(seedHex.slice(0, 8), 16));
      const byHall: Record<string, Offer[]> = {};
      offers.filter((o) => o.status === "checked_in").forEach((o) => (byHall[o.hall_id] ??= []).push(o));
      const per_hall: Record<string, number> = {};
      for (const hid of Object.keys(byHall).sort()) {
        const list = [...byHall[hid]];
        const k = Math.min(list.length, Math.max(1, Math.ceil(policyOf(run).occupancy.audit_rate * list.length)));
        for (let i = 0; i < k; i++) {
          const j = i + Math.floor(rng() * (list.length - i));
          [list[i], list[j]] = [list[j], list[i]];
          tasks.push({ id: ++seq.task, round: rnd, hall_id: hid, offer_id: list[i].id, status: "pending", finding: null, note: null, created_at: now(), recorded_at: null });
        }
        per_hall[hid] = k;
      }
      const n = Object.values(per_hall).reduce((s, x) => s + x, 0);
      log(me.actor, "audit_round_generated", { round: rnd, seed: seedHex, tasks: n });
      return { round: rnd, seed: seedHex, tasks: n, per_hall };
    }
    if (is("GET", "admin", "audits")) {
      const rounds: Record<number, any> = {};
      for (const t of tasks) {
        const r = (rounds[t.round] ??= { round: t.round, pending: 0, present: 0, absent: 0, other_person: 0 });
        if (t.status === "pending") r.pending++; else r[t.finding!]++;
      }
      return Object.values(rounds).sort((a: any, b: any) => b.round - a.round);
    }
    if (is("GET", "admin", "cases")) {
      const st = q.get("status");
      return [...cases].reverse().filter((c) => !st || c.status === st).map((c) => ({ id: c.id, kind: c.kind, status: c.status, detail: c.detail, opened_at: iso(c.opened_at),
        resolved_at: iso(c.resolved_at), resolution_note: c.resolution_note, offer: offerView(offers.find((o) => o.id === c.offer_id)!, false, true) }));
    }
    if (is("POST", "admin", "cases", null, "resolve")) {
      const c = cases.find((x) => x.id === Number(seg[2]));
      if (!c) throw new HttpError(404, "Case not found");
      if (c.status !== "open") throw new HttpError(400, "Case already resolved");
      c.status = body.decision; c.resolved_at = now(); c.resolution_note = body.note || null;
      if (body.decision === "confirmed") {
        const o = offers.find((x) => x.id === c.offer_id)!;
        if (ACTIVE.includes(o.status)) { end(o, "revoked", `case_${c.kind}`); reoffer(o, me.actor); }
        byId.get(c.applicant_id)!.sanction_sessions_ago = 0;
      }
      log(me.actor, "case_resolved", { case_id: c.id, decision: body.decision });
      return { ok: true };
    }
    if (is("GET", "admin", "appeals")) return [...appeals].reverse().map((a) => { const p = byId.get(a.applicant_id)!; return { ...a, created_at: iso(a.created_at), due_at: iso(a.due_at), matric: p.matric, name: p.name }; });
    if (is("POST", "admin", "appeals", null, "resolve")) {
      const a = appeals.find((x) => x.id === Number(seg[2]));
      if (!a || a.status !== "open") throw new HttpError(404, "Open appeal not found");
      a.status = body.decision; a.response = body.response; a.resolved_at = now();
      log(me.actor, "appeal_resolved", { appeal_id: a.id, decision: body.decision });
      return { ok: true };
    }
    if (is("GET", "admin", "applicants")) {
      const term = (q.get("q") ?? "").toLowerCase();
      return people.filter((p) => p.matric.includes(term) || p.name.toLowerCase().includes(term)).slice(0, 20).map((p) => ({ id: p.id, matric: p.matric, name: p.name, department: p.department, level: p.level, gender: p.gender }));
    }
    if (is("GET", "admin", "log")) return [...logs].reverse().slice(0, Number(q.get("limit") ?? 50)).map((l) => ({ ...l, at: iso(l.at) }));
    if (is("GET", "admin", "log", "verify")) {
      let prev = "0".repeat(64);
      for (let i = 0; i < logs.length; i++) {
        const l = logs[i];
        const h = sha256(JSON.stringify({ actor: l.actor, action: l.action, at: iso(l.at), payload: l.payload, prev }));
        if (l.prev_hash !== prev || h !== l.hash) return { valid: false, entries: i, broken_at: l.id };
        prev = l.hash;
      }
      return { valid: true, entries: logs.length, head: prev };
    }
    if (is("GET", "admin", "snapshot")) throw new HttpError(400, "Auditor files are available in the full app");
  }

  // ---- student
  if (seg[0] === "student") {
    const me = ident(token, "student");
    const a = byId.get(me.subject);
    if (!a) throw new HttpError(404, "Applicant record not found");
    if (is("GET", "student", "me")) {
      const run = currentRun();
      const exec = run?.status === "executed" ? run : null;
      const e = exec ? outcomes.get(a.id) : undefined;
      const wl = waitlist.find((w) => w.applicant_id === a.id);
      const ahead = wl && wl.status === "waiting" ? waitlist.filter((w) => w.segment === wl.segment && w.status === "waiting" && w.position < wl.position).length : null;
      return {
        now: iso(now()),
        profile: { draw_id: a.id, matric: a.matric, name: a.name, faculty: a.faculty, department: a.department, level: a.level, gender: a.gender, campus: a.campus, new_entrant: a.new_entrant, final_year: a.final_year },
        records: [
          { field: "cgpa", label: "CGPA", value: a.new_entrant ? "Not used in your first year" : a.cgpa },
          { field: "home", label: "Term address (locked at registration)", value: a.home, band: LOCATION_LABELS[a.location_band], minutes: minutesForHome(a.home), travel_kind: TRAVEL_KIND },
          { field: "financial", label: "Financial need level", value: FINANCE_LABELS[a.finance_level] },
          { field: "welfare", label: "Welfare case confirmed by the welfare unit", value: a.welfare ? "Yes" : "No" },
          { field: "rep", label: "Verified student representative", value: a.rep ? "Yes" : "No" },
          { field: "registration", label: "Course registration", value: a.registered ? "Complete" : "Not complete" },
        ],
        application: { applied: a.applied, hall_prefs: a.hall_prefs, accept_any_hall: a.accept_any_hall, open: !run },
        eligible_halls: HALL_RECORDS.filter((h) => h.gender === a.gender && h.open).sort((x, y) => (x.name < y.name ? -1 : 1))
          .map((h) => ({ id: h.id, name: h.name, price: h.price, capacity: h.capacity, capacity_source: h.capacity_source })),
        closed_halls: HALL_RECORDS.filter((h) => h.gender === a.gender && !h.open).map((h) => ({ name: h.name, note: h.note })),
        run: run ? { status: run.status, seed_commitment: run.seed_commitment, final_seed: run.manifest?.final_seed ?? null } : null,
        outcome: e ? explanationView(e) : null,
        waitlist: wl ? { segment: wl.segment, position: wl.position, status: wl.status, ahead } : null,
        offers: offers.filter((o) => o.applicant_id === a.id).reverse().map((o) => offerView(o, true)),
        appeals: appeals.filter((x) => x.applicant_id === a.id).reverse().map((x) => ({ ...x, created_at: iso(x.created_at), due_at: iso(x.due_at) })),
      };
    }
    if (is("PUT", "student", "application")) {
      if (currentRun()) throw new HttpError(409, "Applications closed when the policy was frozen");
      if (!body.consent) throw new HttpError(400, "Accept the residency terms and data use to apply");
      const valid = new Set(halls.filter((h) => h.gender === a.gender).map((h) => h.id));
      if (!body.hall_prefs.length || body.hall_prefs.some((h: string) => !valid.has(h)) || new Set(body.hall_prefs).size !== body.hall_prefs.length) throw new HttpError(400, "Rank each hall once, choosing only halls open to you");
      a.hall_prefs = body.hall_prefs; a.accept_any_hall = body.accept_any_hall; a.applied = true;
      log(me.actor, "application_saved", { hall_prefs: body.hall_prefs });
      return { ok: true };
    }
    if (is("POST", "student", "offers", null, null)) {
      const o = offers.find((x) => x.id === Number(seg[2]) && x.applicant_id === a.id);
      if (!o) throw new HttpError(404, "Offer not found");
      const fn = ({ accept, decline, release } as Record<string, (o: Offer, actor: string) => void>)[seg[3]];
      if (!fn) throw new HttpError(404, "Unknown action");
      fn(o, me.actor);
      return offerView(o, true);
    }
    if (is("POST", "student", "appeals")) {
      if ((body.message ?? "").length < 10) throw new HttpError(422, "Describe the error in at least 10 characters");
      const t = now();
      const ap: Appeal = { id: ++seq.appeal, applicant_id: a.id, field: body.field, message: body.message, status: "open", response: null, created_at: t, due_at: t + 5 * DAY, resolved_at: null };
      appeals.push(ap);
      log(me.actor, "appeal_filed", { field: body.field });
      return { ok: true, due_at: iso(ap.due_at) };
    }
  }

  // ---- hall desk
  if (seg[0] === "hall") {
    const me = ident(token, "hall");
    const h = hallById.get(me.subject)!;
    if (is("GET", "hall", "me")) {
      const counts: Record<string, number> = {};
      offers.filter((o) => o.hall_id === h.id).forEach((o) => (counts[o.status] = (counts[o.status] ?? 0) + 1));
      return { ...h, counts, pending_audits: tasks.filter((t) => t.hall_id === h.id && t.status === "pending").length, now: iso(now()) };
    }
    if (is("GET", "hall", "arrivals")) {
      const term = (q.get("q") ?? "").trim().toLowerCase();
      let list = offers.filter((o) => o.hall_id === h.id && ["accepted", "checked_in"].includes(o.status));
      list = term ? list.filter((o) => { const p = byId.get(o.applicant_id)!; return p.matric.includes(term) || p.name.toLowerCase().includes(term); }) : list.filter((o) => o.status === "accepted");
      return list.slice(0, 25).map((o) => offerView(o, false, true));
    }
    if (is("POST", "hall", "checkin")) {
      const o = offers.find((x) => x.id === body.offer_id && x.hall_id === h.id);
      if (!o) throw new HttpError(404, "No accepted bed for this student in this hall");
      if (o.status !== "accepted") throw new HttpError(400, "This student has not accepted a bed in this hall, or has already checked in");
      if (String(body.tag_code).trim().toUpperCase() !== o.tag_code) {
        log(me.actor, "check_in_failed", { offer_id: o.id, reason: "tag_mismatch" });
        throw new HttpError(400, "The bed tag code does not match. Ask the student to open their bed tag in the portal.");
      }
      o.status = "checked_in"; o.checked_in_at = now();
      log(me.actor, "checked_in", { offer_id: o.id, hall_id: h.id });
      return offerView(o, false, true);
    }
    if (is("GET", "hall", "audits")) {
      return tasks.filter((t) => t.hall_id === h.id).sort((a, b) => (a.status === b.status ? a.id - b.id : a.status === "pending" ? -1 : 1)).slice(0, 200).map((t) => {
        const o = offers.find((x) => x.id === t.offer_id)!, p = byId.get(o.applicant_id)!, b = bedById.get(o.bed_id)!;
        return { id: t.id, round: t.round, status: t.status, finding: t.finding, note: t.note, bed: bedLabel(b), room: `${b.block}${b.room}`, name: p.name, matric: p.matric };
      });
    }
    if (is("POST", "hall", "audits", null)) {
      const t = tasks.find((x) => x.id === Number(seg[2]) && x.hall_id === h.id);
      if (!t) throw new HttpError(404, "Audit task not found");
      if (t.status !== "pending") throw new HttpError(400, "This audit has already been recorded");
      t.status = "done"; t.finding = body.finding; t.note = body.note || null; t.recorded_at = now();
      const o = offers.find((x) => x.id === t.offer_id)!;
      log(me.actor, "audit_recorded", { task_id: t.id, offer_id: o.id, finding: body.finding });
      if (body.finding === "other_person") openCase(o, "other_person", `Audit round ${t.round}: another person found in the bed. ${body.note ?? ""}`.trim(), me.actor);
      else if (body.finding === "absent") {
        const absences = tasks.filter((x) => x.offer_id === o.id && x.finding === "absent").length;
        if (absences >= policyOf(runs.find((r) => r.id === o.run_id)!).occupancy.absences_before_case) openCase(o, "repeated_absence", `Absent at ${absences} audits.`, me.actor);
      }
      return { ok: true };
    }
  }

  throw new HttpError(404, `No demo route for ${method} ${path}`);
}

export { HttpError };
