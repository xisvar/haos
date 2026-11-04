import { useMemo, useState } from "react";
import { api, int, pct } from "../../api";
import { RateMatrix } from "../../components/RateMatrix";
import { ErrorNote, Loading, PageHead, useAction, useLoad } from "../../components/ui";

const DIMENSIONS: [string, string][] = [
  ["region", "Home region"],
  ["financial", "Financial need"],
  ["merit", "Merit quintile"],
  ["cohort", "Cohort"],
  ["gender", "Gender"],
  ["faculty", "Faculty"],
];

function blankDraft(base: any) {
  const b = JSON.parse(JSON.stringify(base));
  b.name = "My draft";
  b.description = "Draft from the simulator";
  return b;
}

function Slider({ label, value, min, max, step, onChange, hint }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; hint?: string }) {
  return (
    <label className="field">
      <span className="spread"><span>{label}</span><b className="num">{value}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ padding: 0 }} />
      {hint && <span className="small muted">{hint}</span>}
    </label>
  );
}

export default function Simulator() {
  const { data: policies, error, reload } = useLoad<any[]>(() => api("/api/admin/policies", { role: "admin" }));
  const [chosen, setChosen] = useState<number[] | null>(null);
  const [draft, setDraft] = useState<any | null>(null);
  const [useDraft, setUseDraft] = useState(false);
  const [results, setResults] = useState<any[] | null>(null);
  const [dim, setDim] = useState("region");
  const { busy, run, toastNode } = useAction();

  const selected = chosen ?? (policies ? policies.slice(0, 3).map((p) => p.id) : []);
  const balanced = policies?.find((p) => p.name === "HAOS balanced") ?? policies?.[0];

  const columns = useMemo(() => (results ?? []).map((r) => r.policy.name), [results]);
  const rows = useMemo(() => Object.fromEntries((results ?? []).map((r) => [r.policy.name, r.breakdowns[dim]])), [results, dim]);

  if (error) return <ErrorNote error={error} />;
  if (!policies) return <Loading />;

  const toggle = (id: number) => setChosen(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const set = (path: string, v: any) => {
    const d = JSON.parse(JSON.stringify(draft));
    const keys = path.split(".");
    let o = d;
    keys.slice(0, -1).forEach((k) => (o = o[k]));
    o[keys[keys.length - 1]] = v;
    setDraft(d);
  };
  const simulate = () =>
    run("sim", () => api("/api/admin/simulate", { role: "admin", body: { policy_ids: selected, drafts: useDraft && draft ? [draft] : [], sensitivity_seeds: 1 } }),
      (r: any) => { setResults(r.results); return `Compared ${r.results.length} policies on ${int(r.results[0].summary.applicants)} applicants`; });

  return (
    <>
      <PageHead title="Policy simulator" sub="Run several policies on the same applicants and see who ends up with a bed under each." />

      <div className="grid g2">
        <div className="panel stack">
          <h2>Saved policies</h2>
          <ul className="list-plain">
            {policies.map((p) => (
              <li key={p.id}>
                <label className="check">
                  <input type="checkbox" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} />
                  <span><b>{p.name}</b>{p.frozen && <span className="small muted"> (frozen)</span>}<br /><span className="small muted">{p.body.description}</span></span>
                </label>
              </li>
            ))}
          </ul>
        </div>

        <div className="panel stack">
          <div className="spread">
            <h2>Draft a policy</h2>
            {!draft && <button onClick={() => { setDraft(blankDraft(balanced.body)); setUseDraft(true); }}>Start from HAOS balanced</button>}
          </div>
          {!draft && <p className="muted">Change the weights, bands and pool sizes, include the draft in a comparison, and save it if the committee wants to keep it.</p>}
          {draft && (
            <>
              <label className="field">Name<input value={draft.name} onChange={(e) => set("name", e.target.value)} /></label>
              <Slider label="Merit weight" value={draft.weights.merit} min={0} max={1} step={0.05} onChange={(v) => { set("weights.merit", v); }} />
              <Slider label="Need weight" value={draft.weights.need} min={0} max={1} step={0.05} onChange={(v) => set("weights.need", v)} hint="Merit and need are percentiles inside the cohort, so these weights are their real influence." />
              <Slider label="Region share of need" value={draft.weights.need_region} min={0} max={1} step={0.05} onChange={(v) => set("weights.need_region", v)} />
              <Slider label="Financial share of need" value={draft.weights.need_financial} min={0} max={1} step={0.05} onChange={(v) => set("weights.need_financial", v)} />
              <Slider label="Guaranteed share of each cohort" value={draft.bands.guaranteed_share} min={0} max={1} step={0.05} onChange={(v) => set("bands.guaranteed_share", v)} hint="1 means strict ranking. 0 means everything goes to the lottery." />
              <Slider label="Lottery depth (times capacity)" value={draft.bands.lottery_depth ?? 4} min={1} max={4} step={0.1} onChange={(v) => set("bands.lottery_depth", v)} hint="How far down the priority list the lottery reaches." />
              {draft.pools.map((p: any, i: number) => (
                <Slider key={p.id} label={`Pool: ${p.label}`} value={p.share_of_beds} min={0} max={0.06} step={0.005} onChange={(v) => set(`pools.${i}.share_of_beds`, v)} />
              ))}
              <label className="check"><input type="checkbox" checked={useDraft} onChange={(e) => setUseDraft(e.target.checked)} /> Include this draft in the comparison</label>
              <div className="row">
                <button disabled={!!busy} onClick={() => run("save", () => api("/api/admin/policies", { role: "admin", body: draft }), () => { reload(); return `Saved ${draft.name}`; })}>Save as policy</button>
                <button onClick={() => { setDraft(null); setUseDraft(false); }}>Discard draft</button>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="row section">
        <button className="primary" disabled={!!busy || (selected.length + (useDraft && draft ? 1 : 0)) === 0} onClick={simulate}>
          {busy === "sim" ? "Running…" : `Compare ${selected.length + (useDraft && draft ? 1 : 0)} policies`}
        </button>
        <span className="small muted">Each policy runs three times: once as set, once with a different seed, once with small errors added to merit records.</span>
      </div>

      {results && (
        <>
          <div className="panel section">
            <h2>Summary</h2>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Policy</th><th className="r">Allocated</th><th className="r">By priority</th><th className="r">By lottery</th><th className="r">Pools</th><th className="r">First choice hall</th><th className="r">Change with a new seed</th><th className="r">Change from record errors</th></tr></thead>
                <tbody>
                  {results.map((r) => {
                    const s = r.summary;
                    return (
                      <tr key={r.policy.name}>
                        <td><b>{r.policy.name}</b></td>
                        <td className="r">{int(s.allocated)}</td>
                        <td className="r">{int(s.routes.guaranteed ?? 0)}</td>
                        <td className="r">{int((s.routes.lottery_won ?? 0) + (s.routes.spillover ?? 0))}</td>
                        <td className="r">{int(s.routes.pool ?? 0)}</td>
                        <td className="r">{pct(s.first_choice_share)}</td>
                        <td className="r">{pct(s.seed_sensitivity)}</td>
                        <td className="r">{pct(s.data_noise_sensitivity, 1)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="small muted" style={{ marginTop: 12 }}>
              Change with a new seed shows how much of the result is chance. Change from record errors shows how many outcomes flip
              when CGPA or admission aggregates carry small mistakes (about 0.1 CGPA or 1.5 aggregate points). A policy that scores
              near zero on the first and high on the second is letting data errors decide outcomes near the cutoff.
            </p>
          </div>

          <div className="panel section">
            <div className="spread">
              <h2>Allocation rate by group</h2>
              <div className="segmented" role="tablist">
                {DIMENSIONS.map(([k, l]) => (
                  <button key={k} role="tab" aria-selected={dim === k} className={dim === k ? "on" : ""} onClick={() => setDim(k)}>{l}</button>
                ))}
              </div>
            </div>
            <p className="small muted">Share of eligible applicants in each group who receive a bed. Hover a bar for counts.</p>
            <RateMatrix columns={columns} rows={rows} />
          </div>
        </>
      )}
      {toastNode}
    </>
  );
}
