import { useState } from "react";
import { Link } from "react-router-dom";
import { api, day, getToken, int, setToken, signIn } from "../api";
import { ErrorNote, Figure, Loading, OfferBadge, useAction, useLoad } from "../components/ui";

function SignIn({ onDone }: { onDone: () => void }) {
  const { data } = useLoad(() => api("/api/auth/demo-identities"));
  return (
    <div className="narrow stack">
      <h1>Hall desk</h1>
      <p>In production hall officers sign in with staff accounts tied to their hall. In this demo, choose a hall.</p>
      {!data ? <Loading /> : (
        <div className="panel"><ul className="list-plain">
          {data.halls.map((h: any) => <li key={h.id} className="spread"><span>{h.name}</span><button onClick={async () => { await signIn("hall", h.id); onDone(); }}>Open desk</button></li>)}
        </ul></div>
      )}
    </div>
  );
}

function Arrivals({ reloadHall }: { reloadHall: () => void }) {
  const [q, setQ] = useState("");
  const [codes, setCodes] = useState<Record<number, string>>({});
  const list = useLoad<any[]>(() => api(`/api/hall/arrivals?q=${encodeURIComponent(q)}`, { role: "hall" }), [q]);
  const { busy, run, toastNode } = useAction();
  return (
    <div className="panel stack">
      <h2>Arrivals</h2>
      <p className="small muted">Check the student's face against their ID card, then type the six letter code from the bed tag on their phone. The bed is bound to them from that moment.</p>
      <input placeholder="Search by name or matric number" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search arrivals" />
      <ErrorNote error={list.error} />
      {!list.data ? <Loading /> : list.data.length === 0 ? <p className="muted">{q ? "No accepted bed in this hall for that search." : "Nobody is waiting to check in."}</p> : (
        <ul className="list-plain">
          {list.data.map((o) => (
            <li key={o.id} className="stack">
              <div className="spread">
                <div><b>{o.name}</b> <span className="small muted">{o.matric}</span><br /><span className="small">{o.bed}. {o.department}, {o.level} level</span></div>
                <OfferBadge status={o.status} />
              </div>
              {o.status === "accepted" && (
                <form className="row" onSubmit={(e) => { e.preventDefault(); run("ci", () => api("/api/hall/checkin", { role: "hall", body: { offer_id: o.id, tag_code: codes[o.id] ?? "" } }), () => { list.reload(); reloadHall(); return `${o.name} checked in to ${o.bed}`; }); }}>
                  <input style={{ maxWidth: 180, fontFamily: "var(--mono)", letterSpacing: ".15em", textTransform: "uppercase" }} maxLength={6} placeholder="Tag code" value={codes[o.id] ?? ""} onChange={(e) => setCodes({ ...codes, [o.id]: e.target.value })} aria-label={`Bed tag code for ${o.name}`} />
                  <button className="primary" type="submit" disabled={!!busy || (codes[o.id] ?? "").length !== 6}>Check in</button>
                  <span className="small muted">Arrive by {day(o.arrival_deadline)}</span>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {toastNode}
    </div>
  );
}

function Audits({ reloadHall }: { reloadHall: () => void }) {
  const list = useLoad<any[]>(() => api("/api/hall/audits", { role: "hall" }));
  const [notes, setNotes] = useState<Record<number, string>>({});
  const { busy, run, toastNode } = useAction();
  const pending = list.data?.filter((t) => t.status === "pending") ?? [];
  const done = list.data?.filter((t) => t.status === "done") ?? [];
  const record = (t: any, finding: string) => run("a", () => api(`/api/hall/audits/${t.id}`, { role: "hall", body: { finding, note: notes[t.id] ?? "" } }), () => { list.reload(); reloadHall(); return finding === "other_person" ? "Recorded. A case is open with Student Affairs." : "Recorded"; });
  return (
    <div className="panel stack">
      <h2>Room audits</h2>
      <p className="small muted">The system chose these beds at random. Visit each and record what you find. You cannot swap a bed for another.</p>
      {!list.data ? <Loading /> : pending.length === 0 ? <p className="muted">No audits waiting. Student Affairs generates a new sample each week.</p> : (
        <ul className="list-plain">
          {pending.map((t) => (
            <li key={t.id} className="stack">
              <div><b>{t.bed}</b><br /><span className="small">Allocated to {t.name}, {t.matric}. Round {t.round}.</span></div>
              <input placeholder="Note (optional)" value={notes[t.id] ?? ""} onChange={(e) => setNotes({ ...notes, [t.id]: e.target.value })} aria-label={`Note for ${t.bed}`} />
              <div className="row">
                <button disabled={!!busy} onClick={() => record(t, "present")}>{t.name.split(" ")[0]} is here</button>
                <button disabled={!!busy} onClick={() => record(t, "absent")}>Nobody here</button>
                <button className="danger" disabled={!!busy} onClick={() => record(t, "other_person")}>Someone else is in the bed</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {done.length > 0 && <p className="small muted">{int(done.length)} audits recorded from this hall.</p>}
      {toastNode}
    </div>
  );
}

export default function HallDesk() {
  const [signed, setSigned] = useState(!!getToken("hall"));
  const [tab, setTab] = useState<"arrivals" | "audits">("arrivals");
  const hall = useLoad(() => (signed ? api("/api/hall/me", { role: "hall" }) : Promise.resolve(null)), [signed]);
  return (
    <>
      <div className="topbar">
        <Link to="/" className="brand"><b>HAOS</b><span>{hall.data?.name ?? "Hall desk"}</span></Link>
        {signed && <button onClick={() => { setToken("hall", null); setSigned(false); }}>Sign out</button>}
      </div>
      {!signed ? <SignIn onDone={() => setSigned(true)} /> : (
        <div className="narrow stack">
          <ErrorNote error={hall.error} />
          {hall.data && (
            <div className="trio">
              <div className="panel"><Figure value={int(hall.data.counts.checked_in)} label={`of ${int(hall.data.capacity)} beds verified`} /></div>
              <div className="panel"><Figure value={int(hall.data.counts.accepted)} label="accepted, not yet arrived" /></div>
              <div className="panel"><Figure value={int(hall.data.pending_audits)} label="audits to do" /></div>
            </div>
          )}
          <div className="segmented" role="tablist" aria-label="Desk tasks">
            <button role="tab" aria-selected={tab === "arrivals"} className={tab === "arrivals" ? "on" : ""} onClick={() => setTab("arrivals")}>Arrivals</button>
            <button role="tab" aria-selected={tab === "audits"} className={tab === "audits" ? "on" : ""} onClick={() => setTab("audits")}>Room audits{hall.data?.pending_audits ? ` (${hall.data.pending_audits})` : ""}</button>
          </div>
          {tab === "arrivals" ? <Arrivals reloadHall={hall.reload} /> : <Audits reloadHall={hall.reload} />}
        </div>
      )}
    </>
  );
}
