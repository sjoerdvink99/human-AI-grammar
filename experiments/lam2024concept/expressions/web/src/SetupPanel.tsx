// P1: load dataset_1, human specify settings_1, start the induction run (tool_1 select + P2).
import { useEffect, useState } from 'react';
import { api, type AppState, type Settings } from './api.ts';

const MODEL_OPTIONS = ['haiku', 'sonnet', 'opus'];

export function SetupPanel({ state, onState, onError }: { state: AppState; onState: (s: AppState) => void; onError: (e: unknown) => void }) {
  const [s, setS] = useState<Settings>(state.settings);
  useEffect(() => setS(state.settings), [state.settings]);
  const busy = state.status.running;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const hasConcepts = state.concepts.length > 0;

  const runInduction = async () => {
    try {
      await api.settings(s);
      onState(await api.run());
    } catch (e) {
      onError(e);
    }
  };

  return (
    <section className="panel">
      <h2>1 · Dataset & settings</h2>
      <div className="row">
        <button disabled={busy} onClick={() => api.loadSample().then(onState, onError)}>Load sample</button>
        <label className="button-like">
          Upload CSV
          <input type="file" accept=".csv,text/csv" hidden disabled={busy}
            onChange={(e) => e.target.files?.[0] && api.upload(e.target.files[0]).then(onState, onError)} />
        </label>
      </div>
      {state.datasetName && (
        <>
          <p className="muted">{state.datasetName} · {state.dataset.length} documents</p>
          <label>Text column
            <select value={s.textColumn} disabled={busy || hasConcepts} onChange={(e) => set('textColumn', e.target.value)}>
              {state.columns.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label>ID column
            <select value={s.idColumn} disabled={busy || hasConcepts} onChange={(e) => set('idColumn', e.target.value)}>
              <option value="">(row number)</option>
              {state.columns.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <fieldset>
            <legend>Slice by columns</legend>
            {state.columns.filter((c) => c !== s.textColumn).map((c) => (
              <label key={c} className="inline">
                <input type="checkbox" checked={s.sliceColumns.includes(c)} disabled={busy}
                  onChange={(e) => set('sliceColumns', e.target.checked ? [...s.sliceColumns, c] : s.sliceColumns.filter((x) => x !== c))} />
                {c}
              </label>
            ))}
          </fieldset>
          <label>Focus (optional)
            <input value={s.seed} placeholder="e.g. safety concerns" disabled={busy} onChange={(e) => set('seed', e.target.value)} />
          </label>
          <div className="grid2">
            <label>Examples / round<input type="number" min={2} value={s.maxInductionExamples} disabled={busy} onChange={(e) => set('maxInductionExamples', +e.target.value)} /></label>
            <label>Rounds<input type="number" min={1} max={5} value={s.iterations} disabled={busy} onChange={(e) => set('iterations', +e.target.value)} /></label>
            <label>Bullets / doc<input type="number" min={1} max={4} value={s.bulletsPerDoc} disabled={busy} onChange={(e) => set('bulletsPerDoc', +e.target.value)} /></label>
            <label>Concepts / cluster<input type="number" min={1} max={4} value={s.conceptsPerCluster} disabled={busy} onChange={(e) => set('conceptsPerCluster', +e.target.value)} /></label>
          </div>
          <details>
            <summary>Models</summary>
            {(['model_1', 'model_2', 'model_4'] as const).map((m) => (
              <label key={m}>{m === 'model_1' ? 'model_1 (distill & score)' : m === 'model_2' ? 'model_2 (synthesize)' : 'model_4 (merge & split)'}
                <select value={s.models[m]} disabled={busy} onChange={(e) => set('models', { ...s.models, [m]: e.target.value })}>
                  {MODEL_OPTIONS.map((o) => <option key={o}>{o}</option>)}
                </select>
              </label>
            ))}
          </details>
          <div className="row">
            <button disabled={busy} onClick={() => api.settings(s).then(onState, onError)}>Apply settings</button>
            <button className="primary" disabled={busy} onClick={runInduction}>
              {hasConcepts ? 'Re-run induction' : 'Induce concepts'}
            </button>
          </div>
          {hasConcepts && <p className="muted small">Re-running replaces all concepts and scores.</p>}
        </>
      )}
    </section>
  );
}
