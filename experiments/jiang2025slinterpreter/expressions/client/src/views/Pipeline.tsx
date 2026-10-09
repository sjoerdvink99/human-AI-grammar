import { useEffect } from "react";
import type { AppStateSummary } from "../../../shared/types.ts";
import type { GeneInfo } from "../api.ts";

const ICON = { pending: "○", running: "◐", done: "●", error: "✕" } as const;

/** Process 1: status of each transformation + the model_1 output (description_features) as a heatmap. */
export function Pipeline({ state, genes, onRerun, refresh }: { state: AppStateSummary; genes: GeneInfo[]; onRerun: () => void; refresh: () => void }) {
  const running = state.pipeline.some((p) => p.status === "running");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(refresh, 1000);
    return () => clearInterval(t);
  }, [running, refresh]);
  const v1 = state.versions.find((v) => v.version === 1);
  const dims = state.descriptionDimensions;
  return (
    <div className="pipeline">
      <section className="card">
        <h2>Process 1 — build the knowledge graph and train the predictor</h2>
        <p className="muted">Runs automatically when the server starts. Inputs: SL graph, protein KG, gene sequences and gene descriptions (demo dataset).</p>
        <ol className="steps">
          {state.pipeline.map((s) => (
            <li key={s.key} className={s.status}>
              <span className="icon">{ICON[s.status]}</span>
              <code>{s.label}</code>
              {s.detail && <div className="detail">{s.detail}</div>}
            </li>
          ))}
        </ol>
        <button onClick={onRerun} disabled={running}>{running ? "Running…" : "Re-run process 1"}</button>
        {state.rounds.length > 0 && <span className="muted small"> Re-running resets all refinement rounds.</span>}
      </section>
      {v1 && (
        <section className="card">
          <h3>performance_1 (held-out SL pairs)</h3>
          <table className="compact"><tbody>{v1.performance.map((p) => <tr key={p.metric}><td>{p.metric}</td><td className="num">{p.value.toFixed(3)}</td></tr>)}</tbody></table>
        </section>
      )}
      {genes.length > 0 && genes[0].descriptionFeatures.length > 0 && (
        <section className="card wide">
          <h3>description_features_1 — model_1 output (0 = unrelated, 1 = central)</h3>
          <div className="heatmap-wrap">
            <table className="heatmap">
              <thead><tr><th />{dims.map((d) => <th key={d} className="rot"><div>{d}</div></th>)}</tr></thead>
              <tbody>
                {genes.map((g) => (
                  <tr key={g.gene}>
                    <th title={g.description}>{g.gene}</th>
                    {g.descriptionFeatures.map((v, i) => <td key={i} title={`${g.gene} · ${dims[i]}: ${v.toFixed(2)}`} style={{ background: `rgba(47,111,176,${v})` }} />)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
