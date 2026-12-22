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
      <div className="brand" style={{ padding: 0, marginBottom: 28 }}><b>HAOS</b><span>Hostel Allocation and Occupancy System</span></div>
      <h1>{int(beds)} beds for {int(applicants)} applicants.</h1>
      <p className="lede">
        No method changes that ratio. HAOS decides who gets the beds in a way every student can check,
        and makes sure the student allocated a bed is the one sleeping in it.
      </p>
      <div className="ratio" role="img" aria-label={`${int(beds)} beds against ${int(applicants)} applicants`}>
        <i style={{ flex: beds, background: "var(--lagoon)" }} />
        <i style={{ flex: without, background: "var(--line)" }} />
      </div>
      <div className="spread small muted">
        <span>{int(beds)} with a bed</span>
        <span>{int(without)} without one, whatever the policy</span>
      </div>

      <div className="doors">
        <Link className="door" to="/student"><b>Student portal</b><span>Apply, rank halls, see exactly how your result was decided, accept or release a bed.</span></Link>
        <Link className="door" to="/admin"><b>Student Affairs console</b><span>Compare policies on real numbers, freeze a policy, run the allocation, manage offers, audits and cases.</span></Link>
        <Link className="door" to="/hall"><b>Hall desk</b><span>Verify arrivals against the bed tag and record the weekly room audits the system assigns.</span></Link>
        <Link className="door" to="/public"><b>Public record</b><span>The frozen policy, the seed commitment, the run manifest, outcomes by group, and a ticket checker.</span></Link>
      </div>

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
