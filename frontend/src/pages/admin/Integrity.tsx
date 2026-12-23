import { useState } from "react";
import { api, day, int, when } from "../../api";
import { Badge, ErrorNote, Loading, OfferBadge, PageHead, useAction, useLoad } from "../../components/ui";

export default function Integrity() {
  const audits = useLoad<any[]>(() => api("/api/admin/audits", { role: "admin" }));
  const [caseFilter, setCaseFilter] = useState("open");
  const cases = useLoad<any[]>(() => api(`/api/admin/cases?status=${caseFilter}`, { role: "admin" }), [caseFilter]);
  const appeals = useLoad<any[]>(() => api("/api/admin/appeals", { role: "admin" }));
  const logs = useLoad<any[]>(() => api("/api/admin/log?limit=25", { role: "admin" }));
  const [chain, setChain] = useState<any | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const { busy, run, toastNode } = useAction();

  return (
    <>
      <PageHead title="Audits, cases and appeals" sub="The system picks which beds get checked each week. Findings that suggest resale or squatting open a case." />

      <div className="panel stack">
        <div className="spread">
          <h2>Audit rounds</h2>
          <button className="primary" disabled={!!busy} onClick={() => run("round", () => api("/api/admin/audits/round", { role: "admin", body: {} }), (r: any) => `Round ${r.round}: ${int(r.tasks)} beds sampled across ${Object.keys(r.per_hall).length} halls`).then(() => audits.reload())}>
            Generate this week’s audit sample
          </button>
        </div>
        <p className="small muted">A random sample of checked in beds per hall, drawn from a seed derived from the run, so officers cannot choose which rooms to visit. Officers record findings on the hall desk.</p>
        <ErrorNote error={audits.error} />
        {audits.data?.length ? (
          <div className="table-wrap"><table>
            <thead><tr><th>Round</th><th className="r">Pending</th><th className="r">Present</th><th className="r">Absent</th><th className="r">Another person</th></tr></thead>
            <tbody>{audits.data.map((r) => <tr key={r.round}><td>{r.round}</td><td className="r">{int(r.pending)}</td><td className="r">{int(r.present)}</td><td className="r">{int(r.absent)}</td><td className="r">{int(r.other_person)}</td></tr>)}</tbody>
          </table></div>
        ) : <p className="muted">No audit rounds yet. Generate one once students have checked in.</p>}
      </div>

      <div className="panel section stack">
        <div className="spread">
          <h2>Cases</h2>
          <div className="segmented">
            {["open", "confirmed", "dismissed"].map((s) => <button key={s} className={caseFilter === s ? "on" : ""} onClick={() => setCaseFilter(s)}>{s[0].toUpperCase() + s.slice(1)}</button>)}
          </div>
        </div>
        {!cases.data ? <Loading /> : cases.data.length === 0 ? <p className="muted">No {caseFilter} cases.</p> : (
          <ul className="list-plain">
            {cases.data.map((c) => (
              <li key={c.id} className="stack">
                <div className="spread">
                  <div><b>{c.offer.name}</b> <span className="small muted">{c.offer.matric}</span><br /><span className="small">{c.offer.hall}, {c.offer.bed}</span></div>
                  <div className="row"><Badge tone={c.kind === "other_person" ? "bad" : "warn"}>{c.kind === "other_person" ? "Another person found" : "Repeated absence"}</Badge><OfferBadge status={c.offer.status} /></div>
                </div>
                <p className="small" style={{ whiteSpace: "pre-line" }}>{c.detail}</p>
                {c.status === "open" ? (
                  <div className="row">
                    <input style={{ maxWidth: 360 }} placeholder="Note for the record" value={notes[c.id] ?? ""} onChange={(e) => setNotes({ ...notes, [c.id]: e.target.value })} />
                    <button className="danger" disabled={!!busy} onClick={() => run("c", () => api(`/api/admin/cases/${c.id}/resolve`, { role: "admin", body: { decision: "confirmed", note: notes[c.id] ?? "" } }), () => "Confirmed. The bed is revoked and reoffered, and the student is referred.").then(() => cases.reload())}>Confirm and revoke the bed</button>
                    <button disabled={!!busy} onClick={() => run("c", () => api(`/api/admin/cases/${c.id}/resolve`, { role: "admin", body: { decision: "dismissed", note: notes[c.id] ?? "" } }), () => "Case dismissed").then(() => cases.reload())}>Dismiss</button>
                  </div>
                ) : <p className="small muted">Resolved {when(c.resolved_at)}{c.resolution_note ? `: ${c.resolution_note}` : ""}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="panel section stack">
        <h2>Data appeals</h2>
        <p className="small muted">Appeals cover wrong records only. Each has a five day response deadline.</p>
        {!appeals.data ? <Loading /> : appeals.data.length === 0 ? <p className="muted">No appeals filed.</p> : (
          <ul className="list-plain">
            {appeals.data.map((a) => (
              <li key={a.id} className="stack">
                <div className="spread"><div><b>{a.name}</b> <span className="small muted">{a.matric}</span>, record: {a.field}</div>
                  <Badge tone={a.status === "open" ? "warn" : a.status === "upheld" ? "good" : "plain"}>{a.status === "open" ? `Due ${day(a.due_at)}` : a.status === "upheld" ? "Upheld" : "Rejected"}</Badge></div>
                <p className="small">{a.message}</p>
                {a.status === "open" ? (
                  <div className="row">
                    <input style={{ maxWidth: 360 }} placeholder="Response to the student" value={notes[-a.id] ?? ""} onChange={(e) => setNotes({ ...notes, [-a.id]: e.target.value })} />
                    <button disabled={!!busy || !(notes[-a.id] ?? "").trim()} onClick={() => run("a", () => api(`/api/admin/appeals/${a.id}/resolve`, { role: "admin", body: { decision: "upheld", response: notes[-a.id] } }), () => "Appeal upheld").then(() => appeals.reload())}>Uphold</button>
                    <button disabled={!!busy || !(notes[-a.id] ?? "").trim()} onClick={() => run("a", () => api(`/api/admin/appeals/${a.id}/resolve`, { role: "admin", body: { decision: "rejected", response: notes[-a.id] } }), () => "Appeal rejected").then(() => appeals.reload())}>Reject</button>
                  </div>
                ) : a.response && <p className="small muted">Response: {a.response}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="panel section stack">
        <div className="spread">
          <h2>Audit log</h2>
          <button onClick={() => run("v", () => api("/api/admin/log/verify", { role: "admin" }), (r: any) => { setChain(r); return r.valid ? `Chain intact across ${int(r.entries)} entries` : `Chain broken at entry ${r.broken_at}`; })}>Verify the hash chain</button>
        </div>
        {chain && <div className={`notice ${chain.valid ? "good" : "bad"}`}>{chain.valid ? `All ${int(chain.entries)} entries link correctly. Editing or deleting any entry would break the chain from that point on.` : `The chain breaks at entry ${chain.broken_at}. Something was edited or removed.`}</div>}
        <div className="table-wrap"><table>
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead>
          <tbody>{logs.data?.map((l) => <tr key={l.id}><td className="small">{when(l.at)}</td><td className="small">{l.actor}</td><td>{l.action.replaceAll("_", " ")}</td><td className="small mono">{JSON.stringify(l.payload).slice(0, 140)}</td></tr>)}</tbody>
        </table></div>
      </div>
      {toastNode}
    </>
  );
}
