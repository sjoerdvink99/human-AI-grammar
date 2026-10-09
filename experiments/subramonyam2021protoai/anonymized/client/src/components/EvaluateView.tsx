// Process 1: (r1* + r2) -> [human select] -> (r3 + r2) -> [human specify] -> (r3 + r2 + r4) -> [model evaluate] -> (r5)
import { useEffect, useRef, useState, type Dispatch } from "react";
import type { EvaluateJob, EvaluationSpec, EvaluatorTemplate, Table } from "../../../shared/types.ts";
import type { Action, AppState } from "../state.ts";
import { api } from "../api.ts";
import DataTable from "./DataTable.tsx";

function specFromTemplate(t: EvaluatorTemplate, dataset: Table, previous: EvaluationSpec | null): EvaluationSpec {
  // default target column: previously chosen ones, else the column with the longest text
  let target = previous?.targetColumns.filter((c) => dataset.columns.includes(c)) ?? [];
  if (!target.length) {
    const avgLen = (c: string) => dataset.rows.reduce((a, r) => a + (typeof r[c] === "string" ? (r[c] as string).length : 0), 0);
    target = [[...dataset.columns].sort((a, b) => avgLen(b) - avgLen(a))[0]];
  }
  return {
    templateId: t.id,
    targetColumns: target,
    criteria: t.criteria,
    outputType: t.outputType,
    labels: t.labels,
    scaleMin: t.scaleMin,
    scaleMax: t.scaleMax,
    outputColumn: t.outputColumn,
    includeRationale: previous?.includeRationale ?? true,
  };
}

export function TemplateGallery({ templates, selection, onSelect }: { templates: EvaluatorTemplate[]; selection: string | null; onSelect: (t: EvaluatorTemplate) => void }) {
  if (!templates.length) return <p className="muted">Loading templates…</p>;
  return (
    <div className="gallery">
      {templates.map((t) => (
        <button key={t.id} className={`template ${selection === t.id ? "selected" : ""}`} onClick={() => onSelect(t)}>
          <span className="cat">{t.category}</span>
          <strong>{t.name}</strong>
          <span className="desc">{t.description}</span>
          <span className="out">{t.outputType === "label" ? t.labels.join(" / ") || "your labels" : `score ${t.scaleMin}–${t.scaleMax}`}</span>
        </button>
      ))}
    </div>
  );
}

export function EvaluationSpecForm({ spec, columns, onChange }: { spec: EvaluationSpec; columns: string[]; onChange: (s: EvaluationSpec) => void }) {
  const set = (patch: Partial<EvaluationSpec>) => onChange({ ...spec, ...patch });
  const [labelText, setLabelText] = useState(spec.labels.join(", "));
  useEffect(() => setLabelText(spec.labels.join(", ")), [spec.templateId]); // eslint-disable-line
  return (
    <div className="form">
      <label>Evaluate column(s)</label>
      <div className="chips">
        {columns.map((c) => (
          <button
            key={c}
            className={`chip ${spec.targetColumns.includes(c) ? "on" : ""}`}
            onClick={() => set({ targetColumns: spec.targetColumns.includes(c) ? spec.targetColumns.filter((x) => x !== c) : [...spec.targetColumns, c] })}
          >
            {c}
          </button>
        ))}
      </div>
      <label>Criteria</label>
      <textarea rows={4} value={spec.criteria} onChange={(e) => set({ criteria: e.target.value })} placeholder="What should the model judge, and how?" />
      <label>Output</label>
      <div className="segmented">
        {(["score", "label"] as const).map((o) => (
          <button key={o} className={spec.outputType === o ? "on" : ""} onClick={() => set({ outputType: o })}>{o === "score" ? "Numeric score" : "Label"}</button>
        ))}
      </div>
      {spec.outputType === "label" ? (
        <>
          <label>Allowed labels (comma separated)</label>
          <input
            value={labelText}
            onChange={(e) => {
              setLabelText(e.target.value);
              set({ labels: [...new Set(e.target.value.split(",").map((s) => s.trim()).filter(Boolean))] });
            }}
          />
        </>
      ) : (
        <div className="row gap">
          <div><label>Min</label><input type="number" value={spec.scaleMin} onChange={(e) => set({ scaleMin: Number(e.target.value) })} /></div>
          <div><label>Max</label><input type="number" value={spec.scaleMax} onChange={(e) => set({ scaleMax: Number(e.target.value) })} /></div>
        </div>
      )}
      <div className="row gap">
        <div className="grow"><label>Output column name</label><input value={spec.outputColumn} onChange={(e) => set({ outputColumn: e.target.value })} /></div>
        <label className="check"><input type="checkbox" checked={spec.includeRationale} onChange={(e) => set({ includeRationale: e.target.checked })} /> include rationale</label>
      </div>
    </div>
  );
}

function specError(spec: EvaluationSpec): string | null {
  if (!spec.targetColumns.length) return "Choose at least one column.";
  if (!spec.criteria.trim()) return "Write the criteria.";
  if (!/^[A-Za-z_][A-Za-z0-9_ ]*$/.test(spec.outputColumn)) return "Output column name must start with a letter.";
  if (spec.outputType === "label" && spec.labels.length < 2) return "Give at least two labels.";
  if (spec.outputType === "score" && !(spec.scaleMax > spec.scaleMin)) return "Max must be greater than min.";
  return null;
}

export default function EvaluateView({ state, dispatch, onNext }: { state: AppState; dispatch: Dispatch<Action>; onNext: () => void }) {
  const dataset = state.dataset!;
  const [job, setJob] = useState<EvaluateJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Table | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearInterval(timer.current), []);

  const run = async () => {
    if (!state.spec) return;
    if (state.evaluated.length > 1 && !confirm("A new evaluation starts a new table history (earlier dashboard versions are discarded). Continue?")) return;
    setError(null);
    setResult(null);
    try {
      const { id } = await api.startEvaluation({ selection: state.selection, dataset, spec: state.spec });
      setJob({ id, status: "running", done: 0, total: dataset.rows.length, warnings: [] });
      timer.current = window.setInterval(async () => {
        try {
          const j = await api.job(id);
          setJob(j);
          if (j.status !== "running") {
            window.clearInterval(timer.current);
            if (j.status === "error") setError(j.error ?? "Evaluation failed");
            if (j.result) {
              setResult(j.result);
              const t = state.templates.find((x) => x.id === state.selection);
              dispatch({ type: "setEvaluated", table: j.result, source: `model evaluate: ${t?.name ?? state.selection} → ${state.spec!.outputColumn}` });
            }
          }
        } catch (e) {
          window.clearInterval(timer.current);
          setError((e as Error).message);
        }
      }, 1000);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const running = job?.status === "running";
  const err = state.spec ? specError(state.spec) : "Pick an evaluator first.";
  const outCol = state.spec?.outputColumn;

  return (
    <div className="page two-col">
      <section className="card">
        <h2>1. Choose an evaluator <code>r1* → r3</code></h2>
        <TemplateGallery
          templates={state.templates}
          selection={state.selection}
          onSelect={(t) => dispatch({ type: "selectTemplate", id: t.id, spec: specFromTemplate(t, dataset, state.spec) })}
        />
      </section>
      <section className="card">
        <h2>2. Specify the evaluation <code>r4</code></h2>
        {state.spec ? (
          <EvaluationSpecForm spec={state.spec} columns={dataset.columns} onChange={(spec) => dispatch({ type: "setSpec", spec })} />
        ) : (
          <p className="muted">Select a template on the left.</p>
        )}
        <div className="row gap run">
          <button className="primary" disabled={!!err || running} onClick={run}>
            {running ? "Evaluating…" : result || state.evaluated.length ? "Re-run evaluation" : `Evaluate ${dataset.rows.length} rows`}
          </button>
          {err && state.spec && <span className="muted">{err}</span>}
        </div>
        {job && (
          <div className="progress">
            <div className="bar"><div style={{ width: `${(100 * job.done) / Math.max(1, job.total)}%` }} /></div>
            <span>{job.done}/{job.total} rows {running && <span className="spinner" />}</span>
          </div>
        )}
        {error && <div className="error">{error}</div>}
        {job?.warnings.map((w, i) => <div key={i} className="warning">{w}</div>)}
      </section>
      {(result || state.evaluated.length > 0) && (
        <section className="card span2">
          <div className="row between">
            <h2>Evaluated table <code>r5</code></h2>
            <button className="primary" onClick={onNext}>Open dashboard →</button>
          </div>
          <DataTable
            table={result ?? state.evaluated[0].table}
            highlight={outCol ? [outCol, `${outCol}_rationale`] : []}
            badges={outCol ? { [outCol]: "model" } : {}}
            maxHeight={360}
          />
        </section>
      )}
    </div>
  );
}
