// Port of backend/haos/data/synthetic.py. All data is invented.
import { Applicant, Band, Hall, Level, gauss, mulberry32 } from "./engine";

export const FACULTIES: Record<string, [string[], number]> = {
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
export const CMUL = new Set(["Basic Medical Sciences", "Clinical Sciences", "Dental Sciences", "Pharmacy"]);
const SIZE: Record<string, number> = { Arts: 9, Education: 9, Engineering: 13, "Environmental Sciences": 7, Law: 6, "Management Sciences": 13, Science: 15, "Social Sciences": 14, "Basic Medical Sciences": 4, "Clinical Sciences": 3, "Dental Sciences": 1, Pharmacy: 2 };
// Illustrative commute bands relative to Akoka; a real deployment uses measured peak travel times per LGA.
export const LAGOS: Record<string, Band> = {
  "Lagos Mainland": "near", Shomolu: "near", Surulere: "near", Mushin: "middle", Kosofe: "middle", Ikeja: "middle", "Oshodi Isolo": "middle",
  "Lagos Island": "middle", "Eti Osa": "middle", Apapa: "middle", "Ajeromi Ifelodun": "middle", "Amuwo Odofin": "middle", Agege: "middle",
  "Ifako Ijaiye": "far", Alimosho: "far", Ikorodu: "far", Ojo: "far", Badagry: "far", Epe: "far", "Ibeju Lekki": "far",
};
const FINANCE_MIX: Record<Band, number[]> = { near: [0.3, 0.5, 0.2], middle: [0.25, 0.5, 0.25], far: [0.2, 0.5, 0.3], outside: [0.25, 0.48, 0.27] };
export const STATES = ["Ogun", "Oyo", "Osun", "Ondo", "Ekiti", "Kwara", "Edo", "Delta", "Anambra", "Imo", "Enugu", "Abia", "Rivers", "Akwa Ibom", "Kogi", "Benue", "FCT", "Kaduna", "Kano", "Plateau", "Niger", "Bayelsa"];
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
  const lagos = Object.keys(LAGOS);
  const lagosW = lagos.map((l) => (LAGOS[l] === "near" ? 5 : LAGOS[l] === "middle" ? 4 : 3));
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
    let home: string, band: Band;
    if (rng() < 0.46) { home = weighted(lagos, lagosW); band = LAGOS[home]; } else { home = choice(STATES); band = "outside"; }
    const cgpa = isNew ? null : Math.round(Math.max(1, Math.min(5, gauss(rng, 3.55, 0.52))) * 100) / 100;
    const fin = weighted<Level>(["lower", "some", "high"], FINANCE_MIX[band]);
    const welfare = rng() < 0.01;
    const rep = !isNew && rng() < 0.015;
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
