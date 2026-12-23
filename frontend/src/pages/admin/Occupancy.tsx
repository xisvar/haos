import { useState } from "react";
import { api, day, int, naira } from "../../api";
import { ErrorNote, Loading, OfferBadge, PageHead, useLoad } from "../../components/ui";

const STATUSES = ["", "offered", "accepted", "checked_in", "lapsed", "declined", "released", "revoked"];
const SEGMENTS: [string, string][] = [["F/main", "Women, Akoka"], ["M/main", "Men, Akoka"], ["F/cmul", "Women, Idi Araba"], ["M/cmul", "Men, Idi Araba"]];

export default function Occupancy() {
  const [status, setStatus] = useState("");
  const [hall, setHall] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [segment, setSegment] = useState("F/main");
  const overview = useLoad(() => api("/api/admin/overview", { role: "admin" }));
  const offers = useLoad(() => api(`/api/admin/offers?status=${status}&hall_id=${hall}&q=${encodeURIComponent(q)}&page=${page}`, { role: "admin" }), [status, hall, q, page]);
  const wl = useLoad(() => api(`/api/admin/waitlist?segment=${encodeURIComponent(segment)}`, { role: "admin" }), [segment]);

  return (
    <>
      <PageHead title="Offers and waitlist" sub="Every offer and what happened to it. Lapsed, released and revoked beds go to the first squatter in line, then down the waiting list." />
      <div className="panel stack">
        <div className="grid g3">
          <label className="field">Status
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              {STATUSES.map((s) => <option key={s} value={s}>{s ? s.replace("_", " ") : "Any status"}</option>)}
            </select>
          </label>
          <label className="field">Hall
            <select value={hall} onChange={(e) => { setHall(e.target.value); setPage(1); }}>
              <option value="">Any hall</option>
              {overview.data?.halls.map((h: any) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </label>
          <label className="field">Search by name or matric<input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="for example 26" /></label>
        </div>
        <ErrorNote error={offers.error} />
        {!offers.data ? <Loading /> : offers.data.total === 0 ? (
          <p className="muted">No offers match. Offers appear once an allocation has run.</p>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Student</th><th>Hall and bed</th><th>Status</th><th>Source</th><th>Deadline</th><th className="r">Refund</th></tr></thead>
                <tbody>
                  {offers.data.items.map((o: any) => (
                    <tr key={o.id}>
                      <td>{o.name}<br /><span className="small muted">{o.matric}, {o.department} {o.level}</span></td>
                      <td>{o.hall}<br /><span className="small muted">{o.bed}{o.outside_preferences ? ", outside ranked choices" : ""}</span></td>
                      <td><OfferBadge status={o.status} />{o.end_reason && <div className="small muted">{o.end_reason.replaceAll("_", " ")}</div>}</td>
                      <td className="small">{o.source === "reoffer" ? "Reoffer" : "Initial"}</td>
                      <td className="small">{o.status === "offered" ? `Accept by ${day(o.offer_deadline)}` : o.status === "accepted" ? `Arrive by ${day(o.arrival_deadline)}` : ""}</td>
                      <td className="r">{o.refund ? naira(o.refund) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="spread">
              <span className="small muted">{int(offers.data.total)} offers</span>
              <div className="row">
                <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
                <span className="small">Page {page} of {Math.max(1, Math.ceil(offers.data.total / 50))}</span>
                <button disabled={page * 50 >= offers.data.total} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="panel section stack">
        <div className="spread">
          <h2>Waitlist</h2>
          <select style={{ width: "auto" }} value={segment} onChange={(e) => setSegment(e.target.value)} aria-label="Waitlist segment">
            {SEGMENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        {wl.data && <p className="small muted">{int(wl.data.waiting)} students waiting. Squatters head the list, and freed beds go to the top of it in order.</p>}
        {wl.data?.items?.length ? (
          <div className="table-wrap"><table>
            <thead><tr><th className="r">Position</th><th>Student</th><th>Department</th><th>Place now</th></tr></thead>
            <tbody>{wl.data.items.map((w: any) => <tr key={w.position}><td className="r">{w.position}</td><td>{w.name} <span className="small muted">{w.matric}</span></td><td>{w.department}, {w.level} level</td><td>{w.squatter ? <span className="badge info">Squatter place</span> : null}</td></tr>)}</tbody>
          </table></div>
        ) : <p className="muted">Nobody is waiting in this segment yet.</p>}
      </div>
    </>
  );
}
