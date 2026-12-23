import { useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { getToken, setToken } from "../../api";
import { LoginForm } from "../Login";

export default function AdminShell() {
  const [signedIn, setSignedIn] = useState(!!getToken("admin"));
  if (!signedIn) {
    return (
      <>
        <div className="topbar"><Link to="/" className="brand"><b>HAOS</b><span>Student Affairs</span></Link></div>
        <main className="narrow stack">
          <h1>Student Affairs console</h1>
          <p>Sign in with the Student Affairs account. A live system would use university staff accounts.</p>
          <LoginForm role="admin" onDone={() => setSignedIn(true)} />
        </main>
      </>
    );
  }
  return (
    <div className="shell">
      <aside className="side">
        <Link to="/" className="brand"><b>HAOS</b><span>Student Affairs</span></Link>
        <nav className="nav" aria-label="Console">
          <NavLink end to="/admin">Overview</NavLink>
          <NavLink to="/admin/simulator">Policy simulator</NavLink>
          <NavLink to="/admin/allocation">Allocation run</NavLink>
          <NavLink to="/admin/occupancy">Offers and waitlist</NavLink>
          <NavLink to="/admin/integrity">Audits, cases, appeals</NavLink>
          <NavLink to="/public">Public record</NavLink>
        </nav>
        <div className="foot">
          <button onClick={() => { setToken("admin", null); setSignedIn(false); }}>Sign out</button>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
