import { useState } from "react";
import { Link } from "react-router-dom";
import { api, int, naira, pct, sha256Hex, when } from "../api";
import { RateMatrix } from "../components/RateMatrix";
import { ErrorNote, Figure, Hash, Loading, useLoad } from "../components/ui";

const DIMS: [string, string][] = [["location", "Where students live"], ["finance", "Financial need"], ["cohort", "Year group"], ["gender", "Gender"], ["faculty", "Faculty"]];
const BANDS: [string, string][] = [["near", "Lagos, near Akoka"], ["middle", "Lagos, middle distance"], ["far", "Lagos, far from Akoka"], ["outside", "Outside Lagos"]];
const LEVELS: [string, string][] = [["lower", "Lower need"], ["some", "Some need"], ["high", "High need"]];

export function GridTable({ grid }: { grid: any }) {
  return (
    <div className="table-wrap"><table>
      <thead><tr><th>Where the student lives during term</th>{LEVELS.map(([k, l]) => <th key={k} className="r">{l}</th>)}</tr></thead>
      <tbody>{BANDS.map(([b, l]) => <tr key={b}><td>{l}</td>{LEVELS.map(([k]) => <td key={k} className="r">{grid.entries[b][k]}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

function PolicyInWords({ body }: { body: any }) {
  const g = body.gates;
  const shares = Object.entries(body.cohorts?.shares ?? {});
  return (
    <div className="stack">
      <ul className="stack" style={{ paddingLeft: 20, margin: 0 }}>
        <li>{g.min_cgpa == null ? "There is no academic threshold." : `Returning students need a CGPA of at least ${g.min_cgpa.toFixed(1)}.${g.freshers_exempt ? " New entrants count as meeting it." : ""}`} Course registration must be complete.</li>
        <li>Each eligible student gets entries in one weighted draw from the grid below. More entries mean better odds, never a guarantee.{body.grid.welfare_extra_entries > 0 && ` A case confirmed by the welfare unit counts as high need and adds ${body.grid.welfare_extra_entries} ${body.grid.welfare_extra_entries === 1 ? "entry" : "entries"}.`}</li>
        {body.reps.share_of_beds > 0 && <li>{pct(body.reps.share_of_beds, 1)} of beds go first to verified student representatives, in draw order. Reps who miss out stay in the general draw.</li>}
        {shares.map(([k, v]: any) => <li key={k}>{pct(v)} of beds are drawn first among {k === "new" ? "new entrants" : "final year students"}.</li>)}
        <li>{body.squatters.share_of_beds > 0 ? `The next students in the draw order receive registered squatter places, up to ${pct(body.squatters.share_of_beds)} of bed capacity, at a lower fee. A bed that frees up goes to the first squatter in line.` : "There are no squatter places."}</li>
        <li>Offers lapse after {body.occupancy.offer_days} days. Accepted beds need a verified arrival within {body.occupancy.arrival_days} days. {pct(body.occupancy.audit_rate)} of occupied beds are audited each round.</li>
      </ul>
      <GridTable grid={body.grid} />
    </div>
  );
}

function Checker({ finalSeed }: { finalSeed: string }) {
  const [id, setId] = useState("");
  const [out, setOut] = useState<string | null>(null);
  return (
    <form className="stack" onSubmit={async (e) => { e.preventDefault(); setOut(await sha256Hex(`${finalSeed}:${id.trim()}`)); }}>
      <label className="field">Draw ID (shown in the student portal)<input value={id} onChange={(e) => setId(e.target.value)} placeholder="A000123" /></label>
      <div><button type="submit">Compute ticket</button></div>
      {out && <div className="hash">Ticket: {out}</div>}
      <p className="small muted">Computed in your browser from the published final seed. It should match the ticket in the student's explanation. The draw key is ln(u) divided by the student's entries, where u is the first 13 hex digits of the ticket read as a fraction.</p>
    </form>
  );
}

export default function Transparency() {
  const { data, error } = useLoad(() => api("/api/public/summary"));
  const [dim, setDim] = useState("location");
  return (
    <>
      <div className="topbar"><Link to="/" className="brand"><b>HAOS</b><span>Public record</span></Link></div>
      <div className="home" style={{ paddingTop: 28 }}>
        <ErrorNote error={error} />
        {!data ? <Loading /> : (
          <div className="stack">
            <h1>Hostel allocation, this session</h1>
            {data.stage === "applications_open" && <p className="lede">Applications are open. The policy will appear here, with its hash and the seed commitment, before applications close.</p>}
            {data.policy && (
              <div className="panel stack">
                <h2>Policy: {data.policy.name}</h2>
                <PolicyInWords body={data.policy.body} />
                <Hash label="Policy hash" value={data.policy.hash} />
                <Hash label={`Seed commitment, published ${when(data.committed_at)}`} value={data.seed_commitment} />
              </div>
            )}
            {data.stage === "allocated" && (
              <>
                <div className="grid g4">
                  <div className="panel"><Figure value={int(data.manifest.applicants)} label="applicants" /></div>
                  <div className="panel"><Figure value={int(data.manifest.eligible)} label="passed eligibility" /></div>
                  <div className="panel"><Figure value={int(data.manifest.allocated)} label="beds allocated" /></div>
                  <div className="panel"><Figure value={int(data.manifest.squatters ?? 0)} label="squatter places" /></div>
                  <div className="panel"><Figure value={int(data.occupancy.reoffers)} label="beds reoffered since" /></div>
                </div>

                <div className="panel stack">
                  <h2>Run manifest</h2>
                  <p className="small">Anyone can confirm that the revealed seed matches the commitment published before applications closed: its SHA256 hash must equal the commitment. Tickets derive from the final seed, which mixes the revealed seed with the hash of the applicant list.</p>
                  <div className="grid g2">
                    <Hash label="Revealed seed" value={data.manifest.revealed_seed} />
                    <Hash label="Input snapshot hash" value={data.manifest.input_hash} />
                    <Hash label="Final seed" value={data.manifest.final_seed} />
                    <Hash label="Outcome hash" value={data.manifest.outcome_hash} />
                  </div>
                  <SeedCheck seed={data.manifest.revealed_seed} commitment={data.seed_commitment} />
                </div>

                <div className="panel stack">
                  <h2>Check a ticket</h2>
                  <Checker finalSeed={data.manifest.final_seed} />
                </div>

                <div className="panel stack">
                  <div className="spread">
                    <h2>Who received beds</h2>
                    <div className="segmented">{DIMS.map(([k, l]) => <button key={k} className={dim === k ? "on" : ""} onClick={() => setDim(k)}>{l}</button>)}</div>
                  </div>
                  <p className="small muted">Share of all applicants in each group who received a bed, including those below the academic threshold.</p>
                  <RateMatrix columns={["Allocation rate"]} rows={{ "Allocation rate": data.aggregates.breakdowns[dim] }} />
                </div>

                <div className="panel stack">
                  <h2>Occupancy</h2>
                  <dl className="kv">
                    {Object.entries(data.occupancy.by_status).map(([k, v]: any) => <div key={k} style={{ display: "contents" }}><dt>{k.replace("_", " ")}</dt><dd className="num">{int(v)}</dd></div>)}
                  </dl>
                </div>
              </>
            )}
            <div className="panel stack">
              <h2>Halls</h2>
              <div className="table-wrap"><table>
                <thead><tr><th>Hall</th><th>For</th><th className="r">Beds</th><th className="r">Fee a session</th></tr></thead>
                <tbody>{data.halls.map((h: any) => <tr key={h.id}><td>{h.name}</td><td>{h.gender === "F" ? "Women" : "Men"}, {h.campus === "main" ? "Akoka" : "Idi Araba"}</td><td className="r">{int(h.capacity)}</td><td className="r">{naira(h.price)}</td></tr>)}</tbody>
              </table></div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function SeedCheck({ seed, commitment }: { seed: string; commitment: string }) {
  const [ok, setOk] = useState<boolean | null>(null);
  return (
    <div className="row">
      <button onClick={async () => setOk((await sha256Hex(seed)) === commitment)}>Check the seed against the commitment</button>
      {ok !== null && <span className={`badge ${ok ? "good" : "bad"}`}>{ok ? "Matches the commitment" : "Does not match"}</span>}
    </div>
  );
}
