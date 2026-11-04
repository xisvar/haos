// Port of backend/haos/data/synthetic.py. All data is invented.
import { Applicant, Hall, mulberry32, gauss } from "./engine";

const FACULTIES: Record<string, [string[], number]> = {
  Arts: [["English", "History and Strategic Studies", "Linguistics", "Philosophy", "Creative Arts", "Foreign Languages"], 4],
  Education: [["Adult Education", "Arts and Social Sciences Education", "Science and Technology Education", "Educational Foundations", "Human Kinetics"], 4],
  Engineering: [["Civil Engineering", "Electrical Engineering", "Mechanical Engineering", "Chemical Engineering", "Computer Engineering", "Systems Engineering"], 5],
  "Environmental Sciences": [["Architecture", "Estate Management", "Quantity Surveying", "Urban and Regional Planning"], 4],
  Law: [["Law"], 5],
  "Management Sciences": [["Accounting", "Finance", "Business Administration", "Actuarial Science", "Industrial Relations"], 4],
  Science: [["Computer Science", "Mathematics", "Physics", "Chemistry", "Microbiology", "Biochemistry", "Geology", "Zoology"], 4],
  "Social Sciences": [["Economics", "Mass Communication", "Political Science", "Psychology", "Sociology", "Geography"], 4],
  "Basic Medical Sciences": [["Physiology", "Anatomy", "Nursing", "Medical Laboratory Science"], 5],
  "Clinical Sciences": [["Medicine and Surgery"], 6],
  "Dental Sciences": [["Dentistry"], 6],
  Pharmacy: [["Pharmacy"], 5],
};
const CMUL = new Set(["Basic Medical Sciences", "Clinical Sciences", "Dental Sciences", "Pharmacy"]);
const SIZE: Record<string, number> = { Arts: 9, Education: 9, Engineering: 13, "Environmental Sciences": 7, Law: 6, "Management Sciences": 13, Science: 15, "Social Sciences": 14, "Basic Medical Sciences": 4, "Clinical Sciences": 3, "Dental Sciences": 1, Pharmacy: 2 };
const AGG: Record<string, number> = { Arts: 61, Education: 57, Engineering: 72, "Environmental Sciences": 66, Law: 74, "Management Sciences": 68, Science: 65, "Social Sciences": 68, "Basic Medical Sciences": 74, "Clinical Sciences": 82, "Dental Sciences": 79, Pharmacy: 77 };
const LAGOS: Record<string, number> = {
  "Lagos Mainland": 0.1, Shomolu: 0.1, Surulere: 0.1, Mushin: 0.4, Kosofe: 0.4, Ikeja: 0.4, "Oshodi Isolo": 0.4, "Lagos Island": 0.4,
  "Eti Osa": 0.4, Apapa: 0.4, "Ajeromi Ifelodun": 0.4, "Amuwo Odofin": 0.4, Agege: 0.4, "Ifako Ijaiye": 0.7, Alimosho: 0.7,
  Ikorodu: 0.7, Ojo: 0.7, Badagry: 0.7, Epe: 0.7, "Ibeju Lekki": 0.7,
};
const STATES = ["Ogun", "Oyo", "Osun", "Ondo", "Ekiti", "Kwara", "Edo", "Delta", "Anambra", "Imo", "Enugu", "Abia", "Rivers", "Akwa Ibom", "Kogi", "Benue", "FCT", "Kaduna", "Kano", "Plateau", "Niger", "Bayelsa"];
export const HALLS: Hall[] = [
  { id: "H01", name: "Lagoon Hall", gender: "M", campus: "main", capacity: 900, price: 60000 },
  { id: "H02", name: "Akoka Hall", gender: "M", campus: "main", capacity: 820, price: 60000 },
  { id: "H03", name: "Unity Hall", gender: "M", campus: "main", capacity: 700, price: 60000 },
  { id: "H04", name: "Senate View Hall", gender: "M", campus: "main", capacity: 580, price: 60000 },
  { id: "H05", name: "Ireti Court", gender: "M", campus: "main", capacity: 600, price: 185000 },
  { id: "H06", name: "Jacaranda Hall", gender: "F", campus: "main", capacity: 900, price: 60000 },
  { id: "H07", name: "Palm Hall", gender: "F", campus: "main", capacity: 800, price: 60000 },
  { id: "H08", name: "Harmony Hall", gender: "F", campus: "main", capacity: 760, price: 60000 },
  { id: "H09", name: "Abule Oja Court", gender: "F", campus: "main", capacity: 700, price: 185000 },
  { id: "H10", name: "Honours Court", gender: "F", campus: "main", capacity: 640, price: 60000 },
  { id: "H11", name: "Idi Araba Hall (Men)", gender: "M", campus: "cmul", capacity: 280, price: 60000 },
  { id: "H12", name: "Idi Araba Hall (Women)", gender: "F", campus: "cmul", capacity: 320, price: 60000 },
];
const POP: Record<string, number> = { H01: 5, H02: 4, H03: 3, H04: 3, H05: 2, H06: 5, H07: 4, H08: 3, H09: 2, H10: 3, H11: 1, H12: 1 };
const FN_F = ["Adaeze", "Temitope", "Fatima", "Chiamaka", "Oluwaseun", "Zainab", "Ifeoma", "Bisola", "Amina", "Ngozi", "Funmilayo", "Halima", "Kemi", "Uche", "Esther", "Blessing", "Aisha", "Tolulope"];
const FN_M = ["Chinedu", "Oluwadamilare", "Ibrahim", "Emeka", "Babatunde", "Musa", "Tunde", "Ikenna", "Yusuf", "Segun", "Obinna", "Abdullahi", "Kelechi", "Femi", "Daniel", "Samuel", "Usman", "Gbenga"];
const SUR = ["Adeyemi", "Okafor", "Bello", "Nwosu", "Ogunleye", "Abubakar", "Eze", "Balogun", "Okonkwo", "Lawal", "Adebayo", "Mohammed", "Chukwu", "Olawale", "Ibe", "Danjuma", "Akinola", "Obi", "Salami", "Etim"];

export type Person = Applicant & { matric: string; name: string; home: string; applied: boolean };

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
  const lagos = Object.keys(LAGOS);
  const lagosW = lagos.map((l) => (LAGOS[l] === 0.1 ? 5 : LAGOS[l] === 0.4 ? 4 : 3));
  const out: Person[] = [];
  for (let i = 0; i < n; i++) {
    const fac = weighted(facs, facs.map((f) => SIZE[f]));
    const [depts, duration] = FACULTIES[fac];
    const dept = choice(depts);
    const gender: "F" | "M" = rng() < 0.52 ? "F" : "M";
    const campus = CMUL.has(fac) ? "cmul" : "main";
    let isNew = false, level: number, de = false;
    if (rng() < 0.27) { isNew = true; de = rng() < 0.12; level = de ? 200 : 100; }
    else { const lv: number[] = []; for (let l = 200; l <= duration * 100; l += 100) lv.push(l); level = choice(lv); }
    const final = !isNew && level === duration * 100;
    let home: string, band: number;
    if (rng() < 0.46) { home = weighted(lagos, lagosW); band = LAGOS[home]; } else { home = choice(STATES); band = 1; }
    const merit = isNew ? Math.max(40, Math.min(98, gauss(rng, AGG[fac], 6))) : Math.max(1, Math.min(5, gauss(rng, 3.25, 0.7)));
    const pFin = band >= 0.7 ? 0.24 : 0.18;
    const fr = rng();
    const fin = fr < pFin * 0.3 ? 1 : fr < pFin ? 0.5 : 0;
    const pools: string[] = [];
    if (rng() < 0.012) pools.push("medical");
    if (rng() < 0.007) { pools.push("international"); band = 1; home = "Outside Nigeria"; }
    const sanction = rng() < 0.012 ? choice([0, 1, 2, 3]) : null;
    const options = HALLS.filter((h) => h.gender === gender && h.campus === campus);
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
      merit_raw: Math.round(merit * 100) / 100, region_band: band, financial_tier: fin, registered: rng() > 0.03, within_duration: rng() > 0.035,
      sanction_sessions_ago: sanction, excluded_hostel: rng() < 0.015, standing_ok: isNew ? true : merit >= 1.5, pools, hall_prefs: prefs,
      accept_any_hall: rng() < 0.75, matric: `${String(entryYear).padStart(2, "0")}${String(i + 1).padStart(7, "0")}`,
      name: `${choice(gender === "F" ? FN_F : FN_M)} ${choice(SUR)}`, home, applied: true,
    });
  }
  return out;
}

export function engineView(p: Person, extraPools: string[] = []): Applicant {
  const { matric: _m, name: _n, home: _h, applied: _a, ...rest } = p;
  return extraPools.length ? { ...rest, pools: [...new Set([...rest.pools, ...extraPools])].sort() } : rest;
}
