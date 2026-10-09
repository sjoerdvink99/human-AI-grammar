// Process 8: r27 + r29 + r6 + r18 -> [tool_3 extract] -> r30 -> [tool_3 translate] -> r31*
// Process 9: r27 + r29 + r6 + r18 -> [tool_3 evaluate] -> r32* -> [tool_3 translate] -> r33*
import { useMemo, useState } from "react";
import { evaluateThresholds_tool3, extractMetricTable_tool3 } from "../shared/metrics";
import { withTopics } from "../shared/slices";
import type { MetricRow, SavedMetric } from "../shared/types";
import { api } from "./api";
import type { ViewProps } from "./App";
import { BarChart } from "./BarChart";
import { colorFor } from "./colors";

const fmt = (m: SavedMetric) => (v: number) => (m.aggregate === "rate" ? `${Math.round(v * 100)}%` : `${Math.round(v)}`);

export function ReportView({ state, refresh }: ViewProps) {
  const [includeGroups, setIncludeGroups] = useState(true);
  const table = useMemo(() => withTopics(state.table, state.topics), [state.table, state.topics]);
  const groups = includeGroups ? state.insights?.groups ?? [] : [];
  const metricTable_r30 = useMemo(() => extractMetricTable_tool3(state.slices, state.metrics, table, groups), [state.slices, state.metrics, table, groups]);
  const failures_r32 = useMemo(() => evaluateThresholds_tool3(state.slices, state.metrics, table, groups), [state.slices, state.metrics, table, groups]);
  const configs = [...new Set(table.map((r) => r.configName))].sort();
  const units = [...new Map(metricTable_r30.map((r) => [r.sliceId, r])).values()];

  if (!state.metrics.length || (!state.slices.length && !groups.length))
    return (
      <div className="view empty">
        The report needs at least one metric (define one in Explore → “Define metric from this view”) and at least one saved slice (Slices) or
        insight groups (Insights). Currently: {state.metrics.length} metrics, {state.slices.length} slices, {state.insights?.groups.length ?? 0} groups.
      </div>
    );

  const cell = (unitId: string, cfg: string, metricId: string): MetricRow | undefined =>
    metricTable_r30.find((r) => r.sliceId === unitId && r.configName === cfg && r.metricId === metricId);
  const failing = (r?: MetricRow) => !!r && failures_r32.some((f) => f.sliceId === r.sliceId && f.configName === r.configName && f.metricId === r.metricId);

  return (
    <div className="view">
      <div className="row">
        <h2>Report</h2>
        <label className="small"><input type="checkbox" checked={includeGroups} onChange={(e) => setIncludeGroups(e.target.checked)} /> include insight groups (r18)</label>
      </div>

      <section>
        <h3>Threshold failures <small className="muted">r32 → r33 · {failures_r32.length}</small></h3>
        {!failures_r32.length && <div className="ok">All slices meet every metric threshold.</div>}
        <div className="cards">
          {failures_r32.map((f, i) => {
            const m = state.metrics.find((x) => x.id === f.metricId)!;
            return (
              <div className="card failure" key={i}>
                <div><b>{f.sliceName}</b> <span className="tag">{f.sliceKind}</span></div>
                <div className="small">{f.metricName} for <b>{f.configName}</b> is {fmt(m)(f.value!)} (should be {f.direction === "gte" ? "≥" : "≤"} {fmt(m)(f.threshold)}), n={f.n}</div>
                <BarChart width={360} threshold={f.threshold} format={fmt(m)} max={m.aggregate === "rate" ? 1 : undefined}
                  bars={configs.map((c) => {
                    const r = cell(f.sliceId, c, f.metricId);
                    return { category: c, series: f.metricName, value: r?.value ?? null, color: colorFor("configName", c, configs), highlight: c === f.configName };
                  })} />
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <h3>Metric charts <small className="muted">r31</small></h3>
        <div className="cards">
          {state.metrics.map((m) => (
            <div className="card" key={m.id}>
              <div className="row">
                <b>{m.name}</b>
                <span className="muted small">{m.aggregate === "rate" ? `share verdict=${m.target}` : `mean ${m.field}`} {m.direction === "gte" ? "≥" : "≤"} {fmt(m)(m.threshold)}</span>
                <button className="ghost" onClick={async () => { await api(`/metrics/${m.id}`, "DELETE"); await refresh(); }}>delete</button>
              </div>
              <BarChart threshold={m.threshold} format={fmt(m)} max={m.aggregate === "rate" ? 1 : undefined}
                bars={units.flatMap((u) => configs.map((c) => {
                  const r = cell(u.sliceId, c, m.id);
                  return { category: u.sliceKind === "group" ? `${u.sliceName} (group)` : u.sliceName, series: c, value: r?.value ?? null, color: colorFor("configName", c, configs), highlight: failing(r), label: `n=${r?.n ?? 0}` };
                }))} />
            </div>
          ))}
        </div>
        <div className="legend">{configs.map((c) => <span key={c}><span className="dot" style={{ background: colorFor("configName", c, configs) }} /> {c}</span>)}</div>
      </section>

      <section>
        <h3>Metric table <small className="muted">r30</small></h3>
        <table className="grid">
          <thead>
            <tr><th>slice</th>{state.metrics.flatMap((m) => configs.map((c) => <th key={m.id + c}>{m.name}<br /><span className="muted">{c}</span></th>))}</tr>
          </thead>
          <tbody>
            {units.map((u) => (
              <tr key={u.sliceId}>
                <td>{u.sliceName} <span className="tag">{u.sliceKind}</span></td>
                {state.metrics.flatMap((m) => configs.map((c) => {
                  const r = cell(u.sliceId, c, m.id);
                  return <td key={m.id + c} className={`num ${failing(r) ? "bad" : ""}`}>{r?.value === null || !r ? "—" : fmt(m)(r.value)} <span className="muted small">n={r?.n ?? 0}</span></td>;
                }))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
