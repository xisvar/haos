import { useState } from "react";
import { int, pct } from "../api";

const TRAVEL_ORDER = ["Under 30", "30 to 60", "60 to 90", "90 to 120", "Over 120", "Outside Lagos"];

export type Rate = { group: string; applicants: number; allocated: number; squatters?: number; rate: number };

/**
 * Allocation rate per group (rows) under each policy (columns).
 * Columns carry identity through their headers, so every bar uses one
 * hue; the number beside each bar keeps the value readable without colour.
 */
export function RateMatrix({ columns, rows }: { columns: string[]; rows: Record<string, Rate[]> }) {
  // Travel time groups read best nearest first; anything else keeps the order it came in.
  const rank = (g: string) => { const i = TRAVEL_ORDER.findIndex((t) => g.startsWith(t)); return i < 0 ? 99 : i; };
  const groups = Array.from(new Set(Object.values(rows).flatMap((r) => r.map((x) => x.group)))).sort((a, b) => rank(a) - rank(b));
  const max = Math.max(0.01, ...Object.values(rows).flatMap((r) => r.map((x) => x.rate)));
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  return (
    <div className="table-wrap">
      <table className="matrix">
        <thead>
          <tr>
            <th scope="col">Group</th>
            {columns.map((c) => <th key={c} scope="col">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g}>
              <th scope="row" style={{ fontWeight: 400, color: "var(--ink)" }}>{g}</th>
              {columns.map((c) => {
                const cell = rows[c]?.find((x) => x.group === g);
                if (!cell) return <td key={c} className="cell muted">n/a</td>;
                const text = `${c}: ${int(cell.allocated)} of ${int(cell.applicants)} applicants given a bed (${pct(cell.rate, 1)})${cell.squatters ? `, ${int(cell.squatters)} more given a squatter place` : ""}`;
                return (
                  <td key={c} className="cell"
                      onMouseMove={(e) => setTip({ x: e.clientX + 14, y: e.clientY + 14, text })}
                      onMouseLeave={() => setTip(null)}
                      aria-label={text}>
                    <div className="rate">
                      <div className="track"><div className="fill" style={{ width: `${(cell.rate / max) * 100}%` }} /></div>
                      <span className="pct">{pct(cell.rate)}</span>
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {tip && <div className="tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
    </div>
  );
}
