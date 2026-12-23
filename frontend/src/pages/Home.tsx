import { Link } from "react-router-dom";
import { DEMO, api, int } from "../api";
import { useLoad } from "../components/ui";

export default function Home() {
  const { data } = useLoad(() => api("/api/public/summary"));
  const beds = data?.halls?.reduce((s: number, h: any) => s + h.capacity, 0) ?? 8000;
  const applicants = data?.applicants ?? 35000;
  const without = Math.max(0, applicants - beds);
  return (
    <div className="home">
      <div className="spread" style={{ marginBottom: 28 }}>
        <div className="brand" style={{ padding: 0 }}><b>HAOS</b><span>Hostel Allocation and Occupancy System</span></div>
        <div className="row"><Link to="/register">Create a test student</Link><Link className="btn" to="/login">Sign in</Link></div>
      </div>
      <h1><span className="stub">{int(beds)}</span> beds for <span className="stub">{int(applicants)}</span> applicants.</h1>
      <p className="lede">
        No method changes that ratio. HAOS decides who gets the beds in a way every student can check,
        and makes sure the student allocated a bed is the one sleeping in it.
      </p>
      <div className="ratio" role="img" aria-label={`${int(beds)} beds against ${int(applicants)} applicants`}>
        <i style={{ flex: beds, background: "var(--bar)" }} />
        <i style={{ flex: without, background: "var(--line)" }} />
      </div>
      <div className="spread small muted">
        <span>{int(beds)} with a bed</span>
        <span>{int(without)} without one, whatever the policy</span>
      </div>

      <nav className="places" aria-label="Parts of HAOS">
        <Link className="place main" to="/student"><b>Student portal</b><span>Apply, rank the halls you would accept, see exactly how your result was decided, and accept, release or appeal. Most visitors start here.</span></Link>
        <div className="rest">
          <Link className="place" to="/admin"><b>Student Affairs console</b><span>Compare policies on the same applicants, freeze one, run the allocation, and manage offers, audits and cases.</span></Link>
          <Link className="place" to="/hall"><b>Hall desk</b><span>Check arrivals against the bed tag and record the room checks the system assigns.</span></Link>
          <Link className="place" to="/public"><b>Public record</b><span>The frozen policy and grid, the seed commitment, the run manifest, outcomes by group and a ticket checker.</span></Link>
        </div>
      </nav>

      <div className="section">
        <h2>How a session runs</h2>
        <ol className="stack" style={{ paddingLeft: 20, maxWidth: "70ch" }}>
          <li>Student Affairs compares policies in the simulator and freezes one before applications close. Its hash and a commitment to a secret seed are published.</li>
          <li>Returning students must meet the academic threshold. Merit plays no further part once a student is eligible.</li>
          <li>Each eligible student gets entries in one weighted draw from a need grid: where they live during term against their financial need. A confirmed welfare case adds an entry.</li>
          <li>Down the draw order, a small reps pool is filled first, then the general beds, then registered squatter places. Anyone can recompute their own place in the order.</li>
          <li>Students are matched to halls in draw order by their own ranked choices.</li>
          <li>Offers lapse after seven days. Beds are bound to the student at arrival and checked by sampled audits. Released, lapsed and revoked beds go to the first squatter in line, then down the waiting list.</li>
        </ol>
      </div>
      <p className="small muted section">
        This build runs on synthetic data shaped like a UNILAG session. Hall names, capacities and prices are illustrative.
        {DEMO && " This preview runs entirely in your browser: the engine and the API run on this page, and reloading starts a fresh session."}
      </p>
    </div>
  );
}
