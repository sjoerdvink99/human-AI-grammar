import { useEffect, useState } from "react";
import type { AppState, Settings } from "../types";

interface Props {
  state: AppState;
  busy: boolean;
  onUpload: (f: File) => void;
  onSample: () => void;
  onSaveSettings: (s: Settings) => void;
  onPrepare: () => void;
  onInduce: () => void;
  onThreshold: (t: number) => void;
}

/** Process 1 (human specify, tool_1 select), the process-2 trigger and loop, and process 12 (threshold). */
export function SetupPanel({ state, busy, onUpload, onSample, onSaveSettings, onPrepare, onInduce, onThreshold }: Props) {
  const [s, setS] = useState<Settings>(state.settings);
  const [thr, setThr] = useState(state.settings.score_threshold);
  useEffect(() => { setS(state.settings); setThr(state.settings.score_threshold); }, [state.settings]);
  const dirty = JSON.stringify(s) !== JSON.stringify(state.settings);
  const num = (k: keyof Settings, step = 1) => (
    <input type="number" step={step} value={s[k] as number}
      onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
  );
  const txt = (k: keyof Settings) => (
    <input value={s[k] as string} onChange={(e) => setS({ ...s, [k]: e.target.value })} />
  );
  const hasConcepts = state.concepts.length > 0;

  return (
    <div className="panel setup">
      <h2>1 · Dataset</h2>
      <div className="row">
        <label className="btn">
          Upload CSV
          <input type="file" accept=".csv,text/csv" hidden disabled={busy}
            onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
        </label>
        <button disabled={busy} onClick={onSample}>Load sample</button>
      </div>
      {state.dataset_name && (
        <p className="muted">{state.dataset_name} · {state.n_docs} texts · columns: {state.columns.join(", ")}</p>
      )}

      {state.columns.length > 0 && (
        <>
          <h2>2 · Settings</h2>
          <div className="form">
            <label>Text column
              <select value={s.text_col} disabled={hasConcepts} onChange={(e) => setS({ ...s, text_col: e.target.value })}>
                {state.columns.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label>ID column
              <select value={s.id_col} disabled={hasConcepts} onChange={(e) => setS({ ...s, id_col: e.target.value })}>
                <option value="">(row number)</option>
                {state.columns.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label>Seed term (optional)<input value={s.seed} placeholder="e.g. pricing" onChange={(e) => setS({ ...s, seed: e.target.value })} /></label>
            <details>
              <summary>Advanced parameters</summary>
              <label>Quotes per text{num("quotes_per_doc")}</label>
              <label>Bullets per text{num("bullets_per_doc")}</label>
              <label>Max texts per round{num("max_examples_per_round")}</label>
              <label>Min cluster size (HDBSCAN){num("min_cluster_size")}</label>
              <label>Max new concepts per round{num("max_concepts_per_round")}</label>
              <label>Generic concept share{num("generic_threshold", 0.05)}</label>
              <label>Texts per model call{num("batch_size")}</label>
              <label>Parallel model calls{num("parallel_calls")}</label>
              <label>model_1 (extract, summarise, score){txt("model_1")}</label>
              <label>model_2 (synthesise concepts){txt("model_2")}</label>
              <label>model_4 (merge, split){txt("model_4")}</label>
            </details>
            <button disabled={!dirty || busy} onClick={() => onSaveSettings(s)}>Save settings</button>
          </div>

          <h2>3 · Concept induction</h2>
          {state.rounds > 0 && state.last_round.round && (
            <p className="muted">
              Round {state.last_round.round}: {state.last_round.n_examples} texts → {state.last_round.n_bullets} bullets →{" "}
              {state.last_round.n_clusters} clusters → {state.last_round.n_new_concepts} new concepts.
            </p>
          )}
          {state.n_induction_examples !== null && (
            <p className="muted">
              {state.rounds === 0
                ? `${state.n_induction_examples} texts selected for the first round.`
                : `${state.n_induction_examples} texts are uncovered or covered only by generic concepts.`}
            </p>
          )}
          <div className="row">
            <button className="primary" disabled={busy || dirty || (state.rounds > 0 && !state.n_induction_examples)} onClick={onInduce}>
              {state.rounds === 0 ? "Run concept induction" : "Run another iteration"}
            </button>
            {state.rounds > 0 && (
              <button disabled={busy} onClick={() => confirm("Discard all concepts and start over?") && onPrepare()}>Reset</button>
            )}
          </div>
          {dirty && <p className="warn">Save settings before running.</p>}

          {hasConcepts && (
            <>
              <h2>4 · Match threshold</h2>
              <div className="row">
                <input type="range" min={0} max={1} step={0.25} value={thr} disabled={busy}
                  onChange={(e) => setThr(Number(e.target.value))}
                  onMouseUp={() => onThreshold(thr)} onKeyUp={() => onThreshold(thr)} onTouchEnd={() => onThreshold(thr)} />
                <span className="mono">score ≥ {thr.toFixed(2)}</span>
              </div>
              <p className="muted">Relabels matches from existing scores; no model calls.</p>
            </>
          )}
        </>
      )}
    </div>
  );
}
