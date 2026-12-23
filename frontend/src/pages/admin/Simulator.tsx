import { useMemo, useState } from "react";
import { api, int, pct } from "../../api";
import { RateMatrix } from "../../components/RateMatrix";
import { ErrorNote, Loading, PageHead, useAction, useLoad } from "../../components/ui";

const DIMENSIONS: [string, string][] = [
  ["location", "Where students live"],
  ["finance", "Financial need"],
  ["cell", "Grid cell"],
  ["cohort", "Year group"],
  ["welfare", "Welfare"],
  ["rep", "Reps"],
  ["gender", "Gender"],
  ["faculty", "Faculty"],
];
const BANDS: [string, string][] = [["near", "Near Akoka"], ["middle", "Middle"], ["far", "Far"], ["outside", "Outside Lagos"]];
const LEVELS: [string, string][] = [["lower", "Lower"], ["some", "Some"], ["high", "High"]];

function GridEditor({ grid, onChange }: { grid: any; onChange: (band: string, level: string, v: number) => void }) {
  return (
    <div className="stack">
      <span>Entries in the draw <span className="small muted">(rows: where the student lives; columns: financial need)</span></span>
      <div className="table-wrap"><table>
        <thead><tr><th></th>{LEVELS.map(([k, l]) => <th key={k} className="r">{l}</th>)}</tr></thead>
        <tbody>{BANDS.map(([b, l]) => (
          <tr key={b}><td>{l}</td>{LEVELS.map(([k]) => (
            <td key={k} className="r">
              <input type="number" min={1} max={10} step={1} value={grid.entries[b][k]} aria-label={`${l}, ${k} need`}
                     style={{ width: 64, textAlign: "right" }}
                     onChange={(e) => onChange(b, k, Math.max(1, Math.min(10, Math.round(Number(e.target.value) || 1))))} />
            </td>
          ))}</tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}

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
  const [dim, setDim] = useState("location");
  const { busy, run, toastNode } = useAction();

  const selected = chosen ?? (policies ? policies.slice(0, 3).map((p) => p.id) : []);
  const balanced = policies?.find((p) => p.name === "HAOS v3") ?? policies?.[0];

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
            {!draft && <button onClick={() => { setDraft(blankDraft(balanced.body)); setUseDraft(true); }}>Start from HAOS v3</button>}
          </div>
          {!draft && <p className="muted">Change the threshold, the need grid and the shares, include the draft in a comparison, and save it if the committee wants to keep it.</p>}
          {draft && (
            <>
              <label className="field">Name<input value={draft.name} onChange={(e) => set("name", e.target.value)} /></label>
              <label className="check"><input type="checkbox" checked={draft.gates.min_cgpa != null} onChange={(e) => set("gates.min_cgpa", e.target.checked ? 3.0 : null)} /> Academic threshold for returning students</label>
              {draft.gates.min_cgpa != null && <Slider label="Minimum CGPA" value={draft.gates.min_cgpa} min={1.5} max={4.0} step={0.1} onChange={(v) => set("gates.min_cgpa", Math.round(v * 10) / 10)} hint="New entrants count as meeting it." />}
              <GridEditor grid={draft.grid} onChange={(b, k, v) => set(`grid.entries.${b}.${k}`, v)} />
              <Slider label="Extra entries for a confirmed welfare case" value={draft.grid.welfare_extra_entries} min={0} max={3} step={1} onChange={(v) => set("grid.welfare_extra_entries", v)} hint="A welfare case also counts as high need." />
              <Slider label="Reps pool, share of beds" value={draft.reps.share_of_beds} min={0} max={0.05} step={0.005} onChange={(v) => set("reps.share_of_beds", v)} />
              <Slider label="New entrants share, drawn first" value={draft.cohorts.shares.new ?? 0} min={0} max={0.4} step={0.05} onChange={(v) => set("cohorts.shares.new", v)} hint="0 means new entrants compete in the general draw only." />
              <Slider label="Final year share, drawn first" value={draft.cohorts.shares.final ?? 0} min={0} max={0.4} step={0.05} onChange={(v) => set("cohorts.shares.final", v)} />
              <Slider label="Squatter places, share of bed capacity" value={draft.squatters.share_of_beds} min={0} max={1} step={0.05} onChange={(v) => set("squatters.share_of_beds", v)} hint="4 squatters in a room of 8 is 0.5." />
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
        <span className="small muted">Each policy runs three times: once as set, once with a different seed, and once with one in ten students who are not high need overstating their finances.</span>
      </div>

      {results && (
        <>
          <div className="panel section">
            <h2>Summary</h2>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Policy</th><th className="r">Beds</th><th className="r">Squatter places</th><th className="r">Not eligible</th><th className="r">Reps pool</th><th className="r">First choice hall</th><th className="r">Change with a new seed</th><th className="r">Beds moved by false finance claims</th><th className="r">Gain for false claimers</th></tr></thead>
                <tbody>
                  {results.map((r) => {
                    const s = r.summary;
                    return (
                      <tr key={r.policy.name}>
                        <td><b>{r.policy.name}</b></td>
                        <td className="r">{int(s.allocated)}</td>
                        <td className="r">{int(s.squatters)}</td>
                        <td className="r">{int(s.ineligible)}</td>
                        <td className="r">{int(s.routes.reps_pool ?? 0)}</td>
                        <td className="r">{pct(s.first_choice_share)}</td>
                        <td className="r">{pct(s.seed_sensitivity)}</td>
                        <td className="r">{pct(s.misreport_sensitivity, 1)}</td>
                        <td className="r">{s.misreport_gain == null ? "none" : `${s.misreport_gain >= 0 ? "+" : ""}${(s.misreport_gain * 100).toFixed(1)} pts`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="small muted" style={{ marginTop: 12 }}>
              Change with a new seed shows how much of the result is chance. The last two columns test gaming: one in ten students
              who are not high need claim one financial level higher. Beds moved is the share of winners who change; gain is how much
              better the false claimers do. A policy that rewards need more strongly also rewards false claims more, which is why
              financial signals need checks against records.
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
            <p className="small muted">Share of all applicants in each group who receive a bed, including those below the academic threshold. Hover a bar for counts and squatter places.</p>
            <RateMatrix columns={columns} rows={rows} />
          </div>
        </>
      )}
      {toastNode}
    </>
  );
}
