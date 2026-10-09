// Process 3: r6 + r10 + r5 -> [tool_3 translate] -> r11 -> [human specify] r12 -> [tool_3 translate] -> r13
//            -> [human select] r14 -> [tool_3 translate] -> r15
// Process 4: r13 + r6 -> [human select] r16 -> [tool_3 compose] -> r17*
// Process 7: r13 -> [human specify] r28 -> [tool_3 execute] -> r29*
import { useMemo, useState } from "react";
import { composeCandidateSlices_tool3, withTopics } from "../shared/slices";
import { GROUP_FIELDS, VERDICTS, type ChartSelection, type GroupField, type MetricSpec, type NumericField, type SliceSpec } from "../shared/types";
import { api } from "./api";
import type { ViewProps } from "./App";
import { BarChart } from "./BarChart";
import { colorFor } from "./colors";
import { ResultsTable } from "./ResultsView";
import { inBrush, ScatterChart, type Brush } from "./ScatterChart";

const GROUP_LABEL: Record<GroupField, string> = { verdict: "Verdict", topic: "Topic", configName: "Configuration" };

export function ExploreView({ state, refresh, onCandidates, candidateCount, goToSlices }: ViewProps & {
  onCandidates: (c: SliceSpec[]) => void;
  candidateCount: number;
  goToSlices: () => void;
}) {
  const rows = useMemo(() => withTopics(state.table, state.topics), [state.table, state.topics]);
  // r12: group-by encoding (null until the human specifies one → chart is r11 with default encoding)
  const [groupBy_r12, setGroupBy] = useState<GroupField | null>(null);
  const groupBy: GroupField = groupBy_r12 ?? "verdict";
  const xField: NumericField = "outputLength";
  const yField: NumericField = "latencyMs";
  // r14: brush region
  const [brush_r14, setBrush] = useState<Brush | null>(null);
  // r16: legend selection (group); brush selection is derived from r14
  const [activeGroup, setActiveGroup] = useState<string | null>(null);
  const [flash, setFlash] = useState("");

  if (!rows.length) return <div className="view empty">No results yet. Run an evaluation in Setup.</div>;

  const domain = groupBy === "verdict" ? [...VERDICTS] : [...new Set(rows.map((r) => String(r[groupBy] ?? "—")))].sort();
  const brushed = brush_r14 ? rows.filter((r) => inBrush(r, brush_r14, xField, yField)) : [];

  const compose = (sel_r16: ChartSelection) => {
    const cands_r17 = composeCandidateSlices_tool3(sel_r16, rows);
    onCandidates(cands_r17);
    setFlash(`${cands_r17.length} candidate slices added — review them in Slices.`);
  };

  return (
    <div className="view">
      <div className="row">
        <h2>Explore <small>{groupBy_r12 ? "r13" : "r11"} · {rows.length} outputs</small></h2>
        <div className="seg" role="group" aria-label="Colour by">
          Colour by <small className="muted">r12</small>
          {GROUP_FIELDS.map((f) => (
            <button key={f} className={groupBy === f ? "active" : ""} disabled={f === "topic" && !state.topics}
              title={f === "topic" && !state.topics ? "Discover topics first" : ""}
              onClick={() => { setGroupBy(f); setActiveGroup(null); }}>
              {GROUP_LABEL[f]}
            </button>
          ))}
        </div>
      </div>
      <div className="explore">
        <div>
          <ScatterChart rows={rows} xField={xField} yField={yField} groupBy={groupBy} domain={domain} brush={brush_r14} onBrush={setBrush} activeGroup={activeGroup} />
          <div className="legend">
            {domain.map((d) => (
              <button key={d} className={activeGroup === d ? "active" : ""} onClick={() => setActiveGroup(activeGroup === d ? null : d)}>
                <span className="dot" style={{ background: colorFor(groupBy, d, domain) }} /> {d}{" "}
                <span className="muted">({rows.filter((r) => String(r[groupBy] ?? "—") === d).length})</span>
              </button>
            ))}
          </div>
          <p className="muted small">Drag on the chart to brush a region (r14). Click a legend entry to select a group (r16). Hover points for rationales (r5).</p>
          {activeGroup && (
            <div className="selbar">
              Selected group <b>{GROUP_LABEL[groupBy]} = {activeGroup}</b>
              <button onClick={() => compose({ kind: "group", groupField: groupBy, groupValue: activeGroup })}>Make slices from selection</button>
            </div>
          )}
          {flash && (
            <div className="flash">
              {flash} <button className="ghost" onClick={goToSlices}>Open Slices ({candidateCount})</button>
            </div>
          )}
          <MetricForm groupBy={groupBy} activeGroup={activeGroup} yField={yField} refresh={refresh} metricCount={state.metrics.length} />
        </div>
        <div>
          <h3>Brushed region <small className="muted">r15</small></h3>
          {!brush_r14 && <div className="empty small">Drag a rectangle on the chart to inspect a region.</div>}
          {brush_r14 && (
            <>
              <div className="muted small">
                {xField} {Math.round(brush_r14.xRange[0])}–{Math.round(brush_r14.xRange[1])}, {yField} {Math.round(brush_r14.yRange[0])}–{Math.round(brush_r14.yRange[1])} ·{" "}
                {brushed.length} outputs
              </div>
              <BarChart
                width={380}
                bars={domain.map((d) => ({
                  category: d,
                  series: "count",
                  value: brushed.filter((r) => String(r[groupBy] ?? "—") === d).length,
                  color: colorFor(groupBy, d, domain),
                }))}
              />
              <button disabled={!brushed.length}
                onClick={() => compose({ kind: "brush", groupField: groupBy, xField, yField, xRange: brush_r14.xRange, yRange: brush_r14.yRange, rowIds: brushed.map((r) => r.id) })}>
                Make slices from brush
              </button>
              <div className="scroll">
                <ResultsTable rows={brushed} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Process 7 [human specify]: define a metric (r28) from the current chart view (r13). */
function MetricForm({ groupBy, activeGroup, yField, refresh, metricCount }: {
  groupBy: GroupField; activeGroup: string | null; yField: NumericField; refresh: () => Promise<void>; metricCount: number;
}) {
  const prefill = (): MetricSpec =>
    groupBy === "verdict"
      ? { id: "", name: `${activeGroup ?? "pass"} rate`, field: "verdict", aggregate: "rate", target: activeGroup ?? "pass",
          threshold: activeGroup && activeGroup !== "pass" ? 0.2 : 0.8, direction: activeGroup && activeGroup !== "pass" ? "lte" : "gte" }
      : { id: "", name: `mean ${yField}`, field: yField, aggregate: "mean", threshold: 5000, direction: "lte" };
  const [open, setOpen] = useState(false);
  const [m, setM] = useState<MetricSpec>(prefill);
  const [err, setErr] = useState("");
  const save = async () => {
    setErr("");
    try {
      await api("/metrics", "POST", m);
      await refresh();
      setOpen(false);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  if (!open)
    return (
      <button className="ghost" onClick={() => { setM(prefill()); setOpen(true); }}>
        + Define metric from this view <span className="muted">({metricCount} defined)</span>
      </button>
    );
  return (
    <div className="card metricform">
      <h3>New metric <small className="muted">r28</small></h3>
      <div className="row">
        <input value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} placeholder="name" />
        <select value={m.aggregate} onChange={(e) => {
          const agg = e.target.value as MetricSpec["aggregate"];
          setM(agg === "rate" ? { ...m, aggregate: agg, field: "verdict", target: "pass", threshold: 0.8, direction: "gte" } : { ...m, aggregate: agg, field: yField, target: undefined, threshold: 5000, direction: "lte" });
        }}>
          <option value="rate">rate of verdict</option>
          <option value="mean">mean of field</option>
        </select>
        {m.aggregate === "rate" ? (
          <select value={m.target} onChange={(e) => setM({ ...m, target: e.target.value })}>
            {VERDICTS.map((v) => <option key={v}>{v}</option>)}
          </select>
        ) : (
          <select value={m.field} onChange={(e) => setM({ ...m, field: e.target.value as NumericField })}>
            <option value="latencyMs">latencyMs</option>
            <option value="outputLength">outputLength</option>
          </select>
        )}
      </div>
      <div className="row">
        should be
        <select value={m.direction} onChange={(e) => setM({ ...m, direction: e.target.value as "gte" | "lte" })}>
          <option value="gte">≥</option>
          <option value="lte">≤</option>
        </select>
        <input type="number" step="any" className="narrow" value={m.threshold} onChange={(e) => setM({ ...m, threshold: Number(e.target.value) })} />
        <button onClick={save}>Save metric</button>
        <button className="ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {err && <div className="error">{err}</div>}
    </div>
  );
}
