import { useState } from "react";
import { DEMO, api, int, when } from "../../api";
import { ErrorNote, Hash, Loading, PageHead, useAction, useLoad } from "../../components/ui";

function cohortLabel(c: string) {
  const [g, campus, grp] = c.split("/");
  const groups: Record<string, string> = { new: "New entrants", continuing: "Continuing", final: "Final year", cmul: "All levels" };
  return `${g === "F" ? "Women" : "Men"}, ${campus === "main" ? "Akoka" : "Idi Araba"}: ${groups[grp]}`;
}

export default function Allocation() {
  const overview = useLoad(() => api("/api/admin/overview", { role: "admin" }));
  const policies = useLoad<any[]>(() => api("/api/admin/policies", { role: "admin" }));
  const disc = useLoad(() => api("/api/admin/discretion", { role: "admin" }));
  const [policyId, setPolicyId] = useState<number | null>(null);
  const [form, setForm] = useState({ matric: "", category: "bereavement", reason: "", approver: "" });
  const { busy, run, toastNode } = useAction();
  const reloadAll = () => { overview.reload(); policies.reload(); disc.reload(); };

  if (overview.error) return <ErrorNote error={overview.error} />;
  if (!overview.data || !policies.data) return <Loading />;
  const r = overview.data.run;
  const pid = policyId ?? policies.data.find((p) => p.name === "HAOS balanced")?.id ?? policies.data[0]?.id;

  const download = async () => {
    const snap = await api("/api/admin/snapshot", { role: "admin" });
    const files = [["haos-snapshot.json", snap], ["haos-manifest.json", r.manifest], ["haos-policy.json", policies.data!.find((p) => p.id === r.policy_id)?.body]];
    for (const [name, body] of files) {
      const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 1)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url; a.download = name as string; a.click();
      URL.revokeObjectURL(url);
    }
  };

  return (
    <>
      <PageHead title="Allocation run" sub="Freeze a policy and commit the seed before applications close, then run the allocation once." />

      {!r && (
        <div className="panel stack">
          <h2>Freeze a policy</h2>
          <p>Freezing publishes the policy hash and a commitment to a secret seed. Applications and discretion cases close at this point and the policy cannot change.</p>
          <label className="field" style={{ maxWidth: 420 }}>Policy
            <select value={pid} onChange={(e) => setPolicyId(Number(e.target.value))}>
              {policies.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <div><button className="primary" disabled={!!busy} onClick={() => run("commit", () => api("/api/admin/runs/commit", { role: "admin", body: { policy_id: pid } }), () => "Policy frozen and seed committed").then(reloadAll)}>Freeze policy and commit seed</button></div>
        </div>
      )}

      {r?.status === "committed" && (
        <div className="panel stack">
          <h2>{r.policy_name} is frozen</h2>
          <Hash label="Policy hash" value={r.policy_hash} />
          <Hash label="Seed commitment, published" value={r.seed_commitment} />
          <p className="small muted">Committed {when(r.committed_at)}. Running the allocation reveals the seed and mixes it with the hash of the final applicant list.</p>
          <div><button className="primary" disabled={!!busy} onClick={() => run("exec", () => api(`/api/admin/runs/${r.id}/execute`, { role: "admin", body: {} }), (x: any) => `Allocated ${int(x.manifest.allocated)} beds. Offers are out.`).then(reloadAll)}>{busy === "exec" ? "Running…" : "Run the allocation"}</button></div>
        </div>
      )}

      {r?.status === "executed" && (
        <>
          <div className="panel stack">
            <div className="spread">
              <h2>{r.policy_name}: {int(r.manifest.allocated)} beds allocated</h2>
              {!DEMO && <button onClick={download}>Download auditor files</button>}
            </div>
            <dl className="kv">
              <dt>Applicants</dt><dd>{int(r.manifest.applicants)}</dd>
              <dt>Eligible</dt><dd>{int(r.manifest.eligible)}</dd>
              <dt>Executed</dt><dd>{when(r.executed_at)}</dd>
              <dt>Engine</dt><dd>{r.manifest.engine_version}</dd>
            </dl>
            <div className="grid g2">
              <Hash label="Policy hash" value={r.manifest.policy_hash} />
              <Hash label="Input snapshot hash" value={r.manifest.input_hash} />
              <Hash label="Seed commitment" value={r.manifest.seed_commitment} />
              <Hash label="Revealed seed" value={r.manifest.revealed_seed} />
              <Hash label="Final seed (tickets derive from this)" value={r.manifest.final_seed} />
              <Hash label="Outcome hash" value={r.manifest.outcome_hash} />
            </div>
            <p className="small muted">The auditor files are pseudonymous but detailed enough to reidentify students in small departments, so they go to an independent auditor and stay off the public page. Run <span className="mono">python -m haos.cli verify haos-manifest.json haos-snapshot.json --policy haos-policy.json</span> to recompute the run.</p>
          </div>

          <div className="panel section">
            <h2>Cohorts</h2>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Cohort</th><th className="r">Applicants</th><th className="r">Beds</th><th className="r">Guaranteed</th><th className="r">Lottery entrants</th><th className="r">Lottery winners</th><th className="r">From spillover</th><th className="r">Guaranteed cutoff</th></tr></thead>
                <tbody>
                  {r.report.cohorts.map((c: any) => (
                    <tr key={c.cohort}>
                      <td>{cohortLabel(c.cohort)}</td>
                      <td className="r">{int(c.applicants)}</td>
                      <td className="r">{int(c.capacity)}</td>
                      <td className="r">{int(c.guaranteed)}</td>
                      <td className="r">{int(c.lottery_entrants)}</td>
                      <td className="r">{int(c.lottery_winners)}</td>
                      <td className="r">{int(c.spillover_in)}</td>
                      <td className="r">{c.guaranteed_cutoff?.toFixed(3) ?? "none"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel section">
            <h2>Reserved pools</h2>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Segment</th><th>Pool</th><th className="r">Beds</th><th className="r">Verified members</th><th className="r">Allocated</th></tr></thead>
                <tbody>
                  {Object.entries(r.report.pools).flatMap(([seg, pools]: any) => Object.entries(pools).map(([id, p]: any) => (
                    <tr key={seg + id}><td>{seg === "F/main" ? "Women, Akoka" : seg === "M/main" ? "Men, Akoka" : seg === "F/cmul" ? "Women, Idi Araba" : "Men, Idi Araba"}</td><td>{id}</td><td className="r">{p.capacity}</td><td className="r">{p.members}</td><td className="r">{p.allocated}</td></tr>
                  )))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <div className="panel section stack">
        <h2>Discretion cases</h2>
        <p className="small muted">Each case records a category, reason and approver. The discretion pool share in the frozen policy caps how many receive beds; counts by category appear on the public record.</p>
        {disc.data?.items?.length ? (
          <div className="table-wrap"><table>
            <thead><tr><th>Student</th><th>Category</th><th>Reason</th><th>Approver</th></tr></thead>
            <tbody>{disc.data.items.map((d: any) => <tr key={d.id}><td>{d.name}<br /><span className="small muted">{d.matric}</span></td><td>{d.category}</td><td>{d.reason}</td><td>{d.approver}</td></tr>)}</tbody>
          </table></div>
        ) : <p className="muted">No discretion cases this session.</p>}
        {!r && (
          <form className="grid g2" onSubmit={(e) => { e.preventDefault(); run("disc", () => api("/api/admin/discretion", { role: "admin", body: form }), () => { setForm({ ...form, matric: "", reason: "" }); disc.reload(); return "Discretion case added"; }); }}>
            <label className="field">Matric number<input required value={form.matric} onChange={(e) => setForm({ ...form, matric: e.target.value })} /></label>
            <label className="field">Category
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="bereavement">Bereavement</option><option value="safety">Safety</option><option value="caring">Caring responsibility</option><option value="other">Other</option>
              </select>
            </label>
            <label className="field">Reason<input required minLength={10} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
            <label className="field">Approver<input required minLength={3} value={form.approver} onChange={(e) => setForm({ ...form, approver: e.target.value })} /></label>
            <div><button type="submit" disabled={!!busy}>Add discretion case</button></div>
          </form>
        )}
      </div>
      {toastNode}
    </>
  );
}
