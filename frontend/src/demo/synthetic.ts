// Port of backend/haos/data/synthetic.py. The halls, fees and totals are real and come from the
// same akoka.json the backend reads; most capacities are estimated and every student is invented.
import AKOKA from "../../../backend/haos/data/akoka.json";
import { Applicant, Band, Hall, Level, gauss, mulberry32 } from "./engine";

export type HallRecord = Hall & { open: boolean; capacity_source: string; note: string };
export const DATA = AKOKA;

export const FACULTIES: Record<string, [string[], number]> = {
  Arts: [["English", "History and Strategic Studies", "Linguistics", "Philosophy", "Creative Arts", "Foreign Languages"], 4],
  Education: [["Adult Education", "Arts and Social Sciences Education", "Science and Technology Education", "Educational Foundations", "Human Kinetics"], 4],
  Engineering: [["Civil Engineering", "Electrical Engineering", "Mechanical Engineering", "Chemical Engineering", "Computer Engineering", "Systems Engineering"], 5],
  "Environmental Sciences": [["Architecture", "Estate Management", "Quantity Surveying", "Urban and Regional Planning"], 4],
  Law: [["Law"], 5],
  "Management Sciences": [["Accounting", "Finance", "Business Administration", "Actuarial Science", "Industrial Relations"], 4],
  Science: [["Computer Science", "Mathematics", "Physics", "Chemistry", "Microbiology", "Biochemistry", "Geology", "Zoology"], 4],
  "Social Sciences": [["Economics", "Mass Communication", "Political Science", "Psychology", "Sociology", "Geography"], 4],
};
const SIZE: Record<string, number> = { Arts: 9, Education: 9, Engineering: 13, "Environmental Sciences": 7, Law: 6, "Management Sciences": 13, Science: 15, "Social Sciences": 14 };
const EDGES = AKOKA.travel_meta.bands_minutes;
export const TRAVEL = new Map(AKOKA.travel_times.map((t) => [t.area, t]));
export const TRAVEL_KIND = AKOKA.travel_meta.kind;
export const STATES: string[] = AKOKA.other_states;
export function bandForMinutes(m: number): Band {
  return m < EDGES[0] ? "under30" : m < EDGES[1] ? "30to60" : m < EDGES[2] ? "60to90" : m < EDGES[3] ? "90to120" : "over120";
}
export function bandForHome(home: string): Band | null {
  const t = TRAVEL.get(home);
  if (t) return bandForMinutes(t.minutes);
  return STATES.includes(home) ? "outside" : null;
}
export const minutesForHome = (home: string) => TRAVEL.get(home)?.minutes ?? null;
const FINANCE_MIX: Record<Band, number[]> = { under30: [0.32, 0.5, 0.18], "30to60": [0.28, 0.5, 0.22], "60to90": [0.24, 0.5, 0.26],
  "90to120": [0.21, 0.5, 0.29], over120: [0.19, 0.5, 0.31], outside: [0.25, 0.48, 0.27] };
export const HALL_RECORDS: HallRecord[] = AKOKA.halls.map((h) => ({ ...h, gender: h.gender as "F" | "M", campus: "main" as const }));
// Halls the draw can fill: closed halls are left out.
export const HALLS: Hall[] = HALL_RECORDS.filter((h) => h.open).map(({ id, name, gender, campus, capacity, price }) => ({ id, name, gender, campus, capacity, price }));
const POP: Record<string, number> = { JAJ: 5, MAR: 4, ENJ: 3, BIO: 3, SOD: 2, MOR: 5, MOX: 1, MAK: 4, TIN: 3, KOF: 3, FAG: 3, AMI: 4, HON: 3 };
const FN_F = ["Adaeze", "Temitope", "Fatima", "Chiamaka", "Oluwaseun", "Zainab", "Ifeoma", "Bisola", "Amina", "Ngozi", "Funmilayo", "Halima", "Kemi", "Uche", "Esther", "Blessing", "Aisha", "Tolulope"];
const FN_M = ["Chinedu", "Oluwadamilare", "Ibrahim", "Emeka", "Babatunde", "Musa", "Tunde", "Ikenna", "Yusuf", "Segun", "Obinna", "Abdullahi", "Kelechi", "Femi", "Daniel", "Samuel", "Usman", "Gbenga"];
const SUR = ["Adeyemi", "Okafor", "Bello", "Nwosu", "Ogunleye", "Abubakar", "Eze", "Balogun", "Okonkwo", "Lawal", "Adebayo", "Mohammed", "Chukwu", "Olawale", "Ibe", "Danjuma", "Akinola", "Obi", "Salami", "Etim"];

export type Person = Applicant & { matric: string; name: string; home: string; applied: boolean; password?: string; test_account?: boolean };

export function generate(n = 35000, seed = 2026): Person[] {
  const rng = mulberry32(seed);
  const choice = <T,>(xs: T[]) => xs[Math.floor(rng() * xs.length)];
  const weighted = <T,>(xs: T[], ws: number[]) => {
    const t = ws.reduce((s, x) => s + x, 0);
    let r = rng() * t;
    for (let i = 0; i < xs.length; i++) { r -= ws[i]; if (r < 0) return xs[i]; }
    return xs[xs.length - 1];
  };
  const facs = Object.keys(FACULTIES);
  const areas = [...TRAVEL.keys()];
  const areaW = areas.map((a) => TRAVEL.get(a)!.students_weight);
  const out: Person[] = [];
  for (let i = 0; i < n; i++) {
    const fac = weighted(facs, facs.map((f) => SIZE[f]));
    const [depts, duration] = FACULTIES[fac];
    const dept = choice(depts);
    const gender: "F" | "M" = rng() < 0.528 ? "F" : "M";
    const campus = "main" as const;
    let isNew = false, level: number, de = false;
    if (rng() < 0.27) { isNew = true; de = rng() < 0.12; level = de ? 200 : 100; }
    else { const lv: number[] = []; for (let l = 200; l <= duration * 100; l += 100) lv.push(l); level = choice(lv); }
    const final = !isNew && level === duration * 100;
    let home: string, band: Band;
    if (rng() < 0.46) { home = weighted(areas, areaW); band = bandForHome(home)!; } else { home = choice(STATES); band = "outside"; }
    const cgpa = isNew ? null : Math.round(Math.max(1, Math.min(5, gauss(rng, 3.55, 0.52))) * 100) / 100;
    const fin = weighted<Level>(["lower", "some", "high"], FINANCE_MIX[band]);
    const welfare = rng() < 0.01;
    const rep = !isNew && rng() < 0.015;
    const sanction = rng() < 0.012 ? choice([0, 1, 2, 3]) : null;
    // Fewer students rank the dearer halls, and students with high need rarely rank them at all.
    const options = HALLS.filter((h) => h.gender === gender && (h.price <= 80000 || (fin !== "high" && rng() < 0.5)));
    const k = Math.min(options.length, 3 + Math.floor(rng() * 3));
    const prefs: string[] = [];
    const avail = [...options];
    while (prefs.length < k && avail.length) {
      const pick = weighted(avail, avail.map((h) => POP[h.id]));
      prefs.push(pick.id);
      avail.splice(avail.indexOf(pick), 1);
    }
    const entryYear = isNew ? 26 : 26 - (level / 100 - 1);
    out.push({
      id: `A${String(i + 1).padStart(6, "0")}`, gender, campus, faculty: fac, department: dept, level, new_entrant: isNew, final_year: final,
      location_band: band, finance_level: fin, cgpa, welfare, rep, registered: rng() > 0.03, within_duration: rng() > 0.035,
      sanction_sessions_ago: sanction, excluded_hostel: rng() < 0.015, hall_prefs: prefs,
      accept_any_hall: rng() < 0.75, matric: `${String(entryYear).padStart(2, "0")}${String(i + 1).padStart(7, "0")}`,
      name: `${choice(gender === "F" ? FN_F : FN_M)} ${choice(SUR)}`, home, applied: true,
    });
  }
  return out;
}

export function engineView(p: Person): Applicant {
  const { matric: _m, name: _n, home: _h, applied: _a, password: _p, test_account: _t, ...rest } = p;
  return rest;
}
