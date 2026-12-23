import { useState } from "react";
import { DEMO, api, int, when } from "../../api";
import { ErrorNote, Hash, Loading, PageHead, useAction, useLoad } from "../../components/ui";

function segmentLabel(seg: string) {
  const [g, campus] = seg.split("/");
  return `${g === "F" ? "Women" : "Men"}, ${campus === "main" ? "Akoka" : "Idi Araba"}`;
}
const GROUPS: Record<string, string> = { new: "new entrants", final: "final year" };

export default function Allocation() {
  const overview = useLoad(() => api("/api/admin/overview", { role: "admin" }));
  const policies = useLoad<any[]>(() => api("/api/admin/policies", { role: "admin" }));
  const [policyId, setPolicyId] = useState<number | null>(null);
  const { busy, run, toastNode } = useAction();
  const reloadAll = () => { overview.reload(); policies.reload(); };

  if (overview.error) return <ErrorNote error={overview.error} />;
  if (!overview.data || !policies.data) return <Loading />;
  const r = overview.data.run;
  const pid = policyId ?? policies.data.find((p) => p.name === "HAOS v3")?.id ?? policies.data[0]?.id;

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
          <p>Freezing publishes the policy hash and a commitment to a secret seed. Applications close at this point and the policy cannot change.</p>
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
          <div><button className="primary" disabled={!!busy} onClick={() => run("exec", () => api(`/api/admin/runs/${r.id}/execute`, { role: "admin", body: {} }), (x: any) => `Allocated ${int(x.manifest.allocated)} beds and ${int(x.manifest.squatters)} squatter places. Offers are out.`).then(reloadAll)}>{busy === "exec" ? "Running…" : "Run the allocation"}</button></div>
        </div>
      )}

      {r?.status === "executed" && (
        <>
          <div className="panel stack">
            <div className="spread">
              <h2>{r.policy_name}: {int(r.manifest.allocated)} beds and {int(r.manifest.squatters ?? 0)} squatter places</h2>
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
              <Hash label="Final seed (tickets and draw keys derive from this)" value={r.manifest.final_seed} />
              <Hash label="Outcome hash" value={r.manifest.outcome_hash} />
            </div>
            <p className="small muted">The auditor files are pseudonymous but detailed enough to reidentify students in small departments, so they go to an independent auditor and stay off the public page. Run <span className="mono">python -m haos.cli verify haos-manifest.json haos-snapshot.json --policy haos-policy.json</span> to recompute the run.</p>
          </div>

          <div className="panel section">
            <h2>By gender and campus</h2>
            <p className="small muted">Each segment has one weighted draw. The reps pool and any year group shares are filled first down that order, then the general beds, then squatter places. Average entries show how much the need grid spreads the field: a student needs more than the average to beat ballot odds.</p>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Segment</th><th className="r">Beds</th><th className="r">Eligible</th><th className="r">Average entries</th><th className="r">Reps pool</th><th className="r">Year group shares</th><th className="r">General draw</th><th className="r">Squatter places</th><th className="r">Waiting list</th></tr></thead>
                <tbody>
                  {r.report.segments.map((c: any) => (
                    <tr key={c.segment}>
                      <td>{segmentLabel(c.segment)}</td>
                      <td className="r">{int(c.beds)}</td>
                      <td className="r">{int(c.eligible)}</td>
                      <td className="r">{c.average_entries?.toFixed(2) ?? "none"}</td>
                      <td className="r">{int(c.reps_allocated)} of {int(c.reps_capacity)}<br /><span className="small muted">{int(c.reps_members)} reps</span></td>
                      <td className="r">{Object.keys(c.cohort_shares).length ? Object.entries(c.cohort_shares).map(([g, v]: any) => <div key={g}>{int(v.allocated)} {GROUPS[g]}</div>) : "none"}</td>
                      <td className="r">{int(c.draw_allocated)}</td>
                      <td className="r">{int(c.squatters)} of {int(c.squatter_capacity)}</td>
                      <td className="r">{int(c.waitlisted)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {toastNode}
    </>
  );
}
