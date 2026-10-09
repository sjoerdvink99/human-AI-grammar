// Process 1: (r1 corpus + r2 labels) → [tool_1 extract] → r3 → [model train] → r4 weights
import { useEffect, useState } from 'react';
import type { CorpusLabel, CorpusRow, FeatureRow, Weights } from '../shared/types';
import { api } from './api';
import { WeightBars } from './widgets';

export function TrainView({ weights, onWeights }: { weights: Weights | null; onWeights: (w: Weights) => void }) {
  const [corpus, setCorpus] = useState<CorpusRow[]>([]); // r1
  const [labels, setLabels] = useState<CorpusLabel[]>([]); // r2
  const [featureNames, setFeatureNames] = useState<string[]>([]);
  const [featureTable, setFeatureTable] = useState<FeatureRow[] | null>(null); // r3
  const [busy, setBusy] = useState<'' | 'extract' | 'train'>('');
  const [error, setError] = useState('');

  useEffect(() => {
    api('corpus').then((r) => { setCorpus(r.corpus); setLabels(r.labels); setFeatureNames(r.featureNames); });
  }, []);

  const label = (id: string) => labels.find((l) => l.id === id)?.quality;
  const setLabel = (id: string, q: number) =>
    setLabels((ls) => ls.map((l) => (l.id === id ? { ...l, quality: Math.max(0, Math.min(1, q)) } : l)));

  async function extract() {
    setBusy('extract'); setError('');
    try { setFeatureTable((await api('p1/extract', { corpus })).featureTable); } catch (e: any) { setError(e.message); }
    setBusy('');
  }
  async function train() {
    if (!featureTable) return;
    setBusy('train'); setError('');
    try { onWeights((await api('p1/train', { featureTable, labels })).weights); } catch (e: any) { setError(e.message); }
    setBusy('');
  }

  return (
    <div className="train">
      <section className="card">
        <h2>Training corpus <small>r1 artifact tabular + r2 label tabular</small></h2>
        <p className="hint">Each row is a chart (Vega-Lite spec with data). Quality labels (0–1) are editable.</p>
        <div className="scroll">
          <table>
            <thead><tr><th>id</th><th>mark</th><th>title</th><th>encodings</th><th>rows</th><th>quality (r2)</th></tr></thead>
            <tbody>
              {corpus.map((c) => (
                <tr key={c.id}>
                  <td>{c.id}</td>
                  <td>{typeof c.spec.mark === 'string' ? c.spec.mark : c.spec.mark?.type}</td>
                  <td>{c.spec.title ?? <i>—</i>}</td>
                  <td className="mono">{Object.entries(c.spec.encoding ?? {}).map(([k, v]: any) => `${k}:${v.field ?? v.aggregate}`).join(' ')}</td>
                  <td>{c.spec.data?.values?.length}</td>
                  <td><input type="number" step={0.1} min={0} max={1} value={label(c.id) ?? ''} onChange={(e) => setLabel(c.id, +e.target.value)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button onClick={extract} disabled={!!busy || !corpus.length}>
          {busy === 'extract' ? 'Extracting…' : 'Extract features'} <small>[tool_1 extract]</small>
        </button>
      </section>

      <section className="card">
        <h2>Feature table <small>r3 artifact tabular</small></h2>
        {!featureTable ? <p className="hint">Run feature extraction first.</p> : (
          <div className="scroll">
            <table className="dense">
              <thead><tr><th>id</th>{featureNames.map((f) => <th key={f} className="rot"><span>{f}</span></th>)}<th>label</th></tr></thead>
              <tbody>
                {featureTable.map((r) => (
                  <tr key={r.id}><td>{r.id}</td>{featureNames.map((f) => <td key={f}>{r[f]}</td>)}<td><b>{label(r.id)}</b></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <button onClick={train} disabled={!!busy || !featureTable}>
          {busy === 'train' ? 'Training (model call)…' : 'Train quality model'} <small>[model train]</small>
        </button>
        {error && <p className="error">{error}</p>}
      </section>

      <section className="card">
        <h2>Learned model <small>r4 artifact numeric</small></h2>
        {weights ? (
          <>
            <p className="hint">Linear model quality ≈ σ(bias + Σ w·x). Trained {new Date(weights.trainedAt).toLocaleString()} on {weights.nTrain} charts. Bias {weights.bias.toFixed(2)}.</p>
            <WeightBars weights={weights.weights} />
          </>
        ) : <p className="hint">No model trained yet.</p>}
      </section>
    </div>
  );
}
