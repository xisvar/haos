import { Link } from "react-router-dom";
import { api, day, int, pct } from "../../api";
import { ErrorNote, Figure, Loading, PageHead, useAction, useLoad } from "../../components/ui";

const STAGES = [
  ["open", "Applications open"],
  ["committed", "Policy frozen"],
  ["executed", "Allocated"],
  ["arrivals", "Arrivals"],
  ["audits", "Audits"],
] as const;

export default function Overview() {
  const { data, error, reload } = useLoad(() => api("/api/admin/overview", { role: "admin" }));
  const { busy, run, toastNode } = useAction();
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  const s = data.offers.by_status as Record<string, number>;
  const checkedIn = s.checked_in ?? 0;
  const stage = !data.run ? 0 : data.run.status === "committed" ? 1 : data.pending_audits || data.open_cases ? 4 : checkedIn ? 3 : 2;

  return (
    <>
      <PageHead
        title="Overview"
        sub={<>Session clock: {day(data.now)}. {int(data.applicants)} applicants for {int(data.beds)} beds.</>}
      />
      <div className="timeline" aria-label="Session stage">
        {STAGES.map(([k, label], i) => (
          <div key={k} className={`step ${i < stage ? "done" : i === stage ? "now" : ""}`}>{label}</div>
        ))}
      </div>

      {!data.run && (
        <div className="notice">
          No policy is frozen yet. Compare policies in the <Link to="/admin/simulator">simulator</Link>, then freeze one on the <Link to="/admin/allocation">allocation page</Link>.
        </div>
      )}

      {data.run?.status === "executed" && (
        <>
          <div className="grid" style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)" }}>
            <div className="panel stack">
              <h2>Occupancy</h2>
              <div className="figures">
                <Figure value={int(checkedIn)} label={`checked in, ${pct(checkedIn / data.beds)} of beds`} />
                <Figure value={int((s.accepted ?? 0) + (s.offered ?? 0))} label="offers awaiting acceptance or arrival" />
                <Figure value={int(data.offers.reoffers)} label="beds reoffered after lapse, release or revocation" />
                <Figure value={int(data.waiting)} label="students on the waiting list, squatters first" />
              </div>
            </div>
            <div className="panel stack">
              <h2>Needs attention</h2>
              <ul className="list-plain">
                <li><Link to="/admin/integrity"><b className="num">{int(data.pending_audits)}</b> audits waiting for hall officers</Link></li>
                <li><Link to="/admin/integrity"><b className="num">{int(data.open_cases)}</b> open integrity cases</Link></li>
                <li><Link to="/admin/integrity"><b className="num">{int(data.open_appeals)}</b> open data appeals</Link></li>
              </ul>
            </div>
          </div>
        </>
      )}

      <div className="section panel">
        <div className="spread">
          <h2>Halls</h2>
          <span className="small muted">Checked in against capacity</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Hall</th><th>For</th><th className="r">Beds</th><th className="r">Offered</th><th className="r">Accepted</th><th className="r">Checked in</th><th style={{ width: "28%" }}>Occupancy</th></tr></thead>
            <tbody>
              {data.halls.map((h: any) => {
                const ci = h.offers.checked_in ?? 0;
                return (
                  <tr key={h.id}>
                    <td>{h.name}{!h.open && <> <span className="badge warn">Closed</span></>}{h.capacity_source === "estimated" && <span className="small muted"> estimated beds</span>}</td>
                    <td className="small">{h.gender === "F" ? "Women" : "Men"}</td>
                    <td className="r">{int(h.capacity)}</td>
                    <td className="r">{int(h.offers.offered)}</td>
                    <td className="r">{int(h.offers.accepted)}</td>
                    <td className="r">{int(ci)}</td>
                    <td><div className="rate"><div className="track"><div className="fill" style={{ width: `${(ci / h.capacity) * 100}%`, background: "var(--good)" }} /></div><span className="pct">{h.open ? pct(ci / h.capacity) : "Closed"}</span></div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="section panel stack">
        <h2>Demo controls</h2>
        <p className="small muted">These exist to move a synthetic session forward. They are not part of a live deployment.</p>
        <div className="row">
          <button disabled={!!busy || data.run?.status !== "executed"} onClick={() => run("act", () => api("/api/admin/demo/activity", { role: "admin", body: {} }), (r: any) => `${int(r.accepted)} accepted, ${int(r.checked_in)} checked in, ${int(r.released)} released`).then(reload)}>
            Simulate a week of student activity
          </button>
          <button disabled={!!busy} onClick={() => run("adv", () => api("/api/admin/clock/advance", { role: "admin", body: { days: 8 } }), (r: any) => r.processed ? `Clock moved 8 days. ${int(r.processed.lapsed)} offers lapsed, ${int(r.processed.revoked_no_arrival)} revoked for no arrival, ${int(r.processed.reoffered)} reoffered.` : "Clock moved 8 days").then(reload)}>
            Move the clock 8 days
          </button>
          <button className="danger" disabled={!!busy} onClick={() => run("reset", () => api("/api/admin/demo/reset", { role: "admin", body: {} }), () => "Session reset. Applications are open again.").then(reload)}>
            Reset the session
          </button>
        </div>
      </div>
      {toastNode}
    </>
  );
}
