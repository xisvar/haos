import { Link, useLocation } from "react-router-dom";

export default function NotFound() {
  const { pathname } = useLocation();
  return (
    <>
      <div className="topbar"><Link to="/" className="brand"><b>HAOS</b><span>Hostel Allocation and Occupancy System</span></Link></div>
      <main className="notfound stack">
        <h1>There is no page at <span className="stub">{pathname}</span></h1>
        <p className="muted">The link may be old, or the address may have a typo. Every part of HAOS starts from one of these.</p>
        <ul className="list-plain">
          <li><Link to="/student">Student portal</Link>: your application, your result and your bed tag</li>
          <li><Link to="/admin">Student Affairs console</Link>: policies, the allocation run, offers and audits</li>
          <li><Link to="/hall">Hall desk</Link>: arrivals and room checks</li>
          <li><Link to="/public">Public record</Link>: the frozen policy, the manifest and the ticket checker</li>
          <li><Link to="/">Home</Link></li>
        </ul>
      </main>
    </>
  );
}
