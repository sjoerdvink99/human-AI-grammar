// Shows r6 (results table) with r4 verdicts, r5 rationales, and r10 topics when available.
import { useMemo, useState } from "react";
import { withTopics } from "../shared/slices";
import type { ResultRow } from "../shared/types";
import type { ViewProps } from "./App";
import { VERDICT_COLORS } from "./colors";

export function ResultsTable({ rows, highlight }: { rows: ResultRow[]; highlight?: Set<string> }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <table className="grid results">
      <thead>
        <tr><th>input</th><th>config</th><th>topic</th><th>verdict</th><th>rationale</th><th>len</th><th>ms</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className={highlight?.has(r.id) ? "hl" : ""} onClick={() => setOpen(open === r.id ? null : r.id)}>
            <td className="clip">{r.input}{open === r.id && <div className="output"><b>Output:</b> {r.output || <i>(empty)</i>}</div>}</td>
            <td>{r.configName}</td>
            <td>{r.topic ?? <span className="muted">—</span>}</td>
            <td><span className="pill" style={{ background: VERDICT_COLORS[r.verdict] }}>{r.verdict}</span></td>
            <td className="clip">{r.rationale}</td>
            <td className="num">{r.outputLength}</td>
            <td className="num">{r.latencyMs}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ResultsView({ state }: ViewProps) {
  const rows = useMemo(() => withTopics(state.table, state.topics), [state.table, state.topics]);
  const [cfg, setCfg] = useState("all");
  if (!rows.length) return <div className="view empty">No results yet. Run an evaluation in Setup.</div>;
  const configs = [...new Set(rows.map((r) => r.configName))];
  const shown = cfg === "all" ? rows : rows.filter((r) => r.configName === cfg);
  return (
    <div className="view">
      <h2>Results table <small>r6 · {rows.length} rows</small></h2>
      <div className="row summary">
        {configs.map((c) => {
          const rs = rows.filter((r) => r.configName === c);
          return (
            <div key={c} className="stat">
              <div className="muted small">{c}</div>
              <div className="stacked">
                {(["pass", "partial", "fail"] as const).map((v) => {
                  const k = rs.filter((r) => r.verdict === v).length;
                  return k ? <div key={v} style={{ flex: k, background: VERDICT_COLORS[v] }} title={`${v}: ${k}`}>{k}</div> : null;
                })}
              </div>
            </div>
          );
        })}
        <select value={cfg} onChange={(e) => setCfg(e.target.value)}>
          <option value="all">all configurations</option>
          {configs.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      <p className="muted small">Click a row to see the full output.</p>
      <ResultsTable rows={shown} />
    </div>
  );
}
