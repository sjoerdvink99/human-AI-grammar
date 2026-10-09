// Process 1: r1 + r2 + r3 → … → r9_1 (ranked insights). Every intermediate version is kept and shown.
import { useState } from "react";
import type { AnalysisSpec, DatasetInfo, ExecResult, InsightScores, InsightText, R2Settings } from "../shared/types";
import { evaluateInsights, rankInsights } from "../shared/evaluate";
import { post } from "./api";
import { ScoreBars } from "./ScoreBars";

const STEPS = [
  { key: "compose", label: "[tool compose] r1 + r2 + r3 → r4 analyst prompt" },
  { key: "generate", label: "[model_1 generate]~ r4 → r5_1 analysis specs" },
  { key: "repair", label: "[model_1 modify]~ r5_1 → r5_2 repaired against schema" },
  { key: "refine", label: "[model_1 modify]~ r5_2 → r5_3 sharpened & diversified" },
  { key: "execute", label: "[tool execute] r5_3 → r6 results" },
  { key: "composeText", label: "[tool compose] r6 → r7_1 factual drafts" },
  { key: "polish", label: "[model_1 modify]~ r7_1 → r7_2 polished insights" },
  { key: "evaluate", label: "[tool evaluate] → r8_1 scores" },
  { key: "rank", label: "[tool rank] → r9_1 ranked insights" },
] as const;
type StepKey = (typeof STEPS)[number]["key"];
type Status = "idle" | "running" | "done" | "error";

interface P1State {
  r4?: string;
  r5_1?: AnalysisSpec[];
  r5_2?: AnalysisSpec[];
  problems?: Record<string, string>;
  r5_3?: AnalysisSpec[];
  r6?: ExecResult[];
  r7_1?: InsightText[];
  r7_2?: InsightText[];
  r8_1?: InsightScores[];
  r9_1?: InsightText[];
}

const DEFAULT_EXAMPLES = [
  "Rainy days are hot-chocolate days: sales nearly double when the clouds open.",
  "Weekends belong to the Harbor store, which sells almost twice as many cups as on weekdays.",
];

export function P1Generate(props: {
  datasets: DatasetInfo[];
  setDatasets: (d: DatasetInfo[]) => void;
  r2: R2Settings;
  setR2: (r: R2Settings) => void;
  onRanked: (r9: InsightText[]) => void;
  goNext: () => void;
}) {
  const { datasets, r2, setR2 } = props;
  const [r1, setR1] = useState("What drives how much our cafés sell?");
  const [r3, setR3] = useState<string[]>(DEFAULT_EXAMPLES);
  const [st, setSt] = useState<P1State>({});
  const [status, setStatus] = useState<Record<StepKey, Status>>(() => Object.fromEntries(STEPS.map((s) => [s.key, "idle"])) as Record<StepKey, Status>);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<StepKey | null>(null);
  const [busy, setBusy] = useState(false);
  const ds = datasets.find((d) => d.id === r2.datasetId);

  /** Runs the pipeline from step index `from`, reusing earlier outputs. */
  async function run(from = 0) {
    setBusy(true);
    setError(null);
    const s: P1State = { ...st };
    const mark = (k: StepKey, v: Status) => setStatus((prev) => ({ ...prev, [k]: v }));
    STEPS.slice(from).forEach((x) => mark(x.key, "idle"));
    let current: StepKey = STEPS[from].key;
    try {
      for (const step of STEPS.slice(from)) {
        current = step.key;
        mark(step.key, "running");
        setOpen(step.key);
        switch (step.key) {
          case "compose": s.r4 = (await post<{ r4: string }>("/api/p1/compose", { r1, r2, r3 })).r4; break;
          case "generate": s.r5_1 = (await post<{ r5: AnalysisSpec[] }>("/api/p1/generate-specs", { r4: s.r4 })).r5; break;
          case "repair": {
            const out = await post<{ r5: AnalysisSpec[]; problems: Record<string, string> }>("/api/p1/repair-specs", { r5: s.r5_1, datasetId: r2.datasetId });
            s.r5_2 = out.r5; s.problems = out.problems; break;
          }
          case "refine": s.r5_3 = (await post<{ r5: AnalysisSpec[] }>("/api/p1/refine-specs", { r5: s.r5_2 })).r5; break;
          case "execute": s.r6 = (await post<{ r6: ExecResult[] }>("/api/p1/execute", { r5: s.r5_3, datasetId: r2.datasetId })).r6; break;
          case "composeText": s.r7_1 = (await post<{ r7: InsightText[] }>("/api/p1/compose-results", { r6: s.r6 })).r7; break;
          case "polish": s.r7_2 = (await post<{ r7: InsightText[] }>("/api/p1/polish", { r7: s.r7_1 })).r7; break;
          case "evaluate": s.r8_1 = evaluateInsights(s.r7_2!); break;
          case "rank": s.r9_1 = rankInsights(s.r7_2!, s.r8_1!); props.onRanked(s.r9_1); break;
        }
        setSt({ ...s });
        mark(step.key, "done");
      }
      setOpen("rank");
    } catch (e) {
      mark(current, "error");
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    const csv = await file.text();
    try {
      const info = await post<DatasetInfo>("/api/datasets", { name: file.name, csv });
      props.setDatasets([...datasets, info]);
      setR2({ ...r2, datasetId: info.id, focusColumns: [] });
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="p1">
      <section className="panel inputs">
        <h2>Inputs</h2>
        <label className="field">
          <span>r1 · Question <em>instruction language</em></span>
          <textarea rows={2} value={r1} onChange={(e) => setR1(e.target.value)} />
        </label>
        <fieldset className="field">
          <legend>r2 · Analysis settings <em>instruction record</em></legend>
          <div className="grid2">
            <label>Dataset
              <select value={r2.datasetId} onChange={(e) => setR2({ ...r2, datasetId: e.target.value, focusColumns: [] })}>
                {datasets.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.rowCount} rows)</option>)}
              </select>
            </label>
            <label>Upload CSV <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
            <label>Audience <input value={r2.audience} onChange={(e) => setR2({ ...r2, audience: e.target.value })} /></label>
            <label>Tone
              <select value={r2.tone} onChange={(e) => setR2({ ...r2, tone: e.target.value as R2Settings["tone"] })}>
                {["neutral", "playful", "formal", "punchy"].map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label>Candidates <input type="number" min={2} max={12} value={r2.numCandidates} onChange={(e) => setR2({ ...r2, numCandidates: Math.max(2, Math.min(12, Number(e.target.value) || 6)) })} /></label>
          </div>
          {ds && (
            <div className="chips">
              <span className="muted">Focus columns:</span>
              {ds.columns.map((c) => {
                const on = r2.focusColumns.includes(c.name);
                return (
                  <button key={c.name} className={on ? "chip on" : "chip"} onClick={() => setR2({ ...r2, focusColumns: on ? r2.focusColumns.filter((x) => x !== c.name) : [...r2.focusColumns, c.name] })}>
                    {c.name}
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>
        <fieldset className="field">
          <legend>r3 · Example insights <em>artifact language*</em></legend>
          {r3.map((ex, i) => (
            <div key={i} className="row">
              <input value={ex} onChange={(e) => setR3(r3.map((x, j) => (j === i ? e.target.value : x)))} />
              <button className="ghost" onClick={() => setR3(r3.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <button className="ghost" onClick={() => setR3([...r3, ""])}>+ Add example</button>
        </fieldset>
        <button className="primary" disabled={busy || !r1.trim()} onClick={() => run(0)}>{busy ? "Running…" : "Generate insights"}</button>
        {error && <p className="error">⚠ {error}</p>}
      </section>

      <section className="panel steps">
        <h2>Pipeline</h2>
        {STEPS.map((step, i) => (
          <div key={step.key} className={`step ${status[step.key]}`}>
            <div className="step-head" onClick={() => setOpen(open === step.key ? null : step.key)}>
              <span className="dot" />
              <span className="step-label">{step.label}</span>
              {status[step.key] === "running" && <span className="spinner" />}
              {(status[step.key] === "done" || status[step.key] === "error") && !busy && (
                <button className="ghost small" onClick={(e) => { e.stopPropagation(); run(i); }} title="Re-run this step and all later steps">↻ re-run from here</button>
              )}
            </div>
            {open === step.key && status[step.key] !== "idle" && <div className="step-body"><StepOutput k={step.key} s={st} /></div>}
          </div>
        ))}
        {st.r9_1 && status.rank === "done" && <button className="primary" onClick={props.goNext}>Rank & choose →</button>}
      </section>
    </div>
  );
}

function SpecTable({ specs, problems }: { specs: AnalysisSpec[]; problems?: Record<string, string> }) {
  return (
    <table className="specs">
      <thead><tr><th>id</th><th>title</th><th>analysis</th><th>rationale</th></tr></thead>
      <tbody>
        {specs.map((s) => (
          <tr key={s.id}>
            <td>{s.id}</td>
            <td><b>{s.title}</b>{problems?.[s.id] && <div className="error small">validator: {problems[s.id]}</div>}</td>
            <td className="mono">
              {s.agg}({s.metricColumn ?? "*"}){s.groupBy ? ` by ${s.groupBy}` : ""}
              {s.filters.length > 0 && ` where ${s.filters.map((f) => `${f.column} ${f.op} ${f.value}`).join(" & ")}`} · {s.sort} · top {s.limit}
            </td>
            <td className="muted">{s.rationale}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ResultCard({ r }: { r: ExecResult }) {
  const max = Math.max(...r.rows.map((x) => Math.abs(x.value)), 1e-9);
  return (
    <div className="result">
      <div><b>{r.title}</b> <span className="muted mono">{r.description}</span></div>
      {r.error ? <div className="error small">{r.error}</div> : (
        <div className="bars">
          {r.rows.map((x) => (
            <div key={x.group} className="bar-row">
              <span className="bar-label">{x.group}</span>
              <span className="bar" style={{ width: `${(Math.abs(x.value) / max) * 100}%` }} />
              <span className="bar-val">{x.value} <span className="muted">n={x.n}</span></span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StepOutput({ k, s }: { k: StepKey; s: P1State }) {
  switch (k) {
    case "compose": return s.r4 ? <pre className="prompt">{s.r4}</pre> : null;
    case "generate": return s.r5_1 ? <SpecTable specs={s.r5_1} /> : null;
    case "repair": return s.r5_2 ? <><p className="muted small">Validator problems in r5_1 are shown on the repaired spec ids.</p><SpecTable specs={s.r5_2} problems={s.problems} /></> : null;
    case "refine": return s.r5_3 ? <SpecTable specs={s.r5_3} /> : null;
    case "execute": return s.r6 ? <div className="results">{s.r6.map((r) => <ResultCard key={r.specId} r={r} />)}</div> : null;
    case "composeText": return s.r7_1 ? <ul className="texts">{s.r7_1.map((t) => <li key={t.id}>{t.text}</li>)}</ul> : null;
    case "polish": return s.r7_2 ? (
      <table className="compare"><thead><tr><th>r7_1 draft</th><th>r7_2 polished</th></tr></thead><tbody>
        {s.r7_2.map((t) => <tr key={t.id}><td className="muted">{s.r7_1?.find((x) => x.id === t.id)?.text}</td><td>{t.text}</td></tr>)}
      </tbody></table>
    ) : null;
    case "evaluate": return s.r8_1 && s.r7_2 ? (
      <div>{s.r7_2.map((t) => { const sc = s.r8_1!.find((x) => x.id === t.id)!; return <div key={t.id} className="scored"><p>{t.text}</p><ScoreBars s={sc} /></div>; })}</div>
    ) : null;
    case "rank": return s.r9_1 ? (
      <ol className="ranked">{s.r9_1.map((t) => <li key={t.id}>{t.text} <span className="muted">({s.r8_1?.find((x) => x.id === t.id)?.total.toFixed(2)})</span></li>)}</ol>
    ) : null;
  }
}
