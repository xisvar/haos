import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, day, getToken, int, naira, setToken, sha256Hex, signIn } from "../api";
import { Badge, ErrorNote, Loading, OfferBadge, useAction, useLoad } from "../components/ui";

function SignIn({ onDone }: { onDone: () => void }) {
  const { data } = useLoad(() => api("/api/auth/demo-identities"));
  const [matric, setMatric] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const go = async (m: string) => {
    try { await signIn("student", m); onDone(); } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="narrow stack">
      <h1>Student portal</h1>
      <p>In production you sign in with your university account. In this demo, pick a student or type a matric number.</p>
      <ErrorNote error={err} />
      <form className="row" onSubmit={(e) => { e.preventDefault(); go(matric.trim()); }}>
        <input style={{ flex: 1 }} placeholder="Matric number" value={matric} onChange={(e) => setMatric(e.target.value)} aria-label="Matric number" />
        <button className="primary" type="submit">Sign in</button>
      </form>
      {data?.students?.length > 0 && (
        <div className="panel">
          <h3>Demo students</h3>
          <ul className="list-plain">
            {data.students.map((s: any) => (
              <li key={s.matric} className="spread">
                <span><b>{s.name}</b><br /><span className="small muted">{s.label}. {s.department}, {s.level} level</span></span>
                <button onClick={() => go(s.matric)}>Sign in</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function BedTag({ offer, me }: { offer: any; me: any }) {
  return (
    <div className="bedtag" aria-label="Your bed tag">
      <div className="small">{offer.status === "checked_in" ? "Verified resident" : "Show this at the hall desk"}</div>
      <div className="hall">{offer.hall}</div>
      <div className="where">{offer.bed}</div>
      <div className="code" aria-label={`Bed tag code ${offer.tag_code.split("").join(" ")}`}>{offer.tag_code}</div>
      <div className="small">Bed tag code. Only you and the hall desk should see it.</div>
      <div className="who"><span>{me.profile.name}</span><span>{me.profile.matric}</span></div>
    </div>
  );
}

function ApplicationForm({ me, onSaved }: { me: any; onSaved: () => void }) {
  const [prefs, setPrefs] = useState<string[]>(me.application.hall_prefs);
  const [any, setAny] = useState<boolean>(me.application.accept_any_hall);
  const [consent, setConsent] = useState(false);
  const { busy, run, toastNode } = useAction();
  const halls: any[] = me.eligible_halls;
  const name = (id: string) => halls.find((h) => h.id === id);
  const move = (i: number, d: number) => {
    const p = [...prefs];
    [p[i], p[i + d]] = [p[i + d], p[i]];
    setPrefs(p);
  };
  return (
    <div className="panel stack">
      <h2>Your application</h2>
      <p className="small muted">Rank the halls you would accept. You can never do better by ranking them in any order other than your true preference: beds are matched in draw order, and each student gets their highest ranked hall that still has space.</p>
      <ol className="list-plain">
        {prefs.map((id, i) => (
          <li key={id} className="spread">
            <span><b>{i + 1}.</b> {name(id)?.name} <span className="small muted">{naira(name(id)?.price)} a session</span></span>
            <span className="row">
              <button aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>Up</button>
              <button aria-label="Move down" disabled={i === prefs.length - 1} onClick={() => move(i, 1)}>Down</button>
              <button aria-label="Remove" disabled={prefs.length === 1} onClick={() => setPrefs(prefs.filter((x) => x !== id))}>Remove</button>
            </span>
          </li>
        ))}
      </ol>
      {halls.filter((h) => !prefs.includes(h.id)).length > 0 && (
        <div className="row">
          {halls.filter((h) => !prefs.includes(h.id)).map((h) => <button key={h.id} onClick={() => setPrefs([...prefs, h.id])}>Add {h.name}</button>)}
        </div>
      )}
      <label className="check"><input type="checkbox" checked={any} onChange={(e) => setAny(e.target.checked)} /><span>If none of my halls has space, offer me any hall open to me.</span></label>
      <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>I will live in any bed I accept myself. I understand that selling or passing on a bed leads to revocation and the Student Disciplinary Board, that I can release a bed for a partial refund at any time, and that my records listed below are used to decide my result.</span></label>
      <div><button className="primary" disabled={!consent || !!busy} onClick={() => run("save", () => api("/api/student/application", { method: "PUT", role: "student", body: { hall_prefs: prefs, accept_any_hall: any, consent } }), () => { onSaved(); return "Application saved"; })}>Save application</button></div>
      {toastNode}
    </div>
  );
}

function drawKey(ticket: string, entries: number) {
  // The same rule as the engine: the first 52 bits of the ticket as a number between 0 and 1, then ln(u) / entries.
  const u = (parseInt(ticket.slice(0, 13), 16) + 0.5) / 16 ** 13;
  return Math.log(u) / entries;
}

function TicketCheck({ finalSeed, drawId, ticket, entries, drawKeyValue }: { finalSeed: string; drawId: string; ticket: string; entries: number; drawKeyValue: number }) {
  const [computed, setComputed] = useState<string | null>(null);
  useEffect(() => { setComputed(null); }, [finalSeed, drawId]);
  const keyOk = computed ? Math.abs(drawKey(computed, entries) - drawKeyValue) < 1e-9 : false;
  return (
    <div className="stack">
      <div className="hash">Your ticket: {ticket}</div>
      <div className="hash">Your draw key with {entries} {entries === 1 ? "entry" : "entries"}: {drawKeyValue.toFixed(9)}</div>
      <button onClick={async () => setComputed(await sha256Hex(`${finalSeed}:${drawId}`))}>Recompute my ticket and draw key in this browser</button>
      {computed && (
        <div className={`notice ${computed === ticket && keyOk ? "good" : "bad"}`}>
          {computed === ticket && keyOk
            ? "Match. Your ticket comes from the published final seed and your draw ID alone, and your draw key from that ticket and your entries. Nobody could have placed you by hand."
            : "These do not match. File an appeal and include this page."}
        </div>
      )}
    </div>
  );
}

function Explanation({ me }: { me: any }) {
  const o = me.outcome;
  if (!o) return null;
  const eligible = o.status !== "ineligible";
  return (
    <div className="panel stack">
      <h2>How your result was decided</h2>
      <ol className="stack" style={{ paddingLeft: 20, margin: 0 }}>
        <li>
          <b>Eligibility.</b>{" "}
          {eligible ? (me.profile.new_entrant ? "You passed every gate. New entrants count as meeting the academic threshold." : "You passed every gate, including the academic threshold.") : <>You did not pass: {o.reason_labels.join("; ")}.</>}
        </li>
        {eligible && (
          <>
            <li><b>Need.</b> Term address: {o.location_label}. Financial need: {o.finance_label?.replace(" financial need", "").toLowerCase()}{o.welfare ? ", with a welfare case confirmed by the welfare unit" : ""}. Under the frozen policy that gives you <span className="stub">{o.entries}</span> {o.entries === 1 ? "entry" : "entries"} in the draw.</li>
            <li><b>Draw.</b> One weighted draw put the {int(o.segment_eligible)} eligible applicants in {o.segment_label?.toLowerCase()} in order for {int(o.segment_beds)} beds. More entries give better odds, never a guarantee. You came <span className="stub">{int(o.draw_position)}</span> in that order.</li>
            <li><b>Result.</b> {o.status === "allocated" ? `You received a bed through the ${o.route_label?.toLowerCase()}.` : o.status === "squatter" ? "You were next in line after the beds ran out, so you received a registered squatter place. When a bed frees up, it goes to the first squatter in line." : "You were not reached for a bed or a squatter place this time."}</li>
          </>
        )}
        {(o.status === "allocated" || o.status === "squatter") && <li><b>Hall.</b> {o.hall_name}{o.outside_preferences ? ", outside your ranked choices because they were full" : ", from your ranked choices"}.</li>}
        {o.waitlist_position && <li><b>Waiting list.</b> Original position {int(o.waitlist_position)}{o.status === "squatter" ? ", among the squatters at the front of the list" : ""}.</li>}
      </ol>
      {o.ticket && me.run?.final_seed && <TicketCheck finalSeed={me.run.final_seed} drawId={me.profile.draw_id} ticket={o.ticket} entries={o.entries} drawKeyValue={o.draw_key} />}
    </div>
  );
}

function Records({ me, onFiled }: { me: any; onFiled: () => void }) {
  const [field, setField] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const { busy, run, toastNode } = useAction();
  return (
    <div className="panel stack">
      <h2>Records used for your result</h2>
      <p className="small muted">These come from university records. If one is wrong, report it. Appeals cover wrong records only, and get a response within five days.</p>
      <ul className="list-plain records">
        {me.records.map((r: any) => (
          <li key={r.field}>
            <span><span className="k">{r.label}</span><br />{String(r.value)}{r.band ? <span className="small muted"> ({r.band})</span> : null}</span>
            <button className="linkish" onClick={() => setField(r.field)}>Report an error</button>
          </li>
        ))}
      </ul>
      {field && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run("ap", () => api("/api/student/appeals", { role: "student", body: { field, message: msg } }), (r: any) => { setField(null); setMsg(""); onFiled(); return `Appeal filed. Response due ${day(r.due_at)}.`; }); }}>
          <label className="field">What is wrong with this record, and what should it say?
            <textarea required minLength={10} value={msg} onChange={(e) => setMsg(e.target.value)} />
          </label>
          <div className="row"><button className="primary" type="submit" disabled={!!busy}>File appeal</button><button type="button" onClick={() => setField(null)}>Cancel</button></div>
        </form>
      )}
      {me.appeals.length > 0 && (
        <ul className="list-plain">
          {me.appeals.map((a: any) => <li key={a.id}><Badge tone={a.status === "open" ? "warn" : a.status === "upheld" ? "good" : "plain"}>{a.status === "open" ? `Open, due ${day(a.due_at)}` : a.status}</Badge> <span className="small">{a.field}: {a.message}</span>{a.response && <div className="small muted">Response: {a.response}</div>}</li>)}
        </ul>
      )}
      {toastNode}
    </div>
  );
}

function Status({ me, reload }: { me: any; reload: () => void }) {
  const { busy, run, toastNode } = useAction();
  const active = me.offers.find((o: any) => ["offered", "accepted", "checked_in"].includes(o.status));
  const act = (o: any, a: string, msg: string) => run(a, () => api(`/api/student/offers/${o.id}/${a}`, { role: "student", body: {} }), (r: any) => { reload(); return a === "release" ? `Bed released. Refund of ${naira(r.refund)} is on its way.` : msg; });

  if (!me.run) return null;
  if (me.run.status === "committed") {
    return (
      <div className="panel stack">
        <h2>Applications are closed</h2>
        <p>The policy for this session is frozen and the draw seed is committed. Results come out when the allocation runs.</p>
        <div className="hash">Seed commitment: {me.run.seed_commitment}</div>
      </div>
    );
  }
  if (active?.status === "offered") {
    return (
      <div className="panel stack">
        <Badge tone="info">Bed offered</Badge>
        <h2>{active.hall}</h2>
        <p>{active.bed}. {naira(active.price)} for the session.{active.outside_preferences && " This hall was not among your ranked choices; your choices were full."}</p>
        <p><b>Accept and pay by {day(active.offer_deadline)}.</b> If you do not, the bed goes to the next student on the waitlist.</p>
        <div className="row">
          <button className="primary" disabled={!!busy} onClick={() => act(active, "accept", "Bed accepted. Your bed tag is ready.")}>Accept and pay {naira(active.price)}</button>
          <button disabled={!!busy} onClick={() => act(active, "decline", "Offer declined. The bed has gone to the next student.")}>Decline</button>
        </div>
        <p className="small muted">The demo records payment without charging anything.</p>
        {toastNode}
      </div>
    );
  }
  if (active) {
    return (
      <div className="stack">
        <BedTag offer={active} me={me} />
        {active.status === "accepted" && <div className="notice warn">Go to the {active.hall} desk by {day(active.arrival_deadline)} with your ID card and this code. Beds without a verified arrival by then are reoffered.</div>}
        <details className="panel">
          <summary><b>Release this bed</b></summary>
          <div className="stack" style={{ marginTop: 10 }}>
            <p className="small">If you no longer need the bed, release it here. You get back the unused part of the session fee minus a 10% fee, and the bed goes to the next student on the waitlist. Releasing carries no penalty. Passing the bed to someone else privately leads to revocation and a disciplinary referral.</p>
            <div><button className="danger" disabled={!!busy} onClick={() => act(active, "release", "")}>Release my bed</button></div>
          </div>
        </details>
        {toastNode}
      </div>
    );
  }
  const o = me.outcome;
  if (me.waitlist?.status === "waiting" && o?.status === "squatter") {
    return (
      <div className="panel stack">
        <Badge tone="info">Squatter place</Badge>
        <h2>{o.hall_name}</h2>
        <p>You have a registered squatter place in {o.hall_name}, at the lower squatter fee set by the university. {me.waitlist.ahead === 0 ? "You are first in line for the next bed that frees up." : `${int(me.waitlist.ahead)} squatters are ahead of you for the next bed that frees up.`}</p>
      </div>
    );
  }
  if (me.waitlist?.status === "waiting") {
    return (
      <div className="panel stack">
        <Badge tone="warn">On the waitlist</Badge>
        <h2>{me.waitlist.ahead === 0 ? "You are next on the waitlist" : `${int(me.waitlist.ahead)} students ahead of you`}</h2>
        <p>Beds that lapse, are released or are revoked go down the waiting list in order, squatters first. You will get an offer here if one reaches you.</p>
      </div>
    );
  }
  if (o?.status === "ineligible") {
    return (
      <div className="panel stack">
        <Badge tone="plain">Not eligible this session</Badge>
        <p>{o.reason_labels.join(". ")}.</p>
        <p className="small muted">If a record behind this is wrong, report it below.</p>
      </div>
    );
  }
  const last = me.offers[0];
  return (
    <div className="panel stack">
      {last ? <><OfferBadge status={last.status} /><p>Your offer for {last.hall} ended{last.end_reason ? `: ${last.end_reason.replaceAll("_", " ")}` : ""}.{last.refund ? ` Refund: ${naira(last.refund)}.` : ""}</p></> : <p>No offer for you this session.</p>}
    </div>
  );
}

export default function Student() {
  const [signed, setSigned] = useState(!!getToken("student"));
  const me = useLoad(() => (signed ? api("/api/student/me", { role: "student" }) : Promise.resolve(null)), [signed]);

  useEffect(() => { if (me.error?.includes("Sign in")) setSigned(false); }, [me.error]);

  return (
    <>
      <div className="topbar">
        <Link to="/" className="brand"><b>HAOS</b><span>Student portal</span></Link>
        {signed && <button onClick={() => { setToken("student", null); setSigned(false); }}>Sign out</button>}
      </div>
      {!signed ? <SignIn onDone={() => setSigned(true)} /> : (
        <div className="narrow stack">
          <ErrorNote error={me.error} />
          {!me.data ? <Loading /> : (
            <>
              <div>
                <h1>{me.data.profile.name}</h1>
                <p className="muted">{me.data.profile.matric}. {me.data.profile.department}, {me.data.profile.level} level. Draw ID {me.data.profile.draw_id}.</p>
              </div>
              {me.data.application.open && <ApplicationForm me={me.data} onSaved={me.reload} />}
              <Status me={me.data} reload={me.reload} />
              <Explanation me={me.data} />
              <Records me={me.data} onFiled={me.reload} />
            </>
          )}
        </div>
      )}
    </>
  );
}
