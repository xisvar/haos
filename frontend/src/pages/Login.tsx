import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Role, api, login } from "../api";
import { useLoad } from "../components/ui";

export const TEST_ACCOUNTS = {
  admin: { username: "affairs", password: "Affairs2026" },
  hall: { username: "hall", password: "Hall2026" },
  student: { password: "Student2026" },
};

const ROLE_NAMES: Record<Role, string> = { student: "Student", admin: "Student Affairs", hall: "Hall officer" };

/** One sign in form for every role, with the test accounts beside it. */
export function LoginForm({ role, onDone }: { role: Role; onDone: () => void }) {
  const ids = useLoad(() => api("/api/auth/demo-identities"), []);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [hall, setHall] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setUsername(""); setPassword(""); setErr(null); }, [role]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!username.trim() || !password) { setErr(role === "student" ? "Enter your matric number and password." : "Enter your username and password."); return; }
    if (role === "hall" && !hall) { setErr("Choose the hall you are working at."); return; }
    setBusy(true); setErr(null);
    try { await login(role, username.trim(), password, role === "hall" ? hall : undefined); onDone(); }
    catch (x: any) { setErr(x.message); }
    finally { setBusy(false); }
  };
  const fill = (u: string, p: string) => { setUsername(u); setPassword(p); setErr(null); };

  return (
    <div className="stack">
      <form className="panel stack" onSubmit={submit} noValidate>
        <h2>{role === "admin" ? "Sign in to Student Affairs" : role === "hall" ? "Sign in as a hall officer" : "Sign in as a student"}</h2>
        <label className="field">{role === "student" ? "Matric number" : "Username"}
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username"
                 inputMode={role === "student" ? "numeric" : "text"} autoCapitalize="none" spellCheck={false} />
        </label>
        <label className="field">Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {role === "hall" && (
          <label className="field">Hall you are working at
            <select value={hall} onChange={(e) => setHall(e.target.value)}>
              <option value="">Choose a hall</option>
              {(ids.data?.halls ?? []).map((h: any) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </label>
        )}
        {err && <p className="notice bad" role="alert">{err}</p>}
        <div className="row">
          <button className="primary" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          {role === "student" && <Link to="/register">Create a test student</Link>}
        </div>
      </form>

      <div className="panel stack">
        <h2>Test accounts</h2>
        {role === "admin" && (
          <div className="spread">
            <span>Username <span className="cred">{TEST_ACCOUNTS.admin.username}</span>, password <span className="cred">{TEST_ACCOUNTS.admin.password}</span></span>
            <button type="button" onClick={() => fill(TEST_ACCOUNTS.admin.username, TEST_ACCOUNTS.admin.password)}>Fill in</button>
          </div>
        )}
        {role === "hall" && (
          <div className="spread">
            <span>Username <span className="cred">{TEST_ACCOUNTS.hall.username}</span>, password <span className="cred">{TEST_ACCOUNTS.hall.password}</span>, then choose any hall</span>
            <button type="button" onClick={() => fill(TEST_ACCOUNTS.hall.username, TEST_ACCOUNTS.hall.password)}>Fill in</button>
          </div>
        )}
        {role === "student" && (
          <>
            <p className="small">Every one of the 35,000 seeded students signs in with their matric number and the password <span className="cred">{TEST_ACCOUNTS.student.password}</span>. Test students you create use the password you chose. These students are in different situations:</p>
            <ul className="list-plain">
              {(ids.data?.students ?? []).map((s: any) => (
                <li key={s.matric} className="spread">
                  <span><b>{s.name}</b>, <span className="mono">{s.matric}</span><br /><span className="small muted">{s.label}. {s.department}, {s.level} level</span></span>
                  <button type="button" onClick={() => fill(s.matric, s.own_password ? "" : TEST_ACCOUNTS.student.password)}>Fill in</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

const HOME: Record<Role, string> = { student: "/student", admin: "/admin", hall: "/hall" };

export default function Login() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const start = (params.get("role") as Role) || "student";
  const [role, setRole] = useState<Role>(["student", "admin", "hall"].includes(start) ? start : "student");
  return (
    <>
      <div className="topbar"><Link to="/" className="brand"><b>HAOS</b><span>Sign in</span></Link></div>
      <main className="narrow stack">
        <h1>Sign in</h1>
        <p className="muted">This build uses test accounts. A live system would use the university’s own student and staff accounts.</p>
        <div className="segmented" role="group" aria-label="Account type">
          {(["student", "admin", "hall"] as Role[]).map((r) => (
            <button key={r} type="button" className={role === r ? "on" : ""} aria-pressed={role === r} onClick={() => setRole(r)}>{ROLE_NAMES[r]}</button>
          ))}
        </div>
        <LoginForm role={role} onDone={() => nav(HOME[role])} />
      </main>
    </>
  );
}
