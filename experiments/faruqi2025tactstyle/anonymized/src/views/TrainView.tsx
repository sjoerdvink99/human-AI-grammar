/** Process 1: (r1 formal) + (r2 visual)* + (r3 visual)* -> [model train] -> (r4 numeric) */
import { useMemo, useState } from 'react';
import { apiTrain } from '../api';
import { CodeEditor, Rep, Spinner, Step, WeightBars } from '../components/common';
import { makeSampleDataset } from '../lib/samples';
import { type AppState, type ImageItem, type SetState, uid } from '../state';
import type { TrainingSpec } from '../shared';

function readFiles(files: FileList | null): Promise<ImageItem[]> {
  return Promise.all(
    Array.from(files ?? []).map(
      (f) =>
        new Promise<ImageItem>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve({ id: uid(), name: f.name, dataUrl: String(r.result) });
          r.onerror = () => reject(r.error);
          r.readAsDataURL(f);
        }),
    ),
  );
}

function Collection({ id, title, items, onChange }: { id: string; title: string; items: ImageItem[]; onChange: (i: ImageItem[]) => void }) {
  return (
    <Rep
      id={id}
      title={`${title} (${items.length})`}
      actions={
        <label className="button">
          Upload
          <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={async (e) => onChange([...items, ...(await readFiles(e.target.files))])} />
        </label>
      }
    >
      <div className="gallery">
        {items.map((it, i) => (
          <figure key={it.id}>
            <img src={it.dataUrl} alt={it.name} />
            <figcaption>
              #{i} <button className="x" onClick={() => onChange(items.filter((x) => x.id !== it.id))}>×</button>
            </figcaption>
          </figure>
        ))}
        {!items.length && <div className="empty">No images yet</div>}
      </div>
    </Rep>
  );
}

export function TrainView({ state, set }: { state: AppState; set: SetState }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = useMemo((): { spec?: TrainingSpec; error?: string } => {
    try {
      const s = JSON.parse(state.trainingSpec) as TrainingSpec;
      if (!Array.isArray(s.parameters)) return { error: '"parameters" must be an array' };
      return { spec: s };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [state.trainingSpec]);
  const ranges = Object.fromEntries((parsed.spec?.parameters ?? []).map((p) => [p.name, [p.min, p.max] as [number, number]]));

  const pairsOk = state.exampleTerrains.length > 0 && state.exampleTerrains.length === state.exampleSketches.length;

  async function train() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiTrain({
        trainingSpec: state.trainingSpec,
        exampleTerrains: state.exampleTerrains.map((i) => i.dataUrl),
        exampleSketches: state.exampleSketches.map((i) => i.dataUrl),
      });
      set({ weights: res.weights, weightsInfo: { rationale: res.rationale, warnings: res.warnings } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function loadSamples() {
    const d = makeSampleDataset(4);
    set({
      exampleTerrains: d.terrains.map((u, i) => ({ id: uid(), name: `terrain_${i}.png`, dataUrl: u })),
      exampleSketches: d.sketches.map((u, i) => ({ id: uid(), name: `sketch_${i}.png`, dataUrl: u })),
    });
  }

  return (
    <div className="view">
      <p className="lead">
        Train the generator on paired examples: each sketch in <b>r3*</b> belongs to the terrain at the same index in <b>r2*</b>.
        <button onClick={loadSamples}>Load sample dataset</button>
      </p>
      <div className="cols">
        <div className="col">
          <Rep id="r1" title="Training spec (code)">
            <CodeEditor value={state.trainingSpec} onChange={(v) => set({ trainingSpec: v })} error={parsed.error} />
          </Rep>
        </div>
        <div className="col">
          <Collection id="r2*" title="Example terrains" items={state.exampleTerrains} onChange={(i) => set({ exampleTerrains: i })} />
          <Collection id="r3*" title="Example sketches" items={state.exampleSketches} onChange={(i) => set({ exampleSketches: i })} />
        </div>
      </div>
      <Step actor="model" op="train">
        <button className="primary" disabled={busy || !!parsed.error || !pairsOk} onClick={train}>
          {state.weights ? 'Retrain' : 'Train'}
        </button>
        {!pairsOk && <span className="muted">Needs the same non-zero number of terrains and sketches.</span>}
        {busy && <Spinner label="Model is studying the examples…" />}
        {error && <span className="error">{error}</span>}
      </Step>
      <Rep id="r4" title="Learned weights">
        {state.weights ? (
          <>
            <WeightBars weights={state.weights} ranges={ranges} />
            {state.weightsInfo?.rationale && <p className="muted">{state.weightsInfo.rationale}</p>}
            {state.weightsInfo?.warnings.map((w) => (
              <p key={w} className="warn">{w}</p>
            ))}
          </>
        ) : (
          <div className="empty">Not trained yet</div>
        )}
      </Rep>
    </div>
  );
}
