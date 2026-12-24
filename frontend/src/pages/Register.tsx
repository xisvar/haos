import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, setToken } from "../api";
import { Loading, useLoad } from "../components/ui";
import { BANDS, DEFAULT_GRID as GRID } from "../bands";

const BAND_LABELS: Record<string, string> = Object.fromEntries(BANDS.map(([k, l]) => [k, k === "outside" ? "living outside Lagos and the Ogun border towns" : `${l.toLowerCase()} from Akoka`]));

type Form = { name: string; password: string; gender: string; faculty: string; department: string; level: string; cgpa: string; home: string; finance_level: string; welfare: boolean; rep: boolean };
const EMPTY: Form = { name: "", password: "", gender: "", faculty: "", department: "", level: "", cgpa: "", home: "", finance_level: "", welfare: false, rep: false };

export default function Register() {
  const opts = useLoad<any>(() => api("/api/auth/register-options"), []);
  const nav = useNavigate();
  const [f, setF] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ matric: string; name: string } | null>(null);

  const faculty = opts.data?.faculties.find((x: any) => x.name === f.faculty);
  const levels = faculty ? Array.from({ length: faculty.years }, (_, i) => (i + 1) * 100) : [];
  const returning = f.level !== "" && f.level !== "100";
  const band = useMemo(() => {
    if (!opts.data || !f.home) return null;
    return opts.data.areas.find((l: any) => l.name === f.home)?.band ?? (opts.data.states.includes(f.home) ? "outside" : null);
  }, [opts.data, f.home]);
  const entries = band && f.finance_level ? (f.welfare ? GRID[band].high + 1 : GRID[band][f.finance_level]) : null;

  const set = (k: keyof Form, v: any) => {
    setF((o) => {
      const n = { ...o, [k]: v };
      if (k === "faculty") { n.department = ""; n.level = ""; }
      if (k === "level" && v === "100") { n.cgpa = ""; n.rep = false; }
      return n;
    });
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const check = (): boolean => {
    const e: Partial<Record<keyof Form, string>> = {};
    if (f.name.trim().length < 3) e.name = "Enter the student’s full name.";
    if (f.password.length < 6) e.password = "Use at least 6 characters.";
    if (!f.gender) e.gender = "Choose one.";
    if (!f.faculty) e.faculty = "Choose a faculty.";
    if (!f.department) e.department = "Choose a department.";
    if (!f.level) e.level = "Choose a level.";
    if (returning) {
      const g = Number(f.cgpa);
      if (f.cgpa === "" || Number.isNaN(g) || g < 0 || g > 5) e.cgpa = "Enter a CGPA between 0.00 and 5.00.";
    }
    if (!f.home) e.home = "Choose a Lagos LGA or a state.";
    if (!f.finance_level) e.finance_level = "Choose a level.";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy || !check()) return;
    setBusy(true); setErr(null);
    try {
      const r: any = await api("/api/auth/register", { body: { ...f, level: Number(f.level), cgpa: returning ? Number(f.cgpa) : null } });
      setToken("student", r.token);
      setMade({ matric: r.matric, name: r.name });
    } catch (x: any) { setErr(x.message); }
    finally { setBusy(false); }
  };

  const fieldErr = (k: keyof Form) => errors[k] ? <span className="small" style={{ color: "var(--danger)", fontWeight: 700 }}>{errors[k]}</span> : null;

  return (
    <>
      <div className="topbar"><Link to="/" className="brand"><b>HAOS</b><span>Create a test student</span></Link><Link to="/login">Sign in</Link></div>
      <main className="narrow stack">
        {made ? (
          <div className="panel stack" role="status">
            <h1>{made.name} is ready</h1>
            <p>Their matric number is <span className="stub">{made.matric}</span> and the password is the one you chose. You are signed in as them now.</p>
            <p className="muted">Next, rank the halls and apply. Then sign in to the Student Affairs console, freeze a policy and run the allocation, and come back here to see the result.</p>
            <div className="row"><button className="primary" onClick={() => nav("/student")}>Go to the student portal</button></div>
          </div>
        ) : !opts.data ? <Loading /> : (
          <>
            <div>
              <h1>Create a test student</h1>
              <p className="muted">A new student joins the synthetic session with the records you set here. In a live system these come from university records and the financial form; here you choose them to see how each one changes the result.</p>
            </div>
            {!opts.data.applications_open && (
              <p className="notice warn">Applications for this session are closed, so a new student cannot apply yet. You can still create one. To apply, reset the session in the Student Affairs console (Overview, then Reset the session) and sign in as this student again.</p>
            )}
            <form className="panel stack" onSubmit={submit} noValidate>
              <h2>Account</h2>
              <label className="field">Full name <input value={f.name} onChange={(e) => set("name", e.target.value)} onBlur={() => f.name && check()} autoComplete="name" />{fieldErr("name")}</label>
              <label className="field">Password, at least 6 characters <input type="password" value={f.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" />{fieldErr("password")}</label>
              <label className="field">Gender
                <select value={f.gender} onChange={(e) => set("gender", e.target.value)}><option value="">Choose</option><option value="F">Female</option><option value="M">Male</option></select>
                {fieldErr("gender")}
              </label>

              <h2>Studies</h2>
              <label className="field">Faculty
                <select value={f.faculty} onChange={(e) => set("faculty", e.target.value)}>
                  <option value="">Choose a faculty</option>
                  {opts.data.faculties.map((x: any) => <option key={x.name} value={x.name}>{x.name}</option>)}
                </select>{fieldErr("faculty")}
              </label>
              <label className="field">Department
                <select value={f.department} onChange={(e) => set("department", e.target.value)} disabled={!faculty}>
                  <option value="">{faculty ? "Choose a department" : "Choose a faculty first"}</option>
                  {(faculty?.departments ?? []).map((d: string) => <option key={d}>{d}</option>)}
                </select>{fieldErr("department")}
              </label>
              <label className="field">Level
                <select value={f.level} onChange={(e) => set("level", e.target.value)} disabled={!faculty}>
                  <option value="">{faculty ? "Choose a level" : "Choose a faculty first"}</option>
                  {levels.map((l) => <option key={l} value={l}>{l} level{l === 100 ? ", new entrant" : l === levels[levels.length - 1] ? ", final year" : ""}</option>)}
                </select>
                <span className="small muted">New entrants count as meeting the CGPA threshold.</span>{fieldErr("level")}
              </label>
              {returning && (
                <label className="field">CGPA <input type="number" inputMode="decimal" step="0.01" min={0} max={5} value={f.cgpa} onChange={(e) => set("cgpa", e.target.value)} onBlur={() => f.cgpa && check()} />
                  <span className="small muted">The default threshold is 3.00. Try 2.80 to see the gate stop an application.</span>{fieldErr("cgpa")}
                </label>
              )}

              <h2>Need</h2>
              <label className="field">Term address
                <select value={f.home} onChange={(e) => set("home", e.target.value)}>
                  <option value="">Choose an area or a state</option>
                  <optgroup label="Lagos">
                    {opts.data.areas.filter((l: any) => l.state === "Lagos").map((l: any) => <option key={l.name} value={l.name}>{l.name}, about {l.minutes} min</option>)}
                  </optgroup>
                  <optgroup label="Ogun border towns">
                    {opts.data.areas.filter((l: any) => l.state !== "Lagos").map((l: any) => <option key={l.name} value={l.name}>{l.name}, about {l.minutes} min</option>)}
                  </optgroup>
                  <optgroup label="Other states">
                    {opts.data.states.map((s: string) => <option key={s} value={s}>{s}</option>)}
                  </optgroup>
                </select>
                <span className="small muted">Minutes are weekday morning peak travel to the Akoka gate{opts.data.travel_kind === "placeholder" ? ", estimated by hand until the measured table is built" : ", measured on OpenStreetMap"}.</span>{fieldErr("home")}
              </label>
              <label className="field">Financial need
                <select value={f.finance_level} onChange={(e) => set("finance_level", e.target.value)}>
                  <option value="">Choose a level</option><option value="lower">Lower need</option><option value="some">Some need</option><option value="high">High need</option>
                </select>{fieldErr("finance_level")}
              </label>
              <label className="check"><input type="checkbox" checked={f.welfare} onChange={(e) => set("welfare", e.target.checked)} /> <span>Welfare case confirmed by the welfare unit<br /><span className="small muted">Counts as high need and adds one entry.</span></span></label>
              {returning && <label className="check"><input type="checkbox" checked={f.rep} onChange={(e) => set("rep", e.target.checked)} /> <span>Verified student representative<br /><span className="small muted">Competes for the small reps pool first.</span></span></label>}

              {entries !== null && (
                <p className="notice">Under the default HAOS v3 grid this student would hold <span className="stub">{entries}</span> {entries === 1 ? "entry" : "entries"} in the draw{band ? `, ${BAND_LABELS[band]}` : ""}.</p>
              )}
              {err && <p className="notice bad" role="alert">{err}</p>}
              <div className="row"><button className="primary" type="submit" disabled={busy}>{busy ? "Creating…" : "Create student and sign in"}</button></div>
            </form>
          </>
        )}
      </main>
    </>
  );
}
