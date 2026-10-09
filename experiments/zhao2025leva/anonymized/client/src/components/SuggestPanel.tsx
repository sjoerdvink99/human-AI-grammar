// Process 1: (r1) -> [model generate]~ -> (r2)* -> [human select] -> (r2)* + (r3) -> [tool_3 execute] -> (r4)
import { useState } from "react";
import { MARKS, type ChartSpec, type DataProfile, type Mark, type Row } from "../../../shared/types";
import { toVegaLite } from "../../../shared/vegalite";
import { post } from "../api";
import { VegaChart } from "./VegaChart";
import { Loading, ErrorBox } from "./Status";

/** tool_3 execute: compiles the selected suggestion with the chosen chart type r3. */
export function renderSuggestion(r2: ChartSpec, r3: Mark, r1: DataProfile) {
  return toVegaLite(r2, r1, { kind: "standalone" }, r3);
}

export function SuggestPanel({ r1, r6 }: { r1: DataProfile; r6: Row[] }) {
  const [r2, setR2] = useState<ChartSpec[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [r3, setR3] = useState<Mark | null>(null);

  const generate = async () => {
    setBusy(true); setError(null); setPicked(null); setR3(null);
    try {
      setR2((await post<{ r2: ChartSpec[] }>("/api/p1/suggest", { r1 })).r2);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const chosen = picked !== null && r2 ? r2[picked] : null;
  const r4 = chosen && r3 ? renderSuggestion(chosen, r3, r1) : null;

  return (
    <div className="panel-body">
      <p className="muted">The model proposes charts from the data profile (r1). Pick one and a chart type to render it.</p>
      <button className="primary" disabled={busy} onClick={generate}>{r2 ? "Regenerate suggestions" : "Suggest charts"}</button>
      {busy && <Loading text="Generating chart suggestions…" />}
      {error && <ErrorBox text={error} onRetry={generate} />}
      {r2 && !busy && (
        <div className="gallery">
          {r2.map((s, i) => (
            <button key={i} className={`card ${picked === i ? "card-active" : ""}`} onClick={() => { setPicked(i); setR3(s.mark); }}>
              <b>{s.title}</b>
              <span className="small muted">{s.mark} · x: {s.x}{s.y ? ` · y: ${s.aggregate}(${s.y})` : " · count"}{s.color ? ` · color: ${s.color}` : ""}</span>
              <span className="small">{s.rationale}</span>
            </button>
          ))}
        </div>
      )}
      {chosen && (
        <div className="result">
          <div className="toggle" role="radiogroup" aria-label="Chart type (r3)">
            {MARKS.map((m) => (
              <button key={m} role="radio" aria-checked={r3 === m} className={r3 === m ? "active" : ""} onClick={() => setR3(m)}>{m}</button>
            ))}
          </div>
          {r4 && <VegaChart spec={r4} rows={r6} />}
        </div>
      )}
    </div>
  );
}
