// Process 6: (r17)* + (r24)* -> [human select] -> r25 -> [human modify] -> r26 -> [tool_3 execute] -> r27*
import { useMemo, useState } from "react";
import { applySlice, describeFilter, withTopics } from "../shared/slices";
import type { SliceFilter, SliceSpec } from "../shared/types";
import { api } from "./api";
import type { ViewProps } from "./App";
import { ResultsTable } from "./ResultsView";

const FIELDS: SliceFilter["field"][] = ["verdict", "topic", "configName", "exampleId", "latencyMs", "outputLength", "id"];
const OPS: SliceFilter["op"][] = ["eq", "neq", "gte", "lte", "in"];

export function SlicesView({ state, refresh, chartCandidates, clearChartCandidates }: ViewProps & {
  chartCandidates: SliceSpec[];
  clearChartCandidates: () => void;
}) {
  const rows = useMemo(() => withTopics(state.table, state.topics), [state.table, state.topics]);
  const candidates = [...chartCandidates, ...(state.insights?.suggestions ?? [])];
  // r25 → r26: the selected candidate being edited
  const [draft_r26, setDraft] = useState<SliceSpec | null>(null);
  const [err, setErr] = useState("");
  const [viewSlice, setViewSlice] = useState<string | null>(null);

  const preview = draft_r26 ? applySlice(rows, draft_r26.filters) : [];
  const execute = async () => {
    if (!draft_r26) return;
    setErr("");
    try {
      await api("/slices", "POST", draft_r26);
      await refresh();
      setDraft(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const setFilter = (i: number, f: SliceFilter) => draft_r26 && setDraft({ ...draft_r26, filters: draft_r26.filters.map((x, j) => (j === i ? f : x)) });

  return (
    <div className="view slices">
      <div className="col">
        <div className="row">
          <h2>Candidate slices <small>r17 + r24</small></h2>
          {chartCandidates.length > 0 && <button className="ghost" onClick={clearChartCandidates}>Clear chart candidates</button>}
        </div>
        {!candidates.length && <div className="empty small">Make slices from a chart selection in Explore, or run Insights for suggestions.</div>}
        {candidates.map((c) => (
          <div key={c.id} className={`card cand ${draft_r26?.id === c.id ? "active" : ""}`} onClick={() => setDraft(structuredClone(c))}>
            <div className="row">
              <span className={`tag ${c.source}`}>{c.source === "chart" ? "from chart" : "suggested"}</span>
              {c.category && <span className="tag cat">{c.category}</span>}
              <b>{c.name}</b>
              <span className="muted small">{applySlice(rows, c.filters).length} rows</span>
            </div>
            <div className="muted small">{c.filters.map(describeFilter).join("  ∧  ")}</div>
            {c.note && <div className="small">{c.note}</div>}
          </div>
        ))}
        <button className="ghost" onClick={() => setDraft({ id: "new", name: "new slice", filters: [{ field: "verdict", op: "eq", value: "fail" }], source: "chart" })}>
          + blank slice
        </button>
      </div>

      <div className="col">
        <h2>Edit &amp; save <small>r25 → r26</small></h2>
        {!draft_r26 && <div className="empty small">Select a candidate to edit it.</div>}
        {draft_r26 && (
          <div className="card">
            <input className="wide" value={draft_r26.name} onChange={(e) => setDraft({ ...draft_r26, name: e.target.value })} />
            {draft_r26.filters.map((f, i) => (
              <div className="row" key={i}>
                <select value={f.field} onChange={(e) => setFilter(i, { ...f, field: e.target.value as SliceFilter["field"] })}>
                  {FIELDS.map((x) => <option key={x}>{x}</option>)}
                </select>
                <select value={f.op} onChange={(e) => {
                  const op = e.target.value as SliceFilter["op"];
                  setFilter(i, { ...f, op, value: op === "in" ? (Array.isArray(f.value) ? f.value : [String(f.value)]) : Array.isArray(f.value) ? f.value[0] ?? "" : f.value });
                }}>
                  {OPS.map((x) => <option key={x}>{x}</option>)}
                </select>
                {f.op === "in" ? (
                  <input value={(f.value as string[]).join(", ")} onChange={(e) => setFilter(i, { ...f, value: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
                ) : (
                  <input
                    list={`vals-${f.field}`}
                    value={String(f.value)}
                    onChange={(e) => setFilter(i, { ...f, value: f.op === "gte" || f.op === "lte" ? Number(e.target.value) : e.target.value })}
                  />
                )}
                <datalist id={`vals-${f.field}`}>
                  {[...new Set(rows.map((r) => String((r as unknown as Record<string, unknown>)[f.field] ?? "")))].slice(0, 50).map((v) => <option key={v} value={v} />)}
                </datalist>
                <button className="ghost" onClick={() => setDraft({ ...draft_r26, filters: draft_r26.filters.filter((_, j) => j !== i) })}>✕</button>
              </div>
            ))}
            <div className="row">
              <button className="ghost" onClick={() => setDraft({ ...draft_r26, filters: [...draft_r26.filters, { field: "configName", op: "eq", value: "" }] })}>+ filter</button>
              <span className="muted small">{preview.length} matching rows</span>
              <button onClick={execute}>Save slice</button>
            </div>
            {err && <div className="error">{err}</div>}
            <div className="scroll"><ResultsTable rows={preview} /></div>
          </div>
        )}

        <h2>Saved slices <small>r27</small></h2>
        {!state.slices.length && <div className="empty small">None yet.</div>}
        {state.slices.map((s) => (
          <div key={s.id} className="card">
            <div className="row">
              <b>{s.name}</b>
              {s.category && <span className="tag cat">{s.category}</span>}
              <span className="muted small">{s.rowIds.length} rows at save · {applySlice(rows, s.filters).length} now</span>
              <button className="ghost" onClick={() => setViewSlice(viewSlice === s.id ? null : s.id)}>{viewSlice === s.id ? "hide" : "rows"}</button>
              <button className="ghost" onClick={async () => { await api(`/slices/${s.id}`, "DELETE"); await refresh(); }}>delete</button>
            </div>
            <div className="muted small">{s.filters.map(describeFilter).join("  ∧  ")}</div>
            {viewSlice === s.id && <div className="scroll"><ResultsTable rows={applySlice(rows, s.filters)} /></div>}
          </div>
        ))}
      </div>
    </div>
  );
}
